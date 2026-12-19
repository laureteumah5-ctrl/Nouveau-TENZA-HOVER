// The paintings on a home's walls: 8 works drawn here by the game (no outside image, so free of rights),
// in one atlas of 4 × 2 square cells; and the picture a switched-on TV shows.

import * as THREE from 'three';

export const ART_COLS = 4, ART_ROWS = 2, ART_COUNT = ART_COLS * ART_ROWS;
const CELL = 512;

/** The UV rectangle of a work, cropped at its centre to the painting's proportions (u0, v0, u1, v1). */
export function artUv(art: number, w: number, h: number): [number, number, number, number] {
  const i = ((Math.floor(art) % ART_COUNT) + ART_COUNT) % ART_COUNT;
  const col = i % ART_COLS, row = Math.floor(i / ART_COLS);
  const fw = w >= h ? 1 : w / h, fh = h >= w ? 1 : h / w;
  // (a little in from the cell's edges: no bleeding of the neighbour)
  const du = (1 - fw) / 2 + 0.004, dv = (1 - fh) / 2 + 0.004;
  const u0 = (col + du) / ART_COLS, u1 = (col + 1 - du) / ART_COLS;
  // (canvas rows go down; v goes up)
  const v1 = 1 - (row + dv) / ART_ROWS, v0 = 1 - (row + 1 - dv) / ART_ROWS;
  return [u0, v0, u1, v1];
}

/** A small seeded random (the same works every time). */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

type Ctx = CanvasRenderingContext2D;
const S = CELL;

function sunset(c: Ctx, r: () => number) {
  const g = c.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#2b1d52');
  g.addColorStop(0.45, '#e2626b');
  g.addColorStop(0.7, '#f6b35b');
  g.addColorStop(1, '#f9dc8f');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  c.fillStyle = '#fff1c4';
  c.beginPath();
  c.arc(S * 0.62, S * 0.6, S * 0.11, 0, Math.PI * 2);
  c.fill();
  const hills = ['#7a3b6b', '#55285a', '#371a45', '#1e0f2c'];
  hills.forEach((col, k) => {
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, S);
    const base = S * (0.6 + k * 0.1);
    for (let x = 0; x <= S; x += S / 8) c.lineTo(x, base - r() * S * (0.18 - k * 0.03));
    c.lineTo(S, S);
    c.fill();
  });
}

function bauhaus(c: Ctx) {
  c.fillStyle = '#efe6d2';
  c.fillRect(0, 0, S, S);
  c.fillStyle = '#d6452f';
  c.beginPath();
  c.arc(S * 0.36, S * 0.4, S * 0.24, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#1f3e7a';
  c.fillRect(S * 0.52, S * 0.18, S * 0.3, S * 0.5);
  c.fillStyle = '#f0b62a';
  c.beginPath();
  c.arc(S * 0.62, S * 0.78, S * 0.18, Math.PI, 0);
  c.fill();
  c.fillStyle = '#1b1b1b';
  c.fillRect(S * 0.12, S * 0.76, S * 0.44, S * 0.035);
  c.fillRect(S * 0.82, S * 0.1, S * 0.03, S * 0.62);
  c.beginPath();
  c.arc(S * 0.2, S * 0.18, S * 0.05, 0, Math.PI * 2);
  c.fill();
}

function colorField(c: Ctx) {
  c.fillStyle = '#5c1c1f';
  c.fillRect(0, 0, S, S);
  const band = (y: number, h: number, col: string) => {
    c.save();
    c.filter = 'blur(6px)';
    c.fillStyle = col;
    c.fillRect(S * 0.1, y, S * 0.8, h);
    c.restore();
  };
  band(S * 0.08, S * 0.38, '#d9692c');
  band(S * 0.52, S * 0.14, '#2a0f12');
  band(S * 0.72, S * 0.2, '#b8432c');
}

function botanical(c: Ctx, r: () => number) {
  c.fillStyle = '#16352a';
  c.fillRect(0, 0, S, S);
  const leaves = ['#2f7a4d', '#3f9a5f', '#5db36f', '#a7c957'];
  for (let i = 0; i < 9; i++) {
    const x = S * (0.15 + r() * 0.7), y = S * (0.15 + r() * 0.7), a = r() * Math.PI * 2, l = S * (0.18 + r() * 0.16);
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.fillStyle = leaves[i % leaves.length];
    c.beginPath();
    c.ellipse(0, 0, l, l * 0.42, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(10,30,20,0.55)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-l, 0);
    c.lineTo(l, 0);
    for (let k = -3; k <= 3; k++) {
      c.moveTo(k * l * 0.25, 0);
      c.lineTo(k * l * 0.25 + l * 0.15, -l * 0.3);
      c.moveTo(k * l * 0.25, 0);
      c.lineTo(k * l * 0.25 + l * 0.15, l * 0.3);
    }
    c.stroke();
    c.restore();
  }
}

function sea(c: Ctx) {
  const g = c.createLinearGradient(0, 0, 0, S * 0.45);
  g.addColorStop(0, '#9fd3e6');
  g.addColorStop(1, '#e8f4f2');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const blues = ['#5aa9c9', '#3a86b0', '#256792', '#174a70', '#0e3352'];
  blues.forEach((col, k) => {
    const y0 = S * (0.45 + k * 0.11);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, S);
    for (let x = 0; x <= S; x += 8) c.lineTo(x, y0 + Math.sin(x / (30 + k * 6) + k * 1.7) * (8 + k * 3));
    c.lineTo(S, S);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = 2;
    c.beginPath();
    for (let x = 0; x <= S; x += 8) {
      const y = y0 + Math.sin(x / (30 + k * 6) + k * 1.7) * (8 + k * 3);
      if (x === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  });
  // a sailboat
  c.fillStyle = '#f7f3ea';
  c.beginPath();
  c.moveTo(S * 0.3, S * 0.43);
  c.lineTo(S * 0.3, S * 0.24);
  c.lineTo(S * 0.4, S * 0.43);
  c.fill();
  c.fillStyle = '#7a3b2e';
  c.fillRect(S * 0.26, S * 0.43, S * 0.16, S * 0.02);
}

function city(c: Ctx, r: () => number) {
  const g = c.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, '#0b1230');
  g.addColorStop(1, '#2c3f78');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  c.fillStyle = '#ffffff';
  for (let i = 0; i < 60; i++) c.fillRect(r() * S, r() * S * 0.5, 2, 2);
  c.fillStyle = '#f4f1d8';
  c.beginPath();
  c.arc(S * 0.78, S * 0.18, S * 0.06, 0, Math.PI * 2);
  c.fill();
  let x = 0;
  while (x < S) {
    const w = S * (0.07 + r() * 0.09), h = S * (0.2 + r() * 0.45);
    c.fillStyle = r() < 0.5 ? '#141a33' : '#1b2344';
    c.fillRect(x, S - h, w - 3, h);
    for (let wy = S - h + 10; wy < S - 10; wy += 16) {
      for (let wx = x + 6; wx < x + w - 10; wx += 12) {
        if (r() < 0.42) {
          c.fillStyle = r() < 0.8 ? '#ffd27a' : '#9ad7ff';
          c.fillRect(wx, wy, 6, 8);
        }
      }
    }
    x += w;
  }
}

function lineArt(c: Ctx) {
  c.fillStyle = '#f3ede2';
  c.fillRect(0, 0, S, S);
  c.fillStyle = '#c8714a';
  c.beginPath();
  c.arc(S * 0.62, S * 0.38, S * 0.16, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#9fb3a0';
  c.beginPath();
  c.arc(S * 0.34, S * 0.66, S * 0.1, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#1d1d1d';
  c.lineWidth = 5;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(S * 0.15, S * 0.8);
  c.bezierCurveTo(S * 0.2, S * 0.2, S * 0.5, S * 0.9, S * 0.55, S * 0.3);
  c.bezierCurveTo(S * 0.6, S * 0.05, S * 0.9, S * 0.4, S * 0.75, S * 0.65);
  c.bezierCurveTo(S * 0.62, S * 0.88, S * 0.4, S * 0.5, S * 0.86, S * 0.86);
  c.stroke();
}

function mosaic(c: Ctx, r: () => number) {
  const n = 8, d = S / n;
  const cols = ['#7c2d12', '#b45309', '#d97706', '#f59e0b', '#a16207', '#65a30d', '#3f6212', '#92400e'];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = i * d, y = j * d, k = Math.min(cols.length - 1, Math.floor((i + j) / 2 + r() * 2) % cols.length);
      c.fillStyle = cols[k];
      c.beginPath();
      if ((i + j) % 2) {
        c.moveTo(x, y);
        c.lineTo(x + d, y);
        c.lineTo(x, y + d);
      } else {
        c.moveTo(x + d, y);
        c.lineTo(x + d, y + d);
        c.lineTo(x, y);
      }
      c.fill();
      c.fillStyle = cols[(k + 3) % cols.length];
      c.beginPath();
      if ((i + j) % 2) {
        c.moveTo(x + d, y);
        c.lineTo(x + d, y + d);
        c.lineTo(x, y + d);
      } else {
        c.moveTo(x, y);
        c.lineTo(x, y + d);
        c.lineTo(x + d, y + d);
      }
      c.fill();
    }
  }
}

/** The atlas of the 8 works (one canvas, drawn once). */
export function createArtAtlas(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = CELL * ART_COLS;
  cv.height = CELL * ART_ROWS;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  const works: ((c: Ctx, r: () => number) => void)[] = [sunset, bauhaus, colorField, botanical, sea, city, lineArt, mosaic];
  works.forEach((draw, i) => {
    ctx.save();
    ctx.translate((i % ART_COLS) * CELL, Math.floor(i / ART_COLS) * CELL);
    ctx.beginPath();
    ctx.rect(0, 0, CELL, CELL);
    ctx.clip();
    draw(ctx, rng(1000 + i * 7919));
    ctx.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

/** What a switched-on TV shows while a video plays on the phone-size player (the overlay). */
export function createTvScreenTexture(): THREE.CanvasTexture {
  const W = 512, H = 288;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  if (!c) throw new Error('2D canvas unavailable');
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0f172a');
  g.addColorStop(1, '#312e81');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#ef4444';
  if (typeof c.roundRect === 'function') {
    c.beginPath();
    c.roundRect(W / 2 - 62, H / 2 - 70, 124, 86, 22);
    c.fill();
  } else c.fillRect(W / 2 - 62, H / 2 - 70, 124, 86);
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.moveTo(W / 2 - 18, H / 2 - 50);
  c.lineTo(W / 2 + 26, H / 2 - 27);
  c.lineTo(W / 2 - 18, H / 2 - 4);
  c.fill();
  c.textAlign = 'center';
  c.font = 'bold 34px sans-serif';
  c.fillText('YouTube', W / 2, H / 2 + 62);
  c.font = 'bold 18px sans-serif';
  c.fillStyle = '#a5b4fc';
  c.fillText('TENZA TV', W / 2, 30);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
