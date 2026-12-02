import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@spf/protocol';
import { GameRoom } from './game-room';

export function createGameServer(): Server {
  const server = new Server({ transport: new WebSocketTransport(), greet: false });
  server.define(ROOM_NAME, GameRoom);
  return server;
}

/** The port from `PORT`, or the default one the page expects in development. */
export const serverPort = (): number => Number(process.env['PORT'] ?? DEFAULT_SERVER_PORT);
