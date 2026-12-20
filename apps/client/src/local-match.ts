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
  readonly simulation: Simulation;
  private readonly bots: BotDriver;

  constructor(config: MatchConfig) {
    this.simulation = new Simulation({
      seed: config.seed,
      matchSeconds: config.seconds,
      lineups: lineupsFor(config.seed, config.team),
    });
    this.bots = new BotDriver(config.seed);
    this.controlled = playerIndex(this.simulation, this.team, humanSlot(config));
    this.looks = captureLooks(this.simulation);
    this.nicknames = this.looks.map(() => null);
  }

  step(input: PlayerCommand): readonly SimEvent[] {
    const commands = this.bots.commands(this.simulation, new Map([[this.controlled, input]]));
    return this.simulation.step(commands);
  }

  /** Plays ahead with bots on every player. Development and tests only. */
  fastForward(ticks: number): void {
    const { simulation, bots } = this;
    for (let i = 0; i < ticks && simulation.phase !== 'ended'; i++) simulation.step(bots.commands(simulation));
  }

  view(): ViewState {
    return captureView(this.simulation);
  }

  hud(): HudState {
    const me = this.simulation.players[this.controlled];
    if (!me) throw new Error('The controlled player is missing');

    return buildHud(captureStatus(this.simulation), captureSelf(me), this.looks[this.controlled], me.star);
  }

  result(): MatchResult | null {
    const { simulation } = this;
    if (simulation.phase !== 'ended') return null;
    return { score: [...simulation.goals], winner: simulation.winner, goldenGoal: simulation.goldenGoal };
  }
}
