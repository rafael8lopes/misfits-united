import type { ArenaConfig } from '../arena';
import { NEUTRAL_COMMAND, type PlayerCommand } from '../commands';
import { attackSign, homePosition, type TeamId } from '../formation';
import { Rng } from '../rng';
import type { BallState } from '../physics/world';
import type { Simulation } from '../simulation';
import { ACTIONS, KEEPER } from '../tuning';
import type { Decoy, Pickup, PlayerState } from '../types';
import { clamp, rotate } from '../math';
import { decidePowers, isOpponentInSight, isVisible } from './powers';
import { MEDIUM_BOT, type BotSettings } from './settings';
import { direction, distance, distanceToSegment, moveTo, nearest, type Point } from './steering';

interface BotMemory {
  charging: boolean;
  chargeTarget: number;
  aimX: number;
  tackleCooldown: number;
  holdTicks: number;
  keeperTargetX: number;
  keeperTargetZ: number;
  keeperSprint: boolean;
  keeperReady: boolean;
  /** The bot has already decided whether to answer the call it can currently see. */
  callSeen: boolean;
  ignoringCall: boolean;
  /** Per pickup id: the tick from which this bot goes for it, or Infinity when it has decided to ignore it. */
  pickupPlans: Map<number, number>;
}

/** Everything the bots read about the match this tick. */
interface View {
  readonly sim: Simulation;
  readonly arena: ArenaConfig;
  readonly ball: BallState | undefined;
  readonly carrier: PlayerState | undefined;
  readonly players: readonly PlayerState[];
  readonly chaser: ReadonlyMap<TeamId, number>;
  readonly calling: ReadonlyMap<TeamId, PlayerState>;
  readonly decoys: readonly Decoy[];
  readonly pickups: readonly Pickup[];
}

const SHOT_LANE_WIDTH = 1.3;
const PASS_MIN = 4;
const PASS_MAX = 20;
const KEEPER_HOLD_TICKS = 40;
const KEEPER_LOB_DISTANCE = 14;
const SPRINT_STAMINA = 35;
/** Bots detour to a pickup this close when they are not busy with the ball. */
const PICKUP_RANGE = 16;

/**
 * Drives every player that is not controlled by a human. Bots emit the same commands as humans, so the same
 * driver works headless in tests, in the browser and, later, on the server.
 *
 * Each outfield bot is a small role-based state machine: hold formation, chase the loose ball if closest,
 * carry and pass or shoot, press and tackle. Noise comes from a seeded generator, so runs are repeatable.
 */
export class BotDriver {
  private readonly rng: Rng;
  private readonly memory = new Map<number, BotMemory>();

  constructor(
    seed: number,
    private readonly settings: BotSettings = MEDIUM_BOT,
  ) {
    this.rng = new Rng(seed ^ 0x9e3779b9);
  }

  /** One command per player. Players in `humans` use the supplied command instead of a bot decision. */
  commands(sim: Simulation, humans: ReadonlyMap<number, PlayerCommand> = new Map()): PlayerCommand[] {
    if (sim.phase !== 'playing') {
      this.memory.clear();
      return sim.players.map((_, index) => humans.get(index) ?? NEUTRAL_COMMAND);
    }

    const view = this.buildView(sim, humans);
    return sim.players.map((player, index) => {
      const human = humans.get(index);
      if (human) return human;
      if (player.down > 0) return NEUTRAL_COMMAND;
      return player.role === 'keeper' ? this.keeper(view, player) : this.outfield(view, player);
    });
  }

  private buildView(sim: Simulation, humans: ReadonlyMap<number, PlayerCommand>): View {
    const players = sim.players;
    const ball = sim.balls[0];
    const carrier = ball ? players.find((p) => p.carriedBallId === ball.id) : undefined;

    const chaser = new Map<TeamId, number>();
    if (ball) {
      for (const team of [0, 1] as const) {
        let best: PlayerState | undefined;
        for (const p of players) {
          if (p.team !== team || p.role !== 'outfield' || p.down > 0 || humans.has(p.id)) continue;
          if (!best || distance(p, ball) < distance(best, ball)) best = p;
        }
        if (best) chaser.set(team, best.id);
      }
    }

    const calling = new Map<TeamId, PlayerState>();
    for (const p of players) {
      if (p.calling && p.down === 0) calling.set(p.team, p);
    }

    return { sim, arena: sim.arena, ball, carrier, players, chaser, calling, decoys: sim.world.decoys, pickups: sim.world.pickups };
  }

  private memoryOf(id: number): BotMemory {
    let found = this.memory.get(id);
    if (!found) {
      found = {
        charging: false,
        chargeTarget: 0,
        aimX: 0,
        tackleCooldown: 0,
        holdTicks: 0,
        keeperTargetX: 0,
        keeperTargetZ: 0,
        keeperSprint: false,
        keeperReady: false,
        callSeen: false,
        ignoringCall: false,
        pickupPlans: new Map(),
      };
      this.memory.set(id, found);
    }
    return found;
  }

  private noisy(dir: Point): Point {
    return rotate(dir.x, dir.z, (this.rng.next() * 2 - 1) * this.settings.aimErrorRadians);
  }

  private shouldDecide(view: View, player: PlayerState): boolean {
    return (view.sim.tick + player.id) % this.settings.reactionTicks === 0;
  }

  private outfield(view: View, player: PlayerState): PlayerCommand {
    const memory = this.memoryOf(player.id);
    if (memory.tackleCooldown > 0) memory.tackleCooldown--;
    this.forgetGonePickups(view, memory);

    return this.withPowers(view, player, this.play(view, player, memory));
  }

  private play(view: View, player: PlayerState, memory: BotMemory): PlayerCommand {
    if (player.carriedBallId !== null) return this.withBall(view, player, memory);
    memory.charging = false;
    memory.callSeen = false;

    if (view.carrier && view.carrier.team === player.team) return this.support(view, player, memory);
    if (view.carrier) return this.defend(view, player, memory, view.carrier);
    return this.loose(view, player, memory);
  }

  /** Adds an orb or signature press to what the bot was going to do anyway. */
  private withPowers(view: View, player: PlayerState, command: PlayerCommand): PlayerCommand {
    const decision = decidePowers(view.sim, player, this.settings.shootRange);
    if (!decision.orb && !decision.signature) return command;

    // A press only counts on a rising edge, so let go first if the key was already down.
    const fired: PlayerCommand = {
      ...command,
      power: decision.orb && !player.powerHeld,
      signature: decision.signature && !player.signatureHeld,
    };
    if (!decision.signature || !decision.aim) return fired;

    const aim = direction(player, decision.aim);
    return aim.x === 0 && aim.z === 0 ? fired : { ...fired, moveX: aim.x, moveZ: aim.z };
  }

  private forgetGonePickups(view: View, memory: BotMemory): void {
    if (memory.pickupPlans.size === 0) return;
    const present = new Set(view.pickups.map((pickup) => pickup.id));
    for (const id of memory.pickupPlans.keys()) if (!present.has(id)) memory.pickupPlans.delete(id);
  }

  /**
   * Whether the bot is going for this pickup right now. The first time a wanted pickup is in range the bot rolls
   * once: it ignores that pickup for good, or it sets off after a random delay. Bots are so quick that without
   * this they would take almost every pickup before a human could reach it.
   */
  private goesFor(view: View, memory: BotMemory, pickup: Pickup): boolean {
    let start = memory.pickupPlans.get(pickup.id);
    if (start === undefined) {
      const { pickupInterestChance, pickupNoticeMinTicks, pickupNoticeMaxTicks } = this.settings;
      const delay = pickupNoticeMinTicks + this.rng.next() * (pickupNoticeMaxTicks - pickupNoticeMinTicks);
      start = this.rng.next() < pickupInterestChance ? view.sim.tick + Math.round(delay) : Infinity;
      memory.pickupPlans.set(pickup.id, start);
    }
    return view.sim.tick >= start;
  }

  /** Walks to a nearby pickup the bot has decided to go for, otherwise to its place in the formation. */
  private holdOrCollect(view: View, player: PlayerState, memory: BotMemory, shape: Point, sprint: boolean): PlayerCommand {
    let target: Point = shape;
    let best = PICKUP_RANGE;
    for (const pickup of view.pickups) {
      const wanted = pickup.kind === 'orb' ? player.orb === null : player.signatureId !== null && !player.star;
      const gap = distance(player, pickup);
      if (wanted && gap < best && this.goesFor(view, memory, pickup)) {
        best = gap;
        target = pickup;
      }
    }
    return moveTo(player, target, sprint && player.stamina > SPRINT_STAMINA);
  }

  /** Where a player of this slot stands when not chasing, leaning toward the ball by `lean`. */
  private shapeTarget(view: View, player: PlayerState, lean: number, push = 0): Point {
    const home = homePosition(view.arena, player.team, player.slot);
    const sign = attackSign(player.team);
    const ball = view.ball ?? { x: 0, z: 0 };
    const limitZ = view.arena.halfLength - 6;
    return {
      x: clamp(home.x + (ball.x - home.x) * lean, -view.arena.halfWidth + 2, view.arena.halfWidth - 2),
      z: clamp(home.z + (ball.z - home.z) * lean + sign * push, -limitZ, limitZ),
    };
  }

  private support(view: View, player: PlayerState, memory: BotMemory): PlayerCommand {
    const target = this.shapeTarget(view, player, 0.2, 8);
    return this.holdOrCollect(view, player, memory, target, distance(player, target) > 8);
  }

  private loose(view: View, player: PlayerState, memory: BotMemory): PlayerCommand {
    const ball = view.ball;
    if (!ball) return NEUTRAL_COMMAND;

    if (view.chaser.get(player.team) === player.id) {
      const lead = { x: ball.x + ball.vx * 0.25, z: ball.z + ball.vz * 0.25 };
      return moveTo(player, lead, player.stamina > SPRINT_STAMINA, 0.2);
    }
    const target = this.shapeTarget(view, player, 0.3);
    return this.holdOrCollect(view, player, memory, target, distance(player, target) > 10);
  }

  private defend(view: View, player: PlayerState, memory: BotMemory, carrier: PlayerState): PlayerCommand {
    const decoy = nearest(player, view.decoys, (d) => d.team !== player.team);
    const fooled = decoy !== undefined && distance(player, decoy) < distance(player, carrier);
    const hidden = !isVisible(player, carrier);

    if (view.chaser.get(player.team) !== player.id || (hidden && !fooled)) {
      const target = this.shapeTarget(view, player, 0.25, -3);
      return this.holdOrCollect(view, player, memory, target, distance(player, target) > 10);
    }
    if (fooled) return moveTo(player, decoy, player.stamina > SPRINT_STAMINA, 0.2);

    const target = { x: carrier.x + carrier.vx * 0.15, z: carrier.z + carrier.vz * 0.15 };
    const gap = distance(player, carrier);
    const move = moveTo(player, target, player.stamina > SPRINT_STAMINA, 0.2);

    const ready = player.recovery === 0 && player.actionTicks === 0 && memory.tackleCooldown === 0;
    if (ready && carrier.role !== 'keeper' && gap <= this.settings.tackleRange && this.shouldDecide(view, player) && this.rng.next() < this.settings.tackleChance) {
      memory.tackleCooldown = this.settings.tackleCooldownTicks;
      const slide = gap > 2.2 && player.stamina >= ACTIONS.slide.stamina && this.rng.next() < 0.35;
      return slide ? { ...move, lob: true } : { ...move, shoot: true };
    }
    return move;
  }

  private withBall(view: View, player: PlayerState, memory: BotMemory): PlayerCommand {
    const { arena } = view;
    const sign = attackSign(player.team);
    const goal = { x: 0, z: sign * arena.halfLength };
    const goalDistance = distance(player, goal);

    const answer = this.answerCall(view, player, memory);
    if (answer) {
      memory.charging = false;
      return answer;
    }

    if (memory.charging) {
      const aim = direction(player, { x: memory.aimX, z: goal.z });
      const done = player.shootCharge >= memory.chargeTarget;
      if (done) memory.charging = false;
      return { ...NEUTRAL_COMMAND, moveX: aim.x, moveZ: aim.z, shoot: !done };
    }

    const nearestOpponent = nearest(player, view.players, (other) => isOpponentInSight(player, other));
    const pressured = nearestOpponent !== undefined && distance(player, nearestOpponent) < this.settings.pressureRange;

    if (this.shouldDecide(view, player)) {
      if (goalDistance <= this.settings.shootRange && (this.laneClear(view, player, goal) || goalDistance < 10)) {
        memory.charging = true;
        memory.chargeTarget = clamp(Math.round(18 + goalDistance * 1.4), 20, player.stats.fullChargeTicks);
        memory.aimX = (this.rng.next() * 2 - 1) * (arena.goalHalfWidth - 0.9);
        return { ...NEUTRAL_COMMAND, shoot: true, moveX: 0, moveZ: sign };
      }

      if (pressured) {
        const mate = this.bestPassTarget(view, player);
        if (mate) {
          const aim = this.noisy(direction(player, mate));
          return { ...NEUTRAL_COMMAND, moveX: aim.x, moveZ: aim.z, pass: true };
        }
        if (nearestOpponent && player.stamina >= ACTIONS.dash.stamina && this.rng.next() < 0.4) {
          const away = direction(nearestOpponent, player);
          const side = rotate(away.x, away.z, (this.rng.next() < 0.5 ? 1 : -1) * (Math.PI / 2));
          return { ...NEUTRAL_COMMAND, moveX: side.x, moveZ: side.z, trick: true };
        }
      }
    }

    return this.dribble(view, player, goal);
  }

  /**
   * Passes to a teammate who is calling for the ball. Whether to answer is rolled once when a call starts, so a bot
   * that ignores a call keeps ignoring it, and a bot that answers does so right away. A blocked lane is lobbed over.
   */
  private answerCall(view: View, player: PlayerState, memory: BotMemory): PlayerCommand | undefined {
    const caller = view.calling.get(player.team);
    if (!caller || caller.id === player.id) {
      memory.callSeen = false;
      return undefined;
    }
    if (!memory.callSeen) {
      memory.callSeen = true;
      memory.ignoringCall = this.rng.next() >= this.settings.callAnswerChance;
    }
    if (memory.ignoringCall || !this.shouldDecide(view, player)) return undefined;

    const aim = this.noisy(direction(player, caller));
    const blocked = !this.laneClear(view, player, caller);
    const far = distance(player, caller) > PASS_MAX;
    return { ...NEUTRAL_COMMAND, moveX: aim.x, moveZ: aim.z, pass: !(blocked || far), lob: blocked || far };
  }

  private dribble(view: View, player: PlayerState, goal: Point): PlayerCommand {
    const forward = direction(player, goal);
    let x = forward.x;
    let z = forward.z;

    for (const other of view.players) {
      if (other.team === player.team || other.down > 0) continue;
      const gap = distance(player, other);
      if (gap > 4 || gap < 1e-6) continue;
      const weight = (4 - gap) / 4;
      const away = direction(other, player);
      x += away.x * weight * 1.5;
      z += away.z * weight * 1.5;
    }

    const length = Math.hypot(x, z) || 1;
    return {
      ...NEUTRAL_COMMAND,
      moveX: x / length,
      moveZ: z / length,
      sprint: player.stamina > SPRINT_STAMINA,
    };
  }

  private laneClear(view: View, player: PlayerState, target: Point): boolean {
    return !view.players.some(
      (other) =>
        other.team !== player.team &&
        other.role === 'outfield' &&
        other.down === 0 &&
        distance(player, other) < distance(player, target) &&
        distanceToSegment(other, player, target) < SHOT_LANE_WIDTH,
    );
  }

  private bestPassTarget(view: View, player: PlayerState): PlayerState | undefined {
    const sign = attackSign(player.team);
    const asked = view.calling.get(player.team);
    let best: PlayerState | undefined;
    let bestScore = -Infinity;

    for (const mate of view.players) {
      if (mate.team !== player.team || mate.id === player.id || mate.role !== 'outfield' || mate.down > 0) continue;
      const gap = distance(player, mate);
      if (gap < PASS_MIN || gap > PASS_MAX || !this.laneClear(view, player, mate)) continue;

      const score = (mate.z - player.z) * sign * 0.5 - gap * 0.1 + (asked?.id === mate.id ? 12 : 0) + this.rng.next() * 2;
      if (score > bestScore) {
        best = mate;
        bestScore = score;
      }
    }
    return best;
  }

  private keeper(view: View, player: PlayerState): PlayerCommand {
    const memory = this.memoryOf(player.id);
    const sign = attackSign(player.team);
    const { arena } = view;

    if (player.carriedBallId !== null) return this.distribute(view, player, memory);
    memory.holdTicks = 0;
    memory.callSeen = false;

    const goalLineZ = -sign * arena.halfLength;
    const ball = view.ball;
    if (!ball) return NEUTRAL_COMMAND;

    if (!memory.keeperReady || (view.sim.tick + player.id) % this.settings.keeperReactionTicks === 0) {
      memory.keeperReady = true;
      const restingZ = goalLineZ + sign * 2.3;
      let targetX = clamp(ball.x * 0.3, -arena.goalHalfWidth + 0.5, arena.goalHalfWidth - 0.5);
      let targetZ = restingZ;
      let sprint = false;

      const towardGoal = ball.vz * -sign > 3;
      if (towardGoal) {
        const time = (restingZ - ball.z) / ball.vz;
        if (time > 0 && time < 1.5) {
          const crossing = ball.x + ball.vx * time + (this.rng.next() * 2 - 1) * this.settings.keeperReadErrorMetres;
          targetX = clamp(crossing, -arena.goalHalfWidth - 0.8, arena.goalHalfWidth + 0.8);
          targetZ = goalLineZ + sign * 1.2;
          sprint = true;
        }
      }

      const inArea =
        Math.abs(ball.x) < KEEPER.areaHalfWidth &&
        Math.abs(ball.z - goalLineZ) < KEEPER.areaDepth &&
        Math.hypot(ball.vx, ball.vz) < 3 &&
        ball.y < 1;
      if (inArea) {
        targetX = ball.x;
        targetZ = ball.z;
      }

      memory.keeperTargetX = targetX;
      memory.keeperTargetZ = targetZ;
      memory.keeperSprint = sprint;
    }

    return moveTo(player, { x: memory.keeperTargetX, z: memory.keeperTargetZ }, memory.keeperSprint, 0.3);
  }

  /** Answers a call for the ball like any other bot; otherwise holds it briefly, then passes or lobs to the most advanced teammate. */
  private distribute(view: View, player: PlayerState, memory: BotMemory): PlayerCommand {
    const answer = this.answerCall(view, player, memory);
    if (answer) return answer;

    memory.holdTicks++;
    if (memory.holdTicks < KEEPER_HOLD_TICKS) return NEUTRAL_COMMAND;

    const sign = attackSign(player.team);
    let best: PlayerState | undefined;
    for (const mate of view.players) {
      if (mate.team !== player.team || mate.role !== 'outfield' || mate.down > 0) continue;
      if (!best || (mate.z - best.z) * sign > 0) best = mate;
    }

    memory.holdTicks = 0;
    const fallback = { x: 0, z: sign * 10 };
    const target = best ?? fallback;
    const aim = this.noisy(direction(player, target));
    const far = distance(player, target) > KEEPER_LOB_DISTANCE;
    return { ...NEUTRAL_COMMAND, moveX: aim.x, moveZ: aim.z, pass: !far, lob: far };
  }
}
