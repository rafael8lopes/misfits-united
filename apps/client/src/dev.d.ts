import 'vite/client';
import type { PlayerCommand } from '@spf/sim';
import type { Scene } from './babylon';
import type { Game } from './game';

declare global {
  interface Window {
    /** The dev build exposes these for browser tests. */
    __spf?: {
      game: Game;
      scene: Scene;
      ping: (callback: (ms: number) => void) => void;
      onInput?: (command: PlayerCommand) => void;
      onSnapshot?: (unacknowledged: number | null, bufferedTicks: number) => void;
    };
  }
}
