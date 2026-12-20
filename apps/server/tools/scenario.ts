import { CHARACTERS } from '@spf/content';
import { encodeInput, MAX_MEMBERS, type SeatChoice } from '@spf/protocol';
import { NEUTRAL_COMMAND, OUTFIELD_SLOTS } from '@spf/sim';

/** Keep live playtests and headless replays on the same roster and input pattern. */
export function roomSize(full: boolean) {
  return full ? { players: 2 * OUTFIELD_SLOTS, recipients: MAX_MEMBERS } : { players: 2, recipients: 3 };
}

export function seatFor(member: number): SeatChoice {
  const index = Math.floor(member / 2);
  return { team: member % 2 === 0 ? 0 : 1, slot: index + 1, character: CHARACTERS[index]!.id };
}

export function inputPacket(seq: number): Uint8Array {
  return encodeInput({
    seq,
    commands: [{ ...NEUTRAL_COMMAND, moveZ: Math.floor(seq / 120) % 2 ? 1 : -1, sprint: seq % 90 < 45 }],
  });
}
