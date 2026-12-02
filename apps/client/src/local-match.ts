import {
  BotDriver,
  captureLooks,
  captureSelf,
  captureStatus,
  captureView,
  lineupsFor,
  OUTFIELD_SLOTS,
  playerIndex,
  Simulation,
  type PlayerCommand,
  type PlayerLook,
  type SimEvent,
  type ViewState,
} from '@spf/sim';
import { buildHud } from './hud';
import type { MatchConfig, MatchResult, MatchSource } from './match-source';
import type { HudState } from './store';

export const HUMAN_TEAM = 0;

/** The human's slot. A random position is derived from the seed, so it is repeatable. */
const humanSlot = (config: MatchConfig): number => (config.position === 'random' ? 1 + (config.seed % OUTFIELD_SLOTS) : config.position);

/** A match played entirely in the browser: the simulation, its bots, and one human. */
export class LocalMatch implements MatchSource {
  readonly looks: readonly PlayerLook[];
  readonly nicknames: readonly null[];
  readonly controlled: number;
  readonly team = HUMAN_TEAM;
  readonly pausable = true;
  private readonly sim: Simulation;
  private readonly bots: BotDriver;

  constructor(config: MatchConfig) {
    this.sim = new Simulation({
      seed: config.seed,
      matchSeconds: config.seconds,
      lineups: lineupsFor(config.seed, config.team),
    });
    this.bots = new BotDriver(config.seed);
    this.controlled = playerIndex(this.sim, HUMAN_TEAM, humanSlot(config));
    this.looks = captureLooks(this.sim);
    this.nicknames = this.looks.map(() => null);
  }

  /** The running simulation, exposed so end-to-end tests can read it. */
  get simulation(): Simulation {
    return this.sim;
  }

  step(input: PlayerCommand): readonly SimEvent[] {
    return this.sim.step(this.bots.commands(this.sim, new Map([[this.controlled, input]])));
  }

  /** Plays ahead with bots on every player. Development and tests only. */
  fastForward(ticks: number): void {
    for (let i = 0; i < ticks && this.sim.phase !== 'ended'; i++) this.sim.step(this.bots.commands(this.sim));
  }

  view(): ViewState {
    return captureView(this.sim);
  }

  hud(): HudState {
    const me = this.sim.players[this.controlled];
    if (!me) throw new Error('The controlled player is missing');

    return buildHud(captureStatus(this.sim), captureSelf(me), {
      team: HUMAN_TEAM,
      slot: me.slot,
      characterId: me.characterId,
      signatureId: me.signatureId,
      star: me.star,
      spectating: false,
    });
  }

  result(): MatchResult | null {
    const status = captureStatus(this.sim);
    if (status.phase !== 'ended') return null;
    return { score: status.score, winner: status.winner, goldenGoal: status.goldenGoal };
  }
}
