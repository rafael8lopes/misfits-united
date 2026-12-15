import type { CurseEffectId } from '@spf/content';
import type { LobbyState } from '@spf/protocol';
import type { Phase, TeamId } from '@spf/sim';
import { create } from 'zustand';
import type { MatchResult } from './match-source';

type Screen = 'menu' | 'setup' | 'online' | 'lobby' | 'playing' | 'paused' | 'result';

/** The human's formation slot (1 to 4), or random. The keeper is always a bot. */
export type PositionChoice = 'random' | 1 | 2 | 3 | 4;

interface MatchSettings {
  readonly minutes: 3 | 4 | 5;
  readonly position: PositionChoice;
  /** Character ids for the four outfield slots, in slot order (defender, left and right midfield, striker). */
  readonly team: readonly string[];
}

export interface HudState {
  readonly lesson?: import('./tutorial').Lesson;
  readonly passed?: boolean;
  readonly impact?: { readonly word: string; readonly tick: number };
  readonly phase: Phase;
  readonly goal?: { readonly team: TeamId; readonly caption: string };
  /** Whole seconds left on the countdown, or 0. */
  readonly countdown: number;
  readonly clockSeconds: number;
  readonly goldenGoal: boolean;
  readonly score: readonly [number, number];
  /** The viewer's team, so the scoreboard and the result can say who "you" are. */
  readonly team: TeamId;
  /** Watching without a character of one's own. */
  readonly spectating: boolean;
  readonly stamina: number;
  readonly sprintLocked: boolean;
  readonly health: number;
  readonly charge: number;
  readonly down: boolean;
  /** Frozen after a missed slide. */
  readonly frozen: boolean;
  /** Formation slot the human plays, for the label. */
  readonly slot: number;
  readonly characterId: string;
  readonly characterName: string;
  /** Name of the held orb power-up (E), if any. */
  readonly orb: string | null;
  /** The character's signature power (F) and whether a star has charged it. */
  readonly signature: { readonly name: string; readonly ready: boolean } | null;
  /** Names of the power-ups currently running on the human's character. */
  readonly effects: readonly string[];
  /** The curse on the human's character, with the fraction of it still to run. */
  readonly curse: { readonly effect: CurseEffectId; readonly name: string; readonly left: number } | null;
}

/** The connection to a friends' room, from the menu to the end of the last match. */
interface OnlineState {
  readonly connecting: boolean;
  /** Something to tell the player, such as why a room could not be joined. */
  readonly error: string | null;
  /** The room's lobby once connected, otherwise null. It is also how the UI knows a match is online. */
  readonly lobby: LobbyState | null;
  /** This player's id in the room. */
  readonly clientId: string | null;
  /** The connection dropped and the page is trying to get back into the room. */
  readonly reconnecting: boolean;
}

const SHAKE_KEY = 'spf.reduceShake.v1';

function loadReducedShake(): boolean {
  try {
    return window.localStorage.getItem(SHAKE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface GameStore {
  reducedShake: boolean;
  setReducedShake: (enabled: boolean) => void;
  screen: Screen;
  settings: MatchSettings;
  hud: HudState;
  pickupMessage: string | null;
  result: MatchResult | null;
  online: OnlineState;
  /** A message on the main menu, such as a lost connection. */
  notice: string | null;
  setScreen: (screen: Screen) => void;
  setSettings: (settings: Partial<MatchSettings>) => void;
  setHud: (hud: HudState, pickupMessage: string | null) => void;
  setResult: (result: MatchResult | null) => void;
  setOnline: (online: Partial<OnlineState>) => void;
  setNotice: (notice: string | null) => void;
}

/** Defender, left midfielder, right midfielder, striker. */
const DEFAULT_TEAM = ['tundra', 'mist', 'volt', 'ember'];

const INITIAL_HUD: HudState = {
  phase: 'countdown',
  countdown: 0,
  clockSeconds: 0,
  goldenGoal: false,
  score: [0, 0],
  team: 0,
  spectating: false,
  stamina: 1,
  sprintLocked: false,
  health: 1,
  charge: 0,
  down: false,
  frozen: false,
  slot: 4,
  characterId: '',
  characterName: '',
  orb: null,
  signature: null,
  effects: [],
  curse: null,
};

export const OFFLINE: OnlineState = { connecting: false, error: null, lobby: null, clientId: null, reconnecting: false };

/** UI state. The game pushes into it a few times per second; React never re-renders per frame. */
export const useGame = create<GameStore>((set) => ({
  screen: 'menu',
  reducedShake: loadReducedShake(),
  setReducedShake: (enabled) => {
    set({ reducedShake: enabled });
    try {
      window.localStorage.setItem(SHAKE_KEY, String(enabled));
    } catch {
      // Keep the preference for this session when storage is unavailable.
    }
  },
  settings: { minutes: 3, position: 4, team: DEFAULT_TEAM },
  hud: INITIAL_HUD,
  pickupMessage: null,
  result: null,
  online: OFFLINE,
  notice: null,
  setScreen: (screen) => set({ screen }),
  setSettings: (settings) => set((state) => ({ settings: { ...state.settings, ...settings } })),
  setHud: (hud, pickupMessage) => set({ hud, pickupMessage }),
  setResult: (result) => set({ result }),
  setOnline: (online) => set((state) => ({ online: { ...state.online, ...online } })),
  setNotice: (notice) => set({ notice }),
}));

/** Whether this player hosts the room they are in. */
export const isHost = ({ lobby, clientId }: OnlineState): boolean =>
  lobby?.members.some((member) => member.host && member.clientId === clientId) ?? false;
