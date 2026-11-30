import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND } from './commands';
import { attackSign, STRIKER_SLOT } from './formation';
import { Simulation } from './simulation';
import { KICK, MATCH, TICK_RATE } from './tuning';
import { forward, pickUpBall, player, run, runAll, scenario } from './test-helpers';

function idle(count: number) {
  return Array.from({ length: count }, () => NEUTRAL_COMMAND);
}

describe('kick-off', () => {
  it('starts with two teams of five, frozen in a countdown, with team 0 holding the ball on the centre spot', () => {
    const sim = new Simulation({ seed: 1 });

    expect(sim.players).toHaveLength(10);
    expect(sim.players.filter((p) => p.role === 'keeper')).toHaveLength(2);
    expect(sim.phase).toBe('countdown');

    const striker = sim.players.find((p) => p.team === 0 && p.slot === STRIKER_SLOT);
    const ball = sim.balls[0];
    expect(striker?.carriedBallId).toBe(ball?.id);
    expect(ball?.x).toBeCloseTo(0, 5);
    expect(ball?.z).toBeCloseTo(0, 5);
  });

  it('keeps every player in their own half at kick-off', () => {
    const sim = new Simulation({ seed: 1 });
    for (const p of sim.players) {
      expect(p.z * attackSign(p.team)).toBeLessThanOrEqual(0.5);
    }
  });

  it('ignores commands during the countdown, then plays', () => {
    const sim = new Simulation({ seed: 1 });
    const before = sim.players.map((p) => ({ x: p.x, z: p.z }));

    runAll(sim, idle(10).map(() => ({ ...NEUTRAL_COMMAND, moveX: 1, moveZ: 1 })), MATCH.openingCountdownTicks - 1);
    expect(sim.phase).toBe('countdown');
    expect(sim.players.map((p) => ({ x: p.x, z: p.z }))).toEqual(before);

    const events = runAll(sim, idle(10), 1);
    expect(events).toContainEqual({ type: 'phase', phase: 'playing' });
  });
});

describe('match clock', () => {
  it('counts down only while the ball is in play', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 10 });
    runAll(sim, idle(10), MATCH.openingCountdownTicks);
    expect(sim.clockSeconds).toBe(10);

    runAll(sim, idle(10), TICK_RATE * 3);
    expect(sim.clockSeconds).toBe(7);
  });

  it('ends the match when time runs out and the scores differ', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 5, players: [{ team: 0, slot: 1, x: 0, z: -6 }] });
    pickUpBall(sim);
    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, KICK.fullChargeTicks);
    const events = run(sim, NEUTRAL_COMMAND, 20 * TICK_RATE);

    expect(sim.goals).toEqual([1, 0]);
    expect(sim.phase).toBe('ended');
    expect(sim.winner).toBe(0);
    expect(events).toContainEqual({ type: 'matchEnd', winner: 0 });
  });

  it('freezes the clock during the goal celebration and restarts with the conceding team on the ball', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 60, players: [{ team: 0, slot: 1, x: 0, z: -6 }] });
    pickUpBall(sim);
    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, KICK.fullChargeTicks);
    for (let i = 0; i < 600 && sim.phase !== 'goal'; i++) sim.step([NEUTRAL_COMMAND]);
    expect(sim.phase).toBe('goal');

    const frozen = sim.clockSeconds;
    runAll(sim, [NEUTRAL_COMMAND], 60);
    expect(sim.clockSeconds).toBe(frozen);

    for (let i = 0; i < MATCH.celebrationTicks && sim.phase === 'goal'; i++) sim.step([NEUTRAL_COMMAND]);
    expect(sim.phase).toBe('countdown');
    expect(sim.clockSeconds).toBe(frozen);
    expect(sim.balls[0]).toMatchObject({ x: 0, z: 0 });
  });

  it('gives the conceding team the kick-off in a full match', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 60 });
    const strikerOf = (team: 0 | 1) => sim.players.find((p) => p.team === team && p.slot === STRIKER_SLOT);
    expect(strikerOf(0)?.carriedBallId).not.toBeNull();
    expect(strikerOf(1)?.carriedBallId).toBeNull();
  });
});

describe('golden goal', () => {
  it('starts when the scores are level at full time', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 2 });
    const events = runAll(sim, idle(10), MATCH.openingCountdownTicks + 2 * TICK_RATE);

    expect(events).toContainEqual({ type: 'goldenGoal' });
    expect(sim.goldenGoal).toBe(true);
    expect(sim.phase).toBe('playing');
    expect(sim.clockSeconds).toBe(MATCH.goldenGoalSeconds);
  });

  it('ends as a draw when nobody scores within the extra time', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 1 });
    const ticks = MATCH.openingCountdownTicks + TICK_RATE * (1 + MATCH.goldenGoalSeconds) + 5;
    const events = runAll(sim, idle(10), ticks);

    expect(sim.phase).toBe('ended');
    expect(sim.winner).toBeNull();
    expect(events).toContainEqual({ type: 'matchEnd', winner: null });
  });

  it('ends the match at the first goal, after the celebration', () => {
    const sim = new Simulation({ seed: 1, matchSeconds: 1, players: [{ team: 0, slot: 1, x: 0, z: -6 }] });
    run(sim, forward, 60);
    expect(sim.goldenGoal).toBe(true);

    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, KICK.fullChargeTicks);
    const events = run(sim, NEUTRAL_COMMAND, 120 + MATCH.celebrationTicks + 5);

    expect(sim.goals).toEqual([1, 0]);
    expect(sim.phase).toBe('ended');
    expect(sim.winner).toBe(0);
    expect(events).toContainEqual({ type: 'matchEnd', winner: 0 });
  });
});

describe('keeper knock-back', () => {
  const shotAtKeeper = (speed: number, seed = 1): { down: number; caught: boolean } => {
    const sim = scenario([{ team: 0, slot: 1, x: 0, z: 0 }, { team: 1, slot: 0 }], seed);
    const keeper = player(sim, 1);
    const snap = sim.snapshot();
    const ball = snap.physics.balls[0];
    if (!ball) throw new Error('no ball');
    sim.restore({
      ...snap,
      physics: { ...snap.physics, balls: [{ ...ball, x: keeper.x, y: 1, z: keeper.z - 3 * Math.sign(keeper.z), vx: 0, vy: 0, vz: speed * Math.sign(keeper.z) }] },
    });
    run(sim, NEUTRAL_COMMAND, 20);
    return { down: player(sim, 1).down, caught: player(sim, 1).carriedBallId !== null };
  };

  it('is knocked down by a very hard shot, which is not caught', () => {
    const result = shotAtKeeper(40);
    expect(result.down).toBeGreaterThan(0);
    expect(result.caught).toBe(false);
  });

  it('catches an ordinary shot', () => {
    const result = shotAtKeeper(12);
    expect(result.down).toBe(0);
    expect(result.caught).toBe(true);
  });
});
