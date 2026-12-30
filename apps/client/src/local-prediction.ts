import { findCharacter, KEEPER } from '@spf/content';
import type { Snapshot } from '@spf/protocol';
import {
  carriedBallPosition, clampToPitch, DEFAULT_ARENA, deriveStats, MOTION_EFFECTS, moveNormally, pushOutOfWalls,
  roleOf, steerPlayer, type PlayerCommand, type PlayerLook, type PlayerMotion, type PlayerView, type ViewState,
} from '@spf/sim';
import { lerp } from './blend';
import type { MatchViewState } from './match-source';

const HISTORY = 32;
const MAX_SMOOTH_DISTANCE = 1;
const CORRECTION_DECAY = 0.65;

interface Sample {
  readonly seq: number;
  readonly command: PlayerCommand;
}

interface Release {
  readonly id: number;
  readonly seq: number;
  readonly point: ReturnType<typeof carriedBallPosition>;
  /** Wait for the buffered world to reach the confirmed kick before handing the ball back. */
  until: number | null;
}

/** One ordinary human step. No collision resolution, ball physics, powers, sounds or match events. */
function stride(player: PlayerMotion, command: PlayerCommand, world: ViewState): number | null {
  for (const key of MOTION_EFFECTS) if (player.effects[key] > 0) player.effects[key]--;
  if (player.stumble > 0) player.stumble--;
  if (player.recovery > 0) player.recovery--;
  const pass = command.pass && !player.passHeld;
  const shootReleased = !command.shoot && player.shootHeld;
  player.passHeld = command.pass;
  player.shootHeld = command.shoot;
  const allowed = player.recovery === 0;
  const { moving, dirX, dirZ } = steerPlayer(player, command, { pass, shootReleased }, allowed);
  moveNormally(player, command, moving, dirX, dirZ);
  clampToPitch(player, DEFAULT_ARENA);
  pushOutOfWalls(world, player);
  clampToPitch(player, DEFAULT_ARENA);

  const ball = player.carriedBallId;
  if (!allowed || player.effects.mute || ball === null) {
    player.shotAim = null;
  } else if (pass || (shootReleased && player.shotAim)) {
    // Let the player turn on the next step. The server still decides whether the kick succeeds.
    player.shotAim = null;
    player.carriedBallId = null;
    return ball;
  }
  return null;
}

/** A local presentation layered over untouched, buffered server snapshots. */
export class LocalPrediction {
  private readonly pending: Sample[] = [];
  private readonly stats;
  private pose: PlayerMotion | null = null;
  private displayed: PlayerView | null = null;
  private release: Release | null = null;
  private latest: Snapshot | null = null;
  private resumeAfter = -1;
  private dx = 0;
  private dz = 0;

  constructor(private readonly index: number, private readonly look: PlayerLook) {
    this.stats = deriveStats((findCharacter(look.characterId) ?? KEEPER).attributes);
  }

  reset(waitForTick = -1): void {
    this.pending.length = 0;
    this.pose = this.displayed = this.release = this.latest = null;
    this.dx = this.dz = 0;
    this.resumeAfter = waitForTick;
  }

  step(newest: Snapshot, shown: Snapshot, seq: number, command: PlayerCommand): void {
    const { motion, view } = newest;
    const me = view.players[this.index];
    if (!motion || !me || newest.status.phase !== 'playing' || shown.status.phase !== 'playing') {
      this.reset();
      return;
    }
    if (newest.tick <= this.resumeAfter) return;
    const ack = motion.lastAppliedSeq ?? -1;
    const previous = this.latest;
    if (previous && (previous.motion?.gaps !== motion.gaps || newest.tick - previous.tick > HISTORY)) this.reset();
    this.latest = newest;
    while (this.pending.length && this.pending[0]!.seq <= ack) this.pending.shift();
    if (this.pending.length >= HISTORY) {
      this.reset(newest.tick);
      return;
    }

    if (this.release) {
      const release = this.release;
      const { carriedBallId } = motion;
      const expired = !view.balls.some(({ id }) => id === release.id);
      // Losing the ball before the release input reaches the server cancels the request.
      const lost = carriedBallId === null && ack < release.seq;
      const rejected = carriedBallId !== null && (ack >= release.seq || carriedBallId !== release.id);
      if (carriedBallId === null) release.until ??= newest.tick;
      if (expired || lost || rejected || (release.until !== null && shown.tick >= release.until)) this.release = null;
    }

    if (me.down || me.vomiting || me.action !== 'none') {
      this.reset();
      this.latest = newest;
      this.displayed = me;
      return;
    }

    if (!this.pose || newest !== previous) {
      // Always rebase on a new server tick, even if it repeated the same input during a stall.
      this.pose = {
        ...motion, team: this.look.team, role: roleOf(this.look.slot), stats: this.stats,
        x: me.x, z: me.z, facingX: me.facingX, facingZ: me.facingZ, sprintLocked: newest.self.sprintLocked,
        effects: { ...motion.effects }, shotAim: motion.shotAim && { ...motion.shotAim },
      };
      for (const sample of this.pending) this.apply(sample, view);
      // Compare at the same sequence, before sampling the next stride. Never smooth aim or hard corrections.
      this.dx = this.displayed ? this.displayed.x - this.pose.x : 0;
      this.dz = this.displayed ? this.displayed.z - this.pose.z : 0;
      if (motion.recovery || Math.hypot(this.dx, this.dz) > MAX_SMOOTH_DISTANCE) this.dx = this.dz = 0;
    }

    const sample = { seq, command };
    this.pending.push(sample);
    this.dx *= CORRECTION_DECAY;
    this.dz *= CORRECTION_DECAY;
    this.apply(sample, view);
    const p = this.pose;
    this.displayed = {
      ...me, x: p.x + this.dx, z: p.z + this.dz, facingX: p.facingX, facingZ: p.facingZ,
      speed: Math.hypot(p.vx, p.vz), charging: !!p.shotAim, carrying: p.carriedBallId !== null,
    };
  }

  private apply({ seq, command }: Sample, world: ViewState): void {
    const p = this.pose!;
    const id = stride(p, command, world);
    if (id !== null && !this.release) {
      const point = carriedBallPosition({ ...p, x: p.x + this.dx, z: p.z + this.dz }, DEFAULT_ARENA);
      this.release = { id, seq, point, until: null };
    }
  }

  overlay(world: ViewState, next: Snapshot | undefined, amount: number): MatchViewState {
    const me = this.displayed;
    if (!me || !this.latest) return world;
    const players = world.players.slice();
    players[this.index] = me;
    const id = this.release?.id ?? this.pose?.carriedBallId;
    if (id === null || id === undefined) return { ...world, players };

    const point = this.release?.point ?? carriedBallPosition(me, DEFAULT_ARENA);
    const balls = world.balls.slice();
    const at = balls.findIndex((ball) => ball.id === id);
    const ball = balls[at] ?? this.latest.view.balls.find((ball) => ball.id === id);
    if (!ball) return { ...world, players };
    // The last buffered pose may be mid-turn. Interpolate from the saved release point instead.
    const flight = next && this.release?.until != null && next.tick >= this.release.until
      ? next.view.balls.find((ball) => ball.id === id) : undefined;
    balls[at < 0 ? balls.length : at] = flight ? {
      ...flight, x: lerp(point.x, flight.x, amount), y: lerp(point.y, flight.y, amount), z: lerp(point.z, flight.z, amount),
    } : { ...ball, ...point, vx: 0, vz: 0 };
    return { ...world, players, balls, localBall: { id, attached: !this.release } };
  }
}
