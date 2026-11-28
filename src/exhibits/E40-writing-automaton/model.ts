import type { Metrics } from "../../core/registry";
import type { ExhibitModel } from "../types";
import { followerDisplacement, synthesizeCams } from "./model/cams";
import type { CamSet } from "./model/cams";
import type { Point } from "./model/font";
import { CONTACT_HEIGHT, MAX_LETTERS, cleanWord, targetStrokes } from "./model/paper";
import { traceDeviation } from "./model/trace";
import type { TraceDeviation } from "./model/trace";

export { MAX_LETTERS };

/** The word written when the exhibit starts and after Reset. */
export const DEFAULT_WORD = "MUSEUM";
/** How fast the shaft turns relative to the pace the cams were cut for (1 writes at the pen speed of the cams). */
export const PACE = { min: 0.5, max: 2, step: 0.1, default: 1 } as const;
/** The stated tolerance of the criterion: ink stays within 0.15 mm of the strokes asked for, and covers them to 0.15 mm. */
export const TRACE_TOLERANCE = 0.00015;
/** A finished turn must have inked this fraction of the target stroke length (the ink is sampled, so it cuts corners a little). */
export const LENGTH_TOLERANCE = 0.02;
/** The most ink samples one turn can hold (the longest word at the slowest pace needs about 6000). */
export const INK_CAPACITY = 16384;

const TAU = 2 * Math.PI;

export interface WritingAutomatonModel extends ExhibitModel {
  /** The typed word; setting it cleans the text (A–Z, 8 letters), cuts new cams and starts a fresh sheet. */
  word: string;
  /** Shaft speed relative to the nominal pace, PACE.min to PACE.max. */
  pace: number;
  /** The cams cut for the current word. */
  readonly cams: CamSet;
  /** Increases whenever the cams are cut again, so the view rebuilds their outlines. */
  readonly camVersion: number;
  /** Shaft angle in radians, not wrapped, and its speed in rad/s. */
  readonly shaftAngle: number;
  readonly shaftOmega: number;
  /** Pen position over the paper (x, y) and above it (z), in metres. */
  readonly penX: number;
  readonly penY: number;
  readonly penZ: number;
  /** The ink on the current sheet: paper coordinates (m) of each sample, and 1 where a new stroke begins. */
  readonly inkX: Float32Array;
  readonly inkY: Float32Array;
  readonly inkStart: Uint8Array;
  readonly inkCount: number;
  /** Increases whenever the sheet is cleared. */
  readonly inkEpoch: number;
  /** Strokes begun and shaft turns finished since the start, for sounds. */
  readonly strokesBegun: number;
  readonly turnsDone: number;
  /** Takes a fresh sheet and starts the word again from the start of the cams. */
  rewrite(): void;
}

/** The target strokes as flat segments [x0, y0, x1, y1, ...], for a cheap distance test every step. */
function flatSegments(word: string): Float64Array {
  const out: number[] = [];
  for (const stroke of targetStrokes(word)) {
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1] as Point;
      const b = stroke[i] as Point;
      out.push(a.x, a.y, b.x, b.y);
    }
  }
  return Float64Array.from(out);
}

function squaredDistanceToSegments(x: number, y: number, segments: Float64Array): number {
  let best = Infinity;
  for (let i = 0; i < segments.length; i += 4) {
    const ax = segments[i] as number;
    const ay = segments[i + 1] as number;
    const dx = (segments[i + 2] as number) - ax;
    const dy = (segments[i + 3] as number) - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - (ax + t * dx);
    const ey = y - (ay + t * dy);
    const d = ex * ex + ey * ey;
    if (d < best) best = d;
  }
  return best;
}

interface Design {
  cams: CamSet;
  segments: Float64Array;
  /** How far the cams' pen trace is from the strokes. Costly (tens of milliseconds), so measured on first use only. */
  readonly deviation: TraceDeviation;
  targetLength: number;
  targetStrokeCount: number;
}

function design(word: string): Design {
  const cams = synthesizeCams(word);
  const strokes = targetStrokes(word);
  let targetLength = 0;
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i++) {
      targetLength += Math.hypot((stroke[i] as Point).x - (stroke[i - 1] as Point).x, (stroke[i] as Point).y - (stroke[i - 1] as Point).y);
    }
  }
  let deviation: TraceDeviation | undefined;
  return {
    cams,
    segments: flatSegments(word),
    get deviation() {
      deviation ??= traceDeviation(cams);
      return deviation;
    },
    targetLength,
    targetStrokeCount: strokes.length,
  };
}

export function createModel(): WritingAutomatonModel {
  const defaultDesign = design(DEFAULT_WORD);
  let current = defaultDesign;
  let word = DEFAULT_WORD;
  let pace: number = PACE.default;
  let camVersion = 0;

  let angle = 0;
  let turnsDone = 0;
  let penX = 0;
  let penY = 0;
  let penZ = 0;
  let penSpeed = 0;

  const inkX = new Float32Array(INK_CAPACITY);
  const inkY = new Float32Array(INK_CAPACITY);
  const inkStart = new Uint8Array(INK_CAPACITY);
  let inkCount = 0;
  let inkEpoch = 0;
  let inkLength = 0;
  let inkStray2 = 0;
  let strokesThisSheet = 0;
  let down = false;
  let sheetDone = false;
  let strokesBegun = 0;
  let lastTurnInk = 0;
  let lastTurnStrokes = 0;

  const placePen = (): void => {
    const c = current.cams;
    penX = followerDisplacement(c.x, angle) * c.x.ratio;
    penY = followerDisplacement(c.y, angle) * c.y.ratio;
    penZ = followerDisplacement(c.lift, angle) * c.lift.ratio;
  };

  const clearSheet = (): void => {
    inkCount = 0;
    inkLength = 0;
    inkStray2 = 0;
    strokesThisSheet = 0;
    down = false;
    sheetDone = false;
    inkEpoch++;
  };

  const omega = (): number => (TAU / current.cams.period) * pace;

  const start = (next: Design, nextWord: string): void => {
    current = next;
    word = nextWord;
    camVersion++;
    angle = 0;
    turnsDone = 0;
    penSpeed = 0;
    lastTurnInk = 0;
    lastTurnStrokes = 0;
    clearSheet();
    placePen();
  };

  placePen();

  const m: WritingAutomatonModel = {
    get word() {
      return word;
    },
    set word(text: string) {
      const clean = cleanWord(text);
      if (clean !== word) start(design(clean), clean);
    },
    get pace() {
      return pace;
    },
    set pace(value: number) {
      pace = Math.min(PACE.max, Math.max(PACE.min, value));
    },
    get cams() {
      return current.cams;
    },
    get camVersion() {
      return camVersion;
    },
    get shaftAngle() {
      return angle;
    },
    get shaftOmega() {
      return omega();
    },
    get penX() {
      return penX;
    },
    get penY() {
      return penY;
    },
    get penZ() {
      return penZ;
    },
    inkX,
    inkY,
    inkStart,
    get inkCount() {
      return inkCount;
    },
    get inkEpoch() {
      return inkEpoch;
    },
    get strokesBegun() {
      return strokesBegun;
    },
    get turnsDone() {
      return turnsDone;
    },
    rewrite() {
      start(current, word);
    },
    step(dt) {
      const lastX = penX;
      const lastY = penY;
      angle += omega() * dt;
      const turns = Math.floor(angle / TAU);
      if (turns > turnsDone) {
        turnsDone = turns;
        lastTurnInk = inkLength;
        lastTurnStrokes = strokesThisSheet;
        sheetDone = true;
        down = false;
      }
      placePen();
      penSpeed = Math.hypot(penX - lastX, penY - lastY) / dt;
      if (penZ < CONTACT_HEIGHT) {
        let begins = 0;
        if (!down) {
          // The first ink of a new turn takes a clean sheet; until then the finished word stays on the paper.
          if (sheetDone) clearSheet();
          down = true;
          begins = 1;
          strokesThisSheet++;
          strokesBegun++;
        } else if (inkCount > 0) {
          inkLength += Math.hypot(penX - (inkX[inkCount - 1] as number), penY - (inkY[inkCount - 1] as number));
        }
        if (inkCount < INK_CAPACITY) {
          inkX[inkCount] = penX;
          inkY[inkCount] = penY;
          inkStart[inkCount] = begins;
          inkCount++;
        }
        const d2 = squaredDistanceToSegments(penX, penY, current.segments);
        if (d2 > inkStray2) inkStray2 = d2;
      } else {
        down = false;
      }
    },
    reset() {
      pace = PACE.default;
      start(defaultDesign, DEFAULT_WORD);
      strokesBegun = 0;
    },
    get metrics(): Metrics {
      const design = current;
      const c = design.cams;
      const w = omega();
      return {
        word,
        letters: word.length,
        pace,
        shaftOmega: w,
        shaftAngle: angle - TAU * Math.floor(angle / TAU),
        turns: turnsDone,
        period: TAU / w,
        penX,
        penY,
        penHeight: penZ,
        penSpeed,
        inkLength,
        targetLength: current.targetLength,
        strokesWritten: strokesThisSheet,
        targetStrokes: current.targetStrokeCount,
        lastTurnInkLength: lastTurnInk,
        inkStray: Math.sqrt(inkStray2),
        // Measured when first read (the registry, tests), never by the panel's per-frame readouts.
        get camStray() {
          return design.deviation.stray;
        },
        get camMissed() {
          return design.deviation.missed;
        },
        traceTolerance: TRACE_TOLERANCE,
        leverRatioX: c.x.ratio,
        leverRatioY: c.y.ratio,
        leverRatioLift: c.lift.ratio,
      };
    },
    get criterion() {
      const d = current.deviation;
      const stray = Math.sqrt(inkStray2);
      const cutOk =
        word.length > 0 && d.inkStrokes === d.targetStrokes && d.stray < TRACE_TOLERANCE && d.missed < TRACE_TOLERANCE;
      const inkOk = stray < TRACE_TOLERANCE;
      const turnOk =
        turnsDone === 0 ||
        (lastTurnStrokes === current.targetStrokeCount && Math.abs(lastTurnInk - current.targetLength) <= LENGTH_TOLERANCE * current.targetLength);
      return {
        met: cutOk && inkOk && turnOk,
        detail: `"${word}": cams stray ${(d.stray * 1000).toFixed(3)} mm, missed ${(d.missed * 1000).toFixed(3)} mm; ink stray ${(stray * 1000).toFixed(3)} mm; ` +
          `last turn ${lastTurnStrokes}/${current.targetStrokeCount} strokes, ${(lastTurnInk * 1000).toFixed(1)} of ${(current.targetLength * 1000).toFixed(1)} mm (tolerance ${(TRACE_TOLERANCE * 1000).toFixed(2)} mm)`,
      };
    },
  };
  return m;
}
