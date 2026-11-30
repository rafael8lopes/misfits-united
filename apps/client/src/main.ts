import { FixedStepLoop, Simulation } from '@spf/sim';
import { createCamera, followAction } from './camera';
import { createEngine } from './engine';
import { Hud } from './hud';
import { KeyboardInput } from './input';
import { captureView, MatchView, type ViewState } from './match-view';
import { buildPitchScene } from './pitch';

const SIM_STEP_MS = 1000 / 60;
const MAX_STEPS_PER_FRAME = 5;
const MATCH_SEED = 1;

declare global {
  interface Window {
    /** Exposed in development so end-to-end tests can read the simulation. */
    __spf?: { sim: Simulation };
  }
}

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #game-canvas element');
  }

  const preferWebGPU = new URLSearchParams(window.location.search).get('renderer') === 'webgpu';
  const { engine, renderer } = await createEngine(canvas, preferWebGPU);

  const sim = new Simulation({ seed: MATCH_SEED });
  if (import.meta.env.DEV) window.__spf = { sim };

  const scene = buildPitchScene(engine, sim.arena);
  const camera = createCamera(scene);
  const view = new MatchView(
    scene,
    sim.players.map((player) => player.team),
  );
  const input = new KeyboardInput(window);
  const hud = new Hud();

  let previous: ViewState = captureView(sim);
  let current: ViewState = previous;
  let firstFrame = true;

  const loop = new FixedStepLoop({
    stepMs: SIM_STEP_MS,
    maxStepsPerFrame: MAX_STEPS_PER_FRAME,
    step: () => {
      previous = current;
      sim.step([input.read()]);
      current = captureView(sim);
    },
    render: (alpha) => {
      view.update(previous, current, alpha);
      followAction(camera, current, engine.getDeltaTime() / 1000, firstFrame);
      firstFrame = false;
      hud.update(sim);
      scene.render();
    },
  });

  engine.runRenderLoop(() => loop.tick(performance.now()));
  window.addEventListener('resize', () => engine.resize());

  document.body.dataset.renderer = renderer;
  scene.executeWhenReady(() => {
    document.body.dataset.ready = 'true';
  });
}

boot().catch((error: unknown) => {
  document.body.dataset.error = error instanceof Error ? error.message : String(error);
  console.error(error);
});
