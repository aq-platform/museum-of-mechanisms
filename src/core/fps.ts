/** Measures the frame rate over fixed windows of real time (R24). */
export class FpsCounter {
  private frames = 0;
  private elapsed = 0;
  private value = 0;

  /** `windowSeconds`: how much real time each reading averages. */
  constructor(private readonly windowSeconds = 0.5) {}

  /** The last completed reading in frames per second; 0 before the first window ends. */
  get fps(): number {
    return this.value;
  }

  /** Records one rendered frame that took `dt` real seconds. Returns true when a new reading was produced. */
  frame(dt: number): boolean {
    if (!(dt > 0)) return false;
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed < this.windowSeconds) return false;
    this.value = this.frames / this.elapsed;
    this.frames = 0;
    this.elapsed = 0;
    return true;
  }

  reset(): void {
    this.frames = 0;
    this.elapsed = 0;
    this.value = 0;
  }
}
