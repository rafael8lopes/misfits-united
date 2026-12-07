import type { PlayerCommand } from '@spf/sim';
import { screenToWorld } from './camera-rig';

import { actions, useBindings } from './bindings';

/** Turns held keys into the simulation's per-tick command. */
export class KeyboardInput {
  private enabled = false;
  private readonly held = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one simulation tick still counts. */
  private readonly tapped = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('keydown', (event) => {
      if (
        !this.enabled ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !actions.some((action) => action !== 'pause' && useBindings.getState().keys[action].includes(event.code))
      )
        return;
      event.preventDefault();
      this.held.add(event.code);
      this.tapped.add(event.code);
    });
    target.addEventListener('keyup', (event) => this.held.delete(event.code));
    target.addEventListener('blur', () => this.clear());
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  private clear(): void {
    this.held.clear();
    this.tapped.clear();
  }

  read(cameraAlpha?: number): PlayerCommand {
    const { keys } = useBindings.getState();
    const down = (codes: readonly string[]): boolean => codes.some((code) => this.held.has(code) || this.tapped.has(code));
    const right = Number(down(keys.right)) - Number(down(keys.left));
    const up = Number(down(keys.up)) - Number(down(keys.down));
    const move = screenToWorld(right, up, cameraAlpha);
    const length = Math.hypot(move.x, move.z);

    const command: PlayerCommand = {
      moveX: length > 1 ? move.x / length : move.x,
      moveZ: length > 1 ? move.z / length : move.z,
      sprint: down(keys.sprint),
      pass: down(keys.pass),
      shoot: down(keys.shoot),
      power: down(keys.power),
      signature: down(keys.signature),
    };
    this.tapped.clear();
    return command;
  }
}
