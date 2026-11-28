import type { Metrics } from "../../../../src/core/registry";
import type { RngStream } from "../../../../src/core/rng";
import type { ExhibitModel } from "../../../../src/exhibits/types";

export const TEETH = 12;

/** A toothed wheel turning at an adjustable speed, with one of every control kind. */
export interface WheelModel extends ExhibitModel {
  omega: number;
  reversed: boolean;
  mode: "smooth" | "ratchet";
  teeth: number;
  label: string;
  pins: boolean[][];
  inkLength: number;
  kick(): void;
  readonly angle: number;
  readonly teethPassed: number;
}

export function createModel(rng: RngStream): WheelModel {
  const phase0 = (): number => rng.range(0, 0.5);
  let angle = phase0();
  let revolutions = 0;
  const m: WheelModel = {
    omega: 2,
    reversed: false,
    mode: "smooth",
    teeth: TEETH,
    label: "",
    pins: [
      [false, false, false],
      [false, false, false],
    ],
    inkLength: 0,
    kick() {
      angle += 0.5;
    },
    get angle() {
      return angle;
    },
    get teethPassed() {
      return Math.floor((angle / (2 * Math.PI)) * m.teeth);
    },
    step(dt) {
      const pinCount = m.pins.flat().filter(Boolean).length;
      const rate = (m.reversed ? -1 : 1) * m.omega * (m.mode === "ratchet" ? 0.5 : 1) * (1 + 0.1 * pinCount) + 0.01 * m.label.length + m.inkLength * 0.05;
      angle += rate * dt;
      revolutions = angle / (2 * Math.PI);
    },
    reset() {
      angle = phase0();
      revolutions = 0;
      m.omega = 2;
      m.reversed = false;
      m.mode = "smooth";
      m.teeth = TEETH;
      m.label = "";
      m.pins = [
        [false, false, false],
        [false, false, false],
      ];
      m.inkLength = 0;
    },
    get metrics(): Metrics {
      return { angle, angularSpeed: m.omega, revolutions, teethPassed: m.teethPassed, pinCount: m.pins.flat().filter(Boolean).length };
    },
    get criterion() {
      const met = m.teethPassed === Math.floor(revolutions * m.teeth);
      return { met, detail: `${m.teethPassed} teeth for ${revolutions.toFixed(3)} turns` };
    },
  };
  return m;
}
