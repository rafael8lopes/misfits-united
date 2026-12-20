import { afterEach, expect, it, vi } from 'vitest';
import { batch, destination } from './export';
import { createMetrics } from './metrics';

const config = {
  OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example/otlp/',
  OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Basic%20dGVzdA%3D%3D',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('allows one exporter authorization header and keeps credentials out of the endpoint', () => {
  expect(destination(config)).toEqual({ endpoint: 'https://collector.example/otlp', authorization: 'Basic dGVzdA==' });
  for (const endpoint of ['http://collector.example', 'https://user:pass@example.org', 'https://example.org?token=test']) {
    expect(() => destination({ ...config, OTEL_EXPORTER_OTLP_ENDPOINT: endpoint })).toThrow();
  }
  for (const header of ['Authorization=Basic%20secret,second=header', 'Authorization=Bearer%20test%0D%0AInjected%3A1']) {
    expect(() => destination({ ...config, OTEL_EXPORTER_OTLP_HEADERS: header })).toThrow();
  }
  expect(() => destination({ ...config, OTEL_EXPORTER_OTLP_PROTOCOL: 'grpc' })).toThrow();
});

it('shares an in-flight batch, retries once, and counts records refused or lost to oversized responses', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(16_385)))
    .mockResolvedValueOnce(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', send);
  const metrics = createMetrics();
  const queue = batch(
    'traces',
    destination(config),
    {
      serializeRequest: (records: number[]) => Uint8Array.from(records),
      deserializeResponse: () => 0,
    },
    (n) => n,
    metrics,
  );
  try {
    queue.add(1);
    queue.add(2);
    await Promise.all([queue.forceFlush(), queue.forceFlush()]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith('https://collector.example/otlp/v1/traces', expect.objectContaining({ redirect: 'error' }));
    for (const record of [3, 4, 5]) {
      queue.add(record);
      await queue.forceFlush();
    }
    expect(send).toHaveBeenCalledTimes(5);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(await metrics.registry.metrics()).toContain('spf_telemetry_dropped_total{signal="traces"} 4\n');
  } finally {
    await queue.shutdown();
  }
});
