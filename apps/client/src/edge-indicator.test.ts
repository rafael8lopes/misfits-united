import { describe, expect, it } from 'vitest';
import { edgeIndicator } from './edge-indicator';

describe('edgeIndicator', () => {
  it('shows nothing while the target is inside the safe area', () => {
    expect(edgeIndicator(600, 400, 1200, 800, 40)).toBeNull();
    expect(edgeIndicator(1159, 41, 1200, 800, 40)).toBeNull();
  });

  it('pins the arrow to the right edge and points right', () => {
    const arrow = edgeIndicator(2000, 400, 1200, 800, 40);
    expect(arrow?.x).toBeCloseTo(1160);
    expect(arrow?.y).toBeCloseTo(400);
    expect(arrow?.angle).toBeCloseTo(0);
  });

  it('slides along the edge on the line toward a target past a corner', () => {
    const arrow = edgeIndicator(-600, -400, 1200, 800, 40);
    expect(arrow?.x).toBeCloseTo(60);
    expect(arrow?.y).toBeCloseTo(40);
    expect(arrow?.angle).toBeCloseTo(Math.atan2(-800, -1200));
  });

  it('handles a target behind the camera by still placing the arrow on the edge', () => {
    const arrow = edgeIndicator(600, 2000, 1200, 800, 40);
    expect(arrow?.y).toBeCloseTo(760);
  });
});
