import { useBindings } from './bindings';
import type { Scene } from './babylon';
import { DEFAULT_STADIUM } from '@spf/content';
import { createCamera } from './camera';
import { createEngine } from './engine';
import { Game } from './game';
import { KeyboardInput } from './input';
import { Online } from './online';
import { buildPitchScene } from './pitch';
import { useGame } from './store';

declare global {
  interface Window {
    /** Exposed in development so end-to-end tests can read the simulation and scene. */
    __spf?: { game: Game; scene: Scene };
  }
}

export interface Runtime {
  game: Game;
  online: Online;
}

export type Launch = (run: (runtime: Runtime) => void) => void;

/** This whole module, including the 3D engine, loads behind the illustrated menus. */
export async function prepareGame(canvas: HTMLCanvasElement): Promise<Runtime> {
  const preferWebGPU = new URLSearchParams(window.location.search).get('renderer') === 'webgpu';
  const { engine, renderer } = await createEngine(canvas, preferWebGPU);

  // The hand-painted pitch boards are baked into textures during scene creation.
  await document.fonts.load('48px Bangers').catch(() => undefined);
  const scene = buildPitchScene(engine, DEFAULT_STADIUM);
  const camera = createCamera(scene);
  const input = new KeyboardInput(window);
  useGame.subscribe((state, previous) => {
    if (state.screen !== previous.screen) input.setEnabled(state.screen === 'playing');
  });
  const game = new Game(engine, scene, camera, input);
  const online = new Online(game);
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

  engine.runRenderLoop(() => game.tick(performance.now()));
  document.body.dataset.renderer = renderer;
  await scene.whenReadyAsync();
  document.body.dataset.ready = 'true';
  return { game, online };
}
