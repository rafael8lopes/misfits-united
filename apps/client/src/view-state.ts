import type { ActionKind, PickupKind, Simulation, TeamId } from '@spf/sim';
import { PLAYER, TICK_RATE } from '@spf/sim';

export interface PlayerView {
  readonly x: number;
  readonly z: number;
  readonly facingX: number;
  readonly facingZ: number;
  /** Metres per second. */
  readonly speed: number;
  readonly action: ActionKind | 'none';
  /** Holding a ball, so passes and shots go where the player faces. */
  readonly carrying: boolean;
  readonly charging: boolean;
  readonly kicking: boolean;
  /** Asking a teammate for a pass. */
  readonly calling: boolean;
  readonly down: boolean;
  readonly immune: boolean;
  readonly shield: boolean;
  readonly invisible: boolean;
  readonly star: boolean;
}

interface BallView {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly meteor: boolean;
}

export interface PickupView {
  readonly id: number;
  readonly kind: PickupKind;
  readonly x: number;
  readonly z: number;
  /** True in the last seconds before it vanishes, so it can blink. */
  readonly expiring: boolean;
}

export interface WallView {
  readonly id: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
}

export interface DecoyView {
  readonly id: number;
  readonly team: TeamId;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
}

/** A cheap copy of the parts of the simulation state the renderer draws. The renderer only ever reads. */
export interface ViewState {
  readonly players: readonly PlayerView[];
  readonly balls: readonly BallView[];
  readonly pickups: readonly PickupView[];
  readonly walls: readonly WallView[];
  readonly decoys: readonly DecoyView[];
}

/** Ticks of a fresh kick during which the kicking leg is drawn mid-swing. */
const KICK_POSE_TICKS = 8;
/** Pickups blink for this long before they expire. */
const EXPIRING_TICKS = 3 * TICK_RATE;

export function captureView(sim: Simulation): ViewState {
  const { world } = sim;
  const meteors = new Set(world.meteors.map((m) => m.ballId));

  return {
    players: sim.players.map((p) => ({
      x: p.x,
      z: p.z,
      facingX: p.facingX,
      facingZ: p.facingZ,
      speed: Math.hypot(p.vx, p.vz),
      action: p.action,
      carrying: p.carriedBallId !== null,
      charging: p.carriedBallId !== null && p.shootCharge > 0,
      calling: p.calling,
      kicking: p.kickLockout >= PLAYER.kickLockoutTicks - KICK_POSE_TICKS,
      down: p.down > 0,
      immune: p.immunity > 0,
      shield: p.effects.shield > 0,
      invisible: p.effects.invisible > 0,
      star: p.star,
    })),
    balls: sim.balls.map(({ id, x, y, z, vx, vz }) => ({ id, x, y, z, vx, vz, meteor: meteors.has(id) })),
    pickups: world.pickups.map((p) => ({ id: p.id, kind: p.kind, x: p.x, z: p.z, expiring: p.ticksLeft < EXPIRING_TICKS })),
    walls: world.walls.map(({ id, minX, maxX, minZ, maxZ, height }) => ({ id, minX, maxX, minZ, maxZ, height })),
    decoys: world.decoys.map(({ id, team, x, z, vx, vz }) => ({ id, team, x, z, vx, vz })),
  };
}
