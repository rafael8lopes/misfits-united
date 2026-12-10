import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdmissionServer } from './admission';

function fixture(mode: 'direct' | 'local-tunnel' | 'fly' = 'direct') {
  const server = new AdmissionServer(mode);
  server.on('request', () => undefined);
  server.on('upgrade', () => undefined);
  function attempt(event: 'request' | 'upgrade', ip = '127.0.0.1', headers = {}) {
    const socket = Object.assign(new EventEmitter(), { remoteAddress: ip, end: vi.fn() });
    const res = { writeHead: vi.fn(), end: vi.fn() };
    server.emit(event, { method: 'POST', headers, socket }, event === 'upgrade' ? socket : res);
    return { status: res.writeHead.mock.calls[0]?.[0], headers: res.writeHead.mock.calls[0]?.[1], rejection: socket.end.mock.calls[0]?.[0], close: () => socket.emit('close') };
  }
  return attempt;
}

afterEach(() => vi.useRealTimers());

describe('admission before Colyseus dispatch', () => {
  it('counts pending sockets and releases a slot on close, even after a failed handshake', () => {
    const attempt = fixture();
    const first = attempt('upgrade');
    for (let i = 1; i < 5; i++) expect(attempt('upgrade').rejection).toBeUndefined();
    expect(attempt('upgrade', '127.0.0.1', { 'fly-client-ip': '192.0.2.1' }).rejection).toContain('429');
    const limited = attempt('request', '127.0.0.1', { origin: 'https://game.example' });
    expect(limited.status).toBe(429);
    expect(limited.headers).toMatchObject({
      'Access-Control-Allow-Origin': 'https://game.example',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Expose-Headers': 'Retry-After',
      'Retry-After': '60',
    });
    first.close();
    expect(attempt('upgrade').rejection).toBeUndefined();
  });

  it('keeps independent rolling budgets for matchmaking and upgrades', () => {
    vi.useFakeTimers();
    const attempt = fixture();
    for (let i = 0; i < 20; i++) expect(attempt('request').status).toBeUndefined();
    expect(attempt('request').status).toBe(429);
    for (let i = 0; i < 10; i++) {
      const result = attempt('upgrade');
      expect(result.rejection).toBeUndefined();
      result.close();
    }
    expect(attempt('upgrade').rejection).toContain('429');
    vi.advanceTimersByTime(60_000);
    expect(attempt('request').status).toBeUndefined();
    expect(attempt('upgrade').rejection).toBeUndefined();
  });

  it('uses the verified tunnel address only for local tunnel traffic', () => {
    const attempt = fixture('local-tunnel');
    for (let i = 0; i < 6; i++) {
      const headers = { 'cf-connecting-ip': `192.0.2.${i + 1}` };
      expect(attempt('upgrade', '127.0.0.1', headers).rejection).toBeUndefined();
      const remote = attempt('upgrade', '192.0.2.100', headers);
      expect(Boolean(remote.rejection)).toBe(i === 5);
    }
  });
});
