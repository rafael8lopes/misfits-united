export interface DigitalAim {
  /** Relative turn while charging, independent of the camera and movement axes. */
  readonly turn: -1 | 0 | 1;
  readonly advance: boolean;
}

/**
 * The per-tick input shared by keyboards, bots and network messages.
 * Buttons are held states; the simulation detects edges itself so a dropped packet cannot lose a press.
 *
 * Buttons are context sensitive. With the ball: pass automatically or shoot (hold to charge).
 * With a teammate in possession, pass calls for the ball. Otherwise pass tackles and shoot slides.
 */
export interface PlayerCommand {
  /** Desired movement in world axes, each in [-1, 1]. Input layers convert from screen space. */
  readonly moveX: number;
  readonly moveZ: number;
  readonly sprint: boolean;
  /** Pass on the rising edge with the ball. Call when a teammate has it, or tackle in defense. */
  readonly pass: boolean;
  /** Hold to charge a shot and release to fire. Slide tackle in defense. */
  readonly shoot: boolean;
  /** Omitted for stick aiming. The bot driver and server input queue supply the internal modes. */
  readonly aim?: DigitalAim | 'bot' | 'repeat';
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
  power: false,
  signature: false,
};
