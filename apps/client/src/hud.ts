import { findCharacter, findCurseByEffect, findPowerUp, findSignature } from '@spf/content';
import { TICK_RATE, type MatchStatus, type SelfView, type TeamId } from '@spf/sim';
import type { HudState } from './store';

/** Who the HUD is about. */
export interface HudSubject {
  readonly team: TeamId;
  readonly slot: number;
  readonly characterId: string;
  readonly signatureId: string | null;
  /** A star has charged the signature power. */
  readonly star: boolean;
  readonly spectating: boolean;
}

/** Turns the match status and the controlled character's own numbers into what the HUD shows. */
export function buildHud(status: MatchStatus, self: SelfView, subject: HudSubject): HudState {
  return {
    phase: status.phase,
    countdown: status.phase === 'countdown' ? Math.ceil(status.phaseTicks / TICK_RATE) : 0,
    clockSeconds: status.clockSeconds,
    goldenGoal: status.goldenGoal,
    score: status.score,
    team: subject.team,
    spectating: subject.spectating,
    stamina: self.stamina,
    sprintLocked: self.sprintLocked,
    health: self.health,
    charge: self.charge,
    down: self.down,
    frozen: self.frozen,
    slot: subject.slot,
    characterId: subject.characterId,
    characterName: findCharacter(subject.characterId)?.name ?? '',
    orb: self.orb === null ? null : (findPowerUp(self.orb)?.name ?? null),
    signature: subject.signatureId === null ? null : { name: findSignature(subject.signatureId)?.name ?? '', ready: subject.star },
    effects: self.effects.map((id) => findPowerUp(id)?.name ?? id),
    curse: self.curse === null ? null : { effect: self.curse, name: findCurseByEffect(self.curse)?.name ?? self.curse, left: self.curseLeft },
  };
}
