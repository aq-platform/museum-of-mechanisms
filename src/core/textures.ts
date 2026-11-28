import {
  DataTexture,
  LinearMipmapLinearFilter,
  LinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from "three";

/**
 * Runtime-generated, tileable textures (R17). Every generator is a pure function of (u, v) in [0, 1) that fills a
 * `Sample`; the pixels are written straight into a `DataTexture`, so generation needs no canvas and runs the same in
 * Node (tests) and in the browser. Nothing here uses `Math.random`: the same call always gives the same pixels.
 */

export const TEXTURE_SIZE = 256;

/** One texel of a surface: colour 0-1 (sRGB), roughness 0-1, height 0-1 for the bump map, alpha 0-1. */
export interface Sample {
  r: number;
  g: number;
  b: number;
  rough: number;
  height: number;
  a: number;
}

export type Generator = (u: number, v: number, out: Sample) => void;

export interface TextureSet {
  readonly map: DataTexture;
  readonly roughnessMap: DataTexture;
  readonly bumpMap: DataTexture;
}

// ---------------------------------------------------------------------------------------------------------------
// Noise

/** Integer lattice hash to [0, 1). */
export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const wrap = (i: number, period: number): number => ((i % period) + period) % period;

/** Value noise that repeats every `px` by `py` lattice cells over [0, 1). Result in [0, 1). */
export function periodicNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(wrap(x0, px), wrap(y0, py), seed);
  const b = hash2(wrap(x0 + 1, px), wrap(y0, py), seed);
  const c = hash2(wrap(x0, px), wrap(y0 + 1, py), seed);
  const d = hash2(wrap(x0 + 1, px), wrap(y0 + 1, py), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Tileable fractal noise: `octaves` layers, each with double the period. Result in [0, 1). */
export function fbm(u: number, v: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(u, v, p, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const fract = (x: number): number => x - Math.floor(x);

type Rgb = readonly [number, number, number];

function setColor(out: Sample, c: Rgb, shade = 1): void {
  out.r = clamp01(c[0] * shade);
  out.g = clamp01(c[1] * shade);
  out.b = clamp01(c[2] * shade);
}

function mixColor(out: Sample, a: Rgb, b: Rgb, t: number, shade = 1): void {
  out.r = clamp01(mix(a[0], b[0], t) * shade);
  out.g = clamp01(mix(a[1], b[1], t) * shade);
  out.b = clamp01(mix(a[2], b[2], t) * shade);
}

// ---------------------------------------------------------------------------------------------------------------
// Building textures

function allocate(size: number, srgb: boolean): { data: Uint8Array; texture: DataTexture } {
  const data = new Uint8Array(size * size * 4);
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  return { data, texture };
}

/** Evaluates `gen` over a size x size tile and returns colour, roughness and bump textures. */
export function buildTextureSet(gen: Generator, size: number = TEXTURE_SIZE): TextureSet {
  const color = allocate(size, true);
  const rough = allocate(size, false);
  const bump = allocate(size, false);
  const s: Sample = { r: 0, g: 0, b: 0, rough: 0.5, height: 0.5, a: 1 };
  const byte = (x: number): number => Math.round(clamp01(x) * 255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      s.a = 1;
      gen((x + 0.5) / size, (y + 0.5) / size, s);
      const i = (y * size + x) * 4;
      color.data[i] = byte(s.r);
      color.data[i + 1] = byte(s.g);
      color.data[i + 2] = byte(s.b);
      color.data[i + 3] = byte(s.a);
      const ro = byte(s.rough);
      rough.data[i] = ro;
      rough.data[i + 1] = ro;
      rough.data[i + 2] = ro;
      rough.data[i + 3] = 255;
      const h = byte(s.height);
      bump.data[i] = h;
      bump.data[i + 1] = h;
      bump.data[i + 2] = h;
      bump.data[i + 3] = 255;
    }
  }
  for (const t of [color.texture, rough.texture, bump.texture]) t.needsUpdate = true;
  return { map: color.texture, roughnessMap: rough.texture, bumpMap: bump.texture };
}

// ---------------------------------------------------------------------------------------------------------------
// Material generators: brass, steel, wood, glass

export const brassTexture: Generator = (u, v, out) => {
  const streak = periodicNoise(u, v, 2, 96, 11);
  const blotch = fbm(u, v, 4, 3, 12);
  setColor(out, [0.72, 0.58, 0.24], 0.78 + 0.3 * streak + 0.12 * blotch);
  out.rough = 0.28 + 0.2 * streak + 0.1 * blotch;
  out.height = streak;
};

export const steelTexture: Generator = (u, v, out) => {
  const brushed = periodicNoise(u, v, 2, 128, 21);
  const scratch = periodicNoise(u, v, 1, 200, 22) > 0.93 ? 0.12 : 0;
  setColor(out, [0.66, 0.69, 0.72], 0.85 + 0.2 * brushed + scratch);
  out.rough = 0.22 + 0.2 * brushed + scratch;
  out.height = brushed * 0.8 + scratch * 2;
};

export const woodTexture: Generator = (u, v, out) => {
  const warp = fbm(u, v, 3, 3, 31);
  const ring = 0.5 + 0.5 * Math.sin(2 * Math.PI * (v * 6 + warp * 3));
  const fibre = periodicNoise(u, v, 2, 128, 32);
  mixColor(out, [0.34, 0.19, 0.09], [0.56, 0.36, 0.2], ring * 0.7 + fibre * 0.3);
  out.rough = 0.55 + 0.25 * fibre;
  out.height = ring * 0.6 + fibre * 0.4;
};

export const glassTexture: Generator = (u, v, out) => {
  const smudge = fbm(u, v, 3, 4, 41);
  const fine = periodicNoise(u, v, 32, 32, 42);
  setColor(out, [0.9, 0.96, 0.96], 0.94 + 0.06 * smudge);
  out.a = 0.78 + 0.22 * smudge;
  out.rough = 0.03 + 0.12 * smudge;
  out.height = 0.45 + 0.1 * fine;
};

// ---------------------------------------------------------------------------------------------------------------
// Hall surfaces

/** Rectangular blocks (stone, brick) in running bond. Returns the mortar flag and a per-block random 0-1. */
function bond(u: number, v: number, cols: number, rows: number, gap: number, seed: number): { mortar: boolean; rnd: number } {
  const y = v * rows;
  const row = Math.floor(y);
  const x = u * cols + (row % 2 === 0 ? 0 : 0.5);
  const col = Math.floor(x);
  const fx = x - col;
  const fy = y - row;
  const mortar = fx < gap || fy < gap * (cols / rows);
  return { mortar, rnd: hash2(wrap(col, cols), row, seed) };
}

export const stoneSlabs: Generator = (u, v, out) => {
  const cells = 4;
  const cx = Math.floor(u * cells);
  const cy = Math.floor(v * cells);
  const fx = fract(u * cells);
  const fy = fract(v * cells);
  const rnd = hash2(cx, cy, 51);
  const grain = fbm(u, v, 8, 4, 52);
  const mortar = fx < 0.04 || fy < 0.04;
  setColor(out, [0.72, 0.68, 0.6], mortar ? 0.55 : 0.8 + 0.2 * rnd + 0.2 * grain);
  out.rough = mortar ? 0.95 : 0.7 + 0.2 * grain;
  out.height = mortar ? 0.1 : 0.6 + 0.3 * grain;
};

export const compassStar: Generator = (u, v, out) => {
  const dx = u - 0.5;
  const dy = v - 0.5;
  const r = Math.hypot(dx, dy);
  const theta = Math.atan2(dy, dx);
  const lobe = Math.abs(Math.cos(4 * theta));
  const starRadius = 0.46 * (0.3 + 0.7 * Math.pow(lobe, 1.5));
  const grain = fbm(u, v, 8, 4, 61);
  const border = Math.max(Math.abs(dx), Math.abs(dy)) > 0.46;
  let tone: Rgb;
  let height = 0.5;
  if (r < starRadius) {
    tone = Math.sin(4 * theta) > 0 ? [0.55, 0.22, 0.16] : [0.78, 0.62, 0.3];
    height = 0.7;
  } else if (border) {
    tone = [0.25, 0.2, 0.17];
  } else {
    tone = [0.82, 0.78, 0.68];
  }
  setColor(out, tone, 0.85 + 0.25 * grain);
  out.rough = 0.35 + 0.2 * grain;
  out.height = height * (0.8 + 0.2 * grain);
};

/** Herringbone parquet: zig-zag planks with staggered end joints. */
export const herringboneParquet: Generator = (u, v, out) => {
  const planks = 8;
  const zig = 4;
  const tri = Math.abs(fract(v * zig) * 2 - 1) * 0.5;
  const w = u * planks + tri * 2;
  const col = Math.floor(w);
  const row = Math.floor(v * zig * 2 + (col % 2 === 0 ? 0 : 0.5));
  const fx = fract(w);
  const rnd = hash2(wrap(col, planks), wrap(row, zig * 2), 71);
  const fibre = periodicNoise(u, v, 2, 96, 72);
  const joint = fx < 0.06;
  mixColor(out, [0.3, 0.17, 0.08], [0.5, 0.32, 0.16], rnd * 0.7 + fibre * 0.3, joint ? 0.5 : 1);
  out.rough = joint ? 0.9 : 0.4 + 0.2 * fibre;
  out.height = joint ? 0.1 : 0.6 + 0.2 * fibre;
};

export const diamondPlate: Generator = (u, v, out) => {
  const cells = 6;
  const cx = Math.floor(u * cells);
  const cy = Math.floor(v * cells);
  const fx = fract(u * cells) - 0.5;
  const fy = fract(v * cells) - 0.5;
  // Two lozenges per cell, rotated 45 degrees one way in even cells and the other way in odd cells.
  const flip = (cx + cy) % 2 === 0 ? 1 : -1;
  const a = (fx + flip * fy) * Math.SQRT1_2;
  const b = (fx - flip * fy) * Math.SQRT1_2;
  const lozenge = Math.abs(a) < 0.38 && Math.abs(b) < 0.1;
  const wear = fbm(u, v, 6, 4, 81);
  setColor(out, [0.42, 0.5, 0.46], 0.8 + 0.3 * wear + (lozenge ? 0.18 : 0));
  out.rough = lozenge ? 0.3 : 0.5 + 0.2 * wear;
  out.height = lozenge ? 1 : 0.2;
};

export const blueprintGrid: Generator = (u, v, out) => {
  const minor = 16;
  const major = 4;
  const paper = fbm(u, v, 6, 4, 91);
  const minorLine = fract(u * minor) < 0.04 || fract(v * minor) < 0.04;
  const majorLine = fract(u * major) < 0.012 || fract(v * major) < 0.012;
  setColor(out, [0.1, 0.27, 0.5], 0.85 + 0.25 * paper);
  if (minorLine) mixColor(out, [out.r, out.g, out.b], [0.55, 0.7, 0.88], 0.35);
  if (majorLine) mixColor(out, [out.r, out.g, out.b], [0.9, 0.95, 1], 0.7);
  out.rough = 0.6 + 0.2 * paper;
  out.height = majorLine ? 0.7 : minorLine ? 0.6 : 0.5;
};

export const brickBasketweave: Generator = (u, v, out) => {
  // A 2 x 2 checker of squares; each square holds two bricks, laid horizontally or vertically in turn.
  const sx = Math.floor(u * 2);
  const sy = Math.floor(v * 2);
  const vertical = (sx + sy) % 2 === 1;
  const lx = fract(u * 2);
  const ly = fract(v * 2);
  const along = vertical ? ly : lx;
  const across = vertical ? lx : ly;
  const brick = Math.floor(across * 2);
  const fa = fract(across * 2);
  const mortar = fa < 0.07 || along < 0.04 || along > 0.96;
  const rnd = hash2(sx, sy * 2 + brick, 101);
  const grain = fbm(u, v, 16, 3, 102);
  if (mortar) {
    setColor(out, [0.62, 0.6, 0.55], 0.8 + 0.2 * grain);
    out.rough = 0.95;
    out.height = 0.1;
  } else {
    mixColor(out, [0.5, 0.2, 0.13], [0.66, 0.3, 0.18], rnd, 0.8 + 0.3 * grain);
    out.rough = 0.8;
    out.height = 0.6 + 0.3 * grain;
  }
};

export const ivoryChecker: Generator = (u, v, out) => {
  const n = 8;
  const ivory = (Math.floor(u * n) + Math.floor(v * n)) % 2 === 0;
  const grain = fbm(u, v, 8, 4, 111);
  const fibre = periodicNoise(u, v, 2, 128, 112);
  if (ivory) {
    setColor(out, [0.93, 0.89, 0.78], 0.9 + 0.12 * grain);
    out.rough = 0.3 + 0.15 * grain;
  } else {
    mixColor(out, [0.22, 0.13, 0.08], [0.34, 0.21, 0.12], fibre, 0.9 + 0.2 * grain);
    out.rough = 0.45 + 0.15 * fibre;
  }
  const edge = Math.min(fract(u * n), fract(v * n));
  out.height = edge < 0.03 ? 0.2 : 0.55 + 0.2 * grain;
};

export const wallStone: Generator = (u, v, out) => {
  const { mortar, rnd } = bond(u, v, 4, 8, 0.05, 121);
  const grain = fbm(u, v, 8, 4, 122);
  setColor(out, [0.8, 0.76, 0.66], mortar ? 0.6 : 0.82 + 0.2 * rnd + 0.2 * grain);
  out.rough = mortar ? 0.95 : 0.75;
  out.height = mortar ? 0.1 : 0.6 + 0.3 * grain;
};

export const wallDarkWood: Generator = (u, v, out) => {
  const boards = 8;
  const col = Math.floor(u * boards);
  const rnd = hash2(col, 0, 131);
  const fibre = periodicNoise(u, v, 4, 128, 132);
  const ring = 0.5 + 0.5 * Math.sin(2 * Math.PI * (v * 3 + fbm(u, v, 3, 3, 133) * 2));
  const joint = fract(u * boards) < 0.04;
  mixColor(out, [0.17, 0.1, 0.06], [0.3, 0.18, 0.1], ring * 0.5 + fibre * 0.3 + rnd * 0.2, joint ? 0.4 : 1);
  out.rough = joint ? 0.9 : 0.5 + 0.2 * fibre;
  out.height = joint ? 0.1 : 0.6 + 0.2 * fibre;
};

export const wallGreenSteel: Generator = (u, v, out) => {
  const panels = 4;
  const fx = fract(u * panels);
  const fy = fract(v * panels);
  const seam = fx < 0.025 || fy < 0.025;
  const rivet = Math.hypot(fract(fx * 8) - 0.5, fract(fy * 8) - 0.5) < 0.22 && (fx < 0.12 || fx > 0.88 || fy < 0.12 || fy > 0.88) && !seam;
  const wear = fbm(u, v, 6, 4, 141);
  setColor(out, [0.2, 0.35, 0.26], (seam ? 0.55 : 0.8) + 0.3 * wear + (rivet ? 0.2 : 0));
  out.rough = seam ? 0.8 : 0.45 + 0.25 * wear;
  out.height = seam ? 0.1 : rivet ? 0.95 : 0.5;
};

export const wallPlaster: Generator = (u, v, out) => {
  const mottle = fbm(u, v, 4, 5, 151);
  const fine = periodicNoise(u, v, 64, 64, 152);
  setColor(out, [0.93, 0.91, 0.86], 0.9 + 0.12 * mottle + 0.03 * fine);
  out.rough = 0.85 + 0.1 * mottle;
  out.height = 0.4 + 0.4 * mottle + 0.1 * fine;
};

export const wallBrick: Generator = (u, v, out) => {
  const { mortar, rnd } = bond(u, v, 6, 16, 0.07, 161);
  const grain = fbm(u, v, 16, 3, 162);
  if (mortar) {
    setColor(out, [0.58, 0.55, 0.5], 0.8 + 0.2 * grain);
    out.rough = 0.95;
    out.height = 0.1;
  } else {
    mixColor(out, [0.46, 0.2, 0.13], [0.62, 0.29, 0.18], rnd, 0.8 + 0.3 * grain);
    out.rough = 0.85;
    out.height = 0.6 + 0.3 * grain;
  }
};

export const wallWalnut: Generator = (u, v, out) => {
  const boards = 6;
  const rnd = hash2(Math.floor(u * boards), 0, 171);
  const warp = fbm(u, v, 3, 3, 172);
  const ring = 0.5 + 0.5 * Math.sin(2 * Math.PI * (v * 5 + warp * 3));
  const fibre = periodicNoise(u, v, 3, 128, 173);
  const joint = fract(u * boards) < 0.03;
  mixColor(out, [0.27, 0.16, 0.09], [0.45, 0.29, 0.17], ring * 0.55 + fibre * 0.25 + rnd * 0.2, joint ? 0.45 : 1);
  out.rough = joint ? 0.9 : 0.4 + 0.2 * fibre;
  out.height = joint ? 0.1 : 0.55 + 0.25 * fibre;
};

export const castIron: Generator = (u, v, out) => {
  const pits = fbm(u, v, 12, 4, 181);
  const rust = fbm(u, v, 5, 3, 182);
  setColor(out, [0.17, 0.17, 0.18], 0.75 + 0.5 * pits);
  out.r = clamp01(out.r + 0.06 * rust);
  out.rough = 0.55 + 0.35 * pits;
  out.height = pits;
};

export const ivory: Generator = (u, v, out) => {
  const vein = fbm(u, v, 6, 4, 191);
  const line = Math.abs(Math.sin(2 * Math.PI * (u * 3 + v * 2 + vein * 2)));
  setColor(out, [0.94, 0.9, 0.79], 0.92 + 0.08 * vein - (line < 0.05 ? 0.08 : 0));
  out.rough = 0.3 + 0.15 * vein;
  out.height = 0.5 + 0.1 * vein;
};
