import { describe, expect, it } from "vitest";
import { initialMode } from "./mode";
import { DEFAULT_SEED, parseParams } from "./params";

describe("parseParams", () => {
  it("has defaults for an empty query", () => {
    expect(parseParams("")).toEqual({
      exhibit: null,
      stage: null,
      tour: false,
      record: false,
      seed: DEFAULT_SEED,
      quality: "medium",
    });
  });

  it("reads every parameter in the spec table", () => {
    const p = parseParams("?exhibit=E07&stage=M12&tour=1&record=1&seed=42&quality=low");
    expect(p).toEqual({ exhibit: "E07", stage: "M12", tour: true, record: true, seed: 42, quality: "low" });
  });

  it("accepts lower-case ids and the three qualities", () => {
    expect(parseParams("exhibit=e40").exhibit).toBe("E40");
    expect(parseParams("quality=high").quality).toBe("high");
    expect(parseParams("quality=medium").quality).toBe("medium");
  });

  it("ignores invalid values", () => {
    const p = parseParams("?exhibit=E41&stage=M00&tour=0&record=yes&seed=abc&quality=ultra");
    expect(p).toEqual({
      exhibit: null,
      stage: null,
      tour: false,
      record: false,
      seed: DEFAULT_SEED,
      quality: "medium",
    });
    expect(parseParams("exhibit=M05").exhibit).toBeNull();
    expect(parseParams("stage=E05").stage).toBeNull();
  });

  it("wraps seeds to unsigned 32 bits", () => {
    expect(parseParams("seed=-1").seed).toBe(4294967295);
    expect(parseParams("seed=4294967297").seed).toBe(1);
  });
});

describe("initialMode", () => {
  it("is Free roam by default", () => {
    expect(initialMode(parseParams(""))).toEqual({ name: "free", target: null });
  });
  it("is Inspect for an exhibit or a stage", () => {
    expect(initialMode(parseParams("?exhibit=E07"))).toEqual({ name: "inspect", target: "E07" });
    expect(initialMode(parseParams("?stage=M12"))).toEqual({ name: "inspect", target: "M12" });
  });
  it("is the tour for tour=1, which wins over an exhibit", () => {
    expect(initialMode(parseParams("?tour=1&exhibit=E07"))).toEqual({ name: "tour", target: null });
  });
});
