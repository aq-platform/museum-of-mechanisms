// @vitest-environment happy-dom
import { FIXED_DT } from "../core/sim";
import { InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { MARBLE, WORLD } from "./constants";
import { createMarbleBody } from "./marble-body";
import { loadRapier } from "./rapier";
import { RAIL, RAIL_SEAT, addRail, railMesh } from "./rail";

async function world() {
  const rapier = await loadRapier();
  const w = new rapier.World({ x: 0, y: -9.81, z: 0 });
  w.timestep = FIXED_DT;
  w.integrationParameters.lengthUnit = WORLD.lengthUnit;
  w.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
  return { rapier, w };
}

describe("standard rail", () => {
  it("seats a marble between the rods, above their plane by RAIL_SEAT", () => {
    expect(RAIL_SEAT).toBeCloseTo(Math.sqrt((MARBLE.radius + RAIL.rodRadius) ** 2 - (RAIL.gauge / 2) ** 2), 12);
    expect(RAIL_SEAT).toBeGreaterThan(0.012);
    expect(RAIL_SEAT).toBeLessThan(MARBLE.radius + RAIL.rodRadius);
  });

  it("holds a marble at rest at the path height", async () => {
    const { rapier, w } = await world();
    addRail(rapier, w, [{ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 1 }, { x: 0.5, y: 1, z: 2 }]);
    const marble = createMarbleBody(rapier, w, { x: 0, y: 1, z: 0.5 });
    for (let i = 0; i < 240; i++) w.step();
    const p = marble.translation();
    expect(p.y).toBeCloseTo(1, 3);
    expect(Math.abs(p.x)).toBeLessThan(0.0005);
    w.free();
  });

  it("carries a marble down a 5% slope and round a bend without losing it", async () => {
    const { rapier, w } = await world();
    const path = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * (Math.PI / 2);
      path.push({ x: 0.6 * (1 - Math.cos(a)) + 0, y: 1 - 0.05 * i * 0.04, z: 0.6 * Math.sin(a) + i * 0.04 });
    }
    addRail(rapier, w, path);
    const first = path[0] as { x: number; y: number; z: number };
    const last = path[path.length - 1] as { x: number; y: number; z: number };
    const marble = createMarbleBody(rapier, w, first);
    let reached = false;
    for (let i = 0; i < 120 * 20 && !reached; i++) {
      w.step();
      const p = marble.translation();
      reached = Math.hypot(p.x - last.x, p.z - last.z) < 0.05;
    }
    expect(reached).toBe(true);
    expect(marble.translation().y).toBeGreaterThan(last.y - 0.01);
    w.free();
  });

  it("banks the rail about its direction of travel", () => {
    const path = [{ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 1 }];
    const rodHeights = (bank: number): number[] => {
      const mesh = railMesh(path, new MeshStandardMaterial(), { bank });
      const m = new Matrix4();
      return [0, 1].map((i) => {
        mesh.getMatrixAt(i, m);
        return new Vector3().setFromMatrixPosition(m).y;
      });
    };
    const [a, b] = rodHeights(0);
    expect(a).toBeCloseTo(b as number, 9);
    const [c, d] = rodHeights(0.2);
    expect(Math.abs((c as number) - (d as number))).toBeCloseTo(RAIL.gauge * Math.sin(0.2), 6);
  });

  it("needs two points", async () => {
    const { rapier, w } = await world();
    expect(() => addRail(rapier, w, [{ x: 0, y: 0, z: 0 }])).toThrow(/two points/);
    w.free();
  });

  it("draws two rods per segment as one instanced mesh", () => {
    const mesh = railMesh([{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 2 }], new MeshStandardMaterial());
    expect(mesh).toBeInstanceOf(InstancedMesh);
    expect(mesh.count).toBe(4);
  });
});
