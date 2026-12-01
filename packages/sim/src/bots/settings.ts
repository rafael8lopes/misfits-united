/** How well the bots play. Difficulty levels only change these numbers, never the attributes of the characters. */
export interface BotSettings {
  /** Ticks between tactical decisions such as shooting or passing. */
  readonly reactionTicks: number;
  /** Random error added to the direction of shots and passes. */
  readonly aimErrorRadians: number;
  /** Ticks between the keeper re-reading the ball. */
  readonly keeperReactionTicks: number;
  /** Random error, in metres, in where the keeper thinks a shot will cross the line. */
  readonly keeperReadErrorMetres: number;
  /** Distance to goal within which a bot with the ball starts a shot. */
  readonly shootRange: number;
  /** Distance to an opponent at which a bot with the ball feels pressured. */
  readonly pressureRange: number;
  /** Chance that a bot with the ball answers a teammate's call for a pass. Rolled once per call, not per tick. */
  readonly callAnswerChance: number;
  /** Chance that a bot goes for a pickup it comes across. Rolled once per bot and pickup, not per tick. */
  readonly pickupInterestChance: number;
  /** An interested bot sets off after a random delay between these two tick counts, so pickups are not grabbed instantly. */
  readonly pickupNoticeMinTicks: number;
  readonly pickupNoticeMaxTicks: number;
  /** Ticks between tackle attempts. */
  readonly tackleCooldownTicks: number;
  /** Farthest gap, in metres, at which a bot commits to a tackle. */
  readonly tackleRange: number;
  /** Chance of committing when the carrier is in range, rolled once per decision. */
  readonly tackleChance: number;
}

export const MEDIUM_BOT: BotSettings = {
  reactionTicks: 8,
  aimErrorRadians: 0.1,
  keeperReactionTicks: 14,
  keeperReadErrorMetres: 1.2,
  shootRange: 22,
  pressureRange: 3,
  callAnswerChance: 0.9,
  pickupInterestChance: 0.3,
  pickupNoticeMinTicks: 30,
  pickupNoticeMaxTicks: 300,
  tackleCooldownTicks: 70,
  tackleRange: 2.7,
  tackleChance: 0.7,
};
