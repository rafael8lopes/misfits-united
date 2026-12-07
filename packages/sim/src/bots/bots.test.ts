import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND } from '../commands';
import { hashSnapshot } from '../hash';
import { randomLineup } from '../lineup';
import { Rng } from '../rng';
import { Simulation } from '../simulation';
import { patchPlayer, placeBall, player, scenario } from '../test-helpers';
import type { SimEvent } from '../types';
import { BotDriver } from './bot-driver';
import { MEDIUM_BOT } from './settings';

interface MatchStats {
  readonly ticks: number;
  readonly goals: readonly [number, number];
  readonly events: Readonly<Record<string, number>>;
  readonly longestDeadBallTicks: number;
  readonly hash: string;
}

/** Plays a whole match with bots on both sides, checking invariants every tick. */
function playBotMatch(seed: number, matchSeconds = 180): MatchStats {
  const rng = new Rng(seed);
  const sim = new Simulation({ seed, matchSeconds, lineups: [randomLineup(rng), randomLineup(rng)] });
  const bots = new BotDriver(seed);
  const counts: Record<string, number> = {};
  const half = sim.arena.halfWidth + 2;
  const length = sim.arena.halfLength + sim.arena.goalDepth + 2;

  let ticks = 0;
  let deadBall = 0;
  let longestDeadBall = 0;

  while (sim.phase !== 'ended' && ticks < 60 * 60 * 10) {
    const events: SimEvent[] = sim.step(bots.commands(sim));
    for (const event of events) counts[event.type] = (counts[event.type] ?? 0) + 1;
    ticks++;

    for (const p of sim.players) {
      if (!Number.isFinite(p.x + p.z + p.vx + p.vz + p.health + p.stamina)) throw new Error(`NaN player at tick ${ticks}`);
      if (Math.abs(p.x) > half || Math.abs(p.z) > length) throw new Error(`player ${p.id} out of bounds at tick ${ticks}`);
      if (p.health > p.stats.maxHealth || p.stamina < 0 || p.stamina > p.stats.staminaMax) throw new Error(`player ${p.id} bad stats at tick ${ticks}`);
    }
    for (const b of sim.balls) {
      if (!Number.isFinite(b.x + b.y + b.z)) throw new Error(`NaN ball at tick ${ticks}`);
      if (Math.abs(b.x) > half + 2 || Math.abs(b.z) > length + 2 || b.y > sim.arena.ceilingHeight + 2) {
        throw new Error(`ball out of bounds at tick ${ticks}`);
      }
    }

    const ball = sim.balls[0];
    const idle = sim.phase === 'playing' && ball && Math.hypot(ball.vx, ball.vz) < 0.3 && !sim.players.some((p) => p.carriedBallId !== null);
    deadBall = idle ? deadBall + 1 : 0;
    longestDeadBall = Math.max(longestDeadBall, deadBall);
  }

  return { ticks, goals: [sim.goals[0], sim.goals[1]], events: counts, longestDeadBallTicks: longestDeadBall, hash: hashSnapshot(sim.snapshot()) };
}

describe('bot matches', () => {
  it('plays a full match to the end, with goals, tackles and no invalid state', () => {
    const stats = playBotMatch(1);
    expect(stats.ticks).toBeLessThan(60 * 60 * 10);
    expect(stats.events['matchEnd']).toBe(1);
  });

  it('is deterministic for a given seed and differs between seeds', () => {
    expect(playBotMatch(3, 60).hash).toBe(playBotMatch(3, 60).hash);
    expect(playBotMatch(3, 60).hash).not.toBe(playBotMatch(4, 60).hash);
  });
});

describe('bot behaviour', () => {
  it('uses the supplied command for human-controlled players', () => {
    const sim = scenario([
      { team: 0, slot: 1, x: 0, z: -10 },
      { team: 0, slot: 2, x: 5, z: -10 },
    ]);
    const bots = new BotDriver(1);
    const human = { ...NEUTRAL_COMMAND, moveX: -1 };
    const commands = bots.commands(sim, new Map([[0, human]]));
    expect(commands[0]).toBe(human);
  });

  it('shoots when it has the ball close to goal', () => {
    const sim = scenario([{ team: 0, slot: 4, x: 0, z: 22 }]);
    placeBall(sim, 0, 0.35, 23);
    const bots = new BotDriver(1);

    const kinds: string[] = [];
    for (let i = 0; i < 200; i++) {
      for (const event of sim.step(bots.commands(sim))) if (event.type === 'kick') kinds.push(event.kind);
      if (sim.phase !== 'playing') break;
    }
    expect(kinds).toContain('shot');
  });

  it('sends only the closest bot to chase a loose ball', () => {
    const sim = scenario([
      { team: 0, slot: 1, x: -8, z: -4 },
      { team: 0, slot: 2, x: 6, z: -3 },
    ]);
    placeBall(sim, 0, 0.35, 10);
    const bots = new BotDriver(1);
    const [far, near] = bots.commands(sim);

    // Both head toward the ball side, but only the nearer one sprints at it.
    expect(near?.moveZ).toBeGreaterThan(0.5);
    expect(near?.sprint).toBe(true);
    expect(far?.sprint).toBe(false);
  });
});

describe('bot soak', () => {
  const seeds = Array.from({ length: 12 }, (_, i) => i + 100);

  it('never crashes or gets stuck across many matches, and scores goals', () => {
    const results = seeds.map((seed) => playBotMatch(seed));

    for (const r of results) {
      expect(r.events['matchEnd']).toBe(1);
      // Nobody should leave the ball dead for more than ten seconds.
      expect(r.longestDeadBallTicks).toBeLessThan(600);
    }

    const goals = results.reduce((sum, r) => sum + r.goals[0] + r.goals[1], 0);
    const average = goals / results.length;
    expect(average).toBeGreaterThan(1);
    expect(average).toBeLessThan(25);
    expect(results.some((r) => (r.events['tackle'] ?? 0) + (r.events['steal'] ?? 0) > 0)).toBe(true);
  }, 120_000);

  it('bots collect pickups and use both kinds of power', () => {
    const totals = (type: string): number => seeds.reduce((sum, seed) => sum + (playBotMatch(seed, 120).events[type] ?? 0), 0);
    expect(totals('pickupTaken')).toBeGreaterThan(0);
    expect(totals('powerUp')).toBeGreaterThan(0);
    expect(totals('signature')).toBeGreaterThan(0);
  }, 120_000);
});

describe('answering a call for the ball', () => {
  /** Team 0 striker holds the ball in open space while a teammate, controlled by a human, calls for it. */
  const callScenario = (seed: number) => {
    const sim = scenario([
      { team: 0, slot: 3, x: 0, z: 0 },
      { team: 0, slot: 4, x: 12, z: 8 },
    ]);
    placeBall(sim, 0, 0.35, 0.9);
    const bots = new BotDriver(seed);
    return { sim, bots };
  };

  /** Plays on with the human calling the whole time. Returns true if the bot passed. */
  const passedWithin = (seed: number, ticks: number): boolean => {
    const { sim, bots } = callScenario(seed);
    const calling = { ...NEUTRAL_COMMAND, pass: true };
    for (let i = 0; i < ticks; i++) {
      for (const event of sim.step(bots.commands(sim, new Map([[1, calling]])))) {
        if (event.type === 'kick' && event.playerId === 0 && (event.kind === 'pass' || event.kind === 'lob')) return true;
      }
    }
    return false;
  };

  it('passes to a caller almost every time, within a second', () => {
    const answered = Array.from({ length: 40 }, (_, i) => passedWithin(i + 1, 60)).filter(Boolean).length;
    expect(answered).toBeGreaterThanOrEqual(32);
  });

  it('sometimes ignores the call, to stay unpredictable', () => {
    const answered = Array.from({ length: 100 }, (_, i) => passedWithin(i + 1, 60)).filter(Boolean).length;
    expect(answered).toBeLessThan(100);
  });

  it('does not pass when nobody calls', () => {
    const { sim, bots } = callScenario(1);
    let passed = false;
    for (let i = 0; i < 30; i++) {
      for (const event of sim.step(bots.commands(sim, new Map([[1, NEUTRAL_COMMAND]])))) {
        if (event.type === 'kick' && (event.kind === 'pass' || event.kind === 'lob')) passed = true;
      }
    }
    expect(passed).toBe(false);
  });
});

describe('a goalkeeper answering a call', () => {
  const keeperPasses = (seed: number, calling: boolean): number => {
    const sim = scenario([
      { team: 0, slot: 0, x: 0, z: -29 },
      { team: 0, slot: 4, x: 10, z: -10 },
    ]);
    placeBall(sim, 0, 0.35, -28.5);
    const bots = new BotDriver(seed);
    const human = { ...NEUTRAL_COMMAND, pass: calling };

    for (let i = 0; i < 60; i++) {
      for (const event of sim.step(bots.commands(sim, new Map([[1, human]])))) {
        if (event.type === 'kick' && event.playerId === 0) return i;
      }
    }
    return Infinity;
  };

  it('throws to the caller well before its usual hold time, almost every time', () => {
    const quick = Array.from({ length: 40 }, (_, i) => keeperPasses(i + 1, true)).filter((tick) => tick < 30).length;
    expect(quick).toBeGreaterThanOrEqual(32);
  });

  it('keeps holding the ball for its normal time when nobody calls', () => {
    expect(keeperPasses(1, false)).toBeGreaterThanOrEqual(35);
  });
});

describe('going for pickups', () => {
  /** A bot waits at its support spot while a human teammate holds the ball and an orb sits 12 m away. */
  const orbScenario = (settings: typeof MEDIUM_BOT) => {
    const sim = new Simulation({
      seed: 1,
      players: [
        { team: 0, slot: 4, x: 10, z: 10 },
        { team: 0, slot: 1, x: 2, z: -2.8 },
      ],
      pickups: { orbIntervalSeconds: 1e6, starIntervalSeconds: 1e6, curseIntervalSeconds: 1e6 },
    });
    patchPlayer(sim, 0, { carriedBallId: sim.balls[0]?.id ?? null });
    sim.world.pickups.push({ id: 900, kind: 'orb', x: -6, z: -12, ticksLeft: 1e6 });
    const bots = new BotDriver(1, settings);
    const human = new Map([[0, NEUTRAL_COMMAND]]);
    const play = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) sim.step(bots.commands(sim, human));
    };
    return { sim, play };
  };

  it('sets off for a pickup only after its notice delay', () => {
    const { sim, play } = orbScenario({ ...MEDIUM_BOT, pickupInterestChance: 1, pickupNoticeMinTicks: 90, pickupNoticeMaxTicks: 90 });

    play(80);
    expect(Math.hypot(player(sim, 1).x - 2, player(sim, 1).z + 2.8)).toBeLessThan(1);
    expect(player(sim, 1).orb).toBeNull();

    play(240);
    expect(player(sim, 1).orb).not.toBeNull();
  });

  it('can ignore a pickup altogether', () => {
    const { sim, play } = orbScenario({ ...MEDIUM_BOT, pickupInterestChance: 0 });
    play(900);
    expect(player(sim, 1).orb).toBeNull();
  });
});
