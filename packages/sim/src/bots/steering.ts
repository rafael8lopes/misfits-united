import { NEUTRAL_COMMAND, type PlayerCommand } from '../commands';
import type { PlayerState } from '../types';

export interface Point {
  readonly x: number;
  readonly z: number;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Rotates a direction by an angle in radians. */
export function rotate(x: number, z: number, radians: number): Point {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - z * sin, z: x * sin + z * cos };
}

/** Unit vector from one point toward another, or zero when they coincide. */
export function direction(from: Point, to: Point): Point {
  const d = distance(from, to);
  return d < 1e-6 ? { x: 0, z: 0 } : { x: (to.x - from.x) / d, z: (to.z - from.z) / d };
}

/** Distance from a point to the segment a-b. */
export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const abX = b.x - a.x;
  const abZ = b.z - a.z;
  const lengthSq = abX * abX + abZ * abZ;
  const t = lengthSq === 0 ? 0 : clamp(((point.x - a.x) * abX + (point.z - a.z) * abZ) / lengthSq, 0, 1);
  return distance(point, { x: a.x + abX * t, z: a.z + abZ * t });
}

/** Moves toward a target and stops when close enough. */
export function moveTo(from: Point, to: Point, sprint = false, arrive = 0.5): PlayerCommand {
  if (distance(from, to) < arrive) return NEUTRAL_COMMAND;
  const dir = direction(from, to);
  return { ...NEUTRAL_COMMAND, moveX: dir.x, moveZ: dir.z, sprint };
}

export function isStanding(player: PlayerState): boolean {
  return player.down === 0;
}
