import type { PlayerCommand } from '@spf/sim';
import { actions, useBindings } from './bindings';
import { screenToWorld } from './camera-rig';
import { GamepadInput, markKeyboardActive, type PadState } from './gamepad';

/** Combines local input devices into one camera-relative command per simulation tick. */
export class GameInput {
  private readonly pad = new GamepadInput();
  private enabled = false;
  private readonly held = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one simulation tick still counts. */
  private readonly tapped = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('pointerdown', markKeyboardActive);
    target.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (!event.repeat) markKeyboardActive();
      if (!this.enabled) return;
      const { keys } = useBindings.getState();
      if (!actions.some((action) => action !== 'pause' && keys[action].includes(event.code))) return;
      event.preventDefault();
      this.held.add(event.code);
      this.tapped.add(event.code);
    });
    target.addEventListener('keyup', (event) => this.held.delete(event.code));
    target.addEventListener('blur', () => this.clear(true));
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  pollGamepad(pads: readonly (PadState | null)[], now: number) {
    return this.pad.poll(pads, now, this.enabled);
  }

  private clear(blurred = false): void {
    this.held.clear();
    this.tapped.clear();
    this.pad.clear(blurred);
  }

  read(cameraAlpha?: number): PlayerCommand {
    const { keys } = useBindings.getState();
    const down = (codes: readonly string[]): boolean => codes.some((code) => this.held.has(code) || this.tapped.has(code));
    const right = Number(down(keys.right)) - Number(down(keys.left));
    const up = Number(down(keys.up)) - Number(down(keys.down));
    const pad = this.pad.readButtons();
    const move = right || up ? screenToWorld(right, up, cameraAlpha) : screenToWorld(this.pad.right, this.pad.up, cameraAlpha);
    const length = Math.hypot(move.x, move.z);

    const command: PlayerCommand = {
      moveX: length > 1 ? move.x / length : move.x,
      moveZ: length > 1 ? move.z / length : move.z,
      sprint: pad.sprint || down(keys.sprint),
      pass: pad.pass || down(keys.pass),
      shoot: pad.shoot || down(keys.shoot),
      power: pad.power || down(keys.power),
      signature: pad.signature || down(keys.signature),
    };
    this.tapped.clear();
    return command;
  }
}
