import { describe, expect, it } from 'vitest';
import { CAMERA_ALPHA, computeRigPose, screenToWorld, smooth, teamCameraAlpha } from './camera-rig';

describe('screenToWorld', () => {
  it('maps screen up to away from the camera', () => {
    // The camera sits at +X, -Z looking toward -X, +Z.
    const up = screenToWorld(0, 1);
    expect(up.x).toBeLessThan(0);
    expect(up.z).toBeGreaterThan(0);
  });

  it('maps up + right to straight down the pitch (+Z) at 45 degrees', () => {
    const { x, z } = screenToWorld(1, 1, -Math.PI / 4);
    expect(x).toBeCloseTo(0, 10);
    expect(z).toBeCloseTo(Math.SQRT2, 10);
  });

  it('maps up + right toward the opposing goal for both teams', () => {
    for (const team of [0, 1] as const) {
      const direction = screenToWorld(1, 1, teamCameraAlpha(team));
      expect(direction.x).toBeCloseTo(0);
      expect(direction.z).toBeCloseTo(team === 0 ? Math.SQRT2 : -Math.SQRT2);
    }
  });

  it('keeps right perpendicular to up', () => {
    const up = screenToWorld(0, 1, CAMERA_ALPHA);
    const right = screenToWorld(1, 0, CAMERA_ALPHA);
    expect(up.x * right.x + up.z * right.z).toBeCloseTo(0, 10);
  });
});

describe('computeRigPose', () => {
  const still = { vx: 0, vz: 0 };

  it('focuses on the ball', () => {
    const pose = computeRigPose({ ball: { x: 5, z: -3, ...still }, player: { x: 5, z: -3 } });
    expect(pose.x).toBe(5);
    expect(pose.z).toBe(-3);
  });

  it('looks ahead in the direction the ball travels, up to a limit', () => {
    const pose = computeRigPose({ ball: { x: 0, z: 0, vx: 0, vz: 100 }, player: { x: 0, z: 0 } });
    expect(pose.z).toBeGreaterThan(0);
    expect(pose.z).toBeLessThanOrEqual(6);
  });

  it('zooms out as the character gets farther from the ball, within limits', () => {
    const near = computeRigPose({ ball: { x: 0, z: 0, ...still }, player: { x: 1, z: 0 } });
    const far = computeRigPose({ ball: { x: 0, z: 0, ...still }, player: { x: 20, z: 0 } });
    const farthest = computeRigPose({ ball: { x: 0, z: 0, ...still }, player: { x: 500, z: 0 } });
    expect(far.radius).toBeGreaterThan(near.radius);
    expect(farthest.radius).toBe(72);
  });
});

describe('smooth', () => {
  it('moves toward the target without overshooting and is frame-rate independent', () => {
    const oneStep = smooth(0, 10, 8, 1 / 30);
    const twoSteps = smooth(smooth(0, 10, 8, 1 / 60), 10, 8, 1 / 60);
    expect(oneStep).toBeGreaterThan(0);
    expect(oneStep).toBeLessThan(10);
    expect(twoSteps).toBeCloseTo(oneStep, 10);
  });
});
