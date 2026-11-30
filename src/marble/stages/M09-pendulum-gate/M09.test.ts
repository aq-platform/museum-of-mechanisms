// @vitest-environment happy-dom
import { Mesh, Vector3 } from "three";
import type { Material, Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { fillerStrings } from "../../../../tests/fixtures/filler";
import { NullBackend } from "../../../audio/null-backend";
import { inBox } from "../../tracker";
import { MARBLE_COUNT, MAGAZINE_MARBLES, PORT_SPEED } from "../../constants";
import { createHeadlessMachine } from "../../harness";
import { stageLayout } from "../../layout";
import { validateStages } from "../../validate";
import * as m09 from "../../../strings/M09";
import { guardWalls } from "./colliders";
import { GateMonitor, PENDULUM, pendulumFrame } from "./gate";
import { stage } from "./index";
import { createLoop } from "./return-loop";
import { TRACK, buildTrack } from "./track";

const strings = import.meta.glob("../../../strings/M09.ts", { eager: true });
const layout = stageLayout("M09");
const WORDS = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;

/** M09 with the return rail that stands in for the rest of the machine. */
async function machine(options: { interval?: number; cruise?: number; search?: string; audio?: NullBackend } = {}) {
  const loop = createLoop(options.interval ?? layout.arrival.spacing, options.cruise ?? 0.5);
  return createHeadlessMachine({
    stages: [stage, loop.definition],
    strings: { ...strings, ...fillerStrings(["M30"]) },
    search: options.search ?? "?seed=1",
    ...(options.audio === undefined ? {} : { audioBackend: options.audio }),
  });
}

describe("M09 definition", () => {
  const track = buildTrack();

  it("keeps the ports, volumes and hold zones of the plan, and passes the stage contract", () => {
    expect(() => {
      validateStages([stage]);
    }).not.toThrow();
    expect(stage.id).toBe("M09");
    expect(stage.entry).toEqual(layout.entry);
    expect(stage.exit).toEqual(layout.exit);
    expect(stage.volumes).toEqual(layout.volumes);
    expect(stage.holdZones).toEqual(layout.holdZones);
    expect(stage.initialMarbles).toBeUndefined();
  });

  it("runs the track from the entry port to the exit port, horizontally and inside its volumes", () => {
    const first = track.upper[0] as { x: number; y: number; z: number };
    expect(first.x).toBeCloseTo(layout.entry.position.x, 6);
    expect(first.y).toBeCloseTo(layout.entry.position.y, 6);
    expect(first.z).toBeCloseTo(layout.entry.position.z, 6);
    const rail = track.lower;
    const last = rail[rail.length - 1] as { x: number; y: number; z: number };
    const before = rail[rail.length - 2] as { x: number; y: number; z: number };
    expect(last.x).toBeCloseTo(layout.exit.position.x, 6);
    expect(last.y).toBeCloseTo(layout.exit.position.y, 6);
    expect(last.z).toBeCloseTo(layout.exit.position.z, 6);
    // It leaves heading south, as the exit port says, along a level run.
    expect(Math.abs(last.x - before.x)).toBeLessThan(1e-3);
    expect(last.z - before.z).toBeGreaterThan(0);
    for (const p of [...track.upper, ...rail]) expect(stage.volumes.some((v) => inBox(p, v)), JSON.stringify(p)).toBe(true);
  });

  it("guards both sides of the upper rail, so a marble that arrives with sideways speed cannot roll off before the tray", () => {
    const last = track.upper[track.upper.length - 1] as { z: number };
    const upperGuards = guardWalls(track).filter((w) => w.from.z <= last.z + 1e-9 && w.to.z <= last.z + 1e-9);
    expect(upperGuards.filter((w) => w.from.x < layout.entry.position.x)).toHaveLength(track.upper.length - 1);
    expect(upperGuards.filter((w) => w.from.x > layout.entry.position.x)).toHaveLength(track.upper.length - 1);
    for (const w of upperGuards) {
      expect(Math.min(w.from.z, w.to.z)).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.abs(w.from.x - layout.entry.position.x)).toBeLessThan(0.03);
    }
  });

  it("hangs three pendulums over the gate straight, each with its tip just above the rods", () => {
    expect(TRACK.spots).toHaveLength(3);
    const spacing = (TRACK.spots[1] as number) - (TRACK.spots[0] as number);
    expect(spacing).toBeGreaterThan(2 * PENDULUM.tip);
    expect(TRACK.spots[2] as number).toBeLessThan(track.gate.length);
    // The arms reach no higher than the volume of the stage.
    const top = Math.max(...stage.volumes.map((v) => v.max.y));
    expect(track.gateY(0) + PENDULUM.length + 0.03).toBeLessThan(top);
  });
});

describe("M09 text (R01, R14)", () => {
  it("has a name, a 40-80 word placard and a summary in both languages, with the same keys", () => {
    expect(Object.keys(m09.es).sort()).toEqual(Object.keys(m09.en).sort());
    for (const lang of [m09.en, m09.es]) {
      expect(lang.name.length).toBeGreaterThan(0);
      expect(lang.summary.length).toBeGreaterThan(0);
      expect(WORDS(lang.placard)).toBeGreaterThanOrEqual(40);
      expect(WORDS(lang.placard)).toBeLessThanOrEqual(80);
    }
    expect(m09.es.placard).not.toBe(m09.en.placard);
    expect(m09.es.summary).not.toBe(m09.en.summary);
  });

  it("serves them through the runtime in the current language", async () => {
    const h = await machine();
    expect(h.rt.strings.get("M09", "name")).toBe(m09.en.name);
    h.rt.strings.setLang("es");
    expect(h.rt.strings.get("M09", "placard")).toBe(m09.es.placard);
  });
});

describe("M09 look and sound (R07, R16, R17)", () => {
  it("is made of brass, steel and wood, and every solid part casts a shadow", async () => {
    const h = await machine();
    const root = h.rt.scene.getObjectByName("M09") as Object3D;
    const allowed = new Set<Material>((["brass", "steel", "wood"] as const).map((k) => h.rt.materials.get(k)));
    const meshes: Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    expect(meshes.length).toBeGreaterThan(10);
    for (const m of meshes) {
      expect(allowed.has(m.material as Material), `${m.name || m.type} material`).toBe(true);
      expect(m.castShadow, `${m.name || m.type} shadow`).toBe(true);
    }
    expect(root.getObjectByName("pendulum 3")).toBeDefined();
  });

  it("ticks as the pendulums swing and falls silent when it is paused", async () => {
    const audio = new NullBackend();
    const h = await machine({ audio });
    h.rt.audio.setListener({ x: 2.4, y: 5.3, z: 0.8 });
    const sounds = (preset: string): number => audio.events.filter((e) => e.type === "impulse" && e.voice.preset === preset).length;
    h.rt.sim.run(10);
    // Three pendulums tick once a swing, each at its own pitch.
    const swings = 10 / ((2 * Math.PI) / Math.sqrt(9.81 / PENDULUM.length));
    expect(sounds("tick")).toBeGreaterThanOrEqual(Math.floor(3 * swings) - 3);
    const pitches = new Set(audio.events.flatMap((e) => (e.type === "impulse" && e.voice.preset === "tick" ? [e.voice.pitch] : [])));
    expect(pitches.size).toBe(3);
    expect(stage.sound.pass.preset).toBe("chime");

    h.rt.registry.setPaused("M09", true);
    audio.events.length = 0;
    h.rt.sim.run(5);
    expect(sounds("tick") + sounds("clank")).toBe(0);
  });
});

describe("M09 gate", () => {
  it("checks marble crossings against the current pendulum pose before physics advances", async () => {
    const h = await machine();
    const root = h.rt.scene.getObjectByName("M09") as Object3D;
    const frame = pendulumFrame(buildTrack());
    const observations = vi.spyOn(GateMonitor.prototype, "update");
    try {
      for (let step = 0; step < 120; step++) {
        h.rt.sim.sync(() => true);
        const offsets = frame.pivots.map((_, i) => {
          const arm = root.getObjectByName(`pendulum ${i + 1}`) as Object3D;
          const tip = new Vector3(0, -PENDULUM.length, 0).applyQuaternion(arm.quaternion);
          return tip.x * frame.dz - tip.z * frame.dx;
        });
        h.rt.sim.stepN(1);
        const measured = observations.mock.lastCall?.[1];
        expect(measured).toBeDefined();
        offsets.forEach((offset, i) => expect(measured?.[i]).toBeCloseTo(offset, 7));
      }
    } finally {
      observations.mockRestore();
    }
  });

  it("passes at least 50 marbles, none lost or stuck, within its transit budget, in under 30 s of wall time", async () => {
    const started = performance.now();
    const h = await machine();
    const entered = new Map<number, number>();
    const transits: number[] = [];
    let most = 0;
    let time = 0;
    while (h.machine.passCount("M09") < 55 && time < 400) {
      h.rt.sim.run(0.1);
      time += 0.1;
      const inside = h.machine.marbles().filter((m) => m.stage === "M09");
      most = Math.max(most, inside.length);
      for (const m of h.machine.marbles()) {
        if (m.stage === "M09" && !entered.has(m.id)) entered.set(m.id, time);
        else if (m.stage !== "M09" && entered.has(m.id)) {
          transits.push(time - (entered.get(m.id) as number));
          entered.delete(m.id);
        }
      }
      // The framework exempts declared hold zones from stuck detection. Bound
      // every ongoing visit too, so a marble cannot wait at a gate forever
      // while the other marbles supply all fifty passes.
      for (const [id, arrival] of entered) {
        expect(time - arrival, `marble ${id} transit`).toBeLessThanOrEqual(layout.worstCase);
      }
    }
    const wall = performance.now() - started;
    const stats = h.machine.stats();
    const report = h.rt.registry.metrics("M09");

    // At least 50 marbles pass; none is lost or stuck.
    expect(stats.passCounts["M09"]).toBeGreaterThanOrEqual(50);
    expect(h.machine.marbles()).toHaveLength(MAGAZINE_MARBLES);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(h.rt.registry.isOperating("M09")).toBe(true);
    // They leave at the port speed.
    const exits = h.machine.passes().filter((p) => p.stage === "M09");
    expect(exits.length).toBeGreaterThanOrEqual(50);
    expect(new Set(exits.map((p) => p.marble)).size).toBe(MAGAZINE_MARBLES);
    for (const p of exits) {
      expect(p.speed).toBeGreaterThanOrEqual(PORT_SPEED.min);
      expect(p.speed).toBeLessThanOrEqual(PORT_SPEED.max);
    }
    expect(stats.portViolations.filter((p) => p.stage === "M09")).toEqual([]);

    // The pass condition: marbles cross a pendulum only through a gap, and wait when it is blocked.
    const crossings = (report["gapCrossings"] as number) + (report["grazedCrossings"] as number);
    expect(report["blockedCrossings"]).toBe(0);
    expect(crossings).toBeGreaterThanOrEqual(3 * 50);
    expect(report["gapCrossings"] as number).toBeGreaterThanOrEqual(0.85 * crossings);
    expect(report["waits"]).toBeGreaterThan(0);

    // Transit time stays within the budget of the plan: normally the budget, never more than its worst case.
    expect(transits.length).toBeGreaterThanOrEqual(50);
    const mean = transits.reduce((a, b) => a + b, 0) / transits.length;
    expect(mean).toBeLessThanOrEqual(layout.budget);
    expect(Math.max(...transits)).toBeLessThanOrEqual(layout.worstCase);
    // Marbles queue behind one another, but never more than the stage can hold.
    expect(most).toBeLessThanOrEqual(layout.capacity);
    expect(MARBLE_COUNT).toBeGreaterThan(most);

    expect(wall).toBeLessThan(30_000);
  });

  it("takes marbles at the slow end of the port range", async () => {
    const h = await machine({ cruise: 0.3 });
    h.rt.sim.run(120);
    const stats = h.machine.stats();
    expect(stats.passCounts["M09"]).toBeGreaterThanOrEqual(10);
    expect(stats.lost).toEqual([]);
    expect(stats.stuckEvents).toEqual([]);
    expect(stats.portViolations.filter((p) => p.stage === "M09")).toEqual([]);
  });

  it("is deterministic by seed and starts again from the beginning on Reset all", async () => {
    const h = await machine({ search: "?seed=11" });
    const signature = (): string =>
      JSON.stringify([h.machine.passes().filter((p) => p.stage === "M09").map((p) => [p.marble, p.time, p.speed]), h.rt.registry.metrics("M09")]);
    h.rt.sim.run(60);
    const first = signature();
    expect(h.machine.passCount("M09")).toBeGreaterThan(0);
    h.rt.sim.resetAll();
    expect(h.machine.passCount("M09")).toBe(0);
    expect(h.rt.registry.metrics("M09")["gapCrossings"]).toBe(0);
    h.rt.sim.run(60);
    expect(signature()).toBe(first);

    const again = await machine({ search: "?seed=11" });
    again.rt.sim.run(60);
    expect(JSON.stringify([again.machine.passes().filter((p) => p.stage === "M09").map((p) => [p.marble, p.time, p.speed]), again.rt.registry.metrics("M09")])).toBe(first);
  });
});
