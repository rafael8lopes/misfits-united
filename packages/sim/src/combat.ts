import type { PhysicsWorld } from './physics/world';
import type { Rng } from './rng';
import { ACTIONS, COMBAT, PLAYER, TACKLE_BALL_TOUCH_RADIUS, type ActionKind } from './tuning';
import type { PlayerState, SimEvent } from './types';

export interface CombatContext {
  readonly players: readonly PlayerState[];
  readonly physics: PhysicsWorld;
  readonly rng: Rng;
  readonly events: SimEvent[];
}

export function canAfford(player: PlayerState, kind: ActionKind): boolean {
  return player.stamina >= ACTIONS[kind].stamina;
}

/** Starts a tackle or trick. The caller has already checked the player is free to act. */
export function startAction(
  ctx: CombatContext,
  player: PlayerState,
  kind: ActionKind,
  dirX: number,
  dirZ: number,
): void {
  const spec = ACTIONS[kind];
  player.stamina -= spec.stamina;
  player.action = kind;
  player.actionTicks = spec.ticks;
  player.actionDirX = dirX;
  player.actionDirZ = dirZ;
  player.shootCharge = 0;
  if (spec.immunity > 0) player.immunity = spec.immunity;
  if (kind === 'spin') {
    player.facingX = -player.facingX;
    player.facingZ = -player.facingZ;
  }
  if (kind === 'dash' || kind === 'spin') ctx.events.push({ type: 'trick', playerId: player.id, kind });
}

export function giveBall(ctx: CombatContext, player: PlayerState, ballId: number): void {
  for (const other of ctx.players) {
    if (other.carriedBallId === ballId) other.carriedBallId = null;
  }
  player.carriedBallId = ballId;
}

/** Lets go of the carried ball so it rolls loose and playable. */
export function dropBall(ctx: CombatContext, player: PlayerState): void {
  const ballId = player.carriedBallId;
  if (ballId === null) return;
  const ball = ctx.physics.getBall(ballId);
  if (ball) {
    ctx.physics.setBall(ballId, [ball.x, ball.y, ball.z], [player.facingX * 2, 2, player.facingZ * 2]);
  }
  player.carriedBallId = null;
}

export function knockDown(ctx: CombatContext, player: PlayerState): void {
  if (player.down > 0) return;
  dropBall(ctx, player);
  player.down = COMBAT.knockdownTicks;
  player.action = 'none';
  player.actionTicks = 0;
  player.recovery = 0;
  player.stumble = 0;
  player.shootCharge = 0;
  player.calling = false;
  player.vx = 0;
  player.vz = 0;
  ctx.events.push({ type: 'knockdown', playerId: player.id });
}

/**
 * Checks what a tackle or shoulder charge touches this tick. The ball is tested first: reaching it steals it
 * with no damage. Otherwise a body contact hurts both players and the weaker side goes down.
 * Returns true when the action hit something and should end.
 */
export function resolveContact(ctx: CombatContext, tackler: PlayerState, kind: ActionKind): boolean {
  const spec = ACTIONS[kind];
  const tipX = tackler.x + tackler.facingX * spec.reach;
  const tipZ = tackler.z + tackler.facingZ * spec.reach;

  if (kind !== 'shoulder') {
    for (const ball of ctx.physics.balls) {
      if (ball.y > PLAYER.pickupMaxBallHeight) continue;
      const owner = ctx.players.find((p) => p.carriedBallId === ball.id);
      if (owner && (owner.team === tackler.team || owner.immunity > 0 || owner.down > 0)) continue;
      if (Math.hypot(ball.x - tipX, ball.z - tipZ) > TACKLE_BALL_TOUCH_RADIUS) continue;

      giveBall(ctx, tackler, ball.id);
      ctx.events.push({ type: 'steal', playerId: tackler.id, fromId: owner?.id ?? null });
      return true;
    }
  }

  for (const target of ctx.players) {
    if (target.team === tackler.team || target.down > 0 || target.immunity > 0) continue;
    if (Math.hypot(target.x - tipX, target.z - tipZ) > PLAYER.radius + 0.25) continue;

    bodyHit(ctx, tackler, target, kind);
    return true;
  }
  return false;
}

function bodyHit(ctx: CombatContext, tackler: PlayerState, target: PlayerState, kind: ActionKind): void {
  const spec = ACTIONS[kind];
  tackler.health -= spec.damage;
  target.health -= spec.damage;

  const attack = COMBAT.strength + spec.strengthBonus + ctx.rng.next() * COMBAT.rollRange;
  const defence = COMBAT.strength + ctx.rng.next() * COMBAT.rollRange;
  const loser = attack >= defence ? target : tackler;
  const winner = loser === target ? tackler : target;

  knockDown(ctx, loser);
  if (winner.health <= 0) {
    knockDown(ctx, winner);
  } else {
    winner.stumble = COMBAT.stumbleTicks;
  }
  ctx.events.push({ type: 'tackle', tacklerId: tackler.id, targetId: target.id, loserId: loser.id });
}
