import type { ArenaConfig } from './arena';
import type { TeamId } from './formation';
import { clamp } from './math';
import type { PhysicsWorld } from './physics/world';
import type { Rng } from './rng';
import { cancelShot } from './shot-aim';
import { ACTIONS, BALL, COMBAT, CURSE, KEEPER, KICK, PASS, PLAYER, POWERS, TACKLE_BALL_TOUCH_RADIUS, type ActionKind, type ActionSpec } from './tuning';
import type { KickKind, PlayerState, PowerWorld, SimEvent } from './types';

export interface CombatContext {
  readonly arena: ArenaConfig;
  readonly players: readonly PlayerState[];
  readonly physics: PhysicsWorld;
  readonly rng: Rng;
  readonly events: SimEvent[];
  readonly world: PowerWorld;
}

/** A tackle, recovery or knockdown locks out new actions. */
export function canAct(player: PlayerState): boolean {
  return player.down === 0 && player.actionTicks === 0 && player.recovery === 0;
}

/** A keeper with the ball in hand cannot be tackled, robbed or knocked down by anyone. */
export function isProtectedKeeper(player: PlayerState): boolean {
  return player.role === 'keeper' && player.carriedBallId !== null;
}

/** Whether a loose ball is close and low enough for this player to take. Keepers reach further and higher. */
export function canReachBall(player: PlayerState, ball: { readonly x: number; readonly y: number; readonly z: number }): boolean {
  const keeper = player.role === 'keeper';
  const reach = keeper ? KEEPER.pickupReach : PLAYER.pickupReach;
  const maxHeight = keeper ? KEEPER.pickupMaxBallHeight : PLAYER.pickupMaxBallHeight;
  return ball.y <= maxHeight && Math.hypot(ball.x - player.x, ball.z - player.z) <= reach;
}

/** True while a keeper's fresh release is out of reach of this player's team. */
export function isGuardedFrom(ctx: Pick<CombatContext, 'world'>, ballId: number, team: TeamId): boolean {
  return ctx.world.releases.some((release) => release.ballId === ballId && release.team !== team);
}

/** Starts a tackle or dash in the direction the player is facing. */
export function startAction(
  player: PlayerState,
  kind: ActionKind,
  motion: Pick<ActionSpec, 'ticks' | 'speed'> = ACTIONS[kind],
): void {
  const spec = ACTIONS[kind];
  if (player.effects.infiniteStamina === 0) {
    if (player.stamina < spec.stamina) return;
    player.stamina -= spec.stamina;
  }
  player.action = kind;
  player.actionTicks = motion.ticks;
  player.actionSpeed = motion.speed;
  player.actionDirX = player.facingX;
  player.actionDirZ = player.facingZ;
  cancelShot(player);
  if (spec.immunity > 0) player.immunity = spec.immunity;
}

export function giveBall(ctx: CombatContext, player: PlayerState, ballId: number): void {
  for (const other of ctx.players) {
    if (other.carriedBallId === ballId) {
      other.carriedBallId = null;
      cancelShot(other);
    }
  }
  player.carriedBallId = ballId;
}

/** Lets go of the carried ball so it rolls loose and playable. */
function dropBall(ctx: CombatContext, player: PlayerState): void {
  const ballId = player.carriedBallId;
  if (ballId === null) return;
  const ball = ctx.physics.getBall(ballId);
  if (ball) {
    ball.releasedBy = player.id;
    ctx.physics.setBall(ballId, [ball.x, ball.y, ball.z], [player.facingX * 2, 2, player.facingZ * 2]);
  }
  player.carriedBallId = null;
}

/** Takes health off a player. Damage reveals an invisible player (A15). */
export function damage(player: PlayerState, amount: number): void {
  player.health -= amount;
  if (amount > 0) player.effects.invisible = 0;
}

/** Spends a shield on an incoming hit. Returns true when the hit was absorbed. */
export function absorbWithShield(player: PlayerState): boolean {
  if (player.effects.shield === 0) return false;
  player.effects.shield = 0;
  return true;
}

/** Floors a player for `ticks`, or for a seeded random time in the tackle range when not given. */
export function knockDown(ctx: CombatContext, player: PlayerState, ticks?: number): void {
  if (player.down > 0) return;
  dropBall(ctx, player);
  player.effects.invisible = 0;
  player.down = player.downTicks = ticks ?? ctx.rng.int(COMBAT.knockdownMinTicks, COMBAT.knockdownMaxTicks);
  player.action = 'none';
  player.actionTicks = 0;
  player.recovery = 0;
  player.whiffTicks = 0;
  player.stumble = 0;
  cancelShot(player);
  player.calling = false;
  player.vx = 0;
  player.vz = 0;
  ctx.events.push({ type: 'knockdown', playerId: player.id });
}

/**
 * Reaching the ball or an unshielded idle carrier steals the ball without damage.
 * Other body contacts can hurt both players and knock down the weaker side.
 * Returns true when the action hit something and should end.
 */
export function resolveContact(ctx: CombatContext, tackler: PlayerState, kind: ActionKind): boolean {
  const spec = ACTIONS[kind];
  const tipX = tackler.x + tackler.facingX * spec.reach;
  const tipZ = tackler.z + tackler.facingZ * spec.reach;
  const touchesBody = (player: PlayerState) => Math.hypot(player.x - tipX, player.z - tipZ) <= PLAYER.radius + 0.25;

  for (const ball of ctx.physics.balls) {
    if (ball.y > PLAYER.pickupMaxBallHeight || isGuardedFrom(ctx, ball.id, tackler.team)) continue;
    const owner = ctx.players.find((p) => p.carriedBallId === ball.id);
    if (owner && !canTackle(tackler, owner)) continue;
    const touchesBall = Math.hypot(ball.x - tipX, ball.z - tipZ) <= TACKLE_BALL_TOUCH_RADIUS;
    const touchesIdleCarrier = owner && owner.idleTicks >= COMBAT.idleStealTicks && owner.effects.shield === 0 && touchesBody(owner);
    if (!touchesBall && !touchesIdleCarrier) continue;

    giveBall(ctx, tackler, ball.id);
    ctx.events.push({ type: 'steal', playerId: tackler.id, fromId: owner?.id ?? null });
    return true;
  }

  for (const target of ctx.players) {
    if (!canTackle(tackler, target)) continue;
    if (!touchesBody(target)) continue;

    bodyHit(ctx, tackler, target, kind);
    return true;
  }
  return false;
}

function canTackle(tackler: PlayerState, target: PlayerState): boolean {
  return target.team !== tackler.team && target.down === 0 && target.immunity === 0 && !isProtectedKeeper(target);
}

/** A shrunk player is light, so they lose body contacts more often. */
function strengthOf(player: PlayerState): number {
  return player.effects.tiny > 0 ? player.stats.strength * CURSE.tinyStrengthFactor : player.stats.strength;
}

function bodyHit(ctx: CombatContext, tackler: PlayerState, target: PlayerState, kind: ActionKind): void {
  const spec = ACTIONS[kind];

  if (absorbWithShield(target)) {
    tackler.stumble = POWERS.shieldStumbleTicks;
    ctx.events.push({ type: 'tackle', tacklerId: tackler.id, targetId: target.id, loserId: tackler.id });
    return;
  }

  damage(tackler, spec.damage);
  damage(target, spec.damage);

  const attack = strengthOf(tackler) + spec.strengthBonus + ctx.rng.next() * COMBAT.rollRange;
  const defence = strengthOf(target) + ctx.rng.next() * COMBAT.rollRange;
  const loser = attack >= defence ? target : tackler;
  const winner = loser === target ? tackler : target;

  if (kind !== 'standing' || loser === tackler || loser.health <= 0) knockDown(ctx, loser);
  if (winner.health <= 0) {
    knockDown(ctx, winner);
  } else if (kind !== 'standing' || winner === tackler) {
    winner.stumble = COMBAT.stumbleTicks;
  }
  ctx.events.push({ type: 'tackle', tacklerId: tackler.id, targetId: target.id, loserId: loser.id });
}

/** Both the simulation and the drawn pose use this offset at the boards. */
export function carriedBallPosition(player: Pick<PlayerState, 'x' | 'z' | 'facingX' | 'facingZ'>, arena: ArenaConfig) {
  const limitX = arena.halfWidth - BALL.radius;
  const limitZ = arena.halfLength - BALL.radius;
  const x = clamp(player.x + player.facingX * PLAYER.carryDistance, -limitX, limitX);
  const z = clamp(player.z + player.facingZ * PLAYER.carryDistance, -limitZ, limitZ);
  return { x, y: BALL.radius, z };
}

export function carryBall(ctx: CombatContext, player: PlayerState): void {
  if (player.carriedBallId === null) return;
  const { x, z } = carriedBallPosition(player, ctx.arena);
  ctx.physics.setBall(player.carriedBallId, [x, BALL.radius, z], [player.vx, 0, player.vz]);
}

/** Prefer the best-aligned teammate, with a small bias toward nearby receivers. */
export function passBall(ctx: CombatContext, player: PlayerState, ballId: number): void {
  let target: PlayerState | undefined;
  let best = -Infinity;
  for (const mate of ctx.players) {
    if (mate === player || mate.team !== player.team || mate.down > 0 || mate.carriedBallId !== null) continue;
    const dx = mate.x - player.x;
    const dz = mate.z - player.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= PLAYER.carryDistance) continue;
    const alignment = (dx * player.facingX + dz * player.facingZ) / distance;
    const score = alignment - distance * 0.002;
    if (alignment >= PASS.minAlignment && score > best) {
      best = score;
      target = mate;
    }
  }
  if (!target) return kickBall(ctx, player, ballId, KICK.passSpeed, KICK.passLoft, 'pass');

  const dx = target.x - player.x;
  const dz = target.z - player.z;
  const distance = Math.hypot(dx, dz);
  player.facingX = dx / distance;
  player.facingZ = dz / distance;
  const blocked = ctx.players.some((other) => {
    if (other.team === player.team || other.down > 0 || other.carriedBallId !== null) return false;
    const x = other.x - player.x;
    const z = other.z - player.z;
    const along = x * player.facingX + z * player.facingZ;
    const across = Math.abs(x * player.facingZ - z * player.facingX);
    return along > PLAYER.carryDistance && along < distance && across <= (other.role === 'keeper' ? KEEPER.pickupReach : PLAYER.pickupReach);
  });

  const range = distance - PLAYER.carryDistance;
  if (!blocked) {
    const speed = Math.max(KICK.passSpeed, Math.sqrt(2 * BALL.rollingDeceleration * range + 16));
    return kickBall(ctx, player, ballId, speed, KICK.passLoft, 'pass');
  }

  // Choose a flight time, then solve for the launch velocity that lands at the receiver.
  const time = clamp(range / KICK.passSpeed, PASS.minFlightSeconds, PASS.maxFlightSeconds);
  const drag = -Math.log(BALL.airKeepPerSecond);
  const speed = (range * drag) / (1 - Math.exp(-drag * time));
  kickBall(ctx, player, ballId, speed, (BALL.gravity * time) / (2 * speed), 'lob');
}

/** Kicks the carried ball along the player's facing direction. */
export function kickBall(
  ctx: CombatContext,
  player: PlayerState,
  ballId: number,
  speed: number,
  loft: number,
  kind: KickKind,
): void {
  carryBall(ctx, player);
  const ball = ctx.physics.getBall(ballId);
  if (!ball) return;
  ball.releasedBy = player.id;
  ctx.physics.setBall(ballId, [ball.x, ball.y, ball.z], [player.facingX * speed, speed * loft, player.facingZ * speed]);
  player.carriedBallId = null;
  if (player.role === 'keeper') ctx.world.releases.push({ ballId, team: player.team, ticksLeft: KEEPER.releaseGraceTicks });
  cancelShot(player);
  player.kickLockout = PLAYER.kickLockoutTicks;
  ctx.events.push({ type: 'kick', playerId: player.id, kind, speed });
}
