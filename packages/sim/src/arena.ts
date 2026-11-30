/**
 * Arena geometry in metres. X runs across the pitch, Z along it and Y is up.
 * Team 0 defends the -Z goal and attacks +Z; team 1 is the opposite.
 */
export interface ArenaConfig {
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly goalHalfWidth: number;
  readonly goalHeight: number;
  readonly goalDepth: number;
  readonly ceilingHeight: number;
}

export const DEFAULT_ARENA: ArenaConfig = {
  halfWidth: 20,
  halfLength: 32,
  goalHalfWidth: 4,
  goalHeight: 2.6,
  goalDepth: 2.5,
  ceilingHeight: 14,
};

/** Axis-aligned static box. */
export interface Box {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

const WALL = 1;
const TOP = 1000;

function box(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): Box {
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

/**
 * Boards, end walls with a goal mouth, the goal nets and a ceiling.
 * Walls are tall, so the ball never leaves play; the ceiling stops it flying away.
 */
export function buildArenaBoxes(arena: ArenaConfig): Box[] {
  const { halfWidth: w, halfLength: l, goalHalfWidth: gw, goalHeight: gh, goalDepth: gd, ceilingHeight: ch } = arena;
  const boxes: Box[] = [];

  for (const side of [-1, 1] as const) {
    const lo = side < 0 ? -w - WALL : w;
    boxes.push(box(lo, lo + WALL, 0, TOP, -l - gd - WALL, l + gd + WALL));

    const zLo = side < 0 ? -l - WALL : l;
    // End wall either side of the goal mouth, and above the crossbar.
    boxes.push(box(-w, -gw, 0, TOP, zLo, zLo + WALL));
    boxes.push(box(gw, w, 0, TOP, zLo, zLo + WALL));
    boxes.push(box(-gw, gw, gh, TOP, zLo, zLo + WALL));

    // Goal box: side nets, roof and back net.
    const netLo = side < 0 ? -l - gd : l;
    const netHi = side < 0 ? -l : l + gd;
    boxes.push(box(-gw - WALL, -gw, 0, gh, netLo, netHi));
    boxes.push(box(gw, gw + WALL, 0, gh, netLo, netHi));
    boxes.push(box(-gw, gw, gh, gh + WALL, netLo, netHi));
    const backLo = side < 0 ? -l - gd - WALL : l + gd;
    boxes.push(box(-gw, gw, 0, gh, backLo, backLo + WALL));
  }

  boxes.push(box(-w - WALL, w + WALL, ch, ch + WALL, -l - gd - WALL, l + gd + WALL));
  return boxes;
}

/** The team that scores when the ball is in the goal at the given end, or undefined if it is not in a goal. */
export function goalScoredBy(arena: ArenaConfig, x: number, y: number, z: number, ballRadius: number): 0 | 1 | undefined {
  if (Math.abs(x) >= arena.goalHalfWidth || y >= arena.goalHeight) return undefined;
  if (z > arena.halfLength + ballRadius) return 0;
  if (z < -arena.halfLength - ballRadius) return 1;
  return undefined;
}
