/**
 * Generated floor and wall textures. Every pattern is drawn at run time with canvas calls: no image is loaded.
 * Each floor pattern is a distinct design, one per space (layout.ts `floorPattern`).
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import type { Texture } from "three";
import type { Hall } from "../layout";

export type FloorPattern =
  | "compass-star"
  | "stone-slabs"
  | "herringbone-parquet"
  | "diamond-plate"
  | "blueprint-grid"
  | "brick-basketweave"
  | "ivory-checker";

export const FLOOR_PATTERNS: readonly FloorPattern[] = [
  "compass-star",
  "stone-slabs",
  "herringbone-parquet",
  "diamond-plate",
  "blueprint-grid",
  "brick-basketweave",
  "ivory-checker",
];

export type WallStyle = "plaster" | "panelled-wood" | "riveted-plate" | "painted-plaster" | "brick" | "walnut";

export const TEXTURE_SIZE = 512;

/** Metres of floor or wall that one tile of the texture covers. */
export const FLOOR_TILE: Readonly<Record<FloorPattern, number>> = {
  "compass-star": 36,
  "stone-slabs": 4,
  "herringbone-parquet": 4,
  "diamond-plate": 3,
  "blueprint-grid": 4,
  "brick-basketweave": 4,
  "ivory-checker": 4,
};

export const WALL_TILE = 3;

/** Wall style for each space, from the spec's character column. */
export const WALL_STYLE: Readonly<Record<string, WallStyle>> = {
  lobby: "plaster",
  timekeeping: "panelled-wood",
  gears: "riveted-plate",
  linkages: "painted-plaster",
  engines: "brick",
  computation: "walnut",
};

const hex = (c: number): string => `#${c.toString(16).padStart(6, "0")}`;

/** Mixes a colour toward black (amount < 0) or white (amount > 0). */
export function shade(color: number, amount: number): string {
  const target = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const ch = (shift: number): number => Math.round((((color >> shift) & 255) * (1 - k) + target * k));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

type Ctx = CanvasRenderingContext2D;

function fill(ctx: Ctx, color: string, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function stroke(ctx: Ctx, color: string, width: number, x0: number, y0: number, x1: number, y1: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function compassStar(ctx: Ctx, s: number, accent: number): void {
  const c = s / 2;
  fill(ctx, shade(accent, -0.55), 0, 0, s, s);
  ctx.strokeStyle = shade(accent, 0.1);
  for (const [r, w] of [[0.48, 6], [0.4, 3], [0.24, 3]] as const) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(c, c, r * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Eight points: four long, four short.
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const long = k % 2 === 0;
    const reach = (long ? 0.46 : 0.3) * s;
    const half = (long ? 0.05 : 0.035) * s;
    ctx.fillStyle = long ? shade(accent, 0.2) : shade(accent, -0.15);
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * reach, c + Math.sin(a) * reach);
    ctx.lineTo(c + Math.cos(a + Math.PI / 2) * half, c + Math.sin(a + Math.PI / 2) * half);
    ctx.lineTo(c, c);
    ctx.lineTo(c + Math.cos(a - Math.PI / 2) * half, c + Math.sin(a - Math.PI / 2) * half);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = shade(accent, 0.35);
  ctx.beginPath();
  ctx.arc(c, c, 0.025 * s, 0, Math.PI * 2);
  ctx.fill();
}

function stoneSlabs(ctx: Ctx, s: number): void {
  const tones = ["#b9b0a0", "#aea594", "#c4bcad", "#a79f90"];
  const n = 2;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = (col * s) / n;
      const y = (row * s) / n;
      fill(ctx, tones[(row * 3 + col * 5) % tones.length] as string, x, y, s / n, s / n);
      stroke(ctx, "#6f6858", 4, x, y, x + s / n, y);
      stroke(ctx, "#6f6858", 4, x, y, x, y + s / n);
      stroke(ctx, "rgba(255,255,255,0.18)", 2, x + 3, y + 3, x + s / n - 3, y + 3);
    }
  }
}

function herringbone(ctx: Ctx, s: number, accent: number): void {
  fill(ctx, "#4a2c17", 0, 0, s, s);
  const plank = s / 8;
  const woods = ["#7b4a26", "#6a3e1f", "#8a5630", "#5e371a"];
  for (let i = -1; i < 9; i++) {
    for (let j = -1; j < 9; j++) {
      const x = i * plank;
      const y = j * plank;
      const horizontal = (i + j) % 2 === 0;
      fill(ctx, woods[(i * 7 + j * 3 + 64) % woods.length] as string, x + 1, y + 1, horizontal ? plank * 2 - 2 : plank - 2, horizontal ? plank - 2 : plank * 2 - 2);
    }
  }
  stroke(ctx, shade(accent, -0.2), 3, 0, 0, s, 0);
}

function diamondPlate(ctx: Ctx, s: number): void {
  fill(ctx, "#59636b", 0, 0, s, s);
  const step = s / 8;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const cx = i * step + step / 2;
      const cy = j * step + step / 2;
      ctx.strokeStyle = (i + j) % 2 === 0 ? "#aab4bb" : "#869098";
      ctx.lineWidth = 5;
      ctx.beginPath();
      const dx = (i + j) % 2 === 0 ? 1 : -1;
      ctx.moveTo(cx - dx * step * 0.3, cy - step * 0.3);
      ctx.lineTo(cx + dx * step * 0.3, cy + step * 0.3);
      ctx.stroke();
    }
  }
  stroke(ctx, "#2f353a", 4, 0, 0, s, 0);
  stroke(ctx, "#2f353a", 4, 0, 0, 0, s);
}

function blueprintGrid(ctx: Ctx, s: number, accent: number): void {
  fill(ctx, "#e9edf2", 0, 0, s, s);
  const minor = s / 16;
  for (let k = 0; k <= 16; k++) {
    const major = k % 4 === 0;
    const color = major ? shade(accent, 0.1) : shade(accent, 0.65);
    stroke(ctx, color, major ? 3 : 1.5, k * minor, 0, k * minor, s);
    stroke(ctx, color, major ? 3 : 1.5, 0, k * minor, s, k * minor);
  }
}

function brickBasketweave(ctx: Ctx, s: number): void {
  fill(ctx, "#4a3028", 0, 0, s, s);
  const cell = s / 4;
  const reds = ["#8a4332", "#7a3b2c", "#96503a", "#6f3427"];
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const horizontal = (i + j) % 2 === 0;
      for (let k = 0; k < 2; k++) {
        const w = horizontal ? cell - 4 : cell / 2 - 3;
        const h = horizontal ? cell / 2 - 3 : cell - 4;
        const x = i * cell + 2 + (horizontal ? 0 : k * (cell / 2));
        const y = j * cell + 2 + (horizontal ? k * (cell / 2) : 0);
        fill(ctx, reds[(i * 3 + j * 5 + k) % reds.length] as string, x, y, w, h);
      }
    }
  }
}

function ivoryChecker(ctx: Ctx, s: number): void {
  const n = 4;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      fill(ctx, (i + j) % 2 === 0 ? "#ece3cc" : "#4a2e1d", (i * s) / n, (j * s) / n, s / n, s / n);
    }
  }
  stroke(ctx, "#b8a36b", 3, 0, s / 2, s, s / 2);
}

export function drawFloor(ctx: Ctx, pattern: FloorPattern, size: number, accent: number): void {
  switch (pattern) {
    case "compass-star":
      return compassStar(ctx, size, accent);
    case "stone-slabs":
      return stoneSlabs(ctx, size);
    case "herringbone-parquet":
      return herringbone(ctx, size, accent);
    case "diamond-plate":
      return diamondPlate(ctx, size);
    case "blueprint-grid":
      return blueprintGrid(ctx, size, accent);
    case "brick-basketweave":
      return brickBasketweave(ctx, size);
    case "ivory-checker":
      return ivoryChecker(ctx, size);
  }
}

export function drawWall(ctx: Ctx, style: WallStyle, size: number, theme: Hall["theme"]): void {
  const s = size;
  switch (style) {
    case "plaster":
    case "painted-plaster": {
      fill(ctx, hex(theme.wall), 0, 0, s, s);
      stroke(ctx, shade(theme.wall, -0.12), 2, 0, s * 0.82, s, s * 0.82);
      if (style === "painted-plaster") fill(ctx, hex(theme.accent), 0, s * 0.86, s, s * 0.05);
      return;
    }
    case "panelled-wood":
    case "walnut": {
      fill(ctx, hex(theme.wall), 0, 0, s, s);
      for (let k = 0; k < 4; k++) {
        const x = (k * s) / 4;
        fill(ctx, shade(theme.wall, k % 2 === 0 ? 0.08 : -0.08), x + 6, 24, s / 4 - 12, s - 48);
        stroke(ctx, shade(theme.wall, -0.4), 3, x + 6, 24, x + 6, s - 24);
      }
      fill(ctx, hex(theme.accent), 0, 8, s, 8);
      fill(ctx, hex(theme.accent), 0, s - 16, s, 8);
      return;
    }
    case "riveted-plate": {
      fill(ctx, hex(theme.wall), 0, 0, s, s);
      stroke(ctx, shade(theme.wall, -0.45), 4, 0, s / 2, s, s / 2);
      stroke(ctx, shade(theme.wall, -0.45), 4, s / 2, 0, s / 2, s);
      ctx.fillStyle = hex(theme.accent);
      for (let i = 0; i < 8; i++) {
        for (const y of [14, s / 2 - 14, s / 2 + 14, s - 14]) {
          ctx.beginPath();
          ctx.arc((i + 0.5) * (s / 8), y, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return;
    }
    case "brick": {
      fill(ctx, shade(theme.wall, -0.45), 0, 0, s, s);
      const rows = 8;
      const h = s / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = -1; c < 4; c++) {
          const x = c * (s / 4) + (r % 2 === 0 ? 0 : s / 8);
          fill(ctx, shade(theme.wall, ((r * 5 + c * 3) % 5) * 0.04 - 0.08), x + 2, r * h + 2, s / 4 - 4, h - 4);
        }
      }
      return;
    }
  }
}

function canvasOf(size: number): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx === null) throw new Error("2D canvas is not available");
  return { canvas, ctx };
}

/** A repeating texture of a pattern. Make one per pattern and `tiled` copies of it: the copies share one upload. */
export function floorTexture(pattern: FloorPattern, accent: number): CanvasTexture {
  const { canvas, ctx } = canvasOf(TEXTURE_SIZE);
  drawFloor(ctx, pattern, TEXTURE_SIZE, accent);
  return baseTexture(canvas);
}

export function wallTexture(style: WallStyle, theme: Hall["theme"]): CanvasTexture {
  const { canvas, ctx } = canvasOf(TEXTURE_SIZE);
  drawWall(ctx, style, TEXTURE_SIZE, theme);
  return baseTexture(canvas);
}

function baseTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A copy of `base` that covers `metresX` by `metresY` metres of surface with `tile`-metre tiles. */
export function tiled(base: Texture, metresX: number, metresY: number, tile: number): Texture {
  const t = base.clone();
  t.repeat.set(metresX / tile, metresY / tile);
  return t;
}
