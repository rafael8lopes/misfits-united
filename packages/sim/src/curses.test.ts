import { describe, expect, it } from 'vitest';
import { CURSE_EFFECT_IDS, CURSES, type CurseEffectId } from '@spf/content';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { hashSnapshot } from './hash';
import { Simulation, type PlayerSpawn } from './simulation';
import { patchPlayer, player, run, runAll } from './test-helpers';
import { CURSE, KEEPER, TICK_RATE, ticksOf } from './tuning';
import { activeCurse, captureSelf, captureView } from './view';

const idle: PlayerCommand = NEUTRAL_COMMAND;
const NEVER = 1e6;

function arena(spawns: readonly PlayerSpawn[], pickups: ConstructorParameters<typeof Simulation>[0]['pickups'] = {}): Simulation {
  return new Simulation({
    seed: 1,
    players: spawns,
    pickups: { orbIntervalSeconds: NEVER, starIntervalSeconds: NEVER, curseIntervalSeconds: NEVER, ...pickups },
  });
}

function curse(sim: Simulation, effect: CurseEffectId, index = 0, seconds = 30): void {
  patchPlayer(sim, index, { effects: { ...player(sim, index).effects, [effect]: ticksOf(seconds) } });
}

describe('cursed orbs', () => {
  it('allows four unclaimed curses and skips further spawns at capacity', () => {
    const sim = arena([{ team: 1, slot: 1, x: 18, z: 0 }], { curseIntervalSeconds: 1 });
    patchPlayer(sim, 0, { down: 1e9 });
    runAll(sim, [idle], 5 * TICK_RATE);
    expect(sim.world.pickups).toHaveLength(4);
  });

  it('spawn on their own rhythm, outside the goal areas', () => {
    const sim = arena([{ team: 1, slot: 1, x: 18, z: 0 }], { curseIntervalSeconds: 10 });
    patchPlayer(sim, 0, { down: 1e9 });
    runAll(sim, [idle], 10 * TICK_RATE);

    expect(sim.world.pickups.map((p) => p.kind)).toEqual(['curse']);
    const [pickup] = sim.world.pickups;
    expect(Math.abs(pickup!.z)).toBeLessThan(sim.arena.halfLength - KEEPER.areaDepth);
    expect(captureView(sim).pickups[0]?.kind).toBe('curse');
  });

  it('curse whoever touches them, at once, with one of the shipped curses', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 0 }]);
    sim.world.pickups.push({ id: 99, kind: 'curse', x: 0, z: 0, ticksLeft: 600 });
    const events = run(sim, idle, 2);

    expect(sim.world.pickups).toHaveLength(0);
    const cursed = events.find((e) => e.type === 'cursed');
    expect(cursed).toMatchObject({ type: 'cursed', playerId: 0 });
    expect(events.some((e) => e.type === 'pickupTaken' && e.kind === 'curse')).toBe(true);
    expect(activeCurse(player(sim))).toBe(cursed?.type === 'cursed' ? cursed.curse : null);
  });

  it('are taken by bots as well as humans: the pickup does not care who touches it', () => {
    const sim = arena([{ team: 1, slot: 2, x: 5, z: 5 }]);
    sim.world.pickups.push({ id: 99, kind: 'curse', x: 5, z: 5, ticksLeft: 600 });
    run(sim, idle, 2);
    expect(activeCurse(player(sim))).not.toBeNull();
  });

  it('are left alone by a knocked-down player and by keepers', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: 0 },
      { team: 1, slot: 0, x: 0, z: 30 },
    ]);
    patchPlayer(sim, 0, { down: 1e9 });
    sim.world.pickups.push({ id: 99, kind: 'curse', x: 0, z: 0, ticksLeft: 600 });
    sim.world.pickups.push({ id: 100, kind: 'curse', x: 0, z: 30, ticksLeft: 600 });
    run(sim, idle, 3);
    expect(sim.world.pickups).toHaveLength(2);
  });

  it('give every enabled curse some of the time, and only ever one at a time', () => {
    const seen = new Set<CurseEffectId>();
    for (let seed = 1; seed <= 60; seed++) {
      const sim = new Simulation({ seed, players: [{ team: 0, slot: 1, x: 0, z: 0 }], pickups: { curseIntervalSeconds: NEVER } });
      curse(sim, 'fog');
      sim.world.pickups.push({ id: 99, kind: 'curse', x: 0, z: 0, ticksLeft: 600 });
      run(sim, idle, 2);

      const active = CURSE_EFFECT_IDS.filter((id) => player(sim).effects[id] > 0);
      expect(active).toHaveLength(1);
      seen.add(active[0]!);
    }
    expect([...seen].sort()).toEqual(CURSES.filter((c) => c.enabled).map((c) => c.effect).sort());
  });

  it('wear off after the time in the content data', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 0 }]);
    curse(sim, 'slow', 0, 2);
    expect(captureSelf(player(sim)).curse).toBe('slow');
    expect(captureSelf(player(sim)).curseLeft).toBeGreaterThan(0);
    run(sim, idle, 2 * TICK_RATE);
    expect(activeCurse(player(sim))).toBeNull();
    expect(captureView(sim).players[0]?.curse).toBeNull();
  });

  it('do not survive a goal reset', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 0 }]);
    curse(sim, 'slippery');
    const snap = sim.snapshot();
    const ball = snap.physics.balls[0]!;
    sim.restore({ ...snap, physics: { ...snap.physics, balls: [{ ...ball, x: 0, y: 0.35, z: 31, vx: 0, vy: 0, vz: 25 }] } });
    run(sim, idle, 4 * TICK_RATE);
    expect(sim.goals).toEqual([1, 0]);
    expect(activeCurse(player(sim))).toBeNull();
  });
});

describe('the curses', () => {
  const topSpeed = (effect: CurseEffectId | null): number => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }]);
    if (effect) curse(sim, effect);
    run(sim, { ...idle, moveX: 1, sprint: true }, 40);
    return Math.hypot(player(sim).vx, player(sim).vz);
  };

  it('slowness halves the speed', () => {
    expect(topSpeed('slow')).toBeCloseTo(topSpeed(null) * CURSE.slowFactor, 1);
  });

  it('slippery boots keep the player sliding after the stick is released', () => {
    const slideAfterRelease = (effect: CurseEffectId | null): number => {
      const sim = arena([{ team: 0, slot: 1, x: -10, z: -20 }]);
      if (effect) curse(sim, effect);
      run(sim, { ...idle, moveX: 1 }, 3 * TICK_RATE);
      const before = player(sim).x;
      run(sim, idle, 20);
      return player(sim).x - before;
    };
    expect(slideAfterRelease('slippery')).toBeGreaterThan(slideAfterRelease(null) * 3);
  });

  it('slippery boots make turning slow', () => {
    const turn = (effect: CurseEffectId | null): number => {
      const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }]);
      if (effect) curse(sim, effect);
      run(sim, { ...idle, moveX: 1 }, 2 * TICK_RATE);
      run(sim, { ...idle, moveX: -1 }, 15);
      return player(sim).vx;
    };
    expect(turn('slippery')).toBeGreaterThan(turn(null));
  });

  it('butterfingers cannot pass or shoot, and keep the ball', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }, { team: 0, slot: 2, x: 0, z: -10 }]);
    patchPlayer(sim, 0, { carriedBallId: sim.balls[0]!.id, facingX: 0, facingZ: 1 });
    curse(sim, 'mute');

    const events = runAll(sim, [{ ...idle, pass: true }, idle], 3);
    expect(events.some((e) => e.type === 'kick')).toBe(false);
    expect(player(sim).carriedBallId).not.toBeNull();

    run(sim, { ...idle, shoot: true }, 30);
    const released = run(sim, idle, 1);
    expect(released.some((e) => e.type === 'kick')).toBe(false);
    expect(player(sim).shootCharge).toBe(0);
    expect(player(sim).carriedBallId).not.toBeNull();
  });

  it('butterfingers can pass again once cursed no more', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }]);
    patchPlayer(sim, 0, { carriedBallId: sim.balls[0]!.id, facingX: 0, facingZ: 1 });
    curse(sim, 'mute', 0, 0.5);
    run(sim, idle, TICK_RATE);
    const events = run(sim, { ...idle, pass: true }, 2);
    expect(events.some((e) => e.type === 'kick')).toBe(true);
  });

  it('butterfingers also stops a meteor shot, and keeps the star', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20, character: 'ember' }]);
    patchPlayer(sim, 0, { carriedBallId: sim.balls[0]!.id, facingX: 0, facingZ: 1, star: true });
    curse(sim, 'mute');
    run(sim, { ...idle, signature: true }, 3);
    expect(player(sim).star).toBe(true);
    expect(player(sim).carriedBallId).not.toBeNull();
  });

  it('a shrunk player loses body contacts more often', () => {
    const wins = (tiny: boolean): number => {
      let won = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const sim = new Simulation({
          seed,
          players: [
            { team: 0, slot: 1, x: 0, z: 0, character: 'tundra' },
            { team: 1, slot: 1, x: 0, z: 1.2, character: 'tundra' },
          ],
          pickups: { orbIntervalSeconds: NEVER, starIntervalSeconds: NEVER, curseIntervalSeconds: NEVER },
        });
        if (tiny) curse(sim, 'tiny', 1);
        patchPlayer(sim, 0, { facingX: 0, facingZ: 1, carriedBallId: null });
        const events = runAll(sim, [{ ...idle, pass: true }, idle], 12);
        const tackle = events.find((e) => e.type === 'tackle');
        if (tackle?.type === 'tackle' && tackle.loserId === 1) won++;
      }
      return won;
    };
    expect(wins(true)).toBeGreaterThan(wins(false));
  });

  it('nausea makes the player stand still now and then, never forever', () => {
    const sim = arena([{ team: 0, slot: 1, x: -10, z: -20 }]);
    curse(sim, 'vomit', 0, 60);
    patchPlayer(sim, 0, { retchWait: 5 });

    let retchTicks = 0;
    let moved = 0;
    for (let i = 0; i < 20 * TICK_RATE; i++) {
      const before = player(sim).x;
      run(sim, { ...idle, moveX: 1 }, 1);
      if (player(sim).retch > 0) {
        retchTicks++;
        expect(player(sim).vx).toBe(0);
        expect(player(sim).x).toBe(before);
        expect(captureView(sim).players[0]?.vomiting).toBe(true);
      } else if (player(sim).x !== before) {
        moved++;
      }
      if (player(sim).x > 17) patchPlayer(sim, 0, { x: -17 });
    }
    expect(retchTicks).toBeGreaterThanOrEqual(CURSE.retchTicks * 3);
    expect(moved).toBeGreaterThan(retchTicks);
  });

  it('nausea waits for a tackle to finish before the bout starts', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }, { team: 1, slot: 1, x: 10, z: 10 }]);
    curse(sim, 'vomit');
    patchPlayer(sim, 0, { retchWait: 10 * TICK_RATE, facingX: 1, facingZ: 0 });
    runAll(sim, [{ ...idle, shoot: true }, idle], 1);
    expect(player(sim).action).toBe('slide');

    patchPlayer(sim, 0, { retchWait: 1 });
    runAll(sim, [idle, idle], 5);
    expect(player(sim).action).toBe('slide');
    expect(player(sim).retch).toBe(0);

    let sawRetch = false;
    for (let i = 0; i < 3 * TICK_RATE; i++) {
      runAll(sim, [idle, idle], 1);
      sawRetch ||= player(sim).retch > 0;
    }
    expect(sawRetch).toBe(true);
  });

  it('nausea does not start once the curse has worn off', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 0 }]);
    curse(sim, 'vomit', 0, 1);
    patchPlayer(sim, 0, { retchWait: 5 * TICK_RATE });
    run(sim, idle, 8 * TICK_RATE);
    expect(player(sim).retch).toBe(0);
  });

  it('fog only shows up in the cursed player’s own view data', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 0 }]);
    curse(sim, 'fog');
    expect(captureSelf(player(sim)).curse).toBe('fog');
    expect(captureView(sim).players[0]?.curse).toBe('fog');
  });
});

describe('snapshots with curses', () => {
  it('restoring a snapshot mid-nausea replays to the same state', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -10 }, { team: 1, slot: 1, x: 3, z: 3 }]);
    curse(sim, 'vomit');
    curse(sim, 'slippery', 1);
    patchPlayer(sim, 0, { retchWait: 10 });
    runAll(sim, [idle, idle], 30);

    const snapshot = sim.snapshot();
    const script: PlayerCommand[] = [{ ...idle, moveX: 1 }, { ...idle, moveZ: -1 }];
    runAll(sim, script, 240);
    const expected = hashSnapshot(sim.snapshot());

    sim.restore(snapshot);
    runAll(sim, script, 240);
    expect(hashSnapshot(sim.snapshot())).toBe(expected);
  });
});
