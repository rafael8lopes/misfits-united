import { findCharacter, findCurseByEffect, findPowerUp, findSignature } from '@spf/content';
import { TICK_RATE, type MatchStatus, type PlayerLook, type SelfView } from '@spf/sim';
import type { HudState } from './store';

/** Spectators have no controlled player and watch from the home side. */
export function buildHud(status: MatchStatus, self: SelfView, player: PlayerLook | undefined, star: boolean): HudState {
  const character = player && findCharacter(player.characterId);
  const signature = character && findSignature(character.signature);
  return {
    phase: status.phase,
    countdown: status.phase === 'countdown' ? Math.ceil(status.phaseTicks / TICK_RATE) : 0,
    clockSeconds: status.clockSeconds,
    goldenGoal: status.goldenGoal,
    score: status.score,
    team: player?.team ?? 0,
    spectating: !player,
    stamina: self.stamina,
    sprintLocked: self.sprintLocked,
    health: self.health,
    charge: self.charge,
    down: self.down,
    frozen: self.frozen,
    slot: player?.slot ?? 0,
    characterId: player?.characterId ?? '',
    characterName: character?.name ?? '',
    orb: self.orb === null ? null : (findPowerUp(self.orb)?.name ?? null),
    signature: signature ? { kind: signature.kind, name: signature.name, ready: star } : null,
    effects: self.effects,
    curse: self.curse === null ? null : { effect: self.curse, name: findCurseByEffect(self.curse)?.name ?? self.curse, left: self.curseLeft },
  };
}
