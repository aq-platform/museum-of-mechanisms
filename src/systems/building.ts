import type { System } from "../core/boot";
import type { Runtime } from "../core/runtime";
import { buildBuilding } from "../building/build";
import type { Building } from "../building/build";

const FOCUS_STYLE = ".museum-daynight:focus-visible{outline:3px solid #ffd24a;outline-offset:2px}";

/** A button that switches between day and night lighting. Reachable by keyboard, with a visible focus ring. */
function addToggle(rt: Runtime, building: Building): void {
  const layer = rt.ui.layer("daynight");
  const style = layer.element.ownerDocument.createElement("style");
  style.textContent = FOCUS_STYLE;
  const button = layer.element.ownerDocument.createElement("button");
  button.type = "button";
  button.className = "museum-daynight";
  button.dataset.action = "toggle-daynight";
  button.style.cssText =
    "position:absolute;left:12px;bottom:12px;pointer-events:auto;cursor:pointer;padding:8px 14px;border-radius:999px;" +
    "border:1px solid rgba(255,255,255,0.4);background:rgba(20,18,14,0.78);color:#f4ead2;font:600 14px system-ui,sans-serif";
  const label = (): void => {
    button.dataset.night = String(building.lighting.time === "night");
    button.textContent = rt.strings.ui(building.lighting.time === "day" ? "daynight.day" : "daynight.night");
    button.title = rt.strings.ui("daynight.toggle");
    button.setAttribute("aria-label", `${button.title}: ${button.textContent}`);
  };
  button.addEventListener("click", () => {
    building.lighting.toggle();
  });
  building.lighting.changes.on(label);
  rt.strings.changes.on(label);
  label();
  layer.element.append(style, button);
}

/** The museum building: floors, walls, rotunda, mezzanine, plinths, signs, lamps and the day and night lighting. */
export const system: System = {
  name: "building",
  order: -20,
  init(ctx) {
    const building = buildBuilding(ctx);
    for (const m of building.walkable) m.userData.walkable = true;
    ctx.daynight.attach(building.lighting);
    addToggle(ctx, building);
    ctx.frames.on(() => {
      building.lighting.update(ctx.camera.position);
    });
  },
};
