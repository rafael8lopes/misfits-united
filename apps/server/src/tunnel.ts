const TUNNEL_URL = /https:\/\/([a-z0-9-]+)\.trycloudflare\.com\b/;

/** The public address of a Cloudflare quick tunnel, from what `cloudflared` prints, or null if it has not appeared yet. */
export function findTunnelUrl(output: string): string | null {
  const found = TUNNEL_URL.exec(output);
  // The banner mentions api.trycloudflare.com while it requests a tunnel, which is not the tunnel itself.
  return found && found[1] !== 'api' ? found[0] : null;
}

/** The page link the host opens. The tunnel's address is passed as a `wss://` server, which the page accepts (A25). */
export function hostLink(page: string, tunnelUrl: string): string {
  const link = new URL(page);
  link.searchParams.set('server', tunnelUrl.replace(/^https:/, 'wss:'));
  return link.toString();
}
