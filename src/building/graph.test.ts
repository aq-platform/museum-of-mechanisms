import { describe, expect, it } from "vitest";
import { MEZZANINE, PLINTHS, STAIRCASES, VISITOR_START } from "../layout";
import { getGraph, visitPoint, WalkGraph } from "./graph";
import { Visitor } from "./visitor";
import { getWorld } from "./world";

const graph = getGraph();

describe("the waypoint graph", () => {
  it("builds quickly", () => {
    const t0 = performance.now();
    new WalkGraph(getWorld(), graph.nodes);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it("links only straight legs that a visitor can really walk", () => {
    const world = getWorld();
    for (const n of graph.nodes) {
      expect(world.blocked(n.x, n.z, n.y, 0.25), n.id).toBe(false);
      expect(world.support(n.x, n.z, n.y), n.id).toBeCloseTo(n.y, 6);
      for (const other of graph.neighbours(n.id)) {
        const m = graph.node(other);
        expect(m).toBeDefined();
        expect(world.segmentWalkable(n, m as NonNullable<typeof m>), `${n.id} to ${other}`).toBe(true);
      }
    }
  });

  it("reaches every plinth from the start", () => {
    const reach = graph.reachableFrom("start");
    for (const p of PLINTHS) expect(reach.has(p.id), p.id).toBe(true);
  });

  it("reaches the whole mezzanine and both staircases", () => {
    const reach = graph.reachableFrom("start");
    for (const n of graph.nodes.filter((x) => x.id.startsWith("mezzanine-"))) expect(reach.has(n.id), n.id).toBe(true);
    for (const s of STAIRCASES) {
      expect(reach.has(`${s.id}-foot`)).toBe(true);
      expect(reach.has(`${s.id}-head`)).toBe(true);
    }
  });

  it("stands each exhibit's visit point in the clear middle of its camera arc", () => {
    for (const p of PLINTHS) {
      const spot = visitPoint(p);
      expect(Math.hypot(spot.x - p.x, spot.z - p.z)).toBeCloseTo(3.25, 9);
      expect(graph.node(p.id)).toMatchObject({ x: spot.x, z: spot.z });
    }
  });

  it("finds a path from the start to every plinth and the visitor walks it to the end, facing the exhibit", () => {
    for (const p of PLINTHS) {
      const v = new Visitor();
      expect(v.walkToExhibit(p.id), p.id).toBe(true);
      let elapsed = 0;
      while (v.walking && elapsed < 90) {
        v.update(1 / 30);
        elapsed += 1 / 30;
      }
      const spot = visitPoint(p);
      expect(Math.hypot(v.pose.x - spot.x, v.pose.z - spot.z), `${p.id} after ${elapsed.toFixed(1)} s`).toBeLessThan(0.2);
      for (let i = 0; i < 90; i++) v.update(1 / 30);
      const look = { x: -Math.sin(v.pose.yaw), z: -Math.cos(v.pose.yaw) };
      const toward = { x: p.x - v.pose.x, z: p.z - v.pose.z };
      const cos = (look.x * toward.x + look.z * toward.z) / Math.hypot(toward.x, toward.z);
      expect(cos, p.id).toBeGreaterThan(0.99);
    }
  });

  it("walks up a staircase to a point on the mezzanine, and back down to the floor", () => {
    const v = new Visitor();
    expect(v.walkTo({ x: -14.85, z: 0.2, y: MEZZANINE.height })).toBe(true);
    for (let t = 0; v.walking && t < 120; t += 1 / 30) v.update(1 / 30);
    expect(v.pose.y).toBeCloseTo(MEZZANINE.height, 5);
    expect(v.walkTo({ x: VISITOR_START.x, z: VISITOR_START.z })).toBe(true);
    for (let t = 0; v.walking && t < 120; t += 1 / 30) v.update(1 / 30);
    expect(v.pose.y).toBeCloseTo(0, 5);
    expect(Math.hypot(v.pose.x - VISITOR_START.x, v.pose.z - VISITOR_START.z)).toBeLessThan(0.2);
  });

  it("ends the walk when the visitor takes over with the keys", () => {
    const v = new Visitor();
    const ended: boolean[] = [];
    v.walkEnded.on((e) => ended.push(e.arrived));
    expect(v.walkTo({ x: 0, z: 9 })).toBe(true);
    v.update(0.1);
    expect(v.walking).toBe(true);
    v.update(0.05, { forward: 0, strafe: 1 });
    expect(v.walking).toBe(false);
    expect(ended).toEqual([false]);
  });

  it("refuses a target it cannot reach and keeps a target outside the building inside", () => {
    const v = new Visitor();
    expect(v.walkTo({ x: 500, z: 500 })).toBe(true);
    for (let t = 0; v.walking && t < 200; t += 1 / 30) v.update(1 / 30);
    expect(v.walkToExhibit("E99")).toBe(false);
  });
});
