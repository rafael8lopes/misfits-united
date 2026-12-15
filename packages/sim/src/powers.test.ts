import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { hashSnapshot } from './hash';
import { Simulation, type PlayerSpawn } from './simulation';
import { patchPlayer, player, run, runAll } from './test-helpers';
import { KEEPER, POWERS, TICK_RATE } from './tuning';

const idle: PlayerCommand = NEUTRAL_COMMAND;
const NEVER = 1e6;

/** A scripted match with no pickups spawning unless asked for. */
function arena(spawns: readonly PlayerSpawn[], pickups: ConstructorParameters<typeof Simulation>[0]['pickups'] = {}): Simulation {
  return new Simulation({
    seed: 1,
    players: spawns,
    pickups: { orbIntervalSeconds: NEVER, starIntervalSeconds: NEVER, curseIntervalSeconds: NEVER, ...pickups },
  });
}

function placeBallAt(sim: Simulation, x: number, z: number, vx = 0, vz = 0): void {
  const snap = sim.snapshot();
  const ball = snap.physics.balls[0];
  if (!ball) throw new Error('no ball');
  sim.restore({ ...snap, physics: { ...snap.physics, balls: [{ ...ball, x, y: 0.35, z, vx, vy: 0, vz }] } });
}

describe('attributes', () => {
  const speedOf = (character: string): number => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -20, character }]);
    run(sim, { ...idle, moveX: 1, sprint: true }, 30);
    return Math.hypot(player(sim).vx, player(sim).vz);
  };

  it('makes a speedster faster than a tank', () => {
    expect(speedOf('volt')).toBeGreaterThan(speedOf('brick') * 1.2);
  });

  it('gives tanks more health and power strikers harder shots', () => {
    const sim = arena([
      { team: 0, slot: 1, character: 'brick' },
      { team: 0, slot: 2, character: 'volt' },
      { team: 0, slot: 3, character: 'ember' },
    ]);
    expect(player(sim, 0).stats.maxHealth).toBeGreaterThan(player(sim, 1).stats.maxHealth);
    expect(player(sim, 2).stats.shotMaxSpeed).toBeGreaterThan(player(sim, 0).stats.shotMaxSpeed);
    expect(player(sim, 2).stats.fullChargeTicks).toBeLessThan(player(sim, 0).stats.fullChargeTicks);
  });

  it('starts everyone on their own full health and stamina', () => {
    const sim = arena([{ team: 0, slot: 1, character: 'tundra' }]);
    expect(player(sim).health).toBe(player(sim).stats.maxHealth);
    expect(player(sim).stamina).toBe(player(sim).stats.staminaMax);
  });

  it('rejects an unknown character', () => {
    expect(() => arena([{ team: 0, slot: 1, character: 'nobody' }])).toThrow(/Unknown character/);
  });
});

describe('pickups', () => {
  const quiet: PlayerSpawn[] = [{ team: 0, slot: 1, x: 0, z: 0, character: 'volt' }];

  it('spawns an orb every 20 seconds and a star every 40, outside the goal areas', () => {
    const sim = new Simulation({
      seed: 5,
      players: [{ team: 1, slot: 1, x: 18, z: 0 }],
      pickups: { orbIntervalSeconds: 20, starIntervalSeconds: 40, curseIntervalSeconds: NEVER, expirySeconds: 15 },
    });
    patchPlayer(sim, 0, { down: 1e9 });
    runAll(sim, [idle], 20 * TICK_RATE);
    expect(sim.world.pickups.map((p) => p.kind)).toEqual(['orb']);
    runAll(sim, [idle], 20 * TICK_RATE);
    // The first orb has expired by now (15 s), and the second orb arrives together with the first star.
    expect(sim.world.pickups.map((p) => p.kind)).toEqual(['orb', 'star']);

    const limitZ = sim.arena.halfLength - KEEPER.areaDepth;
    for (const pickup of sim.world.pickups) {
      expect(Math.abs(pickup.z)).toBeLessThan(limitZ);
      expect(Math.abs(pickup.x)).toBeLessThan(sim.arena.halfWidth);
    }
  });

  it('puts pickups in the same place for the same seed', () => {
    const positions = (): string[] => {
      const sim = new Simulation({ seed: 9, players: [{ team: 0, slot: 1, x: 18, z: 0 }] });
      patchPlayer(sim, 0, { down: 1e9 });
      runAll(sim, [idle], 40 * TICK_RATE);
      return sim.world.pickups.map((p) => `${p.kind}:${p.x}:${p.z}`);
    };
    expect(positions()).toEqual(positions());
  });

  it('removes an unclaimed pickup after it expires', () => {
    const sim = arena(quiet, { expirySeconds: 1 });
    sim.world.pickups.push({ id: 99, kind: 'orb', x: 15, z: 25, ticksLeft: TICK_RATE });
    run(sim, idle, TICK_RATE + 1);
    expect(sim.world.pickups).toHaveLength(0);
  });

  it('gives an orb to whoever touches it first, replacing a held one', () => {
    const sim = arena(quiet);
    patchPlayer(sim, 0, { orb: 'shield' });
    sim.world.pickups.push({ id: 99, kind: 'orb', x: 0, z: 0, ticksLeft: 600 });
    const events = run(sim, idle, 2);

    expect(sim.world.pickups).toHaveLength(0);
    expect(player(sim).orb).not.toBeNull();
    expect(events.some((e) => e.type === 'pickupTaken' && e.kind === 'orb')).toBe(true);
  });

  it('a star charges the signature, and a generic player cannot take it', () => {
    const sim = arena([...quiet, { team: 1, slot: 1, x: 0, z: 0 }]);
    sim.world.pickups.push({ id: 99, kind: 'star', x: 0, z: 0, ticksLeft: 600 });
    run(sim, idle, 2);
    expect(player(sim, 0).star).toBe(true);

    const generic = arena([{ team: 1, slot: 1, x: 0, z: 0 }]);
    generic.world.pickups.push({ id: 99, kind: 'star', x: 0, z: 0, ticksLeft: 600 });
    run(generic, idle, 2);
    expect(generic.world.pickups).toHaveLength(1);
  });

  it('keeps held power-ups, but not timed effects, through a goal reset', () => {
    const sim = arena(quiet);
    patchPlayer(sim, 0, { orb: 'shield', star: true, effects: { ...player(sim).effects, speedBurst: 500 } });
    placeBallAt(sim, 0, 31, 0, 25);
    run(sim, idle, 4 * TICK_RATE);

    expect(sim.goals).toEqual([1, 0]);
    expect(player(sim).orb).toBe('shield');
    expect(player(sim).star).toBe(true);
    expect(player(sim).effects.speedBurst).toBe(0);
  });
});

describe('power-ups', () => {
  it('speed burst raises top speed', () => {
    const topSpeed = (burst: boolean): number => {
      const sim = arena([{ team: 0, slot: 1, x: 0, z: -20 }]);
      if (burst) patchPlayer(sim, 0, { orb: 'speedBurst' });
      run(sim, { ...idle, moveX: 1, power: burst }, 1);
      run(sim, { ...idle, moveX: 1 }, 40);
      return Math.hypot(player(sim).vx, player(sim).vz);
    };
    expect(topSpeed(true)).toBeCloseTo(topSpeed(false) * POWERS.speedBurstFactor, 5);
  });

  it('infinite stamina lets a player sprint without running dry', () => {
    const sim = arena([{ team: 0, slot: 1, x: -15, z: 0 }]);
    patchPlayer(sim, 0, { orb: 'infiniteStamina' });
    run(sim, { ...idle, moveZ: 1, sprint: true, power: true }, 5 * TICK_RATE);
    expect(player(sim).stamina).toBe(player(sim).stats.staminaMax);
    expect(player(sim).sprintLocked).toBe(false);
  });

  it('uses the orb once and consumes it', () => {
    const sim = arena([{ team: 0, slot: 1 }]);
    patchPlayer(sim, 0, { orb: 'shield' });
    const events = run(sim, { ...idle, power: true }, 3);
    expect(player(sim).orb).toBeNull();
    expect(player(sim).effects.shield).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === 'powerUp')).toHaveLength(1);
  });

  it('refreshes an effect of the same type instead of stacking it', () => {
    const sim = arena([{ team: 0, slot: 1 }]);
    patchPlayer(sim, 0, { orb: 'speedBurst' });
    run(sim, { ...idle, power: true }, 1);
    run(sim, idle, 120);
    const mid = player(sim).effects.speedBurst;
    patchPlayer(sim, 0, { orb: 'speedBurst' });
    run(sim, { ...idle, power: true }, 1);
    expect(player(sim).effects.speedBurst).toBeGreaterThan(mid);
    expect(player(sim).effects.speedBurst).toBeLessThanOrEqual(5 * TICK_RATE);
  });

  it('shield absorbs the next tackle: no damage, no knockdown, and the tackler stumbles', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: -3 },
      { team: 1, slot: 1, x: 0, z: -1.5 },
    ]);
    placeBallAt(sim, 20, 20);
    sim.players[1]!.effects.shield = 600;
    runAll(sim, [{ ...idle, shoot: true }, idle], 12);

    expect(player(sim, 1).effects.shield).toBe(0);
    expect(player(sim, 1).health).toBe(player(sim, 1).stats.maxHealth);
    expect(player(sim, 1).down).toBe(0);
    expect(player(sim, 0).health).toBe(player(sim, 0).stats.maxHealth);
  });

  it('damage reveals an invisible player', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: -3 },
      { team: 1, slot: 1, x: 0, z: -1.5 },
    ]);
    placeBallAt(sim, 20, 20);
    sim.players[1]!.effects.invisible = 600;
    runAll(sim, [{ ...idle, shoot: true }, idle], 12);
    expect(player(sim, 1).effects.invisible).toBe(0);
  });

  it('double ball sends out two live balls for one shot, then the spare disappears', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -6 }]);
    run(sim, { ...idle, moveZ: 1 }, 60);
    patchPlayer(sim, 0, { effects: { ...player(sim).effects, doubleBall: 600 } });
    run(sim, { ...idle, shoot: true }, 30);
    run(sim, idle, 1);

    expect(sim.balls).toHaveLength(2);
    expect(sim.balls.map((ball) => ball.releasedBy)).toEqual([0, 0]);
    expect(player(sim).effects.doubleBall).toBe(0);

    run(sim, idle, POWERS.spareBallTicks + 5);
    expect(sim.balls).toHaveLength(1);
  });

  it('a goal with a spare ball in play still counts once and leaves one ball', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: 25 }]);
    run(sim, { ...idle, moveZ: 1 }, 1);
    placeBallAt(sim, 0, 29);
    const snap = sim.snapshot();
    const ball = snap.physics.balls[0]!;
    sim.restore({
      ...snap,
      physics: {
        ...snap.physics,
        nextBallId: 3,
        balls: [{ ...ball, vz: 30 }, { ...ball, id: 2, x: 15, z: 0, vz: 0 }],
      },
    });
    run(sim, idle, 60);
    expect(sim.goals).toEqual([1, 0]);
    expect(sim.balls).toHaveLength(1);
  });
});

describe('signature powers', () => {
  const press: PlayerCommand = { ...idle, signature: true };

  it('cannot be used without a star', () => {
    const sim = arena([{ team: 0, slot: 1, character: 'brick' }]);
    const events = run(sim, press, 3);
    expect(events.some((e) => e.type === 'signature')).toBe(false);
  });

  it('Disco Dash carries Disco Ron through an opponent without a tackle', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: -6, character: 'volt' },
      { team: 1, slot: 1, x: 0, z: -3.5 },
    ]);
    patchPlayer(sim, 0, { star: true, facingX: 0, facingZ: 1 });
    runAll(sim, [{ ...press, moveZ: 1 }, idle], 24);

    expect(player(sim, 0).star).toBe(false);
    expect(player(sim, 0).z).toBeGreaterThan(player(sim, 1).z + 1);
    expect(player(sim, 1).down).toBe(0);
    expect(player(sim, 0).health).toBe(player(sim, 0).stats.maxHealth);
  });

  it('Full House knocks down nearby opponents only', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: 0, character: 'brick' },
      { team: 1, slot: 1, x: 3, z: 0 },
      { team: 1, slot: 2, x: -15, z: 0 },
      { team: 0, slot: 2, x: 2, z: 2 },
    ]);
    patchPlayer(sim, 0, { star: true });
    runAll(sim, [press, idle, idle, idle], 2);

    expect(player(sim, 1).down).toBeGreaterThan(0);
    expect(player(sim, 2).down).toBe(0);
    expect(player(sim, 3).down).toBe(0);
  });

  it('Full House cannot knock down a keeper who is holding the ball', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: 26, character: 'brick' },
      { team: 1, slot: 0, x: 0, z: 29 },
    ]);
    placeBallAt(sim, 0, 28.5);
    runAll(sim, [idle, idle], 2);
    expect(player(sim, 1).carriedBallId).not.toBeNull();

    patchPlayer(sim, 0, { star: true });
    runAll(sim, [press, idle], 2);
    expect(player(sim, 1).down).toBe(0);
    expect(player(sim, 1).carriedBallId).not.toBeNull();
  });

  it('Full House is absorbed by a shield', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: 0, character: 'brick' },
      { team: 1, slot: 1, x: 3, z: 0 },
    ]);
    patchPlayer(sim, 0, { star: true });
    sim.players[1]!.effects.shield = 600;
    runAll(sim, [press, idle], 2);
    expect(player(sim, 1).down).toBe(0);
    expect(player(sim, 1).effects.shield).toBe(0);
  });

  it('Hot Sauce needs the ball, then knocks the keeper down', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: 10, character: 'ember' },
      { team: 1, slot: 0 },
    ]);
    patchPlayer(sim, 0, { star: true });
    run(sim, press, 2);
    expect(player(sim, 0).star).toBe(true);

    placeBallAt(sim, 0, 11);
    runAll(sim, [{ ...idle, moveZ: 1 }, idle], 5);
    expect(player(sim, 0).carriedBallId).not.toBeNull();

    runAll(sim, [press, idle], 1);
    expect(player(sim, 0).star).toBe(false);
    expect(sim.world.meteors).toHaveLength(1);

    runAll(sim, [idle, idle], 90);
    expect(player(sim, 1).down).toBeGreaterThan(0);
    expect(player(sim, 1).carriedBallId).toBeNull();
  });

  it('Secondhand Smoke spawns decoys that run ahead and fade', () => {
    const sim = arena([{ team: 0, slot: 1, x: 0, z: -10, character: 'mist' }]);
    patchPlayer(sim, 0, { star: true, facingX: 0, facingZ: 1 });
    run(sim, press, 1);
    expect(sim.world.decoys).toHaveLength(2);
    run(sim, idle, 60);
    for (const decoy of sim.world.decoys) expect(decoy.z).toBeGreaterThan(-5);
    run(sim, idle, 6 * TICK_RATE);
    expect(sim.world.decoys).toHaveLength(0);
  });

  it('Last Orders blocks the ball and players until it melts', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: -12, character: 'tundra' },
      { team: 1, slot: 1, x: 0, z: 2 },
    ]);
    patchPlayer(sim, 0, { star: true, facingX: 0, facingZ: 1 });
    run(sim, press, 1);
    expect(sim.world.walls).toHaveLength(1);

    const shootAtWall = (): number => {
      patchPlayer(sim, 0, { x: 15, z: -20 });
      placeBallAt(sim, 0, -10.5, 0, 20);
      runAll(sim, [idle, idle], 40);
      return sim.balls[0]!.z;
    };
    expect(shootAtWall()).toBeLessThan(-8);

    patchPlayer(sim, 0, { x: 0, z: -12 });
    runAll(sim, [{ ...idle, moveZ: 1 }, idle], 60);
    expect(player(sim, 0).z).toBeLessThan(-8.5);

    run(sim, idle, 7 * TICK_RATE);
    expect(sim.world.walls).toHaveLength(0);
    expect(shootAtWall()).toBeGreaterThan(-7);
  });
});

describe('snapshots', () => {
  it('restoring a snapshot with powers active replays to the same state', () => {
    const sim = arena([
      { team: 0, slot: 1, x: 0, z: -10, character: 'tundra' },
      { team: 1, slot: 1, x: 3, z: 3, character: 'mist' },
    ]);
    patchPlayer(sim, 0, { star: true, orb: 'speedBurst', facingX: 0, facingZ: 1 });
    patchPlayer(sim, 1, { star: true, facingX: 0, facingZ: -1 });
    runAll(sim, [{ ...idle, signature: true, power: true }, { ...idle, signature: true }], 3);

    const snapshot = sim.snapshot();
    const script: PlayerCommand[] = [{ ...idle, moveX: 1 }, { ...idle, moveZ: -1 }];
    runAll(sim, script, 120);
    const expected = hashSnapshot(sim.snapshot());

    sim.restore(snapshot);
    runAll(sim, script, 120);
    expect(hashSnapshot(sim.snapshot())).toBe(expected);
  });
});
