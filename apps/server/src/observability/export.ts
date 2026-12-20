import type { ISerializer } from '@opentelemetry/otlp-transformer';
import { setTimeout as wait } from 'node:timers/promises';
import { warnOncePerMinute } from './monitoring';
import type { Metrics } from './metrics';

interface Destination {
  endpoint: string;
  authorization: string;
}

// Successful OTLP replies are normally empty. Bound collector-provided partial-success details too.
async function responseBytes(response: Response) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > 16_384) throw new Error('Oversize OTLP response');
      chunks.push(chunk);
    }
  }
  return Buffer.concat(chunks, length);
}

export function destination(env: NodeJS.ProcessEnv): Destination {
  const url = new URL(env['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? '');
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash)
    throw new Error('Invalid OTLP endpoint');
  if ((env['OTEL_EXPORTER_OTLP_PROTOCOL'] ?? 'http/protobuf') !== 'http/protobuf') throw new Error('Invalid OTLP protocol');
  const header = /^authorization=(.+)$/i.exec(env['OTEL_EXPORTER_OTLP_HEADERS'] ?? '')?.[1];
  const authorization = decodeURIComponent(header ?? '');
  if (!/^(Basic|Bearer) [a-zA-Z0-9+_/=.-]+$/i.test(authorization)) throw new Error('Missing OTLP authorization');
  return { endpoint: url.href.replace(/\/$/, ''), authorization };
}

/** A single in-flight batch per signal. Own the queue so overflows, partial success and timeouts are all countable. */
export function batch<T, R>(
  signal: 'logs' | 'traces',
  target: Destination,
  serializer: ISerializer<T[], R>,
  rejected: (response: R) => number,
  metrics?: Metrics,
) {
  const queue: T[] = [];
  const stop = new AbortController();
  const warn = warnOncePerMinute('OTLP ' + signal + ' dropped. Check collector health, credentials and queue pressure.');
  let inFlight: Promise<void> | undefined;
  let closing = false;

  function lost(count: number) {
    if (!count) return;
    metrics?.dropped.inc({ signal }, count);
    warn();
  }

  async function send(records: T[]) {
    const body = serializer.serializeRequest(records);
    if (!body) return records.length;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(target.endpoint + '/v1/' + signal, {
        method: 'POST',
        redirect: 'error',
        body: Buffer.from(body),
        headers: { authorization: target.authorization, 'content-type': 'application/x-protobuf' },
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(2000)]),
      });
      if (response.status === 200) {
        const bytes = await responseBytes(response);
        const count = rejected(serializer.deserializeResponse(bytes));
        return Math.min(records.length, Math.max(0, count));
      }
      await response.body?.cancel();
      if (attempt || closing || ![429, 502, 503, 504].includes(response.status) || response.headers.has('retry-after')) break;
      await wait(250, undefined, { signal: stop.signal });
    }
    return records.length;
  }

  async function drain() {
    while (queue.length && !stop.signal.aborted) {
      const records = queue.splice(0, 32);
      try {
        lost(await send(records));
      } catch {
        lost(records.length);
      }
    }
  }

  function forceFlush() {
    inFlight ??= drain().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  }

  const timer = setInterval(() => {
    if (queue.length) void forceFlush();
  }, 2000).unref();
  return {
    add(record: T) {
      if (closing || queue.length >= 128) lost(1);
      else queue.push(record);
    },
    forceFlush,
    async shutdown() {
      closing = true;
      clearInterval(timer);
      const deadline = setTimeout(() => stop.abort(), 1500);
      try {
        await forceFlush();
      } finally {
        clearTimeout(deadline);
        lost(queue.length);
        queue.length = 0;
      }
    },
  };
}
