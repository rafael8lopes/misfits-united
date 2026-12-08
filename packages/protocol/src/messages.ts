import { CHARACTERS, KEEPER } from '@spf/content';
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

export const MAX_MEMBERS = 12;
export const PLAYER_COUNT = 2 * (OUTFIELD_SLOTS + 1);
const clientId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const nickname = JoinOptionsSchema.shape.nickname;
const position = z.strictObject({ team, slot: SeatSchema.shape.slot });
const roomCode = z.string().length(ROOM_CODE_LENGTH).refine((code) => [...code].every((letter) => ROOM_CODE_ALPHABET.includes(letter)));
const member = z.strictObject({ clientId, nickname, host: z.boolean(), ready: z.boolean() });
const seat = z.discriminatedUnion('kind', [
  position.extend({ kind: z.literal('bot'), clientId: z.null(), nickname: z.null(), character: z.null() }),
  position.extend({ kind: z.literal('human'), clientId, nickname, character: SeatSchema.shape.character }),
]);

export const LobbyStateSchema = z.strictObject({
  code: roomCode,
  status: z.enum(['lobby', 'playing', 'ended']),
  matchSeconds: SettingsSchema.shape.matchSeconds,
  members: z.array(member).min(1).max(MAX_MEMBERS),
  seats: z.array(seat).length(2 * OUTFIELD_SLOTS),
  you: position.nullable(),
}).refine(({ members, seats }) => {
  const names = new Map(members.map((m) => [m.clientId, m.nickname]));
  if (names.size !== members.length || members.filter((m) => m.host).length !== 1) return false;
  const seated = new Set<string>();
  const picks = new Set<string>();
  return seats.every((s, i) => {
    if (s.team !== Math.floor(i / OUTFIELD_SLOTS) || s.slot !== (i % OUTFIELD_SLOTS) + 1) return false;
    if (s.kind === 'bot') return true;
    const pick = `${s.team}:${s.character}`;
    if (names.get(s.clientId) !== s.nickname || seated.has(s.clientId) || picks.has(pick)) return false;
    seated.add(s.clientId);
    picks.add(pick);
    return true;
  });
});

const look = z.strictObject({
  team, slot: z.int().min(0).max(OUTFIELD_SLOTS), keeper: z.boolean(), characterId: z.string(),
});
export const MatchStartSchema = z.strictObject({
  controlled: z.int().min(0).lt(PLAYER_COUNT).nullable(),
  // Short test matches are supported by the development server.
  matchSeconds: z.int().positive().max(Math.max(...MATCH_SECONDS)),
  looks: z.array(look).length(PLAYER_COUNT),
  nicknames: z.array(nickname.nullable()).length(PLAYER_COUNT),
}).refine(({ controlled, looks, nicknames }) => {
  if (controlled !== null && !nicknames[controlled]) return false;
  const slots = new Set<string>();
  return looks.every((player, i) => {
    const key = `${player.team}:${player.slot}`;
    if (slots.has(key) || player.keeper !== (player.slot === 0)) return false;
    slots.add(key);
    return player.keeper
      ? player.characterId === KEEPER.id && nicknames[i] === null
      : CHARACTERS.some((character) => character.id === player.characterId);
  });
});

export const ErrorMessageSchema = z.strictObject({
  code: z.enum(['version', 'content', 'roomFull', 'seatTaken', 'characterTaken', 'notHost', 'notReady', 'invalid', 'notInLobby']),
  message: z.string().trim().min(1).max(256),
});

export const ReservationSchema = z.object({
  name: z.literal(ROOM_NAME),
  roomId: roomCode,
  sessionId: clientId,
  processId: clientId,
  publicAddress: z.string().max(255).regex(/^[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/).optional(),
});
