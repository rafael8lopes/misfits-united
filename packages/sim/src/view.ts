import { CURSE_EFFECT_IDS, findCurseByEffect, POWER_UPS, type CurseEffectId } from '@spf/content';
import type { TeamId } from './formation';
import type { Simulation } from './simulation';
import { MATCH, PLAYER, TICK_RATE, ticksOf, type ActionKind } from './tuning';
import type { Phase, PickupKind, PlayerState } from './types';

export interface PlayerView {
  readonly x: number;
  readonly z: number;
  readonly facingX: number;
  readonly facingZ: number;
  /** Metres per second. */
  readonly speed: number;
  readonly action: ActionKind | 'none';
  /** Holding a ball, so passes and shots go where the player faces. */
  readonly carrying: boolean;
  readonly charging: boolean;
  readonly kicking: boolean;
  /** Asking a teammate for a pass. */
  readonly calling: boolean;
  readonly down: boolean;
  /** Fraction of the knockdown still to go, from 1 just floored to 0 when up. */
  readonly downLeft: number;
  /** Fraction still to go of the freeze after a missed tackle, or 0 when not frozen. */
  readonly frozen: number;
  readonly immune: boolean;
  readonly shield: boolean;
  readonly invisible: boolean;
  readonly star: boolean;
  /** The curse the player is under, if any. */
  readonly curse: CurseEffectId | null;
  /** Throwing up right now (Nausea): standing still and bent over. */
  readonly vomiting: boolean;
}

interface BallView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly meteor: boolean;
}

export interface PickupView {
  readonly id: number;
  readonly kind: PickupKind;
  readonly x: number;
  readonly z: number;
  /** True in the last seconds before it vanishes, so it can blink. */
  readonly expiring: boolean;
}

export interface WallView {
  readonly id: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
}

export interface DecoyView {
  readonly id: number;
  readonly team: TeamId;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
}

export interface GoalView {
  readonly team: TeamId;
  /** Null for an own goal or a ball with no recorded touch. */
  readonly scorerId: number | null;
  readonly tick: number;
  readonly elapsedTicks: number;
}

/** Reconstruct the same goal clock from any snapshot, even after reconnecting. */
export function goalView(team: TeamId, scorerId: number | null, tick: number, phaseTicks: number): GoalView {
  const elapsedTicks = MATCH.celebrationTicks - phaseTicks;
  return { team, scorerId, tick: tick - elapsedTicks - 1, elapsedTicks };
}

/** A cheap copy of the parts of the simulation state the renderer draws. The renderer only ever reads. It is also what the server sends. */
export interface ViewState {
  readonly goal: GoalView | null;
  readonly players: readonly PlayerView[];
  readonly balls: readonly BallView[];
  readonly pickups: readonly PickupView[];
  readonly walls: readonly WallView[];
  readonly decoys: readonly DecoyView[];
}

/** What a character looks like and where it plays. It does not change during a match, so it is sent once. */
export interface PlayerLook {
  readonly team: TeamId;
  /** Formation slot: 0 is the goalkeeper, 1 to 4 the outfield players. */
  readonly slot: number;
  readonly keeper: boolean;
  /** Id of the character in `@spf/content`. */
  readonly characterId: string;
}

export function captureLooks(sim: Simulation): PlayerLook[] {
  return sim.players.map((p) => ({ team: p.team, slot: p.slot, keeper: p.role === 'keeper', characterId: p.characterId }));
}

/** Index of the player in a formation slot, as `view.players` and commands number them. */
export function playerIndex(sim: Simulation, team: TeamId, slot: number): number {
  const index = sim.players.findIndex((p) => p.team === team && p.slot === slot);
  if (index < 0) throw new Error(`No player in slot ${slot} of team ${team}`);
  return index;
}

/** Ticks of a fresh kick during which the kicking leg is drawn mid-swing. */
const KICK_POSE_TICKS = 8;
/** Pickups blink for this long before they expire. */
const EXPIRING_TICKS = 3 * TICK_RATE;

/** The curse a player is under. A player has at most one. */
export function activeCurse(player: PlayerState): CurseEffectId | null {
  return CURSE_EFFECT_IDS.find((effect) => player.effects[effect] > 0) ?? null;
}

export function captureView(sim: Simulation): ViewState {
  const { world, goal } = sim;
  const meteors = new Set(world.meteors.map((m) => m.ballId));

  return {
    goal: goal && goalView(goal.team, goal.scorerId, sim.tick, sim.phaseRemainingTicks),
    players: sim.players.map((p) => ({
      x: p.x,
      z: p.z,
      facingX: p.facingX,
      facingZ: p.facingZ,
      speed: goal || sim.phase === 'ended' ? 0 : Math.hypot(p.vx, p.vz),
      action: p.action,
      carrying: p.carriedBallId !== null,
      charging: p.carriedBallId !== null && p.shootCharge > 0,
      calling: p.calling,
      kicking: p.kickLockout >= PLAYER.kickLockoutTicks - KICK_POSE_TICKS,
      down: p.down > 0,
      downLeft: p.downTicks > 0 ? p.down / p.downTicks : 0,
      frozen: p.whiffTicks > 0 ? p.recovery / p.whiffTicks : 0,
      immune: p.immunity > 0,
      shield: p.effects.shield > 0,
      // Play is over and timed effects reset at kick-off. Show everyone for the celebration.
      invisible: !goal && p.effects.invisible > 0,
      star: p.star,
      curse: activeCurse(p),
      vomiting: p.retch > 0,
    })),
    balls: sim.balls.map(({ id, x, y, z, vx, vz }) => ({ id, x, y, z, vx, vz, meteor: meteors.has(id) })),
    pickups: world.pickups.map((p) => ({ id: p.id, kind: p.kind, x: p.x, z: p.z, expiring: p.ticksLeft < EXPIRING_TICKS })),
    walls: world.walls.map(({ id, minX, maxX, minZ, maxZ, height }) => ({ id, minX, maxX, minZ, maxZ, height })),
    decoys: world.decoys.map(({ id, team, x, z, vx, vz }) => ({ id, team, x, z, vx, vz })),
  };
}

/** Everything the scoreboard and banners need. */
export interface MatchStatus {
  readonly phase: Phase;
  /** Ticks left in the countdown or goal celebration. */
  readonly phaseTicks: number;
  readonly clockSeconds: number;
  readonly goldenGoal: boolean;
  readonly score: readonly [number, number];
  /** Set once the match has ended; null for a draw or while it is being played. */
  readonly winner: TeamId | null;
}

export function captureStatus(sim: Simulation): MatchStatus {
  return {
    phase: sim.phase,
    phaseTicks: sim.phaseRemainingTicks,
    clockSeconds: sim.clockSeconds,
    goldenGoal: sim.goldenGoal,
    score: [sim.goals[0], sim.goals[1]],
    winner: sim.winner,
  };
}

/** What the HUD shows about the player a human controls. Fractions run from 0 to 1 and powers are content ids. */
export interface SelfView {
  readonly stamina: number;
  readonly sprintLocked: boolean;
  readonly health: number;
  /** Shot charge. */
  readonly charge: number;
  readonly down: boolean;
  /** Frozen after a missed tackle. */
  readonly frozen: boolean;
  /** Id of the held orb power-up, if any. */
  readonly orb: string | null;
  /** Ids of the power-ups currently running. */
  readonly effects: readonly string[];
  /** The curse the character is under, if any, and the fraction of it still to run. */
  readonly curse: CurseEffectId | null;
  readonly curseLeft: number;
}

export function captureSelf(me: PlayerState): SelfView {
  const curse = activeCurse(me);
  const curseTicks = curse === null ? 0 : ticksOfCurse(curse);
  return {
    stamina: me.stamina / me.stats.staminaMax,
    sprintLocked: me.sprintLocked,
    health: Math.max(0, me.health) / me.stats.maxHealth,
    charge: me.shootCharge / me.stats.fullChargeTicks,
    down: me.down > 0,
    frozen: me.whiffTicks > 0,
    orb: me.orb,
    effects: POWER_UPS.filter((powerUp) => me.effects[powerUp.effect] > 0).map((powerUp) => powerUp.id),
    curse,
    curseLeft: curse === null || curseTicks === 0 ? 0 : Math.min(1, me.effects[curse] / curseTicks),
  };
}

function ticksOfCurse(effect: CurseEffectId): number {
  return ticksOf(findCurseByEffect(effect)?.seconds ?? 0);
}
