// @vitest-environment happy-dom
import { SpotLight } from "three";
import { describe, expect, it } from "vitest";
import { LIGHT_BUDGET } from "./lights";
import { QUALITY_SETTINGS, QualityControl } from "./quality";
import { createRuntime } from "./runtime";

const stringModules = import.meta.glob("../strings/*.ts", { eager: true });
const make = (search = "") => createRuntime({ search, stringModules, uiRoot: document.createElement("div") });
const spots = (rt: ReturnType<typeof make>): SpotLight[] => rt.scene.children.filter((c): c is SpotLight => c instanceof SpotLight);

describe("quality (R15)", () => {
  it("low disables shadows; medium and high enable them with larger maps at high", () => {
    expect(QUALITY_SETTINGS.low.shadows).toBe(false);
    expect(QUALITY_SETTINGS.medium.shadows).toBe(true);
    expect(QUALITY_SETTINGS.high.shadows).toBe(true);
    expect(QUALITY_SETTINGS.high.shadowMapSize).toBeGreaterThan(QUALITY_SETTINGS.medium.shadowMapSize);
  });

  it("switches level, notifies once per change and ignores repeats and unknown levels", () => {
    const q = new QualityControl("medium");
    const seen: string[] = [];
    q.changes.on((l) => seen.push(l));
    q.set("medium");
    q.set("low");
    q.set("low");
    q.set("ultra" as "low");
    expect(q.level).toBe("low");
    expect(q.settings).toBe(QUALITY_SETTINGS.low);
    expect(seen).toEqual(["low"]);
  });

  it("starts at the URL quality", () => {
    expect(make("?quality=high").quality.level).toBe("high");
    expect(make().quality.level).toBe("medium");
  });

  it("switching to low turns every shadow off and back on restores the same casters, with no light added or removed", () => {
    const rt = make("?quality=high");
    const count = rt.scene.children.length;
    rt.quality.set("low");
    expect(spots(rt).some((s) => s.castShadow)).toBe(false);
    rt.quality.set("medium");
    expect(spots(rt).filter((s) => s.castShadow)).toHaveLength(LIGHT_BUDGET.shadowSpots);
    expect(spots(rt)[0]?.shadow.mapSize.x).toBe(QUALITY_SETTINGS.medium.shadowMapSize);
    expect(rt.scene.children).toHaveLength(count);
  });
});
