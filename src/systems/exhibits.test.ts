// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import { system } from "./exhibits";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the exhibits system", () => {
  it("starts without any exhibit and runs a frame", () => {
    // happy-dom has no 2D canvas; panels, labels and patterns draw to this stand-in context instead.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => new Proxy({}, { get: () => () => ({ width: 10 }) })) as never);
    const errors = vi.spyOn(console, "error");
    const rt = createRuntime({ search: "", stringModules: import.meta.glob("../strings/*.ts", { eager: true }), uiRoot: document.createElement("div") });
    const canvas = document.createElement("canvas");
    const ctx = { ...rt, view: { renderer: { domElement: canvas }, start: () => undefined } } as unknown as AppContext;
    system.init(ctx);
    // The system catches a broken exhibit so the museum keeps running; here every exhibit must build.
    expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([]);
    expect(() => {
      rt.frames.emit({ dt: 1 / 60, frame: 1 });
    }).not.toThrow();
  });
});
