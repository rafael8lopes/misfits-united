import { Color3, NullEngine, Scene } from '@babylonjs/core';
import { expect, it } from 'vitest';
import { Materials } from './materials';
import { iceWall, smokeRings } from './power-art';

it.each([
  [8, 1],
  [1, 8],
])('keeps the painted %i × %i ice wall aligned with its collision box', (width, depth) => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const material = new Materials(scene).glow('test', Color3.White());
    const wall = { id: 1, minX: -4, maxX: -4 + width, minZ: 5, maxZ: 5 + depth, height: 3 };
    const mesh = iceWall(scene, wall, material);
    mesh.computeWorldMatrix(true);
    const bounds = mesh.getBoundingInfo().boundingBox;
    expect(bounds.minimumWorld.x).toBeCloseTo(wall.minX);
    expect(bounds.maximumWorld.x).toBeCloseTo(wall.maxX);
    expect(bounds.minimumWorld.z).toBeCloseTo(wall.minZ);
    expect(bounds.maximumWorld.z).toBeCloseTo(wall.maxZ);
    expect(bounds.minimumWorld.y).toBeCloseTo(0);
    expect(bounds.maximumWorld.y).toBeCloseTo(wall.height);
  } finally {
    engine.dispose();
  }
});

it('keeps the smoke behind each moving double and clears it on expiry', () => {
  const engine = new NullEngine();
  try {
    const scene = new Scene(engine);
    const smoke = smokeRings(scene, new Materials(scene).glow('test', Color3.White()));
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const decoy = { id: 1, x: -7, z: 3, team: 0 as const, vx: 10 * Math.sin(yaw), vz: 10 * Math.cos(yaw) };
      smoke.update(decoy, yaw, 0.41);
      expect(scene.meshes).toHaveLength(2);
      for (const { position: p } of scene.meshes) expect((p.x - decoy.x) * decoy.vx + (p.z - decoy.z) * decoy.vz).toBeLessThan(0);
    }
    smoke.dispose();
    expect(scene.meshes).toHaveLength(0);
  } finally {
    engine.dispose();
  }
});
