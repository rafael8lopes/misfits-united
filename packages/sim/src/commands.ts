/**
 * The one input type every actor produces each tick: keyboard, bots and, later, network messages.
 * Buttons are held states; the simulation detects edges itself so a dropped packet cannot lose a press.
 *
 * Buttons are context sensitive. With the ball: pass, shoot (hold to charge), lob, and a dribble trick.
 * Without it: call for pass, standing tackle, slide tackle and shoulder charge.
 */
export interface PlayerCommand {
  /** Desired movement in world axes, each in [-1, 1]. Input layers convert from screen space. */
  readonly moveX: number;
  readonly moveZ: number;
  readonly sprint: boolean;
  /** Pass on the rising edge with the ball. Held without the ball, it calls for a pass. */
  readonly pass: boolean;
  /** Hold to charge a shot and release to fire. Without the ball, a rising edge is a standing tackle. */
  readonly shoot: boolean;
  /** Lob on the rising edge with the ball. Without it, a slide tackle. */
  readonly lob: boolean;
  /** Dash or spin with the ball. Without it, a shoulder charge. */
  readonly trick: boolean;
  /** Use the held orb power-up on the rising edge. */
  readonly power: boolean;
  /** Use the charged signature power on the rising edge. */
  readonly signature: boolean;
}

export const NEUTRAL_COMMAND: PlayerCommand = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  pass: false,
  shoot: false,
  lob: false,
  trick: false,
  power: false,
  signature: false,
};
