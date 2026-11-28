import type { Metrics } from "../../core/registry";
import type { RngStream } from "../../core/rng";
import { internalMeshedAngle, meshedAngle } from "../../lib/parts";
import type { ExhibitModel } from "../types";

export type Member = "sun" | "ring" | "carrier";
export const MEMBERS: readonly Member[] = ["sun", "ring", "carrier"];

/** Tooth counts. The planets fit between the sun and the ring when ring = sun + 2 × planet. */
export const SUN_TEETH = 24;
export const PLANET_TEETH = 18;
export const RING_TEETH = 60;
export const PLANETS = 3;
/** Module of every gear, in metres. */
export const MODULE = 0.014;
/** Seconds the brake takes to bite and the input to speed up again after the held member changes. */
export const ENGAGE_SECONDS = 0.75;
export const INPUT_SPEED_DEFAULT = 4;
export const INPUT_SPEED_MIN = 1;
export const INPUT_SPEED_MAX = 12;
export const DEFAULT_LOCKED: Member = "ring";
/** Travel of the input, in radians, before the measured ratio is compared with the Willis ratio. */
const SETTLED_TRAVEL = 0.5;
/** Tolerance of the criterion, relative to the ratio. */
export const RATIO_TOLERANCE = 1e-6;

const TAU = 2 * Math.PI;

/** Ring angle for a given sun and carrier angle: the planet's tooth phase seen from the sun is the one seen from the ring. */
export function ringAngle(sun: number, carrier: number): number {
  return carrier + (PLANET_TEETH * Math.PI - SUN_TEETH * (sun - carrier)) / RING_TEETH;
}

/** Sun angle for a given ring and carrier angle (the inverse of `ringAngle` in the sun). */
export function sunAngle(ring: number, carrier: number): number {
  return carrier + (PLANET_TEETH * Math.PI - RING_TEETH * (ring - carrier)) / SUN_TEETH;
}

/** Carrier angle for a given sun and ring angle (the inverse of `ringAngle` in the carrier). */
export function carrierAngle(sun: number, ring: number): number {
  return (RING_TEETH * ring + SUN_TEETH * sun - PLANET_TEETH * Math.PI) / (SUN_TEETH + RING_TEETH);
}

/** Direction of planet `k` from the axis, seen from the carrier's own frame. */
export const planetAxis = (carrier: number, k: number): number => carrier + (TAU * k) / PLANETS;

/** Rotation of planet `k` (outline frame) when it meshes with the sun. */
export const planetAngle = (sun: number, carrier: number, k: number): number =>
  meshedAngle(SUN_TEETH, PLANET_TEETH, sun, planetAxis(carrier, k));

/** Output speed over input speed from the Willis equation (ωs − ωc)/(ωr − ωc) = −ring teeth / sun teeth. */
export function willisRatio(input: Member, output: Member): number {
  const k = RING_TEETH / SUN_TEETH;
  const coefficient: Record<Member, number> = { sun: 1, ring: k, carrier: -(1 + k) };
  return -coefficient[input] / coefficient[output];
}

/** The member the visitor turns and the one that delivers, for a held member. Swapping exchanges them. */
export function rolesFor(locked: Member, swapped: boolean): { input: Member; output: Member } {
  const [a, b] = MEMBERS.filter((m) => m !== locked) as [Member, Member];
  return swapped ? { input: b, output: a } : { input: a, output: b };
}

interface Angles {
  sun: number;
  ring: number;
  carrier: number;
}

/** Sets the output member from the other two by the meshing of the teeth. */
function mesh(a: Angles, output: Member): void {
  if (output === "ring") a.ring = ringAngle(a.sun, a.carrier);
  else if (output === "sun") a.sun = sunAngle(a.ring, a.carrier);
  else a.carrier = carrierAngle(a.sun, a.ring);
}

/** Output turn per input turn for a held member, found by meshing the teeth after a one-radian turn of the input. */
function probeRatio(locked: Member): number {
  const { input, output } = rolesFor(locked, false);
  const base: Angles = { sun: 0, ring: ringAngle(0, 0), carrier: 0 };
  const turned: Angles = { ...base };
  turned[input] += 1;
  mesh(turned, output);
  return (turned[output] - base[output]) / 1;
}

export interface PlanetaryModel extends ExhibitModel {
  locked: Member;
  swapped: boolean;
  inputSpeed: number;
  readonly angles: Readonly<Angles>;
  /** 0 while the brake bites, 1 when the train runs at full input speed. */
  readonly engage: number;
  readonly input: Member;
  readonly output: Member;
  setLocked(member: Member): void;
  setSwapped(swapped: boolean): void;
}

export function createModel(_rng: RngStream): PlanetaryModel {
  const start = (): Angles => ({ sun: 0, ring: ringAngle(0, 0), carrier: 0 });
  const a = start();
  let locked: Member = DEFAULT_LOCKED;
  let swapped = false;
  let inputSpeed = INPUT_SPEED_DEFAULT;
  let engage = 1;
  const speed: Angles = { sun: 0, ring: 0, carrier: 0 };
  let planetSpin = 0;
  // Travel since the train last reached full speed in this setting.
  const travel: Angles = { sun: 0, ring: 0, carrier: 0 };

  const restartSpan = (): void => {
    travel.sun = 0;
    travel.ring = 0;
    travel.carrier = 0;
    speed.sun = 0;
    speed.ring = 0;
    speed.carrier = 0;
    planetSpin = 0;
  };

  const roles = (): { input: Member; output: Member } => rolesFor(locked, swapped);

  const meshError = (): number => {
    let worst = 0;
    for (let k = 0; k < PLANETS; k++) {
      const axis = planetAxis(a.carrier, k);
      const fromSun = meshedAngle(SUN_TEETH, PLANET_TEETH, a.sun, axis);
      const fromRing = internalMeshedAngle(RING_TEETH, PLANET_TEETH, a.ring, axis);
      // A planet looks the same after a turn of one tooth pitch, so the two phases agree modulo that pitch.
      const pitch = TAU / PLANET_TEETH;
      const d = (((fromSun - fromRing) % pitch) + pitch) % pitch;
      worst = Math.max(worst, Math.min(d, pitch - d));
    }
    return worst;
  };

  const measured = (): { ratio: number; willis: number; moved: boolean } => {
    const { input, output } = roles();
    const moved = Math.abs(travel[input]) > SETTLED_TRAVEL;
    const ratio = moved ? travel[output] / travel[input] : willisRatio(input, output);
    const den = travel.ring - travel.carrier;
    const willis = Math.abs(den) > 1e-9 ? (travel.sun - travel.carrier) / den : -RING_TEETH / SUN_TEETH;
    return { ratio, willis, moved };
  };

  const check = (): { met: boolean; detail: string } => {
    const { input, output } = roles();
    const expected = willisRatio(input, output);
    const m = measured();
    const near = (x: number, y: number): boolean => Math.abs(x - y) <= RATIO_TOLERANCE * Math.max(1, Math.abs(y));
    const held: [Member, number][] = MEMBERS.map((h) => {
      const r = rolesFor(h, false);
      return [h, probeRatio(h) - willisRatio(r.input, r.output)];
    });
    const heldOk = held.every(([, e]) => Math.abs(e) <= RATIO_TOLERANCE);
    const ok = heldOk && near(m.ratio, expected) && near(m.willis, -RING_TEETH / SUN_TEETH) && meshError() < 1e-6;
    const detail = `held ratio errors ${held.map(([h, e]) => `${h} ${e.toExponential(1)}`).join(", ")}; running ${m.ratio.toFixed(6)} vs ${expected.toFixed(6)}; Willis ${m.willis.toFixed(6)}`;
    return { met: ok, detail };
  };

  const model: PlanetaryModel = {
    get locked() {
      return locked;
    },
    set locked(member: Member) {
      model.setLocked(member);
    },
    get swapped() {
      return swapped;
    },
    set swapped(value: boolean) {
      model.setSwapped(value);
    },
    get inputSpeed() {
      return inputSpeed;
    },
    set inputSpeed(value: number) {
      inputSpeed = Math.min(INPUT_SPEED_MAX, Math.max(INPUT_SPEED_MIN, value));
    },
    get angles() {
      return a;
    },
    get engage() {
      return engage;
    },
    get input() {
      return roles().input;
    },
    get output() {
      return roles().output;
    },
    setLocked(member) {
      if (member === locked) return;
      locked = member;
      engage = 0;
      restartSpan();
    },
    setSwapped(value) {
      if (value === swapped) return;
      swapped = value;
      engage = 0;
      restartSpan();
    },
    step(dt) {
      engage = Math.min(1, engage + dt / ENGAGE_SECONDS);
      const { input, output } = roles();
      const ease = engage * engage * (3 - 2 * engage);
      const before = { sun: a.sun, ring: a.ring, carrier: a.carrier };
      const planetBefore = planetAngle(a.sun, a.carrier, 0) - a.carrier;
      a[input] += inputSpeed * ease * dt;
      mesh(a, output);
      speed.sun = (a.sun - before.sun) / dt;
      speed.ring = (a.ring - before.ring) / dt;
      speed.carrier = (a.carrier - before.carrier) / dt;
      planetSpin = (planetAngle(a.sun, a.carrier, 0) - a.carrier - planetBefore) / dt;
      if (engage >= 1) {
        travel.sun += a.sun - before.sun;
        travel.ring += a.ring - before.ring;
        travel.carrier += a.carrier - before.carrier;
      }
    },
    reset() {
      Object.assign(a, start());
      locked = DEFAULT_LOCKED;
      swapped = false;
      inputSpeed = INPUT_SPEED_DEFAULT;
      engage = 1;
      restartSpan();
    },
    get metrics(): Metrics {
      const { input, output } = roles();
      const m = measured();
      return {
        sunSpeed: speed.sun,
        ringSpeed: speed.ring,
        carrierSpeed: speed.carrier,
        planetSpin,
        ratio: m.ratio,
        expectedRatio: willisRatio(input, output),
        willisRatio: m.willis,
        willisExpected: -RING_TEETH / SUN_TEETH,
        ratioSunLocked: probeRatio("sun"),
        ratioRingLocked: probeRatio("ring"),
        ratioCarrierLocked: probeRatio("carrier"),
        meshError: meshError(),
        lockedMember: locked,
        inputMember: input,
        outputMember: output,
        teethSun: SUN_TEETH,
        teethPlanet: PLANET_TEETH,
        teethRing: RING_TEETH,
      };
    },
    get criterion() {
      return check();
    },
  };
  return model;
}
