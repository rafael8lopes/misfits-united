import { spawn } from 'node:child_process';
import { createGameServer, serverPort } from './server';
import { findTunnelUrl, hostLink } from './tunnel';

const PORT = serverPort();
const PAGE = process.env['SPF_PAGE_URL'] ?? 'https://super-power-football.pages.dev/';
const CLOUDFLARED = process.env['SPF_CLOUDFLARED'] ?? 'cloudflared';

await createGameServer('local-tunnel').listen(PORT, '127.0.0.1');
console.log(`The Loose Screw server running on port ${PORT}. Opening a Cloudflare tunnel...`);

const tunnel = spawn(CLOUDFLARED, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });

tunnel.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'ENOENT'
      ? 'cloudflared is not installed. On a Mac run `brew install cloudflared`, then try again.'
      : `Could not start cloudflared: ${error.message}`,
  );
  process.exit(1);
});
tunnel.on('exit', (code) => {
  console.error(`The tunnel closed (code ${code}). Friends can no longer connect. Run the command again for a new link.`);
  process.exit(1);
});

let seen = '';
let announced = false;
const listen = (chunk: Buffer): void => {
  if (announced) return;
  seen += chunk.toString();
  const url = findTunnelUrl(seen);
  if (!url) return;

  announced = true;
  console.log(`
Ready. Open this link, create a room, then use "Copy invite link" in the lobby to send friends:

  ${hostLink(PAGE, url)}

The address changes every time you run this. Keep this window open while you play. Press Ctrl+C to stop.
`);
};
tunnel.stdout.on('data', listen);
tunnel.stderr.on('data', listen);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    tunnel.removeAllListeners('exit');
    tunnel.kill();
    process.exit(0);
  });
}
