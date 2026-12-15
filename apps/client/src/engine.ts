import { type AbstractEngine, Engine } from './babylon';

export interface CreatedEngine {
  engine: AbstractEngine;
  /** Backend that actually initialised, reported on the page for tests and diagnostics. */
  renderer: 'webgpu' | 'webgl2';
}

/** WebGL 2 is the supported path; WebGPU is opt-in and falls back to WebGL 2 if it fails. */
export async function createEngine(canvas: HTMLCanvasElement, preferWebGPU: boolean): Promise<CreatedEngine> {
  if (preferWebGPU) {
    try {
      const { WebGPUEngine } = await import('@babylonjs/core/Engines/webgpuEngine');
      if (await WebGPUEngine.IsSupportedAsync) {
        const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
        await engine.initAsync();
        return { engine, renderer: 'webgpu' };
      }
    } catch (error) {
      console.warn('WebGPU failed to initialise, falling back to WebGL 2', error);
    }
  }

  const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
  return { engine, renderer: 'webgl2' };
}
