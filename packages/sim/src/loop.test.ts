import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from './loop';

function makeLoop(maxStepsPerFrame = 5) {
  const steps: number[] = [];
  const alphas: number[] = [];
  const loop = new FixedStepLoop({
    stepMs: 10,
    maxStepsPerFrame,
    step: (dtMs) => steps.push(dtMs),
    render: (alpha) => alphas.push(alpha),
  });
  return { loop, steps, alphas };
}

describe('FixedStepLoop', () => {
  it('runs whole steps and reports the remainder as alpha', () => {
    const { loop, steps, alphas } = makeLoop();
    loop.tick(0);
    loop.tick(25);

    expect(steps).toEqual([10, 10]);
    expect(alphas).toEqual([0, 0.5]);
  });

  it('accumulates short frames until a full step has elapsed', () => {
    const { loop, steps } = makeLoop();
    loop.tick(0);
    loop.tick(4);
    loop.tick(8);
    expect(steps).toHaveLength(0);

    loop.tick(12);
    expect(steps).toHaveLength(1);
  });

  it('caps steps per frame after a long stall', () => {
    const { loop, steps } = makeLoop(5);
    loop.tick(0);
    loop.tick(10_000);

    expect(steps).toHaveLength(5);
  });

  it('ignores time going backwards', () => {
    const { loop, steps } = makeLoop();
    loop.tick(100);
    loop.tick(50);

    expect(steps).toHaveLength(0);
  });
});
