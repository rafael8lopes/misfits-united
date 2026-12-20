import { randomInt } from 'node:crypto';
import {
  CONTENT_FINGERPRINT,
  decodeInput,
  JoinOptionsSchema,
  MESSAGE,
  PROTOCOL_VERSION,
  ProtocolError,
  ReadySchema,
  SeatSchema,
  SettingsSchema,
  type ErrorMessage,
  type MatchStartMessage,
} from '@spf/protocol';
import { TICK_RATE } from '@spf/sim';
import { Lobby, type LobbyResult } from './lobby';
import { MatchSession } from './match-session';
import { Monitoring } from './observability/monitoring';

/** Snapshots go out at 30 Hz while the simulation runs at 60 Hz. */
const SNAPSHOT_EVERY_TICKS = TICK_RATE / 30;

/** How the room reaches its clients. Colyseus implements it in production and tests implement it with a fake network. */
export interface Outbox {
  json(clientId: string, type: string, payload: unknown): void;
  bytes(clientId: string, type: string, payload: Uint8Array): void;
}

export interface RoomCoreOptions {
  readonly code: string;
  readonly outbox: Outbox;
  readonly monitoring?: Monitoring;
  readonly newSeed?: () => number;
  /** Plays every match for this many seconds instead of the host's choice. Only for end-to-end tests. */
  readonly matchSeconds?: number;
}

const INVALID: LobbyResult = { ok: false, code: 'invalid', message: 'That message is not valid' };

/**
 * Everything a room does, apart from talking to sockets: who is in the lobby, starting a match, feeding inputs to it
 * and sending out snapshots. The Colyseus room is a thin shell around this, so it can be tested without a network.
 */
export class RoomCore {
  private readonly lobby: Lobby;
  private readonly monitoring: Monitoring;
  private session: MatchSession | null = null;
  private ticks = 0;
  private lastStepAt: number | undefined;

  constructor(private readonly options: RoomCoreOptions) {
    this.lobby = new Lobby(options.code);
    this.monitoring = options.monitoring ?? new Monitoring();
  }

  seated(id: string): boolean {
    return this.lobby.seatOf(id) !== undefined;
  }

  get inLobby(): boolean {
    return this.lobby.status === 'lobby';
  }

  get empty(): boolean {
    return this.lobby.empty;
  }

  /** The running match, exposed so tests can look inside it. */
  get match(): MatchSession | null {
    return this.session;
  }

  join(clientId: string, options: unknown): LobbyResult {
    const parsed = JoinOptionsSchema.safeParse(options);
    if (!parsed.success) return INVALID;
    if (parsed.data.version !== PROTOCOL_VERSION) {
      return { ok: false, code: 'version', message: 'The game and the server are different versions. Reload the page.' };
    }
    if (parsed.data.fingerprint !== CONTENT_FINGERPRINT) {
      return { ok: false, code: 'content', message: 'The game and the server have different characters or powers. Reload the page.' };
    }

    const joined = this.lobby.join(clientId, parsed.data.nickname);
    if (!joined.ok) return joined;

    this.broadcastLobby();
    if (this.session) this.sendMatchStart(clientId);
    return joined;
  }

  /** The connection is lost but the member may come back: the seat stays theirs and a bot plays it meanwhile. */
  disconnect(clientId: string): void {
    this.session?.setAway(clientId);
    if (this.lobby.clearReady(clientId) && this.lobby.status === 'lobby') this.broadcastLobby();
  }

  /** A member whose connection dropped is back. They get the match start and the current picture again. */
  reconnect(clientId: string): void {
    if (!this.lobby.has(clientId)) return;
    this.session?.setBack(clientId);
    this.options.outbox.json(clientId, MESSAGE.lobby, this.lobby.state(clientId));
    if (!this.session) return;
    this.sendMatchStart(clientId);
    const { metrics } = this.monitoring;
    const start = metrics ? performance.now() : 0;
    const snapshot = this.session.snapshotFor(clientId);
    metrics?.snapshotBuild.observe((performance.now() - start) / 1000);
    this.options.outbox.bytes(clientId, MESSAGE.snapshot, snapshot);
  }

  leave(clientId: string): void {
    this.session?.drop(clientId);
    this.lobby.leave(clientId);

    if (this.session && this.lobby.status === 'playing' && this.session.playing === 0) {
      this.endMatch('abandoned');
      this.session = null;
      this.lobby.returnToLobby();
    }
    this.broadcastLobby();
  }

  dispose(): void {
    if (this.session && this.lobby.status === 'playing') this.endMatch('abandoned');
    this.session = null;
  }

  private endMatch(outcome: 'completed' | 'abandoned'): void {
    const { metrics, diagnostics } = this.monitoring;
    metrics?.activeMatches.dec();
    metrics?.matches.inc({ outcome });
    diagnostics?.event(outcome === 'completed' ? 'match.completed' : 'match.abandoned');
    this.lastStepAt = undefined;
  }

  message(clientId: string, type: string, payload: unknown): void {
    if (!this.lobby.has(clientId)) return;

    const handle = () => {
      const result = this.handle(clientId, type, payload);
      if (!result.ok) {
        const error: ErrorMessage = { code: result.code, message: result.message };
        this.options.outbox.json(clientId, MESSAGE.error, error);
      } else {
        this.broadcastLobby();
      }
      return result;
    };
    if (type === MESSAGE.start) this.monitoring.action('start', handle);
    else this.monitoring.guard('message', handle);
  }

  /** A binary input packet. Anything malformed is dropped. */
  input(clientId: string, bytes: Uint8Array): void {
    try {
      this.session?.receive(clientId, decodeInput(bytes));
    } catch (error) {
      if (error instanceof ProtocolError) return;
      this.monitoring.failure('input');
      throw error;
    }
  }

  /** One simulation tick. The host calls this 60 times a second. */
  step(): void {
    const { session } = this;
    if (!session || this.lobby.status !== 'playing') return;

    const { metrics } = this.monitoring;
    const start = metrics ? performance.now() : 0;
    if (metrics && this.lastStepAt !== undefined) metrics.tickInterval.observe((start - this.lastStepAt) / 1000);
    this.lastStepAt = start;
    try {
      const simulationStart = metrics ? performance.now() : 0;
      session.tick();
      metrics?.simulation.observe((performance.now() - simulationStart) / 1000);
      this.ticks++;
      if (this.ticks % SNAPSHOT_EVERY_TICKS === 0 || session.ended) this.sendSnapshots(session);

      if (session.ended) {
        this.lobby.finish();
        this.endMatch('completed');
        this.broadcastLobby();
      }
    } catch (error) {
      this.monitoring.failure('step');
      throw error;
    } finally {
      metrics?.step.observe((performance.now() - start) / 1000);
    }
  }

  private handle(clientId: string, type: string, payload: unknown): LobbyResult {
    switch (type) {
      case MESSAGE.seat: {
        const seat = SeatSchema.safeParse(payload);
        return seat.success ? this.lobby.sit(clientId, seat.data) : INVALID;
      }
      case MESSAGE.leaveSeat:
        return this.lobby.standUp(clientId);
      case MESSAGE.settings: {
        const settings = SettingsSchema.safeParse(payload);
        return settings.success ? this.lobby.setMatchSeconds(clientId, settings.data) : INVALID;
      }
      case MESSAGE.ready: {
        const ready = ReadySchema.safeParse(payload);
        return ready.success ? this.lobby.setReady(clientId, ready.data.ready) : INVALID;
      }
      case MESSAGE.start: {
        const started = this.lobby.start(clientId);
        if (started.ok) this.startMatch();
        return started;
      }
      case MESSAGE.rematch: {
        const again = this.lobby.rematch(clientId);
        if (again.ok) this.session = null;
        return again;
      }
      default:
        return INVALID;
    }
  }

  private get matchSeconds(): number {
    return this.options.matchSeconds ?? this.lobby.matchSeconds;
  }

  private startMatch(): void {
    const newSeed = this.options.newSeed ?? ((): number => randomInt(2 ** 31));
    this.session = new MatchSession({ seed: newSeed(), matchSeconds: this.matchSeconds, seats: this.lobby.seats });
    this.ticks = 0;
    this.lastStepAt = undefined;
    this.monitoring.metrics?.activeMatches.inc();
    this.monitoring.metrics?.matches.inc({ outcome: 'started' });
    for (const clientId of this.lobby.memberIds) this.sendMatchStart(clientId);
  }

  private sendMatchStart(clientId: string): void {
    const { session } = this;
    if (!session) return;
    const message: MatchStartMessage = {
      controlled: session.controlled(clientId),
      matchSeconds: this.matchSeconds,
      looks: session.looks(),
      nicknames: session.nicknames(),
    };
    this.options.outbox.json(clientId, MESSAGE.matchStart, message);
  }

  private sendSnapshots(session: MatchSession): void {
    const { metrics } = this.monitoring;
    const start = metrics ? performance.now() : 0;
    const snapshots = session.snapshots(this.lobby.memberIds);
    metrics?.snapshotBuild.observe((performance.now() - start) / 1000);
    for (const [clientId, bytes] of snapshots) this.options.outbox.bytes(clientId, MESSAGE.snapshot, bytes);
  }

  private broadcastLobby(): void {
    for (const clientId of this.lobby.memberIds) this.options.outbox.json(clientId, MESSAGE.lobby, this.lobby.state(clientId));
  }
}
