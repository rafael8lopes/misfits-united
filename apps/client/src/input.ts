import { quantiseCommand } from '@spf/protocol';
import type { DigitalAim, PlayerCommand } from '@spf/sim';
import { actions, useBindings } from './bindings';
import { screenToWorld } from './camera-rig';
import { GamepadInput, markKeyboardActive, type PadState } from './gamepad';

interface Directions {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  pressedLeft: boolean;
  pressedRight: boolean;
}

/** Combines local input devices into one camera-relative command per simulation tick. */
export class GameInput {
  private readonly pad = new GamepadInput();
  private enabled = false;
  private readonly held = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one simulation tick still counts. */
  private readonly tapped = new Set<string>();
  /** Horizontal directions held before Shoot are part of the run until released. */
  private runningLeft = false;
  private runningRight = false;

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
      if (!event.repeat) this.tapped.add(event.code);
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
    this.runningLeft = this.runningRight = false;
    this.pad.clear(blurred);
  }

  private digitalAim({ left, right, up, down, pressedLeft, pressedRight }: Directions, shoot: boolean): DigitalAim {
    // A release and re-press can both happen between reads, even if the direction still looks held.
    this.runningLeft = left && (!shoot || (this.runningLeft && !pressedLeft));
    this.runningRight = right && (!shoot || (this.runningRight && !pressedRight));
    const leftTurn = left && !this.runningLeft;
    const rightTurn = right && !this.runningRight;
    return {
      turn: leftTurn === rightTurn ? 0 : leftTurn ? -1 : 1,
      advance: this.runningLeft !== this.runningRight || up !== down,
    };
  }

  read(cameraAlpha?: number): PlayerCommand {
    const { keys } = useBindings.getState();
    const down = (codes: readonly string[]): boolean => codes.some((code) => this.held.has(code) || this.tapped.has(code));
    const keyboard = {
      left: down(keys.left), right: down(keys.right), up: down(keys.up), down: down(keys.down),
      pressedLeft: keys.left.some((code) => this.tapped.has(code)),
      pressedRight: keys.right.some((code) => this.tapped.has(code)),
    };
    const right = Number(keyboard.right) - Number(keyboard.left);
    const up = Number(keyboard.up) - Number(keyboard.down);
    const pad = this.pad.readButtons();
    const shoot = pad.shoot || down(keys.shoot);
    const directions = keyboard.left || keyboard.right || keyboard.up || keyboard.down ? keyboard : pad;
    const digital = directions.left || directions.right || directions.up || directions.down;
    const aim = this.digitalAim(directions, shoot);
    const move = right || up ? screenToWorld(right, up, cameraAlpha) : screenToWorld(this.pad.right, this.pad.up, cameraAlpha);
    const length = Math.hypot(move.x, move.z);

    const command: PlayerCommand = {
      moveX: length > 1 ? move.x / length : move.x,
      moveZ: length > 1 ? move.z / length : move.z,
      sprint: pad.sprint || down(keys.sprint),
      pass: pad.pass || down(keys.pass),
      shoot,
      // When all directions are up, a short digital tap can still have steps left.
      ...(shoot && (digital || !length) ? { aim } : {}),
      power: pad.power || down(keys.power),
      signature: pad.signature || down(keys.signature),
    };
    this.tapped.clear();
    // Use the same stick target and movement thresholds in local and network matches.
    return shoot && !command.aim ? quantiseCommand(command) : command;
  }
}
