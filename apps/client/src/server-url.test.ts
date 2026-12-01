import { describe, expect, it } from 'vitest';
import { chooseServer, isRoomCode, roomFromSearch, shareLink } from './server-url';

const page = (search: string, hostname = 'super-power-football.pages.dev', configured?: string) => chooseServer({ search, hostname, configured });

describe('chooseServer', () => {
  it('accepts a Cloudflare quick tunnel from the link and drops any path', () => {
    expect(page('?server=wss://quiet-fox-1234.trycloudflare.com/x?y=1&room=ABCD')).toEqual({ url: 'wss://quiet-fox-1234.trycloudflare.com' });
  });

  it.each([
    'wss://evil.example.com',
    'wss://trycloudflare.com.evil.example.com',
    'wss://trycloudflare.com',
    'ws://quiet-fox.trycloudflare.com',
    'wss://localhost:2567',
    'not a url',
    'javascript:alert(1)',
  ])('refuses %s from a page that is not on this machine', (server) => {
    expect(page(`?server=${encodeURIComponent(server)}`)).toMatchObject({ url: null });
  });

  it('lets a page on this machine talk to a server on this machine, and defaults to it', () => {
    expect(page('', 'localhost')).toEqual({ url: 'ws://localhost:2567' });
    expect(page('?server=ws://localhost:3000', 'localhost')).toEqual({ url: 'ws://localhost:3000' });
    expect(page('?server=ws://localhost:3000')).toMatchObject({ url: null });
  });

  it('uses the server fixed at build time, and trusts a link that names the same one', () => {
    expect(page('', 'example.com', 'wss://play.example.com')).toEqual({ url: 'wss://play.example.com' });
    expect(page('?server=wss://play.example.com', 'example.com', 'wss://play.example.com')).toEqual({ url: 'wss://play.example.com' });
  });

  it('explains when there is nothing to connect to', () => {
    expect(page('')).toMatchObject({ url: null, error: expect.stringContaining('link your host sent') });
  });
});

describe('room codes', () => {
  it('reads a well-formed code from the link in any case', () => {
    expect(roomFromSearch('?room=abcd')).toBe('ABCD');
    expect(roomFromSearch('?room=AB')).toBeNull();
    expect(roomFromSearch('?room=ABC0')).toBeNull();
    expect(roomFromSearch('')).toBeNull();
    expect(isRoomCode('ABCD')).toBe(true);
  });

  it('builds the link a host shares', () => {
    const link = shareLink({ origin: 'https://spf.pages.dev', pathname: '/' } as Location, 'wss://a-b.trycloudflare.com', 'ABCD');
    expect(link).toBe('https://spf.pages.dev/?server=wss%3A%2F%2Fa-b.trycloudflare.com&room=ABCD');
  });
});
