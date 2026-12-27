/** Gameplay constants. Per-character attributes scale the player values below (see `stats.ts`). */
export const TICK_RATE = 60;
export const TICK_SECONDS = 1 / TICK_RATE;

export const ticksOf = (seconds: number): number => Math.round(seconds * TICK_RATE);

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

export const STICK_DEAD_ZONE = 0.18;

export const SHOT_AIM = {
  radiansPerTick: (60 * Math.PI) / 180 / TICK_RATE,
  tapTicks: ticksOf(0.05),
  repeatDelayTicks: ticksOf(0.1),
  startRunPercent: 55,
  stopRunPercent: 45,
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

export const MATCH = {
  defaultSeconds: 180,
  goldenGoalSeconds: 60,
  /** Frozen countdown before the first kick-off and after each goal. */
  openingCountdownTicks: 120,
  resumeCountdownTicks: 60,
  celebrationTicks: 180,
} as const;

export const COMBAT = {
  /** Health of an average (attribute 5) character. */
  maxHealth: 100,
  /** A tackle knockdown lasts a seeded random time in this range, so some players are back on their feet sooner. */
  knockdownMinTicks: 100,
  knockdownMaxTicks: 180,
  stumbleTicks: 30,
  /** Grace period after getting up, so nobody is chain-knocked-down. */
  recoveryImmunityTicks: 60,
  /** A player knocked down by reaching zero health returns with this fraction of maximum health. */
  healthAfterKnockdown: 0.5,
  /** Strength of an average (attribute 5) character. */
  strength: 1,
  /** Seeded random contribution to a body contact, on top of strength. */
  rollRange: 0.6,
  /** After this many ticks without input, reaching the carrier is enough to steal the ball. */
  idleStealTicks: ticksOf(1),
  /** Closest two players may stand before they push each other apart. */
  separationDistance: 1.0,
  /** A slide that touches nothing leaves the player exposed for this many times its normal recovery. */
  whiffRecoveryFactor: 1.75,
  stumbleSpeedFactor: 0.35,
  recoverySpeedFactor: 0.3,
} as const;

export const PASS = {
  minAlignment: Math.cos(Math.PI / 6),
  minFlightSeconds: 1.15,
  maxFlightSeconds: 1.6,
} as const;

export interface ActionSpec {
  /** Ticks the action drives movement. */
  readonly ticks: number;
  readonly speed: number;
  /** Distance ahead of the player's centre that can touch things. */
  readonly reach: number;
  /** Ticks before another action is possible. */
  readonly recovery: number;
  readonly stamina: number;
  readonly damage: number;
  readonly strengthBonus: number;
  /** Tackle immunity granted to the player while and just after the action. */
  readonly immunity: number;
}

export const ACTIONS = {
  standing: { ticks: 8, speed: 8, reach: 1.1, recovery: 20, stamina: 6, damage: 8, strengthBonus: 0, immunity: 0 },
  slide: { ticks: 20, speed: 12, reach: 1.3, recovery: 45, stamina: 12, damage: 14, strengthBonus: 0.3, immunity: 0 },
  // Ticks and speed come from the Disco Dash signature data when it is used.
  lightning: { ticks: 0, speed: 0, reach: 0, recovery: 10, stamina: 0, damage: 0, strengthBonus: 0, immunity: 36 },
} as const satisfies Record<string, ActionSpec>;

export type ActionKind = keyof typeof ACTIONS;
/** Index zero means no action in both replay hashes and snapshots. */
export const ACTION_CODES: readonly (ActionKind | 'none')[] = ['none', ...(Object.keys(ACTIONS) as ActionKind[])];

/** Radius around the tackler's tip within which a ball counts as touched. */
export const TACKLE_BALL_TOUCH_RADIUS = 0.7;

export const KEEPER = {
  /** The keeper stays inside this box in front of their goal. */
  areaHalfWidth: 8,
  areaDepth: 5.5,
  pickupReach: 1.7,
  pickupMaxBallHeight: 2.4,
  speed: 8,
  /** A ball arriving faster than this (m/s) can knock the keeper down instead of being caught. */
  knockbackMinSpeed: 22,
  /** Arrival speed at which the knock-down is certain; in between it is a seeded chance. */
  knockbackSureSpeed: 32,
  knockbackTicks: 90,
  /** After a keeper lets go of the ball, the other team cannot pick it up or tackle it for this long. */
  releaseGraceTicks: 24,
} as const;

/** How far each attribute point away from `neutral` changes the stat it drives, as a fraction of the base value. */
export const ATTRIBUTES = {
  neutral: 5,
  speed: 0.04,
  stamina: 0.08,
  /** Added to `COMBAT.strength` per point, not a fraction. */
  strength: 0.1,
  powerShot: 0.05,
  health: 0.1,
} as const;

/** What each curse does. The content data says how long it lasts. */
export const CURSE = {
  /** Speed multiplier of the Slowness curse. */
  slowFactor: 0.5,
  /** Fraction of a normal size and of normal strength in a body contact while shrunk. */
  tinyScale: 0.55,
  tinyStrengthFactor: 0.5,
  /** Fraction of normal acceleration on slippery boots, so the player slides and barely steers. */
  slipperyAccelerationFactor: 0.09,
  /** A bout of throwing up lasts this long, and the next follows after a seeded random wait in the range. */
  retchTicks: ticksOf(1.3),
  retchWaitMinTicks: ticksOf(1.2),
  retchWaitMaxTicks: ticksOf(3),
} as const;

export const POWERS = {
  /** Reach for picking up an orb or a star, measured between centres. */
  pickupRadius: 1.4,
  /** Pickups spawn at least this far from the boards and outside the keepers' areas by this extra margin. */
  pickupBoardMargin: 3,
  pickupAreaMargin: 2.5,
  speedBurstFactor: 1.35,
  /** Angle between the two balls of a double shot. */
  doubleBallSpread: 0.22,
  /** The extra ball of a double shot disappears after this long. */
  spareBallTicks: 8 * TICK_RATE,
  /** How long a meteor shot keeps knocking people down on contact. */
  meteorTicks: 4 * TICK_RATE,
  meteorLoft: 0.08,
  /** Stumble for a tackler whose hit was absorbed by a shield. */
  shieldStumbleTicks: 30,
  /** Freeze after slamming the ground. */
  stompRecoveryTicks: 30,
  /** Opponents hide from bots farther than this, but are still noticed up close. */
  invisibleRevealRange: 3,
  /** Angle between a decoy's run line and the direction its caster faces. */
  decoySpreadRadians: 0.5,
  decoyRadius: 0.6,
} as const;
