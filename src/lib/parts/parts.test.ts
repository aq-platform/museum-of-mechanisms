import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { Chain, ChainPath } from "./chain";
import { Gear, gearGeometry } from "./gear";
import { gearDimensions } from "./involute";
import { createPin, createRod, createShaft, placeRod } from "./rods";
import { helicalSpringRate, Spring, springEnergy, springForce } from "./spring";
import { MeshStandardMaterial } from "three";

const material = new MeshStandardMaterial();

describe("gear mesh", () => {
  it("builds extruded geometry of the right size, centred on its axis", () => {
    const spec = { teeth: 24, module: 0.01 };
    const g = gearGeometry(spec, { thickness: 0.02, bore: 0.01 });
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.max.z - box.min.z).toBeCloseTo(0.02, 9);
    expect(box.min.z + box.max.z).toBeCloseTo(0, 9);
    expect(box.max.x).toBeCloseTo(gearDimensions(spec).tipRadius, 3);
  });
  it("turns about z", () => {
    const gear = new Gear({ teeth: 20, module: 0.01 }, material);
    gear.setAngle(0.7);
    expect(gear.angle).toBe(0.7);
  });
  it("builds a ring gear and rejects an oversize bore", () => {
    const ring = gearGeometry({ teeth: 48, module: 0.01, internal: true });
    ring.computeBoundingBox();
    expect(ring.boundingBox!.max.x).toBeCloseTo(0.24 + 0.0125 + 0.03, 3);
    expect(() => gearGeometry({ teeth: 20, module: 0.01 }, { bore: 0.2 })).toThrow(RangeError);
  });
});

describe("rods, shafts and pins", () => {
  it("places a rod with its ends at the two points", () => {
    const a = new Vector3(1, 2, 3);
    const b = new Vector3(4, 6, 3);
    const rod = createRod(a, b, 0.01, material);
    rod.updateMatrixWorld();
    expect(rod.scale.y).toBeCloseTo(5, 12);
    const top = new Vector3(0, 0.5, 0).applyMatrix4(rod.matrixWorld);
    const bottom = new Vector3(0, -0.5, 0).applyMatrix4(rod.matrixWorld);
    expect(top.distanceTo(b)).toBeLessThan(1e-9);
    expect(bottom.distanceTo(a)).toBeLessThan(1e-9);
    placeRod(rod, a, new Vector3(1, 2, 8));
    expect(rod.scale.y).toBeCloseTo(5, 12);
  });
  it("aligns a shaft with z and gives a pin a head", () => {
    const shaft = createShaft(2, 0.05, material);
    shaft.updateMatrixWorld();
    expect(new Vector3(0, 0.5, 0).applyMatrix4(shaft.matrixWorld).z).toBeCloseTo(1, 12);
    expect(createPin(0.1, 0.01, material).children).toHaveLength(2);
    expect(() => createShaft(0, 1, material)).toThrow(RangeError);
  });
});

describe("spring", () => {
  it("obeys Hooke's law", () => {
    expect(springForce(200, 0.08, 0.1)).toBeCloseTo(4, 12);
    expect(springForce(200, 0.12, 0.1)).toBeCloseTo(-4, 12);
    expect(springEnergy(200, 0.08, 0.1)).toBeCloseTo(0.04, 12);
  });
  it("computes the helical spring rate", () => {
    // 2 mm steel wire, 20 mm coil, 10 active coils.
    expect(helicalSpringRate(79.3e9, 0.002, 0.02, 10)).toBeCloseTo(1982.5, 1);
  });
  it("redraws its coils to the new length and stops at solid height", () => {
    const spring = new Spring({ coils: 8, radius: 0.02, wireRadius: 0.002, restLength: 0.1, stiffness: 500 }, material);
    const first = spring.mesh.geometry;
    spring.setLength(0.06);
    expect(spring.mesh.geometry).not.toBe(first);
    spring.mesh.geometry.computeBoundingBox();
    expect(spring.mesh.geometry.boundingBox!.max.z).toBeCloseTo(0.06 + 0.002, 3);
    expect(spring.force).toBeCloseTo(500 * 0.04, 9);
    spring.setLength(0);
    expect(spring.length).toBeCloseTo(spring.solidLength, 12);
  });
});

describe("chain path", () => {
  const r = 0.1;
  const path = new ChainPath([
    { x: 0, y: 0, radius: r },
    { x: 1, y: 0, radius: r },
  ]);
  it("has the length of two straights and a full wrap", () => {
    expect(path.length).toBeCloseTo(2 * Math.PI * r + 2, 9);
  });
  it("is continuous and stays on the wheels or the tangent lines", () => {
    let prev = path.pointAt(0);
    const step = path.length / 2000;
    for (let i = 1; i <= 2000; i++) {
      const p = path.pointAt(i * step);
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(step * 1.001);
      prev = p;
    }
    // Along the bottom straight the chain runs +x at y = -r; along the top it returns at y = +r.
    const bottom = path.pointAt((r * Math.PI) / 2 + 0.5);
    expect(bottom.y).toBeCloseTo(-r, 9);
    expect(Math.cos(bottom.angle)).toBeCloseTo(1, 9);
  });
  it("wraps around when asked for a distance beyond one loop", () => {
    const a = path.pointAt(0.3);
    const b = path.pointAt(0.3 + path.length);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
  });
  it("handles unequal wheels with the exact belt length", () => {
    const big = 0.3;
    const small = 0.1;
    const d = 1;
    const p = new ChainPath([
      { x: 0, y: 0, radius: big },
      { x: d, y: 0, radius: small },
    ]);
    const phi = Math.asin((big - small) / d);
    const expected = 2 * Math.sqrt(d * d - (big - small) ** 2) + big * (Math.PI + 2 * phi) + small * (Math.PI - 2 * phi);
    expect(p.length).toBeCloseTo(expected, 9);
  });
  it("needs two wheels that do not contain each other", () => {
    expect(() => new ChainPath([{ x: 0, y: 0, radius: 1 }])).toThrow(RangeError);
    expect(
      () =>
        new ChainPath([
          { x: 0, y: 0, radius: 1 },
          { x: 0.1, y: 0, radius: 0.2 },
        ]),
    ).toThrow(RangeError);
  });
});

describe("chain links", () => {
  it("closes the loop with a whole number of links and slides along the path", () => {
    const path = new ChainPath([
      { x: 0, y: 0, radius: 0.1 },
      { x: 1, y: 0, radius: 0.1 },
    ]);
    const chain = new Chain(path, { pitch: 0.05, width: 0.01 }, material);
    expect(chain.linkCount * chain.pitch).toBeCloseTo(path.length, 9);
    const before = chain.mesh.instanceMatrix.array.slice(0, 16);
    chain.setOffset(chain.pitch * 0.5);
    expect(Array.from(chain.mesh.instanceMatrix.array.slice(0, 16))).not.toEqual(Array.from(before));
    // Moving by exactly one link pitch puts link 1 where link 0 was.
    chain.setOffset(0);
    const link1 = Array.from(chain.mesh.instanceMatrix.array.slice(16, 32));
    chain.setOffset(chain.pitch);
    const moved = Array.from(chain.mesh.instanceMatrix.array.slice(0, 16));
    moved.forEach((v, i) => {
      expect(v).toBeCloseTo(link1[i] as number, 5);
    });
  });
});
