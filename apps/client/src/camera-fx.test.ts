import type { ArcRotateCamera } from '@babylonjs/core';
import { expect, it, vi } from 'vitest';
import { CameraFx } from './camera-fx';
import { CAMERA_FOV } from './camera-rig';

it('clears active shake and zoom, suppresses new impacts and allows future effects', () => {
  const fx = new CameraFx();
  const set = vi.fn();
  const camera = { targetScreenOffset: { set }, fov: CAMERA_FOV } as unknown as ArcRotateCamera;
  const random = vi.spyOn(Math, 'random').mockReturnValue(1);
  try {
    fx.trigger(1, 1);
    fx.apply(camera, 0.01, false);
    expect(set).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number));
    expect(set.mock.lastCall?.[0]).toBeGreaterThan(0);
    expect(camera.fov).toBeLessThan(CAMERA_FOV);

    fx.apply(camera, 0.01, true);
    expect(set).toHaveBeenLastCalledWith(0, 0);
    expect(camera.fov).toBe(CAMERA_FOV);
    fx.trigger(1, 1);
    fx.apply(camera, 0.01, true);
    fx.apply(camera, 0.01, false);
    expect(set).toHaveBeenLastCalledWith(0, 0);
    expect(camera.fov).toBe(CAMERA_FOV);

    fx.trigger(1, 1);
    fx.apply(camera, 0.01, false);
    expect(camera.fov).toBeLessThan(CAMERA_FOV);
  } finally {
    random.mockRestore();
  }
});
