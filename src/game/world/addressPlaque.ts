/**
 * House numbers and street names written on the homes (their front, their letter box).
 * One atlas for every home: the ten digits on its top row, one row per street name below,
 * so a whole tile's plaques are a single mesh with a single texture.
 */
import * as THREE from 'three';

export const ATLAS_W = 1024, ATLAS_H = 512;
/** A digit's cell (px), a street name's row (px). */
export const DIGIT_W = 80, DIGIT_H = 128, ROW_H = 64;
/** Room left round a street name (px). */
const NAME_PAD = 8;

/** A part of the atlas (texture coordinates, v up) and its width over its height. */
export interface AtlasRect { u0: number; u1: number; v0: number; v1: number; aspect: number }
/** A glyph of a plaque: where it goes (m, plaque centre at 0, x to the right, y up) and its part of the atlas. */
export interface PlaqueGlyph { x0: number; x1: number; y0: number; y1: number; rect: AtlasRect }

export function digitRect(d: number): AtlasRect {
  return { u0: (d * DIGIT_W) / ATLAS_W, u1: ((d + 1) * DIGIT_W) / ATLAS_W, v0: 1 - DIGIT_H / ATLAS_H, v1: 1, aspect: DIGIT_W / DIGIT_H };
}
/** A street name's row, `px` its width once drawn. */
export function nameRect(row: number, px: number): AtlasRect {
  const w = Math.min(ATLAS_W, px + 2 * NAME_PAD), top = DIGIT_H + row * ROW_H;
  return { u0: (ATLAS_W - w) / 2 / ATLAS_W, u1: (ATLAS_W + w) / 2 / ATLAS_W, v0: 1 - (top + ROW_H) / ATLAS_H, v1: 1 - top / ATLAS_H, aspect: w / ROW_H };
}
/** How many street names the atlas holds. */
export const ATLAS_ROWS = Math.floor((ATLAS_H - DIGIT_H) / ROW_H);

/** A number's digits, `h` m high, centred on (0, cy), at most `maxW` wide. */
export function numberGlyphs(n: number, h: number, cy: number, maxW = Infinity): PlaqueGlyph[] {
  const digits = String(Math.max(0, Math.floor(n))).split('').map(Number);
  const a = DIGIT_W / DIGIT_H;
  const k = Math.min(h, maxW / (digits.length * a));
  const w = k * a, x0 = (-digits.length * w) / 2;
  return digits.map((d, i) => ({ x0: x0 + i * w, x1: x0 + (i + 1) * w, y0: cy - k / 2, y1: cy + k / 2, rect: digitRect(d) }));
}

/** The front's plaque: its size (m) and what is on it. */
export const PLAQUE = { w: 1.8, h: 1.0, numberH: 0.56, numberY: 0.13, nameH: 0.21, nameY: -0.29, margin: 0.06 };
/** The big number and, below it, the street's name (shrunk to fit the plaque). */
export function plaqueGlyphs(n: number, name: AtlasRect | null): PlaqueGlyph[] {
  const P = PLAQUE, inner = P.w - 2 * P.margin;
  const out = numberGlyphs(n, P.numberH, P.numberY, inner);
  if (name) {
    const h = Math.min(P.nameH, inner / name.aspect), w = h * name.aspect;
    out.push({ x0: -w / 2, x1: w / 2, y0: P.nameY - h / 2, y1: P.nameY + h / 2, rect: name });
  }
  return out;
}

/** The atlas: white digits, light street names, the rest see-through. */
export function createAddressAtlas(names: string[]): { texture: THREE.CanvasTexture; names: Map<string, AtlasRect> } {
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // (a stroke of the same colour: thicker strokes, still there farther off)
  const write = (t: string, x: number, y: number, px: number, color: string, maxW: number) => {
    ctx.font = `bold ${px}px sans-serif`;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, px * 0.06);
    ctx.strokeText(t, x, y, maxW);
    ctx.fillText(t, x, y, maxW);
  };
  for (let d = 0; d < 10; d++) write(String(d), d * DIGIT_W + DIGIT_W / 2, DIGIT_H / 2 + 4, 110, '#f8fafc', DIGIT_W - 6);
  const out = new Map<string, AtlasRect>();
  names.slice(0, ATLAS_ROWS).forEach((name, row) => {
    const px = 50, maxW = ATLAS_W - 2 * NAME_PAD;
    ctx.font = `bold ${px}px sans-serif`;
    const w = Math.min(maxW, ctx.measureText(name).width + px * 0.06);
    write(name, ATLAS_W / 2, DIGIT_H + row * ROW_H + ROW_H / 2 + 2, px, '#e7e5e4', maxW);
    out.set(name, nameRect(row, w));
  });
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return { texture, names: out };
}
