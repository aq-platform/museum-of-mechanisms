import { describe, expect, it } from "vitest";
import { UNIT_KINDS, Units, convert, formatNumber } from "./units";

describe("units", () => {
  it("converts length with a sensible unit in each system", () => {
    expect(convert(2, "length", "metric")).toEqual({ value: 2, unit: "m" });
    expect(convert(0.5, "length", "metric")).toEqual({ value: 50, unit: "cm" });
    expect(convert(0.002, "length", "metric").unit).toBe("mm");
    expect(convert(0.3048, "length", "imperial").value).toBeCloseTo(1, 12);
    expect(convert(0.3048, "length", "imperial").unit).toBe("ft");
    const inch = convert(0.0254, "length", "imperial");
    expect(inch.unit).toBe("in");
    expect(inch.value).toBeCloseTo(1, 12);
  });

  it("converts the other kinds", () => {
    expect(convert(1, "speed", "imperial").value).toBeCloseTo(3.28084, 5);
    expect(convert(2 * Math.PI, "angularSpeed", "metric").value).toBeCloseTo(60, 10);
    expect(convert(2 * Math.PI, "angularSpeed", "metric").unit).toBe("rpm");
    expect(convert(1, "torque", "imperial").value).toBeCloseTo(0.737562, 5);
    expect(convert(4.4482216152605, "force", "imperial").value).toBeCloseTo(1, 12);
    expect(convert(101325, "pressure", "metric")).toEqual({ value: 101.325, unit: "kPa" });
    expect(convert(6894.757293168, "pressure", "imperial").value).toBeCloseTo(1, 9);
    expect(convert(0.001, "flow", "metric")).toEqual({ value: 60, unit: "L/min" });
    expect(convert(0.003785411784 / 60, "flow", "imperial").value).toBeCloseTo(1, 9);
    expect(convert(0.45359237, "mass", "imperial").value).toBeCloseTo(1, 12);
    expect(convert(0.25, "mass", "metric")).toEqual({ value: 250, unit: "g" });
    expect(convert(Math.PI, "angle", "metric").value).toBeCloseTo(180, 12);
    expect(convert(90, "time", "metric")).toEqual({ value: 1.5, unit: "min" });
    expect(convert(8, "frequency", "imperial")).toEqual({ value: 8, unit: "Hz" });
  });

  it("covers all eleven kinds in both systems without producing NaN", () => {
    expect(UNIT_KINDS).toHaveLength(11);
    for (const kind of UNIT_KINDS) {
      for (const sys of ["metric", "imperial"] as const) {
        expect(Number.isFinite(convert(1.5, kind, sys).value)).toBe(true);
        expect(Number.isFinite(convert(0, kind, sys).value)).toBe(true);
      }
    }
  });

  it("formats with three significant digits and a unit", () => {
    const u = new Units();
    expect(u.format(9.80665, "speed")).toBe("9.81 m/s");
    expect(u.format(0.5, "length")).toBe("50 cm");
    expect(u.format(1234.5, "force")).toBe("1235 N");
    expect(u.format(0, "length")).toBe("0 m");
    expect(u.format(Number.NaN, "length")).toBe("—");
  });

  it("toggles between metric and imperial and tells listeners", () => {
    const u = new Units();
    const seen: string[] = [];
    u.changes.on((s) => seen.push(s));
    u.toggle();
    expect(u.system).toBe("imperial");
    expect(u.format(1, "length")).toBe("3.28 ft");
    u.set("imperial");
    u.toggle();
    expect(seen).toEqual(["imperial", "metric"]);
  });

  it("uses the locale's decimal separator", () => {
    expect(formatNumber(1.5, "es")).toBe("1,5");
    expect(formatNumber(1.5, "en")).toBe("1.5");
  });
});
