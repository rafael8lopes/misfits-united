import { STICK_DEAD_ZONE } from '@spf/sim';
import { create } from 'zustand';

// Standard Gamepad API positions. The physical layout is the same across pads.
const buttons = {
  pass: 1 << 0,
  shoot: 1 << 1,
  power: 1 << 2,
  signature: 1 << 3,
  sprint: 1 << 7,
  pause: 1 << 9,
  up: 1 << 12,
  down: 1 << 13,
  left: 1 << 14,
  right: 1 << 15,
};

export const xbox = { pass: 'A', shoot: 'B', power: 'X', signature: 'Y', sprint: 'RT', pause: 'Menu' };
const playStation = { pass: '×', shoot: '○', power: '□', signature: '△', sprint: 'R2', pause: 'Options' };
const nintendo = { pass: 'B', shoot: 'A', power: 'Y', signature: 'X', sprint: 'ZR', pause: '+' };

function labels(id: string) {
  if (/054c|playstation|dualshock|dualsense|sony/i.test(id)) return playStation;
  if (/057e|nintendo|switch pro/i.test(id)) return nintendo;
  return xbox;
}

/** Only device changes belong in React. Stick and button samples stay in the input loop. */
interface ControllerState {
  available: boolean;
  connected: typeof xbox | null;
  active: boolean;
}

export const useGamepad = create<ControllerState>(() => ({
  available: typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function',
  connected: null,
  active: false,
}));

export function markKeyboardActive(): void {
  if (useGamepad.getState().active) useGamepad.setState({ active: false });
}

export type Direction = 'up' | 'down' | 'left' | 'right';
type PadAction = Direction | 'select' | 'back' | 'pause' | 'disconnect';
export type PadState = Pick<Gamepad, 'index' | 'id' | 'mapping' | 'connected' | 'buttons' | 'axes'>;

function sample(pad: PadState) {
  let held = 0;
  for (let i = 0; i < 16; i++) {
    const button = pad.buttons[i];
    if (button && (button.pressed || button.value >= 0.5)) held |= 1 << i;
  }
  let right = Number(!!(held & buttons.right)) - Number(!!(held & buttons.left));
  let up = Number(!!(held & buttons.up)) - Number(!!(held & buttons.down));
  if (!right && !up) {
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    const length = Math.hypot(x, y);
    if (length > STICK_DEAD_ZONE) {
      // Remove drift radially and rescale the remaining travel to the full speed range.
      const scale = (Math.min(length, 1) - STICK_DEAD_ZONE) / ((1 - STICK_DEAD_ZONE) * length);
      right = x * scale;
      up = -y * scale;
    }
  }
  return { pad, held, right, up, inUse: !!(held || right || up) };
}

function direction(right: number, up: number): Direction | null {
  if (Math.max(Math.abs(right), Math.abs(up)) < 0.45) return null;
  if (Math.abs(right) > Math.abs(up)) return right > 0 ? 'right' : 'left';
  return up > 0 ? 'up' : 'down';
}

export class GamepadInput {
  private index: number | undefined;
  private previous = 0;
  private held = 0;
  private tapped = 0;
  private lastDirection: Direction | null = null;
  private repeatAt = 0;
  right = 0;
  up = 0;

  clear(blurred = false): void {
    this.held = this.tapped = 0;
    this.right = this.up = 0;
    // Buttons held while another tab had focus must be released first.
    if (blurred) this.previous = 0xffff;
  }

  /** Sample once per animation frame, including menus and paused frames. */
  poll(pads: readonly (PadState | null)[], now: number, playing: boolean): PadAction | null {
    let current: ReturnType<typeof sample> | undefined;
    // Prefer a pad with input, keeping the previous pad on ties.
    for (const pad of pads) {
      if (!pad?.connected || pad.mapping !== 'standard') continue;
      const next = sample(pad);
      if (!current || (next.inUse && !current.inUse) || (next.inUse === current.inUse && pad.index === this.index))
        current = next;
    }

    if (this.index !== current?.pad.index) {
      const lost = this.index !== undefined && useGamepad.getState().active && !pads[this.index]?.connected;
      this.clear();
      this.previous = 0;
      this.lastDirection = null;
      this.index = current?.pad.index;
      useGamepad.setState({ connected: current ? labels(current.pad.id) : null, active: false });
      if (lost) return 'disconnect';
    }
    if (!current) return null;
    const { held, right, up } = current;
    const pressed = held & ~this.previous;
    this.previous = held;
    const move = direction(right, up);
    const changed = move !== this.lastDirection;
    this.lastDirection = move;
    const startedMoving = (right || up) && (changed || (playing && !this.right && !this.up));
    if ((pressed || startedMoving) && !useGamepad.getState().active) useGamepad.setState({ active: true });

    if (playing) {
      this.right = right;
      this.up = up;
      // Running into a pause or the final whistle shouldn't move menu focus.
      this.repeatAt = Infinity;
      // A held menu selection must be released before it can count as a pass.
      this.held = (this.held | pressed) & held;
      this.tapped |= pressed;
    }
    if (pressed & buttons.pause) return 'pause';
    if (playing) return null;
    if (pressed & buttons.shoot) return 'back';
    if (pressed & buttons.pass) return 'select';
    if (move && (changed || now >= this.repeatAt)) {
      this.repeatAt = now + (changed ? 350 : 125);
      return move;
    }
    return null;
  }

  readButtons() {
    const pressed = this.tapped;
    const down = this.held | pressed;
    this.tapped = 0;
    return {
      pass: !!(down & buttons.pass),
      shoot: !!(down & buttons.shoot),
      power: !!(down & buttons.power),
      signature: !!(down & buttons.signature),
      sprint: !!(down & buttons.sprint),
      left: !!(down & buttons.left),
      right: !!(down & buttons.right),
      pressedLeft: !!(pressed & buttons.left),
      pressedRight: !!(pressed & buttons.right),
      up: !!(down & buttons.up),
      down: !!(down & buttons.down),
    };
  }
}
