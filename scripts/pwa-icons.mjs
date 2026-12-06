// Maskable icons for the PWA, from public/icons/icon-512.png, in plain Node (no package):
//
//   node scripts/pwa-icons.mjs
//
// writes public/icons/icon-maskable-512.png and icon-maskable-192.png: the
// logo shrunk to fit inside the safe zone (the centre circle of 80 % of the
// side: a square of 0.8 / √2 ≈ 56 % of the side), on solid #000 to the edges,
// no transparent pixel. The PNG files it makes are committed.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICONS = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/icons');

// --- PNG reading (8-bit grey / RGB / RGBA / grey+alpha / palette, not interlaced) ---------------
function readPng(file) {
  const b = fs.readFileSync(file);
  let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), kind = b.toString('ascii', p + 4, p + 8), data = b.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'PLTE') palette = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    p += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error(`${file}: only 8-bit, non-interlaced PNG`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(w * h * 4), line = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? line[i - ch] : 0, up = prev[i], c = i >= ch ? prev[i - ch] : 0;
      const pr = f === 4 ? (() => { const q = a + up - c, pa = Math.abs(q - a), pb = Math.abs(q - up), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? up : c; })() : 0;
      line[i] = (src[i] + (f === 1 ? a : f === 2 ? up : f === 3 ? (a + up) >> 1 : f === 4 ? pr : 0)) & 255;
    }
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (type === 6) line.copy(out, o, x * 4, x * 4 + 4);
      else if (type === 2) { line.copy(out, o, x * 3, x * 3 + 3); out[o + 3] = 255; }
      else if (type === 0) { out[o] = out[o + 1] = out[o + 2] = line[x]; out[o + 3] = 255; }
      else if (type === 4) { out[o] = out[o + 1] = out[o + 2] = line[x * 2]; out[o + 3] = line[x * 2 + 1]; }
      else { const k = line[x]; out[o] = palette[k * 3]; out[o + 1] = palette[k * 3 + 1]; out[o + 2] = palette[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
    }
    line.copy(prev);
  }
  return { w, h, rgba: out };
}

// --- PNG writing (8-bit RGB: no alpha at all) -----------------------------------------------------
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const v of buf) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(kind, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function writePngRgb(file, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

// --- Box-filtered resize onto a black square ----------------------------------------------------------
function maskable(src, size) {
  const out = Buffer.alloc(size * size * 3); // black
  const inner = Math.floor(size * 0.8 / Math.SQRT2); // inside the 80 % safe circle
  const off = Math.floor((size - inner) / 2), k = src.w / inner;
  for (let y = 0; y < inner; y++) for (let x = 0; x < inner; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = Math.floor(y * k); sy < Math.min(src.h, Math.ceil((y + 1) * k)); sy++)
      for (let sx = Math.floor(x * k); sx < Math.min(src.w, Math.ceil((x + 1) * k)); sx++) {
        const o = (sy * src.w + sx) * 4, a = src.rgba[o + 3] / 255; // over black
        r += src.rgba[o] * a; g += src.rgba[o + 1] * a; b += src.rgba[o + 2] * a; n++;
      }
    const o = ((y + off) * size + x + off) * 3;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return out;
}

const src = readPng(path.join(ICONS, 'icon-512.png'));
for (const size of [512, 192]) {
  writePngRgb(path.join(ICONS, `icon-maskable-${size}.png`), size, size, maskable(src, size));
  console.log(`icon-maskable-${size}.png`);
}
