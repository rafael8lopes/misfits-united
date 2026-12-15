import { DEFAULT_SERVER_PORT, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@spf/protocol';
import { isOfficialServer, OFFICIAL_SERVER } from './official-server';

const LOCAL_SERVER = `ws://localhost:${DEFAULT_SERVER_PORT}`;
const TUNNEL_SUFFIX = '.trycloudflare.com';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function devServersEnabled(dev: boolean, flag: string | undefined): boolean {
  return dev && flag === 'true';
}

export interface ServerSource {
  readonly allowDevServers: boolean;
  /** Shared links carry ?room=CODE and may include a development server. */
  readonly search: string;
  /** The page's host name. */
  readonly hostname: string;
  /** A development server (`VITE_SERVER_URL`), trusted as it is. */
  readonly configured: string | undefined;
}

export type ServerChoice = { readonly url: string; readonly error?: undefined } | { readonly url: null; readonly error: string };

/** The join form can check the link before the renderer and network client finish loading. */
export function pageServer(): ServerChoice {
  return chooseServer({
    allowDevServers: devServersEnabled(import.meta.env.DEV, import.meta.env.VITE_ALLOW_DEV_SERVERS),
    search: window.location.search,
    hostname: window.location.hostname,
    configured: import.meta.env.VITE_SERVER_URL,
  });
}

/** Only development pages support friend-hosted tunnels and local servers. */
export function chooseServer({ allowDevServers, search, hostname, configured }: ServerSource): ServerChoice {
  const requested = new URLSearchParams(search).get('server');
  if (!allowDevServers) {
    if (requested === null) return { url: OFFICIAL_SERVER };
    if (URL.canParse(requested) && isOfficialServer(new URL(requested))) return { url: OFFICIAL_SERVER };
    return {
      url: null,
      error: 'This link does not point to the official game server.',
    };
  }
  if (requested !== null) return parse(requested, hostname, configured);
  if (configured) return { url: configured };
  if (LOCAL_HOSTS.has(hostname)) return { url: LOCAL_SERVER };
  return {
    url: null,
    error: 'There is no game server. Open the link your host sent you.',
  };
}

function parse(text: string, hostname: string, configured: string | undefined): ServerChoice {
  const rejected: ServerChoice = {
    url: null,
    error: 'This link points to a server the game does not trust.',
  };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return rejected;
  }

  const tunnel = url.protocol === 'wss:' && url.hostname.endsWith(TUNNEL_SUFFIX) && url.hostname.length > TUNNEL_SUFFIX.length;
  const own = configured !== undefined && URL.canParse(configured) && url.origin === new URL(configured).origin;
  const local = LOCAL_HOSTS.has(hostname) && LOCAL_HOSTS.has(url.hostname) && (url.protocol === 'ws:' || url.protocol === 'wss:');
  return tunnel || own || local ? { url: url.origin } : rejected;
}

/** The room code in the link, if it is well formed. */
export function roomFromSearch(search: string): string | null {
  const code = new URLSearchParams(search).get('room')?.trim().toUpperCase() ?? '';
  return isRoomCode(code) ? code : null;
}

export function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((letter) => ROOM_CODE_ALPHABET.includes(letter));
}

/** The link a host sends to friends. */
export function shareLink(page: Location, server: string, code: string): string {
  const link = new URL(page.pathname, page.origin);
  // Official pages already know where to connect. Only development rooms need a server in the invite.
  if (server !== OFFICIAL_SERVER) link.searchParams.set('server', server);
  link.searchParams.set('room', code);
  return link.toString();
}
