import { findCharacter, KEEPER as GENERIC_CHARACTER, PICKUP_SETTINGS, type CharacterDef, type PickupSettings } from '@spf/content';
import { DEFAULT_ARENA, goalScoredBy, type ArenaConfig } from './arena';
import {
  canAct,
  canReachBall,
  carryBall,
  giveBall,
  isGuardedFrom,
  kickBall,
  passBall,
  knockDown,
  resolveContact,
  startAction,
  type CombatContext,
} from './combat';
import { NEUTRAL_COMMAND, type PlayerCommand } from './commands';
import {
  attackSign,
  kickoffPosition,
  kickoffStrikerPosition,
  OUTFIELD_SLOTS,
  roleOf,
  STRIKER_SLOT,
  type TeamId,
} from './formation';
import { CustomPhysicsWorld } from './physics/custom-world';
import type { PhysicsSnapshot, PhysicsWorld } from './physics/world';
import { clamp } from './math';
import {
  afterShot,
  clearPlay,
  nextRetchWait,
  pushOutOfWalls,
  stepPowers,
  tickEffects,
  usePowerUp,
  useSignature,
  wallBoxes,
} from './powers';
import { Rng } from './rng';
import { cancelShot, steerShot } from './shot-aim';
import { deriveStats } from './stats';
import { clonePlayer, clonePowerWorld, createPowerWorld, emptyEffects } from './state';
import type { PlayerState, Phase, PowerWorld, SimEvent } from './types';
import {
  ACTIONS,
  BALL,
  COMBAT,
  CURSE,
  KEEPER,
  KICK,
  MATCH,
  PLAYER,
  POWERS,
  TICK_RATE,
  TICK_SECONDS,
  ticksOf,
} from './tuning';

export interface PlayerSpawn {
  readonly team: TeamId;
  readonly slot: number;
  /** Id of a character from `@spf/content`. Without one the player has average attributes and no signature power. */
  readonly character?: string;
  /** Overrides the formation position. Used by small test scenarios. */
  readonly x?: number;
  readonly z?: number;
}

export interface SimulationOptions {
  readonly seed: number;
  readonly arena?: ArenaConfig;
  /** Defaults to two full teams of five. A custom list gives a loose centre ball and no kick-off sequence. */
  readonly players?: readonly PlayerSpawn[];
  /** Characters for the outfield slots of a full match. Ignored when `players` is given. */
  readonly lineups?: Lineups;
  readonly physics?: PhysicsWorld;
  readonly matchSeconds?: number;
  /** Defaults to a countdown for full teams. Custom scenarios usually start in play. */
  readonly startPhase?: 'countdown' | 'playing';
  /** Spawn intervals and expiry for orbs and stars. Defaults to the shipped content (A17). */
  readonly pickups?: Partial<PickupSettings>;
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
  readonly world: PowerWorld;
}

interface Edges {
  readonly pass: boolean;
  readonly shoot: boolean;
  readonly shootReleased: boolean;
  readonly power: boolean;
  readonly signature: boolean;
}

/** Character ids for formation slots 1 to 4 of each team. */
export type Lineups = readonly [readonly string[], readonly string[]];

const MOVE_DEADZONE = 0.01;

function hasInput({ moveX, moveZ, sprint, pass, shoot, power, signature }: PlayerCommand): boolean {
  return Math.hypot(moveX, moveZ) > MOVE_DEADZONE || sprint || pass || shoot || power || signature;
}

/** Two full teams of five. Without lineups everyone is a generic character. */
function fullTeams(lineups?: Lineups): PlayerSpawn[] {
  return ([0, 1] as const).flatMap((team) =>
    Array.from({ length: OUTFIELD_SLOTS + 1 }, (_, slot) => {
      const character = slot === 0 ? undefined : lineups?.[team][slot - 1];
      return character === undefined ? { team, slot } : { team, slot, character };
    }),
  );
}

function characterFor(spawn: PlayerSpawn): CharacterDef | typeof GENERIC_CHARACTER {
  if (spawn.character === undefined) return GENERIC_CHARACTER;
  const found = findCharacter(spawn.character);
  if (!found) throw new Error(`Unknown character "${spawn.character}"`);
  return found;
}

export class Simulation {
  readonly arena: ArenaConfig;
  private readonly physics: PhysicsWorld;
  private readonly rng: Rng;
  private readonly spawns: readonly PlayerSpawn[];
  private readonly scripted: boolean;
  private readonly pickupSettings: PickupSettings;
  private powerWorld: PowerWorld;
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
    this.spawns = options.players ?? fullTeams(options.lineups);
    this.clockTicks = ticksOf(options.matchSeconds ?? MATCH.defaultSeconds);
    this.pickupSettings = { ...PICKUP_SETTINGS, ...options.pickups };
    this.powerWorld = createPowerWorld(ticksOf(this.pickupSettings.orbIntervalSeconds), ticksOf(this.pickupSettings.starIntervalSeconds), ticksOf(this.pickupSettings.curseIntervalSeconds));
    this.playerList = this.layOutKickoff(0, []);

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

  /** During the celebration only the scoring ball remains, even after a double shot. */
  get goal(): { team: TeamId; scorerId: number | null } | null {
    if (this.currentPhase !== 'goal' || this.lastScorer === null) return null;
    const id = this.balls[0]?.releasedBy;
    const scorerId = id !== undefined && this.players[id]?.team === this.lastScorer ? id : null;
    return { team: this.lastScorer, scorerId };
  }

  /** Pickups, ice walls, decoys and spare balls currently on the pitch. */
  get world(): PowerWorld {
    return this.powerWorld;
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
      players: this.playerList.map(clonePlayer),
      world: clonePowerWorld(this.powerWorld),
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
    this.playerList = snapshot.players.map(clonePlayer);
    this.powerWorld = clonePowerWorld(snapshot.world);
    this.physics.setObstacles(wallBoxes(this.powerWorld));
  }

  private context(events: SimEvent[]): CombatContext {
    return {
      arena: this.arena,
      players: this.playerList,
      physics: this.physics,
      rng: this.rng,
      events,
      world: this.powerWorld,
    };
  }

  private stepFrozen(): void {
    this.physics.step(TICK_SECONDS);
    const ctx = this.context([]);
    for (const player of this.playerList) carryBall(ctx, player);
  }

  private stepPlaying(commands: readonly PlayerCommand[], events: SimEvent[]): void {
    const ctx = this.context(events);

    // Check everyone's input and possession before an earlier player can tackle a returning carrier.
    const attacking: [boolean, boolean] = [false, false];
    for (const p of this.playerList) {
      const command = commands[p.id] ?? NEUTRAL_COMMAND;
      p.idleTicks = hasInput(command) ? 0 : Math.min(p.idleTicks + 1, COMBAT.idleStealTicks);
      if (p.carriedBallId !== null) attacking[p.team] = true;
    }
    this.playerList.forEach((player, index) => {
      this.updatePlayer(ctx, player, commands[index] ?? NEUTRAL_COMMAND, attacking[player.team]);
    });
    this.separatePlayers(ctx);

    this.physics.step(TICK_SECONDS, (surface, ballId, speed) => {
      events.push({ type: 'impact', surface, ballId, speed });
    });
    stepPowers(ctx, this.pickupSettings);
    this.resolvePickups(ctx);
    for (const player of this.playerList) carryBall(ctx, player);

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
      this.clockTicks = ticksOf(MATCH.goldenGoalSeconds);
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
    this.playerList = this.layOutKickoff(this.lastScorer === 0 ? 1 : 0, this.playerList);
    this.phaseTicks = MATCH.resumeCountdownTicks;
    this.setPhase('countdown', events);
  }

  private resolveGoals(events: SimEvent[]): boolean {
    for (const ball of this.physics.balls) {
      const team = goalScoredBy(this.arena, ball.x, ball.y, ball.z, BALL.radius);
      if (team === undefined) continue;

      // The first goal counts and any spare ball disappears (A5).
      for (const other of [...this.physics.balls]) if (other.id !== ball.id) this.physics.removeBall(other.id);
      this.powerWorld.spares = [];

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
    const character = characterFor(spawn);
    const stats = deriveStats(character.attributes);
    return {
      id,
      characterId: character.id,
      stats,
      signatureId: 'signature' in character ? character.signature : null,
      team: spawn.team,
      slot: spawn.slot,
      role: roleOf(spawn.slot),
      x: position.x,
      z: position.z,
      vx: 0,
      vz: 0,
      facingX: 0,
      facingZ: attackSign(spawn.team),
      stamina: stats.staminaMax,
      sprintLocked: false,
      health: stats.maxHealth,
      shootCharge: 0,
      shotAim: null,
      passHeld: false,
      shootHeld: false,
      calling: false,
      kickLockout: 0,
      idleTicks: 0,
      carriedBallId: null,
      action: 'none',
      actionTicks: 0,
      actionDirX: 0,
      actionDirZ: 0,
      actionSpeed: 0,
      recovery: 0,
      whiffTicks: 0,
      immunity: 0,
      stumble: 0,
      down: 0,
      downTicks: 0,
      effects: emptyEffects(),
      retch: 0,
      retchWait: 0,
      orb: null,
      star: false,
      powerHeld: false,
      signatureHeld: false,
    };
  }

  private spawnPosition(spawn: PlayerSpawn): { x: number; z: number } {
    if (spawn.x !== undefined && spawn.z !== undefined) return { x: spawn.x, z: spawn.z };
    return kickoffPosition(this.arena, spawn.team, spawn.slot);
  }

  /**
   * Returns everyone on their kick-off spot, and puts the ball on the centre spot. Health, stamina and held power-ups
   * carry over from `previous`; timed effects and everything the powers put on the pitch are cleared.
   */
  private layOutKickoff(kickingTeam: TeamId, previous: readonly PlayerState[]): PlayerState[] {
    const players = this.spawns.map((spawn, id) => {
      const fresh = this.createPlayer(id, spawn);
      const before = previous[id];
      if (!before) return fresh;
      return { ...fresh, health: before.health, stamina: before.stamina, orb: before.orb, star: before.star };
    });
    clearPlay({ world: this.powerWorld, physics: this.physics });

    for (const ball of [...this.physics.balls]) this.physics.removeBall(ball.id);
    const ballId = this.physics.addBall(0, BALL.radius, 0);

    const striker = this.scripted
      ? undefined
      : players.find((p) => p.team === kickingTeam && p.slot === STRIKER_SLOT);
    if (striker) {
      const spot = kickoffStrikerPosition(kickingTeam);
      striker.x = spot.x;
      striker.z = spot.z;
      striker.carriedBallId = ballId;
    }
    return players;
  }

  private updatePlayer(ctx: CombatContext, player: PlayerState, command: PlayerCommand, attacking: boolean): void {
    if (player.kickLockout > 0) player.kickLockout--;
    if (player.immunity > 0) player.immunity--;
    tickEffects(player);

    const edges: Edges = {
      pass: command.pass && !player.passHeld,
      shoot: command.shoot && !player.shootHeld,
      shootReleased: !command.shoot && player.shootHeld,
      power: command.power && !player.powerHeld,
      signature: command.signature && !player.signatureHeld,
    };
    player.passHeld = command.pass;
    player.shootHeld = command.shoot;
    player.powerHeld = command.power;
    player.signatureHeld = command.signature;

    if (player.down > 0) {
      this.updateDown(player);
      return;
    }
    if (this.retching(player)) return;
    if (player.stumble > 0) player.stumble--;
    if (player.recovery > 0 && --player.recovery === 0) player.whiffTicks = 0;

    const carrying = player.carriedBallId !== null;
    const manual = command.aim !== 'bot';
    // A seat changing hands must never release the previous controller's shot.
    if (player.shootCharge > 0 && manual !== (player.shotAim !== null)) cancelShot(player);
    const inputLength = Math.hypot(command.moveX, command.moveZ);
    let moving = inputLength > MOVE_DEADZONE;
    let dirX = moving ? command.moveX / Math.max(1, inputLength) : 0;
    let dirZ = moving ? command.moveZ / Math.max(1, inputLength) : 0;

    const aiming = manual && carrying && canAct(player) && !player.effects.mute && !edges.pass &&
      (command.shoot || (edges.shootReleased && player.shotAim !== null));
    if (aiming) {
      // On release keep the last heading and stride through the kick, even if a movement key is down.
      if (command.shoot) steerShot(player, command, inputLength);
      moving = !!player.shotAim?.advancing;
      dirX = moving ? player.facingX : 0;
      dirZ = moving ? player.facingZ : 0;
    } else if (moving && canAct(player)) {
      player.facingX = command.moveX / inputLength;
      player.facingZ = command.moveZ / inputLength;
    }
    player.calling = attacking && !carrying && command.pass;

    if (edges.power) usePowerUp(ctx, player);
    if (edges.signature) useSignature(ctx, player);
    // A signature may have started a dash or a recovery this tick.
    if (!attacking && player.role !== 'keeper' && canAct(player)) {
      const kind = edges.pass ? 'standing' : edges.shoot ? 'slide' : undefined;
      if (kind) startAction(player, kind);
    }

    if (player.actionTicks > 0) {
      this.driveAction(ctx, player);
    } else {
      this.moveNormally(player, command, moving, dirX, dirZ);
    }
    this.clampToPitch(player);

    if (carrying && canAct(player)) {
      this.handleKicks(ctx, player, command, edges);
    } else {
      cancelShot(player);
    }
  }

  private updateDown(player: PlayerState): void {
    player.vx = 0;
    player.vz = 0;
    player.calling = false;
    if (--player.down > 0) return;
    if (player.health <= 0) player.health = player.stats.maxHealth * COMBAT.healthAfterKnockdown;
    player.immunity = COMBAT.recoveryImmunityTicks;
  }

  /**
   * The Nausea curse: now and then the player throws up and cannot move or act. Returns true while that is going on.
   * A bout never starts in the middle of a tackle or its recovery; it waits for the player to be free.
   */
  private retching(player: PlayerState): boolean {
    if (player.retch > 0) {
      player.retch--;
    } else if (player.effects.vomit > 0 && canAct(player) && --player.retchWait <= 0) {
      player.retch = CURSE.retchTicks;
      player.retchWait = nextRetchWait(this.rng);
      cancelShot(player);
    } else {
      return false;
    }
    player.vx = 0;
    player.vz = 0;
    player.calling = false;
    return true;
  }

  private driveAction(ctx: CombatContext, player: PlayerState): void {
    const kind = player.action;
    if (kind === 'none') {
      player.actionTicks = 0;
      return;
    }
    const spec = ACTIONS[kind];

    player.vx = player.actionDirX * player.actionSpeed;
    player.vz = player.actionDirZ * player.actionSpeed;
    player.x += player.vx * TICK_SECONDS;
    player.z += player.vz * TICK_SECONDS;

    const hit = spec.reach > 0 && resolveContact(ctx, player, kind);
    if (player.down > 0) return;

    player.actionTicks--;
    if (hit || player.actionTicks <= 0) {
      player.actionTicks = 0;
      player.action = 'none';
      const missedSlide = kind === 'slide' && !hit;
      player.recovery = missedSlide ? Math.round(spec.recovery * COMBAT.whiffRecoveryFactor) : spec.recovery;
      player.whiffTicks = missedSlide ? player.recovery : 0;
    }
  }

  private moveNormally(player: PlayerState, command: PlayerCommand, moving: boolean, dirX: number, dirZ: number): void {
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
    this.accelerate(player, dirX * speed, dirZ * speed);

    if (sprinting && player.effects.infiniteStamina === 0) {
      player.stamina = Math.max(0, player.stamina - PLAYER.sprintDrainPerSecond * TICK_SECONDS);
      if (player.stamina === 0) player.sprintLocked = true;
    } else {
      player.stamina = Math.min(player.stats.staminaMax, player.stamina + player.stats.staminaRegen * TICK_SECONDS);
      if (player.sprintLocked && player.stamina >= PLAYER.sprintResumeStamina) player.sprintLocked = false;
    }
  }

  private handleKicks(ctx: CombatContext, player: PlayerState, command: PlayerCommand, edges: Edges): void {
    const ballId = player.carriedBallId;
    if (ballId === null || player.effects.mute > 0) {
      cancelShot(player);
      return;
    }
    if (edges.pass) {
      passBall(ctx, player, ballId);
    } else if (command.shoot) {
      player.shootCharge = Math.min(player.stats.fullChargeTicks, player.shootCharge + 1);
    } else if (edges.shootReleased && player.shootCharge > 0) {
      const power = player.shootCharge / player.stats.fullChargeTicks;
      const speed = KICK.shotMinSpeed + (player.stats.shotMaxSpeed - KICK.shotMinSpeed) * power;
      const loft = KICK.shotMinLoft + (KICK.shotMaxLoft - KICK.shotMinLoft) * power;
      kickBall(ctx, player, ballId, speed, loft, 'shot');
      afterShot(ctx, player, ballId);
    }
  }

  private accelerate(player: PlayerState, targetVx: number, targetVz: number): void {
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
  private separatePlayers(ctx: CombatContext): void {
    const list = this.playerList;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || a.down > 0) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b || b.down > 0) continue;
        if (a.action === 'lightning' || b.action === 'lightning') continue;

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
    for (const player of list) {
      pushOutOfWalls(ctx.world, player);
      this.clampToPitch(player);
    }
  }

  /** A very hard shot sends the keeper down and carries on toward goal. Power shot strength decides how often. */
  private knocksBackKeeper(ctx: CombatContext, keeper: PlayerState, ball: { vx: number; vz: number }): boolean {
    const speed = Math.hypot(ball.vx, ball.vz);
    if (speed < KEEPER.knockbackMinSpeed) return false;

    const chance = clamp((speed - KEEPER.knockbackMinSpeed) / (KEEPER.knockbackSureSpeed - KEEPER.knockbackMinSpeed), 0, 1);
    if (ctx.rng.next() >= chance) return false;
    knockDown(ctx, keeper, KEEPER.knockbackTicks);
    return true;
  }

  private resolvePickups(ctx: CombatContext): void {
    const carried = new Set(this.playerList.map((player) => player.carriedBallId));
    for (const ball of this.physics.balls) {
      if (carried.has(ball.id)) continue;

      let nearest: PlayerState | undefined;
      let nearestDist = Infinity;
      for (const player of this.playerList) {
        if (player.carriedBallId !== null || player.kickLockout > 0 || player.down > 0) continue;
        if (!canReachBall(player, ball) || isGuardedFrom(ctx, ball.id, player.team)) continue;

        const dist = Math.hypot(ball.x - player.x, ball.z - player.z);
        if (dist < nearestDist) {
          nearest = player;
          nearestDist = dist;
        }
      }

      if (nearest?.role === 'keeper' && this.knocksBackKeeper(ctx, nearest, ball)) continue;
      if (nearest) {
        ctx.events.push({ type: 'receive', playerId: nearest.id, speed: Math.hypot(ball.vx, ball.vz) });
        giveBall(ctx, nearest, ball.id);
      }
    }
  }
}
