import { keyName, useBindings } from './bindings';
import { Tutorial } from './tutorial';
import { MatchAudio } from './audio/match';
import { audio } from './audio/mixer';
import type { AbstractEngine, ArcRotateCamera, Scene } from './babylon';
import { KEEPER, findSignature, findCharacter, findCurseByEffect, findPowerUp } from '@spf/content';
import { FixedStepLoop, KICK, TICK_RATE, type SimEvent, type Simulation, type ViewState } from '@spf/sim';
import { followAction, resetCamera } from './camera';
import { CAMERA_BETA, teamCameraAlpha } from './camera-rig';
import { CameraFx } from './camera-fx';
import { GoalCelebration } from './goal-celebration';
import { OffscreenArrow } from './offscreen-arrow';
import type { KeyboardInput } from './input';
import { LocalMatch } from './local-match';
import type { MatchConfig, MatchSource } from './match-source';
import { MatchView } from './match-view';
import { RegularPreview } from './regular-preview';
import { useGame, type HudState } from './store';

const SIM_STEP_MS = 1000 / TICK_RATE;
const MAX_STEPS_PER_FRAME = 5;
const HUD_INTERVAL_MS = 100;
const PICKUP_NOTICE_MS = 3000;
/** Pause after full time before the result screen, so the final moments are visible. */
const RESULT_DELAY_MS = 1500;
/** Shots at least this fast, close to a fully charged one, shake the camera. */
const POWER_SHOT_SPEED = KICK.shotMaxSpeed * 0.9;

/** Runs one match at a time: the simulation, its bots, input, and the view that draws them. */
export class Game {
  private sounds: MatchAudio | undefined;
  private source: MatchSource | undefined;
  private view: MatchView | undefined;
  private preview: RegularPreview | undefined;
  private previous: ViewState | undefined;
  private current: ViewState | undefined;
  private lastConfig: MatchConfig | undefined;
  private lastHudMs = 0;
  private pickupNotice: { message: string; expiresAt: number } | null = null;
  private impact: HudState['impact'];
  private endedAtMs: number | undefined;
  private snapCamera = true;
  private stillFrame = false;
  private celebration: GoalCelebration | undefined;
  private readonly loop: FixedStepLoop;
  private readonly fx = new CameraFx();
  private readonly arrow: OffscreenArrow;

  constructor(
    private readonly engine: AbstractEngine,
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
    private readonly input: KeyboardInput,
  ) {
    this.arrow = new OffscreenArrow(engine, scene);
    const invalidate = () => {
      this.stillFrame = false;
    };
    engine.onResizeObservable.add(invalidate);
    engine.onContextRestoredObservable.add(invalidate);
    this.loop = new FixedStepLoop({
      stepMs: SIM_STEP_MS,
      maxStepsPerFrame: MAX_STEPS_PER_FRAME,
      step: () => this.step(),
      render: (alpha) => this.render(alpha),
    });
  }

  /** The running simulation of a local match, exposed so end-to-end tests can read it. */
  get simulation(): Simulation | undefined {
    return this.source instanceof LocalMatch ? this.source.simulation : undefined;
  }

  /** Plays the current local match ahead with bots on every player. Development and tests only. */
  fastForward(ticks: number): void {
    const { source } = this;
    if (!(source instanceof LocalMatch)) return;
    source.fastForward(ticks);
    this.previous = this.current = source.view();
    this.pushHud(performance.now(), true);
  }

  tick(nowMs: number): void {
    this.loop.tick(nowMs);
  }

  tutorial(): void {
    this.play(new Tutorial());
  }

  showRegular(frame: HTMLElement, characterId: string, number: number): RegularPreview {
    this.hideRegular();
    this.stillFrame = false;
    this.preview = new RegularPreview(this.scene, this.camera, frame, characterId, number);
    return this.preview;
  }

  hideRegular(): void {
    this.preview?.dispose();
    this.preview = undefined;
  }

  start(config: MatchConfig): void {
    this.lastConfig = config;
    this.play(new LocalMatch(config));
  }

  /** Plays a match from any source: the one in this browser, or one running on a server. */
  play(source: MatchSource): void {
    this.hideRegular();
    this.view?.dispose();

    audio.stop();
    this.sounds = new MatchAudio(source);
    this.source = source;
    this.celebration = undefined;
    resetCamera(this.camera);
    this.camera.alpha = teamCameraAlpha(source.team);
    this.view = new MatchView(this.scene, source, source.team);
    this.previous = this.current = source.view();
    this.snapCamera = true;
    this.stillFrame = false;
    this.fx.reset(this.camera);
    this.endedAtMs = undefined;
    this.impact = undefined;
    this.pickupNotice = null;

    const store = useGame.getState();
    store.setResult(null);
    store.setScreen('playing');
    this.pushHud(performance.now(), true);
  }

  rematch(): void {
    if (!this.lastConfig) return;
    this.start({ ...this.lastConfig, seed: this.lastConfig.seed + 1 });
  }

  pause(): void {
    if (this.source?.pausable && useGame.getState().screen === 'playing') useGame.getState().setScreen('paused');
  }

  resume(): void {
    if (useGame.getState().screen === 'paused') useGame.getState().setScreen('playing');
  }

  togglePause(): void {
    if (useGame.getState().screen === 'playing') this.pause();
    else this.resume();
  }

  quitToMenu(): void {
    this.stop();
    useGame.getState().setScreen('menu');
  }

  /** Takes the match down and frames the empty pitch again. The screen is left to the caller. */
  stop(): void {
    this.view?.dispose();
    this.view = undefined;
    audio.stop();
    this.sounds = undefined;
    this.source = undefined;
    this.celebration = undefined;
    resetCamera(this.camera);
    this.fx.reset(this.camera);
    this.arrow.hide();
  }

  private step(): void {
    const { source } = this;
    if (!source || useGame.getState().screen !== 'playing') return;

    const input = this.input.read(this.camera.alpha);
    const events = source.step(input);

    this.previous = this.current;
    this.current = source.view();
    if (this.previous) this.sounds?.update(this.previous, this.current, events, input);
    if (events.length > 0) {
      this.view?.showEvents(events, this.current);
      this.shakeFor(events);
      this.pushHud(performance.now(), true, events);
    }
  }

  private render(alpha: number): void {
    const { source } = this;
    // Keep the last complete frame under a paper overlay. A resize, context
    // restore or change of pose draws again, even with reduced motion enabled.
    const { screen } = useGame.getState();
    const still = this.preview ? !this.preview.playing : screen === 'paused' || screen === 'result';
    const reframed = this.preview?.update(this.engine.getDeltaTime() / 1000);
    if (this.stillFrame && still && !reframed) return;
    if (source && this.view && this.previous && this.current) {
      const dtSeconds = still ? 0 : this.engine.getDeltaTime() / 1000;
      const { goal } = this.current;
      if (goal) {
        if (this.celebration?.tick !== goal.tick) {
          this.celebration = new GoalCelebration(goal, this.current.players, source.looks, this.camera);
        }
        const before = still ? goal.elapsedTicks : (this.previous.goal?.elapsedTicks ?? goal.elapsedTicks);
        this.celebration.update(this.camera, before + (goal.elapsedTicks - before) * alpha);
      } else {
        if (this.celebration) {
          this.celebration = undefined;
          this.camera.alpha = teamCameraAlpha(source.team);
          this.camera.beta = CAMERA_BETA;
          this.camera.target.y = 0;
        }
        followAction(this.camera, this.current, source.controlled, dtSeconds, this.snapCamera);
      }
      this.view.update(this.previous, this.current, alpha, dtSeconds, this.celebration);
      this.snapCamera = false;
      this.fx.apply(this.camera, dtSeconds, useGame.getState().reducedShake);
      const me = source.controlled === null ? undefined : this.current.players[source.controlled];
      if (me && !goal && screen === 'playing') this.arrow.update(me.x, me.z);
      else this.arrow.hide();

      const now = performance.now();
      this.pushHud(now, false);
      this.checkFullTime(now);
    }
    if (source || this.preview) {
      this.scene.render();
      this.stillFrame = still && this.scene.isReady();
    }
  }

  /** Power shots and signature powers shake the camera; stronger ones shake more. */
  private shakeFor(events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'signature') this.fx.trigger(1, 1);
      else if (event.type === 'kick' && event.kind === 'shot' && event.speed >= POWER_SHOT_SPEED) this.fx.trigger(0.5, 0.6);
      else if (event.type === 'goal') this.fx.trigger(0.7, 0.8);
    }
  }

  private checkFullTime(now: number): void {
    const result = this.source?.result();
    if (!result || useGame.getState().screen !== 'playing') return;

    this.endedAtMs ??= now;
    if (now - this.endedAtMs < RESULT_DELAY_MS) return;

    const store = useGame.getState();
    store.setResult(result);
    store.setScreen('result');
  }

  private pushHud(now: number, force: boolean, events: readonly SimEvent[] = []): void {
    const { source } = this;
    if (!source) return;
    if (!force && now - this.lastHudMs < HUD_INTERVAL_MS) return;
    this.lastHudMs = now;

    const hud = source.hud();
    const goal = this.current?.goal;
    if (!hud.lesson && goal && hud.phase === 'goal') {
      const { team, scorerId } = goal;
      const caption =
        scorerId === null
          ? team === 0
            ? 'Home'
            : 'Away'
          : `#${scorerId + 1}  ${source.nicknames[scorerId] ?? findCharacter(source.looks[scorerId]!.characterId)?.name ?? KEEPER.name}`;
      useGame.getState().setHud({ ...hud, goal: { team, caption } }, null);
      return;
    }
    const messages: string[] = [];
    const { keys } = useBindings.getState();
    if (this.impact && now - this.impact.tick >= 850) this.impact = undefined;
    for (const event of events) {
      if (!('playerId' in event)) continue;
      const player = this.current?.players[event.playerId];
      if (player?.invisible && source.looks[event.playerId]?.team !== source.team) continue;
      if (event.type === 'signature') {
        this.impact = { word: (findSignature(event.signature)?.name ?? 'Power') + '!', tick: now };
        break;
      }
      if (event.type === 'knockdown') this.impact = { word: 'WHAM!', tick: now };
      if (event.type === 'kick' && event.kind === 'shot' && event.speed >= POWER_SHOT_SPEED)
        this.impact = { word: 'BOOM!', tick: now };
    }
    for (const event of events) {
      if (event.type === 'cursed' && event.playerId === source.controlled) {
        const curse = findCurseByEffect(event.curse);
        messages.push(`Cursed! ${curse?.name ?? event.curse}${curse ? ` · ${curse.description}` : ''}`);
        continue;
      }
      if (event.type !== 'pickupTaken' || event.playerId !== source.controlled || event.kind === 'curse') continue;
      if (event.kind === 'star') {
        messages.push(`${hud.signature?.name || 'Special'} ready! Press ${keyName(keys.signature[0]!)}`);
      } else {
        const power = event.powerUp === null ? undefined : findPowerUp(event.powerUp);
        messages.push(power ? `Orb collected! ${power.name} · Press ${keyName(keys.power[0]!)}` : 'Orb collected!');
      }
    }
    if (messages.length > 0) this.pickupNotice = { message: messages.join('  /  '), expiresAt: now + PICKUP_NOTICE_MS };
    if (this.pickupNotice && now >= this.pickupNotice.expiresAt) this.pickupNotice = null;
    useGame.getState().setHud(this.impact && !hud.lesson ? { ...hud, impact: this.impact } : hud, this.pickupNotice?.message ?? null);
  }
}
