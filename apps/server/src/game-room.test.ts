import { Client, type Room } from '@colyseus/sdk';
import { CHARACTERS } from '@spf/content';
import {
  CONTENT_FINGERPRINT,
  decodeSnapshot,
  encodeInput,
  MESSAGE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_NAME,
  ROOM_CODE_LENGTH,
  type LobbyState,
  type Snapshot,
} from '@spf/protocol';
import { NEUTRAL_COMMAND } from '@spf/sim';
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer } from './server';

const server = createGameServer();
process.env['SPF_RECONNECT_SECONDS'] = '2';
let client: Client;

const options = (nickname: string) => ({ version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT, nickname });
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  if (address === null || typeof address === 'string') throw new Error('No port');
  return address.port;
}

/** Records what the server sends a connected client. */
function listen(room: Room) {
  const lobbies: LobbyState[] = [];
  const snapshots: Snapshot[] = [];
  room.onMessage(MESSAGE.lobby, (lobby: LobbyState) => lobbies.push(lobby));
  room.onMessage(MESSAGE.snapshot, (bytes: Uint8Array) => snapshots.push(decodeSnapshot(bytes)));
  return { lobbies, snapshots };
}

beforeAll(async () => {
  const port = await freePort();
  await server.listen(port);
  client = new Client(`ws://localhost:${port}`);
});

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('the Colyseus room', () => {
  it('opens a room with a short code, takes a friend, and plays a match over real sockets', async () => {
    const host = await client.create(ROOM_NAME, options('Host'));
    expect(host.roomId).toMatch(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`));
    const hostSees = listen(host);

    const friend = await client.joinById(host.roomId, options('Friend'));
    const friendSees = listen(friend);
    await sleep(100);
    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);

    const [first, second] = CHARACTERS;
    host.send(MESSAGE.seat, { team: 0, slot: 1, character: first?.id });
    friend.send(MESSAGE.seat, { team: 1, slot: 1, character: second?.id });
    friend.send(MESSAGE.ready, { ready: true });
    await expect.poll(() => hostSees.lobbies.at(-1)?.members[1]?.ready).toBe(true);
    host.send(MESSAGE.start, {});
    await sleep(100);
    expect(friendSees.lobbies.at(-1)?.status).toBe('playing');

    let seq = 0;
    const sendInputs = setInterval(() => {
      seq++;
      host.sendBytes(MESSAGE.input, encodeInput({ seq, commands: [{ ...NEUTRAL_COMMAND, moveZ: 1, sprint: true }] }));
    }, 1000 / 60);
    await sleep(1500);
    clearInterval(sendInputs);

    const snapshots = hostSees.snapshots;
    expect(snapshots.length).toBeGreaterThan(20);
    expect(snapshots.length).toBeLessThan(80);
    expect(snapshots.at(-1)?.tick).toBeGreaterThan(60);
    expect(snapshots.map((snapshot) => snapshot.tick)).toEqual([...snapshots.map((snapshot) => snapshot.tick)].sort((a, b) => a - b));
    expect(friendSees.snapshots.length).toBeGreaterThan(20);

    await friend.leave();
    await sleep(100);
    expect(hostSees.lobbies.at(-1)?.members).toHaveLength(1);
    await host.leave();
  });

  it('keeps a dropped player\'s seat for the grace period, and frees it when they do not return', async () => {
    const host = await client.create(ROOM_NAME, options('Host'));
    const hostSees = listen(host);
    const friend = await client.joinById(host.roomId, options('Friend'));
    const friendSees = listen(friend);
    friend.onMessage(MESSAGE.matchStart, () => undefined);
    friend.reconnection.minUptime = 0;
    const [first, second] = CHARACTERS;
    host.send(MESSAGE.seat, { team: 0, slot: 1, character: first?.id });
    friend.send(MESSAGE.seat, { team: 1, slot: 1, character: second?.id });
    friend.send(MESSAGE.ready, { ready: true });
    await expect.poll(() => hostSees.lobbies.at(-1)?.members[1]?.ready).toBe(true);
    host.send(MESSAGE.start, {});
    await sleep(300);

    const dropped = new Promise<void>((resolve) => friend.onDrop(() => resolve()));
    const back = new Promise<void>((resolve) => friend.onReconnect(() => resolve()));
    const before = friendSees.snapshots.length;
    void friend.leave(false);
    await dropped;
    await back;
    await sleep(300);

    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);
    expect(hostSees.lobbies.at(-1)?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('human');
    expect(friendSees.snapshots.length).toBeGreaterThan(before);

    friend.reconnection.enabled = false;
    void friend.leave(false);
    await sleep(3000);
    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host']);
    expect(hostSees.lobbies.at(-1)?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('bot');
    await host.leave();
  }, 15_000);

  it('processes at most ten lobby actions per second and restores the allowance', async () => {
    const host = await client.create(ROOM_NAME, options('Host'));
    const errors: unknown[] = [];
    host.onMessage(MESSAGE.error, (error) => errors.push(error));
    listen(host);
    try {
      for (let i = 0; i < 11; i++) host.send(MESSAGE.seat, {});
      await expect.poll(() => errors.length).toBe(10);
      await sleep(1050);
      expect(errors).toHaveLength(10);
      host.send(MESSAGE.seat, {});
      await expect.poll(() => errors.length).toBe(11);
    } finally {
      await host.leave();
    }
  });

  it('turns away a client that does not match the server', async () => {
    const host = await client.create(ROOM_NAME, options('Host'));
    await expect(client.joinById(host.roomId, { ...options('Old'), version: PROTOCOL_VERSION + 1 })).rejects.toThrow(/different versions/);
    await host.leave();
  });
});
