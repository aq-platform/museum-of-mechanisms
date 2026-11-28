/**
 * Particle water. A fixed pool of particles, each standing for `unitVolume` cubic metres, that falls under gravity,
 * settles into open-topped basins and can be carried by a mechanism. Exhibit E31 reuses it for the water that
 * drives its wheel. Pure mathematics: no Three.js and no DOM, so a model can own one.
 *
 * Every particle is in one of four states:
 *
 *   FREE      flying: gravity moves it. It lands when it falls through the surface of a basin it is over.
 *   RESTING   at rest in a basin. Its height follows the basin's depth, so a basin fills and drains as particles
 *             land in it and leave it. Particles do not collide; they only share the depth.
 *   HELD      owned by a mechanism, which sets `x`, `y` and `z` itself (a pocket of a screw, a bucket, a pipe).
 *   INACTIVE  in the spare pool, not drawn.
 *
 * Typical use: `addBasin` for each tank, `fill` the first, call `step(dt)` every model step, and move particles
 * between the states with `take`, `release`, `emit` and `remove`. A view draws particles `0 .. capacity - 1` whose
 * `state` is not INACTIVE, at `x`, `y`, `z`.
 *
 * Randomness comes from the RngStream given to the constructor and is drawn only by the constructor and `reset`, in
 * a fixed order, so a rewound stream gives the same water again.
 */
import type { RngStream } from "../../core/rng";

export const GRAVITY = 9.81;

export const FREE = 0;
export const RESTING = 1;
export const HELD = 2;
export const INACTIVE = 3;
export type ParticleState = typeof FREE | typeof RESTING | typeof HELD | typeof INACTIVE;

/** Particles that fall this far below the plinth are removed and counted in `lost`. */
const FLOOR_KILL = -0.3;
/** Resting particles stay this far (in metres) from a basin's walls. */
const WALL_MARGIN = 0.02;

/** An open-topped tank: a rectangle on the floor, and the particles resting in it. */
export class Basin {
  /** Indices of the resting particles. */
  readonly members: number[] = [];

  constructor(
    public x0: number,
    public x1: number,
    public z0: number,
    public z1: number,
    /** Height of the basin's floor. */
    public floorY: number,
    private readonly unitVolume: number,
  ) {}

  get area(): number {
    return (this.x1 - this.x0) * (this.z1 - this.z0);
  }

  get count(): number {
    return this.members.length;
  }

  /** Depth of the water, in metres. */
  get depth(): number {
    return (this.members.length * this.unitVolume) / this.area;
  }

  get surfaceY(): number {
    return this.floorY + this.depth;
  }

  /** True when the point (x, z) is over the basin. */
  contains(x: number, z: number): boolean {
    return x >= this.x0 && x <= this.x1 && z >= this.z0 && z <= this.z1;
  }
}

export class ParticleWater {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly vz: Float64Array;
  readonly state: Uint8Array;
  readonly basins: Basin[] = [];
  /** Particles that left the world without landing in a basin. Zero in a well-aimed exhibit. */
  lost = 0;

  /** Where in the depth a resting particle sits, 0 (floor) to 1 (surface). */
  private readonly rise: Float64Array;
  /** Where in the basin's width and depth a particle settles, -0.5 to 0.5. */
  private readonly spreadX: Float64Array;
  private readonly spreadZ: Float64Array;
  private readonly basinOf: Int32Array;
  private readonly slot: Int32Array;
  private spare: number[] = [];
  private readonly depths: number[] = [];

  constructor(
    readonly capacity: number,
    /** Volume of water one particle stands for, in cubic metres. */
    readonly unitVolume: number,
    private readonly rng: RngStream,
  ) {
    this.x = new Float64Array(capacity);
    this.y = new Float64Array(capacity);
    this.z = new Float64Array(capacity);
    this.vx = new Float64Array(capacity);
    this.vy = new Float64Array(capacity);
    this.vz = new Float64Array(capacity);
    this.state = new Uint8Array(capacity).fill(INACTIVE);
    this.rise = new Float64Array(capacity);
    this.spreadX = new Float64Array(capacity);
    this.spreadZ = new Float64Array(capacity);
    this.basinOf = new Int32Array(capacity).fill(-1);
    this.slot = new Int32Array(capacity).fill(-1);
    this.draw();
    this.spare = this.allIndices();
  }

  private allIndices(): number[] {
    // The spare pool is a stack: the lowest index comes out first.
    return Array.from({ length: this.capacity }, (_, i) => this.capacity - 1 - i);
  }

  private draw(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.rise[i] = 0.04 + 0.96 * this.rng.next();
      this.spreadX[i] = this.rng.next() - 0.5;
      this.spreadZ[i] = this.rng.next() - 0.5;
    }
  }

  /** Adds a basin and returns it. Move it later with `moveBasin`. */
  addBasin(x0: number, x1: number, z0: number, z1: number, floorY: number): Basin {
    const basin = new Basin(x0, x1, z0, z1, floorY, this.unitVolume);
    this.basins.push(basin);
    return basin;
  }

  /** Moves a basin and the water resting in it: `dx` along x, `dy` for the floor. */
  moveBasin(basin: Basin, dx: number, dy: number): void {
    basin.x0 += dx;
    basin.x1 += dx;
    basin.floorY += dy;
    for (const i of basin.members) this.x[i] = (this.x[i] as number) + dx;
    this.settle();
  }

  /** Takes up to `count` spare particles and lets them rest in `basin`. Returns how many it placed. */
  fill(basin: Basin, count: number): number {
    let placed = 0;
    for (; placed < count; placed++) {
      const i = this.spare.pop();
      if (i === undefined) break;
      this.x[i] = (basin.x0 + basin.x1) / 2 + (this.spreadX[i] as number) * (basin.x1 - basin.x0 - 2 * WALL_MARGIN);
      this.z[i] = (basin.z0 + basin.z1) / 2 + (this.spreadZ[i] as number) * (basin.z1 - basin.z0 - 2 * WALL_MARGIN);
      this.rest(i, basin);
    }
    this.settle();
    return placed;
  }

  /** Starts a free particle at the given position and velocity. Returns its index, or -1 when the pool is empty. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number): number {
    const i = this.spare.pop();
    if (i === undefined) return -1;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.state[i] = FREE;
    return i;
  }

  /** Removes particle `i` from the world and returns it to the spare pool. */
  remove(i: number): void {
    this.unrest(i);
    this.state[i] = INACTIVE;
    this.spare.push(i);
  }

  /** Hands the resting particle of `basin` nearest to (x, z) to the caller, who now sets its position. -1 when the basin is empty. */
  take(basin: Basin, x: number, z: number): number {
    let best = -1;
    let bestDistance = Infinity;
    for (const i of basin.members) {
      const d = ((this.x[i] as number) - x) ** 2 + ((this.z[i] as number) - z) ** 2;
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    if (best >= 0) {
      this.unrest(best);
      this.state[best] = HELD;
    }
    return best;
  }

  /** Lets a held particle go from where it is, with the given velocity. */
  release(i: number, vx: number, vy: number, vz: number): void {
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.state[i] = FREE;
  }

  /** Back to an empty world: every particle spare, every basin empty, the random draws repeated. Basins keep their boxes. */
  reset(): void {
    for (const b of this.basins) b.members.length = 0;
    this.state.fill(INACTIVE);
    this.basinOf.fill(-1);
    this.slot.fill(-1);
    this.spare = this.allIndices();
    this.lost = 0;
    this.draw();
  }

  /** Advances free particles under gravity and lets resting particles follow the water level. */
  step(dt: number): void {
    const { basins, state, x, y, z, vx, vy, vz } = this;
    for (let b = 0; b < basins.length; b++) this.depths[b] = (basins[b] as Basin).depth;
    for (let i = 0; i < this.capacity; i++) {
      const s = state[i];
      if (s === RESTING) {
        const b = this.basinOf[i] as number;
        y[i] = (basins[b] as Basin).floorY + (this.depths[b] as number) * (this.rise[i] as number);
      } else if (s === FREE) {
        vy[i] = (vy[i] as number) - GRAVITY * dt;
        x[i] = (x[i] as number) + (vx[i] as number) * dt;
        y[i] = (y[i] as number) + (vy[i] as number) * dt;
        z[i] = (z[i] as number) + (vz[i] as number) * dt;
        this.land(i);
      }
    }
  }

  private land(i: number): void {
    const px = this.x[i] as number;
    const py = this.y[i] as number;
    const pz = this.z[i] as number;
    for (let b = 0; b < this.basins.length; b++) {
      const basin = this.basins[b] as Basin;
      if (basin.contains(px, pz) && py <= basin.surfaceY && (this.vy[i] as number) < 0) {
        const lo = basin.x0 + WALL_MARGIN;
        const hi = basin.x1 - WALL_MARGIN;
        this.x[i] = Math.min(hi, Math.max(lo, px + (this.spreadX[i] as number) * 0.5 * (basin.x1 - basin.x0)));
        this.z[i] = Math.min(basin.z1 - WALL_MARGIN, Math.max(basin.z0 + WALL_MARGIN, pz + (this.spreadZ[i] as number) * 0.5 * (basin.z1 - basin.z0)));
        this.rest(i, basin);
        return;
      }
    }
    if (py < FLOOR_KILL) {
      this.lost++;
      this.remove(i);
    }
  }

  private rest(i: number, basin: Basin): void {
    this.state[i] = RESTING;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.vz[i] = 0;
    this.basinOf[i] = this.basins.indexOf(basin);
    this.slot[i] = basin.members.length;
    basin.members.push(i);
  }

  private unrest(i: number): void {
    if (this.state[i] !== RESTING) return;
    const basin = this.basins[this.basinOf[i] as number] as Basin;
    const at = this.slot[i] as number;
    const last = basin.members.pop() as number;
    if (last !== i) {
      basin.members[at] = last;
      this.slot[last] = at;
    }
    this.basinOf[i] = -1;
    this.slot[i] = -1;
  }

  /** Puts every resting particle at its height in the water. */
  private settle(): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.state[i] !== RESTING) continue;
      const basin = this.basins[this.basinOf[i] as number] as Basin;
      this.y[i] = basin.floorY + basin.depth * (this.rise[i] as number);
    }
  }
}
