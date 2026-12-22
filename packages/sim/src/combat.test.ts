import { describe, expect, it } from 'vitest';
import { NEUTRAL_COMMAND as still } from './commands';
import type { Simulation } from './simulation';
import { patchPlayer, placeBall, player, runAll, scenario } from './test-helpers';
import { ACTIONS, COMBAT, KEEPER, PLAYER } from './tuning';
import type { SimEvent } from './types';

/** Facing the carrier reaches the ball first. Coming from behind hits the player first. */
function tackleScenario(from: 'front' | 'behind', seed = 1): Simulation {
  const sim = scenario(
    [
      { team: 0, slot: 1, x: 0, z: from === 'front' ? -6 : 6 },
      { team: 1, slot: 1, x: 0, z: 1.5 },
    ],
    seed,
  );
  runAll(sim, [still, { ...still, moveZ: -1 }], 8);
  expect(player(sim, 1).carriedBallId).not.toBeNull();
  return sim;
}

/** Runs the tackler toward the carrier and fires `button` once when within reach. Returns all events. */
function tackleWhenClose(sim: Simulation, button: 'pass' | 'shoot', closeness = 2.4): SimEvent[] {
  const events: SimEvent[] = [];
  let fired = false;
  for (let i = 0; i < 200; i++) {
    const tackler = player(sim, 0);
    const target = player(sim, 1);
    const near = Math.hypot(target.x - tackler.x, target.z - tackler.z) <= closeness;
    const fire: boolean = near && !fired;
    fired ||= fire;
    const dirZ = Math.sign(target.z - tackler.z) || 1;
    events.push(...sim.step([{ ...still, moveZ: dirZ, [button]: fire }, still]));
    if (fired && tackler.actionTicks === 0 && tackler.recovery === 0 && i > 5) break;
  }
  return events;
}

describe('tackles', () => {
  it('steals the ball when the tackle reaches it first, without damage', () => {
    const sim = tackleScenario('front');
    const events = tackleWhenClose(sim, 'pass', 2.7);

    expect(events).toContainEqual({ type: 'steal', playerId: 0, fromId: 1 });
    expect(player(sim, 0).carriedBallId).not.toBeNull();
    expect(player(sim, 1).carriedBallId).toBeNull();
    expect(player(sim, 0).health).toBe(COMBAT.maxHealth);
    expect(player(sim, 1).health).toBe(COMBAT.maxHealth);
  });

  it('a slide tackle also steals the ball', () => {
    const sim = tackleScenario('front');
    const events = tackleWhenClose(sim, 'shoot', 3.4);
    expect(events).toContainEqual({ type: 'steal', playerId: 0, fromId: 1 });
  });

  it.each(['pass', 'shoot'] as const)('damages both players on body contact but only a slide knocks down the defender (%s)', (button) => {
    const sim = tackleScenario('behind');
    patchPlayer(sim, 0, { stats: { ...player(sim, 0).stats, strength: 10 } });
    const events = tackleWhenClose(sim, button, 2.3);

    const hit = events.find((e) => e.type === 'tackle');
    if (hit?.type !== 'tackle') throw new Error('expected a body contact');
    expect(hit.loserId).toBe(1);
    const action = button === 'pass' ? ACTIONS.standing : ACTIONS.slide;
    expect(player(sim, 0).health).toBe(COMBAT.maxHealth - action.damage);
    const defender = player(sim, 1);
    expect(defender.health).toBe(COMBAT.maxHealth - action.damage);
    expect(player(sim, 0).down).toBe(0);
    if (button === 'shoot') {
      expect(defender.down).toBeGreaterThan(0);
      expect(defender.carriedBallId).toBeNull();
    } else {
      expect(defender.down).toBe(0);
      expect(defender.stumble).toBe(0);
      expect(defender.carriedBallId).not.toBeNull();
    }
  });

  it('passes through a player who is immune', () => {
    const sim = tackleScenario('behind');
    patchPlayer(sim, 1, { immunity: 500 });
    const events = tackleWhenClose(sim, 'pass', 2.3);

    expect(events.some((e) => e.type === 'tackle' || e.type === 'steal')).toBe(false);
    expect(player(sim, 1).health).toBe(COMBAT.maxHealth);
  });

  it('refuses to tackle without enough stamina', () => {
    const sim = tackleScenario('front');
    const events: SimEvent[] = [];
    for (let i = 0; i < 80; i++) {
      patchPlayer(sim, 0, { stamina: ACTIONS.standing.stamina - 1 });
      const near = Math.abs(player(sim, 1).z - player(sim, 0).z) <= 2.7;
      events.push(...sim.step([{ ...still, moveZ: 1, pass: near }, still]));
    }
    expect(events.some((e) => e.type === 'steal' || e.type === 'tackle')).toBe(false);
    expect(player(sim, 0).action).toBe('none');
  });

  it('never lets a keeper tackle', () => {
    const sim = scenario([
      { team: 0, slot: 0, x: 0, z: -29 },
      { team: 1, slot: 1, x: 0, z: -27 },
    ]);
    runAll(sim, [{ ...still, pass: true }, still], 3);
    expect(player(sim, 0).action).toBe('none');
  });
});

describe('tackling an idle ball carrier', () => {
  // Ash is too weak to win a body contact against Big Rita, even with a slide.
  function behindIdleCarrier() {
    const sim = scenario([
      { team: 0, slot: 1, character: 'mist', x: 0, z: 1.8 },
      { team: 1, slot: 1, character: 'brick', x: 0, z: 0 },
    ]);
    runAll(sim, [], COMBAT.idleStealTicks);
    expect(player(sim, 1).carriedBallId).not.toBeNull();
    return sim;
  }

  it.each(['pass', 'shoot'] as const)('steals from behind without hurting either player (%s)', (button) => {
    const sim = behindIdleCarrier();
    const ballId = player(sim, 1).carriedBallId;

    const events = sim.step([{ ...still, moveZ: -1, [button]: true }]);

    expect(events).toEqual([{ type: 'steal', playerId: 0, fromId: 1 }]);
    expect(player(sim, 0).carriedBallId).toBe(ballId);
    expect(player(sim, 1).carriedBallId).toBeNull();
    for (const p of sim.players) {
      expect(p.health).toBe(p.stats.maxHealth);
      expect(p.down).toBe(0);
    }
  });

  it('still requires the tackle to connect', () => {
    const sim = behindIdleCarrier();
    runAll(sim, [{ ...still, moveZ: 1, pass: true }], ACTIONS.standing.ticks);
    expect(player(sim, 1).carriedBallId).not.toBeNull();
  });

  it.each([{ moveZ: -1 }, { shoot: true }])('resumes normal contact as soon as the carrier acts (%o)', (input) => {
    const sim = behindIdleCarrier();
    const events = sim.step([{ ...still, moveZ: -1, pass: true }, { ...still, ...input }]);

    expect(events).toContainEqual({ type: 'tackle', tacklerId: 0, targetId: 1, loserId: 0 });
    expect(player(sim, 1).carriedBallId).not.toBeNull();
  });

  it('still lets a shield absorb a body hit', () => {
    const sim = behindIdleCarrier();
    player(sim, 1).effects.shield = 60;
    sim.step([{ ...still, moveZ: -1, pass: true }]);

    expect(player(sim, 1).effects.shield).toBe(0);
    expect(player(sim, 1).carriedBallId).not.toBeNull();
    expect(player(sim, 0).stumble).toBeGreaterThan(0);
  });
});

describe('health and knockdown', () => {
  it('knocks a player down at zero health, and they return at half health with brief immunity', () => {
    const sim = tackleScenario('behind');
    patchPlayer(sim, 1, { health: 3 });
    tackleWhenClose(sim, 'pass', 2.3);

    const target = player(sim, 1);
    expect(target.down).toBeGreaterThan(0);
    expect(target.health).toBeLessThanOrEqual(0);

    runAll(sim, [still, still], target.down + 1);
    expect(player(sim, 1).down).toBe(0);
    expect(player(sim, 1).health).toBe(COMBAT.maxHealth * COMBAT.healthAfterKnockdown);
    expect(player(sim, 1).immunity).toBeGreaterThan(0);
  });

  it('lasts a seeded random time, so some players get up sooner than others', () => {
    const lengths = new Set<number>();
    for (let seed = 1; seed <= 8; seed++) {
      const sim = tackleScenario('behind', seed);
      patchPlayer(sim, 1, { health: 3 });
      tackleWhenClose(sim, 'pass', 2.3);

      const { down, downTicks } = player(sim, 1);
      expect(down).toBeGreaterThan(0);
      expect(downTicks).toBeGreaterThanOrEqual(COMBAT.knockdownMinTicks);
      expect(downTicks).toBeLessThanOrEqual(COMBAT.knockdownMaxTicks);
      lengths.add(downTicks);
    }
    expect(lengths.size).toBeGreaterThan(1);
  });

  it('ignores commands while knocked down', () => {
    const sim = scenario([{ team: 0, slot: 1, x: 0, z: -6 }]);
    patchPlayer(sim, 0, { down: 60 });
    runAll(sim, [{ ...still, moveZ: 1, sprint: true }], 30);
    expect(player(sim).z).toBeCloseTo(-6, 5);
  });
});

describe('call for pass and player spacing', () => {
  it('calls when a teammate has possession and ignores slide input', () => {
    const sim = scenario([
      { team: 0, slot: 1, x: 0, z: -6 },
      { team: 0, slot: 2, x: 0, z: 0 },
    ]);
    runAll(sim, [still, still], 1);
    runAll(sim, [{ ...still, shoot: true }], 1);
    expect(player(sim).action).toBe('none');
    runAll(sim, [{ ...still, pass: true }], 2);
    expect(player(sim).calling).toBe(true);
    expect(player(sim).action).toBe('none');
    runAll(sim, [still], 1);
    expect(player(sim).calling).toBe(false);
  });

  it('pushes overlapping players apart', () => {
    const sim = scenario([
      { team: 0, slot: 1, x: 5, z: -10 },
      { team: 1, slot: 1, x: 5.2, z: -10 },
    ]);
    runAll(sim, [still, still], 5);
    const gap = Math.hypot(player(sim, 0).x - player(sim, 1).x, player(sim, 0).z - player(sim, 1).z);
    expect(gap).toBeGreaterThanOrEqual(COMBAT.separationDistance - 1e-6);
  });
});

describe('goalkeeper', () => {
  it('stays inside the goal area', () => {
    const sim = scenario([{ team: 0, slot: 0, x: 0, z: -29 }]);
    runAll(sim, [{ ...still, moveX: 1, moveZ: 1 }], 120);
    expect(player(sim).x).toBeLessThanOrEqual(KEEPER.areaHalfWidth - PLAYER.radius + 1e-9);
    expect(player(sim).z).toBeGreaterThanOrEqual(-(sim.arena.halfLength - PLAYER.radius) - 1e-9);
    expect(player(sim).z).toBeLessThanOrEqual(-(sim.arena.halfLength - KEEPER.areaDepth) + 1e-9);

    runAll(sim, [{ ...still, moveZ: 1 }], 120);
    expect(player(sim).z).toBeLessThanOrEqual(-(sim.arena.halfLength - KEEPER.areaDepth) + 1e-9);
  });

  it('catches a high ball that an outfield player could not reach', () => {
    const sim = scenario([{ team: 0, slot: 0, x: 0, z: -29 }]);
    placeBall(sim, 0.5, -28.5, { y: 2 });
    runAll(sim, [still], 2);
    expect(player(sim).carriedBallId).not.toBeNull();
  });

  it.each(['pass', 'shoot'] as const)('cannot be robbed or knocked down while holding the ball (%s)', (button) => {
    const sim = scenario([
      { team: 0, slot: 0, x: 0, z: -29 },
      { team: 1, slot: 1, x: 0, z: -26.8 },
    ]);
    placeBall(sim, 0, -28.5);
    runAll(sim, [still, still], 2);
    expect(player(sim, 0).carriedBallId).not.toBeNull();

    const events = runAll(sim, [still, { ...still, moveZ: -1, [button]: true }], 30);

    expect(player(sim, 0).carriedBallId).not.toBeNull();
    expect(player(sim, 0).down).toBe(0);
    expect(player(sim, 0).health).toBe(player(sim, 0).stats.maxHealth);
    expect(events.some((e) => e.type === 'steal' || e.type === 'tackle')).toBe(false);
  });

  it('cannot have a ball it just threw snatched by an opponent standing in front of it', () => {
    const sim = scenario([
      { team: 0, slot: 0, x: 0, z: -29 },
      { team: 1, slot: 1, x: 0, z: -27.6 },
    ]);
    placeBall(sim, 0, -28.5);
    runAll(sim, [still, still], 2);
    expect(player(sim, 0).carriedBallId).not.toBeNull();

    runAll(sim, [{ ...still, shoot: true }, still], 5);
    const events = runAll(sim, [still, still], KEEPER.releaseGraceTicks);

    expect(events.some((e) => e.type === 'kick')).toBe(true);
    expect(events.some((e) => e.type === 'steal')).toBe(false);
    expect(player(sim, 1).carriedBallId).toBeNull();
  });

  it('can be robbed again once the ball is loose', () => {
    const sim = scenario([
      { team: 0, slot: 0, x: 0, z: -29 },
      { team: 1, slot: 1, x: 0, z: -26.8 },
    ]);
    const events = runAll(sim, [still, { ...still, moveZ: -1, pass: true }], 30);
    expect(events.some((e) => e.type === 'tackle' || e.type === 'steal')).toBe(true);
  });
});

describe('missed tackles', () => {
  it.each([
    ['standing', 'pass', false],
    ['slide', 'shoot', true],
  ] as const)('only freezes the tackler after a missed slide (%s)', (kind, button, freezes) => {
    const sim = scenario([{ team: 0, slot: 1, x: 0, z: -6 }]);
    placeBall(sim, 20, 20);
    const spec = ACTIONS[kind];
    runAll(sim, [{ ...still, [button]: true }], 1);
    runAll(sim, [still], spec.ticks - 1);

    const recovery = freezes ? Math.round(spec.recovery * COMBAT.whiffRecoveryFactor) : spec.recovery;
    expect(player(sim, 0).action).toBe('none');
    expect(player(sim, 0).recovery).toBe(recovery);
    expect(player(sim, 0).whiffTicks).toBe(freezes ? recovery : 0);

    runAll(sim, [still], player(sim, 0).recovery);
    expect(player(sim, 0).recovery).toBe(0);
    expect(player(sim, 0).whiffTicks).toBe(0);
  });
});
