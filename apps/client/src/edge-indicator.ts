export interface EdgeIndicator {
  /** Pixel position on the edge of the safe area. */
  readonly x: number;
  readonly y: number;
  /** Direction toward the target in radians, 0 pointing right and increasing clockwise on screen. */
  readonly angle: number;
}

/**
 * Where to draw an arrow for a target at screen position (x, y), or null when it is inside the safe area.
 * The arrow sits on the rectangle inset by `margin` and points from the screen centre toward the target.
 */
export function edgeIndicator(x: number, y: number, width: number, height: number, margin: number): EdgeIndicator | null {
  const cx = width / 2;
  const cy = height / 2;
  const dx = x - cx;
  const dy = y - cy;
  const halfW = cx - margin;
  const halfH = cy - margin;
  if (Math.abs(dx) <= halfW && Math.abs(dy) <= halfH) return null;

  const scale = Math.min(halfW / Math.max(Math.abs(dx), 1e-6), halfH / Math.max(Math.abs(dy), 1e-6));
  return { x: cx + dx * scale, y: cy + dy * scale, angle: Math.atan2(dy, dx) };
}
