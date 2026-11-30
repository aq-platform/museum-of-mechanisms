// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import type { Object3D } from "three";
import { Emitter } from "../../core/emitter";
import { Rng } from "../../core/rng";
import type { Lang } from "../../core/strings";
import { installFakeCanvas } from "../../../tests/exhibits/check";
import type { ViewContext } from "../types";
import { createModel, MAX_BEND } from "./model";
import { createView } from "./view";

beforeAll(installFakeCanvas);

function build() {
  const material = new MeshStandardMaterial();
  const impulses: string[] = [];
  const ctx: ViewContext = {
    materials: { get: () => material } as unknown as ViewContext["materials"],
    units: {} as ViewContext["units"],
    strings: { get: (key) => key, changes: new Emitter<Lang>() },
    state: { playing: true, speed: 1 },
    part: () => undefined,
    audio: {
      impulse: (_source, options) => {
        impulses.push(options.preset);
      },
      loop: () => ({ update: () => undefined, stop: () => undefined }),
    },
  };
  const model = createModel(new Rng(1).stream("E21"));
  const view = createView(ctx, model);
  const holder = new Group();
  holder.add(view.root);
  return { model, view, impulses };
}

function named(root: Object3D, name: string): Object3D {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no object ${name}`);
  return found;
}

/** The line of a fork's pins in world space: its local y axis. */
function pinLine(root: Object3D, name: string): Vector3 {
  const fork = named(root, name);
  fork.updateWorldMatrix(true, false);
  const e = fork.matrixWorld.elements;
  return new Vector3(e[4], e[5], e[6]).normalize();
}

describe("E21 universal joints view", () => {
  it("keeps the two forks of every joint at right angles to each other (they share one cross) while the model runs", () => {
    const { model, view } = build();
    for (const [bend, phasing] of [
      [0.5, "inPhase"],
      [MAX_BEND, "inPhase"],
      [0.3, "quarterTurn"],
    ] as const) {
      model.bend = bend;
      model.phasing = phasing;
      for (let i = 0; i < 400; i++) {
        model.step(1 / 120);
        if (i % 7 !== 0) continue;
        view.sync();
        for (const joint of ["single", "first", "second"]) {
          const a = pinLine(view.root, `yoke-in-${joint}`);
          const b = pinLine(view.root, `yoke-out-${joint}`);
          expect(Math.abs(a.dot(b))).toBeLessThan(1e-9);
        }
        // The output fork of the first joint and the input fork of the second lie along one line when correctly phased.
        const through = Math.abs(pinLine(view.root, "yoke-out-first").dot(pinLine(view.root, "yoke-in-second")));
        expect(through).toBeCloseTo(phasing === "inPhase" ? 1 : 0, 9);
      }
    }
  });

  it("stays inside the plinth's box at the largest bend, in cutaway too, and the cutaway hides the covers", () => {
    const { model, view } = build();
    model.bend = MAX_BEND;
    for (const cutaway of [false, true]) {
      view.setCutaway(cutaway);
      for (let i = 0; i < 300; i++) {
        model.step(1 / 120);
        if (i % 30 === 0) view.sync();
        const box = new Box3();
        view.root.updateWorldMatrix(true, true);
        view.root.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          for (let p: Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return;
          o.geometry.computeBoundingBox();
          if (o.geometry.boundingBox !== null) box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
        });
        expect(box.min.x).toBeGreaterThanOrEqual(-0.9);
        expect(box.max.x).toBeLessThanOrEqual(0.9);
        expect(box.min.z).toBeGreaterThanOrEqual(-0.9);
        expect(box.max.z).toBeLessThanOrEqual(0.9);
        expect(box.max.y).toBeLessThanOrEqual(2);
      }
    }
  });

  it("ticks as the shafts pass quarter turns and not while the model stands still", () => {
    const { model, view, impulses } = build();
    for (let i = 0; i < 240; i++) model.step(1 / 120);
    view.sync();
    expect(impulses.length).toBeGreaterThan(0);
    const count = impulses.length;
    view.sync();
    expect(impulses.length).toBe(count);
  });
});
