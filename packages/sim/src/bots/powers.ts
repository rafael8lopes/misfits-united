import { findPowerUp, findSignature } from '@spf/content';
import { attackSign } from '../formation';
import type { Simulation } from '../simulation';
import { POWERS } from '../tuning';
import type { PlayerState } from '../types';
import { distance, nearest, type Point } from './steering';

export interface PowerDecision {
  readonly orb: boolean;
  readonly signature: boolean;
  /** Where to face when firing, for signatures that need aiming. */
  readonly aim?: Point;
}

const NONE: PowerDecision = { orb: false, signature: false };

/** Opponents a bot can see: invisible ones only show up close by. */
export function isVisible(from: Point, other: PlayerState): boolean {
  return other.effects.invisible === 0 || distance(from, other) <= POWERS.invisibleRevealRange;
}

/** An opponent who is on their feet and visible to this bot. */
export function isOpponentInSight(player: PlayerState, other: PlayerState): boolean {
  return other.team !== player.team && other.down === 0 && isVisible(player, other);
}

/**
 * Decides whether a bot uses its orb power-up or its signature power this tick. Powers are used in the
 * situation they were designed for; the simulation ignores a press that cannot be honoured.
 */
export function decidePowers(sim: Simulation, player: PlayerState, shootRange: number): PowerDecision {
  if (player.down > 0) return NONE;

  const carrying = player.carriedBallId !== null;
  const goal = { x: 0, z: attackSign(player.team) * sim.arena.halfLength };
  const goalDistance = distance(player, goal);
  const opponents = sim.players.filter((p) => isOpponentInSight(player, p));
  const closest = nearest(player, opponents);
  const nearestGap = closest ? distance(player, closest) : Infinity;

  const orb = wantsOrb(player, carrying, goalDistance, shootRange, nearestGap);
  const free = player.actionTicks === 0 && player.recovery === 0;
  if (!player.star || !free || player.signatureId === null) return { orb, signature: false };

  const signature = findSignature(player.signatureId);
  switch (signature?.kind) {
    case 'lightningDash':
      return { orb, signature: carrying && nearestGap < 5 && goalDistance > 8, aim: goal };
    case 'quakeStomp': {
      const inRange = opponents.filter((p) => distance(player, p) <= signature.radius);
      return { orb, signature: inRange.length >= 2 || (inRange.length === 1 && nearestGap < 3.5) };
    }
    case 'meteorShot':
      return { orb, signature: carrying && goalDistance <= shootRange, aim: goal };
    case 'mirrorImages':
      return { orb, signature: carrying && nearestGap < 5, aim: goal };
    case 'iceWall': {
      const threat = opponents.find((p) => p.carriedBallId !== null && distance(player, p) < 12);
      return threat ? { orb, signature: true, aim: threat } : { orb, signature: false };
    }
    default:
      return { orb, signature: false };
  }
}

function wantsOrb(player: PlayerState, carrying: boolean, goalDistance: number, shootRange: number, nearestGap: number): boolean {
  if (player.orb === null) return false;
  switch (findPowerUp(player.orb)?.effect) {
    case 'invisible':
    case 'speedBurst':
      return carrying;
    case 'shield':
      return nearestGap < 4;
    case 'doubleBall':
      return carrying && goalDistance <= shootRange + 6;
    case 'infiniteStamina':
      return player.stamina < player.stats.staminaMax * 0.4;
    default:
      return false;
  }
}
