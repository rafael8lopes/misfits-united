import type { ArcRotateCamera } from '@babylonjs/core';
import { attackSign, clamp, DEFAULT_ARENA, MATCH, TICK_RATE, type GoalView, type PlayerLook, type PlayerView } from '@spf/sim';
import { CAMERA_BETA } from './camera-rig';
import { chooseReactions, type GoalPose } from './goal-reactions';

const DURATION = MATCH.celebrationTicks / TICK_RATE;
const CLOSE_RADIUS = 8.2;

function ease(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

const turn = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** For an own goal, show the celebration of the nearest attacker without crediting a scorer. */
function nearestAttacker(goal: GoalView, players: readonly PlayerView[], looks: readonly PlayerLook[]): number {
  const z = attackSign(goal.team) * DEFAULT_ARENA.halfLength;
  let best = -1;
  let distance = Infinity;
  players.forEach((p, id) => {
    const d = Math.hypot(p.x, p.z - z);
    if (looks[id]?.team === goal.team && d < distance) {
      best = id;
      distance = d;
    }
  });
  return best;
}

/** Find a clear sightline across the pitch, avoiding nearby players and the net. */
function cameraAngle(focus: PlayerView, players: readonly PlayerView[], start: number): number {
  let best = start;
  let lowestCost = Infinity;
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16;
    const x = Math.cos(angle);
    const z = Math.sin(angle);
    if (Math.abs(focus.x + x * CLOSE_RADIUS) > DEFAULT_ARENA.halfWidth ||
        Math.abs(focus.z + z * CLOSE_RADIUS) > DEFAULT_ARENA.halfLength) continue;
    const delta = turn(angle - start);
    let cost = Math.abs(delta) + delta ** 2;
    for (const p of players) {
      if (p === focus) continue;
      const dx = p.x - focus.x;
      const dz = p.z - focus.z;
      const depth = dx * x + dz * z;
      if (depth > CLOSE_RADIUS || depth < -8) continue;
      const sideways = Math.abs(dx * z - dz * x);
      cost += Math.max(0, 1.45 - sideways) * (depth > 0 ? 14 : 3);
    }
    if (cost < lowestCost) {
      best = start + delta;
      lowestCost = cost;
    }
  }
  return best;
}

/** One camera move and one set of reactions for the entire goal stoppage. */
export class GoalCelebration {
  readonly tick: number;
  private readonly focusId: number;
  private readonly start;
  private readonly focus;
  private readonly angle;
  private readonly reactions;
  private seconds = 0;

  constructor(
    goal: GoalView,
    players: readonly PlayerView[],
    looks: readonly PlayerLook[],
    camera: ArcRotateCamera,
  ) {
    const id = goal.scorerId ?? nearestAttacker(goal, players, looks);
    this.tick = goal.tick;
    this.focusId = id;
    this.focus = players[id];
    this.start = { alpha: camera.alpha, radius: camera.radius, x: camera.target.x, z: camera.target.z };
    this.angle = this.focus ? cameraAngle(this.focus, players, camera.alpha) : camera.alpha;
    this.reactions = chooseReactions({ ...goal, scorerId: id }, looks);
  }

  update(camera: ArcRotateCamera, elapsedTicks: number): void {
    this.seconds = elapsedTicks / TICK_RATE;
    const { focus, start, seconds } = this;
    if (!focus) return;
    // Pan first so even a long-range scorer is in frame before we get close.
    const pan = ease(seconds / 0.53);
    const out = ease((seconds - DURATION + 0.55) / 0.55);
    const zoom = ease((seconds - 0.1) / 0.72) * (1 - out);
    const tilt = ease((seconds - 0.34) / 0.5) * (1 - out);
    camera.target.set(start.x + (focus.x - start.x) * pan, 1.32 * zoom, start.z + (focus.z - start.z) * pan);
    camera.alpha = start.alpha + (this.angle - start.alpha) * pan * (1 - out);
    camera.beta = CAMERA_BETA + (1.42 - CAMERA_BETA) * tilt;
    camera.radius = start.radius + (CLOSE_RADIUS - start.radius) * zoom;
  }

  pose(id: number, player: PlayerView, yaw: number): { yaw: number; pose: GoalPose } | undefined {
    const reaction = this.reactions[id];
    if (!reaction) return;
    const { focus, seconds } = this;
    const facing = !focus || id === this.focusId
      ? Math.PI / 2 - this.angle
      : Math.atan2(focus.x - player.x, focus.z - player.z);
    return {
      yaw: yaw + turn(facing - yaw) * ease(seconds / 0.4),
      pose: { ...reaction.move(seconds + reaction.offset), expression: reaction.expression },
    };
  }
}
