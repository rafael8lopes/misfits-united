import type { Room } from '@colyseus/sdk';
import {
  CONTENT_FINGERPRINT,
  decodeSnapshot,
  MESSAGE,
  PROTOCOL_VERSION,
  ProtocolError,
  ROOM_NAME,
  ErrorMessageSchema,
  LobbyStateSchema,
  MatchStartSchema,
  type LobbyState,
  type MatchStartMessage,
  type SeatChoice,
  type Settings,
} from '@spf/protocol';
import type { Game } from './game';
import { GameClient } from './game-client';
import { RemoteMatch } from './remote-match';
import { chooseServer, devServersEnabled, type ServerChoice } from './server-url';
import { OFFLINE, useGame } from './store';

const allowDevServers = devServersEnabled(import.meta.env.DEV, import.meta.env.VITE_ALLOW_DEV_SERVERS);

/** Whatever the player sees go wrong, in words. */
function errorText(error: unknown): string {
  if (error instanceof Error && typeof error.message === 'string' && error.message.length > 0 && error.message.length <= 256) return error.message;
  return 'Could not reach the game server.';
}

/**
 * The player's connection to a friends' room. It turns what the server sends into UI state and a running match, and
 * what the player does into messages. Nothing here knows how a match is played; that is `RemoteMatch`.
 */
export class Online {
  private room: Room | null = null;
  private match: RemoteMatch | null = null;
  private starting: MatchStartMessage | null = null;

  constructor(private readonly game: Game) {}

  /** The server this page may use, or the reason it may not use any. */
  server(): ServerChoice {
    return chooseServer({
      allowDevServers,
      search: window.location.search,
      hostname: window.location.hostname,
      configured: import.meta.env.VITE_SERVER_URL,
    });
  }

  create(nickname: string): Promise<void> {
    return this.connect(null, nickname);
  }

  join(code: string, nickname: string): Promise<void> {
    return this.connect(code, nickname);
  }

  sit(choice: SeatChoice): void {
    this.command(MESSAGE.seat, choice);
  }

  standUp(): void {
    this.command(MESSAGE.leaveSeat, {});
  }

  setSettings(settings: Settings): void {
    this.command(MESSAGE.settings, settings);
  }

  setReady(ready: boolean): void {
    this.command(MESSAGE.ready, { ready });
  }

  start(): void {
    this.command(MESSAGE.start, {});
  }

  /** The host takes everyone back to the lobby after a match. */
  rematch(): void {
    this.command(MESSAGE.rematch, {});
  }

  /** A lobby action. The last complaint goes away, and the server says again if this one is refused too. */
  private command(type: string, payload: object): void {
    useGame.getState().setOnline({ error: null });
    this.room?.send(type, payload);
  }

  /** Leaves the room and goes to the menu. */
  async leave(): Promise<void> {
    const { room } = this;
    this.reset();
    this.game.quitToMenu();
    await room?.leave();
  }

  private async connect(code: string | null, nickname: string): Promise<void> {
    const store = useGame.getState();
    const server = this.server();
    if (server.url === null) {
      store.setOnline({ error: server.error });
      return;
    }

    store.setOnline({ connecting: true, error: null });
    try {
      const client = new GameClient(server.url);
      const options = {
        version: PROTOCOL_VERSION,
        fingerprint: CONTENT_FINGERPRINT,
        nickname: nickname.trim(),
      };
      const room = code === null ? await client.create(ROOM_NAME, options) : await client.joinById(code, options);
      this.attach(room);
      store.setOnline({ connecting: false, clientId: room.sessionId });
      store.setScreen('lobby');
    } catch (error) {
      store.setOnline({ connecting: false, error: errorText(error) });
    }
  }

  private attach(room: Room): void {
    this.room = room;
    room.onMessage(MESSAGE.lobby, (raw: unknown) => {
      if (this.room !== room) return;
      const result = LobbyStateSchema.safeParse(raw);
      if (!result.success) return;
      const lobby = result.data;
      if (lobby.code !== room.roomId || !lobby.members.some((m) => m.clientId === room.sessionId)) return;
      const mine = lobby.seats.find((seat) => seat.clientId === room.sessionId);
      if (mine?.team !== lobby.you?.team || mine?.slot !== lobby.you?.slot) return;
      this.onLobby(lobby);
    });
    room.onMessage(MESSAGE.matchStart, (raw: unknown) => {
      // Reconnects repeat the match start for the match already on screen.
      if (this.room !== room || this.match) return;
      const result = MatchStartSchema.safeParse(raw);
      if (result.success) this.starting = result.data;
    });
    room.onMessage(MESSAGE.snapshot, (raw: unknown) => {
      if (this.room === room && raw instanceof Uint8Array) this.onSnapshot(raw);
    });
    room.onMessage(MESSAGE.error, (raw: unknown) => {
      if (this.room !== room) return;
      const result = ErrorMessageSchema.safeParse(raw);
      if (result.success) useGame.getState().setOnline({ error: result.data.message });
    });
    const setConnected = (connected: boolean) => {
      if (this.room !== room) return;
      this.match?.setConnected(connected);
      useGame.getState().setOnline({ reconnecting: !connected });
    };
    room.onDrop(() => setConnected(false));
    room.onReconnect(() => setConnected(true));
    room.onLeave(() => {
      if (this.room === room) this.onClosed();
    });
  }

  private onLobby(lobby: LobbyState): void {
    if (!this.room) return;
    const store = useGame.getState();
    store.setOnline({ lobby });
    if (lobby.status !== 'lobby' || store.screen === 'lobby') return;

    // The host took everyone back to the lobby, or every player left the match.
    this.match = null;
    this.starting = null;
    this.game.stop();
    store.setScreen('lobby');
  }

  private onSnapshot(bytes: Uint8Array): void {
    if (!this.room) return;
    try {
      const snapshot = decodeSnapshot(bytes);
      if (this.match) {
        this.match.ingest(snapshot);
        return;
      }
      if (!this.starting) return;

      // The first snapshot is what the match is drawn from, so the match begins when it arrives.
      const match = new RemoteMatch(this.starting, (packet) => this.room?.sendBytes(MESSAGE.input, packet));
      match.setConnected(!useGame.getState().online.reconnecting);
      match.ingest(snapshot);
      this.match = match;
      this.starting = null;
      this.game.play(match);
    } catch (error) {
      if (!(error instanceof ProtocolError)) throw error;
    }
  }

  /** The connection ended. When the player chose to leave, `leave()` has already let go of the room. */
  private onClosed(): void {
    if (!this.room) return;
    this.reset();
    this.game.stop();

    const store = useGame.getState();
    store.setNotice('You lost the connection to the game server.');
    store.setScreen('menu');
  }

  private reset(): void {
    this.room = null;
    this.match = null;
    this.starting = null;
    useGame.getState().setOnline(OFFLINE);
  }
}
