import { expect, it } from 'vitest';
import { NEUTRAL_COMMAND, TICK_RATE, type PlayerCommand } from '@spf/sim';
import { Tutorial } from './tutorial';

it('advances through real kicks and powers, restores possession and ignores unrelated keys', () => {
  const match = new Tutorial();
  const run = (partial: Partial<PlayerCommand>, ticks = 1) => {
    const events = [];
    for (let i = 0; i < ticks; i++) events.push(...match.step({ ...NEUTRAL_COMMAND, ...partial }));
    return events;
  };
  const settle = () => run({}, TICK_RATE);
  run({ pass: true, shoot: true, signature: true }, TICK_RATE * 15);
  expect(match.hud().lesson).toBe('Move');
  expect(match.simulation.world.pickups).toHaveLength(0);
  run({ moveX: 1 }, TICK_RATE * 2);
  expect(match.hud().lesson).toBe('Sprint');
  run({ moveX: 1, sprint: true }, TICK_RATE * 2);
  expect(match.hud().lesson).toBe('Pass');
  expect(run({ pass: true })).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'pass' }));
  settle();
  expect(match.hud().lesson).toBe('Shoot');
  run({ shoot: true }, TICK_RATE);
  expect(match.hud().charge).toBeGreaterThan(0);
  expect(run({})).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'shot' }));
  settle();
  expect(match.hud().orb).toBe('Shield');
  expect(run({ power: true })).toContainEqual(expect.objectContaining({ type: 'powerUp' }));
  settle();
  expect(match.hud().signature).toEqual({ kind: 'meteorShot', name: 'Hot Sauce', ready: true });
  expect(run({ signature: true })).toContainEqual(expect.objectContaining({ type: 'signature' }));
  settle();
  expect(match.hud().lesson).toBe('Complete');
  expect(match.result()).toBeNull();
});
