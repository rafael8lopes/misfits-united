import type { PlayerCommand, PlayerLook, SimEvent, TeamId, ViewState } from '@spf/sim';
import type { HudState, PositionChoice } from './store';

export interface MatchConfig {
  readonly seconds: number;
  readonly position: PositionChoice;
  readonly team: readonly string[];
  readonly seed: number;
}

export interface MatchResult {
  readonly score: readonly [number, number];
  readonly winner: TeamId | null;
  readonly goldenGoal: boolean;
}

/**
 * Where a match comes from. The game loop and the renderer only talk to this, so a match can run in the browser
 * today and on a server later without either of them changing.
 */
export interface MatchSource {
  /** One entry per character, in the order `view()` lists them. */
  readonly looks: readonly PlayerLook[];
  /** Nickname shown over each character, in the order of `looks`. Null shows none. */
  readonly nicknames: readonly (string | null)[];
  /** Index of the character this player controls, or null when only watching. */
  readonly controlled: number | null;
  /** The team this player belongs to. A spectator watches as the first team. */
  readonly team: TeamId;
  /** Offline matches can be paused. An online match goes on without you. */
  readonly pausable: boolean;
  /** Advances one fixed tick with the local player's input and returns what happened. */
  step(input: PlayerCommand): readonly SimEvent[];
  /** What to draw right now. */
  view(): ViewState;
  /** What the HUD shows right now. */
  hud(): HudState;
  /** The final result once the match has ended, otherwise null. */
  result(): MatchResult | null;
}
