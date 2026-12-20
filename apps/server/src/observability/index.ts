import { Monitoring, warnOncePerMinute, type Diagnostics } from './monitoring';
import type { Metrics } from './metrics';
import type { Server } from 'node:http';

/** No SDK, listener or process observers in ordinary development. */
export async function startMonitoring(port: number, env: NodeJS.ProcessEnv = process.env) {
  let metrics: Metrics | undefined;
  let listener: Server | undefined;
  let diagnostics: Diagnostics | undefined;
  if (env['SPF_METRICS_PORT']) {
    try {
      const value = Number(env['SPF_METRICS_PORT']);
      if (!Number.isInteger(value) || value <= 0 || value > 65535 || value === port) throw new Error();
      const { createMetrics, listenMetrics } = await import('./metrics');
      metrics = createMetrics();
      listener = await listenMetrics(metrics, value);
      if (!listener) metrics = undefined;
    } catch {
      metrics = undefined;
      console.warn('Metrics disabled. Check SPF_METRICS_PORT and listener availability.');
    }
  }

  if (env['SPF_OTLP_ENABLED'] === '1' || env['SPF_OTLP_ENABLED'] === 'true') {
    try {
      const { createDiagnostics } = await import('./otlp');
      diagnostics = createDiagnostics(env, metrics);
    } catch {
      console.warn('OTLP disabled. Check the endpoint, protocol and authorization secret.');
    }
  }

  const warn = warnOncePerMinute('Monitoring shutdown interrupted');
  async function shutdown() {
    if (listener) {
      const server = listener;
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
    await diagnostics?.shutdown().catch(warn);
  }
  let closing: Promise<void> | undefined;
  return {
    monitoring: new Monitoring(metrics, diagnostics),
    close: () => (closing ??= shutdown()),
  };
}
