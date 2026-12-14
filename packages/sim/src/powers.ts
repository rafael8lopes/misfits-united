import { CURSE_EFFECT_IDS, CURSES, findPowerUp, findSignature, POWER_UPS, type PickupSettings, type SignatureDef } from '@spf/content';
import type { Box } from './arena';
import { absorbWithShield, canReachBall, damage, isProtectedKeeper, kickBall, knockDown, startAction, type CombatContext } from './combat';
import { clamp, rotate } from './math';
import { CURSE, KEEPER, PLAYER, POWERS, TICK_SECONDS, ticksOf } from './tuning';
import type { Rng } from './rng';
import type { PickupKind, PlayerState, PowerWorld, Wall } from './types';

/** Counts every timed effect down by one tick. */
export function tickEffects(player: PlayerState): void {
  const effects = player.effects;
  for (const id of Object.keys(effects) as (keyof typeof effects)[]) {
    if (effects[id] > 0) effects[id]--;
  }
}

/** Applies the held orb power-up. Returns false when there is nothing to use. */
export function usePowerUp(ctx: CombatContext, player: PlayerState): boolean {
  if (player.orb === null) return false;
  const powerUp = findPowerUp(player.orb);
  player.orb = null;
  if (!powerUp) return false;

  player.effects[powerUp.effect] = ticksOf(powerUp.seconds);
  ctx.events.push({ type: 'powerUp', playerId: player.id, powerUp: powerUp.id });
  return true;
}

/** Fires the signature power. Returns false, and keeps the charge, when it cannot be used right now. */
export function useSignature(ctx: CombatContext, player: PlayerState): boolean {
  if (!player.star || player.signatureId === null) return false;
  if (player.down > 0 || player.actionTicks > 0 || player.recovery > 0) return false;
  const signature = findSignature(player.signatureId);
  if (!signature || !fire(ctx, player, signature)) return false;

  player.star = false;
  ctx.events.push({ type: 'signature', playerId: player.id, signature: signature.id });
  return true;
}

function fire(ctx: CombatContext, player: PlayerState, signature: SignatureDef): boolean {
  switch (signature.kind) {
    case 'lightningDash':
      startAction(ctx, player, 'lightning', player.facingX, player.facingZ, {
        ticks: ticksOf(signature.seconds),
        speed: signature.speed,
      });
      return true;

    case 'quakeStomp':
      for (const other of ctx.players) {
        if (other.team === player.team || other.down > 0 || isProtectedKeeper(other)) continue;
        if (Math.hypot(other.x - player.x, other.z - player.z) > signature.radius) continue;
        if (absorbWithShield(other)) continue;
        damage(other, signature.damage);
        knockDown(ctx, other);
      }
      player.recovery = POWERS.stompRecoveryTicks;
      return true;

    case 'meteorShot': {
      const ballId = player.carriedBallId;
      if (ballId === null || player.effects.mute > 0) return false;
      kickBall(ctx, player, ballId, signature.speed, POWERS.meteorLoft, 'shot');
      ctx.world.meteors.push({
        ballId,
        team: player.team,
        ticksLeft: POWERS.meteorTicks,
        knockdownTicks: ticksOf(signature.knockdownSeconds),
      });
      return true;
    }

    case 'mirrorImages':
      for (let i = 0; i < signature.count; i++) {
        const offset = signature.count === 1 ? 0 : (i / (signature.count - 1) - 0.5) * 2 * POWERS.decoySpreadRadians;
        const dir = rotate(player.facingX, player.facingZ, offset);
        ctx.world.decoys.push({
          id: ctx.world.nextId++,
          team: player.team,
          x: player.x,
          z: player.z,
          vx: dir.x * signature.speed,
          vz: dir.z * signature.speed,
          ticksLeft: ticksOf(signature.seconds),
        });
      }
      return true;

    case 'iceWall': {
      const alongX = Math.abs(player.facingZ) >= Math.abs(player.facingX);
      const halfX = (alongX ? signature.width : signature.thickness) / 2;
      const halfZ = (alongX ? signature.thickness : signature.width) / 2;
      const x = clamp(player.x + player.facingX * signature.distance, -(ctx.arena.halfWidth - halfX), ctx.arena.halfWidth - halfX);
      const z = clamp(player.z + player.facingZ * signature.distance, -(ctx.arena.halfLength - halfZ - 1), ctx.arena.halfLength - halfZ - 1);
      ctx.world.walls.push({
        id: ctx.world.nextId++,
        minX: x - halfX,
        maxX: x + halfX,
        minZ: z - halfZ,
        maxZ: z + halfZ,
        height: signature.height,
        ticksLeft: ticksOf(signature.seconds),
      });
      ctx.physics.setObstacles(wallBoxes(ctx.world));
      return true;
    }
  }
}

/** A shot taken under Double ball sends a second live ball off at an angle. */
export function afterShot(ctx: CombatContext, player: PlayerState, ballId: number): void {
  if (player.effects.doubleBall === 0) return;
  const ball = ctx.physics.getBall(ballId);
  if (!ball) return;
  player.effects.doubleBall = 0;

  const spread = rotate(ball.vx, ball.vz, POWERS.doubleBallSpread);
  const spareId = ctx.physics.addBall(ball.x, ball.y, ball.z);
  ctx.physics.getBall(spareId)!.releasedBy = player.id;
  ctx.physics.setBall(spareId, [ball.x, ball.y, ball.z], [spread.x, ball.vy, spread.z]);
  ctx.world.spares.push({ ballId: spareId, ticksLeft: POWERS.spareBallTicks });
}

export function wallBoxes(world: PowerWorld): Box[] {
  return world.walls.map((wall) => ({
    minX: wall.minX,
    maxX: wall.maxX,
    minY: 0,
    maxY: wall.height,
    minZ: wall.minZ,
    maxZ: wall.maxZ,
  }));
}

/** Moves a player out of any ice wall they overlap. */
export function pushOutOfWalls(world: PowerWorld, player: PlayerState): void {
  for (const wall of world.walls) {
    const nearestX = clamp(player.x, wall.minX, wall.maxX);
    const nearestZ = clamp(player.z, wall.minZ, wall.maxZ);
    const dx = player.x - nearestX;
    const dz = player.z - nearestZ;
    const dist = Math.hypot(dx, dz);
    if (dist >= PLAYER.radius) continue;

    if (dist > 1e-6) {
      const push = PLAYER.radius - dist;
      player.x += (dx / dist) * push;
      player.z += (dz / dist) * push;
    } else {
      pushOutOfCentre(wall, player);
    }
  }
}

/** The player's centre is inside the wall: leave through the nearest face. */
function pushOutOfCentre(wall: Wall, player: PlayerState): void {
  const exits: [number, number, number][] = [
    [player.x - wall.minX, wall.minX - PLAYER.radius, player.z],
    [wall.maxX - player.x, wall.maxX + PLAYER.radius, player.z],
    [player.z - wall.minZ, player.x, wall.minZ - PLAYER.radius],
    [wall.maxZ - player.z, player.x, wall.maxZ + PLAYER.radius],
  ];
  let best = exits[0] as [number, number, number];
  for (const exit of exits) if (exit[0] < best[0]) best = exit;
  [, player.x, player.z] = best;
}

/** Advances spawns, pickups, walls, decoys, spare balls and meteors by one tick. Runs while the ball is in play. */
export function stepPowers(ctx: CombatContext, settings: PickupSettings): void {
  const world = ctx.world;

  if (--world.orbTicks <= 0) {
    spawnPickup(ctx, 'orb', settings);
    world.orbTicks = ticksOf(settings.orbIntervalSeconds);
  }
  if (--world.starTicks <= 0) {
    spawnPickup(ctx, 'star', settings);
    world.starTicks = ticksOf(settings.starIntervalSeconds);
  }

  if (--world.curseTicks <= 0) {
    if (world.pickups.filter((pickup) => pickup.kind === 'curse').length < 4) {
      spawnPickup(ctx, 'curse', settings);
    }
    world.curseTicks = ticksOf(settings.curseIntervalSeconds);
  }

  claimPickups(ctx);
  meltWalls(ctx);
  moveDecoys(ctx);
  expireSpares(ctx);
  stepMeteors(ctx);
  world.releases = world.releases.filter((release) => --release.ticksLeft > 0);
}

function spawnPickup(ctx: CombatContext, kind: PickupKind, settings: PickupSettings): void {
  const { arena, rng, world } = ctx;
  const x = (rng.next() * 2 - 1) * (arena.halfWidth - POWERS.pickupBoardMargin);
  const z = (rng.next() * 2 - 1) * (arena.halfLength - KEEPER.areaDepth - POWERS.pickupAreaMargin);
  world.pickups.push({ id: world.nextId++, kind, x, z, ticksLeft: ticksOf(settings.expirySeconds) });
  ctx.events.push({ type: 'pickupSpawn', kind });
}

function claimPickups(ctx: CombatContext): void {
  const world = ctx.world;
  world.pickups = world.pickups.filter((pickup) => {
    if (--pickup.ticksLeft <= 0) return false;

    const taker = ctx.players.find(
      (p) =>
        p.role === 'outfield' &&
        p.down === 0 &&
        Math.hypot(p.x - pickup.x, p.z - pickup.z) <= POWERS.pickupRadius &&
        (pickup.kind !== 'star' || (p.signatureId !== null && !p.star)),
    );
    if (!taker) return true;

    let powerUp: string | null = null;
    if (pickup.kind === 'curse') {
      applyCurse(ctx, taker);
    } else if (pickup.kind === 'orb') {
      const pool = POWER_UPS.filter((candidate) => candidate.enabled);
      powerUp = pool[Math.floor(ctx.rng.next() * pool.length)]?.id ?? null;
      taker.orb = powerUp;
    } else {
      taker.star = true;
    }
    ctx.events.push({ type: 'pickupTaken', playerId: taker.id, kind: pickup.kind, powerUp });
    return false;
  });
}

/** Seeded random wait before the next bout of throwing up. */
export function nextRetchWait(rng: Rng): number {
  return CURSE.retchWaitMinTicks + Math.floor(rng.next() * (CURSE.retchWaitMaxTicks - CURSE.retchWaitMinTicks + 1));
}

/** Puts a random enabled curse on a player, replacing any curse they already had. */
function applyCurse(ctx: CombatContext, player: PlayerState): void {
  const pool = CURSES.filter((candidate) => candidate.enabled);
  const curse = pool[Math.floor(ctx.rng.next() * pool.length)];
  if (!curse) return;

  for (const effect of CURSE_EFFECT_IDS) player.effects[effect] = 0;
  player.effects[curse.effect] = ticksOf(curse.seconds);
  if (curse.effect === 'vomit') {
    player.retch = 0;
    player.retchWait = nextRetchWait(ctx.rng);
  }
  ctx.events.push({ type: 'cursed', playerId: player.id, curse: curse.effect });
}

function meltWalls(ctx: CombatContext): void {
  const before = ctx.world.walls.length;
  ctx.world.walls = ctx.world.walls.filter((wall) => --wall.ticksLeft > 0);
  if (ctx.world.walls.length !== before) ctx.physics.setObstacles(wallBoxes(ctx.world));
}

function moveDecoys(ctx: CombatContext): void {
  const { arena } = ctx;
  ctx.world.decoys = ctx.world.decoys.filter((decoy) => {
    if (--decoy.ticksLeft <= 0) return false;
    decoy.x = clamp(decoy.x + decoy.vx * TICK_SECONDS, -(arena.halfWidth - PLAYER.radius), arena.halfWidth - PLAYER.radius);
    decoy.z = clamp(decoy.z + decoy.vz * TICK_SECONDS, -(arena.halfLength - PLAYER.radius), arena.halfLength - PLAYER.radius);

    const touched = ctx.players.some(
      (p) => p.team !== decoy.team && p.down === 0 && Math.hypot(p.x - decoy.x, p.z - decoy.z) <= POWERS.decoyRadius + PLAYER.radius,
    );
    return !touched;
  });
}

function expireSpares(ctx: CombatContext): void {
  ctx.world.spares = ctx.world.spares.filter((spare) => {
    if (--spare.ticksLeft > 0) return true;
    // Never remove the last ball.
    if (ctx.physics.balls.length > 1) {
      for (const p of ctx.players) if (p.carriedBallId === spare.ballId) p.carriedBallId = null;
      ctx.physics.removeBall(spare.ballId);
    }
    return false;
  });
}

function stepMeteors(ctx: CombatContext): void {
  ctx.world.meteors = ctx.world.meteors.filter((meteor) => {
    if (--meteor.ticksLeft <= 0) return false;
    const ball = ctx.physics.getBall(meteor.ballId);
    if (!ball || ctx.players.some((p) => p.carriedBallId === meteor.ballId)) return false;

    let hit = false;
    for (const p of ctx.players) {
      if (p.team === meteor.team || p.down > 0 || !canReachBall(p, ball)) continue;

      hit = true;
      if (!absorbWithShield(p)) knockDown(ctx, p, meteor.knockdownTicks);
    }
    return !hit;
  });
}

/** Cleans up everything the powers put on the pitch. Used after a goal. */
export function clearPlay(ctx: Pick<CombatContext, 'world' | 'physics'>): void {
  const world = ctx.world;
  world.walls = [];
  world.decoys = [];
  world.meteors = [];
  world.spares = [];
  world.releases = [];
  ctx.physics.setObstacles([]);
}
