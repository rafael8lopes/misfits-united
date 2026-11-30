import { Matrix, Vector3, type AbstractEngine, type Scene } from '@babylonjs/core';
import { edgeIndicator } from './edge-indicator';

const MARGIN_PX = 48;
const TARGET_HEIGHT = 0.9;

/** Points to the controlled character with an arrow on the screen edge while it is out of view (A19). */
export class OffscreenArrow {
  private readonly element: HTMLElement;

  constructor(
    private readonly engine: AbstractEngine,
    private readonly scene: Scene,
  ) {
    const element = document.getElementById('offscreen-arrow');
    if (!element) throw new Error('Missing #offscreen-arrow element');
    this.element = element;
  }

  update(x: number, z: number): void {
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    const camera = this.scene.activeCamera;
    if (!camera) return;

    const screen = Vector3.Project(new Vector3(x, TARGET_HEIGHT, z), Matrix.Identity(), this.scene.getTransformMatrix(), camera.viewport.toGlobal(width, height));
    const scale = width / window.innerWidth;
    const arrow = edgeIndicator(screen.x, screen.y, width, height, MARGIN_PX * scale);
    if (!arrow) {
      this.hide();
      return;
    }
    this.element.hidden = false;
    this.element.style.transform = `translate(${arrow.x / scale}px, ${arrow.y / scale}px) rotate(${arrow.angle}rad)`;
  }

  hide(): void {
    this.element.hidden = true;
  }
}
