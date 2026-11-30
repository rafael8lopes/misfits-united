import { create } from 'zustand';

export type Screen = 'menu' | 'playing' | 'paused' | 'result';

/** The human's formation slot (1 to 4), or random. The keeper is always a bot. */
export type PositionChoice = 'random' | 1 | 2 | 3 | 4;

export interface MatchSettings {
  readonly minutes: 3 | 4 | 5;
  readonly position: PositionChoice;
}

export interface HudState {
  readonly phase: 'countdown' | 'playing' | 'goal' | 'ended';
  /** Whole seconds left on the countdown, or 0. */
  readonly countdown: number;
  readonly clockSeconds: number;
  readonly goldenGoal: boolean;
  readonly score: readonly [number, number];
  readonly stamina: number;
  readonly sprintLocked: boolean;
  readonly health: number;
  readonly charge: number;
  readonly down: boolean;
  /** Formation slot the human plays, for the label. */
  readonly slot: number;
}

export interface MatchResult {
  readonly score: readonly [number, number];
  readonly winner: 0 | 1 | null;
  readonly goldenGoal: boolean;
}

interface GameStore {
  screen: Screen;
  settings: MatchSettings;
  hud: HudState;
  result: MatchResult | null;
  setScreen: (screen: Screen) => void;
  setSettings: (settings: Partial<MatchSettings>) => void;
  setHud: (hud: HudState) => void;
  setResult: (result: MatchResult | null) => void;
}

const INITIAL_HUD: HudState = {
  phase: 'countdown',
  countdown: 0,
  clockSeconds: 0,
  goldenGoal: false,
  score: [0, 0],
  stamina: 1,
  sprintLocked: false,
  health: 1,
  charge: 0,
  down: false,
  slot: 4,
};

/** UI state. The game pushes into it a few times per second; React never re-renders per frame. */
export const useGame = create<GameStore>((set) => ({
  screen: 'menu',
  settings: { minutes: 3, position: 4 },
  hud: INITIAL_HUD,
  result: null,
  setScreen: (screen) => set({ screen }),
  setSettings: (settings) => set((state) => ({ settings: { ...state.settings, ...settings } })),
  setHud: (hud) => set({ hud }),
  setResult: (result) => set({ result }),
}));
