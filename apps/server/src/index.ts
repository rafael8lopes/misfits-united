import { createGameServer } from './server';

const DEFAULT_PORT = 2567;

const port = Number(process.env['PORT'] ?? DEFAULT_PORT);

await createGameServer().listen(port);
console.log(`Super Power Football server listening on ws://localhost:${port}`);
