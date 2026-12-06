import type { PlayerCommand } from '@spf/sim';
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
const POWER_KEY = 'KeyE';
const SIGNATURE_KEY = 'KeyF';

const HANDLED = new Set<string>([...Object.values(MOVE_KEYS).flat(), ...SPRINT_KEYS, PASS_KEY, SHOOT_KEY, LOB_KEY, TRICK_KEY, POWER_KEY, SIGNATURE_KEY]);

/** Turns held keys into the simulation's per-tick command. Keys are fixed for now; rebinding arrives in M7. */
export class KeyboardInput {
  private enabled = false;
  private readonly held = new Set<string>();
  /** Keys pressed since the last read, so a tap shorter than one simulation tick still counts. */
  private readonly tapped = new Set<string>();

  constructor(target: Window) {
    target.addEventListener('keydown', (event) => {
      if (!this.enabled || !HANDLED.has(event.code)) return;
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

  read(): PlayerCommand {
    const down = (codes: readonly string[]): boolean => codes.some((code) => this.held.has(code) || this.tapped.has(code));
    const right = Number(down(MOVE_KEYS.right)) - Number(down(MOVE_KEYS.left));
    const up = Number(down(MOVE_KEYS.up)) - Number(down(MOVE_KEYS.down));
    const move = screenToWorld(right, up);
    const length = Math.hypot(move.x, move.z);

    const command: PlayerCommand = {
      moveX: length > 1 ? move.x / length : move.x,
      moveZ: length > 1 ? move.z / length : move.z,
      sprint: down(SPRINT_KEYS),
      pass: down([PASS_KEY]),
      shoot: down([SHOOT_KEY]),
      lob: down([LOB_KEY]),
      trick: down([TRICK_KEY]),
      power: down([POWER_KEY]),
      signature: down([SIGNATURE_KEY]),
    };
    this.tapped.clear();
    return command;
  }
}
