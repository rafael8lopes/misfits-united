import type { ArcRotateCamera } from '@babylonjs/core';
import { CAMERA_FOV } from './camera-rig';

const SHAKE_DECAY_PER_SECOND = 7;
const PUNCH_DECAY_PER_SECOND = 5;
/** Largest screen offset of a full-strength shake, as a fraction of the view. */
const MAX_SHAKE_OFFSET = 0.03;
/** Largest narrowing of the field of view for a full-strength punch. */
const MAX_PUNCH = 0.1;

/**
 * Brief shake and zoom punch for power shots and signature powers. It only moves the camera's screen offset and
 * field of view, so it never fights the follow smoothing and never touches the simulation.
 */
export class CameraFx {
  private shake = 0;
  private punch = 0;

  /** Strengths are in [0, 1]. A stronger effect replaces a weaker one that is still playing. */
  trigger(shake: number, punch: number): void {
    this.shake = Math.max(this.shake, shake);
    this.punch = Math.max(this.punch, punch);
  }

  apply(camera: ArcRotateCamera, dtSeconds: number, reducedShake: boolean): void {
    // Clear active effects too, so they cannot resume when the preference changes.
    if (reducedShake) return this.reset(camera);

    this.shake *= Math.exp(-SHAKE_DECAY_PER_SECOND * dtSeconds);
    this.punch *= Math.exp(-PUNCH_DECAY_PER_SECOND * dtSeconds);
    if (this.shake < 0.001) this.shake = 0;
    if (this.punch < 0.001) this.punch = 0;

    const offset = this.shake * MAX_SHAKE_OFFSET;
    camera.targetScreenOffset.set((Math.random() * 2 - 1) * offset, (Math.random() * 2 - 1) * offset);
    camera.fov = CAMERA_FOV * (1 - this.punch * MAX_PUNCH);
  }

  reset(camera: ArcRotateCamera): void {
    this.shake = 0;
    this.punch = 0;
    camera.targetScreenOffset.set(0, 0);
    camera.fov = CAMERA_FOV;
  }
}
