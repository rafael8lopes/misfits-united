import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@spf/protocol';
import { GameRoom } from './game-room';

export function createGameServer(): Server {
  const server = new Server({ transport: new WebSocketTransport(), greet: false });
  server.define(ROOM_NAME, GameRoom);
  return server;
}
