import type { AbstractEngine, ArcRotateCamera, Scene } from '@babylonjs/core';
import { BotDriver, COMBAT, FixedStepLoop, KEEPER_SLOT, KICK, PLAYER, Simulation, type SimEvent } from '@spf/sim';
import { followAction, resetCamera } from './camera';
import type { KeyboardInput } from './input';
import { captureView, MatchView, type ViewState } from './match-view';
import { useGame, type HudState, type PositionChoice } from './store';

const SIM_STEP_MS = 1000 / 60;
const MAX_STEPS_PER_FRAME = 5;
const HUD_INTERVAL_MS = 100;
/** Pause after full time before the result screen, so the final moments are visible. */
const RESULT_DELAY_MS = 1500;
const HUMAN_TEAM = 0;

export interface MatchConfig {
  readonly seconds: number;
  readonly position: PositionChoice;
  readonly seed: number;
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

  constructor(
    private readonly engine: AbstractEngine,
    private readonly scene: Scene,
    private readonly camera: ArcRotateCamera,
    private readonly input: KeyboardInput,
  ) {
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
    this.sim = new Simulation({ seed: config.seed, matchSeconds: config.seconds });
    this.bots = new BotDriver(config.seed);
    this.controlled = this.pickSlot(config);
    this.view = new MatchView(
      this.scene,
      this.sim.players.map((p) => ({ team: p.team, keeper: p.role === 'keeper' })),
      this.controlled,
    );
    this.previous = this.current = captureView(this.sim);
    this.snapCamera = true;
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
    useGame.getState().setScreen('menu');
  }

  private pickSlot(config: MatchConfig): number {
    if (config.position !== 'random') return this.slotToIndex(config.position);
    // Seeded from the match seed, so a rematch with the same seed gives the same position.
    return this.slotToIndex(1 + (config.seed % 4));
  }

  private slotToIndex(slot: number): number {
    const index = this.sim?.players.findIndex((p) => p.team === HUMAN_TEAM && p.slot === slot) ?? -1;
    return index >= 0 ? index : (this.sim?.players.findIndex((p) => p.team === HUMAN_TEAM && p.slot !== KEEPER_SLOT) ?? 0);
  }

  private step(): void {
    const { sim, bots } = this;
    if (!sim || !bots || useGame.getState().screen !== 'playing') return;

    const human = new Map([[this.controlled, this.input.read()]]);
    const events = sim.step(bots.commands(sim, human));

    this.previous = this.current;
    this.current = captureView(sim);
    this.handleEvents(events);
  }

  private handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    this.pushHud(performance.now(), true);
  }

  private render(alpha: number): void {
    const { sim } = this;
    if (sim && this.view && this.previous && this.current) {
      this.view.update(this.previous, this.current, alpha);
      followAction(this.camera, this.current, this.controlled, this.engine.getDeltaTime() / 1000, this.snapCamera);
      this.snapCamera = false;

      const now = performance.now();
      this.pushHud(now, false);
      this.checkFullTime(now);
    }
    this.scene.render();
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
      countdown: sim.phase === 'countdown' ? Math.ceil(sim.phaseRemainingTicks / 60) : 0,
      clockSeconds: sim.clockSeconds,
      goldenGoal: sim.goldenGoal,
      score: [sim.goals[0], sim.goals[1]],
      stamina: me.stamina / PLAYER.staminaMax,
      sprintLocked: me.sprintLocked,
      health: Math.max(0, me.health) / COMBAT.maxHealth,
      charge: me.shootCharge / KICK.fullChargeTicks,
      down: me.down > 0,
      slot: me.slot,
    };
    useGame.getState().setHud(hud);
  }
}
