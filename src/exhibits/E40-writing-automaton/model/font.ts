/**
 * Procedural single-stroke font for A–Z (E40). No font file is involved: each letter is a few polylines
 * (pen-down strokes) in a cell whose height is 1 (baseline y = 0, cap height y = 1) and whose width is `advance`.
 * Curves are sampled ellipse arcs. Strokes are written in the order listed; the pen lifts between strokes.
 */

export interface Point {
  x: number;
  y: number;
}

/** One pen-down polyline. */
export type Stroke = readonly Point[];

export interface Glyph {
  letter: string;
  /** Cell width in cap heights, without the gap to the next letter. */
  advance: number;
  strokes: readonly Stroke[];
}

const ARC_SEGMENTS_PER_HALF_TURN = 10;

function pt(x: number, y: number): Point {
  return { x, y };
}

/** Points of an elliptical arc from `fromDeg` to `toDeg` (either direction), both ends included. */
function arc(cx: number, cy: number, rx: number, ry: number, fromDeg: number, toDeg: number): Point[] {
  const n = Math.max(2, Math.ceil((Math.abs(toDeg - fromDeg) / 180) * ARC_SEGMENTS_PER_HALF_TURN));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / n) * Math.PI) / 180;
    out.push(pt(cx + rx * Math.cos(a), cy + ry * Math.sin(a)));
  }
  return out;
}

function line(...coords: number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < coords.length; i += 2) out.push(pt(coords[i] as number, coords[i + 1] as number));
  return out;
}

function bowlTop(): Point[] {
  return arc(0.35, 0.75, 0.3, 0.25, 90, -90);
}

function bowlBottom(): Point[] {
  return arc(0.4, 0.25, 0.3, 0.25, 90, -90);
}

const DEFINITIONS: Record<string, { advance: number; strokes: Point[][] }> = {
  A: { advance: 0.8, strokes: [line(0, 0, 0.4, 1, 0.8, 0), line(0.15, 0.35, 0.65, 0.35)] },
  B: {
    advance: 0.7,
    strokes: [line(0, 0, 0, 1), [pt(0, 1), pt(0.35, 1), ...bowlTop(), ...bowlBottom(), pt(0, 0)]],
  },
  C: { advance: 0.8, strokes: [arc(0.4, 0.5, 0.4, 0.5, 40, 320)] },
  D: { advance: 0.7, strokes: [line(0, 0, 0, 1), [pt(0, 1), pt(0.3, 1), ...arc(0.3, 0.5, 0.4, 0.5, 90, -90), pt(0, 0)]] },
  E: { advance: 0.65, strokes: [line(0.65, 1, 0, 1, 0, 0, 0.65, 0), line(0, 0.5, 0.5, 0.5)] },
  F: { advance: 0.65, strokes: [line(0.65, 1, 0, 1, 0, 0), line(0, 0.5, 0.5, 0.5)] },
  G: { advance: 0.8, strokes: [[...arc(0.4, 0.5, 0.4, 0.5, 40, 360), pt(0.4, 0.5)]] },
  H: { advance: 0.7, strokes: [line(0, 0, 0, 1), line(0.7, 0, 0.7, 1), line(0, 0.5, 0.7, 0.5)] },
  I: { advance: 0.4, strokes: [line(0.2, 0, 0.2, 1), line(0, 1, 0.4, 1), line(0, 0, 0.4, 0)] },
  J: { advance: 0.5, strokes: [[pt(0.5, 1), pt(0.5, 0.3), ...arc(0.25, 0.3, 0.25, 0.3, 0, -180)]] },
  K: { advance: 0.7, strokes: [line(0, 0, 0, 1), line(0.7, 1, 0, 0.4, 0.7, 0)] },
  L: { advance: 0.6, strokes: [line(0, 1, 0, 0, 0.6, 0)] },
  M: { advance: 0.9, strokes: [line(0, 0, 0, 1, 0.45, 0.3, 0.9, 1, 0.9, 0)] },
  N: { advance: 0.7, strokes: [line(0, 0, 0, 1, 0.7, 0, 0.7, 1)] },
  O: { advance: 0.8, strokes: [arc(0.4, 0.5, 0.4, 0.5, 90, 450)] },
  P: { advance: 0.65, strokes: [[pt(0, 0), pt(0, 1), pt(0.35, 1), ...bowlTop(), pt(0, 0.5)]] },
  Q: { advance: 0.8, strokes: [arc(0.4, 0.5, 0.4, 0.5, 90, 450), line(0.45, 0.25, 0.8, 0)] },
  R: {
    advance: 0.7,
    strokes: [[pt(0, 0), pt(0, 1), pt(0.35, 1), ...bowlTop(), pt(0, 0.5)], line(0.3, 0.5, 0.7, 0)],
  },
  S: { advance: 0.7, strokes: [[...arc(0.35, 0.75, 0.35, 0.25, 30, 270), ...arc(0.35, 0.25, 0.35, 0.25, 90, -150)]] },
  T: { advance: 0.7, strokes: [line(0, 1, 0.7, 1), line(0.35, 1, 0.35, 0)] },
  U: { advance: 0.7, strokes: [[pt(0, 1), pt(0, 0.3), ...arc(0.35, 0.3, 0.35, 0.3, 180, 360), pt(0.7, 1)]] },
  V: { advance: 0.8, strokes: [line(0, 1, 0.4, 0, 0.8, 1)] },
  W: { advance: 1.1, strokes: [line(0, 1, 0.275, 0, 0.55, 0.7, 0.825, 0, 1.1, 1)] },
  X: { advance: 0.7, strokes: [line(0, 1, 0.7, 0), line(0, 0, 0.7, 1)] },
  Y: { advance: 0.7, strokes: [line(0, 1, 0.35, 0.5, 0.7, 1), line(0.35, 0.5, 0.35, 0)] },
  Z: { advance: 0.65, strokes: [line(0, 1, 0.65, 1, 0, 0, 0.65, 0)] },
};

/** The supported letters, in order. */
export const LETTERS = Object.keys(DEFINITIONS).join("");

export const GLYPHS: Readonly<Record<string, Glyph>> = Object.freeze(
  Object.fromEntries(
    Object.entries(DEFINITIONS).map(([letter, d]) => [letter, { letter, advance: d.advance, strokes: d.strokes }]),
  ),
);

export function glyph(letter: string): Glyph {
  const g = GLYPHS[letter];
  if (g === undefined) throw new Error(`No glyph for "${letter}": the font covers A-Z`);
  return g;
}
