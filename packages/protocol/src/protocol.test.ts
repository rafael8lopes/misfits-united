import { BotDriver, NEUTRAL_COMMAND, randomLineup, Rng, Simulation, type PlayerCommand, type SimEvent } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { CURSE_EFFECT_IDS } from '@spf/content';
import { ProtocolError } from './binary';
import { decodeInput, encodeInput, MAX_INPUT_COMMANDS, quantiseCommand } from './input';
import { CLIENT_MESSAGES, JoinOptionsSchema, MESSAGE, NICKNAME_MAX_LENGTH, SeatSchema } from './messages';
import { buildSnapshot, decodeSnapshot, encodeSnapshot, MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_EVENTS, type Snapshot } from './snapshot';
import { CONTENT_FINGERPRINT } from './version';

/** A full match with bots everywhere, advanced to `ticks`. Returns what the server would send at each step. */
function playedMatch(seed: number, ticks: number): { sim: Simulation; events: SimEvent[][] } {
  const rng = new Rng(seed);
  const sim = new Simulation({ seed, matchSeconds: 180, lineups: [randomLineup(rng), randomLineup(rng)] });
  const bots = new BotDriver(seed);
  const events: SimEvent[][] = [];
  for (let i = 0; i < ticks; i++) events.push(sim.step(bots.commands(sim)));
  return { sim, events };
}

const close = (a: number, b: number, tolerance: number): void => expect(Math.abs(a - b)).toBeLessThanOrEqual(tolerance);

function expectSameSnapshot(decoded: Snapshot, original: Snapshot): void {
  expect(decoded.tick).toBe(original.tick);
  expect(decoded.status).toEqual(original.status);
  expect(decoded.view.goal).toEqual(original.view.goal);
  expect(decoded.hidden).toEqual(original.hidden);
  expect(decoded.events).toHaveLength(original.events.length);
  expect(decoded.self.orb).toBe(original.self.orb);
  expect(decoded.self.effects).toEqual(original.self.effects);
  expect(decoded.self.curse).toBe(original.self.curse);
  close(decoded.self.curseLeft, original.self.curseLeft, 1 / 255);
  expect(decoded.self.down).toBe(original.self.down);
  expect(decoded.self.frozen).toBe(original.self.frozen);
  expect(decoded.self.sprintLocked).toBe(original.self.sprintLocked);
  close(decoded.self.stamina, original.self.stamina, 1 / 255);
  close(decoded.self.health, original.self.health, 1 / 255);
  close(decoded.self.charge, original.self.charge, 1 / 255);

  const { players, balls, pickups, walls, decoys } = original.view;
  expect(decoded.view.players).toHaveLength(players.length);
  players.forEach((player, i) => {
    const got = decoded.view.players[i];
    if (!got) throw new Error('missing player');
    close(got.x, player.x, 0.01);
    close(got.z, player.z, 0.01);
    // Facing directly downfield can round-trip as either +π or -π.
    const delta = Math.atan2(got.facingX, got.facingZ) - Math.atan2(player.facingX, player.facingZ);
    close(Math.atan2(Math.sin(delta), Math.cos(delta)), 0, 0.001);
    close(got.speed, Math.min(player.speed, 31.875), 0.07);
    close(got.downLeft, player.downLeft, 1 / 255);
    close(got.frozen, player.frozen, 1 / 255);
    for (const key of ['action', 'carrying', 'charging', 'kicking', 'calling', 'down', 'immune', 'shield', 'invisible', 'star', 'curse', 'vomiting'] as const) {
      expect(got[key]).toBe(player[key]);
    }
  });
  expect(decoded.view.balls.map((b) => [b.id, b.meteor])).toEqual(balls.map((b) => [b.id & 0xffff, b.meteor]));
  balls.forEach((ball, i) => {
    close(decoded.view.balls[i]?.x ?? NaN, ball.x, 0.01);
    close(decoded.view.balls[i]?.y ?? NaN, ball.y, 0.01);
    close(decoded.view.balls[i]?.vz ?? NaN, ball.vz, 0.01);
  });
  expect(decoded.view.pickups.map((p) => [p.id, p.kind, p.expiring])).toEqual(pickups.map((p) => [p.id, p.kind, p.expiring]));
  expect(decoded.view.walls).toHaveLength(walls.length);
  expect(decoded.view.decoys.map((d) => [d.id, d.team])).toEqual(decoys.map((d) => [d.id, d.team]));
}

describe('input messages', () => {
  const sample: PlayerCommand[] = [
    { ...NEUTRAL_COMMAND, moveX: 0.7071, moveZ: -0.7071, sprint: true },
    { ...NEUTRAL_COMMAND, shoot: true },
    { ...NEUTRAL_COMMAND, moveX: -1, pass: true, power: true, signature: true },
  ];

  it('round-trips commands, quantising movement to 1/127', () => {
    const decoded = decodeInput(encodeInput({ seq: 123_456, commands: sample }));

    expect(decoded.seq).toBe(123_456);
    expect(decoded.commands).toEqual(sample.map(quantiseCommand));
    expect(decoded.commands[0]?.moveX).toBeCloseTo(0.7071, 2);
  });

  it('uses the same zero for a nearly centred axis when aiming straight back', () => {
    const command = { ...NEUTRAL_COMMAND, shoot: true, moveX: -0.001, moveZ: 0.3 };
    const received = decodeInput(encodeInput({ seq: 1, commands: [command] })).commands[0]!;
    expect(quantiseCommand(command).moveX).toBe(received.moveX);
  });

  it('stays tiny: a header of six bytes plus three per command', () => {
    expect(encodeInput({ seq: 1, commands: sample })).toHaveLength(6 + 3 * sample.length);
  });

  it('packs stick control and every digital shot direction and stride into the same three bytes', () => {
    const stick = { ...NEUTRAL_COMMAND, shoot: true, moveX: -0.5, sprint: true, signature: true };
    const commands: PlayerCommand[] = [stick];
    for (const turn of [-1, 0, 1] as const) {
      for (const advance of [true, false]) commands.push({ ...stick, aim: { turn, advance } });
    }
    const bytes = encodeInput({ seq: 7, commands });
    expect(bytes).toHaveLength(6 + 3 * 7);
    expect(decodeInput(bytes).commands).toEqual(commands.map(quantiseCommand));
    bytes[8] = bytes[8]! | 0x80;
    expect(() => decodeInput(bytes)).toThrow(ProtocolError);
    expect(() => encodeInput({ seq: 1, commands: [{ ...stick, aim: 'bot' }] })).toThrow(ProtocolError);
    expect(() => encodeInput({ seq: 1, commands: [{ ...stick, aim: 'repeat' }] })).toThrow(ProtocolError);
  });

  it('refuses to send or accept an empty or oversized packet', () => {
    expect(() => encodeInput({ seq: 1, commands: [] })).toThrow(ProtocolError);
    expect(() => encodeInput({ seq: 1, commands: Array(MAX_INPUT_COMMANDS + 1).fill(NEUTRAL_COMMAND) })).toThrow(ProtocolError);

    const packet = encodeInput({ seq: 1, commands: [NEUTRAL_COMMAND] });
    const oversized = Uint8Array.from(packet);
    oversized[5] = MAX_INPUT_COMMANDS + 1;
    expect(() => decodeInput(oversized)).toThrow(ProtocolError);
  });

  it('rejects truncated, padded, mistyped and unknown-button packets, and clamps a hostile axis value', () => {
    const packet = encodeInput({ seq: 1, commands: [NEUTRAL_COMMAND] });
    expect(() => decodeInput(packet.slice(0, packet.length - 1))).toThrow(ProtocolError);
    expect(() => decodeInput(Uint8Array.from([...packet, 0]))).toThrow(ProtocolError);
    expect(() => decodeInput(Uint8Array.from([9, ...packet.slice(1)]))).toThrow(ProtocolError);

    const badButton = Uint8Array.from(packet);
    badButton[packet.length - 1] = 0x80;
    expect(() => decodeInput(badButton)).toThrow(ProtocolError);

    const hostile = Uint8Array.from(packet);
    hostile[6] = 0x80;
    expect(decodeInput(hostile).commands[0]?.moveX).toBe(-1);
  });
});

describe('snapshots', () => {
  it('keeps the scorer and the goal clock when the scoring event is no longer in the packet', () => {
    const sim = new Simulation({ seed: 1, startPhase: 'playing' });
    const snapshot = sim.snapshot();
    const shooter = snapshot.players[8]!;
    sim.restore({
      ...snapshot,
      players: snapshot.players.map((p) => ({
        ...p, carriedBallId: null, effects: { ...p.effects, invisible: p.id === shooter.id ? 90 : 0 },
      })),
      physics: {
        ...snapshot.physics,
        balls: [{ ...snapshot.physics.balls[0]!, z: -sim.arena.halfLength - 1, releasedBy: shooter.id }],
      },
    });
    sim.step([]);
    for (let i = 0; i < 37; i++) sim.step([]);
    const packet = buildSnapshot(sim, [], { team: 0, index: 1 });
    const decoded = decodeSnapshot(encodeSnapshot(packet));
    expect(decoded.view.goal).toEqual({ team: 1, scorerId: shooter.id, tick: 0, elapsedTicks: 37 });
    expect(decoded.hidden).not.toContain(shooter.id);
    expect(decoded.view.players[shooter.id]?.speed).toBe(0);
  });

  it('round-trips real match state through the binary format', () => {
    const { sim, events } = playedMatch(7, 60 * 40);
    const viewer = { team: 0, index: 4 } as const;

    for (const recent of [events.slice(-2).flat(), []]) {
      const snapshot = buildSnapshot(sim, recent, viewer);
      expectSameSnapshot(decodeSnapshot(encodeSnapshot(snapshot)), snapshot);
    }
  });

  it('round-trips every kind of event exactly', () => {
    const everything: SimEvent[] = [
      { type: 'impact', surface: 'ice', speed: 12.25, ballId: 301 },
      { type: 'receive', playerId: 1, speed: 20 },
      { type: 'goal', team: 1, tick: 4_000_000 },
      { type: 'kick', playerId: 3, kind: 'shot', speed: 28.75 },
      { type: 'kick', playerId: 3, kind: 'lob', speed: 13 },
      { type: 'steal', playerId: 2, fromId: 7 },
      { type: 'steal', playerId: 2, fromId: null },
      { type: 'tackle', tacklerId: 1, targetId: 9, loserId: 1 },
      { type: 'knockdown', playerId: 8 },
      { type: 'pickupSpawn', kind: 'star' },
      { type: 'pickupTaken', playerId: 6, kind: 'orb', powerUp: 'shield' },
      { type: 'pickupTaken', playerId: 6, kind: 'star', powerUp: null },
      { type: 'pickupSpawn', kind: 'curse' },
      { type: 'pickupTaken', playerId: 6, kind: 'curse', powerUp: null },
      ...CURSE_EFFECT_IDS.map((curse) => ({ type: 'cursed', playerId: 4, curse }) as const),
      { type: 'powerUp', playerId: 5, powerUp: 'doubleBall' },
      { type: 'signature', playerId: 5, signature: 'iceWall' },
      { type: 'phase', phase: 'goal' },
      { type: 'goldenGoal' },
      { type: 'matchEnd', winner: null },
      { type: 'matchEnd', winner: 0 },
    ];
    const { sim } = playedMatch(1, 10);

    const decoded = decodeSnapshot(encodeSnapshot(buildSnapshot(sim, everything, { team: 0, index: 1 })));
    expect(decoded.events).toEqual(everything);
  });

  it('sends curses, vomiting and cursed orbs, including an expiring one', () => {
    // Start clean so a bot cannot already have a different curse.
    const sim = new Simulation({ seed: 7, startPhase: 'playing' });
    const state = sim.snapshot();
    sim.restore({
      ...state,
      players: state.players.map((p) =>
        p.id === 1
          ? { ...p, retch: 20, effects: { ...p.effects, vomit: 200 } }
          : p.id === 6
            ? { ...p, effects: { ...p.effects, fog: 100 } }
            : p,
      ),
      world: {
        ...state.world,
        pickups: [
          { id: 700, kind: 'curse', x: 3.5, z: -4, ticksLeft: 60 },
          { id: 71, kind: 'orb', x: 0, z: 0, ticksLeft: 600 },
        ],
      },
    });

    const snapshot = buildSnapshot(sim, [], { team: 0, index: 1 });
    expect(snapshot.self.curse).toBe('vomit');
    const decoded = decodeSnapshot(encodeSnapshot(snapshot));
    expectSameSnapshot(decoded, snapshot);
    expect(decoded.self.curse).toBe('vomit');
    expect(decoded.self.curseLeft).toBeGreaterThan(0);
    expect(decoded.view.players[1]).toMatchObject({ curse: 'vomit', vomiting: true });
    expect(decoded.view.players[6]).toMatchObject({ curse: 'fog', vomiting: false });
    expect(decoded.view.pickups.map((p) => [p.kind, p.expiring])).toEqual([['curse', true], ['orb', false]]);
  });

  it('withholds invisible opponents completely, but not invisible teammates', () => {
    const { sim } = playedMatch(2, 120);
    const state = sim.snapshot();
    const [mate, enemy] = [state.players.find((p) => p.team === 0 && p.slot === 2), state.players.find((p) => p.team === 1 && p.slot === 3)];
    if (!mate || !enemy) throw new Error('players missing');
    sim.restore({
      ...state,
      players: state.players.map((p) => (p === mate || p === enemy ? { ...p, effects: { ...p.effects, invisible: 300 } } : p)),
    });

    const snapshot = buildSnapshot(sim, [], { team: 0, index: 1 });
    expect(snapshot.hidden).toEqual([enemy.id]);

    const decoded = decodeSnapshot(encodeSnapshot(snapshot));
    expect(decoded.hidden).toEqual([enemy.id]);
    expect(decoded.view.players[enemy.id]).toMatchObject({ x: 0, z: 0, invisible: true, carrying: false });
    expect(decoded.view.players[mate.id]?.invisible).toBe(true);
    expect(decoded.view.players[mate.id]?.x).toBeCloseTo(mate.x, 1);

    // The other team's view is the mirror image.
    expect(buildSnapshot(sim, [], { team: 1, index: 6 }).hidden).toEqual([mate.id]);
  });

  it('only carries private motion for an active controller and validates its flags and ball ID', () => {
    const sim = new Simulation({ seed: 1, startPhase: 'playing' });
    const me = sim.players[4]!;
    Object.assign(me, { vx: -1.25, vz: 2, shootHeld: true, shotAim: { heldTicks: -20, pending: -1, advancing: true } });
    me.effects.speedBurst = 361;
    me.stamina = 20 - 1 / 60;
    const viewer = { team: 0, index: 4 } as const;
    const spectator = encodeSnapshot(buildSnapshot(sim, [], viewer));
    expect(decodeSnapshot(spectator).motion).toBeNull();
    spectator[spectator.length - 3] = 65;
    expect(() => decodeSnapshot(spectator)).toThrow('Invalid motion flags');

    const privateState = buildSnapshot(sim, [], { ...viewer, lastAppliedSeq: null });
    expect(() => decodeSnapshot(encodeSnapshot({ ...privateState, motion: { ...privateState.motion!, stamina: -1 } }))).toThrow('Invalid stamina');
    expect(() => encodeSnapshot({ ...privateState, motion: { ...privateState.motion!, stamina: NaN } })).toThrow(ProtocolError);
    for (const lastAppliedSeq of [null, 0, 0xffffffff]) {
      const snapshot = buildSnapshot(sim, [], { ...viewer, lastAppliedSeq, gaps: 5 });
      expect(snapshot.motion?.carriedBallId).toBe(sim.balls[0]!.id);
      expect(decodeSnapshot(encodeSnapshot(snapshot)).motion).toEqual(snapshot.motion);
      const bad = { ...snapshot, motion: { ...snapshot.motion!, carriedBallId: 456 } };
      expect(() => decodeSnapshot(encodeSnapshot(bad))).toThrow('Missing carried ball');
    }
  });

  it('fits in one small packet throughout a whole match', () => {
    let biggest = 0;
    for (const seed of [3, 4]) {
      const rng = new Rng(seed);
      const sim = new Simulation({ seed, matchSeconds: 180, lineups: [randomLineup(rng), randomLineup(rng)] });
      const bots = new BotDriver(seed);
      let pending: SimEvent[] = [];
      for (let tick = 0; tick < 60 * 190 && sim.phase !== 'ended'; tick++) {
        pending.push(...sim.step(bots.commands(sim)));
        if (tick % 2 === 1) {
          biggest = Math.max(biggest, encodeSnapshot(buildSnapshot(sim, pending, { team: 0, index: 4, lastAppliedSeq: tick + 1 })).length);
          pending = [];
        }
      }
    }
    // Far below a typical 1200-byte network packet.
    expect(biggest).toBeLessThan(500);
  }, 60_000);

  it('rejects truncated and padded snapshots', () => {
    const { sim } = playedMatch(1, 30);
    const bytes = encodeSnapshot(buildSnapshot(sim, [], { team: 0, index: 1 }));
    expect(() => decodeSnapshot(bytes.slice(0, bytes.length - 3))).toThrow(ProtocolError);
    expect(() => decodeSnapshot(Uint8Array.from([...bytes, 1]))).toThrow(ProtocolError);
    expect(() => decodeSnapshot(Uint8Array.from([1, ...bytes.slice(1)]))).toThrow(ProtocolError);
  });
});

describe('room messages', () => {
  it('accepts a valid seat and rejects bad slots, teams and characters', () => {
    expect(SeatSchema.safeParse({ team: 1, slot: 4, character: 'volt' }).success).toBe(true);
    for (const bad of [
      { team: 1, slot: 0, character: 'volt' },
      { team: 1, slot: 5, character: 'volt' },
      { team: 2, slot: 1, character: 'volt' },
      { team: 0, slot: 1, character: 'keeper' },
      { team: 0, slot: 1.5, character: 'volt' },
    ]) {
      expect(SeatSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('limits match length to the three offered lengths', () => {
    const settings = CLIENT_MESSAGES[MESSAGE.settings];
    expect(settings.safeParse({ matchSeconds: 240 }).success).toBe(true);
    expect(settings.safeParse({ matchSeconds: 1 }).success).toBe(false);
  });

  it('trims nicknames and rejects empty or long ones', () => {
    const join = (nickname: string) => JoinOptionsSchema.safeParse({ version: 1, fingerprint: CONTENT_FINGERPRINT, nickname });
    expect(join('  Rafa ')).toMatchObject({ success: true, data: { nickname: 'Rafa' } });
    expect(join('   ').success).toBe(false);
    expect(join('x'.repeat(NICKNAME_MAX_LENGTH)).success).toBe(true);
    expect(join('x'.repeat(NICKNAME_MAX_LENGTH + 1)).success).toBe(false);
  });
});

describe('snapshot safety limits', () => {
  const snapshot = buildSnapshot(playedMatch(7, 1).sim, [], { team: 0, index: 1 });
  const decode = (changes: Partial<Snapshot>) => decodeSnapshot(encodeSnapshot({ ...snapshot, ...changes }));

  it('rejects invalid counts, player references and oversized snapshots', () => {
    expect(() => decode({ view: { ...snapshot.view, players: snapshot.view.players.slice(1) } })).toThrow(ProtocolError);
    expect(() => decode({ events: [{ type: 'knockdown', playerId: 10 }] })).toThrow(ProtocolError);
    expect(() => decode({ events: [{ type: 'steal', playerId: 1, fromId: 200 }] })).toThrow(ProtocolError);
    expect(() => decodeSnapshot(new Uint8Array(MAX_SNAPSHOT_BYTES + 1))).toThrow('Invalid snapshot payload');
    expect(() => decode({ events: Array.from({ length: MAX_SNAPSHOT_EVENTS + 1 }, () => ({ type: 'goldenGoal' as const })) })).toThrow(ProtocolError);
  });
});
