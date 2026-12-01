import { findCharacter, findPowerUp, findSignature, POWER_UPS } from '@spf/content';
import { BotDriver, lineupsFor, OUTFIELD_SLOTS, Simulation, TICK_RATE, type PlayerCommand, type SimEvent } from '@spf/sim';
import type { MatchConfig, MatchResult, MatchSource } from './match-source';
import type { PlayerLook } from './match-view';
import type { HudState } from './store';
import { captureView, type ViewState } from './view-state';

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

    return {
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
  }

  result(): MatchResult | null {
    const { sim } = this;
    if (sim.phase !== 'ended') return null;
    return { score: [sim.goals[0], sim.goals[1]], winner: sim.winner, goldenGoal: sim.goldenGoal };
  }
}
