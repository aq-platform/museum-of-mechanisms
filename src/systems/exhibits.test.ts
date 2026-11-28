// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { AppContext } from "../core/boot";
import { createRuntime } from "../core/runtime";
import { system } from "./exhibits";

describe("the exhibits system", () => {
  it("starts without any exhibit and runs a frame", () => {
    const rt = createRuntime({ search: "", stringModules: import.meta.glob("../strings/*.ts", { eager: true }), uiRoot: document.createElement("div") });
    const canvas = document.createElement("canvas");
    const ctx = { ...rt, view: { renderer: { domElement: canvas }, start: () => undefined } } as unknown as AppContext;
    system.init(ctx);
    expect(() => {
      rt.frames.emit({ dt: 1 / 60, frame: 1 });
    }).not.toThrow();
  });
});
