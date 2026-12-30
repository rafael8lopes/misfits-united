import { CHARACTERS } from '@spf/content';
import {
  decodeSnapshot,
  encodeInput,
  joinOptions,
  MESSAGE,
  PROTOCOL_VERSION,
  quantiseCommand,
  REPEATED_COMMANDS,
  type ErrorMessage,
  type LobbyState,
  type MatchStartMessage,
} from '@spf/protocol';
import { hashSnapshot, lineupsFromPicks, NEUTRAL_COMMAND, OUTFIELD_SLOTS, Simulation, type PlayerCommand } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import type { Seat } from './lobby';
import { RoomCore } from './room-core';
import { FakeClient, FakeNetwork, PERFECT, type NetworkConditions } from './test-network';

const [A, B] = CHARACTERS.map((character) => character.id) as [string, string];
const SEED = 7;
const SECONDS = 180;

class Room {
  readonly network = new FakeNetwork();
  readonly core = new RoomCore({ code: 'ABCD', outbox: this.network, newSeed: () => SEED });

  constructor(private readonly conditions: NetworkConditions = PERFECT) {}

  client(id: string): FakeClient {
    const client = this.network.clients.get(id);
    if (!client) throw new Error(`Missing test client ${id}`);
    return client;
  }

  join(id: string): FakeClient {
    const client = this.network.add(new FakeClient(id, id.charCodeAt(0), this.conditions));
    expect(this.core.join(id, joinOptions(id)).ok).toBe(true);
    return client;
  }

  send(id: string, type: string, payload: unknown = {}): void {
    this.core.message(id, type, payload);
    this.deliver();
  }

  sit(id: string, team: 0 | 1, slot: number, character: string): void {
    this.send(id, MESSAGE.seat, { team, slot, character });
  }

  /** Delivers whatever the room has sent so far. */
  deliver(): void {
    for (const client of this.network.clients.values()) client.tick(this.network.now, this.core, false);
  }

  /** Plays until the match ends or `maxTicks` pass, calling `each` before every tick. Returns the commands simulated. */
  play(maxTicks: number, each: (tick: number) => void = () => undefined): PlayerCommand[][] {
    const recorded: PlayerCommand[][] = [];
    for (let tick = 0; tick < maxTicks && !this.core.match?.ended; tick++) {
      this.network.now = tick;
      each(tick);
      for (const client of this.network.clients.values()) client.tick(tick, this.core, this.core.match !== null);
      this.core.step();
      if (this.core.match) recorded.push([...this.core.match.lastCommands]);
    }
    for (let extra = 0; extra < 20; extra++) {
      this.network.now++;
      this.deliver();
    }
    return recorded;
  }
}

const last = <T>(client: FakeClient, type: string): T => {
  const found = client.messages.filter((message) => message.type === type).at(-1);
  if (!found) throw new Error(`No ${type} message`);
  return found.payload as T;
};

describe('joining', () => {
  it('refuses a client with another protocol version or other content', () => {
    const room = new Room();
    expect(room.core.join('x', { ...joinOptions('x'), version: PROTOCOL_VERSION + 1 })).toMatchObject({ ok: false, code: 'version' });
    expect(room.core.join('x', { ...joinOptions('x'), fingerprint: 'nope' })).toMatchObject({ ok: false, code: 'content' });
    expect(room.core.join('x', { nickname: '' })).toMatchObject({ ok: false, code: 'invalid' });
    expect(room.core.empty).toBe(true);
  });

  it('is full after twelve members', () => {
    const room = new Room();
    for (let i = 0; i < 12; i++) room.join(`m${i}`);
    expect(room.core.join('late', joinOptions('late'))).toMatchObject({ ok: false, code: 'roomFull' });
  });

  it('makes the first member the host and passes it on when the host leaves', () => {
    const room = new Room();
    room.join('a');
    const b = room.join('b');
    room.deliver();
    expect(last<LobbyState>(b, MESSAGE.lobby).members.map((m) => m.host)).toEqual([true, false]);

    room.core.leave('a');
    room.deliver();
    expect(last<LobbyState>(b, MESSAGE.lobby).members).toEqual([{ clientId: 'b', nickname: 'b', host: true, ready: true }]);
  });
});

describe('the lobby', () => {
  it('seats players, stops two people taking one seat or one character, and moves a player who sits elsewhere', () => {
    const room = new Room();
    const a = room.join('a');
    const b = room.join('b');

    room.sit('a', 0, 1, A);
    room.sit('b', 0, 1, B);
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('seatTaken');
    room.sit('b', 0, 2, A);
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('characterTaken');

    room.sit('b', 1, 2, A);
    room.sit('a', 0, 3, A);
    room.deliver();
    const lobby = last<LobbyState>(a, MESSAGE.lobby);
    expect(lobby.you).toEqual({ team: 0, slot: 3 });
    expect(lobby.seats).toHaveLength(2 * OUTFIELD_SLOTS);
    expect(lobby.seats.filter((seat) => seat.kind === 'human').map((seat) => [seat.team, seat.slot, seat.clientId, seat.nickname])).toEqual([
      [0, 3, a.id, 'a'],
      [1, 2, b.id, 'b'],
    ]);
  });

  it('lets only the host start, and requires a seat and readiness from each guest', () => {
    const room = new Room();
    const a = room.join('a');
    const b = room.join('b');

    room.send('b', MESSAGE.settings, { matchSeconds: 300 });
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('notHost');
    room.send('b', MESSAGE.start);
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('notHost');
    room.send('a', MESSAGE.start);
    expect(last<ErrorMessage>(a, MESSAGE.error).message).toBe('Take a seat first');
    expect(room.core.match).toBeNull();

    room.send('a', MESSAGE.settings, { matchSeconds: 123 });
    expect(last<ErrorMessage>(a, MESSAGE.error).code).toBe('invalid');
    room.send('a', MESSAGE.settings, { matchSeconds: 300 });
    room.sit('a', 0, 1, A);

    room.send('b', MESSAGE.ready, { ready: 'true' });
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('invalid');
    room.send('a', MESSAGE.start);
    expect(last<ErrorMessage>(a, MESSAGE.error).code).toBe('notReady');
    expect(room.core.match).toBeNull();

    room.send('b', MESSAGE.ready, { ready: true });
    expect(last<LobbyState>(a, MESSAGE.lobby).members[1]?.ready).toBe(true);
    room.send('b', MESSAGE.ready, { ready: false });
    expect(last<LobbyState>(a, MESSAGE.lobby).members[1]?.ready).toBe(false);
    room.send('b', MESSAGE.ready, { ready: true });
    room.core.disconnect('b');
    room.core.reconnect('b');
    room.deliver();
    expect(last<LobbyState>(b, MESSAGE.lobby).members[1]?.ready).toBe(false);
    room.send('b', MESSAGE.ready, { ready: true });
    room.send('a', MESSAGE.start);
    expect(room.core.match?.simulation.phase).toBe('countdown');
  });

  it('ignores unknown messages and messages from strangers', () => {
    const room = new Room();
    room.join('a');
    room.send('a', 'hack', { admin: true });
    room.send('stranger', MESSAGE.start);
    expect(room.core.match).toBeNull();
  });
});

describe('a match over the network', () => {
  const seats: Seat[] = [
    { clientId: 'a', nickname: 'a', team: 0, slot: 1, character: A },
    { clientId: 'b', nickname: 'b', team: 1, slot: 2, character: B },
  ];

  function startTwoPlayerMatch(conditions: NetworkConditions): Room {
    const room = new Room(conditions);
    room.join('a');
    room.join('b');
    for (const seat of seats) room.sit(seat.clientId, seat.team, seat.slot, seat.character);
    room.send('b', MESSAGE.ready, { ready: true });
    room.send('a', MESSAGE.start);
    return room;
  }

  function strikerKickoff() {
    const room = new Room();
    room.join('a');
    room.sit('a', 0, 4, A);
    room.send('a', MESSAGE.start);
    const session = room.core.match!;
    for (let left = session.simulation.phaseRemainingTicks; left > 0; left--) room.core.step();
    return { core: room.core, session, sim: session.simulation };
  }

  it('applies one short turn once despite delayed, lost and repeated input and replays the launch offline', () => {
    const { core, session, sim } = strikerKickoff();
    // Keep the kickoff press out of reach until we measure the launch.
    Object.assign(sim.players[4]!, { x: 6, z: 16 });
    const replay = new Simulation({ seed: SEED });
    replay.restore(sim.snapshot());
    const commands: PlayerCommand[] = [];
    for (let tick = 0; tick < 26; tick++) {
      commands.push(tick < 18 ? { ...NEUTRAL_COMMAND, shoot: true, aim: { turn: tick === 5 ? -1 : 0, advance: false } } : NEUTRAL_COMMAND);
      // Three ticks of delay. Lose the original tap packet and duplicate the next packet carrying it.
      const seq = commands.length - 3;
      if (seq > 0 && seq !== 6) {
        const bytes = encodeInput({ seq, commands: commands.slice(Math.max(0, seq - REPEATED_COMMANDS), seq) });
        core.input('a', bytes);
        if (seq === 7) core.input('a', bytes);
      }
      core.step();
      replay.step(session.lastCommands);
    }
    const ball = sim.balls[0]!;
    expect(ball.vz).toBeGreaterThan(0);
    expect(Math.atan2(ball.vx, ball.vz) * 180 / Math.PI).toBeCloseTo(-3);
    expect(hashSnapshot(replay.snapshot())).toBe(hashSnapshot(sim.snapshot()));
  });

  it('recovers after a 100 ms burst with a turn and release while stepping exactly once per tick', () => {
    const { core, session, sim } = strikerKickoff();
    const me = sim.players[4]!;
    Object.assign(me, { x: 6, z: 16, immunity: 60 });
    const replay = new Simulation({ seed: SEED });
    replay.restore(sim.snapshot());
    const charge: PlayerCommand = { ...NEUTRAL_COMMAND, shoot: true, aim: { turn: 0, advance: false } };
    const turn: PlayerCommand = { ...charge, aim: { turn: 1, advance: false } };
    const commands = [...Array<PlayerCommand>(8).fill(charge), turn, charge, charge, NEUTRAL_COMMAND];
    const send = (seq: number) => core.input('a', encodeInput({ seq, commands: [commands[seq - 1] ?? NEUTRAL_COMMAND] }));
    let shots = 0;
    for (let seq = 1; seq <= 30; seq++) {
      if (seq === 15) for (let delayed = 9; delayed <= 14; delayed++) send(delayed);
      if (seq < 9 || seq >= 15) send(seq);
      core.step();
      const events = replay.step(session.lastCommands);
      shots += events.filter((event) => event.type === 'kick' && event.playerId === 4).length;
    }
    expect(shots).toBe(1);
    expect(me.immunity).toBe(30);
    expect(decodeSnapshot(session.snapshotFor('a')).motion).toMatchObject({ lastAppliedSeq: 28, gaps: 0 });
    expect(hashSnapshot(replay.snapshot())).toBe(hashSnapshot(sim.snapshot()));
  });

  it('reports the last simulated human command privately, including repeated ticks and countdown', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const session = room.core.match!;
    const motion = (id: string) => decodeSnapshot(session.snapshotFor(id)).motion;
    const packet = { seq: 3, commands: [NEUTRAL_COMMAND, NEUTRAL_COMMAND, NEUTRAL_COMMAND] };
    session.receive('a', packet);
    session.tick();
    expect(motion('a')).toBeNull();
    while (session.simulation.phase === 'countdown') session.tick();
    expect(motion('a')?.lastAppliedSeq).toBeNull();
    session.receive('a', { ...packet, seq: 6 });
    session.tick();
    expect(motion('a')?.lastAppliedSeq).toBe(4);
    expect(motion('b')?.lastAppliedSeq).toBeNull();
    expect(motion('spectator')).toBeNull();
    for (let i = 0; i < 5; i++) session.tick();
    expect(motion('a')?.lastAppliedSeq).toBe(6);
    session.setAway('a');
    session.tick();
    expect(motion('a')).toBeNull();
    session.setBack('a');
    expect(motion('a')?.lastAppliedSeq).toBeNull();
  });

  it.each([0, 1, 3])('discards the old shot on disconnect with %i bot steps', (steps) => {
    const { core, sim } = strikerKickoff();
    const turn: PlayerCommand = { ...NEUTRAL_COMMAND, shoot: true, aim: { turn: -1, advance: false } };
    core.input('a', encodeInput({ seq: 3, commands: [turn, turn, turn] }));
    core.step();
    const me = sim.players[4]!;
    expect(me.shotAim?.pending).toBe(-2);
    core.disconnect('a');
    for (let i = 0; i < steps; i++) core.step();
    expect(me.shotAim).toBeNull();
    core.reconnect('a');
    core.step();
    expect(me).toMatchObject({ shotAim: null, shootCharge: 0, shootHeld: false });
    expect(me.carriedBallId).toBe(sim.balls[0]!.id);
  });

  it('finishes a short tap without extending or restarting it when the input queue runs dry', () => {
    const { core, sim } = strikerKickoff();
    const charge: PlayerCommand = { ...NEUTRAL_COMMAND, shoot: true, aim: { turn: 0, advance: false } };
    const turn: PlayerCommand = { ...charge, aim: { turn: -1, advance: false } };
    core.input('a', encodeInput({ seq: 3, commands: [charge, charge, turn] }));
    for (let tick = 0; tick < 14; tick++) core.step();
    const me = sim.players[4]!;
    expect(me.facingX).toBeCloseTo(-Math.sin(Math.PI / 60), 6);
    core.input('a', encodeInput({ seq: 6, commands: [turn, charge, NEUTRAL_COMMAND] }));
    for (let tick = 0; tick < 3; tick++) core.step();
    expect(me.carriedBallId).toBeNull();
    expect(me.facingX).toBeCloseTo(-Math.sin(Math.PI / 60), 6);
  });

  it('tells each player which character they control', () => {
    const room = startTwoPlayerMatch(PERFECT);
    room.deliver();
    const start = last<MatchStartMessage>(room.client('a'), MESSAGE.matchStart);
    expect(start.controlled).toBe(1);
    expect(start.looks).toHaveLength(10);
    expect(start.looks[1]).toEqual({ team: 0, slot: 1, keeper: false, characterId: A });
    expect(start.nicknames.flatMap((name, index) => (name === null ? [] : [[index, name]]))).toEqual([
      [1, 'a'],
      [7, 'b'],
    ]);
    expect(last<MatchStartMessage>(room.client('b'), MESSAGE.matchStart).controlled).toBe(5 + 2);
  });

  it('applies a perfect connection exactly two ticks late', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const recorded = room.play(600);
    const sent = room.client('a').sent;

    for (let tick = 10; tick < 600; tick++) {
      const applied = recorded[tick]?.[1];
      const expected = sent[tick - 2];
      expect(applied).toEqual(expected && quantiseCommand(expected));
    }
  });

  it('plays a whole match on a bad connection and ends with what an offline simulation gets from the same commands', () => {
    const room = startTwoPlayerMatch({ delayTicks: 3, jitterTicks: 4, loss: 0.1 });
    const recorded = room.play(40_000);
    const session = room.core.match;
    if (!session) throw new Error('The match never started');
    expect(session.ended).toBe(true);

    const replay = new Simulation({ seed: SEED, matchSeconds: SECONDS, lineups: lineupsFromPicks(SEED, seats) });
    for (const commands of recorded) replay.step(commands);
    expect(replay.phase).toBe('ended');
    expect(hashSnapshot(replay.snapshot())).toBe(hashSnapshot(session.simulation.snapshot()));

    const score = session.simulation.goals;
    for (const id of ['a', 'b']) {
      const client = room.client(id);
      const final = client.snapshots.at(-1);
      expect(final?.status.phase).toBe('ended');
      expect(final?.status.score).toEqual(score);

      const goals = client.snapshots.flatMap((snapshot) => snapshot.events).filter((event) => event.type === 'goal');
      expect(goals).toHaveLength(score[0] + score[1]);
      expect(client.snapshots.length).toBeGreaterThan(recorded.length / 2 - 5);
    }
    expect(last<LobbyState>(room.client('a'), MESSAGE.lobby).status).toBe('ended');
  });

  it('sends pending events once to the whole room, even if a player reconnects between batches', () => {
    const session = startTwoPlayerMatch(PERFECT).core.match!;
    for (let left = session.simulation.phaseRemainingTicks; left > 0; left--) session.tick();

    expect(decodeSnapshot(session.snapshotFor('b')).events).toEqual([]);
    const batch = session.snapshots(['a', 'b']);
    for (const id of ['a', 'b']) {
      expect(decodeSnapshot(batch.get(id)!).events).toEqual([{ type: 'phase', phase: 'playing' }]);
    }
    expect(decodeSnapshot(session.snapshots(['a']).get('a')!).events).toEqual([]);
  });

  it('lets a bot play for a dropped player and gives the character back when they reconnect', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const dropAt = 600;
    const backAt = 1200;
    const recorded = room.play(1500, (tick) => {
      if (tick === dropAt) room.core.disconnect('b');
      if (tick === backAt) room.core.reconnect('b');
    });
    const client = room.client('b');
    const human = (tick: number) => JSON.stringify(quantiseCommand(client.sent[tick - 2]!));
    const applied = (tick: number): string => JSON.stringify(recorded[tick]?.[5 + 2]);
    const same = (from: number, to: number): number => Array.from({ length: to - from }, (_, at) => from + at).filter((tick) => applied(tick) === human(tick)).length;

    expect(same(300, dropAt)).toBeGreaterThan(290);
    expect(same(dropAt + 10, backAt)).toBeLessThan(60);
    expect(same(backAt + 20, 1500)).toBeGreaterThan(270);
    expect(room.core.match?.playing).toBe(2);

    expect(client.messages.filter((message) => message.type === MESSAGE.matchStart)).toHaveLength(2);
    expect(last<LobbyState>(client, MESSAGE.lobby).you).toEqual({ team: 1, slot: 2 });
  });

  it('keeps a dropped player out of the match for good when the grace period ends', () => {
    const room = startTwoPlayerMatch(PERFECT);
    room.play(300);
    room.core.disconnect('b');
    room.core.leave('b');
    expect(room.core.match?.playing).toBe(1);
  });

  it('hands a leaver to the bots and carries on', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const recorded = room.play(40_000, (tick) => {
      if (tick === 600) {
        room.core.leave('b');
        room.network.clients.delete('b');
      }
    });
    const session = room.core.match;
    expect(session?.ended).toBe(true);
    expect(session?.playing).toBe(1);

    const after = recorded.slice(900).map((commands) => JSON.stringify(commands[5 + 2]));
    expect(new Set(after).size).toBeGreaterThan(20);
  });

  it('returns to the lobby when the last player leaves, and lets a spectator watch', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const watcher = room.join('w');
    room.deliver();
    expect(last<MatchStartMessage>(watcher, MESSAGE.matchStart).controlled).toBeNull();

    room.play(300);
    expect(watcher.snapshots.length).toBeGreaterThan(100);

    room.core.leave('a');
    room.core.leave('b');
    room.deliver();
    expect(room.core.match).toBeNull();
    expect(last<LobbyState>(watcher, MESSAGE.lobby).status).toBe('lobby');
  });

  it('allows a rematch only from the host after the end', () => {
    const room = startTwoPlayerMatch(PERFECT);
    room.send('a', MESSAGE.rematch);
    expect(room.core.match).not.toBeNull();

    room.play(40_000);
    room.send('b', MESSAGE.rematch);
    expect(room.core.match?.ended).toBe(true);
    room.send('a', MESSAGE.rematch);
    expect(room.core.match).toBeNull();
    room.deliver();
    const lobby = last<LobbyState>(room.client('a'), MESSAGE.lobby);
    expect(lobby.status).toBe('lobby');
    expect(lobby.members[1]?.ready).toBe(false);
  });
});
