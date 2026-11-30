// @vitest-environment happy-dom
import { Box3, Mesh } from "three";
import { expect, it } from "vitest";
import { NullBackend } from "../../../audio/null-backend";
import { createHeadlessMachine } from "../../harness";
import { validateStages } from "../../validate";
import { FIXED_DT } from "../../../core/sim";
import { loadRapier } from "../../rapier";
import { createMarbleBody } from "../../marble-body";
import { stageLayout } from "../../layout";
import { MARBLE } from "../../constants";
import { inBox } from "../../tracker";
import type { MarbleHandle, StageInstance } from "../../types";
import * as strings from "../../../strings/M15";
import * as ui from "../../../strings/ui";
import { stage } from "./index";
import { stage as receiver } from "../M16-binary-counter";
import * as receiverStrings from "../../../strings/M16";

const modules = { "../strings/ui.ts": ui, "../strings/M15.ts": strings };

async function isolated(downstream = false) {
  const marbles: (MarbleHandle & { entered: number; steps: Set<number>; exited?: number; completed?: boolean })[] = [];
  const audio = new NullBackend();
  let instance!: StageInstance;
  const rapier = await loadRapier();
  const h = await createHeadlessMachine({
    search: "?seed=42",
    strings: { ...modules, "../strings/M16.ts": receiverStrings },
    audioBackend: audio,
    stages: (downstream ? [stage, receiver] : [stage]).map((definition) => ({ ...definition, create(ctx) {
      const created = definition.create({ ...ctx, marbles: () => marbles });
      if (definition.id === "M15") instance = created;
      return created;
    } })),
  });
  return { ...h, marbles, audio, instance, rapier };
}

it.each([[false, false], [true, false], [false, true], [true, true]])("walks 50 fixed-seed arrivals up one metre within the pinned budget (rolling: %s, M16 handoff: %s)", async (rolling, downstream) => {
  const started = performance.now();
  const h = await isolated(downstream);
  const { marbles, instance } = h;
  const world = h.machine.physics;
  const plan = stageLayout("M15");
  const arrivals = h.rt.rng.stream("M15-arrivals");
  let sent = 0;
  let passed = 0;
  try {
    for (let tick = 0; tick < 120 * 110 && passed < 50; tick++) {
      const time = tick * FIXED_DT;
      if (sent < 50 && tick % (120 * plan.arrival.spacing) === 0) {
        const body = createMarbleBody(h.rapier, world, stage.entry.position);
        const speed = sent < 3 ? [0.3, 0.55, 0.8][sent]! : arrivals.range(0.3, 0.8);
        body.setLinvel({ x: 0, y: 0, z: -speed }, true);
        if (rolling) body.setAngvel({ x: -speed / MARBLE.radius, y: 0, z: 0 }, true);
        marbles.push({ id: sent++, body, entered: time, steps: new Set() });
      }
      h.rt.sim.stepN(1);
      for (let i = marbles.length - 1; i >= 0; i--) {
        const m = marbles[i]!;
        const at = m.body.translation();
        // Let the receiving escapement release its carriage before removing a test body.
        if (m.completed) {
          if (at.z > receiver.exit.position.z + 0.06) {
            world.removeRigidBody(m.body);
            marbles.splice(i, 1);
          }
          continue;
        }
        for (let step = 0; step < 4; step++) {
          if (m.exited === undefined && at.y > 4.77 + step * 0.26 + 0.1 && at.y < 4.77 + step * 0.26 + 0.2) {
            expect(Math.abs(at.x - (-2.66 - step * 0.085))).toBeLessThan(0.045);
            m.steps.add(step);
          }
        }
        if (m.exited === undefined && at.x < stage.exit.position.x) {
          const v = m.body.linvel();
          expect(Math.abs(at.z - stage.exit.position.z)).toBeLessThan(0.04);
          expect(Math.abs(at.y - stage.exit.position.y)).toBeLessThan(0.05);
          expect(-v.x, JSON.stringify({ time, id: m.id, at, v })).toBeGreaterThanOrEqual(0.3);
          expect(-v.x).toBeLessThanOrEqual(0.8);
          expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(0.8);
          expect(time - m.entered).toBeLessThanOrEqual(plan.budget);
          expect(m.steps.size).toBe(4);
          m.exited = time;
        }
        if (m.exited !== undefined && (!downstream || at.z > receiver.exit.position.z)) {
          if (downstream) {
            expect(Math.abs(at.x - receiver.exit.position.x)).toBeLessThan(0.04);
            expect(Math.abs(at.y - receiver.exit.position.y)).toBeLessThan(0.05);
            expect(time - m.exited).toBeLessThanOrEqual(stageLayout("M16").worstCase);
          }
          passed++;
          if (downstream) m.completed = true;
          else {
            world.removeRigidBody(m.body);
            marbles.splice(i, 1);
          }
        } else if (m.exited !== undefined) {
          expect(receiver.volumes.some((v) => inBox(at, v)), JSON.stringify({ time, id: m.id, at })).toBe(true);
          expect(time - m.exited).toBeLessThanOrEqual(stageLayout("M16").worstCase);
        } else {
          expect(plan.volumes.some((v) => inBox(at, v)), JSON.stringify({ time, id: m.id, at })).toBe(true);
          expect(time - m.entered, JSON.stringify({ time, id: m.id, at })).toBeLessThanOrEqual(plan.worstCase);
        }
      }
    }
    expect(passed).toBe(50);
    if (downstream) expect(h.rt.registry.isOperating("M16")).toBe(true);
    expect(instance.metrics?.()["rise"]).toBeCloseTo(1);
    expect(performance.now() - started).toBeLessThan(30_000);
  } finally { world.free(); }
});

it.each([false, true])("restarts a marble stopped behind the inlet gate without trapping it at the rail bend (first plate busy: %s)", async (busy) => {
  const h = await isolated();
  try {
    const gate = h.rt.scene.getObjectByName("M15 inlet gate")!;
    if (busy) {
      const leading = createMarbleBody(h.rapier, h.machine.physics, { x: -2.66, y: 4.77, z: -0.375 });
      h.marbles.push({ id: 8, body: leading, entered: 0, steps: new Set() });
      h.rt.sim.run(0.25);
      expect(h.instance.metrics?.()["activePlates"]).toBe(1);
      h.instance.sync?.();
      expect(gate.position.y).toBeCloseTo(4.79);
    }
    // Marble 9 in the M09 circuit settled here after hitting the closed gate.
    // Start at rest to check that lowering the gate needs no following marble.
    const body = createMarbleBody(h.rapier, h.machine.physics, { x: -2.58, y: 4.775, z: -0.375 });
    h.marbles.push({ id: 9, body, entered: 0, steps: new Set() });
    let exited = false;
    for (let tick = 0; tick < 120 * stageLayout("M15").budget; tick++) {
      h.rt.sim.stepN(1);
      const at = body.translation();
      if (busy && tick === 23) {
        // A stopped arrival must wait while the first plate is lifted.
        expect(at.x).toBeCloseTo(-2.58, 2);
        h.instance.sync?.();
        expect(gate.position.x).toBeCloseTo(-2.6);
        expect(gate.position.y).toBeCloseTo(4.79);
      }
      if (at.x < stage.exit.position.x) {
        const v = body.linvel();
        expect(Math.abs(at.z - stage.exit.position.z)).toBeLessThan(0.04);
        expect(Math.abs(at.y - stage.exit.position.y)).toBeLessThan(0.05);
        expect(-v.x).toBeGreaterThanOrEqual(0.3);
        expect(Math.hypot(v.x, v.z)).toBeGreaterThanOrEqual(0.3);
        expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(0.8);
        exited = true;
        break;
      }
      expect(stage.volumes.some((v) => inBox(at, v)), JSON.stringify(at)).toBe(true);
    }
    expect(exited, JSON.stringify({ at: body.translation(), v: body.linvel() })).toBe(true);
  } finally { h.machine.physics.free(); }
});

it("conforms to M15 ports, bilingual placards, synthesized motion sound, shadows and materials (R01, R07, R14, R16, R17, R28, R10)", async () => {
  expect(() => validateStages([stage])).not.toThrow();
  expect(stage.entry).toEqual(stageLayout("M15").entry);
  expect(stage.exit).toEqual(stageLayout("M15").exit);
  expect(stage.volumes).toEqual(stageLayout("M15").volumes);
  expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.es).sort());
  for (const text of [strings.en, strings.es]) {
    expect(text.placard.split(/\s+/).length).toBeGreaterThanOrEqual(40);
    expect(text.placard.split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(text.summary.length).toBeGreaterThan(0);
  }
  const h = await isolated();
  try {
    const root = h.rt.scene.getObjectByName("M15")!;
    root.updateMatrixWorld(true);
    let meshes = 0;
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      meshes++;
      expect(object.castShadow).toBe(true);
      expect([h.rt.materials.get("brass"), h.rt.materials.get("steel")]).toContain(object.material);
    });
    expect(meshes).toBeGreaterThan(20);
    const bounds = new Box3().setFromObject(root);
    expect(bounds.min.y).toBeGreaterThan(stage.volumes[0]!.min.y);
    expect(bounds.max.y).toBeLessThan(stage.volumes[0]!.max.y);
    h.rt.sim.run(0.5);
    expect(h.audio.events.filter((e) => e.type === "impulse")).toEqual([]);
    const body = createMarbleBody(h.rapier, h.machine.physics, stage.entry.position);
    body.setLinvel({ x: 0, y: 0, z: -0.55 }, true);
    h.marbles.push({ id: 0, body, entered: 0.5, steps: new Set() });
    h.rt.sim.run(5);
    expect(h.audio.events.filter((e) => e.type === "impulse").length).toBeGreaterThanOrEqual(4);
    expect(stage.sound.pass).toEqual({ preset: "clank", pitch: 1.55, gain: 0.45 });
    h.marbles.length = 0;
    h.rt.resetAll();
    expect(h.instance.metrics?.()["activePlates"]).toBe(0);
  } finally { h.machine.physics.free(); }
});

it("replays the inlet release after Reset all during a clearing stroke", async () => {
  const h = await isolated();
  const run = () => {
    const body = createMarbleBody(h.rapier, h.machine.physics, { x: -2.58, y: 4.775, z: -0.375 });
    h.marbles.push({ id: 9, body, entered: 0, steps: new Set() });
    const samples = [];
    for (let tick = 0; tick < 36; tick++) {
      h.rt.sim.stepN(1);
      samples.push({ at: body.translation(), v: body.linvel() });
    }
    return samples;
  };
  try {
    const first = run();
    // The gate starts clearing after 0.2 s and is still moving at this reset.
    expect(first.at(-1)!.at.x).toBeLessThan(first[0]!.at.x - 0.001);
    h.marbles.length = 0;
    h.rt.resetAll();
    expect(run()).toEqual(first);
  } finally { h.machine.physics.free(); }
});

it("rebuilds and replays the same physical lift after Reset all", async () => {
  const h = await isolated();
  const run = () => {
    const body = createMarbleBody(h.rapier, h.machine.physics, stage.entry.position);
    body.setLinvel({ x: 0, y: 0, z: -0.55 }, true);
    h.marbles.push({ id: 0, body, entered: 0, steps: new Set() });
    const samples: number[][] = [];
    for (let i = 0; i < 25; i++) {
      h.rt.sim.run(0.2);
      h.instance.sync?.();
      const at = body.translation();
      samples.push([at.x, at.y, at.z]);
    }
    return samples;
  };
  try {
    const first = run();
    h.marbles.length = 0;
    h.rt.resetAll();
    expect(h.instance.metrics?.()["activePlates"]).toBe(0);
    expect(run()).toEqual(first);
  } finally { h.machine.physics.free(); }
});
