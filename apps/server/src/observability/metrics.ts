import { Counter, Gauge, Histogram, Registry } from '@prometheus-io/client';
import { createServer } from 'node:http';
import { monitorEventLoopDelay, PerformanceObserver } from 'node:perf_hooks';
import { methods, operations, warnOncePerMinute } from './monitoring';

const buckets = [0.0005, 0.001, 0.002, 0.004, 0.008, 0.012, 0.01667, 0.025, 0.05, 0.1];

/** One registry per server. Initialize sparse counters before the first scrape so their first increase is visible. */
export function createMetrics() {
  const registry = new Registry();
  const registers = [registry];
  const gauge = (name: string, help: string) => new Gauge({ name, help, registers });
  const duration = (name: string, help: string) => new Histogram({ name, help, registers, buckets });
  const counter = <T extends string>(name: string, help: string, label: T, values: readonly string[]) => {
    const metric = new Counter({ name, help, registers, labelNames: [label] });
    for (const value of values) metric.labels(value).inc(0);
    return metric;
  };

  gauge('spf_server_info', 'One while the server is running.').set(1);
  gauge('process_start_time_seconds', 'Process start time in Unix seconds.').set(Math.floor(Date.now() / 1000 - process.uptime()));
  const admission = new Counter({
    name: 'spf_admission_attempts_total',
    help: 'Admission decisions before dispatch.',
    labelNames: ['operation', 'outcome'],
    registers,
  });
  for (const operation of ['http', 'upgrade']) {
    for (const outcome of ['accepted', '429', '503']) admission.labels(operation, outcome).inc(0);
  }
  const matchmaking = new Counter({
    name: 'spf_matchmaking_requests_total',
    help: 'Matchmaking POST outcomes, including failures before room entry.',
    labelNames: ['operation', 'outcome'],
    registers,
  });
  for (const method of methods) {
    for (const outcome of ['success', 'failed', 'aborted']) matchmaking.labels(method, outcome).inc(0);
  }
  const connections = new Gauge({
    name: 'spf_connections',
    help: 'Connected members, excluding reserved seats.',
    labelNames: ['role'],
    registers,
  });
  for (const role of ['player', 'spectator']) connections.labels(role).set(0);

  return {
    registry,
    admission,
    matchmaking,
    connections,
    rooms: gauge('spf_rooms', 'Open game rooms.'),
    creates: counter('spf_room_creations_total', 'Room creation outcomes.', 'outcome', ['success', 'roomFull', 'error']),
    joins: counter('spf_joins_total', 'Room join outcomes.', 'outcome', ['success', 'invalid', 'version', 'content', 'roomFull', 'error']),
    drops: new Counter({ name: 'spf_connection_drops_total', help: 'Unexpected connection losses.', registers }),
    reconnects: counter('spf_reconnections_total', 'Outcomes of reserved connections.', 'outcome', ['success', 'expired']),
    activeMatches: gauge('spf_active_matches', 'Matches currently stepping.'),
    matches: counter('spf_match_events_total', 'Match lifecycle transitions.', 'outcome', ['started', 'completed', 'abandoned']),
    tickInterval: duration('spf_tick_interval_seconds', 'Interval between consecutive step starts in the same match.'),
    step: duration('spf_step_seconds', 'Whole playing step, including snapshot and send work.'),
    simulation: duration('spf_simulation_seconds', 'Input queues, bots and simulation for one tick.'),
    snapshotBuild: duration('spf_snapshot_build_seconds', 'Time building a batch of snapshots, excluding sends.'),
    snapshotBytes: new Counter({ name: 'spf_snapshot_bytes_total', help: 'Snapshot payload bytes sent to connected members.', registers }),
    snapshotsSent: new Counter({ name: 'spf_snapshots_sent_total', help: 'Snapshots handed to a connected member.', registers }),
    errors: counter('spf_server_errors_total', 'Unexpected server exceptions.', 'operation', operations),
    dropped: counter('spf_telemetry_dropped_total', 'Records lost to queue pressure, failed exports or shutdown.', 'signal', [
      'logs',
      'traces',
    ]),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;

// Limit process metrics to the signals we use and retain both observer handles for shutdown.
function observeProcess(registry: Registry) {
  const registers = [registry];
  const delay = monitorEventLoopDelay({ resolution: 2 });
  const gc = new Histogram({ name: 'nodejs_gc_duration_seconds', help: 'Garbage collection duration.', buckets, registers });
  const observer = new PerformanceObserver((entries) => {
    for (const entry of entries.getEntries()) gc.observe(entry.duration / 1000);
  });
  new Gauge({
    name: 'process_resident_memory_bytes',
    help: 'Process resident memory.',
    registers,
    collect() {
      this.set(process.memoryUsage.rss());
    },
  });
  new Gauge({
    name: 'nodejs_heap_size_used_bytes',
    help: 'Used JavaScript heap.',
    registers,
    collect() {
      this.set(process.memoryUsage().heapUsed);
    },
  });
  new Gauge({
    name: 'nodejs_eventloop_lag_p99_seconds',
    help: 'p99 event loop delay since last scrape.',
    registers,
    collect() {
      this.set(delay.count ? delay.percentile(99) / 1e9 : 0);
      delay.reset();
    },
  });
  observer.observe({ entryTypes: ['gc'] });
  delay.enable();
  return () => {
    observer.disconnect();
    delay.disable();
  };
}

export async function listenMetrics({ registry }: Metrics, port: number) {
  const warn = warnOncePerMinute('Metrics listener unavailable');
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = await registry.metrics();
      res.writeHead(200, { 'Content-Type': registry.contentType, 'Cache-Control': 'no-store' }).end(body);
    } catch {
      warn();
      res.writeHead(503).end();
    }
  });
  server.on('error', warn);
  const listening = await new Promise<boolean>((resolve) => {
    server.once('error', () => resolve(false));
    server.listen(port, '0.0.0.0', () => resolve(true));
  });
  if (!listening) return;
  const disconnect = observeProcess(registry);
  server.once('close', disconnect);
  return server;
}
