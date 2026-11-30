import { FixedStepLoop } from '@spf/sim';
import { createEngine } from './engine';
import { buildPitchScene } from './pitch';

const SIM_STEP_MS = 1000 / 60;
const MAX_STEPS_PER_FRAME = 5;

async function boot(): Promise<void> {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('Missing #game-canvas element');
  }

  const forceWebGL = new URLSearchParams(window.location.search).get('renderer') === 'webgl';
  const { engine, renderer } = await createEngine(canvas, forceWebGL);
  const scene = buildPitchScene(engine);

  const loop = new FixedStepLoop({
    stepMs: SIM_STEP_MS,
    maxStepsPerFrame: MAX_STEPS_PER_FRAME,
    step: () => undefined,
    render: () => scene.render(),
  });

  engine.runRenderLoop(() => loop.tick(performance.now()));

  document.body.dataset.renderer = renderer;
  scene.executeWhenReady(() => {
    document.body.dataset.ready = 'true';
  });
}

boot().catch((error: unknown) => {
  document.body.dataset.error = error instanceof Error ? error.message : String(error);
  console.error(error);
});
