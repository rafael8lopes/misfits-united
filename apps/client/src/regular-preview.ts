import type { ArcRotateCamera, Scene } from './babylon';
import { KEEPER } from '@spf/content';
import { PLAYER } from '@spf/sim';
import { resetCamera } from './camera';
import { CELEBRATION_POSE } from './character-model';
import { showcasePose } from './goal-reactions';
import { Materials } from './materials';
import { PlayerModels } from './player-models';

const STAGE_Z = 9;
const INITIAL_BEAT: Readonly<Record<string, number>> = {
  volt: 0.62,
  brick: 0.91,
  ember: 0.4,
  mist: 0.28,
  tundra: 0.72,
  keeper: 0.48,
};

/** The roster borrows the pitch while no simulation is running. Reuse its lighting and canvas. */
export class RegularPreview {
  private readonly materials;
  private readonly model;
  private readonly shadow;
  private seconds;
  private stillBounds: DOMRect | undefined;
  playing = true;

  constructor(
    scene: Scene,
    private readonly camera: ArcRotateCamera,
    private readonly frame: HTMLElement,
    private readonly characterId: string,
    number: number,
  ) {
    this.materials = new Materials(scene);
    const models = new PlayerModels(scene, this.materials);
    this.model = models.player('regular', characterId, 0, characterId === KEEPER.id, number);
    this.shadow = models.shadow(PLAYER.radius);
    this.shadow.position.set(0, 0.025, STAGE_Z);
    this.seconds = INITIAL_BEAT[characterId] ?? 0;
  }

  /** Return true when scrolling or reflow moves the transparent part of the gallery. */
  update(dt: number): boolean {
    const { frame, camera, characterId } = this;
    const bounds = frame.getBoundingClientRect();
    const { left, top, width, height } = bounds;
    const last = this.stillBounds;
    const moved = !last || left !== last.left || top !== last.top || width !== last.width || height !== last.height;
    this.stillBounds = this.playing ? undefined : bounds;
    // Fit a full pose inside the transparent column, even when the profile stacks below it.
    const units = Math.max(3.2 / Math.max(1, width), 3.8 / Math.max(1, height));
    const x = units * (left + width / 2 - window.innerWidth / 2);
    const y = units * (top + height / 2 - window.innerHeight / 2);
    camera.alpha = Math.PI / 2;
    camera.beta = 1.37;
    camera.radius = (units * window.innerHeight) / (2 * Math.tan(camera.fov / 2));
    camera.target.set(x, 1.49 + y * Math.sin(camera.beta), STAGE_Z - y * Math.cos(camera.beta));
    if (!moved && !this.playing) return false;
    if (this.playing) this.seconds += Math.min(dt, 0.1);
    const pose = showcasePose(characterId, this.seconds);
    this.model.update(0, STAGE_Z, -0.12, CELEBRATION_POSE, dt, pose);
    this.shadow.scaling.setAll(1 / (1 + (pose.jump ?? 0)));
    return moved;
  }

  dispose() {
    this.model.dispose();
    this.shadow.dispose();
    this.materials.dispose();
    resetCamera(this.camera);
  }
}
