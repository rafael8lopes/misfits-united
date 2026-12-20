import { ROOT_CONTEXT, SeverityNumber, SpanKind, SpanStatusCode, trace, type Attributes, type Span } from '@opentelemetry/api';
import { ProtobufLogsSerializer, ProtobufTraceSerializer } from '@opentelemetry/otlp-transformer';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { LoggerProvider } from '@opentelemetry/sdk-logs';
import { TraceIdRatioBasedSampler, TracerProvider } from '@opentelemetry/sdk-trace';
import { batch, destination } from './export';
import type { Diagnostics } from './monitoring';
import type { Metrics } from './metrics';

const service = 'the-loose-screw-server';
const names = { create: 'room.create', join: 'room.join', reconnect: 'room.reconnect', start: 'match.start' } as const;

export function createDiagnostics(env: NodeJS.ProcessEnv, metrics?: Metrics): Diagnostics {
  const target = destination(env);
  const production = env['FLY_APP_NAME'] === 'super-power-football';
  const staging = env['FLY_APP_NAME'] === 'super-power-football-staging';
  const region = env['FLY_REGION'] ?? '';
  // No automatic detectors, request instrumentation, context extraction or metric exporter.
  const resource = resourceFromAttributes({
    'service.name': service,
    'deployment.environment.name': production ? 'production' : staging ? 'staging' : 'local',
    'fly.app.name': production || staging ? env['FLY_APP_NAME'] : 'local',
    'cloud.region': /^[a-z]{3}$/.test(region) ? region : 'local',
  });
  const spans = batch('traces', target, ProtobufTraceSerializer, (r) => r.partialSuccess?.rejectedSpans ?? 0, metrics);
  const logs = batch('logs', target, ProtobufLogsSerializer, (r) => r.partialSuccess?.rejectedLogRecords ?? 0, metrics);
  const traces = new TracerProvider({
    resource,
    sampler: new TraceIdRatioBasedSampler(production ? 0.1 : 1),
    spanProcessors: [{ onStart() {}, onEnd: spans.add, forceFlush: spans.forceFlush, shutdown: spans.shutdown }],
  });
  const tracer = traces.getTracer(service);
  const provider = new LoggerProvider({
    resource,
    processors: [{ onEmit: logs.add, forceFlush: logs.forceFlush, shutdown: logs.shutdown }],
  });
  const logger = provider.getLogger(service);

  function log(body: string, attributes: Attributes = {}, span?: Span, error = false) {
    logger.emit({
      body,
      attributes,
      severityNumber: error ? SeverityNumber.ERROR : SeverityNumber.INFO,
      severityText: error ? 'ERROR' : 'INFO',
      context: span?.isRecording() ? trace.setSpan(ROOT_CONTEXT, span) : ROOT_CONTEXT,
    });
  }

  // A completion or exception can originate in step/input. Do no SDK work there.
  const deferred: (() => void)[] = [];
  function flush() {
    for (const emit of deferred.splice(0)) emit();
  }
  function defer(emit: () => void) {
    if (deferred.length >= 128) {
      metrics?.dropped.inc({ signal: 'logs' });
      return;
    }
    if (!deferred.length) setImmediate(flush);
    deferred.push(emit);
  }

  return {
    begin(action) {
      const name = names[action];
      const span = tracer.startSpan(name, { kind: SpanKind.INTERNAL }, ROOT_CONTEXT);
      return (outcome) => {
        span.setAttribute('spf.outcome', outcome);
        if (outcome !== 'success') span.setStatus({ code: SpanStatusCode.ERROR });
        if (outcome === 'error') log('server.error', { operation: action }, span, true);
        else log(name, { outcome }, span, outcome !== 'success');
        span.end();
      };
    },
    request(method) {
      const route = '/matchmake/' + method + '/:roomName';
      const span = tracer.startSpan(
        'POST ' + route,
        {
          kind: SpanKind.SERVER,
          attributes: { 'http.route': route, 'http.request.method': 'POST' },
        },
        ROOT_CONTEXT,
      );
      return (status) => {
        if (status) span.setAttribute('http.response.status_code', status);
        if (!status || status >= 400) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          log('matchmaking.failed', { operation: method, status }, span, true);
        }
        span.end();
      };
    },
    admission: (limited, busy, openSockets) => log('admission.summary', { limited, busy, openSockets }),
    event: (name) => defer(() => log(name)),
    error: (operation) => defer(() => log('server.error', { operation }, undefined, true)),
    async shutdown() {
      flush();
      await Promise.all([traces.shutdown(), provider.shutdown()]);
    },
  };
}
