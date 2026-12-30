import { useBindings } from './bindings';
import { DEFAULT_STADIUM } from '@spf/content';
import { createCamera } from './camera';
import { createEngine } from './engine';
import { Game } from './game';
import type { GameInput } from './input';
import { Online } from './online';
import { buildPitchScene } from './pitch';
import { useGame } from './store';
import crestUrl from './ui/art/misfits-united.webp';

export interface Runtime {
  game: Game;
  online: Online;
}

export type Launch = (run: (runtime: Runtime) => void) => void;

/** This whole module, including the 3D engine, loads behind the illustrated menus. */
export async function prepareGame(canvas: HTMLCanvasElement, input: GameInput): Promise<Runtime> {
  const preferWebGPU = new URLSearchParams(window.location.search).get('renderer') === 'webgpu';
  const { engine, renderer } = await createEngine(canvas, preferWebGPU);

  // The boards and midfield crest are painted once. Either can fall back if an asset fails.
  const crest = new Image();
  crest.src = crestUrl;
  const [decoded] = await Promise.allSettled([crest.decode(), document.fonts.load('48px Bangers')]);
  const pitch = buildPitchScene(engine, DEFAULT_STADIUM, decoded.status === 'fulfilled' ? crest : null);
  const { scene } = pitch;
  const camera = createCamera(scene);
  useGame.subscribe((state, previous) => {
    if (state.screen !== previous.screen || state.hud.lesson !== previous.hud.lesson) {
      input.setEnabled(state.screen === 'playing' && state.hud.lesson !== 'Complete');
    }
  });
  const game = new Game(engine, pitch, camera, input);
  const online = new Online(game);
  if (import.meta.env.DEV) window.__spf = { game, scene, ping: (callback) => online.ping(callback) };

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
