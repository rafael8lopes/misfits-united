import { STATUS_CODES, Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { MAX_MEMBERS } from '@spf/protocol';
import { isIP, type Socket } from 'node:net';
import { Monitoring } from './observability/monitoring';

const WINDOW_MS = 60_000;
const MAX_TRACKED_ADDRESSES = 4096;
export const MAX_ROOMS = Number(process.env['SPF_MAX_ROOMS'] ?? 8);
if (!Number.isSafeInteger(MAX_ROOMS) || MAX_ROOMS < 1) throw new Error('Invalid SPF_MAX_ROOMS');

const MAX_SOCKETS_PER_IP = 5;

interface Usage {
  upgrades: number[];
  requests: number[];
  sockets: number;
  lastAttempt: number;
}

export type ProxyMode = 'direct' | 'fly' | 'local-tunnel';

function clientAddress(req: IncomingMessage, mode: ProxyMode): string {
  const peer = req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? 'unknown';
  let header;
  if (mode === 'fly') header = req.headers['fly-client-ip'];
  if (mode === 'local-tunnel' && (peer === '127.0.0.1' || peer === '::1')) header = req.headers['cf-connecting-ip'];
  return typeof header === 'string' && isIP(header) ? header : peer;
}

/** Gate both Node dispatch paths before the transport reads a body or accepts an upgrade. */
export class AdmissionServer extends Server {
  private readonly addresses = new Map<string, Usage>();
  private openSockets = 0;
  private limited = 0;
  private busy = 0;

  constructor(private readonly mode: ProxyMode, private readonly monitoring = new Monitoring()) {
    super();
    const sweep = setInterval(() => {
      if (this.limited || this.busy) {
        console.info('Admission rejections in the last minute', { limited: this.limited, busy: this.busy, openSockets: this.openSockets });
        this.monitoring.diagnostics?.admission(this.limited, this.busy, this.openSockets);
        this.limited = 0;
        this.busy = 0;
      }
      const cutoff = performance.now() - WINDOW_MS;
      for (const [ip, usage] of this.addresses) {
        if (!usage.sockets && usage.lastAttempt <= cutoff) this.addresses.delete(ip);
      }
    }, WINDOW_MS);
    sweep.unref();
    this.once('close', () => clearInterval(sweep));
  }

  override emit(event: string | symbol, ...args: unknown[]): boolean {
    const req = args[0] as IncomingMessage;
    if (event === 'upgrade' || (event === 'request' && req.method === 'POST')) {
      const upgrade = event === 'upgrade';
      if (!upgrade) this.monitoring.matchmaking(req.url, args[1] as ServerResponse);
      const status = this.admit(req, upgrade);
      this.monitoring.metrics?.admission.inc({ operation: upgrade ? 'upgrade' : 'http', outcome: status || 'accepted' });
      if (status) {
        if (status === 429) this.limited++;
        else this.busy++;
        const message = status === 429 ? 'Too many connections or attempts. Retry in one minute.' : 'Server busy. Retry in one minute.';
        if (upgrade) {
          const socket = args[1] as Socket;
          socket.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nRetry-After: 60\r\nContent-Length: 0\r\n\r\n`);
        } else {
          const res = args[1] as ServerResponse;
          res.writeHead(status, { 'Retry-After': '60', 'Access-Control-Expose-Headers': 'Retry-After', 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin', 'Content-Type': 'application/json', Connection: 'close' });
          res.end(JSON.stringify({ error: message }));
        }
        return true;
      }
    }
    try {
      return super.emit(event, ...args);
    } catch (error) {
      if (event === 'request' && req.method === 'POST') this.monitoring.failure('matchmake');
      throw error;
    }
  }

  private admit(req: IncomingMessage, upgrade: boolean): 0 | 429 | 503 {
    const ip = clientAddress(req, this.mode);
    const now = performance.now();
    let usage = this.addresses.get(ip);
    if (!usage) {
      if (this.addresses.size >= MAX_TRACKED_ADDRESSES) return 503;
      usage = { upgrades: [], requests: [], sockets: 0, lastAttempt: now };
      this.addresses.set(ip, usage);
    }
    usage.lastAttempt = now;
    const attempts = upgrade ? usage.upgrades : usage.requests;
    while (attempts.length && attempts[0]! <= now - WINDOW_MS) attempts.shift();
    if (attempts.length >= (upgrade ? 10 : 20)) return 429;
    attempts.push(now);
    if (usage.sockets >= MAX_SOCKETS_PER_IP) return 429;
    if (upgrade) {
      if (this.openSockets >= MAX_ROOMS * MAX_MEMBERS) return 503;
      this.openSockets++;
      usage.sockets++;
      const admitted = usage;
      req.socket.once('close', () => {
        admitted.sockets--;
        this.openSockets--;
      });
    }
    return 0;
  }
}
