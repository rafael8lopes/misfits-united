import {
  MATCH_SECONDS,
  MAX_MEMBERS,
  type ErrorCode,
  type LobbyState,
  type MemberInfo,
  type RoomStatus,
  type SeatChoice,
  type SeatInfo,
  type Settings,
} from '@spf/protocol';
import { OUTFIELD_SLOTS, type TeamId } from '@spf/sim';

export { MAX_MEMBERS } from '@spf/protocol';

/** A seat held by a human. */
export interface Seat extends SeatChoice {
  readonly clientId: string;
  readonly nickname: string;
}

export type LobbyResult = { readonly ok: true } | { readonly ok: false; readonly code: ErrorCode; readonly message: string };

const OK: LobbyResult = { ok: true };
const fail = (code: ErrorCode, message: string): LobbyResult => ({ ok: false, code, message });
const seatKey = (team: TeamId, slot: number): string => `${team}:${slot}`;

interface Member {
  readonly clientId: string;
  readonly nickname: string;
  ready: boolean;
}

/**
 * Who is in a room and where they sit. It knows nothing about the network or the simulation: every change returns a
 * result, and the room decides what to send.
 */
export class Lobby {
  status: RoomStatus = 'lobby';
  matchSeconds: number = MATCH_SECONDS[0];
  private readonly members: Member[] = [];
  private readonly seatsByKey = new Map<string, Seat>();

  constructor(readonly code: string) {}

  get empty(): boolean {
    return this.members.length === 0;
  }

  get memberIds(): string[] {
    return this.members.map((member) => member.clientId);
  }

  get seats(): readonly Seat[] {
    return [...this.seatsByKey.values()];
  }

  has(clientId: string): boolean {
    return this.members.some((member) => member.clientId === clientId);
  }

  join(clientId: string, nickname: string): LobbyResult {
    if (this.members.length >= MAX_MEMBERS) return fail('roomFull', 'The room is full');
    this.members.push({ clientId, nickname, ready: false });
    return OK;
  }

  /** Removes a member and frees their seat. The oldest remaining member becomes the host. */
  leave(clientId: string): void {
    const at = this.members.findIndex((member) => member.clientId === clientId);
    if (at >= 0) this.members.splice(at, 1);
    this.freeSeatOf(clientId);
  }

  isHost(clientId: string): boolean {
    return this.members[0]?.clientId === clientId;
  }

  seatOf(clientId: string): Seat | undefined {
    return this.seats.find((seat) => seat.clientId === clientId);
  }

  sit(clientId: string, choice: SeatChoice): LobbyResult {
    if (this.status !== 'lobby') return fail('notInLobby', 'The match has already started');
    const member = this.members.find((m) => m.clientId === clientId);
    if (!member) return fail('invalid', 'Join the room first');

    const current = this.seatsByKey.get(seatKey(choice.team, choice.slot));
    if (current && current.clientId !== clientId) return fail('seatTaken', 'Someone is already sitting there');

    const sameCharacter = this.seats.some(
      (seat) => seat.team === choice.team && seat.character === choice.character && seat.clientId !== clientId,
    );
    if (sameCharacter) return fail('characterTaken', 'A teammate already plays that character');

    this.freeSeatOf(clientId);
    this.seatsByKey.set(seatKey(choice.team, choice.slot), { ...choice, clientId, nickname: member.nickname });
    return OK;
  }

  standUp(clientId: string): LobbyResult {
    if (this.status !== 'lobby') return fail('notInLobby', 'The match has already started');
    this.freeSeatOf(clientId);
    return OK;
  }

  setMatchSeconds(clientId: string, settings: Settings): LobbyResult {
    if (this.status !== 'lobby') return fail('notInLobby', 'The match has already started');
    if (!this.isHost(clientId)) return fail('notHost', 'Only the host can change the settings');
    this.matchSeconds = settings.matchSeconds;
    return OK;
  }

  setReady(clientId: string, ready: boolean): LobbyResult {
    if (this.status !== 'lobby') return fail('notInLobby', 'The match has already started');
    const member = this.members.find((member) => member.clientId === clientId);
    if (!member || this.isHost(clientId)) return fail('invalid', 'Only guests need to ready up');
    member.ready = ready;
    return OK;
  }

  clearReady(clientId: string): boolean {
    const member = this.members.find((member) => member.clientId === clientId);
    if (!member?.ready) return false;
    member.ready = false;
    return true;
  }

  /** Moves to `playing` once someone is seated and every guest is ready. */
  start(clientId: string): LobbyResult {
    if (this.status !== 'lobby') return fail('notInLobby', 'The match has already started');
    if (!this.isHost(clientId)) return fail('notHost', 'Only the host can start the match');
    if (this.seatsByKey.size === 0) return fail('invalid', 'Take a seat first');
    if (this.members.some((member, at) => at > 0 && !member.ready)) return fail('notReady', 'Wait for every guest to ready up');
    this.status = 'playing';
    return OK;
  }

  finish(): void {
    this.status = 'ended';
  }

  /** Goes back to the lobby with everyone keeping their seat. */
  rematch(clientId: string): LobbyResult {
    if (this.status !== 'ended') return fail('invalid', 'The match is not over');
    if (!this.isHost(clientId)) return fail('notHost', 'Only the host can start another match');
    this.returnToLobby();
    return OK;
  }

  /** Resets readiness for the next match. */
  returnToLobby(): void {
    this.status = 'lobby';
    for (const member of this.members) member.ready = false;
  }

  state(clientId: string): LobbyState {
    const members: MemberInfo[] = this.members.map((member, at) => ({
      ...member,
      host: at === 0,
      ready: at === 0 || member.ready,
    }));
    const seats: SeatInfo[] = ([0, 1] as const).flatMap((team) =>
      Array.from({ length: OUTFIELD_SLOTS }, (_, at): SeatInfo => {
        const slot = at + 1;
        const seat = this.seatsByKey.get(seatKey(team, slot));
        return seat
          ? { team, slot, kind: 'human', clientId: seat.clientId, nickname: seat.nickname, character: seat.character }
          : { team, slot, kind: 'bot', clientId: null, nickname: null, character: null };
      }),
    );
    const mine = this.seatOf(clientId);

    return {
      code: this.code,
      status: this.status,
      matchSeconds: this.matchSeconds,
      members,
      seats,
      you: mine ? { team: mine.team, slot: mine.slot } : null,
    };
  }

  private freeSeatOf(clientId: string): void {
    for (const [key, seat] of this.seatsByKey) if (seat.clientId === clientId) this.seatsByKey.delete(key);
  }
}
