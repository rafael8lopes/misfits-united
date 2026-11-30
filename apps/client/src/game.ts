import type { AbstractEngine, ArcRotateCamera, Scene } from '@babylonjs/core';
import { findCharacter, findPowerUp, findSignature, POWER_UPS } from '@spf/content';
import { BotDriver, FixedStepLoop, KICK, lineupsFor, OUTFIELD_SLOTS, Simulation, TICK_RATE, type SimEvent } from '@spf/sim';
import { followAction, resetCamera } from './camera';
import { CameraFx } from './camera-fx';
import { OffscreenArrow } from './offscreen-arrow';
import type { KeyboardInput } from './input';
import { MatchView } from './match-view';
import { captureView, type ViewState } from './view-state';
import { useGame, type HudState, type PositionChoice } from './store';

const SIM_STEP_MS = 1000 / TICK_RATE;
const MAX_STEPS_PER_FRAME = 5;
const HUD_INTERVAL_MS = 100;
/** Pause after full time before the result screen, so the final moments are visible. */
const RESULT_DELAY_MS = 1500;
const HUMAN_TEAM = 0;
/** Shots at least this fast, close to a fully charged one, shake the camera. */
const POWER_SHOT_SPEED = KICK.shotMaxSpeed * 0.9;

export interface MatchConfig {
  readonly seconds: number;
  readonly position: PositionChoice;
  readonly team: readonly string[];
  readonly seed: number;
}

/** Index of the player the human controls. A random position is derived from the seed, so it is repeatable. */
function controlledIndex(sim: Simulation, config: MatchConfig): number {
  const slot = config.position === 'random' ? 1 + (config.seed % OUTFIELD_SLOTS) : config.position;
  const index = sim.players.findIndex((p) => p.team === HUMAN_TEAM && p.slot === slot);
  if (index < 0) throw new Error(`No player in slot ${slot} for the human team`);
  return index;
}

/** Runs one match at a time: the simulation, its bots, input, and the view that draws them. */
export class Game {
  private sim: Simulation | undefined;
  private bots: BotDriver | undefined;
  private view: MatchView | undefined;
  private previous: ViewState | undefined;
  private current: ViewState | undefined;
  private controlled = 0;
  private lastConfig: MatchConfig | undefined;
  private lastHudMs = 0;
  private endedAtMs: number | undefined;
  private snapCamera = true;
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
    this.loop = new FixedStepLoop({
      stepMs: SIM_STEP_MS,
      maxStepsPerFrame: MAX_STEPS_PER_FRAME,
      step: () => this.step(),
      render: (alpha) => this.render(alpha),
    });
  }

  /** The running simulation, exposed so end-to-end tests can read it. */
  get simulation(): Simulation | undefined {
    return this.sim;
  }

  /** Plays the current match ahead with bots on every player. Development and tests only. */
  fastForward(ticks: number): void {
    const { sim, bots } = this;
    if (!sim || !bots) return;
    for (let i = 0; i < ticks && sim.phase !== 'ended'; i++) sim.step(bots.commands(sim));
    this.previous = this.current = captureView(sim);
    this.pushHud(performance.now(), true);
  }

  tick(nowMs: number): void {
    this.loop.tick(nowMs);
  }

  start(config: MatchConfig): void {
    this.view?.dispose();

    this.lastConfig = config;
    this.sim = new Simulation({
      seed: config.seed,
      matchSeconds: config.seconds,
      lineups: lineupsFor(config.seed, config.team),
    });
    this.bots = new BotDriver(config.seed);
    this.controlled = controlledIndex(this.sim, config);
    this.view = new MatchView(
      this.scene,
      this.sim.players.map((p) => ({ team: p.team, keeper: p.role === 'keeper', characterId: p.characterId })),
      this.controlled,
      HUMAN_TEAM,
    );
    this.previous = this.current = captureView(this.sim);
    this.snapCamera = true;
    this.fx.reset(this.camera);
    this.endedAtMs = undefined;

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
    if (useGame.getState().screen === 'playing') useGame.getState().setScreen('paused');
  }

  resume(): void {
    if (useGame.getState().screen === 'paused') useGame.getState().setScreen('playing');
  }

  togglePause(): void {
    if (useGame.getState().screen === 'playing') this.pause();
    else this.resume();
  }

  quitToMenu(): void {
    this.view?.dispose();
    this.view = undefined;
    this.sim = undefined;
    this.bots = undefined;
    resetCamera(this.camera);
    this.fx.reset(this.camera);
    this.arrow.hide();
    useGame.getState().setScreen('menu');
  }

  private step(): void {
    const { sim, bots } = this;
    if (!sim || !bots || useGame.getState().screen !== 'playing') return;

    const human = new Map([[this.controlled, this.input.read()]]);
    const events = sim.step(bots.commands(sim, human));

    this.previous = this.current;
    this.current = captureView(sim);
    if (events.length > 0) {
      this.shakeFor(events);
      this.pushHud(performance.now(), true);
    }
  }

  private render(alpha: number): void {
    const { sim } = this;
    if (sim && this.view && this.previous && this.current) {
      const dtSeconds = this.engine.getDeltaTime() / 1000;
      this.view.update(this.previous, this.current, alpha, dtSeconds);
      followAction(this.camera, this.current, this.controlled, dtSeconds, this.snapCamera);
      this.snapCamera = false;
      this.fx.apply(this.camera, dtSeconds);
      const me = this.current.players[this.controlled];
      if (me && useGame.getState().screen === 'playing') this.arrow.update(me.x, me.z);
      else this.arrow.hide();

      const now = performance.now();
      this.pushHud(now, false);
      this.checkFullTime(now);
    }
    this.scene.render();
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
    const { sim } = this;
    if (!sim || sim.phase !== 'ended' || useGame.getState().screen !== 'playing') return;

    this.endedAtMs ??= now;
    if (now - this.endedAtMs < RESULT_DELAY_MS) return;

    const store = useGame.getState();
    store.setResult({ score: [sim.goals[0], sim.goals[1]], winner: sim.winner, goldenGoal: sim.goldenGoal });
    store.setScreen('result');
  }

  private pushHud(now: number, force: boolean): void {
    const { sim } = this;
    const me = sim?.players[this.controlled];
    if (!sim || !me) return;
    if (!force && now - this.lastHudMs < HUD_INTERVAL_MS) return;
    this.lastHudMs = now;

    const hud: HudState = {
      phase: sim.phase,
      countdown: sim.phase === 'countdown' ? Math.ceil(sim.phaseRemainingTicks / TICK_RATE) : 0,
      clockSeconds: sim.clockSeconds,
      goldenGoal: sim.goldenGoal,
      score: [sim.goals[0], sim.goals[1]],
      stamina: me.stamina / me.stats.staminaMax,
      sprintLocked: me.sprintLocked,
      health: Math.max(0, me.health) / me.stats.maxHealth,
      charge: me.shootCharge / me.stats.fullChargeTicks,
      down: me.down > 0,
      slot: me.slot,
      characterName: findCharacter(me.characterId)?.name ?? '',
      orb: me.orb === null ? null : (findPowerUp(me.orb)?.name ?? null),
      signature: me.signatureId === null ? null : { name: findSignature(me.signatureId)?.name ?? '', ready: me.star },
      effects: POWER_UPS.filter((powerUp) => me.effects[powerUp.effect] > 0).map((powerUp) => powerUp.name),
    };
    useGame.getState().setHud(hud);
  }
}
