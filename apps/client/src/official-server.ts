export const OFFICIAL_SERVER = 'wss://super-power-football.fly.dev';
export const MATCHMAKING = OFFICIAL_SERVER.replace(/^wss:/, 'https:');

export function isOfficialServer(url: URL): boolean {
  return url.protocol === 'wss:' && url.origin === OFFICIAL_SERVER && !url.username && !url.password && !url.hash;
}

/** Colyseus builds both matchmaking and room URLs, including any publicAddress from the reservation. */
export function endpointFor(server: string): (url: URL) => string {
  const selected = new URL(server);
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(selected.protocol) || selected.username || selected.password || selected.hash) {
    throw new Error('Invalid game server address.');
  }
  const secure = selected.protocol === 'wss:' || selected.protocol === 'https:';
  const socket = secure ? 'wss:' : 'ws:';
  const http = secure ? 'https:' : 'http:';

  return (url) => {
    if (url.host !== selected.host || (url.protocol !== socket && url.protocol !== http) || url.username || url.password || url.hash) {
      throw new Error('The game server returned an untrusted address.');
    }
    return url.href;
  };
}
