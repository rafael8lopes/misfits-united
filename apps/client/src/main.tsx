import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installAudio } from './audio/ui';
import { audio } from './audio/mixer';
import { GameInput } from './input';
import { useGamepad } from './gamepad';
import type { Runtime } from './runtime';
import { roomFromSearch } from './server-url';
import { useGame } from './store';
import { App } from './ui/App';
import { pollGamepad } from './ui/gamepadNavigation';
import pub from './ui/art/pub.webp';
import door from './ui/art/door.webp';
import './ui/styles.css';

const canvas = document.getElementById('game-canvas');
const root = document.getElementById('root');
if (!(canvas instanceof HTMLCanvasElement) || !root) throw new Error('Missing #game-canvas or #root element');

// A friend's invite opens the join form immediately, even while the renderer downloads.
const invited = roomFromSearch(window.location.search) !== null;
if (invited) useGame.getState().setScreen('online');
const app = createRoot(root);
function render(runtime: Runtime | null, failed = false) {
  app.render(
    <StrictMode>
      <App runtime={runtime} failed={failed} />
    </StrictMode>,
  );
}

installAudio();
render(null);

// The menus can be used before Babylon finishes loading.
const input = new GameInput(window);
useGamepad.subscribe(({ active }, previous) => {
  if (active === previous.active) return;
  document.body.classList.toggle('gamepad', active);
  if (active) audio.unlock();
});
let game: Runtime['game'] | undefined;
function poll(now: number) {
  pollGamepad(input, now, game);
  if (useGamepad.getState().available) requestAnimationFrame(poll);
}
if (useGamepad.getState().available) requestAnimationFrame(poll);

// Context creation can block painting on software renderers. Let the first poster paint
// while the engine downloads, with a timeout for a missing image or background tab.
const poster = new Image();
poster.fetchPriority = 'high';
poster.src = invited ? door : pub;
const painted = new Promise<void>((resolve) => {
  const timeout = window.setTimeout(resolve, 1200);
  void poster.decode().then(
    () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          window.clearTimeout(timeout);
          resolve();
        }),
      ),
    resolve,
  );
});
// Start the menu audio as soon as the poster is ready. Input retries if autoplay is blocked.
void painted.then(() => audio.unlock());
const loading = Promise.all([import('./runtime'), painted]).then(([{ prepareGame }]) => prepareGame(canvas, input));
loading.then(
  (runtime) => {
    game = runtime.game;
    render(runtime);
  },
  (error: unknown) => {
    document.body.dataset.error = error instanceof Error ? error.message : String(error);
    render(null, true);
    console.error(error);
  },
);
