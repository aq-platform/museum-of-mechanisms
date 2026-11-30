// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { InstancedMesh, Matrix4, Vector3 } from "three";
import { NullBackend } from "../../audio/null-backend";
import { createRuntime } from "../../core/runtime";
import { ExhibitHost } from "../host";
import { installFakeCanvas } from "../../../tests/exhibits/check";
import { exhibit } from "./index";

const stringModules = import.meta.glob("../../strings/*.ts", { eager: true });

beforeAll(installFakeCanvas);

function build(): { host: ExhibitHost; advance(seconds: number): void; links(): Vector3[] } {
  const rt = createRuntime({ search: "", stringModules, uiRoot: document.createElement("div"), audioBackend: new NullBackend() });
  const host = new ExhibitHost(rt, exhibit);
  const chain = host.objectsOf("chain")[0] as InstancedMesh;
  return {
    host,
    advance(seconds) {
      rt.sim.run(seconds);
      rt.sim.sync(() => true);
    },
    links() {
      const m = new Matrix4();
      const out: Vector3[] = [];
      for (let j = 0; j < chain.count; j++) {
        chain.getMatrixAt(j, m);
        const scale = new Vector3().setFromMatrixScale(m);
        if (scale.x === 0) continue;
        out.push(new Vector3().setFromMatrixPosition(m).add(chain.position));
      }
      return out;
    },
  };
}

describe("E04 chain", () => {
  it("is one unbroken chain of evenly spaced links at the start, mid-run, after the run-down and while winding", () => {
    const { advance, links } = build();
    const lengths: number[] = [];
    for (const seconds of [0, 25, 40, 40, 4, 3]) {
      advance(seconds);
      const l = links();
      lengths.push(l.length);
      expect(l.length).toBeGreaterThan(150);
      for (let j = 1; j < l.length; j++) {
        const gap = l[j]!.distanceTo(l[j - 1]!);
        expect(gap).toBeGreaterThan(0.004);
        expect(gap).toBeLessThan(0.022);
      }
    }
    expect(new Set(lengths).size).toBe(1);
  });

  it("moves chain from the cone to the barrel as the clock runs", () => {
    const { advance, links } = build();
    const nearBarrel = (): number => links().filter((p) => p.x < -0.3 && p.x > -0.7).length;
    const start = nearBarrel();
    advance(30);
    expect(nearBarrel()).toBeGreaterThan(start + 25);
  });
});
