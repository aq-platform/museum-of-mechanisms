/** Paper, pen and timing constants of the writing automaton (E40), and the target strokes for a word. */

import { glyph, type Point, type Stroke } from "./font";

/** The most letters the automaton writes. */
export const MAX_LETTERS = 8;

/** Paper size in metres; the pen position is (x, y) on the paper, x along the line, y up the sheet. */
export const PAPER = { width: 0.4, height: 0.08 } as const;

/** Cap height of a letter and the gap between letters, in metres. */
export const LETTER_HEIGHT = 0.03;
export const LETTER_GAP = 0.3 * LETTER_HEIGHT;

/** Where the first letter's cell begins, and where the pen rests (pen up) at the start and end of a turn. */
export const TEXT_ORIGIN: Point = { x: 0.02, y: 0.025 };
export const HOME: Point = { x: 0.01, y: 0.01 };

/** Writing and travelling speed of the pen over the paper (m/s), and the time to lower or raise the pen (s). */
export const WRITE_SPEED = 0.04;
export const TRAVEL_SPEED = 0.12;
export const LIFT_TIME = 0.35;
export const MIN_TRAVEL_TIME = 0.4;
/** How long a turn of the cams lasts for an empty word (s). */
export const IDLE_PERIOD = 10;

/** Height of the pen above the paper while travelling (m). */
export const PEN_LIFT = 0.008;
/** The pen leaves ink while it is lower than this above the paper (m). */
export const CONTACT_HEIGHT = 5e-5;

/** Upper-cases the text, drops everything but A–Z and keeps the first MAX_LETTERS letters. */
export function cleanWord(text: string): string {
  return text.toUpperCase().replace(/[^A-Z]/g, "").slice(0, MAX_LETTERS);
}

/** The strokes the pen must draw for `word`, in writing order, in paper coordinates (metres). */
export function targetStrokes(word: string): Stroke[] {
  const clean = cleanWord(word);
  if (clean !== word) throw new Error(`targetStrokes needs a cleaned word (A-Z, at most ${MAX_LETTERS}); got "${word}"`);
  const strokes: Stroke[] = [];
  let cursor = TEXT_ORIGIN.x;
  for (const letter of clean) {
    const g = glyph(letter);
    for (const stroke of g.strokes) {
      strokes.push(
        stroke.map((p) => ({ x: cursor + p.x * LETTER_HEIGHT, y: TEXT_ORIGIN.y + p.y * LETTER_HEIGHT })),
      );
    }
    cursor += g.advance * LETTER_HEIGHT + LETTER_GAP;
  }
  return strokes;
}
