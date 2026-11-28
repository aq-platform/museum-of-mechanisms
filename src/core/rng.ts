/** Seeded randomness. Every subsystem draws from its own named stream, so adding a stream never shifts another. */

export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mix32(value: number): number {
  let x = value >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

export class RngStream {
  private state: number;

  constructor(
    readonly name: string,
    private readonly initial: number,
  ) {
    this.state = initial;
  }

  /** Returns the stream to its first value. */
  reset(): void {
    this.state = this.initial;
  }

  /** Uniform in [0, 1). mulberry32. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Uniform integer in [0, limit). */
  int(limit: number): number {
    return Math.floor(this.next() * limit);
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error("RngStream.pick on an empty array");
    return items[this.int(items.length)] as T;
  }

  /** Standard normal by Box-Muller. */
  normal(mean = 0, deviation = 1): number {
    const u = 1 - this.next();
    const v = this.next();
    return mean + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Fisher-Yates shuffle in place. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const tmp = items[i] as T;
      items[i] = items[j] as T;
      items[j] = tmp;
    }
    return items;
  }
}

export class Rng {
  readonly seed: number;
  private readonly streams = new Map<string, RngStream>();

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /** The stream called `name`; the same object every time. Its sequence depends only on the seed and the name. */
  stream(name: string): RngStream {
    let s = this.streams.get(name);
    if (s === undefined) {
      s = new RngStream(name, mix32(mix32(this.seed) ^ hashString(name)));
      this.streams.set(name, s);
    }
    return s;
  }

  /** Returns every stream to its first value. */
  reset(): void {
    for (const s of this.streams.values()) s.reset();
  }
}
