import { NEUTRAL_COMMAND, type PlayerCommand } from '../commands';
import { clamp } from '../math';

export interface Point {
  readonly x: number;
  readonly z: number;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** The item closest to `from` among those passing `include`, or undefined when none do. Ties go to the first. */
export function nearest<T extends Point>(from: Point, items: readonly T[], include: (item: T) => boolean = () => true): T | undefined {
  let best: T | undefined;
  let bestDistance = Infinity;
  for (const item of items) {
    if (!include(item)) continue;
    const gap = distance(from, item);
    if (gap < bestDistance) {
      best = item;
      bestDistance = gap;
    }
  }
  return best;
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
