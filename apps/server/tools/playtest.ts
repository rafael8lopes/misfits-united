/** Reproducible client traffic. No room IDs, session IDs or raw connection errors in the report. */
import { Client, type Room } from '@colyseus/sdk';
import { CHARACTERS } from '@spf/content';
import {
  CONTENT_FINGERPRINT,
  decodeSnapshot,
  encodeInput,
  MESSAGE,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_NAME,
  type LobbyState,
} from '@spf/protocol';
import { NEUTRAL_COMMAND, TICK_RATE } from '@spf/sim';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { serverPort } from '../src/port';

// The SDK's reconnect progress includes the session ID and room code. Keep the report anonymous.
console.info = () => undefined;

const { values } = parseArgs({
  options: {
    staging: { type: 'boolean' },
    full: { type: 'boolean' },
    group: { type: 'string' },
    rematch: { type: 'boolean' },
    reconnect: { type: 'boolean' },
    'reject-join': { type: 'boolean' },
  },
});
const { staging, full, group } = values;
if (group !== undefined && (!full || !['1', '2', '3'].includes(group))) throw new Error('Use --full with --group=1, 2 or 3');
if (full && staging && !group) throw new Error('Run one group on each of three real networks for a full staging room.');
const offset = group ? (Number(group) - 1) * 4 : 0;
const host = offset === 0;
const invitation = host ? undefined : process.env['SPF_PLAYTEST_ROOM'];
if (!host && (!invitation || invitation.length !== ROOM_CODE_LENGTH || ![...invitation].every((c) => ROOM_CODE_ALPHABET.includes(c)))) {
  throw new Error('Set SPF_PLAYTEST_ROOM to the code from group 1');
}
const origin = staging ? 'https://super-power-football-staging.fly.dev' : 'http://127.0.0.1:' + serverPort();
const players = full ? 8 : 2;
const recipients = full ? 12 : 3;
const members = group ? 4 : recipients;
let lobby: LobbyState | undefined;
const rooms: Room[] = [];
const empty = () => ({ packets: 0, bytes: 0, frames: 0, ended: false, tick: 0 });
const readings = Array.from({ length: members }, empty);
let reconnected = 0;
let rejected = false;
let kickoff: number | undefined;

async function until(test: () => boolean, timeout = 10000) {
  const end = performance.now() + timeout;
  while (!test()) {
    if (rejected) throw new Error('Lobby rejected an action');
    if (performance.now() > end) throw new Error('Timed out waiting for the server');
    await wait(25);
  }
}

async function join(index: number) {
  const member = index + offset;
  // Only for a loopback server in Fly proxy mode. Exercise three independent admission buckets.
  const client = new Client(origin, full && !staging ? { headers: { 'fly-client-ip': '192.0.2.' + (1 + Math.floor(member / 4)) } } : {});
  const options = { nickname: 'Test ' + member, version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT };
  const code = rooms[0]?.roomId ?? invitation;
  const room = code ? await client.joinById(code, options) : await client.create(ROOM_NAME, options);
  rooms.push(room);
  room.onMessage(MESSAGE.lobby, (state: LobbyState) => {
    if (!index) lobby = state;
  });
  room.onMessage(MESSAGE.matchStart, () => {
    kickoff ??= performance.now();
  });
  room.onMessage(MESSAGE.error, () => {
    rejected = true;
  });
  const result = readings[index]!;
  room.onMessage(MESSAGE.snapshot, (bytes: Uint8Array) => {
    const snapshot = decodeSnapshot(bytes);
    result.packets++;
    result.bytes += bytes.byteLength;
    result.tick = snapshot.tick;
    result.ended = snapshot.status.phase === 'ended';
  });
  // Count Colyseus message bytes as delivered by the WebSocket, before decoding.
  const receive = room.connection.events.onmessage!;
  room.connection.events.onmessage = (event) => {
    if (kickoff !== undefined) result.frames += event.data.byteLength;
    receive(event);
  };
  room.onReconnect(() => {
    reconnected++;
  });
  if (member < players)
    room.send(MESSAGE.seat, { team: member % 2, slot: 1 + Math.floor(member / 2), character: CHARACTERS[Math.floor(member / 2)]!.id });
  if (member === 0 && values['reject-join']) {
    try {
      const incompatible = await client.joinById(room.roomId, { ...options, version: PROTOCOL_VERSION + 1 });
      await incompatible.leave();
      throw new Error('Expected the server to reject a version mismatch');
    } catch (error) {
      if (!(error instanceof Error && error.message.includes('different versions'))) throw error;
      console.log('Verified version rejection', new Date().toISOString());
    }
  }
  if (!index && group === '1') process.stderr.write('Temporary group invitation (keep private): ' + room.roomId + '\n');
}

async function play() {
  kickoff = undefined;
  for (const result of readings) Object.assign(result, empty());
  reconnected = 0;
  for (const guest of rooms.slice(host ? 1 : 0)) guest.send(MESSAGE.ready, { ready: true });
  if (host) {
    await until(
      () =>
        lobby?.members.length === recipients &&
        lobby.members.every((m) => m.ready) &&
        lobby.seats.filter((s) => s.kind === 'human').length === players,
      group ? 180000 : 10000,
    );
    kickoff = performance.now();
    rooms[0]!.send(MESSAGE.start, {});
  } else {
    await until(() => kickoff !== undefined, 180000);
  }
  const start = kickoff!;
  console.log('Kickoff', new Date().toISOString(), { players, spectators: recipients - players, ...(group && { group }) });
  const playing = rooms.slice(0, Math.max(0, players - offset));
  let seq = 0;
  const timer = setInterval(() => {
    const tick = Math.floor(((performance.now() - start) * TICK_RATE) / 1000);
    if (tick <= seq) return;
    seq = tick;
    const packet = encodeInput({
      seq,
      commands: [{ ...NEUTRAL_COMMAND, moveZ: Math.floor(seq / 120) % 2 ? 1 : -1, sprint: seq % 90 < 45 }],
    });
    for (const room of playing) if (room.connection.isOpen) room.sendBytes(MESSAGE.input, packet);
  }, 8);
  try {
    if (host && values.reconnect) {
      await until(() => readings[0]!.tick >= 120);
      rooms[1]!.reconnection.minUptime = 0;
      void rooms[1]!.leave(false);
      await until(() => reconnected === 1);
    }
    await until(() => readings.every((r) => r.ended), 360000);
    const seconds = (performance.now() - start) / 1000;
    const range = (values: number[]) => [Math.min(...values), Math.max(...values)].map((x) => Number((x / seconds).toFixed(2)));
    console.log(
      JSON.stringify({
        seconds,
        group,
        reconnected,
        ticksPerSecond: range(readings.map((r) => r.tick)),
        snapshotsPerSecond: range(readings.map((r) => r.packets)),
        snapshotBytesPerSecond: range(readings.map((r) => r.bytes)),
        messageBytesPerSecond: range(readings.map((r) => r.frames)),
      }),
    );
  } finally {
    clearInterval(timer);
  }
}

try {
  for (let i = 0; i < members; i++) await join(i);
  await play();
  if (values.rematch) {
    if (host) {
      await wait(3000); // Keep the first completion and the next start in separate export batches.
      rooms[0]!.send(MESSAGE.rematch, {});
    }
    await until(() => lobby?.status === 'lobby');
    await play();
  }
} finally {
  await Promise.allSettled(rooms.map((room) => room.leave()));
}
