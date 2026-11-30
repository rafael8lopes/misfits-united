import { ArcRotateCamera, Scene, Vector3 } from '@babylonjs/core';
import { CAMERA_ALPHA, CAMERA_BETA, CAMERA_FOV, computeRigPose, smooth } from './camera-rig';
import type { ViewState } from './match-view';

const FOLLOW_RATE = 6;
const ZOOM_RATE = 2.5;

export function createCamera(scene: Scene): ArcRotateCamera {
  const camera = new ArcRotateCamera('camera', CAMERA_ALPHA, CAMERA_BETA, 45, Vector3.Zero(), scene);
  camera.fov = CAMERA_FOV;
  camera.minZ = 1;
  camera.maxZ = 400;
  return camera;
}

/** Eases the camera toward the pose computed from the interpolated view. Cosmetic only; the simulation never reads it. */
export function followAction(camera: ArcRotateCamera, view: ViewState, dtSeconds: number, snap: boolean): void {
  const ball = view.balls[0];
  const player = view.players[0];
  if (!ball || !player) return;

  const pose = computeRigPose({ ball, player });
  const follow = snap ? 1 : 1 - Math.exp(-FOLLOW_RATE * dtSeconds);
  camera.target.x += (pose.x - camera.target.x) * follow;
  camera.target.z += (pose.z - camera.target.z) * follow;
  camera.radius = snap ? pose.radius : smooth(camera.radius, pose.radius, ZOOM_RATE, dtSeconds);
}
