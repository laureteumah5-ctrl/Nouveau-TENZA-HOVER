// Procedural canvas textures. Road markings and windows are painted into
// textures instead of being thousands of separate meshes (the original city
// had ~30 000 marking meshes).
import * as THREE from 'three';
import { SPEED_DIGITS, STOP_LETTERS, guessWidth, layoutSign, signMargin, type SignKind } from './roadSigns';

type Ctx = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean; anisotropy?: number } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (opts.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = opts.anisotropy ?? 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// Small deterministic PRNG so textures are identical between sessions.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(ctx: Ctx, w: number, h: number, base: [number, number, number], amp: number, seed: number, count = 6000) {
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const v = (r() - 0.5) * amp;
    ctx.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 255})`;
    const s = 1 + r() * 2;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

const PX_PER_M = 16;

/** Straight road segment, 24 m wide (u) × 36 m long (v), with zebras and stop lines. */
/** 24 × 36 m of street; `ends`: zebra crossings and stop lines at both ends (not on the ramps). */
export function createRoadTexture(ends = true): THREE.CanvasTexture {
  const W = 24 * PX_PER_M;
  const H = 36 * PX_PER_M;
  const [c, ctx] = makeCanvas(W, H);
  noise(ctx, W, H, [38, 41, 48], 40, 11, 9000);
  const m = (v: number) => v * PX_PER_M;
  const cx = W / 2;
  // Tyre wear lanes
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (const off of [-7.0, -2.6, 2.6, 7.0]) ctx.fillRect(cx + m(off) - m(1.1), 0, m(0.5), H), ctx.fillRect(cx + m(off) + m(0.6), 0, m(0.5), H);
  // Hover lanes (cyan tinted, futuristic)
  ctx.fillStyle = 'rgba(14,165,233,0.16)';
  ctx.fillRect(0, 0, m(2.7), H);
  ctx.fillRect(W - m(2.7), 0, m(2.7), H);
  // Double yellow centre line
  ctx.fillStyle = '#e8b21c';
  ctx.fillRect(cx - m(0.35) - m(0.12), 0, m(0.14), H);
  ctx.fillRect(cx + m(0.35) - m(0.02), 0, m(0.14), H);
  // Dashed lane dividers at ±4.8 m (3 m dash, 6 m gap)
  ctx.fillStyle = '#e6e9ee';
  for (let y = 0; y < H; y += m(9)) {
    ctx.fillRect(cx - m(4.8) - m(0.08), y + m(1.5), m(0.16), m(3));
    ctx.fillRect(cx + m(4.8) - m(0.08), y + m(1.5), m(0.16), m(3));
  }
  // Solid edge line between car lanes and hover lanes (±9.3 m)
  ctx.fillRect(cx - m(9.3) - m(0.1), 0, m(0.2), H);
  ctx.fillRect(cx + m(9.3) - m(0.1), 0, m(0.2), H);
  // Hover lanes are two-way: dashed line down the middle, the half next to the
  // kerb goes with the traffic beside it, the other half the other way
  // (left half of the texture: traffic towards the bottom; right half: towards the top).
  ctx.strokeStyle = 'rgba(186,230,253,0.55)';
  ctx.lineWidth = m(0.1);
  ctx.setLineDash([m(1.5), m(1.5)]);
  for (const x0 of [m(1.35), W - m(1.35)]) {
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0, H);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(56,189,248,0.7)';
  ctx.lineWidth = m(0.14);
  const chevron = (x0: number, y: number, up: boolean) => {
    const d = up ? m(0.45) : -m(0.45);
    ctx.beginPath();
    ctx.moveTo(x0 - m(0.45), y + d);
    ctx.lineTo(x0, y);
    ctx.lineTo(x0 + m(0.45), y + d);
    ctx.stroke();
  };
  for (let y = m(6); y < H - m(5); y += m(12)) {
    chevron(m(0.68), y, false); // left lane, kerb half: down
    chevron(m(2.02), y + m(6), true); // left lane, other half: up
    chevron(W - m(0.68), y + m(6), true); // right lane, kerb half: up
    chevron(W - m(2.02), y, false); // right lane, other half: down
  }
  if (!ends) return toTexture(c, { repeat: false, anisotropy: 8 });
  // Zebra crossings at both ends (pedestrians cross 12.5–15.5 m from the
  // intersection centre) and stop lines on the approaching lanes.
  ctx.fillStyle = '#e9ecf1';
  for (let x = m(0.6); x < W - m(0.6); x += m(1.2)) {
    ctx.fillRect(x, m(0.5), m(0.6), m(3));
    ctx.fillRect(x, H - m(3.5), m(0.6), m(3));
  }
  // Canvas bottom = +z end (traffic arriving there drives on the left half of
  // the texture); canvas top = -z end (right half).
  ctx.fillRect(m(2.7), H - m(4.4), cx - m(2.7) - m(0.5), m(0.4));
  ctx.fillRect(cx + m(0.5), m(4.0), W - m(2.7) - cx - m(0.5), m(0.4));
  return toTexture(c, { repeat: false, anisotropy: 8 });
}

/** Intersection square 24 × 24 m (zebras are painted on the road segments). */
export function createIntersectionTexture(): THREE.CanvasTexture {
  const S = 24 * PX_PER_M;
  const [c, ctx] = makeCanvas(S, S);
  noise(ctx, S, S, [36, 39, 46], 40, 23, 7000);
  const m = (v: number) => v * PX_PER_M;
  // Faint box junction marking
  ctx.strokeStyle = 'rgba(250,204,21,0.25)';
  ctx.lineWidth = m(0.15);
  ctx.strokeRect(m(2), m(2), S - m(4), S - m(4));
  // Hover-lane corner arcs
  ctx.strokeStyle = 'rgba(56,189,248,0.35)';
  ctx.lineWidth = m(0.15);
  for (const [x, y, a0] of [[0, 0, 0], [S, 0, Math.PI / 2], [S, S, Math.PI], [0, S, -Math.PI / 2]] as [number, number, number][]) {
    ctx.beginPath();
    ctx.arc(x, y, m(2.7), a0, a0 + Math.PI / 2);
    ctx.stroke();
  }
  return toTexture(c, { anisotropy: 8 });
}

/** Concrete sidewalk slabs (tileable, 6 m per repeat). */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  noise(ctx, S, S, [150, 154, 160], 30, 31, 4000);
  ctx.strokeStyle = 'rgba(60,64,72,0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const p = (i * S) / 4;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(S, p); ctx.stroke();
  }
  return toTexture(c, { repeat: true });
}

export function createGrassTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  noise(ctx, S, S, [44, 104, 52], 60, 41, 9000);
  const r = rng(42);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${20 + r() * 40},${90 + r() * 70},${30 + r() * 30},0.6)`;
    ctx.fillRect(r() * S, r() * S, 1, 3);
  }
  return toTexture(c, { repeat: true });
}

export function createRoofTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  noise(ctx, S, S, [58, 60, 66], 50, 51, 3000);
  return toTexture(c, { repeat: true });
}

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  /** Metres covered by one texture repeat (u, v). */
  tileW: number;
  tileH: number;
}

export type FacadeStyle = 'glass' | 'limestone' | 'brick' | 'brownstone' | 'office' | 'steel' | 'storefront';

interface FacadeSpec {
  base: [number, number, number];
  cols: number;
  rows: number;
  tileW: number;
  tileH: number;
  window: string;
  frame: string | null;
  litColors: string[];
  litChance: number;
  seed: number;
  ribbon?: boolean;
  pilasters?: boolean;
}

const FACADES: Record<Exclude<FacadeStyle, 'storefront'>, FacadeSpec> = {
  glass: { base: [30, 58, 92], cols: 4, rows: 4, tileW: 12, tileH: 14, window: '#1d3f66', frame: '#0b1726', litColors: ['#cfe0ff', '#fff1d0', '#ffd89a'], litChance: 0.34, seed: 101 },
  limestone: { base: [168, 160, 146], cols: 4, rows: 4, tileW: 12, tileH: 14, window: '#28303b', frame: '#8f887c', litColors: ['#ffd89a', '#ffe4b5', '#fff1d0'], litChance: 0.3, seed: 202, pilasters: true },
  brick: { base: [128, 62, 46], cols: 4, rows: 4, tileW: 10, tileH: 12, window: '#1f252d', frame: '#e5e0d8', litColors: ['#ffc98a', '#ffd89a', '#fff1d0'], litChance: 0.36, seed: 303 },
  brownstone: { base: [92, 56, 42], cols: 3, rows: 4, tileW: 9, tileH: 12, window: '#1c2026', frame: '#3b2a22', litColors: ['#ffb870', '#ffd89a'], litChance: 0.38, seed: 404 },
  office: { base: [104, 112, 124], cols: 4, rows: 4, tileW: 12, tileH: 14, window: '#253447', frame: null, litColors: ['#d6e6ff', '#fff4dc'], litChance: 0.32, seed: 505, ribbon: true },
  // (the black steel of the Willis Tower and the federal buildings)
  steel: { base: [30, 32, 37], cols: 5, rows: 4, tileW: 10, tileH: 12, window: '#14171c', frame: '#090a0c', litColors: ['#fff1d0', '#ffd89a', '#d6e6ff'], litChance: 0.34, seed: 606, pilasters: true },
};

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function brickPattern(ctx: Ctx, w: number, h: number) {
  ctx.strokeStyle = 'rgba(60,30,24,0.35)';
  ctx.lineWidth = 1;
  const bh = 6;
  for (let y = 0; y < h; y += bh) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    const off = (y / bh) % 2 === 0 ? 0 : 8;
    for (let x = off; x < w; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + bh); ctx.stroke();
    }
  }
}

export function createFacadeTextures(style: FacadeStyle): FacadeTextures {
  if (style === 'storefront') return createStorefrontTextures();
  const spec = FACADES[style];
  const W = 512;
  const H = Math.round((W * spec.tileH) / spec.tileW);
  const [c, ctx] = makeCanvas(W, H);
  const [ce, ectx] = makeCanvas(W, H);
  noise(ctx, W, H, spec.base, 26, spec.seed, 5000);
  if (style === 'brick' || style === 'brownstone') brickPattern(ctx, W, H);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const r = rng(spec.seed + 7);
  const cw = W / spec.cols;
  const rh = H / spec.rows;
  if (spec.pilasters) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < spec.cols; i++) ctx.fillRect(i * cw, 0, cw * 0.1, H);
  }
  for (let row = 0; row < spec.rows; row++) {
    if (spec.ribbon) {
      ctx.fillStyle = spec.window;
      ctx.fillRect(0, row * rh + rh * 0.2, W, rh * 0.5);
    }
    for (let col = 0; col < spec.cols; col++) {
      const x = col * cw;
      const y = row * rh;
      const glass = style === 'glass';
      const wx = x + cw * (glass ? 0.04 : 0.2);
      const wy = y + rh * (glass ? 0.06 : 0.22);
      const ww = cw * (glass ? 0.92 : 0.6);
      const wh = rh * (glass ? 0.88 : 0.5);
      if (spec.frame) {
        ctx.fillStyle = spec.frame;
        ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      }
      const shade = 0.75 + r() * 0.5;
      ctx.fillStyle = spec.window;
      ctx.globalAlpha = Math.min(1, shade);
      ctx.fillRect(wx, wy, ww, wh);
      ctx.globalAlpha = 1;
      // Sky reflection gradient
      const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
      g.addColorStop(0, 'rgba(255,255,255,0.18)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.02)');
      g.addColorStop(1, 'rgba(255,255,255,0.1)');
      ctx.fillStyle = g;
      ctx.fillRect(wx, wy, ww, wh);
      if (glass) {
        // Mullion splitting the curtain-wall cell in two panes
        ctx.fillStyle = spec.frame ?? '#0b1726';
        ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
      }
      if (r() < spec.litChance) {
        // Lit room: warm/cool interior light, brighter near the ceiling.
        const lit = spec.litColors[Math.floor(r() * spec.litColors.length)];
        const a = 0.4 + r() * 0.45;
        const grad = ectx.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, hexA(lit, a));
        grad.addColorStop(0.18, hexA(lit, a * 0.8));
        grad.addColorStop(1, hexA(lit, a * 0.35));
        ectx.fillStyle = grad;
        const half = glass && r() < 0.5;
        ectx.fillRect(wx, wy, half ? ww / 2 : ww, wh);
        // Blinds / silhouettes
        if (r() < 0.4) {
          ectx.fillStyle = 'rgba(0,0,0,0.55)';
          ectx.fillRect(wx, wy, ww, wh * (0.2 + r() * 0.4));
        }
        if (glass) {
          ectx.fillStyle = '#000';
          ectx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
        }
      }
    }
    // Floor slab line
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(0, row * rh, W, 2);
  }
  return {
    map: toTexture(c, { repeat: true }),
    emissive: toTexture(ce, { repeat: true }),
    tileW: spec.tileW,
    tileH: spec.tileH,
  };
}

/** Ground-floor shops: 12 m × 4.5 m per repeat, lit shop windows and awnings. */
function createStorefrontTextures(): FacadeTextures {
  const W = 512;
  const H = 192;
  const [c, ctx] = makeCanvas(W, H);
  const [ce, ectx] = makeCanvas(W, H);
  noise(ctx, W, H, [60, 62, 70], 20, 606, 2500);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, W, H);
  const r = rng(707);
  const shops = 3;
  const sw = W / shops;
  const awnings = ['#dc2626', '#0ea5e9', '#16a34a', '#f59e0b', '#a855f7', '#e11d48', '#14b8a6'];
  const glows = ['#ffe2a8', '#cfe6ff', '#ffd0e6', '#c9f5d8', '#f0d4ff'];
  for (let i = 0; i < shops; i++) {
    const x = i * sw;
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(x + 6, 40, sw - 12, H - 46);
    const glow = glows[Math.floor(r() * glows.length)];
    ctx.fillStyle = glow;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x + 10, 60, sw * 0.62, H - 70);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#111827';
    ctx.fillRect(x + sw * 0.72, 70, sw * 0.2, H - 76); // door
    ctx.fillStyle = awnings[Math.floor(r() * awnings.length)];
    ctx.fillRect(x + 4, 22, sw - 8, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    for (let s = x + 8; s < x + sw - 8; s += 14) ctx.fillRect(s, 22, 6, 22);
    const sg = ectx.createLinearGradient(0, 60, 0, H - 10);
    sg.addColorStop(0, hexA(glow, 0.75));
    sg.addColorStop(1, hexA(glow, 0.35));
    ectx.fillStyle = sg;
    ectx.fillRect(x + 10, 60, sw * 0.62, H - 70);
    // Neon sign over the awning
    const neon = ['#22d3ee', '#f472b6', '#facc15', '#4ade80', '#c084fc'][Math.floor(r() * 5)];
    ctx.fillStyle = neon;
    ctx.fillRect(x + sw * 0.2, 6, sw * 0.6, 10);
    ectx.fillStyle = neon;
    ectx.fillRect(x + sw * 0.2, 6, sw * 0.6, 10);
  }
  return { map: toTexture(c, { repeat: true }), emissive: toTexture(ce, { repeat: true }), tileW: 12, tileH: 4.5 };
}

/** Highway carriageway: 28 m wide (u) × 40 m long (v), median in the middle. */
export function createHighwayTexture(): THREE.CanvasTexture {
  const W = 28 * PX_PER_M;
  const H = 40 * PX_PER_M;
  const [c, ctx] = makeCanvas(W, H);
  noise(ctx, W, H, [30, 32, 38], 36, 808, 9000);
  const m = (v: number) => v * PX_PER_M;
  const cx = W / 2;
  ctx.fillStyle = '#e8b21c';
  ctx.fillRect(cx - m(0.9), 0, m(0.15), H);
  ctx.fillRect(cx + m(0.75), 0, m(0.15), H);
  ctx.fillStyle = '#e6e9ee';
  // Lane dividers at 6.6 m from the median on each side, edge lines at 12.6 m
  for (let y = 0; y < H; y += m(12)) {
    ctx.fillRect(cx - m(6.6) - m(0.1), y, m(0.2), m(4));
    ctx.fillRect(cx + m(6.6) - m(0.1), y, m(0.2), m(4));
  }
  ctx.fillRect(cx - m(12.6), 0, m(0.25), H);
  ctx.fillRect(cx + m(12.35), 0, m(0.25), H);
  return toTexture(c, { anisotropy: 8 });
}

/** Radial gradient sprite used for light pools, glows and orb halos. */
export function createGlowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return toTexture(c, { srgb: false });
}

let sharedGlow: THREE.CanvasTexture | null = null;
/** Shared instance of the glow sprite (particles, halos). */
export function getGlowTexture(): THREE.CanvasTexture {
  if (!sharedGlow) sharedGlow = createGlowTexture();
  return sharedGlow;
}

/**
 * Headlight beam projected on the road: narrow and bright at the bottom of
 * the canvas (board nose), widening and fading towards the top (far end).
 */
export function createBeamTexture(): THREE.CanvasTexture {
  const W = 64, H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H; // 0 at the nose, 1 at the far end
    const ramp = Math.min(1, v / 0.18);
    const along = ramp * ramp * (3 - 2 * ramp) * Math.pow(1 - v, 1.1); // soft at the nose, brightest a few metres ahead
    const sigma = 0.05 + 0.3 * v; // spreads with distance
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W - 0.5;
      const a = along * Math.exp(-(u * u) / (2 * sigma * sigma)) * 0.85;
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { srgb: false });
}

/** Height of the SUPPORTER badge above a player's name tag (px). */
export const SUPPORTER_TAG_H = 50;

/** Text billboard (station names, gantry signs, NPC names). */
export function createLabelTexture(title: string, subtitle: string, color: string, width = 512, height = 160, supporter = false): THREE.CanvasTexture {
  // (`supporter`: the SUPPORTER badge above the label, SUPPORTER_TAG_H px more)
  const [c, ctx] = makeCanvas(width, height + (supporter ? SUPPORTER_TAG_H : 0));
  if (supporter) {
    const w = 236, h = SUPPORTER_TAG_H - 6, x = (width - w) / 2;
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#67e8f9');
    g.addColorStop(1, '#6ee7b7');
    ctx.fillStyle = g;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, 2, w, h, h / 2);
    else ctx.rect(x, 2, w, h);
    ctx.fill();
    ctx.fillStyle = '#020617';
    ctx.font = '900 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✓ SUPPORTER', width / 2, 3 + h / 2, w - 20);
    ctx.textBaseline = 'alphabetic';
    ctx.translate(0, SUPPORTER_TAG_H);
  }
  ctx.fillStyle = 'rgba(8,12,24,0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(8, 8, width - 16, height - 16, 22);
  else ctx.rect(8, 8, width - 16, height - 16);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.font = `bold ${Math.round(height * 0.2)}px sans-serif`;
  ctx.fillText(title, width / 2, height * 0.42, width - 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${Math.round(height * 0.22)}px sans-serif`;
  ctx.fillText(subtitle, width / 2, height * 0.76, width - 40);
  return toTexture(c, { anisotropy: 2 });
}

/** A road sign (roadSigns.ts): dark plate, coloured title, white subtitle, the letters as large as the plate allows. */
export function createRoadSignTexture(title: string, subtitle: string, color: string, { tw, th }: SignKind): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(tw, th);
  const font = (px: number) => `bold ${px}px Arial, Helvetica, sans-serif`;
  ctx.font = font(100);
  // (a canvas that cannot measure — the tests' — gives next to nothing)
  const measure = (t: string) => Math.max(ctx.measureText(t).width / 100, guessWidth(t) * 0.5);
  const l = layoutSign(title, subtitle, tw, th, measure), m = signMargin(th);
  ctx.fillStyle = '#080c18';
  ctx.fillRect(0, 0, tw, th);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, m * 0.5);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(m * 0.5, m * 0.5, tw - m, th - m, m * 1.5);
  else ctx.rect(m * 0.5, m * 0.5, tw - m, th - m);
  ctx.stroke();
  ctx.textAlign = 'center';
  for (const [part, fill] of [[l.title, color], [l.sub, '#ffffff']] as const) {
    if (!part) continue;
    ctx.fillStyle = fill;
    ctx.font = font(part.px);
    part.lines.forEach((t, i) => ctx.fillText(t, tw / 2, part.base[i], tw - 2 * m - Math.round(th * 0.06)));
  }
  return toTexture(c);
}

/** A police station's sign: POLICE in big white letters on blue. */
export function createPoliceSignTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 224);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 1024, 224);
  ctx.strokeStyle = '#dbeafe';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, 1000, 200);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 168px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', 512, 120, 940);
  return toTexture(c, { anisotropy: 4 });
}

/** STOP sign face: red octagon (flat top) with a white border and lettering. */
export function createStopSignTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const oct = (r: number) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  ctx.fillStyle = '#f4f4f5';
  oct(S / 2);
  ctx.fill();
  ctx.fillStyle = '#c8102e';
  oct(S / 2 - 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold ${STOP_LETTERS}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', S / 2, S / 2 + 6, S - 46);
  return toTexture(c, { anisotropy: 4 });
}

/** Speed limit sign: white disc, red ring, black number (km/h). */
export function createSpeedLimitTexture(kmh: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = '#c8102e';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2 - 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b0b0f';
  ctx.font = `bold ${kmh >= 100 ? SPEED_DIGITS.three : SPEED_DIGITS.two}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // (a little heavier: the digits hold when seen small)
  ctx.strokeStyle = '#0b0b0f';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeText(String(kmh), S / 2, S / 2 + 7, S - 74);
  ctx.fillText(String(kmh), S / 2, S / 2 + 7, S - 74);
  return toTexture(c, { anisotropy: 4 });
}

/** "STOP" painted on the lane before the stop line (letters stretched along the lane). */
export function createStopMarkingTexture(): THREE.CanvasTexture {
  const W = 256, H = 128;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(236,239,244,0.92)';
  ctx.font = 'bold 112px Arial, Helvetica, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STOP', W / 2, H / 2 + 6, W - 16);
  return toTexture(c, { anisotropy: 8 });
}

/** Charging bay painted in the hover lane next to a kerbside post (u across the lane, v along it). */
export function createChargeBayTexture(): THREE.CanvasTexture {
  const W = 128, H = 256;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(52,211,153,0.95)';
  ctx.lineWidth = 7;
  ctx.setLineDash([22, 12]);
  ctx.strokeRect(8, 8, W - 16, H - 16);
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(16,185,129,0.18)';
  ctx.fillRect(12, 12, W - 24, H - 24);
  // Lightning bolt
  ctx.fillStyle = 'rgba(110,231,183,0.95)';
  ctx.beginPath();
  const bolt = [[72, 58], [40, 136], [62, 136], [52, 198], [90, 112], [67, 112], [80, 58]];
  bolt.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
  return toTexture(c, { anisotropy: 8 });
}

/**
 * The mountain road (data/mountain.ts), 10 m wide by 30 m long: a lane each
 * way (3.5 m) with a dashed centre line and edge lines, then the paved
 * shoulders. `snow`: packed snow instead of tarmac, tyre tracks in each
 * lane, the lines showing through here and there.
 */
export function createMountainRoadTexture(snow: boolean): THREE.CanvasTexture {
  const W = 10 * PX_PER_M;
  const H = 30 * PX_PER_M;
  const [c, ctx] = makeCanvas(W, H);
  const m = (v: number) => v * PX_PER_M;
  const cx = W / 2;
  if (!snow) {
    noise(ctx, W, H, [44, 46, 52], 30, 4242, 4200);
    // patched, older tarmac on the shoulders
    ctx.fillStyle = 'rgba(70,66,60,0.55)';
    ctx.fillRect(0, 0, m(1.5), H);
    ctx.fillRect(W - m(1.5), 0, m(1.5), H);
    ctx.fillStyle = '#e6e9ee';
    for (let y = 0; y < H; y += m(10)) ctx.fillRect(cx - m(0.07), y, m(0.14), m(4));
    ctx.fillRect(m(1.5), 0, m(0.15), H);
    ctx.fillRect(W - m(1.65), 0, m(0.15), H);
    return toTexture(c, { anisotropy: 8 });
  }
  noise(ctx, W, H, [224, 230, 238], 22, 777, 5200);
  // tyre tracks (two per lane), grey and polished
  ctx.fillStyle = 'rgba(150,160,172,0.55)';
  for (const x of [-2.6, -1.0, 1.0, 2.6]) ctx.fillRect(cx + m(x) - m(0.3), 0, m(0.6), H);
  ctx.fillStyle = 'rgba(110,120,134,0.35)';
  for (const x of [-2.6, -1.0, 1.0, 2.6]) ctx.fillRect(cx + m(x) - m(0.12), 0, m(0.24), H);
  // the lines, only in bits
  ctx.fillStyle = 'rgba(230,233,238,0.7)';
  for (let y = 0; y < H; y += m(10)) ctx.fillRect(cx - m(0.07), y, m(0.14), m(1.6));
  // ridges of snow pushed aside by the plough on the shoulders
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(0, 0, m(1.2), H);
  ctx.fillRect(W - m(1.2), 0, m(1.2), H);
  return toTexture(c, { anisotropy: 8 });
}

/**
 * Plain asphalt that tiles in every direction (8 × 8 m): grain, light
 * aggregate, dark patches and a few cracks sealed with tar. For streets
 * whose markings are drawn on their own (Les Érables).
 */
export function createAsphaltTexture(): THREE.CanvasTexture {
  const S = 8 * PX_PER_M;
  const [c, ctx] = makeCanvas(S, S);
  noise(ctx, S, S, [58, 60, 66], 34, 1313, 5200);
  const r = rng(2026);
  // light aggregate
  for (let i = 0; i < 900; i++) {
    const v = 100 + Math.floor(r() * 50);
    ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r() * 0.3})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 1.6, 1 + r() * 1.6);
  }
  // darker worn patches (drawn wrapped so the tile repeats seamlessly)
  for (let i = 0; i < 9; i++) {
    const x = r() * S, y = r() * S, rad = 10 + r() * 34;
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      g.addColorStop(0, 'rgba(20,22,26,0.28)');
      g.addColorStop(1, 'rgba(20,22,26,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
  // sealed cracks
  ctx.strokeStyle = 'rgba(14,15,18,0.7)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 3; i++) {
    let x = r() * S, y = r() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (r() - 0.5) * 26;
      y += (r() - 0.2) * 20;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return toTexture(c, { repeat: true, anisotropy: 8 });
}
