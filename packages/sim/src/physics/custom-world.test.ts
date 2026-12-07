import { describe, expect, it } from 'vitest';
import { DEFAULT_ARENA, goalScoredBy } from '../arena';
import { BALL, TICK_SECONDS } from '../tuning';
import { CustomPhysicsWorld } from './custom-world';

function setup(position: [number, number, number], velocity: [number, number, number]) {
  const world = new CustomPhysicsWorld(DEFAULT_ARENA);
  const id = world.addBall(0, 5, 0);
  world.setBall(id, position, velocity);
  const ball = () => {
    const state = world.getBall(id);
    if (!state) throw new Error('ball missing');
    return state;
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_SECONDS); i++) world.step(TICK_SECONDS);
  };
  return { world, ball, run };
}

describe('CustomPhysicsWorld', () => {
  it('bounces a dropped ball and settles on the ground', () => {
    const { ball, run } = setup([0, 4, 0], [0, 0, 0]);
    run(0.8);
    expect(ball().y).toBeGreaterThanOrEqual(BALL.radius);
    run(6);
    expect(ball().y).toBeCloseTo(BALL.radius, 5);
    expect(ball().vy).toBe(0);
  });

  it('rolls to a stop under rolling deceleration', () => {
    const { ball, run } = setup([0, BALL.radius, 0], [0, 0, 6]);
    run(4);
    expect(ball().vz).toBe(0);
    // v² / (2a)
    expect(ball().z).toBeCloseTo(36 / (2 * BALL.rollingDeceleration), 0);
  });

  it('keeps a hard shot inside the side boards', () => {
    const { ball, run } = setup([0, BALL.radius, 0], [40, 0, 0]);
    run(2);
    expect(Math.abs(ball().x)).toBeLessThanOrEqual(DEFAULT_ARENA.halfWidth - BALL.radius + 1e-6);
    expect(ball().vx).toBeLessThan(0);
  });

  it('bounces off the end wall beside the goal mouth', () => {
    const { ball, run } = setup([10, BALL.radius, 20], [0, 0, 30]);
    run(1.5);
    expect(ball().z).toBeLessThanOrEqual(DEFAULT_ARENA.halfLength - BALL.radius + 1e-6);
    expect(ball().vz).toBeLessThan(0);
  });

  it('bounces off the wall above the crossbar', () => {
    const { ball, run } = setup([0, 4, 20], [0, 0, 30]);
    run(0.6);
    expect(ball().z).toBeLessThanOrEqual(DEFAULT_ARENA.halfLength - BALL.radius + 1e-6);
  });

  it('lets a ball through the goal mouth, where it counts as a goal before the back net', () => {
    const { world, ball } = setup([0, 1, 20], [0, 0, 30]);
    let scoredAt: { z: number } | undefined;
    for (let i = 0; i < 60 && !scoredAt; i++) {
      world.step(TICK_SECONDS);
      const { x, y, z } = ball();
      if (goalScoredBy(DEFAULT_ARENA, x, y, z, BALL.radius) === 0) scoredAt = { z };
    }
    expect(scoredAt).toBeDefined();
    expect(scoredAt?.z).toBeLessThan(DEFAULT_ARENA.halfLength + DEFAULT_ARENA.goalDepth);
  });

  it('keeps a ball in the goal box from leaving through the back or sides', () => {
    const { ball, run } = setup([0, 1, 33], [0, 0, 40]);
    run(0.2);
    expect(ball().z).toBeLessThanOrEqual(DEFAULT_ARENA.halfLength + DEFAULT_ARENA.goalDepth);
  });

  it('restores a snapshot and replays identically', () => {
    const first = setup([0, 2, 0], [5, 3, 9]);
    first.run(0.5);
    const snapshot = first.world.snapshot();
    first.run(2);
    const expected = { ...first.ball() };

    const second = setup([0, 0, 0], [0, 0, 0]);
    second.world.restore(snapshot);
    second.run(2);
    expect(second.ball()).toEqual(expected);
  });
});

describe('impact reporting', () => {
  it.each([
    ['post', DEFAULT_ARENA.goalHalfWidth, 1],
    ['bar', 0, DEFAULT_ARENA.goalHeight + 0.01],
    ['board', DEFAULT_ARENA.goalHalfWidth + 2, 1],
  ] as const)('reports a single %s hit without changing the rebound', (surface, x, y) => {
    const position: [number, number, number] = [x, y, DEFAULT_ARENA.halfLength - BALL.radius - 0.05];
    const { world } = setup(position, [0, 0, 25]);
    const control = setup(position, [0, 0, 25]);
    const contacts: string[] = [];
    world.step(TICK_SECONDS, (kind) => contacts.push(kind));
    control.world.step(TICK_SECONDS);
    expect(contacts).toEqual([surface]);
    expect(world.snapshot()).toEqual(control.world.snapshot());
  });

  it('reports real bounces and ignores resting contact', () => {
    const contacts: string[] = [];
    for (const vy of [-5, 0]) {
      const { world } = setup([0, BALL.radius, 0], [0, vy, 0]);
      world.step(TICK_SECONDS, (kind) => contacts.push(kind));
    }
    expect(contacts).toEqual(['grass']);
  });
});
