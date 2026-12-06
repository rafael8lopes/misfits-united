import { CHARACTERS } from '@spf/content';
import { OUTFIELD_SLOTS, type PlayerLook, type TeamId } from '@spf/sim';
import { z } from 'zod';

/** The port a game server listens on unless told otherwise. */
export const DEFAULT_SERVER_PORT = 2567;

/** The name the server registers its room under. */
export const ROOM_NAME = 'match';

/** Names of the room messages. Inputs and snapshots are binary and use these names too. */
export const MESSAGE = {
  seat: 'seat',
  leaveSeat: 'leaveSeat',
  settings: 'settings',
  ready: 'ready',
  start: 'start',
  rematch: 'rematch',
  input: 'input',
  lobby: 'lobby',
  matchStart: 'matchStart',
  snapshot: 'snapshot',
  error: 'error',
} as const;

export const MATCH_SECONDS = [180, 240, 300] as const;
export const NICKNAME_MAX_LENGTH = 20;
/** Room codes avoid letters and digits that look alike. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;

const team = z.union([z.literal(0), z.literal(1)]);

/** Sent when joining a room. The server refuses a client whose version or content differs from its own. */
export const JoinOptionsSchema = z.object({
  version: z.number().int(),
  fingerprint: z.string().max(16),
  nickname: z.string().trim().min(1).max(NICKNAME_MAX_LENGTH),
});
export type JoinOptions = z.infer<typeof JoinOptionsSchema>;

/** Sit in one outfield slot as a character. The goalkeepers are always bots. */
export const SeatSchema = z.object({
  team,
  slot: z.number().int().min(1).max(OUTFIELD_SLOTS),
  character: z.string().refine((id) => CHARACTERS.some((character) => character.id === id), 'unknown character'),
});
export type SeatChoice = z.infer<typeof SeatSchema>;

export const SettingsSchema = z.object({ matchSeconds: z.literal(MATCH_SECONDS) });
export type Settings = z.infer<typeof SettingsSchema>;

export const ReadySchema = z.object({ ready: z.boolean() });

/** Messages a client may send, by name, with the shape the server accepts. */
export const CLIENT_MESSAGES = {
  [MESSAGE.seat]: SeatSchema,
  [MESSAGE.leaveSeat]: z.object({}),
  [MESSAGE.settings]: SettingsSchema,
  [MESSAGE.ready]: ReadySchema,
  [MESSAGE.start]: z.object({}),
  [MESSAGE.rematch]: z.object({}),
} as const;

export interface SeatInfo {
  readonly team: TeamId;
  readonly slot: number;
  /** A human holds the seat, or a bot plays it. */
  readonly kind: 'human' | 'bot';
  readonly clientId: string | null;
  readonly nickname: string | null;
  readonly character: string | null;
}

export interface MemberInfo {
  readonly clientId: string;
  readonly nickname: string;
  readonly host: boolean;
  readonly ready: boolean;
}

export type RoomStatus = 'lobby' | 'playing' | 'ended';

/** The whole lobby, resent to everyone whenever anything in it changes. */
export interface LobbyState {
  readonly code: string;
  readonly status: RoomStatus;
  readonly matchSeconds: number;
  readonly members: readonly MemberInfo[];
  /** Eight seats: slots 1 to 4 of both teams. */
  readonly seats: readonly SeatInfo[];
  /** Which seat, if any, belongs to the receiving client. */
  readonly you: { readonly team: TeamId; readonly slot: number } | null;
}

/** Sent to each client when the match starts, so it can build the scene before the first snapshot. */
export interface MatchStartMessage {
  /** Index of the character this client controls, or null for a spectator. */
  readonly controlled: number | null;
  readonly matchSeconds: number;
  readonly looks: readonly PlayerLook[];
  /** Nickname of the human playing each character, in the order of `looks`. Null for bots. */
  readonly nicknames: readonly (string | null)[];
}

export type ErrorCode = 'version' | 'content' | 'roomFull' | 'seatTaken' | 'characterTaken' | 'notHost' | 'notReady' | 'invalid' | 'notInLobby';

export interface ErrorMessage {
  readonly code: ErrorCode;
  readonly message: string;
}
