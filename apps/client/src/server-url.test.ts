import { describe, expect, it } from 'vitest';
import { Client } from '@colyseus/sdk';
import { isRoomCode } from '@spf/protocol';
import { endpointFor } from './official-server';
import { chooseServer, devServersEnabled, roomFromSearch, shareLink } from './server-url';

const page = (search: string, hostname = 'super-power-football.pages.dev', configured?: string) =>
  chooseServer({ allowDevServers: true, search, hostname, configured });

describe('development server opt-in', () => {
  it('requires both development mode and an explicit true value', () => {
    expect(devServersEnabled(true, 'true')).toBe(true);
    expect(devServersEnabled(false, 'true')).toBe(false);
  });

  it.each([undefined, 'false', '1', 'TRUE'])('keeps development pinned with flag %s', (flag) => {
    const source = { allowDevServers: devServersEnabled(true, flag), hostname: 'localhost', configured: 'ws://localhost:2567' };
    expect(chooseServer({ ...source, search: '' }).url).toBe('wss://super-power-football.fly.dev');
    for (const server of ['ws://localhost:2567', 'wss://host.trycloudflare.com']) {
      expect(chooseServer({ ...source, search: `?server=${server}` }).url).toBeNull();
    }
  });
});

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
    expect(page(`?server=${encodeURIComponent(server)}`)).toMatchObject({
      url: null,
    });
  });

  it('lets a page on this machine talk to a server on this machine, and defaults to it', () => {
    expect(page('', 'localhost')).toEqual({ url: 'ws://localhost:2567' });
    expect(page('?server=ws://localhost:3000', 'localhost')).toEqual({
      url: 'ws://localhost:3000',
    });
    expect(page('?server=ws://localhost:3000')).toMatchObject({ url: null });
  });

  it('uses the server fixed at build time, and trusts a link that names the same one', () => {
    expect(page('', 'example.com', 'wss://play.example.com')).toEqual({
      url: 'wss://play.example.com',
    });
    expect(page('?server=wss://play.example.com', 'example.com', 'wss://play.example.com')).toEqual({ url: 'wss://play.example.com' });
  });

  it('explains when there is nothing to connect to', () => {
    expect(page('')).toMatchObject({
      url: null,
      error: expect.stringContaining('link your host sent'),
    });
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

describe('production server policy', () => {
  const official = 'wss://super-power-football.fly.dev';
  const officialEndpoint = endpointFor(official);
  const production = (search: string) =>
    chooseServer({
      allowDevServers: devServersEnabled(false, 'true'),
      search,
      hostname: 'localhost',
      configured: 'wss://evil.example',
    });

  it('shares just the room code on official pages and accepts older invites with an explicit server', () => {
    const link = shareLink({ origin: 'https://game.example', pathname: '/play/' } as Location, official, 'ABCD');
    expect(link).toBe('https://game.example/play/?room=ABCD');
    for (const search of [new URL(link).search, `?server=${encodeURIComponent(official)}&room=ABCD`]) {
      expect(production(search)).toEqual({ url: official });
      expect(roomFromSearch(search)).toBe('ABCD');
    }
  });

  it('pins the default and official links even with a different environment setting', () => {
    expect(production('')).toEqual({ url: official });
    expect(production(`?server=${official}&room=ABCD`)).toEqual({
      url: official,
    });
    for (const origin of [official, 'https://super-power-football.fly.dev']) {
      const endpoint = `${origin}/room?sessionId=abc`;
      expect(officialEndpoint(new URL(endpoint))).toBe(endpoint);
    }
  });

  it.each([
    'wss://a.trycloudflare.com',
    'ws://localhost:2567',
    'wss://evil.example',
    `${official}.evil.example`,
    `${official}:8443`,
    'wss://user@super-power-football.fly.dev',
    'blob:https://super-power-football.fly.dev/id',
    `${official}#fragment`,
    'ws://super-power-football.fly.dev',
  ])('blocks %s in links and SDK endpoints', (server) => {
    expect(production(`?server=${server}`).url).toBeNull();
    expect(() => officialEndpoint(new URL(server))).toThrow();
  });
});

describe('reservation destination', () => {
  it.each(['ws://localhost:2568', 'wss://host.trycloudflare.com', 'wss://super-power-football.fly.dev'])(
    'rejects a malicious publicAddress before Colyseus opens a socket for %s',
    async (server) => {
      const client = new Client(server, { urlBuilder: endpointFor(server) });
      await expect(
        client.consumeSeatReservation({ name: 'game', roomId: 'ABCD', processId: 'p', sessionId: 's', publicAddress: 'evil.example' }),
      ).rejects.toThrow('untrusted address');
    },
  );

  it('pins local matchmaking and gameplay to the selected port', () => {
    const validate = endpointFor('ws://localhost:2568');
    for (const endpoint of ['http://localhost:2568/matchmake', 'ws://localhost:2568/p/room?sessionId=s']) {
      expect(validate(new URL(endpoint))).toBe(endpoint);
    }
    expect(() => validate(new URL('ws://localhost:2569'))).toThrow();
  });
});
