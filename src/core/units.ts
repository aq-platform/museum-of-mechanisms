import { Emitter } from "./emitter";

export type UnitSystem = "metric" | "imperial";

export type UnitKind =
  | "length"
  | "speed"
  | "angularSpeed"
  | "torque"
  | "force"
  | "pressure"
  | "flow"
  | "mass"
  | "angle"
  | "time"
  | "frequency";

export const UNIT_KINDS: readonly UnitKind[] = [
  "length",
  "speed",
  "angularSpeed",
  "torque",
  "force",
  "pressure",
  "flow",
  "mass",
  "angle",
  "time",
  "frequency",
];

export interface Converted {
  readonly value: number;
  readonly unit: string;
}

const FOOT = 0.3048;
const INCH = 0.0254;
const POUND = 0.45359237;
const LBF = 4.4482216152605;
const PSI = 6894.757293168;
const US_GALLON_M3 = 0.003785411784;

const c = (value: number, unit: string): Converted => ({ value, unit });

function length(m: number, system: UnitSystem): Converted {
  const a = Math.abs(m);
  if (system === "imperial") return a >= FOOT || a === 0 ? c(m / FOOT, "ft") : c(m / INCH, "in");
  if (a >= 1 || a === 0) return c(m, "m");
  return a >= 0.01 ? c(m * 100, "cm") : c(m * 1000, "mm");
}

function pressure(pa: number, system: UnitSystem): Converted {
  if (system === "imperial") return c(pa / PSI, "psi");
  const a = Math.abs(pa);
  if (a >= 1e6) return c(pa / 1e6, "MPa");
  return a >= 1e3 ? c(pa / 1e3, "kPa") : c(pa, "Pa");
}

function mass(kg: number, system: UnitSystem): Converted {
  const a = Math.abs(kg);
  if (system === "imperial") return a >= POUND || a === 0 ? c(kg / POUND, "lb") : c(kg / POUND * 16, "oz");
  return a >= 1 || a === 0 ? c(kg, "kg") : c(kg * 1000, "g");
}

function time(s: number): Converted {
  const a = Math.abs(s);
  if (a >= 3600) return c(s / 3600, "h");
  return a >= 60 ? c(s / 60, "min") : c(s, "s");
}

/** Converts a value in SI units to the display unit for `kind`. All metrics are SI; only display converts. */
export function convert(valueSI: number, kind: UnitKind, system: UnitSystem): Converted {
  const imperial = system === "imperial";
  switch (kind) {
    case "length":
      return length(valueSI, system);
    case "speed":
      return imperial ? c(valueSI / FOOT, "ft/s") : c(valueSI, "m/s");
    case "angularSpeed":
      return c((valueSI * 60) / (2 * Math.PI), "rpm");
    case "torque":
      return imperial ? c(valueSI / (LBF * FOOT), "lbf·ft") : c(valueSI, "N·m");
    case "force":
      return imperial ? c(valueSI / LBF, "lbf") : c(valueSI, "N");
    case "pressure":
      return pressure(valueSI, system);
    case "flow":
      return imperial ? c((valueSI / US_GALLON_M3) * 60, "gal/min") : c(valueSI * 60000, "L/min");
    case "mass":
      return mass(valueSI, system);
    case "angle":
      return c((valueSI * 180) / Math.PI, "°");
    case "time":
      return time(valueSI);
    case "frequency":
      return c(valueSI, "Hz");
  }
}

/** Formats with three significant digits, no grouping. */
export function formatNumber(value: number, locale: string, significant = 3): string {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const fraction = Math.min(10, Math.max(0, significant - 1 - magnitude));
  return new Intl.NumberFormat(locale, { maximumFractionDigits: fraction, useGrouping: false }).format(value);
}

/** The museum-wide unit system and locale. R13 flips `system`; R14 sets `locale`. */
export class Units {
  private current: UnitSystem = "metric";
  locale = "en";
  readonly changes = new Emitter<UnitSystem>();

  get system(): UnitSystem {
    return this.current;
  }

  set(system: UnitSystem): void {
    if (system === this.current) return;
    this.current = system;
    this.changes.emit(system);
  }

  toggle(): void {
    this.set(this.current === "metric" ? "imperial" : "metric");
  }

  convert(valueSI: number, kind: UnitKind): Converted {
    return convert(valueSI, kind, this.current);
  }

  /** e.g. `format(0.5, "length")` is "50 cm" in metric and "1.64 ft" in imperial. */
  format(valueSI: number, kind: UnitKind, significant = 3): string {
    const { value, unit } = this.convert(valueSI, kind);
    return Number.isFinite(value) ? `${formatNumber(value, this.locale, significant)} ${unit}` : "—";
  }
}
