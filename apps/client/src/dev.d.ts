import 'vite/client';
import type { Scene } from './babylon';
import type { Game } from './game';

declare global {
  interface Window {
    /** The dev build exposes these for browser tests. */
    __spf?: { game: Game; scene: Scene };
  }
}
