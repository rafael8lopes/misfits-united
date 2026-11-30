import { AbstractEngine, Engine, WebGPUEngine } from '@babylonjs/core';

export interface CreatedEngine {
  engine: AbstractEngine;
  /** Backend that actually initialised, reported on the page for tests and diagnostics. */
  renderer: 'webgpu' | 'webgl2';
}

export async function createEngine(canvas: HTMLCanvasElement, forceWebGL: boolean): Promise<CreatedEngine> {
  if (!forceWebGL && (await WebGPUEngine.IsSupportedAsync)) {
    try {
      const engine = new WebGPUEngine(canvas, { antialias: true, adaptToDeviceRatio: true });
      await engine.initAsync();
      return { engine, renderer: 'webgpu' };
    } catch (error) {
      console.warn('WebGPU failed to initialise, falling back to WebGL 2', error);
    }
  }

  const engine = new Engine(canvas, true, { adaptToDeviceRatio: true });
  return { engine, renderer: 'webgl2' };
}
