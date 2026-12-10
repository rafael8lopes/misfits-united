import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT, ROOM_NAME } from '@spf/protocol';
import { AdmissionServer, type ProxyMode } from './admission';
import { GameRoom } from './game-room';

export function createGameServer(proxy: ProxyMode = process.env['SPF_FLY_PROXY'] === '1' ? 'fly' : 'direct'): Server {
  const server = new Server({ transport: new WebSocketTransport({ server: new AdmissionServer(proxy), maxPayload: 4096 }), greet: false });
  server.define(ROOM_NAME, GameRoom);
  return server;
}

/** The port from `PORT`, or the default one the page expects in development. */
export const serverPort = (): number => Number(process.env['PORT'] ?? DEFAULT_SERVER_PORT);
