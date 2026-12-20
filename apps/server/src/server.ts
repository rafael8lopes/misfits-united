import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@spf/protocol';
import { AdmissionServer, type ProxyMode } from './admission';
import { GameRoom } from './game-room';
import { Monitoring } from './observability/monitoring';

export function createGameServer(
  proxy: ProxyMode = process.env['SPF_FLY_PROXY'] === '1' ? 'fly' : 'direct',
  monitoring = new Monitoring(),
): Server {
  const server = new Server({
    transport: new WebSocketTransport({ server: new AdmissionServer(proxy, monitoring), maxPayload: 4096 }),
    greet: false,
  });
  // Keep the registry out of Colyseus's merge of server and client-provided options.
  server.define(
    ROOM_NAME,
    class extends GameRoom {
      protected override readonly monitoring = monitoring;
    },
  );
  return server;
}

export { serverPort } from './port';
