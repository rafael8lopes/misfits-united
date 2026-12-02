import { describe, expect, it } from 'vitest';
import { findTunnelUrl, hostLink } from './tunnel';

const BANNER = `
2026-12-02T09:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...
2026-12-02T09:00:01Z INF +--------------------------------------------------------------------------------------------+
2026-12-02T09:00:01Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
2026-12-02T09:00:01Z INF |  https://quiet-fox-1234.trycloudflare.com                                                  |
`;

describe('findTunnelUrl', () => {
  it('finds the address in the cloudflared banner and nothing before it appears', () => {
    expect(findTunnelUrl(BANNER)).toBe('https://quiet-fox-1234.trycloudflare.com');
    expect(findTunnelUrl('INF Requesting new quick Tunnel on trycloudflare.com...')).toBeNull();
    expect(findTunnelUrl('POST https://api.trycloudflare.com/tunnel')).toBeNull();
  });
});

describe('hostLink', () => {
  it('puts the tunnel on the page link as a wss server', () => {
    expect(hostLink('https://spf.pages.dev/', 'https://quiet-fox-1234.trycloudflare.com')).toBe(
      'https://spf.pages.dev/?server=wss%3A%2F%2Fquiet-fox-1234.trycloudflare.com',
    );
  });
});
