import { DEFAULT_SERVER_PORT } from '@spf/protocol';

/** Resolve the public port before loading the game server or binding a private metrics listener. */
export const serverPort = (): number => Number(process.env['PORT'] ?? DEFAULT_SERVER_PORT);
