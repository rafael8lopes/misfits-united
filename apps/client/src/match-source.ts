import type { MatchStatus, PlayerCommand, PlayerLook, SimEvent, TeamId, ViewState } from '@spf/sim';
import type { HudState, PositionChoice } from './store';

export interface MatchConfig {
  readonly seconds: number;
  readonly position: PositionChoice;
  readonly team: readonly string[];
  readonly seed: number;
}

export type MatchResult = Pick<MatchStatus, 'score' | 'winner' | 'goldenGoal'>;

/** Draw the local ball at the interpolated feet or the fixed release point, keyed by its server ID. */
export interface MatchViewState extends ViewState {
  readonly localBall?: { readonly id: number; readonly attached: boolean };
}

/** The game loop and renderer use the same interface for local and online matches. */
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
  view(): MatchViewState;
  /** What the HUD shows right now. */
  hud(): HudState;
  /** The final result once the match has ended, otherwise null. */
  result(): MatchResult | null;
}
