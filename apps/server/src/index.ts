import { startMonitoring } from './observability';
import { serverPort } from './port';

const port = serverPort();
const { monitoring, close } = await startMonitoring(port);
try {
  const { createGameServer } = await import('./server');
  const server = createGameServer(undefined, monitoring);
  server.onShutdown(close);
  await server.listen(port);
  console.log(`The Loose Screw server listening on ws://localhost:${port}`);
} catch (error) {
  await close();
  throw error;
}
