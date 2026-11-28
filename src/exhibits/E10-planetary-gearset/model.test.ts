import { describe, expect, it } from "vitest";
import { Rng } from "../../core/rng";
import { internalMeshedAngle, meshCollisions, meshedAngle } from "../../lib/parts";
import { carrierAngle, createModel, MODULE, PLANET_TEETH, PLANETS, planetAxis, RING_TEETH, ringAngle, SUN_TEETH, sunAngle, willisRatio } from "./model";
import type { Member, PlanetaryModel } from "./model";

const DT = 1 / 120;
const fresh = (): PlanetaryModel => createModel(new Rng(1).stream("E10"));
const num = (m: PlanetaryModel, key: string): number => m.metrics[key] as number;

interface Run {
  worstWillis: number;
  worstMesh: number;
  worstSpeedBalance: number;
  worstPlanetSpin: number;
}

/** Steps for `seconds` and checks, from the speeds in the metrics at every step, the Willis equation and the planet's spin. */
function run(m: PlanetaryModel, seconds: number): Run {
  const out: Run = { worstWillis: 0, worstMesh: 0, worstSpeedBalance: 0, worstPlanetSpin: 0 };
  const k = RING_TEETH / SUN_TEETH;
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    m.step(DT);
    const s = num(m, "sunSpeed");
    const r = num(m, "ringSpeed");
    const c = num(m, "carrierSpeed");
    // Willis: (ωs − ωc) = −(Zr/Zs)(ωr − ωc), written without a division so a stopped train still counts.
    out.worstWillis = Math.max(out.worstWillis, Math.abs(s - c + k * (r - c)));
    out.worstMesh = Math.max(out.worstMesh, num(m, "meshError"));
    // A planet rolling on the sun turns relative to the carrier at −(ωs − ωc) Zs / Zp.
    out.worstPlanetSpin = Math.max(out.worstPlanetSpin, Math.abs(num(m, "planetSpin") + ((s - c) * SUN_TEETH) / PLANET_TEETH));
    const held: Member = m.locked;
    out.worstSpeedBalance = Math.max(out.worstSpeedBalance, Math.abs(num(m, held === "sun" ? "sunSpeed" : held === "ring" ? "ringSpeed" : "carrierSpeed")));
  }
  return out;
}

function expectCriterion(m: PlanetaryModel): void {
  const expected = willisRatio(m.input, m.output);
  expect(num(m, "expectedRatio")).toBeCloseTo(expected, 12);
  expect(num(m, "ratio")).toBeCloseTo(expected, 6);
  expect(num(m, "willisRatio")).toBeCloseTo(-RING_TEETH / SUN_TEETH, 6);
  expect(num(m, "ratioSunLocked")).toBeCloseTo(RING_TEETH / (RING_TEETH + SUN_TEETH), 9);
  expect(num(m, "ratioRingLocked")).toBeCloseTo(SUN_TEETH / (RING_TEETH + SUN_TEETH), 9);
  expect(num(m, "ratioCarrierLocked")).toBeCloseTo(-SUN_TEETH / RING_TEETH, 9);
  expect(m.criterion.met, m.criterion.detail).toBe(true);
}

describe("E10 planetary gearset", () => {
  it("holds the ring at the default setting: sun in, carrier out at 1/3.5", () => {
    const m = fresh();
    const r = run(m, 60);
    expect(m.locked).toBe("ring");
    expect(num(m, "ringSpeed")).toBe(0);
    expect(num(m, "carrierSpeed") / num(m, "sunSpeed")).toBeCloseTo(1 / (1 + RING_TEETH / SUN_TEETH), 9);
    expect(num(m, "ratio")).toBeCloseTo(SUN_TEETH / (SUN_TEETH + RING_TEETH), 6);
    expect(r.worstWillis).toBeLessThan(1e-9);
    expect(r.worstMesh).toBeLessThan(1e-9);
    expect(r.worstPlanetSpin).toBeLessThan(1e-9);
    expect(r.worstSpeedBalance).toBe(0);
    expectCriterion(m);
  });

  it("holds the sun: ring in, carrier out at Zr / (Zr + Zs), the planets rolling inside the ring", () => {
    const m = fresh();
    m.locked = "sun";
    const r = run(m, 60);
    expect(num(m, "sunSpeed")).toBe(0);
    expect(num(m, "carrierSpeed") / num(m, "ringSpeed")).toBeCloseTo(RING_TEETH / (RING_TEETH + SUN_TEETH), 9);
    expect(num(m, "ratio")).toBeCloseTo(60 / 84, 6);
    expect(r.worstWillis).toBeLessThan(1e-9);
    expect(r.worstMesh).toBeLessThan(1e-9);
    expect(r.worstPlanetSpin).toBeLessThan(1e-9);
    expect(r.worstSpeedBalance).toBe(0);
    expectCriterion(m);
  });

  it("holds the carrier at a faster input: sun in, ring out, reversed at −Zs / Zr", () => {
    const m = fresh();
    m.locked = "carrier";
    m.inputSpeed = 9;
    const r = run(m, 60);
    expect(num(m, "carrierSpeed")).toBe(0);
    expect(num(m, "ringSpeed") / num(m, "sunSpeed")).toBeCloseTo(-SUN_TEETH / RING_TEETH, 9);
    expect(num(m, "ratio")).toBeCloseTo(-0.4, 6);
    expect(num(m, "ringSpeed")).toBeCloseTo(-0.4 * 9, 6);
    expect(r.worstWillis).toBeLessThan(1e-9);
    expect(r.worstMesh).toBeLessThan(1e-9);
    expect(r.worstPlanetSpin).toBeLessThan(1e-9);
    expectCriterion(m);
  });

  it("swaps input and output: the ratio becomes the reciprocal, an overdrive", () => {
    const m = fresh();
    m.swapped = true;
    const r = run(m, 60);
    expect(m.input).toBe("carrier");
    expect(m.output).toBe("sun");
    expect(num(m, "ratio")).toBeCloseTo(1 + RING_TEETH / SUN_TEETH, 6);
    expect(num(m, "sunSpeed") / num(m, "carrierSpeed")).toBeCloseTo(3.5, 9);
    expect(r.worstWillis).toBeLessThan(1e-9);
    expectCriterion(m);
  });

  it("keeps every planet in mesh with both the sun and the ring at 360 sampled turns of the carrier", () => {
    for (let i = 0; i < 360; i++) {
      const sun = (TWO_PI * i) / 360;
      const carrier = 0.37 * sun - 1;
      const ring = ringAngle(sun, carrier);
      for (let k = 0; k < PLANETS; k++) {
        const axis = planetAxis(carrier, k);
        const fromSun = meshedAngle(SUN_TEETH, PLANET_TEETH, sun, axis);
        const fromRing = internalMeshedAngle(RING_TEETH, PLANET_TEETH, ring, axis);
        // The planet is the same after one tooth pitch of turn.
        const d = Math.sin(((fromSun - fromRing) * PLANET_TEETH) / 2);
        expect(Math.abs(d)).toBeLessThan(1e-9);
      }
      expect(sunAngle(ring, carrier)).toBeCloseTo(sun, 9);
      expect(carrierAngle(sun, ring)).toBeCloseTo(carrier, 9);
    }
  });

  it("has tooth outlines that never overlap, sun to planet and planet to ring", () => {
    const sun = { teeth: SUN_TEETH, module: MODULE };
    const planet = { teeth: PLANET_TEETH, module: MODULE };
    expect(meshCollisions(sun, planet)).toEqual([]);
    expect(meshCollisions({ teeth: RING_TEETH, module: MODULE, internal: true }, planet)).toEqual([]);
    expect((SUN_TEETH + RING_TEETH) % PLANETS).toBe(0);
    expect(RING_TEETH).toBe(SUN_TEETH + 2 * PLANET_TEETH);
  });

  it("changes the held member without a jump, then resets every control", () => {
    const m = fresh();
    run(m, 5);
    const before = { ...m.angles };
    m.locked = "sun";
    m.step(DT);
    for (const key of ["sun", "ring", "carrier"] as const) expect(Math.abs(m.angles[key] - before[key])).toBeLessThan(1e-3);
    run(m, 5);
    m.inputSpeed = 12;
    m.swapped = true;
    m.reset();
    expect(m.locked).toBe("ring");
    expect(m.swapped).toBe(false);
    expect(m.inputSpeed).toBe(4);
    expect(m.angles.sun).toBe(0);
    expect(num(m, "sunSpeed")).toBe(0);
  });
});

const TWO_PI = 2 * Math.PI;
