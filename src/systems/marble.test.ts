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
<<<<<<< HEAD
  it("attaches the machine with its built stages, which hold the eleven magazine marbles of M30 until M13 exists", async () => {
=======
  it("attaches the machine with its built stages, which hold the eleven magazine marbles of M30 and the one seated in M13", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
>>>>>>> refs/remotes/central/main
    const rt = createRuntime({ search: "", stringModules: import.meta.glob("../strings/*.ts", { eager: true }), uiRoot: document.createElement("div") });
    const ctx: AppContext = { ...rt, view: {} as View };
    await system.init(ctx);
    expect(system.name).toBe("marble");
    expect(rt.marble.marbles().map((m) => m.stage)).toEqual(["M13", ...Array(11).fill("M30")]);
    expect(rt.marble.lostCount()).toBe(0);
    // Reset all rebuilds the world with the marbles back in the magazine.
    rt.resetAll();
    expect(rt.marble.marbles().map((m) => m.stage)).toEqual(["M13", ...Array(11).fill("M30")]);
  });
});
