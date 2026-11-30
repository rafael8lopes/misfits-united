/** Gameplay constants. Per-character attributes replace the player values in M3. */
export const TICK_RATE = 60;
export const TICK_SECONDS = 1 / TICK_RATE;

export const BALL = {
  radius: 0.35,
  gravity: 12,
  groundRestitution: 0.6,
  wallRestitution: 0.7,
  /** Deceleration while rolling on the ground, in m/s². */
  rollingDeceleration: 5,
  /** Fraction of horizontal speed kept per second while airborne. */
  airKeepPerSecond: 0.95,
  /** Below this vertical speed a ground contact stops bouncing. */
  restingSpeed: 0.6,
  substeps: 2,
} as const;

export const PLAYER = {
  radius: 0.6,
  runSpeed: 7,
  sprintSpeed: 10,
  acceleration: 45,
  /** Speed multiplier while charging a shot. */
  chargeSpeedFactor: 0.6,
  staminaMax: 100,
  sprintDrainPerSecond: 28,
  regenPerSecond: 16,
  /** After running dry, sprinting stays locked until stamina reaches this level. */
  sprintResumeStamina: 20,
  /** Where the carried ball sits, measured from the player's centre along the facing direction. */
  carryDistance: 0.95,
  /** Horizontal reach for picking up a loose ball, measured between centres. */
  pickupReach: 1.25,
  pickupMaxBallHeight: 1.1,
  /** Ticks during which a player who just kicked cannot pick the ball up again. */
  kickLockoutTicks: 24,
} as const;

export const KICK = {
  passSpeed: 16,
  passLoft: 0.04,
  shotMinSpeed: 14,
  shotMaxSpeed: 32,
  shotMinLoft: 0.06,
  shotMaxLoft: 0.2,
  /** Ticks of holding the shoot button for a full-power shot. */
  fullChargeTicks: 54,
} as const;
