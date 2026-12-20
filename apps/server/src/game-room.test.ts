import { Client, type Room } from '@colyseus/sdk';
import { CHARACTERS } from '@spf/content';
import {
  decodeSnapshot,
  encodeInput,
  isRoomCode,
  joinOptions,
  MESSAGE,
  PROTOCOL_VERSION,
  ROOM_NAME,
  type LobbyState,
  type Snapshot,
} from '@spf/protocol';
import { NEUTRAL_COMMAND } from '@spf/sim';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer } from './server';
import { createMetrics } from './observability/metrics';
import { Monitoring } from './observability/monitoring';
import { listenForTest } from './test-network';

const metrics = createMetrics();
const server = createGameServer('direct', new Monitoring(metrics));
const value = async (name: string, label?: string) =>
  (await metrics.registry.getSingleMetric(name)?.get())?.values.find((row) => !label || Object.values(row.labels).includes(label))?.value;
const connected = (role: 'player' | 'spectator') => value('spf_connections', role);
const snapshotBatches = async () => (await metrics.snapshotBuild.get()).values.find((v) => v.metricName?.endsWith('_count'))!.value;
// Colyseus may defer disposal for one second after a reconnection expires.
const expectRoomDisposed = () => expect.poll(() => value('spf_rooms'), { timeout: 3000 }).toBe(0);
process.env['SPF_RECONNECT_SECONDS'] = '2';
let client: Client;

function listen(room: Room) {
  const seen: { lobby?: LobbyState; snapshots: Snapshot[] } = { snapshots: [] };
  room.onMessage(MESSAGE.lobby, (lobby: LobbyState) => {
    seen.lobby = lobby;
  });
  room.onMessage(MESSAGE.snapshot, (bytes: Uint8Array) => seen.snapshots.push(decodeSnapshot(bytes)));
  room.onMessage(MESSAGE.matchStart, () => undefined);
  return seen;
}

async function pairPlayers() {
  const host = await client.create(ROOM_NAME, joinOptions('Host'));
  const hostSees = listen(host);
  const friend = await client.joinById(host.roomId, joinOptions('Friend'));
  const friendSees = listen(friend);
  await expect.poll(() => hostSees.lobby?.members).toHaveLength(2);

  const seatHost = () => host.send(MESSAGE.seat, { team: 0, slot: 1, character: CHARACTERS[0]?.id });
  async function kickOff() {
    seatHost();
    friend.send(MESSAGE.seat, { team: 1, slot: 1, character: CHARACTERS[1]?.id });
    friend.send(MESSAGE.ready, { ready: true });
    await expect.poll(() => hostSees.lobby?.members[1]?.ready).toBe(true);
    host.send(MESSAGE.start, {});
    await expect.poll(() => friendSees.lobby?.status).toBe('playing');
  }
  return { host, friend, hostSees, friendSees, seatHost, kickOff };
}

beforeAll(async () => {
  client = new Client(await listenForTest(server));
});

afterAll(() => server.gracefullyShutdown(false));

describe('the Colyseus room', () => {
  it('opens a room with a short code, takes a friend, and plays a match over real sockets', async () => {
    const abandons = await value('spf_match_events_total', 'abandoned');
    const drops = await value('spf_connection_drops_total');
    const { host, friend, hostSees, friendSees, seatHost, kickOff } = await pairPlayers();
    expect(isRoomCode(host.roomId)).toBe(true);
    expect(await value('spf_rooms')).toBe(1);
    expect(await connected('spectator')).toBe(2);
    expect(hostSees.lobby?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);

    seatHost();
    await expect.poll(() => connected('player')).toBe(1);
    host.send(MESSAGE.leaveSeat, {});
    await expect.poll(() => connected('spectator')).toBe(2);
    await kickOff();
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
    const ticks = snapshots.map((snapshot) => snapshot.tick);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    expect(friendSees.snapshots.length).toBeGreaterThan(20);

    await friend.leave();
    await expect.poll(() => hostSees.lobby?.members).toHaveLength(1);
    await host.leave();
    await expectRoomDisposed();
    expect(await connected('player')).toBe(0);
    expect(await value('spf_active_matches')).toBe(0);
    expect(await value('spf_match_events_total', 'abandoned')).toBe(abandons! + 1);
    expect(await value('spf_connection_drops_total')).toBe(drops);
  });

  it('keeps a dropped player\'s seat for the grace period, and frees it when they do not return', async () => {
    const drops = await value('spf_connection_drops_total');
    const expired = await value('spf_reconnections_total', 'expired');
    const reconnected = await value('spf_reconnections_total', 'success');
    const { host, friend, hostSees, friendSees, kickOff } = await pairPlayers();
    friend.reconnection.minUptime = 0;
    await kickOff();
    await expect.poll(() => friendSees.snapshots.length).toBeGreaterThan(0);

    const dropped = new Promise<void>((resolve) => friend.onDrop(() => resolve()));
    const back = new Promise<void>((resolve) => friend.onReconnect(() => resolve()));
    const before = friendSees.snapshots.length;
    void friend.leave(false);
    await dropped;
    await expect.poll(() => connected('player'), { interval: 10 }).toBe(1);
    await back;
    await expect.poll(() => connected('player')).toBe(2);
    expect(await value('spf_connection_drops_total')).toBe(drops! + 1);
    expect(await value('spf_reconnections_total', 'success')).toBe(reconnected! + 1);

    expect(hostSees.lobby?.members.map((member) => member.nickname)).toEqual(['Host', 'Friend']);
    expect(hostSees.lobby?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('human');
    await expect.poll(() => friendSees.snapshots.length).toBeGreaterThan(before);

    friend.reconnection.enabled = false;
    void friend.leave(false);
    await expect.poll(() => connected('player')).toBe(1);
    const sends = await value('spf_snapshots_sent_total');
    const batches = await snapshotBatches();
    await expect.poll(() => hostSees.lobby?.members, { timeout: 5000 }).toHaveLength(1);
    const later = await snapshotBatches();
    expect((await value('spf_snapshots_sent_total'))! - sends!).toBe(later - batches);
    expect(await value('spf_connection_drops_total')).toBe(drops! + 2);
    expect(await value('spf_reconnections_total', 'expired')).toBe(expired! + 1);
    expect(await connected('player')).toBe(1);
    expect(hostSees.lobby?.members.map((member) => member.nickname)).toEqual(['Host']);
    expect(hostSees.lobby?.seats.find((seat) => seat.team === 1 && seat.slot === 1)?.kind).toBe('bot');
    await host.leave();
    await expectRoomDisposed();
  }, 15_000);

  it('processes at most ten lobby actions per second and restores the allowance', async () => {
    const host = await client.create(ROOM_NAME, joinOptions('Host'));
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
    const host = await client.create(ROOM_NAME, joinOptions('Host'));
    await expect(client.joinById(host.roomId, { ...joinOptions('Old'), version: PROTOCOL_VERSION + 1 })).rejects.toThrow(/different versions/);
    expect(await value('spf_joins_total', 'version')).toBe(1);
    expect(await connected('spectator')).toBe(1);
    expect(await value('spf_server_errors_total', 'join')).toBe(0);
    await host.leave();
  });
});
