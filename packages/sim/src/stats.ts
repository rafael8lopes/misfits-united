import type { Attributes } from '@spf/content';
import { ATTRIBUTES, COMBAT, KICK, PLAYER } from './tuning';

/** Everything an attribute changes, worked out once when a player is created. */
export interface PlayerStats {
  readonly maxHealth: number;
  readonly strength: number;
  readonly runSpeed: number;
  readonly sprintSpeed: number;
  readonly acceleration: number;
  readonly staminaMax: number;
  readonly staminaRegen: number;
  readonly shotMaxSpeed: number;
  /** Ticks of holding the shoot button for a full-power shot. */
  readonly fullChargeTicks: number;
}

const points = (value: number): number => value - ATTRIBUTES.neutral;

export function deriveStats(attributes: Attributes): PlayerStats {
  const speed = 1 + points(attributes.speed) * ATTRIBUTES.speed;
  const stamina = 1 + points(attributes.stamina) * ATTRIBUTES.stamina;
  const power = 1 + points(attributes.powerShot) * ATTRIBUTES.powerShot;

  return {
    maxHealth: COMBAT.maxHealth * (1 + points(attributes.health) * ATTRIBUTES.health),
    strength: COMBAT.strength + points(attributes.strength) * ATTRIBUTES.strength,
    runSpeed: PLAYER.runSpeed * speed,
    sprintSpeed: PLAYER.sprintSpeed * speed,
    acceleration: PLAYER.acceleration * speed,
    staminaMax: PLAYER.staminaMax * stamina,
    staminaRegen: PLAYER.regenPerSecond * stamina,
    shotMaxSpeed: KICK.shotMaxSpeed * power,
    fullChargeTicks: Math.round(KICK.fullChargeTicks / power),
  };
}
