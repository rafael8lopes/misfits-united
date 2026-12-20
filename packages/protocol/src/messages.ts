import { findCharacter, KEEPER } from '@spf/content';
import { KEEPER_SLOT, OUTFIELD_SLOTS } from '@spf/sim';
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
export const MAX_MEMBERS = 12;
export const PLAYER_COUNT = 2 * (OUTFIELD_SLOTS + 1);
/** Room codes avoid letters and digits that look alike. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;

export function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((letter) => ROOM_CODE_ALPHABET.includes(letter));
}

const team = z.literal([0, 1]);
const roomCode = z.string().refine(isRoomCode);
const nickname = z.string().trim().min(1).max(NICKNAME_MAX_LENGTH);
const clientId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const position = z.strictObject({ team, slot: z.int().min(1).max(OUTFIELD_SLOTS) });
const isCharacter = (id: string) => findCharacter(id) !== undefined;

/** Sent when joining a room. The server refuses a client whose version or content differs from its own. */
export const JoinOptionsSchema = z.object({
  version: z.int(),
  fingerprint: z.string().max(16),
  nickname,
});
export type JoinOptions = z.infer<typeof JoinOptionsSchema>;

/** Sit in one outfield slot as a character. The goalkeepers are always bots. */
export const SeatSchema = z.object({
  ...position.shape,
  character: z.string().refine(isCharacter, 'unknown character'),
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

/** Server messages and their nested arrays are read-only to consumers. */
type ReadonlyMessage<T> = { readonly [K in keyof T]: ReadonlyMessage<T[K]> };

const member = z.strictObject({ clientId, nickname, host: z.boolean(), ready: z.boolean() });
const seat = z.discriminatedUnion('kind', [
  position.extend({ kind: z.literal('bot'), clientId: z.null(), nickname: z.null(), character: z.null() }),
  position.extend({ kind: z.literal('human'), clientId, nickname, character: SeatSchema.shape.character }),
]);

/** The whole lobby, resent to everyone whenever anything in it changes. */
export const LobbyStateSchema = z.strictObject({
  code: roomCode,
  status: z.enum(['lobby', 'playing', 'ended']),
  matchSeconds: SettingsSchema.shape.matchSeconds,
  members: z.array(member).min(1).max(MAX_MEMBERS),
  /** Outfield slots in team and slot order. */
  seats: z.array(seat).length(2 * OUTFIELD_SLOTS),
  /** Which seat, if any, belongs to the receiving client. */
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
export type LobbyState = ReadonlyMessage<z.infer<typeof LobbyStateSchema>>;
export type SeatInfo = LobbyState['seats'][number];
export type MemberInfo = LobbyState['members'][number];
export type RoomStatus = LobbyState['status'];

const look = z.strictObject({
  team,
  slot: z.int().min(KEEPER_SLOT).max(OUTFIELD_SLOTS),
  keeper: z.boolean(),
  characterId: z.string(),
});

/** Sent before the first snapshot so clients can build the scene. */
export const MatchStartSchema = z.strictObject({
  /** Index of the character this client controls, or null for a spectator. */
  controlled: z.int().min(0).lt(PLAYER_COUNT).nullable(),
  // Short test matches are supported by the development server.
  matchSeconds: z.int().positive().max(Math.max(...MATCH_SECONDS)),
  looks: z.array(look).length(PLAYER_COUNT),
  /** Human nicknames in the order of `looks`, with null for bots. */
  nicknames: z.array(nickname.nullable()).length(PLAYER_COUNT),
}).refine(({ controlled, looks, nicknames }) => {
  if (controlled !== null && !nicknames[controlled]) return false;
  const slots = new Set<string>();
  return looks.every((player, i) => {
    const key = `${player.team}:${player.slot}`;
    if (slots.has(key) || player.keeper !== (player.slot === KEEPER_SLOT)) return false;
    slots.add(key);
    return player.keeper
      ? player.characterId === KEEPER.id && nicknames[i] === null
      : isCharacter(player.characterId);
  });
});
export type MatchStartMessage = ReadonlyMessage<z.infer<typeof MatchStartSchema>>;

export const ErrorMessageSchema = z.strictObject({
  code: z.enum(['version', 'content', 'roomFull', 'seatTaken', 'characterTaken', 'notHost', 'notReady', 'invalid', 'notInLobby']),
  message: z.string().trim().min(1).max(256),
});
export type ErrorMessage = Readonly<z.infer<typeof ErrorMessageSchema>>;
export type ErrorCode = ErrorMessage['code'];

export const ReservationSchema = z.object({
  name: z.literal(ROOM_NAME),
  roomId: roomCode,
  sessionId: clientId,
  processId: clientId,
  publicAddress: z.string().max(255).regex(/^[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/).optional(),
});
