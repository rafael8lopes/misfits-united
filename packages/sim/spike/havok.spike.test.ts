import HavokPhysics from '@babylonjs/havok';
import {
  HavokPlugin,
  MeshBuilder,
  NullEngine,
  PhysicsAggregate,
  PhysicsShapeType,
  Scene,
  Vector3,
  type TransformNode,
} from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * M1 spike for decision A10: can Havok stand in for the custom ball solver?
 * It checks what the simulation needs: repeatable results, restoring state from a snapshot, and step cost.
 */

const STEP = 1 / 60;

interface BallRig {
  ball: TransformNode;
  step(): void;
  state(): number[];
  restore(state: number[]): void;
  dispose(): void;
}

async function createRig(): Promise<BallRig> {
  const file = readFileSync(
    fileURLToPath(new URL('../node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm', import.meta.url)),
  );
  const wasmBinary = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const havok = await HavokPhysics({ wasmBinary });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const plugin = new HavokPlugin(true, havok);
  scene.enablePhysics(new Vector3(0, -12, 0), plugin);

  const ground = MeshBuilder.CreateBox('ground', { width: 100, height: 1, depth: 100 }, scene);
  ground.position.y = -0.5;
  new PhysicsAggregate(ground, PhysicsShapeType.BOX, { mass: 0, restitution: 0.6, friction: 0.3 }, scene);

  const ball = MeshBuilder.CreateSphere('ball', { diameter: 0.7 }, scene);
  ball.position.set(0, 3, 0);
  const aggregate = new PhysicsAggregate(ball, PhysicsShapeType.SPHERE, { mass: 0.43, restitution: 0.6, friction: 0.3 }, scene);
  aggregate.body.setLinearVelocity(new Vector3(4, 2, 9));

  return {
    ball,
    step: () => plugin.executeStep(STEP, [aggregate.body]),
    state: () => {
      const v = aggregate.body.getLinearVelocity();
      const w = aggregate.body.getAngularVelocity();
      return [ball.position.x, ball.position.y, ball.position.z, v.x, v.y, v.z, w.x, w.y, w.z];
    },
    restore: (s) => {
      const [x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0] = s;
      aggregate.body.disablePreStep = false;
      ball.position.set(x, y, z);
      aggregate.body.setLinearVelocity(new Vector3(vx, vy, vz));
      aggregate.body.setAngularVelocity(new Vector3(wx, wy, wz));
      plugin.executeStep(0, [aggregate.body]);
    },
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

function run(rig: BallRig, steps: number): number[] {
  for (let i = 0; i < steps; i++) rig.step();
  return rig.state();
}

function maxDifference(a: number[], b: number[]): number {
  return Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? 0))));
}

describe('Havok spike (A10)', () => {
  it('gives identical results on repeated runs in the same process', async () => {
    const first = await createRig();
    const second = await createRig();
    const a = run(first, 300);
    const b = run(second, 300);
    first.dispose();
    second.dispose();
    expect(maxDifference(a, b)).toBe(0);
  }, 30_000);

  it('does not restore exactly from a position and velocity snapshot', async () => {
    const reference = await createRig();
    run(reference, 100);
    const snapshot = reference.state();
    const expected = run(reference, 200);

    const restored = await createRig();
    restored.restore(snapshot);
    const actual = run(restored, 200);
    reference.dispose();
    restored.dispose();

    const drift = maxDifference(expected, actual);
    process.stdout.write(`[havok spike] restore drift after 200 steps: ${drift}\n`);
    // Havok keeps solver state (contacts, sleeping) that position and velocity alone cannot capture.
    expect(drift).toBeGreaterThan(0);
  }, 30_000);

  it('measures the cost of a step for one ball', async () => {
    const rig = await createRig();
    run(rig, 60);
    const start = performance.now();
    run(rig, 10_000);
    const perStepMs = (performance.now() - start) / 10_000;
    rig.dispose();
    process.stdout.write(`[havok spike] ${perStepMs.toFixed(4)} ms per step\n`);
    expect(perStepMs).toBeLessThan(2);
  }, 60_000);
});
