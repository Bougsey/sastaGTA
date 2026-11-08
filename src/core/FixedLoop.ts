/**
 * Fixed-timestep accumulator. `advance` runs `step` zero or more times and returns
 * the interpolation alpha (0..1) between the previous and current physics state.
 */
export class FixedLoop {
  private acc = 0;
  constructor(
    public readonly stepSize = 1 / 60,
    public readonly maxSteps = 5,
  ) {}

  advance(frameDt: number, step: (dt: number) => void): number {
    // Clamp huge frame gaps (tab switch, breakpoint) so physics doesn't explode.
    this.acc += Math.min(Math.max(frameDt, 0), 0.25);
    let n = 0;
    while (this.acc >= this.stepSize && n < this.maxSteps) {
      step(this.stepSize);
      this.acc -= this.stepSize;
      n++;
    }
    // Spiral-of-death guard: drop the backlog if we couldn't keep up.
    if (n === this.maxSteps && this.acc >= this.stepSize) this.acc = 0;
    return this.acc / this.stepSize;
  }

  reset(): void {
    this.acc = 0;
  }
}
