import { ArcRotateCamera, Scene, Vector3 } from './babylon';
import { CAMERA_ALPHA, CAMERA_BETA, CAMERA_FOV, computeRigPose, smooth } from './camera-rig';
import type { MatchViewState } from './match-source';

const FOLLOW_RATE = 6;
const ZOOM_RATE = 2.5;
const MENU_RADIUS = 60;

export function createCamera(scene: Scene): ArcRotateCamera {
  const camera = new ArcRotateCamera('camera', CAMERA_ALPHA, CAMERA_BETA, MENU_RADIUS, Vector3.Zero(), scene);
  camera.fov = CAMERA_FOV;
  camera.minZ = 1;
  camera.maxZ = 400;
  return camera;
}

/** Frames the whole pitch for the menu. */
export function resetCamera(camera: ArcRotateCamera): void {
  camera.alpha = CAMERA_ALPHA;
  camera.beta = CAMERA_BETA;
  camera.target.set(0, 0, 0);
  camera.radius = MENU_RADIUS;
}

/**
 * Eases the camera toward the pose computed from the interpolated view. Cosmetic only; the simulation never
 * reads it. It follows the ball and zooms out to keep the controlled player in view.
 */
export function followAction(
  camera: ArcRotateCamera,
  view: MatchViewState,
  controlled: number | null,
  dtSeconds: number,
  snap: boolean,
): void {
  const ball = view.balls.find(({ id }) => id === view.localBall?.id) ?? view.balls[0];
  if (!ball) return;
  // A spectator has no character to keep in view, so the ball alone sets the framing.
  const player = (controlled === null ? undefined : view.players[controlled]) ?? ball;

  const pose = computeRigPose({ ball, player });
  if (snap) {
    camera.target.x = pose.x;
    camera.target.z = pose.z;
    camera.radius = pose.radius;
    return;
  }
  camera.target.x = smooth(camera.target.x, pose.x, FOLLOW_RATE, dtSeconds);
  camera.target.z = smooth(camera.target.z, pose.z, FOLLOW_RATE, dtSeconds);
  camera.radius = smooth(camera.radius, pose.radius, ZOOM_RATE, dtSeconds);
}
