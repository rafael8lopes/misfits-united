import { Client } from '@colyseus/sdk';
import { ProtobufLogsSerializer, ProtobufTraceSerializer } from '@opentelemetry/otlp-transformer';
import { RandomIdGenerator } from '@opentelemetry/sdk-trace';
import { CHARACTERS } from '@spf/content';
import { CONTENT_FINGERPRINT, MESSAGE, PROTOCOL_VERSION, ROOM_NAME } from '@spf/protocol';
import { once } from 'node:events';
import { createServer, type RequestListener, type Server } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { createGameServer } from '../server';
import { startMonitoring } from './index';
import { createMetrics, listenMetrics } from './metrics';
import { Monitoring } from './monitoring';
import { createDiagnostics } from './otlp';

const receivers: Server[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const server of receivers.splice(0)) {
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  }
});

function port(server: Server) {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No listening port');
  return address.port;
}

async function receiver(handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1');
  receivers.push(server);
  await once(server, 'listening');
  return {
    SPF_OTLP_ENABLED: '1',
    FLY_APP_NAME: 'super-power-football-staging',
    FLY_REGION: 'cdg',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:' + port(server) + '/otlp/',
    OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
    OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Basic%20SENTINELsecret',
  };
}

it('keeps scrapes private, exports only allowlisted fields and correlates a rejected join with its span', async () => {
  const requests: { path: string; type: string; data: Buffer; authorized: boolean }[] = [];
  const env = await receiver(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({
      path: req.url!,
      type: req.headers['content-type']!,
      data: Buffer.concat(chunks),
      authorized: req.headers.authorization === 'Basic SENTINELsecret',
    });
    res.writeHead(200).end();
  });
  const spans = vi.spyOn(ProtobufTraceSerializer, 'serializeRequest');
  const logs = vi.spyOn(ProtobufLogsSerializer, 'serializeRequest');
  const metrics = createMetrics();
  const scrape = (await listenMetrics(metrics, 0))!;
  receivers.push(scrape);
  const diagnostics = createDiagnostics({ ...env, OTEL_RESOURCE_ATTRIBUTES: 'unsafe=SENTINELresource' }, metrics);
  const monitoring = new Monitoring(metrics, diagnostics);
  const game = createGameServer('direct', monitoring);
  game.onShutdown(() => diagnostics.shutdown());
  await game.listen(0, '127.0.0.1');
  const url = 'http://127.0.0.1:' + port(game.transport.server as Server);
  const metricsUrl = 'http://127.0.0.1:' + port(scrape);
  try {
    expect((await fetch(url + '/__healthcheck')).status).toBe(200);
    expect(await (await fetch(url + '/metrics')).text()).not.toContain('spf_server_info');
    expect((await fetch(metricsUrl + '/__healthcheck')).status).toBe(404);
    expect((await fetch(metricsUrl + '/metrics', { method: 'POST' })).status).toBe(404);
    const idle = await (await fetch(metricsUrl + '/metrics')).text();
    expect(idle).toContain('spf_server_info 1');
    expect(idle).toMatch(/process_resident_memory_bytes [1-9]/);
    expect(idle).toMatch(/nodejs_heap_size_used_bytes [1-9]/);
    expect(idle).toContain('nodejs_eventloop_lag_p99_seconds');
    expect(idle).toContain('nodejs_gc_duration_seconds_count');

    const options = { nickname: 'SENTINELname', version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT };
    const client = new Client(url, { headers: { authorization: 'Bearer SENTINELauth', 'fly-client-ip': '192.0.2.83' } });
    const room = await client.create(ROOM_NAME, options);
    room.onMessage(MESSAGE.lobby, () => undefined);
    await expect(client.joinById(room.roomId, { ...options, version: 0 })).rejects.toThrow(/different versions/);
    await fetch(url + '/matchmake/joinById/SENTINELroom?token=SENTINELtoken', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ payload: 'SENTINELpayload' }),
    });
    diagnostics.admission(2, 1, 4);
    expect(() =>
      monitoring.action('create', () => {
        throw new Error('SENTINELexception');
      }),
    ).toThrow();
    const counts = await metrics.registry.metrics();
    expect(counts).toContain('spf_server_errors_total{operation="create"} 1');
    expect(counts).toContain('spf_joins_total{outcome="version"} 1');
    expect(counts).toContain('spf_matchmaking_requests_total{operation="joinById",outcome="failed"} 1');
    expect(counts).not.toMatch(/SENTINEL|192\.0\.2\.83/);

    // Let shutdown interrupt an active match with a spectator. A server shutdown is not a network drop.
    room.onMessage(MESSAGE.matchStart, () => undefined);
    room.onMessage(MESSAGE.snapshot, () => undefined);
    room.send(MESSAGE.seat, { team: 0, slot: 1, character: CHARACTERS[0]!.id });
    room.send(MESSAGE.start, {});
    await expect.poll(async () => (await metrics.activeMatches.get()).values[0]?.value).toBe(1);
    const spectator = await client.joinById(room.roomId, options);
    spectator.onMessage(MESSAGE.lobby, () => undefined);
    spectator.onMessage(MESSAGE.matchStart, () => undefined);
    let spectatorBytes = 0;
    spectator.onMessage(MESSAGE.snapshot, (data: Uint8Array) => {
      spectatorBytes += data.byteLength;
    });
    await expect.poll(() => spectatorBytes).toBeGreaterThan(0);
    expect((await metrics.snapshotBytes.get()).values[0]?.value).toBeGreaterThan(spectatorBytes);
  } finally {
    await game.gracefullyShutdown(false);
  }

  const stopped = await metrics.registry.metrics();
  expect(stopped).toContain('spf_rooms 0\n');
  expect(stopped).toContain('spf_connections{role="player"} 0\n');
  expect(stopped).toContain('spf_connections{role="spectator"} 0\n');
  expect(stopped).toContain('spf_connection_drops_total 0\n');
  expect(stopped).toContain('spf_active_matches 0\n');
  expect(stopped).toContain('spf_match_events_total{outcome="abandoned"} 1\n');
  expect(new Set(requests.map((r) => r.path))).toEqual(new Set(['/otlp/v1/logs', '/otlp/v1/traces']));
  for (const request of requests) {
    expect(request.authorized).toBe(true);
    expect(request.type).toBe('application/x-protobuf');
    const wire = request.data.toString('latin1');
    expect(wire).toContain('the-loose-screw-server');
    expect(wire).toContain('super-power-football-staging');
    expect(wire).not.toMatch(/SENTINEL|192\.0\.2\.83|127\.0\.0\.1|__healthcheck|\/metrics|sessionId|Authorization/i);
  }
  const records = logs.mock.calls.flatMap(([batch]) => batch);
  const traces = spans.mock.calls.flatMap(([batch]) => batch);
  expect(traces.map((s) => s.name)).toContain('POST /matchmake/joinById/:roomName');
  expect(traces.filter((s) => s.name === 'match.start')).toHaveLength(1);
  expect(records.filter((r) => r.body === 'match.abandoned')).toHaveLength(1);
  const failed = traces.find((s) => s.name === 'room.join' && s.attributes['spf.outcome'] === 'version')!;
  const entry = records.find((r) => r.body === 'room.join' && r.attributes['outcome'] === 'version')!;
  expect(entry.spanContext?.traceId).toBe(failed.spanContext().traceId);
  expect(entry.attributes).toEqual({ outcome: 'version' });
  expect(records.find((r) => r.body === 'admission.summary')?.attributes).toEqual({ limited: 2, busy: 1, openSockets: 4 });
  expect(records.find((r) => r.body === 'matchmaking.failed')).toBeDefined();
  expect(records.find((r) => r.body === 'server.error')?.attributes).toEqual({ operation: 'create' });
});

it('stays offline by default and degrades safely on invalid configuration or a port collision', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const disabled = await startMonitoring(2567, {});
  expect(disabled.monitoring.metrics).toBeUndefined();
  expect(disabled.monitoring.diagnostics).toBeUndefined();
  expect(warning).not.toHaveBeenCalled();
  await disabled.close();
  const env = await receiver((_req, res) => res.end());
  const occupied = (await listenMetrics(createMetrics(), 0))!;
  receivers.push(occupied);
  const failed = await startMonitoring(2567, {
    ...env,
    SPF_METRICS_PORT: String(port(occupied)),
    OTEL_EXPORTER_OTLP_HEADERS: '',
  });
  expect(failed.monitoring.metrics).toBeUndefined();
  expect(failed.monitoring.diagnostics).toBeUndefined();
  expect(warning).toHaveBeenCalledTimes(2);
  await failed.close();
  const collision = await startMonitoring(2567, { ...env, SPF_METRICS_PORT: '2567', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://example.org' });
  expect(collision.monitoring.metrics).toBeUndefined();
  expect(collision.monitoring.diagnostics).toBeUndefined();
  expect(JSON.stringify(warning.mock.calls)).not.toContain('SENTINEL');
  await collision.close();
});

it('keeps unsampled production outcomes in counters and logs without adding dead trace links', async () => {
  const env = await receiver((req, res) => {
    req.resume();
    res.writeHead(200).end();
  });
  const metrics = createMetrics();
  const diagnostics = createDiagnostics({ ...env, FLY_APP_NAME: 'super-power-football' }, metrics);
  const monitoring = new Monitoring(metrics, diagnostics);
  // Two deterministic trace IDs on either side of the SDK's 10% sampling threshold.
  const recorded = '0'.repeat(24) + '17000000';
  const skipped = '0'.repeat(24) + '1c000000';
  vi.spyOn(RandomIdGenerator.prototype, 'generateTraceId').mockReturnValueOnce(recorded).mockReturnValueOnce(skipped);
  const logs = vi.spyOn(ProtobufLogsSerializer, 'serializeRequest');
  const spans = vi.spyOn(ProtobufTraceSerializer, 'serializeRequest');
  monitoring.action('join', () => ({ ok: true }));
  monitoring.action('join', () => ({ ok: true }));
  await diagnostics.shutdown();
  const records = logs.mock.calls.flatMap(([batch]) => batch);
  const traces = spans.mock.calls.flatMap(([batch]) => batch);
  expect(records.map((r) => r.spanContext?.traceId)).toEqual([recorded, undefined]);
  expect(records[0]?.resource.attributes['deployment.environment.name']).toBe('production');
  expect(traces.map((s) => s.spanContext().traceId)).toEqual([recorded]);
  expect(await metrics.registry.metrics()).toContain('spf_joins_total{outcome="success"} 2\n');
  expect((await metrics.dropped.get()).values.map((row) => row.value)).toEqual([0, 0]);
});

it('closes the private port and process observers on repeated shutdown', async () => {
  const probe = createServer().listen(0, '0.0.0.0');
  await once(probe, 'listening');
  const selected = port(probe);
  probe.close();
  await once(probe, 'close');
  for (let pass = 0; pass < 2; pass++) {
    const monitor = await startMonitoring(2567, { SPF_METRICS_PORT: String(selected) });
    try {
      expect(monitor.monitoring.metrics).toBeDefined();
      const response = await fetch('http://127.0.0.1:' + selected + '/metrics', { headers: { connection: 'close' } });
      expect(await response.text()).toContain('spf_server_info 1');
    } finally {
      await Promise.all([monitor.close(), monitor.close()]);
    }
  }
});

it('counts overflow, partial success and failed batches without emitting raw receiver errors', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const env = await receiver((req, res) => {
    req.resume();
    if (req.url?.endsWith('/logs'))
      res.writeHead(200).end(Buffer.from([10, 2, 8, 1])); // rejected_log_records = 1
    else res.writeHead(401).end('SENTINELresponse');
  });
  const metrics = createMetrics();
  const diagnostics = createDiagnostics(env, metrics);
  for (let i = 0; i < 140; i++) diagnostics.begin('join')('version');
  await diagnostics.shutdown();
  const counts = await metrics.registry.metrics();
  expect(counts).toContain('spf_telemetry_dropped_total{signal="logs"} 16\n');
  expect(counts).toContain('spf_telemetry_dropped_total{signal="traces"} 140\n');
  expect(warning).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(warning.mock.calls)).not.toContain('SENTINEL');
});

it('aborts a stalled collector on shutdown and accounts for both signals', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const env = await receiver((req) => {
    req.resume();
  });
  const metrics = createMetrics();
  const diagnostics = createDiagnostics(env, metrics);
  diagnostics.begin('start')('success');
  const start = performance.now();
  await diagnostics.shutdown();
  expect(performance.now() - start).toBeLessThan(3000);
  expect((await metrics.dropped.get()).values.map((row) => row.value)).toEqual([1, 1]);
});
