import { clamp } from '@spf/sim';

/** Fixed camera yaw (Babylon ArcRotateCamera alpha) and tilt. Movement input is converted using the same yaw. */
export const CAMERA_ALPHA = -Math.PI / 4;

export function teamCameraAlpha(team: 0 | 1): number {
  return team === 1 ? CAMERA_ALPHA + Math.PI : CAMERA_ALPHA;
}

export const CAMERA_BETA = Math.PI / 3.6;
export const CAMERA_FOV = 0.55;

const MIN_RADIUS = 46;
const MAX_RADIUS = 72;
/** Extra distance per metre between the ball and the controlled character. */
const ZOOM_PER_METRE = 0.9;
const LOOK_AHEAD_SECONDS = 0.25;
const MAX_LOOK_AHEAD = 6;

export interface RigInput {
  readonly ball: { readonly x: number; readonly z: number; readonly vx: number; readonly vz: number };
  readonly player: { readonly x: number; readonly z: number };
}

export interface RigPose {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/**
 * Frames the ball (carried or loose) with a look-ahead in its direction of travel, and zooms out to keep the
 * controlled character in view. The ball is always the focus, so it never leaves the frame.
 */
export function computeRigPose({ ball, player }: RigInput): RigPose {
  const aheadX = clamp(ball.vx * LOOK_AHEAD_SECONDS, -MAX_LOOK_AHEAD, MAX_LOOK_AHEAD);
  const aheadZ = clamp(ball.vz * LOOK_AHEAD_SECONDS, -MAX_LOOK_AHEAD, MAX_LOOK_AHEAD);
  const distance = Math.hypot(ball.x - player.x, ball.z - player.z);
  return {
    x: ball.x + aheadX,
    z: ball.z + aheadZ,
    radius: clamp(MIN_RADIUS + distance * ZOOM_PER_METRE, MIN_RADIUS, MAX_RADIUS),
  };
}

/** Frame-rate independent exponential smoothing toward a target. */
export function smooth(current: number, target: number, rate: number, dtSeconds: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dtSeconds));
}

/**
 * Converts screen-space input (up/right in [-1, 1]) to world axes for the camera yaw `alpha`,
 * so "up" always moves away from the camera.
 */
export function screenToWorld(right: number, up: number, alpha: number = CAMERA_ALPHA): { x: number; z: number } {
  const forwardX = -Math.cos(alpha);
  const forwardZ = -Math.sin(alpha);
  return {
    x: forwardX * up + forwardZ * right,
    z: forwardZ * up - forwardX * right,
  };
}
