// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRuntime } from "../core/runtime";
import type { Runtime } from "../core/runtime";
import { installDisplay } from "./display";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });

function setup(search = ""): { rt: Runtime; capture: ReturnType<typeof vi.fn>; display: ReturnType<typeof installDisplay> } {
  const rt = createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
  const capture = vi.fn(() => Promise.resolve(new Blob(["png"], { type: "image/png" })));
  const display = installDisplay(rt, { capture });
  return { rt, capture, display };
}
const press = (rt: Runtime, key: string): boolean => rt.shortcuts.dispatch({ key }, "down");

describe("display system", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("F toggles an fps counter that shows the measured rate (R24)", () => {
    const { rt, display } = setup();
    const readout = rt.ui.layer("display").element.querySelector<HTMLElement>("[data-fps]");
    expect(display.fpsVisible).toBe(false);
    expect(readout?.hidden).toBe(true);
    expect(press(rt, "f")).toBe(true);
    expect(display.fpsVisible).toBe(true);
    expect(readout?.hidden).toBe(false);
    for (let i = 0; i < 61; i++) rt.frames.emit({ dt: 1 / 60, frame: i });
    expect(readout?.textContent).toBe("60 fps");
    press(rt, "f");
    expect(readout?.hidden).toBe(true);
  });

  it("P captures the view and saves a PNG named for the time (R24)", async () => {
    URL.createObjectURL = vi.fn(() => "blob:shot");
    URL.revokeObjectURL = vi.fn();
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const { rt, capture, display } = setup();
    expect(press(rt, "p")).toBe(true);
    await vi.waitFor(() => {
      expect(downloads).toHaveLength(1);
    });
    expect(capture).toHaveBeenCalledOnce();
    expect(downloads[0]).toMatch(/^museum-\d{8}-\d{6}\.png$/);
    expect(await display.screenshot()).toMatch(/\.png$/);
  });

  it("reports a failed capture on the console instead of an unhandled rejection", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rt = createRuntime({ search: "", stringModules, uiRoot: document.createElement("div") });
    installDisplay(rt, { capture: () => Promise.reject(new Error("no canvas")) });
    press(rt, "p");
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalled();
    });
  });

  it("the quality selector lists low, medium and high, shows the current level and switches it (R15)", () => {
    const { rt } = setup("?quality=low");
    const select = rt.ui.layer("display").element.querySelector("select") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["low", "medium", "high"]);
    expect(select.value).toBe("low");
    select.value = "high";
    select.dispatchEvent(new Event("change"));
    expect(rt.quality.level).toBe("high");
    rt.quality.set("medium");
    expect(select.value).toBe("medium");
  });

  it("follows the language", () => {
    const { rt } = setup();
    const select = rt.ui.layer("display").element.querySelector("select") as HTMLSelectElement;
    rt.strings.setLang("es");
    expect(select.options[0]?.textContent).toBe("Baja");
    expect(select.getAttribute("aria-label")).toBe("Calidad");
  });

  it("with ?record=1 the selector and counter are hidden but the keys still work", () => {
    const { rt, display } = setup("?record=1");
    expect(rt.ui.layer("display").visible).toBe(false);
    press(rt, "f");
    expect(display.fpsVisible).toBe(true);
  });
});
