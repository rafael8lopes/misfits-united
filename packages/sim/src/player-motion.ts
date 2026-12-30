import type { ArenaConfig } from './arena';
import type { PlayerCommand } from './commands';
import { attackSign } from './formation';
import { clamp } from './math';
import { steerShot } from './shot-aim';
import { COMBAT, CURSE, KEEPER, PLAYER, POWERS, TICK_SECONDS } from './tuning';
import type { PlayerState } from './types';

export const MOVE_DEADZONE = 0.01;
export const MOTION_EFFECTS = ['speedBurst', 'slow', 'slippery', 'infiniteStamina', 'mute'] as const;

/** The part of one player's state needed to reproduce an ordinary stride or a turn. */
export type PlayerMotion = Pick<PlayerState,
  'team' | 'role' | 'stats' | 'x' | 'z' | 'facingX' | 'facingZ' | 'vx' | 'vz' | 'stamina' | 'sprintLocked' |
  'stumble' | 'recovery' | 'carriedBallId' | 'passHeld' | 'shootHeld' | 'shotAim'
> & { effects: Pick<PlayerState['effects'], (typeof MOTION_EFFECTS)[number]> };

export function steerPlayer(
  player: PlayerMotion,
  command: PlayerCommand,
  edges: { pass: boolean; shootReleased: boolean },
  allowed: boolean,
) {
  const manual = command.aim !== 'bot';
  const carrying = player.carriedBallId !== null;
  const inputLength = Math.hypot(command.moveX, command.moveZ);
  let moving = inputLength > MOVE_DEADZONE;
  let dirX = moving ? command.moveX / Math.max(1, inputLength) : 0;
  let dirZ = moving ? command.moveZ / Math.max(1, inputLength) : 0;

  const aiming = manual && carrying && allowed && !player.effects.mute && !edges.pass &&
    (command.shoot || (edges.shootReleased && player.shotAim !== null));
  if (aiming) {
    // On release keep the last heading and stride through the kick, even if a movement key is down.
    if (command.shoot) steerShot(player, command, inputLength);
    moving = !!player.shotAim?.advancing;
    dirX = moving ? player.facingX : 0;
    dirZ = moving ? player.facingZ : 0;
  } else if (moving && allowed) {
    player.facingX = command.moveX / inputLength;
    player.facingZ = command.moveZ / inputLength;
  }
  return { moving, dirX, dirZ };
}

export function moveNormally(player: PlayerMotion, command: PlayerCommand, moving: boolean, dirX: number, dirZ: number): void {
  const carrying = player.carriedBallId !== null;
  const charging = carrying && (command.shoot || player.shotAim !== null);
  const canSprint = player.stumble === 0 && player.recovery === 0;
  const sprinting = moving && command.sprint && canSprint && player.stamina > 0 && !player.sprintLocked;

  let speed = player.role === 'keeper' ? KEEPER.speed : sprinting ? player.stats.sprintSpeed : player.stats.runSpeed;
  if (player.effects.speedBurst > 0) speed *= POWERS.speedBurstFactor;
  if (player.effects.slow > 0) speed *= CURSE.slowFactor;
  if (charging) speed *= PLAYER.chargeSpeedFactor;
  if (player.stumble > 0) speed *= COMBAT.stumbleSpeedFactor;
  if (player.recovery > 0) speed *= COMBAT.recoverySpeedFactor;
  accelerate(player, dirX * speed, dirZ * speed);

  if (sprinting && player.effects.infiniteStamina === 0) {
    player.stamina = Math.max(0, player.stamina - PLAYER.sprintDrainPerSecond * TICK_SECONDS);
    if (player.stamina === 0) player.sprintLocked = true;
  } else {
    player.stamina = Math.min(player.stats.staminaMax, player.stamina + player.stats.staminaRegen * TICK_SECONDS);
    if (player.sprintLocked && player.stamina >= PLAYER.sprintResumeStamina) player.sprintLocked = false;
  }
}

function accelerate(player: PlayerMotion, targetVx: number, targetVz: number): void {
  const dx = targetVx - player.vx;
  const dz = targetVz - player.vz;
  const gap = Math.hypot(dx, dz);
  const grip = player.effects.slippery > 0 ? CURSE.slipperyAccelerationFactor : 1;
  const maxChange = player.stats.acceleration * grip * TICK_SECONDS;
  if (gap <= maxChange) {
    player.vx = targetVx;
    player.vz = targetVz;
  } else {
    player.vx += (dx / gap) * maxChange;
    player.vz += (dz / gap) * maxChange;
  }
  player.x += player.vx * TICK_SECONDS;
  player.z += player.vz * TICK_SECONDS;
}

export function clampToPitch(player: PlayerMotion, arena: ArenaConfig): void {
  let minX = -(arena.halfWidth - PLAYER.radius);
  let maxX = -minX;
  let minZ = -(arena.halfLength - PLAYER.radius);
  let maxZ = -minZ;

  if (player.role === 'keeper') {
    const sign = attackSign(player.team);
    const goalLineZ = -sign * (arena.halfLength - PLAYER.radius);
    const innerZ = -sign * (arena.halfLength - KEEPER.areaDepth);
    minZ = Math.min(goalLineZ, innerZ);
    maxZ = Math.max(goalLineZ, innerZ);
    maxX = KEEPER.areaHalfWidth - PLAYER.radius;
    minX = -maxX;
  }

  if (player.x < minX || player.x > maxX) {
    player.x = clamp(player.x, minX, maxX);
    player.vx = 0;
  }
  if (player.z < minZ || player.z > maxZ) {
    player.z = clamp(player.z, minZ, maxZ);
    player.vz = 0;
  }
}
