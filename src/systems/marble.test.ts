// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import type { View } from "../core/view";
import { installFakeCanvas } from "../../tests/exhibits/check";
import { system } from "./marble";

// Stage plates draw text to a canvas, which happy-dom does not have.
beforeAll(installFakeCanvas);

describe("marble system", () => {
  it("attaches the machine, which has no marbles until a stage with marbles is built", async () => {
    const rt = createRuntime({ search: "", stringModules: import.meta.glob("../strings/*.ts", { eager: true }), uiRoot: document.createElement("div") });
    const ctx: AppContext = { ...rt, view: {} as View };
    await system.init(ctx);
    expect(system.name).toBe("marble");
    expect(rt.marble.marbles()).toEqual([]);
    expect(rt.marble.lostCount()).toBe(0);
    // Reset all must not trip over an empty machine.
    rt.resetAll();
    expect(rt.marble.marbles()).toEqual([]);
  });
});
