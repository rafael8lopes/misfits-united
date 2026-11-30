import { DEFAULT_ARENA, goalScoredBy, type ArenaConfig } from './arena';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import { CustomPhysicsWorld } from './physics/custom-world';
import type { PhysicsSnapshot, PhysicsWorld } from './physics/world';
import { Rng } from './rng';
import { BALL, KICK, PLAYER, TICK_SECONDS } from './tuning';

export type TeamId = 0 | 1;

export interface PlayerState {
  readonly id: number;
  readonly team: TeamId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Unit vector the player faces and kicks along. */
  facingX: number;
  facingZ: number;
  stamina: number;
  sprintLocked: boolean;
  /** Ticks the shoot button has been held while carrying the ball. */
  shootCharge: number;
  passHeld: boolean;
  shootHeld: boolean;
  /** Ticks until this player can pick up a ball again after kicking one. */
  kickLockout: number;
  carriedBallId: number | null;
}

export type SimEvent =
  | { readonly type: 'goal'; readonly team: TeamId; readonly tick: number }
  | { readonly type: 'kick'; readonly playerId: number; readonly kind: 'pass' | 'shot'; readonly speed: number };

export interface PlayerSpawn {
  readonly team: TeamId;
  readonly x: number;
  readonly z: number;
}

export interface SimulationOptions {
  readonly seed: number;
  readonly arena?: ArenaConfig;
  readonly players?: readonly PlayerSpawn[];
  readonly physics?: PhysicsWorld;
}

export interface MatchSnapshot {
  readonly tick: number;
  readonly rng: number;
  readonly score: readonly [number, number];
  readonly physics: PhysicsSnapshot;
  readonly players: readonly PlayerState[];
}

const DEFAULT_SPAWNS: readonly PlayerSpawn[] = [{ team: 0, x: 0, z: -6 }];

export class Simulation {
  readonly arena: ArenaConfig;
  private readonly physics: PhysicsWorld;
  private readonly rng: Rng;
  private readonly spawns: readonly PlayerSpawn[];
  private playerList: PlayerState[];
  private tickCount = 0;
  private score: [number, number] = [0, 0];

  constructor(options: SimulationOptions) {
    this.arena = options.arena ?? DEFAULT_ARENA;
    this.physics = options.physics ?? new CustomPhysicsWorld(this.arena);
    this.rng = new Rng(options.seed);
    this.spawns = options.players ?? DEFAULT_SPAWNS;
    this.playerList = this.spawns.map((spawn, id) => createPlayer(id, spawn));
    this.physics.addBall(0, BALL.radius, 0);
  }

  get tick(): number {
    return this.tickCount;
  }

  get players(): readonly PlayerState[] {
    return this.playerList;
  }

  get balls(): PhysicsWorld['balls'] {
    return this.physics.balls;
  }

  get goals(): readonly [number, number] {
    return this.score;
  }

  /** Advances one fixed tick. `commands[i]` drives `players[i]`; a missing command means no input. */
  step(commands: readonly PlayerCommand[]): SimEvent[] {
    const events: SimEvent[] = [];

    this.playerList.forEach((player, index) => {
      this.updatePlayer(player, commands[index] ?? NEUTRAL_COMMAND, events);
    });

    this.physics.step(TICK_SECONDS);
    this.resolvePickups();
    for (const player of this.playerList) this.carryBall(player);
    this.resolveGoals(events);

    this.tickCount++;
    return events;
  }

  snapshot(): MatchSnapshot {
    return {
      tick: this.tickCount,
      rng: this.rng.getState(),
      score: [this.score[0], this.score[1]],
      physics: this.physics.snapshot(),
      players: this.playerList.map((player) => ({ ...player })),
    };
  }

  restore(snapshot: MatchSnapshot): void {
    this.tickCount = snapshot.tick;
    this.rng.setState(snapshot.rng);
    this.score = [snapshot.score[0], snapshot.score[1]];
    this.physics.restore(snapshot.physics);
    this.playerList = snapshot.players.map((player) => ({ ...player }));
  }

  private updatePlayer(player: PlayerState, command: PlayerCommand, events: SimEvent[]): void {
    if (player.kickLockout > 0) player.kickLockout--;

    const inputLength = Math.hypot(command.moveX, command.moveZ);
    const moving = inputLength > 0.01;
    const dirX = moving ? command.moveX / Math.max(1, inputLength) : 0;
    const dirZ = moving ? command.moveZ / Math.max(1, inputLength) : 0;
    if (moving) {
      player.facingX = command.moveX / inputLength;
      player.facingZ = command.moveZ / inputLength;
    }

    const charging = player.carriedBallId !== null && command.shoot;
    const sprinting = moving && command.sprint && player.stamina > 0 && !player.sprintLocked;

    let speed = sprinting ? PLAYER.sprintSpeed : PLAYER.runSpeed;
    if (charging) speed *= PLAYER.chargeSpeedFactor;
    this.accelerate(player, dirX * speed, dirZ * speed);
    this.clampToPitch(player);

    if (sprinting) {
      player.stamina = Math.max(0, player.stamina - PLAYER.sprintDrainPerSecond * TICK_SECONDS);
      if (player.stamina === 0) player.sprintLocked = true;
    } else {
      player.stamina = Math.min(PLAYER.staminaMax, player.stamina + PLAYER.regenPerSecond * TICK_SECONDS);
      if (player.sprintLocked && player.stamina >= PLAYER.sprintResumeStamina) player.sprintLocked = false;
    }

    const ballId = player.carriedBallId;
    if (ballId !== null) {
      if (command.pass && !player.passHeld) {
        this.kick(player, ballId, KICK.passSpeed, KICK.passLoft, 'pass', events);
        player.shootCharge = 0;
      } else if (command.shoot) {
        player.shootCharge = Math.min(KICK.fullChargeTicks, player.shootCharge + 1);
      } else if (player.shootHeld && player.shootCharge > 0) {
        const power = player.shootCharge / KICK.fullChargeTicks;
        const shotSpeed = KICK.shotMinSpeed + (KICK.shotMaxSpeed - KICK.shotMinSpeed) * power;
        const loft = KICK.shotMinLoft + (KICK.shotMaxLoft - KICK.shotMinLoft) * power;
        this.kick(player, ballId, shotSpeed, loft, 'shot', events);
        player.shootCharge = 0;
      }
    } else {
      player.shootCharge = 0;
    }

    player.passHeld = command.pass;
    player.shootHeld = command.shoot;
  }

  private accelerate(player: PlayerState, targetVx: number, targetVz: number): void {
    const dx = targetVx - player.vx;
    const dz = targetVz - player.vz;
    const gap = Math.hypot(dx, dz);
    const maxChange = PLAYER.acceleration * TICK_SECONDS;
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

  private clampToPitch(player: PlayerState): void {
    const limitX = this.arena.halfWidth - PLAYER.radius;
    const limitZ = this.arena.halfLength - PLAYER.radius;
    if (Math.abs(player.x) > limitX) {
      player.x = Math.sign(player.x) * limitX;
      player.vx = 0;
    }
    if (Math.abs(player.z) > limitZ) {
      player.z = Math.sign(player.z) * limitZ;
      player.vz = 0;
    }
  }

  private carryBall(player: PlayerState): void {
    if (player.carriedBallId === null) return;
    const limitX = this.arena.halfWidth - BALL.radius;
    const limitZ = this.arena.halfLength - BALL.radius;
    const x = clamp(player.x + player.facingX * PLAYER.carryDistance, -limitX, limitX);
    const z = clamp(player.z + player.facingZ * PLAYER.carryDistance, -limitZ, limitZ);
    this.physics.setBall(player.carriedBallId, [x, BALL.radius, z], [player.vx, 0, player.vz]);
  }

  private kick(
    player: PlayerState,
    ballId: number,
    speed: number,
    loft: number,
    kind: 'pass' | 'shot',
    events: SimEvent[],
  ): void {
    this.carryBall(player);
    const ball = this.physics.getBall(ballId);
    if (!ball) return;
    this.physics.setBall(ballId, [ball.x, ball.y, ball.z], [player.facingX * speed, speed * loft, player.facingZ * speed]);
    player.carriedBallId = null;
    player.kickLockout = PLAYER.kickLockoutTicks;
    events.push({ type: 'kick', playerId: player.id, kind, speed });
  }

  private resolvePickups(): void {
    const carried = new Set(this.playerList.map((player) => player.carriedBallId));
    for (const ball of this.physics.balls) {
      if (carried.has(ball.id) || ball.y > PLAYER.pickupMaxBallHeight) continue;

      let nearest: PlayerState | undefined;
      let nearestDist: number = PLAYER.pickupReach;
      for (const player of this.playerList) {
        if (player.carriedBallId !== null || player.kickLockout > 0) continue;
        const dist = Math.hypot(ball.x - player.x, ball.z - player.z);
        if (dist <= nearestDist) {
          nearest = player;
          nearestDist = dist;
        }
      }

      if (nearest) {
        nearest.carriedBallId = ball.id;
        carried.add(ball.id);
      }
    }
  }

  private resolveGoals(events: SimEvent[]): void {
    for (const ball of this.physics.balls) {
      const team = goalScoredBy(this.arena, ball.x, ball.y, ball.z, BALL.radius);
      if (team === undefined) continue;
      this.score[team]++;
      events.push({ type: 'goal', team, tick: this.tickCount });
      this.resetToKickoff();
      return;
    }
  }

  private resetToKickoff(): void {
    this.playerList = this.spawns.map((spawn, id) => createPlayer(id, spawn));
    for (const ball of [...this.physics.balls]) this.physics.removeBall(ball.id);
    this.physics.addBall(0, BALL.radius, 0);
  }
}

function createPlayer(id: number, spawn: PlayerSpawn): PlayerState {
  return {
    id,
    team: spawn.team,
    x: spawn.x,
    z: spawn.z,
    vx: 0,
    vz: 0,
    facingX: 0,
    facingZ: spawn.team === 0 ? 1 : -1,
    stamina: PLAYER.staminaMax,
    sprintLocked: false,
    shootCharge: 0,
    passHeld: false,
    shootHeld: false,
    kickLockout: 0,
    carriedBallId: null,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
