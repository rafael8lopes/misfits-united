import { findCharacter, findPowerUp, findSignature } from '@spf/content';
import {
  BotDriver,
  captureSelf,
  captureStatus,
  captureView,
  lineupsFor,
  OUTFIELD_SLOTS,
  Simulation,
  TICK_RATE,
  type PlayerCommand,
  type SimEvent,
  type ViewState,
} from '@spf/sim';
import type { MatchConfig, MatchResult, MatchSource } from './match-source';
import type { PlayerLook } from './match-view';
import type { HudState } from './store';

export const HUMAN_TEAM = 0;

/** Index of the player the human controls. A random position is derived from the seed, so it is repeatable. */
function controlledIndex(sim: Simulation, config: MatchConfig): number {
  const slot = config.position === 'random' ? 1 + (config.seed % OUTFIELD_SLOTS) : config.position;
  const index = sim.players.findIndex((p) => p.team === HUMAN_TEAM && p.slot === slot);
  if (index < 0) throw new Error(`No player in slot ${slot} for the human team`);
  return index;
}

/** A match played entirely in the browser: the simulation, its bots, and one human. */
export class LocalMatch implements MatchSource {
  readonly looks: readonly PlayerLook[];
  readonly controlled: number;
  private readonly sim: Simulation;
  private readonly bots: BotDriver;

  constructor(config: MatchConfig) {
    this.sim = new Simulation({
      seed: config.seed,
      matchSeconds: config.seconds,
      lineups: lineupsFor(config.seed, config.team),
    });
    this.bots = new BotDriver(config.seed);
    this.controlled = controlledIndex(this.sim, config);
    this.looks = this.sim.players.map((p) => ({ team: p.team, keeper: p.role === 'keeper', characterId: p.characterId }));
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
    const { sim } = this;
    const me = sim.players[this.controlled];
    if (!me) throw new Error('The controlled player is missing');

    const status = captureStatus(sim);
    const self = captureSelf(me);
    return {
      phase: status.phase,
      countdown: status.phase === 'countdown' ? Math.ceil(status.phaseTicks / TICK_RATE) : 0,
      clockSeconds: status.clockSeconds,
      goldenGoal: status.goldenGoal,
      score: status.score,
      stamina: self.stamina,
      sprintLocked: self.sprintLocked,
      health: self.health,
      charge: self.charge,
      down: self.down,
      slot: me.slot,
      characterName: findCharacter(me.characterId)?.name ?? '',
      orb: self.orb === null ? null : (findPowerUp(self.orb)?.name ?? null),
      signature: me.signatureId === null ? null : { name: findSignature(me.signatureId)?.name ?? '', ready: me.star },
      effects: self.effects.map((id) => findPowerUp(id)?.name ?? id),
    };
  }

  result(): MatchResult | null {
    const status = captureStatus(this.sim);
    if (status.phase !== 'ended') return null;
    return { score: status.score, winner: status.winner, goldenGoal: status.goldenGoal };
  }
}
