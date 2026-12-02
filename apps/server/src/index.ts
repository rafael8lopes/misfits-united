import { createGameServer, serverPort } from './server';

const port = serverPort();
await createGameServer().listen(port);
console.log(`Super Power Football server listening on ws://localhost:${port}`);
