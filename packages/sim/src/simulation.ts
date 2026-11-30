import { DEFAULT_ARENA, goalScoredBy, type ArenaConfig } from './arena';
import {
  canAfford,
  giveBall,
  resolveContact,
  startAction,
  type CombatContext,
} from './combat';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import {
  attackSign,
  kickoffPosition,
  kickoffStrikerPosition,
  roleOf,
  STRIKER_SLOT,
  type TeamId,
} from './formation';
import { CustomPhysicsWorld } from './physics/custom-world';
import type { PhysicsSnapshot, PhysicsWorld } from './physics/world';
import { Rng } from './rng';
import type { PlayerState, Phase, SimEvent } from './types';
import {
  ACTIONS,
  BALL,
  COMBAT,
  KEEPER,
  KICK,
  LOB,
  MATCH,
  PLAYER,
  TICK_RATE,
  TICK_SECONDS,
  type ActionKind,
} from './tuning';

export interface PlayerSpawn {
  readonly team: TeamId;
  readonly slot: number;
  /** Overrides the formation position. Used by small test scenarios. */
  readonly x?: number;
  readonly z?: number;
}

export interface SimulationOptions {
  readonly seed: number;
  readonly arena?: ArenaConfig;
  /** Defaults to two full teams of five. A custom list gives a loose centre ball and no kick-off sequence. */
  readonly players?: readonly PlayerSpawn[];
  readonly physics?: PhysicsWorld;
  readonly matchSeconds?: number;
  /** Defaults to a countdown for full teams. Custom scenarios usually start in play. */
  readonly startPhase?: 'countdown' | 'playing';
}

export interface MatchSnapshot {
  readonly tick: number;
  readonly rng: number;
  readonly score: readonly [number, number];
  readonly phase: Phase;
  readonly phaseTicks: number;
  readonly clockTicks: number;
  readonly goldenGoal: boolean;
  readonly lastScorer: TeamId | null;
  readonly physics: PhysicsSnapshot;
  readonly players: readonly PlayerState[];
}

interface Edges {
  readonly pass: boolean;
  readonly shoot: boolean;
  readonly lob: boolean;
  readonly trick: boolean;
  readonly shootReleased: boolean;
}

function fullTeams(): PlayerSpawn[] {
  return ([0, 1] as const).flatMap((team) => [0, 1, 2, 3, 4].map((slot) => ({ team, slot })));
}

export class Simulation {
  readonly arena: ArenaConfig;
  private readonly physics: PhysicsWorld;
  private readonly rng: Rng;
  private readonly spawns: readonly PlayerSpawn[];
  private readonly scripted: boolean;
  private readonly matchTicks: number;
  private playerList: PlayerState[];
  private tickCount = 0;
  private score: [number, number] = [0, 0];
  private currentPhase: Phase;
  private phaseTicks = 0;
  private clockTicks: number;
  private golden = false;
  private lastScorer: TeamId | null = null;

  constructor(options: SimulationOptions) {
    this.arena = options.arena ?? DEFAULT_ARENA;
    this.physics = options.physics ?? new CustomPhysicsWorld(this.arena);
    this.rng = new Rng(options.seed);
    this.scripted = options.players !== undefined;
    this.spawns = options.players ?? fullTeams();
    this.matchTicks = (options.matchSeconds ?? MATCH.defaultSeconds) * TICK_RATE;
    this.clockTicks = this.matchTicks;
    this.playerList = this.spawns.map((spawn, id) => this.createPlayer(id, spawn));
    this.layOutKickoff(0);

    const start = options.startPhase ?? (this.scripted ? 'playing' : 'countdown');
    this.currentPhase = start;
    this.phaseTicks = start === 'countdown' ? MATCH.openingCountdownTicks : 0;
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

  get phase(): Phase {
    return this.currentPhase;
  }

  /** Ticks left in the countdown or goal celebration. */
  get phaseRemainingTicks(): number {
    return this.phaseTicks;
  }

  get clockSeconds(): number {
    return Math.ceil(this.clockTicks / TICK_RATE);
  }

  get goldenGoal(): boolean {
    return this.golden;
  }

  /** The winning team once the match has ended, or null for a draw or while it is still being played. */
  get winner(): TeamId | null {
    if (this.currentPhase !== 'ended' || this.score[0] === this.score[1]) return null;
    return this.score[0] > this.score[1] ? 0 : 1;
  }

  /** Advances one fixed tick. `commands[i]` drives `players[i]`; a missing command means no input. */
  step(commands: readonly PlayerCommand[]): SimEvent[] {
    const events: SimEvent[] = [];

    switch (this.currentPhase) {
      case 'countdown':
        this.stepFrozen();
        if (--this.phaseTicks <= 0) this.setPhase('playing', events);
        break;
      case 'playing':
        this.stepPlaying(commands, events);
        break;
      case 'goal':
        this.physics.step(TICK_SECONDS);
        if (--this.phaseTicks <= 0) this.afterCelebration(events);
        break;
      case 'ended':
        this.physics.step(TICK_SECONDS);
        break;
    }

    this.tickCount++;
    return events;
  }

  snapshot(): MatchSnapshot {
    return {
      tick: this.tickCount,
      rng: this.rng.getState(),
      score: [this.score[0], this.score[1]],
      phase: this.currentPhase,
      phaseTicks: this.phaseTicks,
      clockTicks: this.clockTicks,
      goldenGoal: this.golden,
      lastScorer: this.lastScorer,
      physics: this.physics.snapshot(),
      players: this.playerList.map((player) => ({ ...player })),
    };
  }

  restore(snapshot: MatchSnapshot): void {
    this.tickCount = snapshot.tick;
    this.rng.setState(snapshot.rng);
    this.score = [snapshot.score[0], snapshot.score[1]];
    this.currentPhase = snapshot.phase;
    this.phaseTicks = snapshot.phaseTicks;
    this.clockTicks = snapshot.clockTicks;
    this.golden = snapshot.goldenGoal;
    this.lastScorer = snapshot.lastScorer;
    this.physics.restore(snapshot.physics);
    this.playerList = snapshot.players.map((player) => ({ ...player }));
  }

  private context(events: SimEvent[]): CombatContext {
    return { players: this.playerList, physics: this.physics, rng: this.rng, events };
  }

  private stepFrozen(): void {
    this.physics.step(TICK_SECONDS);
    for (const player of this.playerList) this.carryBall(player);
  }

  private stepPlaying(commands: readonly PlayerCommand[], events: SimEvent[]): void {
    const ctx = this.context(events);

    this.playerList.forEach((player, index) => {
      this.updatePlayer(ctx, player, commands[index] ?? NEUTRAL_COMMAND);
    });
    this.separatePlayers();

    this.physics.step(TICK_SECONDS);
    this.resolvePickups(ctx);
    for (const player of this.playerList) this.carryBall(player);

    if (this.resolveGoals(events)) return;
    this.advanceClock(events);
  }

  private setPhase(phase: Phase, events: SimEvent[]): void {
    this.currentPhase = phase;
    events.push({ type: 'phase', phase });
  }

  private advanceClock(events: SimEvent[]): void {
    if (--this.clockTicks > 0) return;

    if (!this.golden && this.score[0] === this.score[1]) {
      this.golden = true;
      this.clockTicks = MATCH.goldenGoalSeconds * TICK_RATE;
      events.push({ type: 'goldenGoal' });
      return;
    }
    this.endMatch(events);
  }

  private endMatch(events: SimEvent[]): void {
    this.clockTicks = Math.max(0, this.clockTicks);
    this.setPhase('ended', events);
    events.push({ type: 'matchEnd', winner: this.winner });
  }

  private afterCelebration(events: SimEvent[]): void {
    if (this.golden) {
      this.endMatch(events);
      return;
    }
    this.layOutKickoff(this.lastScorer === 0 ? 1 : 0);
    this.phaseTicks = MATCH.resumeCountdownTicks;
    this.setPhase('countdown', events);
  }

  private resolveGoals(events: SimEvent[]): boolean {
    for (const ball of this.physics.balls) {
      const team = goalScoredBy(this.arena, ball.x, ball.y, ball.z, BALL.radius);
      if (team === undefined) continue;

      this.score[team]++;
      this.lastScorer = team;
      events.push({ type: 'goal', team, tick: this.tickCount });
      this.phaseTicks = MATCH.celebrationTicks;
      this.setPhase('goal', events);
      return true;
    }
    return false;
  }

  private createPlayer(id: number, spawn: PlayerSpawn): PlayerState {
    const position = this.spawnPosition(spawn);
    return {
      id,
      team: spawn.team,
      slot: spawn.slot,
      role: roleOf(spawn.slot),
      x: position.x,
      z: position.z,
      vx: 0,
      vz: 0,
      facingX: 0,
      facingZ: attackSign(spawn.team),
      stamina: PLAYER.staminaMax,
      sprintLocked: false,
      health: COMBAT.maxHealth,
      shootCharge: 0,
      passHeld: false,
      shootHeld: false,
      lobHeld: false,
      trickHeld: false,
      calling: false,
      kickLockout: 0,
      carriedBallId: null,
      action: 'none',
      actionTicks: 0,
      actionDirX: 0,
      actionDirZ: 0,
      recovery: 0,
      immunity: 0,
      stumble: 0,
      down: 0,
    };
  }

  private spawnPosition(spawn: PlayerSpawn): { x: number; z: number } {
    if (spawn.x !== undefined && spawn.z !== undefined) return { x: spawn.x, z: spawn.z };
    return kickoffPosition(this.arena, spawn.team, spawn.slot);
  }

  /** Puts everyone on their kick-off spot and the ball on the centre spot. Health and stamina carry over. */
  private layOutKickoff(kickingTeam: TeamId): void {
    this.playerList = this.spawns.map((spawn, id) => {
      const fresh = this.createPlayer(id, spawn);
      const previous = this.playerList?.[id];
      return previous ? { ...fresh, health: previous.health, stamina: previous.stamina } : fresh;
    });

    for (const ball of [...this.physics.balls]) this.physics.removeBall(ball.id);
    const ballId = this.physics.addBall(0, BALL.radius, 0);

    if (this.scripted) return;
    const striker = this.playerList.find((p) => p.team === kickingTeam && p.slot === STRIKER_SLOT);
    if (striker) {
      const spot = kickoffStrikerPosition(kickingTeam);
      striker.x = spot.x;
      striker.z = spot.z;
      striker.carriedBallId = ballId;
    }
  }

  private updatePlayer(ctx: CombatContext, player: PlayerState, command: PlayerCommand): void {
    if (player.kickLockout > 0) player.kickLockout--;
    if (player.immunity > 0) player.immunity--;

    const edges: Edges = {
      pass: command.pass && !player.passHeld,
      shoot: command.shoot && !player.shootHeld,
      lob: command.lob && !player.lobHeld,
      trick: command.trick && !player.trickHeld,
      shootReleased: !command.shoot && player.shootHeld,
    };
    player.passHeld = command.pass;
    player.shootHeld = command.shoot;
    player.lobHeld = command.lob;
    player.trickHeld = command.trick;

    if (player.down > 0) {
      this.updateDown(player);
      return;
    }
    if (player.stumble > 0) player.stumble--;
    if (player.recovery > 0) player.recovery--;

    const inputLength = Math.hypot(command.moveX, command.moveZ);
    const moving = inputLength > 0.01;
    const dirX = moving ? command.moveX / Math.max(1, inputLength) : 0;
    const dirZ = moving ? command.moveZ / Math.max(1, inputLength) : 0;

    const free = player.actionTicks === 0 && player.recovery === 0;
    if (moving && free) {
      player.facingX = command.moveX / inputLength;
      player.facingZ = command.moveZ / inputLength;
    }
    player.calling = player.carriedBallId === null && command.pass;

    if (free) this.tryStartAction(ctx, player, edges, moving);

    if (player.actionTicks > 0) {
      this.driveAction(ctx, player);
    } else {
      this.moveNormally(player, command, moving, dirX, dirZ);
    }
    this.clampToPitch(player);

    if (player.down === 0 && player.actionTicks === 0 && player.recovery === 0) {
      this.handleKicks(ctx, player, command, edges);
    } else if (player.carriedBallId === null) {
      player.shootCharge = 0;
    }
  }

  private updateDown(player: PlayerState): void {
    player.vx = 0;
    player.vz = 0;
    player.calling = false;
    if (--player.down > 0) return;
    if (player.health <= 0) player.health = COMBAT.maxHealth * COMBAT.healthAfterKnockdown;
    player.immunity = COMBAT.recoveryImmunityTicks;
  }

  private tryStartAction(ctx: CombatContext, player: PlayerState, edges: Edges, moving: boolean): void {
    const carrying = player.carriedBallId !== null;
    let kind: ActionKind | undefined;

    if (!carrying) {
      if (player.role === 'keeper') return;
      if (edges.shoot) kind = 'standing';
      else if (edges.lob) kind = 'slide';
      else if (edges.trick) kind = 'shoulder';
    } else if (edges.trick) {
      kind = moving ? 'dash' : 'spin';
    }

    if (!kind || !canAfford(player, kind)) return;
    startAction(ctx, player, kind, player.facingX, player.facingZ);
  }

  private driveAction(ctx: CombatContext, player: PlayerState): void {
    const kind = player.action;
    if (kind === 'none') {
      player.actionTicks = 0;
      return;
    }
    const spec = ACTIONS[kind];

    player.vx = player.actionDirX * spec.speed;
    player.vz = player.actionDirZ * spec.speed;
    player.x += player.vx * TICK_SECONDS;
    player.z += player.vz * TICK_SECONDS;

    const hit = spec.reach > 0 && resolveContact(ctx, player, kind);
    if (player.down > 0) return;

    player.actionTicks--;
    if (hit || player.actionTicks <= 0) {
      player.actionTicks = 0;
      player.action = 'none';
      player.recovery = spec.recovery;
    }
  }

  private moveNormally(player: PlayerState, command: PlayerCommand, moving: boolean, dirX: number, dirZ: number): void {
    const carrying = player.carriedBallId !== null;
    const charging = carrying && command.shoot;
    const canSprint = player.stumble === 0 && player.recovery === 0;
    const sprinting = moving && command.sprint && canSprint && player.stamina > 0 && !player.sprintLocked;

    let speed = player.role === 'keeper' ? KEEPER.speed : sprinting ? PLAYER.sprintSpeed : PLAYER.runSpeed;
    if (charging) speed *= PLAYER.chargeSpeedFactor;
    if (player.stumble > 0) speed *= COMBAT.stumbleSpeedFactor;
    if (player.recovery > 0) speed *= COMBAT.recoverySpeedFactor;
    this.accelerate(player, dirX * speed, dirZ * speed);

    if (sprinting) {
      player.stamina = Math.max(0, player.stamina - PLAYER.sprintDrainPerSecond * TICK_SECONDS);
      if (player.stamina === 0) player.sprintLocked = true;
    } else {
      player.stamina = Math.min(PLAYER.staminaMax, player.stamina + PLAYER.regenPerSecond * TICK_SECONDS);
      if (player.sprintLocked && player.stamina >= PLAYER.sprintResumeStamina) player.sprintLocked = false;
    }
  }

  private handleKicks(ctx: CombatContext, player: PlayerState, command: PlayerCommand, edges: Edges): void {
    const ballId = player.carriedBallId;
    if (ballId === null) {
      player.shootCharge = 0;
      return;
    }

    if (edges.pass) {
      this.kick(ctx, player, ballId, KICK.passSpeed, KICK.passLoft, 'pass');
    } else if (edges.lob) {
      this.kick(ctx, player, ballId, LOB.speed, LOB.loft, 'lob');
    } else if (command.shoot) {
      player.shootCharge = Math.min(KICK.fullChargeTicks, player.shootCharge + 1);
    } else if (edges.shootReleased && player.shootCharge > 0) {
      const power = player.shootCharge / KICK.fullChargeTicks;
      const speed = KICK.shotMinSpeed + (KICK.shotMaxSpeed - KICK.shotMinSpeed) * power;
      const loft = KICK.shotMinLoft + (KICK.shotMaxLoft - KICK.shotMinLoft) * power;
      this.kick(ctx, player, ballId, speed, loft, 'shot');
    }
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
    let minX = -(this.arena.halfWidth - PLAYER.radius);
    let maxX = -minX;
    let minZ = -(this.arena.halfLength - PLAYER.radius);
    let maxZ = -minZ;

    if (player.role === 'keeper') {
      const sign = attackSign(player.team);
      const goalLineZ = -sign * (this.arena.halfLength - PLAYER.radius);
      const innerZ = -sign * (this.arena.halfLength - KEEPER.areaDepth);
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

  /** Pushes overlapping players apart so nobody stands inside anybody else. */
  private separatePlayers(): void {
    const list = this.playerList;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || a.down > 0) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b || b.down > 0) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= COMBAT.separationDistance) continue;

        const nx = dist > 1e-6 ? dx / dist : 1;
        const nz = dist > 1e-6 ? dz / dist : 0;
        const push = (COMBAT.separationDistance - dist) / 2;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;
      }
    }
    for (const player of list) this.clampToPitch(player);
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
    ctx: CombatContext,
    player: PlayerState,
    ballId: number,
    speed: number,
    loft: number,
    kind: 'pass' | 'shot' | 'lob',
  ): void {
    this.carryBall(player);
    const ball = this.physics.getBall(ballId);
    if (!ball) return;
    this.physics.setBall(ballId, [ball.x, ball.y, ball.z], [player.facingX * speed, speed * loft, player.facingZ * speed]);
    player.carriedBallId = null;
    player.shootCharge = 0;
    player.kickLockout = PLAYER.kickLockoutTicks;
    ctx.events.push({ type: 'kick', playerId: player.id, kind, speed });
  }

  private resolvePickups(ctx: CombatContext): void {
    const carried = new Set(this.playerList.map((player) => player.carriedBallId));
    for (const ball of this.physics.balls) {
      if (carried.has(ball.id)) continue;

      let nearest: PlayerState | undefined;
      let nearestDist = Infinity;
      for (const player of this.playerList) {
        if (player.carriedBallId !== null || player.kickLockout > 0 || player.down > 0) continue;
        const keeper = player.role === 'keeper';
        const reach = keeper ? KEEPER.pickupReach : PLAYER.pickupReach;
        const maxHeight = keeper ? KEEPER.pickupMaxBallHeight : PLAYER.pickupMaxBallHeight;
        if (ball.y > maxHeight) continue;

        const dist = Math.hypot(ball.x - player.x, ball.z - player.z);
        if (dist <= reach && dist < nearestDist) {
          nearest = player;
          nearestDist = dist;
        }
      }

      if (nearest) {
        giveBall(ctx, nearest, ball.id);
        carried.add(ball.id);
      }
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
