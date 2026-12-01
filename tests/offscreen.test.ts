// @vitest-environment happy-dom
import { beforeAll, expect, it } from "vitest";
import type { Object3D } from "three";
import { createRuntime } from "../src/core/runtime";
import { collectExhibits } from "../src/exhibits/discover";
import { ExhibitHost } from "../src/exhibits/host";
import { installFakeCanvas } from "./exhibits/check";

const exhibitModules = import.meta.glob("../src/exhibits/*/index.ts", { eager: true });
const stringModules = import.meta.glob("../src/strings/*.ts", { eager: true });

beforeAll(installFakeCanvas);

function museum() {
  const rt = createRuntime({ search: "?seed=42", stringModules, uiRoot: document.createElement("div") });
  const hosts = collectExhibits(exhibitModules).map((definition) => new ExhibitHost(rt, definition));
  return { rt, hosts };
}

/** Every transform in an exhibit's scene graph. */
function pose(root: Object3D): number[] {
  const out: number[] = [];
  root.traverse((o) => {
    out.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray(), o.visible ? 1 : 0);
  });
  return out;
}

it("R23: all 40 exhibits run on while out of view and come back where a never-throttled copy is", () => {
  const hidden = museum();
  const shown = museum();
  // Ten seconds of 60 fps frames: one museum is entirely out of view (synced every 8th frame), the other always in view.
  for (let frame = 0; frame < 600; frame++) {
    for (const { rt } of [hidden, shown]) rt.sim.advance(1 / 60);
    hidden.rt.sim.sync(() => false);
    shown.rt.sim.sync(() => true);
  }
  expect(hidden.rt.sim.stepCount).toBe(1200);
  for (const host of hidden.hosts) {
    expect(hidden.rt.registry.metrics(host.id), `${host.id} metrics`).toEqual(shown.rt.registry.metrics(host.id));
  }
  // Back in view, every exhibit shows the continued state, not a jump back or a restart. Most views copy the model
  // exactly on the first frame; E02's crown wheel eases towards it, so a second of frames is allowed. E37's comb tines
  // quiver with a phase counted in rendered frames (their amplitude is model state, compared above), so E37 is left out.
  for (let frame = 0; frame < 60; frame++) {
    for (const { rt } of [hidden, shown]) {
      rt.sim.advance(1 / 60);
      rt.sim.sync(() => true);
    }
  }
  for (const [i, host] of hidden.hosts.entries()) {
    if (host.id === "E37") continue;
    const reference = pose(shown.hosts[i]!.group);
    const difference = Math.max(...pose(host.group).map((v, k) => Math.abs(v - reference[k]!)));
    expect(difference, `${host.id} view`).toBeLessThan(1e-6);
  }
}, 120_000);
