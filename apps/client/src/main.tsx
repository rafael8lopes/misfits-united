import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installAudio } from './audio/ui';
import { audio } from './audio/mixer';
import type { Runtime } from './runtime';
import { roomFromSearch } from './server-url';
import { useGame } from './store';
import { App } from './ui/App';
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
const loading = Promise.all([import('./runtime'), painted]).then(([{ prepareGame }]) => {
  audio.prepare();
  return prepareGame(canvas);
});
loading.then(
  (runtime) => render(runtime),
  (error: unknown) => {
    document.body.dataset.error = error instanceof Error ? error.message : String(error);
    render(null, true);
    console.error(error);
  },
);
