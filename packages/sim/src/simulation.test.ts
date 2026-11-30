import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { hashSnapshot } from './hash';
import { Simulation, type SimEvent } from './simulation';
import { BALL, KICK, PLAYER } from './tuning';

const forward: PlayerCommand = { ...NEUTRAL_COMMAND, moveZ: 1 };

function player(sim: Simulation) {
  const first = sim.players[0];
  if (!first) throw new Error('no player');
  return first;
}

function run(sim: Simulation, command: PlayerCommand, ticks: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) events.push(...sim.step([command]));
  return events;
}

/** Walks onto the loose centre ball so the player is carrying it. */
function pickUpBall(sim: Simulation): void {
  run(sim, forward, 60);
  if (player(sim).carriedBallId === null) throw new Error('expected the player to carry the ball');
}

describe('Simulation', () => {
  it('picks up a loose ball automatically and keeps it in front of the player', () => {
    const sim = new Simulation({ seed: 1 });
    pickUpBall(sim);
    run(sim, forward, 30);

    const ball = sim.balls[0];
    if (!ball) throw new Error('no ball');
    expect(player(sim).carriedBallId).toBe(ball.id);
    expect(ball.z - player(sim).z).toBeCloseTo(PLAYER.carryDistance, 5);
    expect(ball.x).toBeCloseTo(player(sim).x, 5);
  });

  it('scores from a full-charge shot taken from the centre circle', () => {
    const sim = new Simulation({ seed: 1 });
    pickUpBall(sim);

    run(sim, { ...NEUTRAL_COMMAND, shoot: true }, KICK.fullChargeTicks);
    const events = run(sim, NEUTRAL_COMMAND, 120);

    expect(events.filter((event) => event.type === 'goal')).toEqual([{ type: 'goal', team: 0, tick: expect.any(Number) }]);
    expect(sim.goals).toEqual([1, 0]);
  });

  it('shoots harder after a longer charge', () => {
    const speedAfter = (chargeTicks: number): number => {
      const sim = new Simulation({ seed: 1 });
      pickUpBall(sim);
      run(sim, { ...NEUTRAL_COMMAND, shoot: true }, chargeTicks);
      const [kick] = run(sim, NEUTRAL_COMMAND, 1);
      if (kick?.type !== 'kick') throw new Error('expected a kick');
      return kick.speed;
    };

    expect(speedAfter(5)).toBeLessThan(speedAfter(KICK.fullChargeTicks));
    expect(speedAfter(KICK.fullChargeTicks)).toBeCloseTo(KICK.shotMaxSpeed, 5);
  });

  it('passes along the facing direction and does not pick the ball straight back up', () => {
    const sim = new Simulation({ seed: 1 });
    pickUpBall(sim);

    const events = run(sim, { ...NEUTRAL_COMMAND, pass: true }, 1);
    expect(events).toEqual([{ type: 'kick', playerId: 0, kind: 'pass', speed: KICK.passSpeed }]);
    expect(player(sim).carriedBallId).toBeNull();

    run(sim, NEUTRAL_COMMAND, 5);
    const ball = sim.balls[0];
    expect(ball?.vz).toBeGreaterThan(5);
    expect(player(sim).carriedBallId).toBeNull();
  });

  it('only passes on the rising edge of the button', () => {
    const sim = new Simulation({ seed: 1 });
    pickUpBall(sim);
    const hold = { ...NEUTRAL_COMMAND, pass: true };

    const kicks = run(sim, hold, 3).filter((event) => event.type === 'kick');
    expect(kicks).toHaveLength(1);
  });

  it('drains stamina while sprinting and locks sprint until it recovers', () => {
    const sim = new Simulation({ seed: 1, players: [{ team: 0, x: 0, z: -30 }] });
    const sprint = { ...NEUTRAL_COMMAND, moveX: 1, sprint: true };

    run(sim, sprint, 60);
    expect(player(sim).stamina).toBeLessThan(PLAYER.staminaMax);

    // Zig-zag so the player never leaves the pitch while draining the pool.
    for (let i = 0; i < 8 && !player(sim).sprintLocked; i++) {
      run(sim, { ...sprint, moveX: i % 2 === 0 ? -1 : 1 }, 60);
    }
    expect(player(sim).sprintLocked).toBe(true);

    const lockedSpeed = (run(sim, sprint, 40), Math.hypot(player(sim).vx, player(sim).vz));
    expect(lockedSpeed).toBeLessThanOrEqual(PLAYER.runSpeed + 1e-6);
  });

  it('keeps the player and a carried ball inside the pitch', () => {
    const sim = new Simulation({ seed: 1 });
    run(sim, { ...NEUTRAL_COMMAND, moveX: 1, moveZ: 1, sprint: true }, 600);

    expect(Math.abs(player(sim).x)).toBeLessThanOrEqual(sim.arena.halfWidth - PLAYER.radius + 1e-9);
    expect(Math.abs(player(sim).z)).toBeLessThanOrEqual(sim.arena.halfLength - PLAYER.radius + 1e-9);
    const ball = sim.balls[0];
    expect(Math.abs(ball?.x ?? 99)).toBeLessThanOrEqual(sim.arena.halfWidth - BALL.radius + 1e-9);
  });
});

describe('replay determinism', () => {
  /** A scripted input stream: pick up the ball, dribble, charge and shoot, then run around. */
  function script(tick: number): PlayerCommand {
    if (tick < 60) return forward;
    if (tick < 90) return { ...NEUTRAL_COMMAND, moveZ: 1, sprint: true };
    if (tick < 140) return { ...NEUTRAL_COMMAND, shoot: true };
    if (tick < 200) return NEUTRAL_COMMAND;
    if (tick < 400) return { ...NEUTRAL_COMMAND, moveX: Math.sin(tick / 20), moveZ: Math.cos(tick / 20) };
    return NEUTRAL_COMMAND;
  }

  function play(sim: Simulation, from: number, to: number): void {
    for (let tick = from; tick < to; tick++) sim.step([script(tick)]);
  }

  it('produces the same final state hash on every run', () => {
    const a = new Simulation({ seed: 42 });
    const b = new Simulation({ seed: 42 });
    play(a, 0, 600);
    play(b, 0, 600);
    expect(hashSnapshot(a.snapshot())).toBe(hashSnapshot(b.snapshot()));
  });

  it('matches the stored regression hash', () => {
    const sim = new Simulation({ seed: 42 });
    play(sim, 0, 600);
    expect(sim.goals).toEqual([1, 0]);
    expect(hashSnapshot(sim.snapshot())).toBe('e8b612a0');
  });

  it('resumes from a mid-match snapshot to the same final state', () => {
    const full = new Simulation({ seed: 7 });
    play(full, 0, 600);

    const first = new Simulation({ seed: 7 });
    play(first, 0, 300);
    const resumed = new Simulation({ seed: 0 });
    resumed.restore(first.snapshot());
    play(resumed, 300, 600);

    expect(hashSnapshot(resumed.snapshot())).toBe(hashSnapshot(full.snapshot()));
  });
});
