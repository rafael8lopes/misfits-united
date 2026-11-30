export interface FixedStepOptions {
  /** Simulation step length in milliseconds. */
  readonly stepMs: number;
  /** Upper bound on simulation steps per frame, so a stall cannot cause a spiral of death. */
  readonly maxStepsPerFrame: number;
  readonly step: (dtMs: number) => void;
  /** Called once per tick with the fraction (0 to 1) of a step remaining, for interpolation. */
  readonly render: (alpha: number) => void;
}

export class FixedStepLoop {
  private accumulatorMs = 0;
  private lastTimeMs: number | undefined;

  constructor(private readonly options: FixedStepOptions) {}

  tick(nowMs: number): void {
    const { stepMs, maxStepsPerFrame, step, render } = this.options;

    const elapsedMs = this.lastTimeMs === undefined ? 0 : Math.max(0, nowMs - this.lastTimeMs);
    this.lastTimeMs = nowMs;
    this.accumulatorMs += Math.min(elapsedMs, stepMs * maxStepsPerFrame);

    let steps = 0;
    while (this.accumulatorMs >= stepMs && steps < maxStepsPerFrame) {
      step(stepMs);
      this.accumulatorMs -= stepMs;
      steps++;
    }
    this.accumulatorMs %= stepMs;

    render(this.accumulatorMs / stepMs);
  }
}
