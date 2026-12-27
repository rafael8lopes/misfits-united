import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND, type DigitalAim, type PlayerCommand } from './commands';
import { hashSnapshot } from './hash';
import { arena, player, run } from './test-helpers';
import { PLAYER } from './tuning';

function shooter(team: 0 | 1 = 0, wing = 1) {
  const sign = team ? -1 : 1;
  const sim = arena([{ team, slot: 4, x: sign * wing * 6, z: sign * 16 }]);
  player(sim).carriedBallId = sim.balls[0]!.id;
  return sim;
}

function charge(turn: DigitalAim['turn'] = 0, advance = false): PlayerCommand {
  return { ...NEUTRAL_COMMAND, shoot: true, aim: { turn, advance } };
}

const degrees = (sim: ReturnType<typeof shooter>) => Math.atan2(player(sim).facingX, player(sim).facingZ) * 180 / Math.PI;

describe('manual shot aiming', () => {
  it.each([
    [0, 6], [3, 3.466], [7, -0.142], [10, -3.238], [12, -5.625],
  ])('projects %i taps from either wing to x = %f, including deliberate misses', (taps, crossing) => {
    for (const team of [0, 1] as const) {
      for (const wing of [-1, 1]) {
        const sim = shooter(team, wing);
        sim.step([charge()]);
        for (let i = 0; i < taps; i++) {
          sim.step([charge(wing > 0 ? -1 : 1)]);
          run(sim, charge(), 2);
        }
        expect(player(sim).x).toBe((team ? -1 : 1) * wing * 6);
        sim.step([NEUTRAL_COMMAND]);
        const ball = sim.balls[0]!;
        const sign = team ? -1 : 1;
        const x = ball.x + (sign * sim.arena.halfLength - ball.z) * ball.vx / ball.vz;
        expect(x).toBeCloseTo(sign * wing * crossing, 2);
      }
    }
  });

  it('limits taps, holds and reversals to one degree per tick and brakes on release', () => {
    const sim = shooter();
    for (let tick = 1; tick <= 24; tick++) {
      sim.step([charge(-1, true)]);
      expect(degrees(sim)).toBeCloseTo(-Math.min(tick, 3) - Math.max(0, tick - 6));
    }
    const p = player(sim);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(p.stats.runSpeed * PLAYER.chargeSpeedFactor);
    expect(p.vx / p.vz).toBeCloseTo(p.facingX / p.facingZ);
    expect(sim.balls[0]!.x - p.x).toBeCloseTo(p.facingX * PLAYER.carryDistance);
    sim.step([charge(1)]);
    sim.step([charge(-1)]);
    run(sim, charge(), 10);
    expect(degrees(sim)).toBeCloseTo(-23);
    expect(p.vx).toBe(0);
    expect(p.vz).toBe(0);
  });

  it.each([-1, 1])('can target either post, the centre or wide while bending a run on wing %i', (wing) => {
    const crossing = (taps: number) => {
      const sim = shooter(0, wing);
      for (let i = 0; i < taps; i++) {
        sim.step([charge(wing > 0 ? -1 : 1, true)]);
        run(sim, charge(0, true), 2);
      }
      sim.step([{ ...NEUTRAL_COMMAND, moveX: wing }]);
      const ball = sim.balls[0]!;
      expect(player(sim).z).toBeGreaterThan(16);
      expect(ball.vx / ball.vz).toBeCloseTo(-wing * Math.tan(taps * Math.PI / 60));
      return wing * (ball.x + (sim.arena.halfLength - ball.z) * ball.vx / ball.vz);
    };
    const near = crossing(3);
    const far = crossing(11);
    expect(near).toBeGreaterThan(3);
    expect(near).toBeLessThan(4);
    expect(Math.abs(crossing(7))).toBeLessThan(0.5);
    expect(far).toBeLessThan(-3);
    expect(far).toBeGreaterThan(-4);
    expect(crossing(13)).toBeLessThan(-4);
  });

  it('immediately clears a tap when a later player steals the ball', () => {
    const sim = arena([{ team: 0, slot: 4, x: 0, z: 0 }, { team: 1, slot: 1, x: 0, z: 2.4 }]);
    player(sim).carriedBallId = sim.balls[0]!.id;
    sim.step([charge(-1)]);
    expect(player(sim).shotAim?.pending).toBe(-2);
    sim.step([charge(), { ...NEUTRAL_COMMAND, pass: true }]);
    expect(player(sim, 1).carriedBallId).toBe(sim.balls[0]!.id);
    expect(player(sim)).toMatchObject({ shotAim: null, shootCharge: 0, carriedBallId: null });
  });

  it('fires at the reached angle mid-tap and resumes ordinary movement the following tick', () => {
    const sim = shooter();
    sim.step([charge(-1)]);
    const sideways = { ...NEUTRAL_COMMAND, moveX: 1 };
    sim.step([sideways]);
    const ball = sim.balls[0]!;
    expect(degrees(sim)).toBeCloseTo(-1);
    expect(Math.atan2(ball.vx, ball.vz) * 180 / Math.PI).toBeCloseTo(-1);
    expect(player(sim).shotAim).toBeNull();
    sim.step([sideways]);
    expect(degrees(sim)).toBeCloseTo(90);
  });

  it('takes the short arc across the yaw boundary, stops exactly at the stick and holds on centering', () => {
    const sim = shooter(1);
    const target = -177.5 * Math.PI / 180;
    const stick = { ...NEUTRAL_COMMAND, shoot: true, moveX: Math.sin(target) * 0.2, moveZ: Math.cos(target) * 0.2 };
    sim.step([stick]);
    expect(degrees(sim)).toBeCloseTo(-179);
    run(sim, stick, 12);
    expect(degrees(sim)).toBeCloseTo(-177.5);
    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, 12);
    expect(degrees(sim)).toBeCloseTo(-177.5);
    expect(player(sim).x).toBe(-6);
  });

  it('restores a pending tap and both movement states in the stick hysteresis band', () => {
    const half = { ...NEUTRAL_COMMAND, shoot: true, moveX: 0.39 };
    for (const start of [charge(1), { ...half, moveX: 0.2 }, { ...half, moveX: 0.8 }]) {
      const sim = shooter();
      sim.step([start]);
      const next = start.aim ? charge() : half;
      if (!start.aim) sim.step([half]);
      const saved = sim.snapshot();
      const hash = hashSnapshot(saved);
      run(sim, next, 3);
      expect(player(sim).shotAim?.advancing).toBe(start.moveX > 0.5);
      sim.step([]);
      expect(hashSnapshot(saved)).toBe(hash);
      const replay = shooter();
      replay.restore(saved);
      const state = player(replay).shotAim!;
      state.advancing = !state.advancing;
      expect(hashSnapshot(replay.snapshot())).not.toBe(hash);
      replay.restore(saved);
      run(replay, next, 3);
      replay.step([]);
      expect(hashSnapshot(replay.snapshot())).toBe(hashSnapshot(sim.snapshot()));
    }
  });

  it('prioritises a pass and clears unfinished aiming on interruption', () => {
    const sim = shooter();
    sim.step([charge(-1)]);
    player(sim).effects.mute = 2;
    sim.step([charge(-1)]);
    expect(player(sim)).toMatchObject({ shotAim: null, shootCharge: 0 });
    run(sim, charge(), 4);
    expect(degrees(sim)).toBeCloseTo(-1);
    const events = sim.step([{ ...NEUTRAL_COMMAND, pass: true }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'kick', kind: 'pass' }));
    expect(player(sim)).toMatchObject({ shotAim: null, shootCharge: 0 });
  });
});
