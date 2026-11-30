import { clearSegment, distance, type Point } from "./geometry";

const HEIGHT = 1.9;
const GRID = 0.5;
const key = (x: number, z: number): string => `${x},${z}`;
const point = (x: number, z: number): Point => ({ x: x * GRID, y: HEIGHT, z: z * GRID });

/** Deterministic A* through the building; every edge clears a camera sphere. */
export function groundPath(from: Point, to: Point): Point[] {
  const start = { ...from, y: HEIGHT };
  const end = { ...to, y: HEIGHT };
  if (!clearSegment(from, start) || !clearSegment(end, to)) throw new Error("Tour endpoint cannot reach the aisle");
  if (clearSegment(start, end)) return [start, end, to];
  interface Node { x: number; z: number; cost: number; score: number; parent: Node | null }
  const heap: Node[] = [];
  const push = (node: Node): void => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent]!.score <= node.score) break;
      heap[i] = heap[parent]!;
      i = parent;
    }
    heap[i] = node;
  };
  const pop = (): Node => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      let i = 0;
      while (i * 2 + 1 < heap.length) {
        let child = i * 2 + 1;
        if (child + 1 < heap.length && heap[child + 1]!.score < heap[child]!.score) child++;
        if (heap[child]!.score >= last.score) break;
        heap[i] = heap[child]!;
        i = child;
      }
      heap[i] = last;
    }
    return top;
  };
  const costs = new Map<string, number>();
  const sx = Math.round(start.x / GRID), sz = Math.round(start.z / GRID);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const x = sx + dx, z = sz + dz, p = point(x, z);
    if (!clearSegment(start, p)) continue;
    const cost = distance(start, p);
    costs.set(key(x, z), cost);
    push({ x, z, cost, score: cost + distance(p, end), parent: null });
  }
  while (heap.length > 0) {
    const node = pop();
    if (node.cost !== costs.get(key(node.x, node.z))) continue;
    const p = point(node.x, node.z);
    if (distance(p, end) < 1 && clearSegment(p, end)) {
      const route = [end, to];
      for (let n: Node | null = node; n !== null; n = n.parent) route.unshift(point(n.x, n.z));
      route.unshift(start);
      // Remove grid zigzags, retaining only straight, clearance-tested chords.
      const simple: Point[] = [];
      let i = 0;
      while (i < route.length) {
        simple.push(route[i]!);
        let j = route.length - 1;
        while (j > i + 1 && !clearSegment(route[i]!, route[j]!)) j--;
        i = j > i ? j : i + 1;
      }
      return simple;
    }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (dx === 0 && dz === 0) continue;
      const x = node.x + dx, z = node.z + dz;
      if (Math.abs(x) > 130 || Math.abs(z) > 130) continue;
      const next = point(x, z), cost = node.cost + distance(p, next);
      if (cost >= (costs.get(key(x, z)) ?? Infinity) || !clearSegment(p, next)) continue;
      costs.set(key(x, z), cost);
      push({ x, z, cost, score: cost + distance(next, end), parent: node });
    }
  }
  throw new Error(`No clear tour path from ${from.x},${from.z} to ${to.x},${to.z}`);
}
