/**
 * The one input type every actor produces each tick: keyboard, bots and, later, network messages.
 * Buttons are held states; the simulation detects edges itself so a dropped packet cannot lose a press.
 */
export interface PlayerCommand {
  /** Desired movement in world axes, each in [-1, 1]. Input layers convert from screen space. */
  readonly moveX: number;
  readonly moveZ: number;
  readonly sprint: boolean;
  /** Pass on the rising edge. */
  readonly pass: boolean;
  /** Hold to charge a shot, release to fire. */
  readonly shoot: boolean;
}

export const NEUTRAL_COMMAND: PlayerCommand = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  pass: false,
  shoot: false,
};
