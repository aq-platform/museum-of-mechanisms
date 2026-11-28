import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import type { ExhibitModel } from "../types";

const A = "A".charCodeAt(0);
const N = 26;

/** Enigma I rotor wirings (rotors I, II, III) and the turnover letter of each. */
export const ROTOR_WIRING = ["EKMFLGDQVZNTOWYHXUSPAIBRCJ", "AJDKSIRUXBLHWTMCQGZNPYFVOE", "BDFHJLCPRTXVZNYEIWGAKMUSQO"] as const;
export const ROTOR_NOTCH = ["Q", "E", "V"] as const;
export const REFLECTOR_B = "YRUHQSLDPXNGOKMIEBFZCWVJAT";

export const DEFAULT_MESSAGE = "AAAAA";
export const DEFAULT_START = "AAA";
export const DEFAULT_RATE = 2;
export const TEST_VECTOR = { start: "AAA", plain: "AAAAA", cipher: "BDZGO" } as const;
/** Seconds the finished message rests before the operator types it again from the start positions. */
const REST_SECONDS = 2;
export const MAX_MESSAGE = 16;

const idx = (ch: string): number => ch.charCodeAt(0) - A;
const FORWARD = ROTOR_WIRING.map((w) => Array.from(w, idx));
const BACKWARD = FORWARD.map((f) => {
  const inv = new Array<number>(N).fill(0);
  f.forEach((out, i) => (inv[out] = i));
  return inv;
});
const REFLECT = Array.from(REFLECTOR_B, idx);
const NOTCH = ROTOR_NOTCH.map(idx);

/** Keeps the letters A-Z, upper-cased, and at most `max` of them. */
export function clean(text: string, max: number): string {
  return text.toUpperCase().replace(/[^A-Z]/g, "").slice(0, max);
}

/** Letters of a start position as numbers, left rotor first; short input is padded with A. */
function positionsOf(start: string): [number, number, number] {
  const s = clean(start, 3).padEnd(3, "A");
  return [idx(s[0] ?? "A"), idx(s[1] ?? "A"), idx(s[2] ?? "A")];
}

export interface Encipherment {
  /** Output letter. */
  readonly out: number;
  /** Letter on each contact along the current path: keyboard, three rotors in, reflector, three rotors out. */
  readonly path: readonly number[];
}

/** Enigma I without plugboard: rotors I-II-III left to right, reflector B, ring settings A. */
export interface Machine {
  readonly positions: readonly [number, number, number];
  set(start: string): void;
  /** Steps the rotors (with the middle rotor's double step) and enciphers one letter. */
  press(letter: number): Encipherment;
}

export function createMachine(start: string): Machine {
  const pos: [number, number, number] = positionsOf(start);
  const through = (c: number, rotor: number, table: number[][]): number => {
    const p = pos[rotor] ?? 0;
    const w = table[rotor] ?? [];
    return (((w[(c + p) % N] ?? 0) - p) % N + N) % N;
  };
  return {
    positions: pos,
    set(s) {
      const p = positionsOf(s);
      pos[0] = p[0];
      pos[1] = p[1];
      pos[2] = p[2];
    },
    press(letter) {
      const middleAtNotch = pos[1] === NOTCH[1];
      if (pos[2] === NOTCH[2] || middleAtNotch) pos[1] = (pos[1] + 1) % N;
      if (middleAtNotch) pos[0] = (pos[0] + 1) % N;
      pos[2] = (pos[2] + 1) % N;
      const path = [letter];
      let c = letter;
      for (const r of [2, 1, 0]) path.push((c = through(c, r, FORWARD)));
      path.push((c = REFLECT[c] ?? 0));
      for (const r of [0, 1, 2]) path.push((c = through(c, r, BACKWARD)));
      return { out: c, path };
    },
  };
}

/** Enciphers `text` on a fresh machine set to `start`. */
export function encipher(start: string, text: string): string {
  const m = createMachine(start);
  return Array.from(clean(text, 1000), (ch) => String.fromCharCode(A + m.press(idx(ch)).out)).join("");
}

export interface RotorModel extends ExhibitModel {
  message: string;
  start: string;
  /** Keys pressed per second. */
  rate: number;
  readonly positions: readonly [number, number, number];
  /** Count of key presses so far, which a view watches to animate each press. */
  readonly presses: number;
  readonly lastEncipherment: Encipherment | null;
  /** Rotor step count per rotor (left, middle, right), for click sounds. */
  readonly rotorSteps: readonly [number, number, number];
  restart(): void;
}

export function createModel(_rng: RngStream): RotorModel {
  const machine = createMachine(DEFAULT_START);
  let message = DEFAULT_MESSAGE;
  let start = DEFAULT_START;
  let rate = DEFAULT_RATE;
  let typed = 0;
  let output = "";
  let clock = 0;
  let rest = 0;
  let presses = 0;
  let sessions = 0;
  let last: Encipherment | null = null;
  const rotorSteps: [number, number, number] = [0, 0, 0];
  const verified = encipher(TEST_VECTOR.start, TEST_VECTOR.plain);

  const restart = (): void => {
    machine.set(start);
    typed = 0;
    output = "";
    clock = 0;
    rest = 0;
    last = null;
  };

  const model: RotorModel = {
    get message() {
      return message;
    },
    set message(v) {
      message = clean(v, MAX_MESSAGE);
      restart();
    },
    get start() {
      return start;
    },
    set start(v) {
      start = clean(v, 3);
      restart();
    },
    get rate() {
      return rate;
    },
    set rate(v) {
      rate = Math.min(8, Math.max(0.5, v));
    },
    positions: machine.positions,
    get presses() {
      return presses;
    },
    get lastEncipherment() {
      return last;
    },
    rotorSteps,
    restart,
    step(dt) {
      if (message.length === 0) return;
      if (typed >= message.length) {
        rest += dt;
        if (rest >= REST_SECONDS) {
          restart();
          sessions++;
        }
        return;
      }
      clock += dt;
      const interval = 1 / rate;
      if (clock < interval) return;
      clock -= interval;
      const before = [...machine.positions];
      last = machine.press(idx(message[typed] ?? "A"));
      machine.positions.forEach((p, i) => {
        if (p !== before[i]) rotorSteps[i] = (rotorSteps[i] ?? 0) + 1;
      });
      output += String.fromCharCode(A + last.out);
      typed++;
      presses++;
    },
    reset() {
      message = DEFAULT_MESSAGE;
      start = DEFAULT_START;
      rate = DEFAULT_RATE;
      restart();
      presses = 0;
      sessions = 0;
      rotorSteps.fill(0);
    },
    get metrics(): Metrics {
      const [l, m, r] = machine.positions;
      return {
        leftRotor: l,
        middleRotor: m,
        rightRotor: r,
        windowLetters: String.fromCharCode(A + l, A + m, A + r),
        plaintext: message.slice(0, typed),
        ciphertext: output,
        keysPerSecond: rate,
        keyPresses: presses,
        sessions,
        vectorCiphertext: verified,
        signalPath: last === null ? [] : [...last.path],
      };
    },
    get criterion() {
      const expected = encipher(start, message.slice(0, typed));
      const live = output === expected;
      const vector = verified === TEST_VECTOR.cipher;
      return { met: vector && live, detail: `${TEST_VECTOR.plain} -> ${verified} (want ${TEST_VECTOR.cipher}); typed ${output} vs ${expected}` };
    },
  };
  return model;
}
