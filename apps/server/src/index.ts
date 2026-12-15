import { createGameServer, serverPort } from './server';

const port = serverPort();
await createGameServer().listen(port);
console.log(`The Loose Screw server listening on ws://localhost:${port}`);
