import { CHARACTERS, KEEPER } from '@spf/content';
import { OUTFIELD_SLOTS } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { ErrorMessageSchema, LobbyStateSchema, MatchStartSchema, MAX_MEMBERS } from './messages';

const member = { clientId: 'player', nickname: 'Ada', host: true, ready: true };
const seats = [0, 1].flatMap((team) =>
  Array.from({ length: OUTFIELD_SLOTS }, (_, index) => ({
    team,
    slot: index + 1,
    kind: 'bot',
    clientId: null,
    nickname: null,
    character: null,
  })),
);
const lobby = { code: 'ABCD', status: 'lobby', matchSeconds: 180, members: [member], seats, you: null };
const looks = [0, 1].flatMap((team) =>
  Array.from({ length: OUTFIELD_SLOTS + 1 }, (_, slot) => ({
    team,
    slot,
    keeper: slot === 0,
    characterId: slot === 0 ? KEEPER.id : CHARACTERS[slot - 1]?.id,
  })),
);
const start = { controlled: 1, matchSeconds: 180, looks, nicknames: looks.map((_, i) => (i === 1 ? 'Ada' : null)) };

describe('server messages', () => {
  it('accepts a lobby, a player or spectator start, and a known error', () => {
    expect(LobbyStateSchema.parse(lobby)).toEqual(lobby);
    expect(MatchStartSchema.parse(start)).toEqual(start);
    expect(MatchStartSchema.safeParse({ ...start, controlled: null }).success).toBe(true);
    expect(ErrorMessageSchema.safeParse({ code: 'invalid', message: 'Invalid choice' }).success).toBe(true);
  });

  it.each([
    { code: '0000' },
    { status: 'other' },
    { matchSeconds: -1 },
    { extra: 'unexpected' },
    { seats: seats.slice(1) },
    { seats: seats.map(() => seats[0]) },
    { members: [member, member] },
    { members: [{ ...member, nickname: 'a'.repeat(21) }] },
    { members: Array.from({ length: MAX_MEMBERS + 1 }, (_, i) => ({ ...member, clientId: String(i), host: i === 0 })) },
    { seats: [{ ...seats[0], kind: 'human', nickname: 'Ada', character: CHARACTERS[0]?.id, clientId: 'missing' }, ...seats.slice(1)] },
  ])('rejects invalid lobby data %#', (change) => {
    expect(LobbyStateSchema.safeParse({ ...lobby, ...change }).success).toBe(false);
  });

  it.each([
    { controlled: 0 },
    { controlled: 10 },
    { controlled: -1 },
    { controlled: 1.5 },
    { nicknames: [] },
    { looks: [] },
    { looks: looks.map(() => looks[1]) },
    { looks: looks.map((look) => ({ ...look, characterId: 'unknown' })) },
    { nicknames: looks.map(() => 'name') },
    { matchSeconds: Infinity },
  ])('rejects invalid match data %#', (change) => {
    expect(MatchStartSchema.safeParse({ ...start, ...change }).success).toBe(false);
  });

  it.each([null, {}, { code: 'other', message: 'bad' }, { code: 'invalid', message: 'a'.repeat(257) }])('rejects malformed or oversized errors %#', (raw) =>
    expect(ErrorMessageSchema.safeParse(raw).success).toBe(false),
  );
});
