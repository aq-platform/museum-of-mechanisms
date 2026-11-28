/**
 * The waypoint graph: the walkable routes through the building. The minimap and the tour share it
 * through `Visitor.walkTo` and `findPath`. Pure geometry, so it runs in Node.
 */
import { CAMERA, HALLS, LOBBY, MEZZANINE, PLINTHS, ROTUNDA, STAIRCASES, VISITOR_START, hallToWorld } from "../layout";
import type { Hall, Plinth } from "../layout";
import { DOOR_ANGLES, getWorld } from "./world";
import type { World } from "./world";

export interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WaypointNode extends Point3 {
  /** For diagnostics and tests: `ring-3`, `mezzanine-7`, `E07`, `stairs-east-head`. */
  readonly id: string;
}

/** Distance from a plinth centre to where the visitor stands to look at it. */
export const VISIT_RADIUS = (CAMERA.radiusMin + CAMERA.radiusMax) / 2;
/** Radius of the ring that runs round the rotunda floor, between the machine and the mezzanine. */
export const FLOOR_RING_RADIUS = 11;
/** Radius of the ring that runs round the mezzanine, between the railing and the stairwells. */
export const MEZZANINE_RING_RADIUS = 14.85;
const RING_STEP = (15 * Math.PI) / 180;
/** The longest straight leg the graph links. */
const MAX_LEG = 14;
/** How many graph nodes a start or goal tries to attach to. */
const ATTACH = 8;

/** The standing spot in front of an exhibit: in the middle of its clear camera arc. */
export function visitPoint(p: Plinth): Point3 {
  return { x: p.x + VISIT_RADIUS * Math.cos(p.view.yaw), y: 0, z: p.z + VISIT_RADIUS * Math.sin(p.view.yaw) };
}

const AISLE_U = [20, 25, 34, 43, 52, 59];

function hallNodes(h: Hall): WaypointNode[] {
  const nodes: WaypointNode[] = [];
  for (const u of AISLE_U) {
    if (u > h.uMax - 1) continue;
    const p = hallToWorld(h, u, 0);
    nodes.push({ id: `${h.id}-aisle-${u}`, x: p.x, y: 0, z: p.z });
  }
  return nodes;
}

function ringNodes(prefix: string, radius: number, y: number): WaypointNode[] {
  const n = Math.round((2 * Math.PI) / RING_STEP);
  return Array.from({ length: n }, (_, k) => ({
    id: `${prefix}-${k}`,
    x: radius * Math.cos(k * RING_STEP),
    y,
    z: radius * Math.sin(k * RING_STEP),
  }));
}

function allNodes(): WaypointNode[] {
  const nodes: WaypointNode[] = [
    ...ringNodes("ring", FLOOR_RING_RADIUS, 0),
    ...ringNodes("mezzanine", MEZZANINE_RING_RADIUS, MEZZANINE.height),
    { id: "start", x: VISITOR_START.x, y: 0, z: VISITOR_START.z },
  ];
  for (const a of DOOR_ANGLES) {
    const r = ROTUNDA.radius - 1;
    nodes.push({ id: `door-${Math.round((a * 180) / Math.PI)}`, x: r * Math.cos(a), y: 0, z: r * Math.sin(a) });
  }
  for (const h of [LOBBY, ...HALLS]) nodes.push(...hallNodes(h));
  for (const s of STAIRCASES) {
    nodes.push({ id: `${s.id}-foot`, x: s.from.x, y: 0, z: s.from.z });
    nodes.push({ id: `${s.id}-head`, x: s.to.x, y: MEZZANINE.height, z: s.to.z });
  }
  for (const p of PLINTHS) nodes.push({ id: p.id, ...visitPoint(p) });
  return nodes;
}

interface Edge {
  readonly to: number;
  readonly cost: number;
}

const dist = (a: Point3, b: Point3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

/** A visibility graph: every pair of nodes within a leg of each other that can be walked in a straight line is linked. */
export class WalkGraph {
  readonly nodes: readonly WaypointNode[];
  private readonly edges: Edge[][];

  constructor(
    private readonly world: World,
    nodes: readonly WaypointNode[],
  ) {
    this.nodes = nodes;
    this.edges = nodes.map(() => []);
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i] as WaypointNode;
        const b = nodes[j] as WaypointNode;
        const d = dist(a, b);
        if (d > MAX_LEG || !world.segmentWalkable(a, b)) continue;
        (this.edges[i] as Edge[]).push({ to: j, cost: d });
        (this.edges[j] as Edge[]).push({ to: i, cost: d });
      }
    }
  }

  node(id: string): WaypointNode | undefined {
    return this.nodes.find((n) => n.id === id);
  }

  neighbours(id: string): string[] {
    const i = this.nodes.findIndex((n) => n.id === id);
    return i < 0 ? [] : (this.edges[i] as Edge[]).map((e) => (this.nodes[e.to] as WaypointNode).id);
  }

  /** Ids of every node that can be reached from `id`. */
  reachableFrom(id: string): Set<string> {
    const start = this.nodes.findIndex((n) => n.id === id);
    const seen = new Set<number>();
    if (start >= 0) {
      const stack = [start];
      seen.add(start);
      while (stack.length > 0) {
        for (const e of this.edges[stack.pop() as number] as Edge[]) {
          if (!seen.has(e.to)) {
            seen.add(e.to);
            stack.push(e.to);
          }
        }
      }
    }
    return new Set([...seen].map((i) => (this.nodes[i] as WaypointNode).id));
  }

  /** The graph nodes a point can walk to directly, nearest first. */
  private attach(p: Point3): number[] {
    return this.nodes
      .map((n, i) => ({ i, d: dist(p, n) }))
      .filter((c) => c.d <= MAX_LEG)
      .sort((a, b) => a.d - b.d)
      .filter((c) => this.world.segmentWalkable(p, this.nodes[c.i] as Point3))
      .slice(0, ATTACH)
      .map((c) => c.i);
  }

  /**
   * The shortest walkable route from `from` to `to`, as the points to walk through (not including `from`),
   * or null when there is none. Both ends must stand on a floor.
   */
  findPath(from: Point3, to: Point3): Point3[] | null {
    if (this.world.segmentWalkable(from, to)) return [to];
    const n = this.nodes.length;
    const startLinks = this.attach(from);
    const goalLinks = new Map<number, number>();
    for (const i of this.attach(to)) goalLinks.set(i, dist(this.nodes[i] as Point3, to));
    if (startLinks.length === 0 || goalLinks.size === 0) return null;

    const g = new Array<number>(n).fill(Infinity);
    const prev = new Array<number>(n).fill(-1);
    const open = new Set<number>();
    for (const i of startLinks) {
      g[i] = dist(from, this.nodes[i] as Point3);
      open.add(i);
    }
    let best = Infinity;
    let bestNode = -1;
    while (open.size > 0) {
      let cur = -1;
      let curF = Infinity;
      for (const i of open) {
        const f = (g[i] as number) + dist(this.nodes[i] as Point3, to);
        if (f < curF) {
          curF = f;
          cur = i;
        }
      }
      if (curF >= best) break;
      open.delete(cur);
      const tail = goalLinks.get(cur);
      if (tail !== undefined && (g[cur] as number) + tail < best) {
        best = (g[cur] as number) + tail;
        bestNode = cur;
      }
      for (const e of this.edges[cur] as Edge[]) {
        const cost = (g[cur] as number) + e.cost;
        if (cost < (g[e.to] as number)) {
          g[e.to] = cost;
          prev[e.to] = cur;
          open.add(e.to);
        }
      }
    }
    if (bestNode < 0) return null;
    const path: Point3[] = [to];
    for (let i = bestNode; i >= 0; i = prev[i] as number) path.unshift(this.nodes[i] as Point3);
    return path;
  }
}

let shared: WalkGraph | undefined;

/** The museum's graph, built on first use. */
export function getGraph(): WalkGraph {
  shared ??= new WalkGraph(getWorld(), allNodes());
  return shared;
}
