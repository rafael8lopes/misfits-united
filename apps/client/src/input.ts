import { NEUTRAL_COMMAND, type PlayerCommand } from '@spf/sim';
import { screenToWorld } from './camera-rig';

const MOVE_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
} as const;

const SPRINT_KEYS = ['ShiftLeft', 'ShiftRight'];
const PASS_KEY = 'KeyJ';
const SHOOT_KEY = 'KeyK';
const LOB_KEY = 'KeyL';
const TRICK_KEY = 'Space';

const HANDLED = new Set<string>([...Object.values(MOVE_KEYS).flat(), ...SPRINT_KEYS, PASS_KEY, SHOOT_KEY, LOB_KEY, TRICK_KEY]);

/** Turns held keys into the simulation's per-tick command. Keys are fixed for now; rebinding arrives in M7. */
export class KeyboardInput {
  private readonly held = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('keydown', (event) => {
      if (!HANDLED.has(event.code)) return;
      event.preventDefault();
      this.held.add(event.code);
    });
    target.addEventListener('keyup', (event) => this.held.delete(event.code));
    target.addEventListener('blur', () => this.held.clear());
  }

  read(): PlayerCommand {
    const down = (codes: readonly string[]): boolean => codes.some((code) => this.held.has(code));
    const right = Number(down(MOVE_KEYS.right)) - Number(down(MOVE_KEYS.left));
    const up = Number(down(MOVE_KEYS.up)) - Number(down(MOVE_KEYS.down));
    const move = screenToWorld(right, up);
    const length = Math.hypot(move.x, move.z);

    return {
      ...NEUTRAL_COMMAND,
      moveX: length > 1 ? move.x / length : move.x,
      moveZ: length > 1 ? move.z / length : move.z,
      sprint: down(SPRINT_KEYS),
      pass: this.held.has(PASS_KEY),
      shoot: this.held.has(SHOOT_KEY),
      lob: this.held.has(LOB_KEY),
      trick: this.held.has(TRICK_KEY),
    };
  }
}
