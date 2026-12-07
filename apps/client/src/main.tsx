import { useBindings } from './bindings';
import { installAudio } from './audio/ui';
import type { Scene } from '@babylonjs/core';
import { DEFAULT_STADIUM } from '@spf/content';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createCamera } from './camera';
import { createEngine } from './engine';
import { Game } from './game';
import { KeyboardInput } from './input';
import { Online } from './online';
import { buildPitchScene } from './pitch';
import { roomFromSearch } from './server-url';
import { useGame } from './store';
import { App } from './ui/App';
import './ui/styles.css';

declare global {
  interface Window {
    /** Exposed in development so end-to-end tests can read the simulation and scene. */
    __spf?: { game: Game; scene: Scene };
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas');
  const root = document.getElementById('root');
  if (!(canvas instanceof HTMLCanvasElement) || !root) {
    throw new Error('Missing #game-canvas or #root element');
  }

  const preferWebGPU = new URLSearchParams(window.location.search).get('renderer') === 'webgpu';
  const { engine, renderer } = await createEngine(canvas, preferWebGPU);

  const scene = buildPitchScene(engine, DEFAULT_STADIUM);
  const camera = createCamera(scene);
  installAudio();
  const input = new KeyboardInput(window);
  useGame.subscribe((state, previous) => {
    if (state.screen !== previous.screen) input.setEnabled(state.screen === 'playing');
  });
  const game = new Game(engine, scene, camera, input);
  const online = new Online(game);
  // A friend's invite link opens straight on the join form.
  if (roomFromSearch(window.location.search)) useGame.getState().setScreen('online');
  if (import.meta.env.DEV) window.__spf = { game, scene };

  window.addEventListener('keydown', (event) => {
    const { screen } = useGame.getState();
    if (screen !== 'playing' && screen !== 'paused') return;
    if (event.ctrlKey || event.altKey || event.metaKey || document.querySelector('dialog[open]')) return;
    if (event.code === useBindings.getState().keys.pause[0]) {
      event.preventDefault();
      if (!event.repeat) game.togglePause();
    }
  });
  window.addEventListener('blur', () => game.pause());
  window.addEventListener('resize', () => engine.resize());

  createRoot(root).render(
    <StrictMode>
      <App game={game} online={online} />
    </StrictMode>,
  );

  engine.runRenderLoop(() => game.tick(performance.now()));

  document.body.dataset.renderer = renderer;
  scene.executeWhenReady(() => {
    document.body.dataset.ready = 'true';
  });
}

boot().catch((error: unknown) => {
  document.body.dataset.error = error instanceof Error ? error.message : String(error);
  console.error(error);
});
