import type { PlayerView, ViewState } from '@spf/sim';

/** Things further apart than this between two snapshots were teleported (a kick-off reset), not moved. */
export const TELEPORT_DISTANCE = 4;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const jumped = (a: { x: number; z: number }, b: { x: number; z: number }): boolean =>
  Math.hypot(b.x - a.x, b.z - a.z) > TELEPORT_DISTANCE;

function blendPlayer(a: PlayerView, b: PlayerView, t: number): PlayerView {
  const nearer = t < 0.5 ? a : b;
  // A player that appeared or vanished (invisibility) has nothing to blend with.
  if (a.invisible !== b.invisible || jumped(a, b)) return nearer;

  const facingX = lerp(a.facingX, b.facingX, t);
  const facingZ = lerp(a.facingZ, b.facingZ, t);
  const length = Math.hypot(facingX, facingZ);
  return {
    ...nearer,
    x: lerp(a.x, b.x, t),
    z: lerp(a.z, b.z, t),
    facingX: length > 1e-6 ? facingX / length : b.facingX,
    facingZ: length > 1e-6 ? facingZ / length : b.facingZ,
    speed: lerp(a.speed, b.speed, t),
  };
}

/** Anything with an id in both states moves smoothly. Anything in only one is taken as it is in the nearer one. */
function blendById<T extends { id: number; x: number; z: number }>(before: readonly T[], after: readonly T[], t: number, move: (a: T, b: T) => T): T[] {
  const [nearer, farther] = t < 0.5 ? [before, after] : [after, before];
  if (!nearer.length) return [];
  const byId = new Map(farther.map((item) => [item.id, item]));
  return nearer.map((item) => {
    const other = byId.get(item.id);
    if (!other || jumped(item, other)) return item;
    return t < 0.5 ? move(item, other) : move(other, item);
  });
}

/**
 * The state `t` of the way from `a` to `b` (0 to 1). The renderer draws the connection between two server snapshots
 * this way, so 30 snapshots a second look like a smooth 60.
 */
export function blendViews(a: ViewState, b: ViewState, t: number): ViewState {
  const nearer = t < 0.5 ? a : b;
  return {
    goal: a.goal && b.goal && a.goal.tick === b.goal.tick
      ? { ...a.goal, elapsedTicks: lerp(a.goal.elapsedTicks, b.goal.elapsedTicks, t) }
      : nearer.goal,
    players: a.players.length === b.players.length ? a.players.map((player, index) => blendPlayer(player, b.players[index] ?? player, t)) : nearer.players,
    balls: blendById(a.balls, b.balls, t, (from, to) => ({
      ...to,
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
      z: lerp(from.z, to.z, t),
      vx: lerp(from.vx, to.vx, t),
      vz: lerp(from.vz, to.vz, t),
    })),
    pickups: nearer.pickups,
    walls: nearer.walls,
    decoys: blendById(a.decoys, b.decoys, t, (from, to) => ({ ...to, x: lerp(from.x, to.x, t), z: lerp(from.z, to.z, t) })),
  };
}
