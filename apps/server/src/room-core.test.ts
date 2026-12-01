import { CHARACTERS } from '@spf/content';
import {
  CONTENT_FINGERPRINT,
  MESSAGE,
  PROTOCOL_VERSION,
  quantiseCommand,
  type ErrorMessage,
  type LobbyState,
  type MatchStartMessage,
} from '@spf/protocol';
import { captureStatus, hashSnapshot, OUTFIELD_SLOTS, Simulation, type PlayerCommand } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import type { Seat } from './lobby';
import { lineupsFrom } from './match-session';
import { RoomCore } from './room-core';
import { FakeClient, FakeNetwork, PERFECT, type NetworkConditions } from './test-network';

const [A, B, , D] = CHARACTERS.map((character) => character.id) as [string, string, string, string];
const SEED = 7;
const SECONDS = 180;

const joinOptions = (nickname: string) => ({ version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT, nickname });

class Room {
  readonly network = new FakeNetwork();
  readonly core = new RoomCore({ code: 'ABCD', outbox: this.network, newSeed: () => SEED });

  constructor(private readonly conditions: NetworkConditions = PERFECT) {}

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
    expect(last<LobbyState>(b, MESSAGE.lobby).members).toEqual([{ clientId: 'b', nickname: 'b', host: true }]);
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
    expect(lobby.seats.filter((seat) => seat.kind === 'human').map((seat) => [seat.team, seat.slot, seat.nickname])).toEqual([
      [0, 3, 'a'],
      [1, 2, 'b'],
    ]);
  });

  it('lets only the host change the length or start, and needs someone sitting', () => {
    const room = new Room();
    room.join('a');
    const b = room.join('b');

    room.send('b', MESSAGE.settings, { matchSeconds: 300 });
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('notHost');
    room.send('b', MESSAGE.start);
    expect(last<ErrorMessage>(b, MESSAGE.error).code).toBe('notHost');
    room.send('a', MESSAGE.start);
    expect(room.core.match).toBeNull();

    room.send('a', MESSAGE.settings, { matchSeconds: 123 });
    expect(last<ErrorMessage>(room.network.clients.get('a') as FakeClient, MESSAGE.error).code).toBe('invalid');
    room.send('a', MESSAGE.settings, { matchSeconds: 300 });
    room.sit('a', 0, 1, A);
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
    { clientId: 'a', team: 0, slot: 1, character: A },
    { clientId: 'b', team: 1, slot: 2, character: B },
  ];

  function startTwoPlayerMatch(conditions: NetworkConditions): Room {
    const room = new Room(conditions);
    room.join('a');
    room.join('b');
    for (const seat of seats) room.sit(seat.clientId, seat.team, seat.slot, seat.character);
    room.send('a', MESSAGE.start);
    return room;
  }

  it('tells each player which character they control', () => {
    const room = startTwoPlayerMatch(PERFECT);
    room.deliver();
    const start = last<MatchStartMessage>(room.network.clients.get('a') as FakeClient, MESSAGE.matchStart);
    expect(start.controlled).toBe(1);
    expect(start.looks).toHaveLength(10);
    expect(start.looks[1]).toEqual({ team: 0, keeper: false, characterId: A });
    expect(last<MatchStartMessage>(room.network.clients.get('b') as FakeClient, MESSAGE.matchStart).controlled).toBe(5 + 2);
  });

  it('applies a perfect connection exactly two ticks late', () => {
    const room = startTwoPlayerMatch(PERFECT);
    const recorded = room.play(600);
    const sent = (room.network.clients.get('a') as FakeClient).sent;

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

    const replay = new Simulation({ seed: SEED, matchSeconds: SECONDS, lineups: lineupsFrom(seats, SEED) });
    for (const commands of recorded) replay.step(commands);
    expect(replay.phase).toBe('ended');
    expect(hashSnapshot(replay.snapshot())).toBe(hashSnapshot(session.simulation.snapshot()));

    for (const id of ['a', 'b']) {
      const client = room.network.clients.get(id) as FakeClient;
      const final = client.snapshots.at(-1);
      expect(final?.status.phase).toBe('ended');
      expect(final?.status.score).toEqual(captureStatus(session.simulation).score);

      const goals = client.snapshots.flatMap((snapshot) => snapshot.events).filter((event) => event.type === 'goal');
      expect(goals).toHaveLength(captureStatus(session.simulation).score[0] + captureStatus(session.simulation).score[1]);
      expect(client.snapshots.length).toBeGreaterThan(recorded.length / 2 - 5);
    }
    expect(last<LobbyState>(room.network.clients.get('a') as FakeClient, MESSAGE.lobby).status).toBe('ended');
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
    expect(last<LobbyState>(room.network.clients.get('a') as FakeClient, MESSAGE.lobby).status).toBe('lobby');
  });
});

describe('the roster', () => {
  it('gives humans their pick and fills the rest of each team with different characters', () => {
    const lineups = lineupsFrom([{ clientId: 'a', team: 0, slot: 2, character: D }], 3);
    expect(lineups[0][1]).toBe(D);
    for (const lineup of lineups) {
      expect(new Set(lineup).size).toBe(OUTFIELD_SLOTS);
      expect(lineup).toHaveLength(OUTFIELD_SLOTS);
    }
  });
});
