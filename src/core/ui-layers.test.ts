// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { UiLayers } from "./ui-layers";

describe("UiLayers", () => {
  it("creates each named layer once, in stacking order", () => {
    const root = document.createElement("div");
    const ui = new UiLayers(root, false);
    const a = ui.layer("hud");
    expect(ui.layer("hud")).toBe(a);
    ui.layer("captions");
    expect(ui.names()).toEqual(["hud", "captions"]);
    expect(root.children).toHaveLength(2);
    expect((root.children[1] as HTMLElement).dataset["layer"]).toBe("captions");
  });

  it("shows and hides a layer", () => {
    const ui = new UiLayers(document.createElement("div"), false);
    const l = ui.layer("menu");
    expect(l.visible).toBe(true);
    expect(l.element.hidden).toBe(false);
    l.setVisible(false);
    expect(l.visible).toBe(false);
    expect(l.element.hidden).toBe(true);
  });

  it("with record on, hides every layer except captions, and keeps them hidden", () => {
    const ui = new UiLayers(document.createElement("div"), true);
    const menu = ui.layer("menu");
    const captions = ui.layer("captions");
    expect(menu.visible).toBe(false);
    menu.setVisible(true);
    expect(menu.visible).toBe(false);
    expect(menu.element.hidden).toBe(true);
    expect(captions.visible).toBe(true);
    expect(captions.element.hidden).toBe(false);
  });
});
