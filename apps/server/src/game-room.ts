import { CloseCode, ErrorCode, Room, ServerError, type Client } from '@colyseus/core';
import { CLIENT_MESSAGES, MAX_MEMBERS, MESSAGE, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@spf/protocol';
import { TICK_RATE } from '@spf/sim';
import { randomInt } from 'node:crypto';
import { MAX_ROOMS } from './admission';
import type { LobbyResult } from './lobby';
import { Monitoring } from './observability/monitoring';
import { RoomCore, type Outbox } from './room-core';

/** A player sends 60 inputs a second. This leaves room for the lobby messages and keeps a flood out. */
const MAX_MESSAGES_PER_SECOND = 200;

const LOBBY_ACTIONS_PER_SECOND = 10;
const idleSeconds = Number(process.env['SPF_LOBBY_IDLE_SECONDS'] ?? 600);
if (!Number.isFinite(idleSeconds) || idleSeconds <= 0) throw new Error('Invalid SPF_LOBBY_IDLE_SECONDS');

const liveCodes = new Set<string>();

interface Activity {
  lastAction: number;
  warned: boolean;
  actions: number[];
  role: 'player' | 'spectator' | 'away';
}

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
  protected readonly monitoring = new Monitoring();
  private readonly activity = new Map<string, Activity>();
  private core: RoomCore | null = null;
  private shuttingDown = false;

  override onCreate(): void {
    const result = this.monitoring.action('create', () => this.createRoom());
    if (!result.ok) throw new ServerError(503, result.message);
  }

  private createRoom(): LobbyResult {
    if (liveCodes.size >= MAX_ROOMS) return { ok: false, code: 'roomFull', message: 'All rooms are occupied. Try again later.' };
    this.roomId = newRoomCode();

    const outbox: Outbox = {
      json: (clientId, type, payload) => this.clients.getById(clientId)?.send(type, payload),
      bytes: (clientId, type, payload) => {
        const client = this.clients.getById(clientId);
        if (!client) return;
        client.sendBytes(type, payload);
        this.monitoring.metrics?.snapshotsSent.inc();
        this.monitoring.metrics?.snapshotBytes.inc(payload.byteLength);
      },
    };
    const testSeconds = Number(process.env['SPF_MATCH_SECONDS']);
    const core = new RoomCore({
      code: this.roomId,
      outbox,
      monitoring: this.monitoring,
      ...(testSeconds > 0 ? { matchSeconds: testSeconds } : {}),
    });
    this.core = core;
    this.monitoring.metrics?.rooms.inc();

    for (const type of Object.keys(CLIENT_MESSAGES)) {
      this.onMessage(type, (client, payload) => {
        const activity = this.activity.get(client.sessionId);
        if (!activity) return;
        const now = performance.now();
        activity.actions = activity.actions.filter((at) => at > now - 1000);
        if (activity.actions.length >= LOBBY_ACTIONS_PER_SECOND) return;
        activity.actions.push(now);
        activity.lastAction = now;
        activity.warned = false;
        core.message(client.sessionId, type, payload);
        if (type === MESSAGE.seat || type === MESSAGE.leaveSeat) this.updateRole(client.sessionId, activity);
      });
    }
    this.clock.setInterval(
      () =>
        this.monitoring.guard('idle', () => {
          const now = performance.now();
          for (const client of this.clients) {
            const activity = this.activity.get(client.sessionId);
            if (!activity) continue;
            if (!core.inLobby) {
              activity.lastAction = now;
              activity.warned = false;
              continue;
            }
            const remaining = idleSeconds * 1000 - (now - activity.lastAction);
            if (remaining <= 0) client.leave(CloseCode.CONSENTED, 'Lobby idle timeout');
            else if (!activity.warned && remaining <= 60_000) {
              activity.warned = true;
              client.send(MESSAGE.error, {
                code: 'invalid',
                message: 'Lobby idle timeout in under a minute. Use a lobby control to stay connected.',
              });
            }
          }
        }),
      1000,
    );
    this.onMessageBytes(MESSAGE.input, (client, bytes: Uint8Array) => core.input(client.sessionId, bytes));
    this.setFixedTimestep(() => core.step(), TICK_RATE);
    return { ok: true };
  }

  private updateRole(id: string, activity: Activity): void {
    const role = this.core?.seated(id) ? 'player' : 'spectator';
    if (role === activity.role) return;
    if (activity.role !== 'away') this.monitoring.metrics?.connections.dec({ role: activity.role });
    this.monitoring.metrics?.connections.inc({ role });
    activity.role = role;
  }

  private connected(id: string): void {
    const activity: Activity = { lastAction: performance.now(), warned: false, actions: [], role: 'away' };
    this.activity.set(id, activity);
    this.updateRole(id, activity);
  }

  override onJoin(client: Client, options: unknown): void {
    const joined = this.monitoring.action('join', () => this.core?.join(client.sessionId, options));
    if (joined && !joined.ok) throw new ServerError(ErrorCode.APPLICATION_ERROR, joined.message);
    this.connected(client.sessionId);
  }

  override onDrop(client: Client, code: number): Promise<void> {
    const activity = this.activity.get(client.sessionId);
    if (!activity || activity.role === 'away' || code === CloseCode.WITH_ERROR || this.shuttingDown) return Promise.resolve();
    this.monitoring.metrics?.connections.dec({ role: activity.role });
    this.monitoring.metrics?.drops.inc();
    this.monitoring.diagnostics?.event('connection.dropped');
    activity.role = 'away';
    return this.monitoring.guard('drop', () => {
      this.core?.disconnect(client.sessionId);
      // Colyseus calls onLeave when a reservation expires.
      return this.allowReconnection(client, reconnectGraceSeconds()).then(
        () => undefined,
        () => undefined,
      );
    });
  }

  override onReconnect(client: Client): void {
    this.monitoring.action('reconnect', () => {
      this.core?.reconnect(client.sessionId);
      this.connected(client.sessionId);
      this.monitoring.metrics?.reconnects.inc({ outcome: 'success' });
    });
  }

  override onLeave(client: Client): void {
    const activity = this.activity.get(client.sessionId);
    if (!activity) return; // Failed joins also receive a leave callback.
    if (activity.role !== 'away') {
      this.monitoring.metrics?.connections.dec({ role: activity.role });
      this.monitoring.diagnostics?.event('connection.left');
    } else if (!this.shuttingDown) {
      this.monitoring.metrics?.reconnects.inc({ outcome: 'expired' });
      this.monitoring.diagnostics?.event('connection.expired');
    }
    this.activity.delete(client.sessionId);
    this.monitoring.guard('leave', () => this.core?.leave(client.sessionId));
  }

  override onBeforeShutdown(): void {
    this.shuttingDown = true;
    super.onBeforeShutdown();
  }

  override onDispose(): void {
    liveCodes.delete(this.roomId);
    if (!this.core) return;
    for (const { role } of this.activity.values()) {
      if (role !== 'away') this.monitoring.metrics?.connections.dec({ role });
    }
    this.activity.clear();
    this.monitoring.guard('dispose', () => this.core?.dispose());
    this.core = null;
    this.monitoring.metrics?.rooms.dec();
    this.monitoring.diagnostics?.event('room.disposed');
  }
}
