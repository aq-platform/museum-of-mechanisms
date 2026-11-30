// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import type { View } from "../core/view";
import { system } from "./marble";

describe("marble system", () => {
  it("attaches the machine with its built stages, which hold no marbles until M13 and M30 exist", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
    const rt = createRuntime({ search: "", stringModules: import.meta.glob("../strings/*.ts", { eager: true }), uiRoot: document.createElement("div") });
    const ctx: AppContext = { ...rt, view: {} as View };
    await system.init(ctx);
    expect(system.name).toBe("marble");
    expect(rt.marble.marbles()).toEqual([]);
    expect(rt.marble.lostCount()).toBe(0);
    // Reset all must not trip over a machine with no marbles.
    rt.resetAll();
    expect(rt.marble.marbles()).toEqual([]);
  });
});
