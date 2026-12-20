import { CloseCode } from '@colyseus/core';
import { Client } from '@colyseus/sdk';
import { CONTENT_FINGERPRINT, MESSAGE, PROTOCOL_VERSION, ROOM_NAME } from '@spf/protocol';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env['SPF_MAX_ROOMS'] = '1';
  process.env['SPF_LOBBY_IDLE_SECONDS'] = '3';
});
import { createGameServer } from './server';
import { createMetrics } from './observability/metrics';
import { Monitoring } from './observability/monitoring';

const metrics = createMetrics();
const server = createGameServer('direct', new Monitoring(metrics));
let url: string;
const options = { nickname: 'Host', version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT };

beforeAll(async () => {
  await server.listen(0, '127.0.0.1');
  const address = server.transport.server?.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  url = `http://127.0.0.1:${address.port}`;
});

afterAll(() => server.gracefullyShutdown(false));

it('caps reserved rooms, warns idle members, then releases the empty room', async () => {
  const client = new Client(url);
  const host = await client.create(ROOM_NAME, options);
  host.onMessage(MESSAGE.lobby, () => undefined);
  const warning = new Promise<string>((resolve) => host.onMessage(MESSAGE.error, ({ message }) => resolve(message)));
  const left = new Promise<number>((resolve) => host.onLeave(resolve));
  await expect(client.create(ROOM_NAME, options)).rejects.toThrow('All rooms');
  const counts = await metrics.registry.metrics();
  expect(counts).toContain('spf_rooms 1\n');
  expect(counts).toContain('spf_room_creations_total{outcome="roomFull"} 1\n');
  expect(counts).toContain('spf_server_errors_total{operation="create"} 0\n');
  await expect(warning).resolves.toContain('idle timeout');
  await expect(left).resolves.toBe(CloseCode.CONSENTED);
  const replacement = await client.create(ROOM_NAME, options);
  await replacement.leave();
  await expect.poll(async () => (await metrics.rooms.get()).values[0]?.value).toBe(0);
  expect((await metrics.drops.get()).values[0]?.value).toBe(0);
}, 8000);

it('closes on an inbound message above 4 KiB', async () => {
  const socket = new WebSocket(url.replace('http:', 'ws:'));
  const closed = new Promise<number>((resolve) => socket.addEventListener('close', (event) => resolve(event.code)));
  await new Promise<void>((resolve) => socket.addEventListener('open', () => resolve()));
  socket.send(new Uint8Array(4097));
  await expect(closed).resolves.toBe(1009);
});
