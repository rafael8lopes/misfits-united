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
import { createMetrics } from './observability/metrics';
import { Monitoring } from './observability/monitoring';

const metrics = createMetrics();
const server = createGameServer('direct', new Monitoring(metrics));
const value = async (name: string, label?: string) =>
  (await metrics.registry.getSingleMetric(name)?.get())?.values.find((row) => !label || Object.values(row.labels).includes(label))?.value;
const connected = (role: 'player' | 'spectator') => value('spf_connections', role);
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
    const abandons = await value('spf_match_events_total', 'abandoned');
    const drops = await value('spf_connection_drops_total');
    const host = await client.create(ROOM_NAME, options('Host'));
    expect(host.roomId).toMatch(new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`));
    const hostSees = listen(host);

    const friend = await client.joinById(host.roomId, options('Friend'));
    const friendSees = listen(friend);
    await sleep(100);
    expect(await value('spf_rooms')).toBe(1);
    expect(await connected('spectator')).toBe(2);
    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);

    const [first, second] = CHARACTERS;
    host.send(MESSAGE.seat, { team: 0, slot: 1, character: first?.id });
    await expect.poll(() => connected('player')).toBe(1);
    host.send(MESSAGE.leaveSeat, {});
    await expect.poll(() => connected('spectator')).toBe(2);
    host.send(MESSAGE.seat, { team: 0, slot: 1, character: first?.id });
    friend.send(MESSAGE.seat, { team: 1, slot: 1, character: second?.id });
    friend.send(MESSAGE.ready, { ready: true });
    await expect.poll(() => hostSees.lobbies.at(-1)?.members[1]?.ready).toBe(true);
    host.send(MESSAGE.start, {});
    await sleep(100);
    expect(friendSees.lobbies.at(-1)?.status).toBe('playing');
    expect(await connected('player')).toBe(2);
    expect(await connected('spectator')).toBe(0);
    expect(await value('spf_active_matches')).toBe(1);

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
    await expect.poll(() => value('spf_rooms')).toBe(0);
    expect(await connected('player')).toBe(0);
    expect(await value('spf_active_matches')).toBe(0);
    expect(await value('spf_match_events_total', 'abandoned')).toBe(abandons! + 1);
    expect(await value('spf_connection_drops_total')).toBe(drops);
  });

  it('keeps a dropped player\'s seat for the grace period, and frees it when they do not return', async () => {
    const drops = await value('spf_connection_drops_total');
    const expired = await value('spf_reconnections_total', 'expired');
    const reconnected = await value('spf_reconnections_total', 'success');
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
    await expect.poll(() => connected('player'), { interval: 10 }).toBe(1);
    await back;
    await sleep(300);
    expect(await connected('player')).toBe(2);
    expect(await value('spf_connection_drops_total')).toBe(drops! + 1);
    expect(await value('spf_reconnections_total', 'success')).toBe(reconnected! + 1);

    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);
    expect(hostSees.lobbies.at(-1)?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('human');
    expect(friendSees.snapshots.length).toBeGreaterThan(before);

    friend.reconnection.enabled = false;
    void friend.leave(false);
    await expect.poll(() => connected('player')).toBe(1);
    const sends = await value('spf_snapshots_sent_total');
    const batches = (await metrics.snapshotBuild.get()).values.find((v) => v.metricName?.endsWith('_count'))!.value;
    await sleep(3000);
    const later = (await metrics.snapshotBuild.get()).values.find((v) => v.metricName?.endsWith('_count'))!.value;
    expect((await value('spf_snapshots_sent_total'))! - sends!).toBe(later - batches);
    expect(await value('spf_connection_drops_total')).toBe(drops! + 2);
    expect(await value('spf_reconnections_total', 'expired')).toBe(expired! + 1);
    expect(await connected('player')).toBe(1);
    expect(hostSees.lobbies.at(-1)?.members.map((member) => member.nickname)).toEqual(['Host']);
    expect(hostSees.lobbies.at(-1)?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('bot');
    await host.leave();
    await expect.poll(() => value('spf_rooms')).toBe(0);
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
    expect(await value('spf_joins_total', 'version')).toBe(1);
    expect(await connected('spectator')).toBe(1);
    expect(await value('spf_server_errors_total', 'join')).toBe(0);
    await host.leave();
  });
});
