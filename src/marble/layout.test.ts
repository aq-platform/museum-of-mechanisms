import { describe, expect, it } from "vitest";
import { STAGES } from "../catalog";
import { CAMERA, MACHINE } from "../layout";
import { HOLD_ZONE_STAGES, MARBLE_COUNT } from "./constants";
import {
  CAMERA_RING,
  STAGE_LAYOUT,
  lapBudget,
  stageLayout,
  stageRise,
  worstCaseLap,
  type StageLayout,
} from "./layout";
import { inBox } from "./tracker";
import type { Box3, Port, Vec3Like } from "./types";
import { PORT_MATCH } from "./validate";

const EPS = 1e-6;
const next = (i: number): StageLayout => STAGE_LAYOUT[(i + 1) % STAGE_LAYOUT.length] as StageLayout;

const turn = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const samePort = (a: Port, b: Port): boolean =>
  Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z) <= PORT_MATCH.distance &&
  Math.abs(turn(a.heading, b.heading)) <= PORT_MATCH.heading;

const overlap = (a: Box3, b: Box3): boolean =>
  a.min.x < b.max.x - EPS &&
  b.min.x < a.max.x - EPS &&
  a.min.y < b.max.y - EPS &&
  b.min.y < a.max.y - EPS &&
  a.min.z < b.max.z - EPS &&
  b.min.z < a.max.z - EPS;

/** True when the segment from p to q passes through the inside of the box. */
function crosses(p: Vec3Like, q: Vec3Like, box: Box3): boolean {
  const lo = [box.min.x + EPS, box.min.y + EPS, box.min.z + EPS];
  const hi = [box.max.x - EPS, box.max.y - EPS, box.max.z - EPS];
  const from = [p.x, p.y, p.z];
  const to = [q.x, q.y, q.z];
  let t0 = 0;
  let t1 = 1;
  for (let axis = 0; axis < 3; axis++) {
    const a = from[axis] as number;
    const delta = (to[axis] as number) - a;
    const l = lo[axis] as number;
    const h = hi[axis] as number;
    if (Math.abs(delta) < 1e-12) {
      if (a < l || a > h) return false;
      continue;
    }
    const ta = (l - a) / delta;
    const tb = (h - a) / delta;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 > t1) return false;
  }
  return true;
}

const centre = (b: Box3): Vec3Like => ({
  x: (b.min.x + b.max.x) / 2,
  y: (b.min.y + b.max.y) / 2,
  z: (b.min.z + b.max.z) / 2,
});

const volume = (b: Box3): number => (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);

describe("marble machine layout: ports", () => {
  it("has the 30 stages in catalog order", () => {
    expect(STAGE_LAYOUT.map((s) => s.id)).toEqual(STAGES.map((s) => s.id));
    expect(stageLayout("M17").id).toBe("M17");
    expect(() => stageLayout("M31")).toThrow();
  });

  it("chains: each exit is the next entry, and M30 feeds M01", () => {
    STAGE_LAYOUT.forEach((s, i) => {
      expect(samePort(s.exit, next(i).entry), `${s.id} to ${next(i).id}`).toBe(true);
    });
    expect(STAGE_LAYOUT[29]?.id).toBe("M30");
    expect(samePort(stageLayout("M30").exit, stageLayout("M01").entry)).toBe(true);
  });

  it("puts every port inside its own stage's volumes and the neighbour's, with a horizontal heading", () => {
    STAGE_LAYOUT.forEach((s, i) => {
      for (const p of [s.entry, s.exit]) {
        expect(s.volumes.some((v) => inBox(p.position, v)), `${s.id} port ${JSON.stringify(p.position)}`).toBe(true);
        expect(Number.isFinite(p.heading)).toBe(true);
      }
      expect(next(i).volumes.some((v) => inBox(s.exit.position, v)), `${s.id} exit in ${next(i).id}`).toBe(true);
    });
  });

  it("heads each marble through its port from one stage into the next", () => {
    STAGE_LAYOUT.forEach((s, i) => {
      const ahead = { x: s.exit.position.x + 0.05 * Math.cos(s.exit.heading), y: s.exit.position.y, z: s.exit.position.z + 0.05 * Math.sin(s.exit.heading) };
      const behind = { x: s.exit.position.x - 0.05 * Math.cos(s.exit.heading), y: s.exit.position.y, z: s.exit.position.z - 0.05 * Math.sin(s.exit.heading) };
      expect(s.volumes.some((v) => inBox(behind, v)), `${s.id} before its exit`).toBe(true);
      expect(next(i).volumes.some((v) => inBox(ahead, v)), `${next(i).id} after its entry`).toBe(true);
    });
  });
});

describe("marble machine layout: volumes", () => {
  it("fits every volume and hold zone inside the reserved machine volume", () => {
    for (const s of STAGE_LAYOUT) {
      for (const b of [...s.volumes, ...(s.holdZones ?? [])]) {
        expect(b.min.y, s.id).toBeGreaterThanOrEqual(0);
        expect(b.max.y, s.id).toBeLessThanOrEqual(MACHINE.height);
        for (const x of [b.min.x, b.max.x]) {
          for (const z of [b.min.z, b.max.z]) {
            expect(Math.hypot(x - MACHINE.x, z - MACHINE.z), s.id).toBeLessThanOrEqual(MACHINE.radius);
          }
        }
        expect(volume(b), s.id).toBeGreaterThan(0);
      }
    }
  });

  it("uses the full 12 m height", () => {
    const top = Math.max(...STAGE_LAYOUT.flatMap((s) => s.volumes.map((v) => v.max.y)));
    const bottom = Math.min(...STAGE_LAYOUT.flatMap((s) => s.volumes.map((v) => v.min.y)));
    expect(MACHINE.height).toBe(12);
    expect(top).toBeGreaterThan(11.5);
    expect(bottom).toBeLessThan(0.2);
  });

  it("keeps stages apart: only neighbours in the chain may overlap", () => {
    STAGE_LAYOUT.forEach((a, i) => {
      STAGE_LAYOUT.forEach((b, j) => {
        if (j <= i) return;
        const neighbours = j === i + 1 || (i === 0 && j === STAGE_LAYOUT.length - 1);
        if (neighbours) return;
        for (const va of a.volumes) {
          for (const vb of b.volumes) expect(overlap(va, vb), `${a.id} and ${b.id}`).toBe(false);
        }
      });
    });
  });

  it("declares hold zones only for M09, M11, M13, M26 and M30, inside their volumes", () => {
    for (const s of STAGE_LAYOUT) {
      const zones = s.holdZones ?? [];
      expect(zones.length > 0, s.id).toBe(HOLD_ZONE_STAGES.includes(s.id));
      for (const z of zones) {
        expect(s.volumes.some((v) => inBox(z.min, v) && inBox(z.max, v)), `${s.id} hold zone`).toBe(true);
      }
    }
  });
});

describe("marble machine layout: heights", () => {
  const rises = new Map(STAGE_LAYOUT.map((s) => [s.id, stageRise(s)]));

  it("lifts only in M01, M10, M15, M21, M23 and M25, by the decided amounts", () => {
    const lifting = [...rises].filter(([, r]) => r > EPS).map(([id]) => id);
    expect(lifting).toEqual(["M01", "M10", "M15", "M21", "M23", "M25"]);
    expect(rises.get("M10")).toBeCloseTo(1.5, 9);
    expect(rises.get("M15")).toBeCloseTo(1, 9);
    expect(rises.get("M25")).toBeCloseTo(2, 9);
    expect(rises.get("M21")).toBeCloseTo(1, 9);
    expect(rises.get("M23")).toBeCloseTo(1.5, 9);
    expect(rises.get("M01")).toBeGreaterThan(10);
  });

  it("balances: the total descent equals the rise of M01 plus the other lifts", () => {
    let rise = 0;
    let descent = 0;
    for (const r of rises.values()) {
      if (r > 0) rise += r;
      else descent -= r;
    }
    expect(descent).toBeCloseTo(rise, 9);
    const lifts = ["M10", "M15", "M21", "M23", "M25"].reduce((sum, id) => sum + (rises.get(id) as number), 0);
    expect(descent).toBeCloseTo((rises.get("M01") as number) + lifts, 9);
  });

  it("starts M01 at the floor and ends M30 at the same height, with every port above the floor and below the top", () => {
    expect(stageLayout("M01").entry.position.y).toBeCloseTo(stageLayout("M30").exit.position.y, 9);
    for (const s of STAGE_LAYOUT) {
      for (const p of [s.entry, s.exit]) {
        expect(p.position.y, s.id).toBeGreaterThan(0.2);
        expect(p.position.y, s.id).toBeLessThan(MACHINE.height - 0.2);
      }
    }
  });
});

describe("marble machine layout: time", () => {
  const holding = ["M09", "M11", "M13", "M26", "M30"];

  it("budgets a normal lap of 170-190 s", () => {
    expect(lapBudget()).toBeGreaterThanOrEqual(170);
    expect(lapBudget()).toBeLessThanOrEqual(190);
    for (const s of STAGE_LAYOUT) expect(s.budget, s.id).toBeGreaterThan(0);
  });

  it("keeps the worst-case lap, computed from the table, within 300 s", () => {
    expect(worstCaseLap()).toBeLessThanOrEqual(300);
    expect(worstCaseLap()).toBeGreaterThan(lapBudget());
    for (const s of STAGE_LAYOUT) expect(s.worstCase, s.id).toBeGreaterThanOrEqual(s.budget);
  });

  it("lets only the holding stages wait for long", () => {
    for (const s of STAGE_LAYOUT) {
      if (holding.includes(s.id)) expect(s.worstCase - s.budget, s.id).toBeGreaterThanOrEqual(8);
      else expect(s.worstCase / s.budget, s.id).toBeLessThanOrEqual(1.2);
    }
  });
});

describe("marble machine layout: arrivals and capacity", () => {
  const pattern = (id: string) => stageLayout(id).arrival.pattern;
  const ids = (from: number, to: number): string[] => STAGES.slice(from - 1, to).map((s) => s.id);

  it("describes the worst arrival at every stage", () => {
    for (const id of ids(1, 9)) expect(pattern(id), id).toBe("single");
    for (const id of ids(10, 11)) expect(pattern(id), id).toBe("queued");
    for (const id of ids(12, 13)) expect(pattern(id), id).toBe("burst3");
    for (const id of ids(14, 26)) expect(pattern(id), id).toBe("single");
    for (const id of ids(27, 30)) expect(pattern(id), id).toBe("pair");
  });

  it("matches the group size to the pattern, with bursts inside one second", () => {
    for (const s of STAGE_LAYOUT) {
      const { pattern: p, group, spread, spacing } = s.arrival;
      expect(group, s.id).toBe(p === "burst3" ? 3 : p === "pair" ? 2 : 1);
      expect(spread, s.id).toBe(group > 1 ? 1 : 0);
      expect(spacing, s.id).toBeGreaterThan(0);
    }
  });

  it("holds at least a whole group, never more than the twelve marbles", () => {
    for (const s of STAGE_LAYOUT) {
      expect(s.capacity, s.id).toBeGreaterThanOrEqual(s.arrival.group);
      expect(s.capacity, s.id).toBeLessThanOrEqual(MARBLE_COUNT);
    }
  });

  it("holds every marble that can be in a stage while it is slow", () => {
    for (const s of STAGE_LAYOUT) {
      if (s.holdZones !== undefined) continue;
      const inside = s.arrival.group * Math.ceil(s.worstCase / s.arrival.spacing);
      expect(s.capacity, s.id).toBeGreaterThanOrEqual(Math.min(inside, MARBLE_COUNT));
    }
  });

  it("sizes the holding stages: M11 gathers three, M13 queues a burst behind its seat, M26 gathers a pair, M30 takes all twelve", () => {
    expect(stageLayout("M11").capacity).toBeGreaterThan(3);
    expect(stageLayout("M13").capacity).toBeGreaterThanOrEqual(4);
    expect(stageLayout("M26").capacity).toBeGreaterThan(2);
    expect(stageLayout("M30").capacity).toBe(MARBLE_COUNT);
    expect(stageLayout("M09").capacity).toBeGreaterThan(2);
  });
});

describe("marble machine layout: visibility", () => {
  const from = (s: StageLayout): Vec3Like => ({
    x: CAMERA_RING.radius * Math.cos(s.view.yaw),
    y: s.view.height,
    z: CAMERA_RING.radius * Math.sin(s.view.yaw),
  });

  it("keeps the camera ring outside the machine with the camera clearance to spare", () => {
    expect(CAMERA_RING.radius).toBeGreaterThanOrEqual(MACHINE.radius + CAMERA.clearance);
    expect(CAMERA_RING.minHeight).toBeLessThan(CAMERA_RING.maxHeight);
    expect(CAMERA_RING.maxHeight).toBeLessThan(MACHINE.height);
  });

  it("sees every stage's centre and both its ports from a point on the ring", () => {
    STAGE_LAYOUT.forEach((s, i) => {
      expect(s.view.height, s.id).toBeGreaterThanOrEqual(CAMERA_RING.minHeight);
      expect(s.view.height, s.id).toBeLessThanOrEqual(CAMERA_RING.maxHeight);
      const cam = from(s);
      const biggest = [...s.volumes].sort((a, b) => volume(b) - volume(a))[0] as Box3;
      const previous = STAGE_LAYOUT[(i + STAGE_LAYOUT.length - 1) % STAGE_LAYOUT.length] as StageLayout;
      const targets: [Vec3Like, readonly string[]][] = [
        [centre(biggest), [s.id]],
        [s.entry.position, [s.id, previous.id]],
        [s.exit.position, [s.id, next(i).id]],
      ];
      for (const [target, skip] of targets) {
        for (const other of STAGE_LAYOUT) {
          if (skip.includes(other.id)) continue;
          for (const v of other.volumes) expect(crosses(cam, target, v), `${s.id} is hidden by ${other.id}`).toBe(false);
        }
      }
    });
  });
});
