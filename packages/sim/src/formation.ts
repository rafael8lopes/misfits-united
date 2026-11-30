import type { ArenaConfig } from './arena';
import { PLAYER } from './tuning';

export type TeamId = 0 | 1;
export type Role = 'keeper' | 'outfield';

export const KEEPER_SLOT = 0;
export const STRIKER_SLOT = 4;
/** Outfield players per team, in slots 1 to 4. The keeper is always generic. */
export const OUTFIELD_SLOTS = 4;

export const SLOT_NAMES = ['Goalkeeper', 'Defender', 'Left midfielder', 'Right midfielder', 'Striker'] as const;

interface FormationSlot {
  /** Fraction of half the pitch width, positive to the team's right-hand side. */
  readonly x: number;
  /** Fraction of half the pitch length from the halfway line; negative is toward the team's own goal. */
  readonly z: number;
  /** Where the slot stands at kick-off, always in its own half. */
  readonly kickoffZ: number;
}

/** One defender, two midfielders and a striker in front of the keeper. */
const FORMATION: readonly FormationSlot[] = [
  { x: 0, z: -0.92, kickoffZ: -0.92 },
  { x: 0, z: -0.5, kickoffZ: -0.5 },
  { x: -0.5, z: -0.12, kickoffZ: -0.25 },
  { x: 0.5, z: -0.12, kickoffZ: -0.25 },
  { x: 0, z: 0.3, kickoffZ: -0.12 },
];

export function roleOf(slot: number): Role {
  return slot === KEEPER_SLOT ? 'keeper' : 'outfield';
}

/** Sign that turns team-relative coordinates into world coordinates: team 0 attacks +Z, team 1 attacks -Z. */
export function attackSign(team: TeamId): 1 | -1 {
  return team === 0 ? 1 : -1;
}

export function homePosition(arena: ArenaConfig, team: TeamId, slot: number): { x: number; z: number } {
  const spot = formationSlot(slot);
  return toWorld(arena, team, spot.x, spot.z);
}

export function kickoffPosition(arena: ArenaConfig, team: TeamId, slot: number): { x: number; z: number } {
  const spot = formationSlot(slot);
  return toWorld(arena, team, spot.x, spot.kickoffZ);
}

function formationSlot(slot: number): FormationSlot {
  const spot = FORMATION[slot];
  if (!spot) throw new RangeError(`No formation slot ${slot}`);
  return spot;
}

/** Converts team-relative fractions of the half pitch into world metres. */
function toWorld(arena: ArenaConfig, team: TeamId, x: number, z: number): { x: number; z: number } {
  const sign = attackSign(team);
  return { x: sign * x * arena.halfWidth, z: sign * z * arena.halfLength };
}

/** Where the kicking team's striker stands so the carried ball sits exactly on the centre spot. */
export function kickoffStrikerPosition(team: TeamId): { x: number; z: number } {
  return { x: 0, z: -attackSign(team) * PLAYER.carryDistance };
}
