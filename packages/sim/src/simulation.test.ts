import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { hashSnapshot } from './hash';
import type { Simulation } from './simulation';
import { forward, pickUpBall, player, run, scenario, solo } from './test-helpers';
import { BALL, KICK, MATCH, PLAYER } from './tuning';
import { captureView } from './view';

describe('Simulation (one player)', () => {
  it('picks up a loose ball automatically and keeps it in front of the player', () => {
    const sim = solo();
    pickUpBall(sim);
    run(sim, forward, 30);

    const ball = sim.balls[0];
    if (!ball) throw new Error('no ball');
    expect(player(sim).carriedBallId).toBe(ball.id);
    expect(ball.z - player(sim).z).toBeCloseTo(PLAYER.carryDistance, 5);
    expect(ball.x).toBeCloseTo(player(sim).x, 5);
  });

  it('scores from a full-charge shot taken from the centre circle', () => {
    const sim = solo();
    pickUpBall(sim);

    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, KICK.fullChargeTicks);
    const events = run(sim, NEUTRAL_COMMAND, 120);

    expect(events.filter((event) => event.type === 'goal')).toEqual([{ type: 'goal', team: 0, tick: expect.any(Number) }]);
    expect(sim.goals).toEqual([1, 0]);
    const goal = captureView(sim).goal;
    expect(goal).toMatchObject({ team: 0, scorerId: 0 });
    expect(goal?.tick).toBe(events.find((event) => event.type === 'goal')?.tick);
    run(sim, NEUTRAL_COMMAND, MATCH.celebrationTicks);
    expect(captureView(sim).goal).toBeNull();
  });

  it('shoots harder after a longer charge', () => {
    const speedAfter = (chargeTicks: number): number => {
      const sim = solo();
      pickUpBall(sim);
      run(sim, { ...NEUTRAL_COMMAND, shoot: true }, chargeTicks);
      const kick = run(sim, NEUTRAL_COMMAND, 1).find((event) => event.type === 'kick');
      if (kick?.type !== 'kick') throw new Error('expected a kick');
      return kick.speed;
    };

    expect(speedAfter(5)).toBeLessThan(speedAfter(KICK.fullChargeTicks));
    expect(speedAfter(KICK.fullChargeTicks)).toBeCloseTo(KICK.shotMaxSpeed, 5);
  });

  it('passes along the facing direction and does not pick the ball straight back up', () => {
    const sim = solo();
    pickUpBall(sim);

    const events = run(sim, { ...NEUTRAL_COMMAND, pass: true }, 1);
    expect(events).toEqual([{ type: 'kick', playerId: 0, kind: 'pass', speed: KICK.passSpeed }]);
    expect(player(sim).carriedBallId).toBeNull();

    run(sim, NEUTRAL_COMMAND, 5);
    expect(sim.balls[0]?.vz).toBeGreaterThan(5);
    expect(player(sim).carriedBallId).toBeNull();
  });

  it('only passes on the rising edge of the button', () => {
    const sim = solo();
    pickUpBall(sim);

    const kicks = run(sim, { ...NEUTRAL_COMMAND, pass: true }, 3).filter((event) => event.type === 'kick');
    expect(kicks).toHaveLength(1);
  });

  it.each([
    [5, 3, 2, 'pass'],
    [12, 0, 6, 'lob'],
    [12, 0, 15, 'pass'],
    [12, 0, -3, 'pass'],
    [12, 3, 6, 'pass'],
    [7, 0, 3.5, 'lob'],
  ] as const)('passes to z=%s past an opponent at (%s, %s) using a %s', (z, x, opponentZ, kind) => {
    const sim = scenario([
      { team: 0, slot: 1, x: 0, z: -1 },
      { team: 0, slot: 2, x: 1, z },
      { team: 1, slot: 1, x, z: opponentZ },
    ]);
    run(sim, NEUTRAL_COMMAND, 1);
    const events = run(sim, { ...forward, pass: true }, 1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'kick', kind }));
    run(sim, NEUTRAL_COMMAND, 90);
    expect(player(sim, 1).carriedBallId).not.toBeNull();
  });

  it('drains stamina while sprinting and locks sprint until it recovers', () => {
    const sim = solo(1, -30);
    const sprint = { ...NEUTRAL_COMMAND, moveX: 1, sprint: true };

    run(sim, sprint, 60);
    expect(player(sim).stamina).toBeLessThan(PLAYER.staminaMax);

    // Zig-zag so the player never leaves the pitch while draining the pool.
    for (let i = 0; i < 8 && !player(sim).sprintLocked; i++) {
      run(sim, { ...sprint, moveX: i % 2 === 0 ? -1 : 1 }, 60);
    }
    expect(player(sim).sprintLocked).toBe(true);

    run(sim, sprint, 40);
    expect(Math.hypot(player(sim).vx, player(sim).vz)).toBeLessThanOrEqual(PLAYER.runSpeed + 1e-6);
  });

  it('keeps the player and a carried ball inside the pitch', () => {
    const sim = solo();
    run(sim, { ...NEUTRAL_COMMAND, moveX: 1, moveZ: 1, sprint: true }, 600);

    expect(Math.abs(player(sim).x)).toBeLessThanOrEqual(sim.arena.halfWidth - PLAYER.radius + 1e-9);
    expect(Math.abs(player(sim).z)).toBeLessThanOrEqual(sim.arena.halfLength - PLAYER.radius + 1e-9);
    expect(Math.abs(sim.balls[0]?.x ?? 99)).toBeLessThanOrEqual(sim.arena.halfWidth - BALL.radius + 1e-9);
  });
});

describe('replay determinism', () => {
  /** A scripted input stream: pick up the ball, dribble, charge and shoot, then run around after the goal. */
  function script(tick: number): PlayerCommand {
    if (tick < 60) return forward;
    if (tick < 90) return { ...NEUTRAL_COMMAND, moveZ: 1, sprint: true };
    if (tick < 140) return { ...NEUTRAL_COMMAND, shoot: true };
    if (tick < 200) return NEUTRAL_COMMAND;
    if (tick < 700) return { ...NEUTRAL_COMMAND, moveX: Math.sin(tick / 20), moveZ: Math.cos(tick / 20) };
    return NEUTRAL_COMMAND;
  }

  function play(sim: Simulation, from: number, to: number): void {
    for (let tick = from; tick < to; tick++) sim.step([script(tick)]);
  }

  it('produces the same final state hash on every run', () => {
    const a = solo(42);
    const b = solo(42);
    play(a, 0, 800);
    play(b, 0, 800);
    expect(hashSnapshot(a.snapshot())).toBe(hashSnapshot(b.snapshot()));
  });

  it('matches the stored regression hash', () => {
    const sim = solo(42);
    play(sim, 0, 800);
    expect(sim.goals).toEqual([1, 0]);
    expect(hashSnapshot(sim.snapshot())).toBe('2741c996');
  });

  it('resumes from a mid-match snapshot to the same final state', () => {
    const full = solo(7);
    play(full, 0, 800);

    const first = solo(7);
    play(first, 0, 300);
    const resumed = solo(0);
    resumed.restore(first.snapshot());
    play(resumed, 300, 800);

    expect(hashSnapshot(resumed.snapshot())).toBe(hashSnapshot(full.snapshot()));
  });
});
