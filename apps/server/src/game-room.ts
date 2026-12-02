import { ErrorCode, Room, ServerError, type Client } from '@colyseus/core';
import { MESSAGE, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@spf/protocol';
import { TICK_RATE } from '@spf/sim';
import { randomInt } from 'node:crypto';
import { MAX_MEMBERS } from './lobby';
import { RoomCore, type Outbox } from './room-core';

/** Messages that change the lobby. Inputs and snapshots are binary and handled separately. */
const LOBBY_MESSAGES = [MESSAGE.seat, MESSAGE.leaveSeat, MESSAGE.settings, MESSAGE.start, MESSAGE.rematch];

/** A player sends 60 inputs a second. This leaves room for the lobby messages and keeps a flood out. */
const MAX_MESSAGES_PER_SECOND = 200;

const liveCodes = new Set<string>();

/** How long a player who lost their connection keeps their seat, with a bot playing it meanwhile. */
const reconnectGraceSeconds = (): number => Number(process.env['SPF_RECONNECT_SECONDS']) || 30;

function newRoomCode(): string {
  for (;;) {
    const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join('');
    if (!liveCodes.has(code)) {
      liveCodes.add(code);
      return code;
    }
  }
}

/** A room that friends join with its four-letter code. All the game logic is in `RoomCore`. */
export class GameRoom extends Room {
  override maxClients = MAX_MEMBERS;
  override maxMessagesPerSecond = MAX_MESSAGES_PER_SECOND;
  private core: RoomCore | null = null;

  override onCreate(): void {
    this.roomId = newRoomCode();

    const outbox: Outbox = {
      json: (clientId, type, payload) => this.clients.getById(clientId)?.send(type, payload),
      bytes: (clientId, type, payload) => this.clients.getById(clientId)?.sendBytes(type, payload),
    };
    const testSeconds = Number(process.env['SPF_MATCH_SECONDS']);
    const core = new RoomCore({ code: this.roomId, outbox, ...(testSeconds > 0 ? { matchSeconds: testSeconds } : {}) });
    this.core = core;

    for (const type of LOBBY_MESSAGES) this.onMessage(type, (client, payload) => core.message(client.sessionId, type, payload));
    this.onMessageBytes(MESSAGE.input, (client, bytes: Uint8Array) => core.input(client.sessionId, bytes));
    this.setFixedTimestep(() => core.step(), TICK_RATE);
  }

  override onJoin(client: Client, options: unknown): void {
    const joined = this.core?.join(client.sessionId, options);
    if (joined && !joined.ok) throw new ServerError(ErrorCode.APPLICATION_ERROR, joined.message);
  }

  override onDrop(client: Client): Promise<void> {
    this.core?.disconnect(client.sessionId);
    // A drop that is not reconnected in time rejects; Colyseus then calls `onLeave`, which gives the seat to the bots.
    return this.allowReconnection(client, reconnectGraceSeconds()).then(
      () => undefined,
      () => undefined,
    );
  }

  override onReconnect(client: Client): void {
    this.core?.reconnect(client.sessionId);
  }

  override onLeave(client: Client): void {
    this.core?.leave(client.sessionId);
  }

  override onDispose(): void {
    liveCodes.delete(this.roomId);
  }
}
