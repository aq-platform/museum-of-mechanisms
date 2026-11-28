import { BoxGeometry, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { Material } from "three";

export interface ChainWheel {
  x: number;
  y: number;
  /** Radius the chain runs on (the pitch radius of the sprocket). */
  radius: number;
}

interface Span {
  /** Distance along the path where this arc starts. */
  start: number;
  wheel: ChainWheel;
  /** Angle where the chain meets the wheel, and the counter-clockwise sweep it follows. */
  from: number;
  sweep: number;
  /** The straight run that follows the arc. */
  lineStart: number;
  lineLength: number;
  lineDir: number;
}

export interface ChainPoint {
  x: number;
  y: number;
  /** Direction of travel, radians. */
  angle: number;
}

const TWO_PI = 2 * Math.PI;
const wrap = (a: number): number => ((a % TWO_PI) + TWO_PI) % TWO_PI;

/**
 * The closed path of a chain that runs counter-clockwise around wheels listed in order around the loop, wrapping each
 * and crossing between neighbours on the outer tangent. Needs at least two wheels, none inside another.
 */
export class ChainPath {
  readonly length: number;
  private readonly spans: Span[] = [];

  constructor(readonly wheels: readonly ChainWheel[]) {
    const n = wheels.length;
    if (n < 2) throw new RangeError("a chain needs at least two wheels");
    // For each wheel the angle where the chain leaves it toward the next, and the angle where it arrives from the previous.
    const leave: number[] = [];
    const lineLength: number[] = [];
    const lineDir: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = wheels[i] as ChainWheel;
      const b = wheels[(i + 1) % n] as ChainWheel;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (!(a.radius > 0) || d <= Math.abs(a.radius - b.radius)) throw new RangeError("wheels must have positive radius and none may lie inside another");
      const normal = Math.atan2(dy, dx) - Math.acos((a.radius - b.radius) / d);
      leave.push(normal);
      lineDir.push(normal + Math.PI / 2);
      lineLength.push(Math.sqrt(d * d - (a.radius - b.radius) ** 2));
    }
    let s = 0;
    for (let i = 0; i < n; i++) {
      const wheel = wheels[i] as ChainWheel;
      const arrive = leave[(i + n - 1) % n] as number;
      const out = leave[i] as number;
      let sweep = wrap(out - arrive);
      // A full-turn sweep means the chain only touches the wheel at one point; keep it as a point.
      if (sweep > TWO_PI - 1e-9) sweep = 0;
      const arcLength = sweep * wheel.radius;
      this.spans.push({ start: s, wheel, from: arrive, sweep, lineStart: s + arcLength, lineLength: lineLength[i] as number, lineDir: lineDir[i] as number });
      s += arcLength + (lineLength[i] as number);
    }
    this.length = s;
  }

  /** Position and travel direction at distance s along the path (wraps around). */
  pointAt(s: number): ChainPoint {
    const t = ((s % this.length) + this.length) % this.length;
    for (let i = this.spans.length - 1; i >= 0; i--) {
      const sp = this.spans[i] as Span;
      if (t < sp.start) continue;
      if (t < sp.lineStart) {
        const a = sp.from + (t - sp.start) / sp.wheel.radius;
        return { x: sp.wheel.x + sp.wheel.radius * Math.cos(a), y: sp.wheel.y + sp.wheel.radius * Math.sin(a), angle: a + Math.PI / 2 };
      }
      const u = t - sp.lineStart;
      const leaveAngle = sp.from + sp.sweep;
      return {
        x: sp.wheel.x + sp.wheel.radius * Math.cos(leaveAngle) + u * Math.cos(sp.lineDir),
        y: sp.wheel.y + sp.wheel.radius * Math.sin(leaveAngle) + u * Math.sin(sp.lineDir),
        angle: sp.lineDir,
      };
    }
    const first = this.spans[0] as Span;
    return { x: first.wheel.x + first.wheel.radius * Math.cos(first.from), y: first.wheel.y + first.wheel.radius * Math.sin(first.from), angle: first.from + Math.PI / 2 };
  }
}

export interface ChainOptions {
  /** Distance between link pins, in metres. The link count is rounded so the links close the loop exactly. */
  pitch: number;
  /** Width of a link across the chain (z), in metres. */
  width: number;
  /** Thickness of a link in the plane of the loop, in metres. Default 0.35 × pitch. */
  thickness?: number;
}

/** Links of a chain laid out along a `ChainPath` in the xy plane. `setOffset` slides them along the path as the chain runs. */
export class Chain {
  readonly mesh: InstancedMesh;
  readonly linkCount: number;
  /** Spacing between links after rounding to a whole number. */
  readonly pitch: number;
  private offsetNow = 0;

  constructor(
    readonly path: ChainPath,
    options: ChainOptions,
    material: Material,
  ) {
    if (!(options.pitch > 0) || !(options.width > 0)) throw new RangeError("pitch and width must be positive");
    this.linkCount = Math.max(3, Math.round(path.length / options.pitch));
    this.pitch = path.length / this.linkCount;
    const geometry = new BoxGeometry(this.pitch * 0.85, options.thickness ?? options.pitch * 0.35, options.width);
    this.mesh = new InstancedMesh(geometry, material, this.linkCount);
    this.mesh.castShadow = true;
    this.setOffset(0);
  }

  get offset(): number {
    return this.offsetNow;
  }

  /** Distance the chain has travelled along the path; links sit at offset + k × pitch. */
  setOffset(offset: number): void {
    this.offsetNow = offset;
    const m = new Matrix4();
    const q = new Quaternion();
    const axis = new Vector3(0, 0, 1);
    const position = new Vector3();
    const scale = new Vector3(1, 1, 1);
    for (let k = 0; k < this.linkCount; k++) {
      const p = this.path.pointAt(offset + k * this.pitch);
      q.setFromAxisAngle(axis, p.angle);
      m.compose(position.set(p.x, p.y, 0), q, scale);
      this.mesh.setMatrixAt(k, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
