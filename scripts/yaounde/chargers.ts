// The charging posts of Yaoundé: writes src/data/yaoundeChargers.ts from the
// town's own streets and buildings (npx tsx scripts/yaounde/chargers.ts). One
// by each place everyone knows, then about one every 1.5 km, beside a tarred
// street, clear of the buildings, the walls, the trees and the junctions.
import { readFileSync, writeFileSync } from 'node:fs';
import { YDE, YDE_BOX, YDE_PLACES, Y_NET, Y_PAVED, loadYaounde, ydeFile, ydeNearestStreet, ydeStreetName, ydeStreets, yaoundeGroundHeight } from '../../src/data/yaounde';

const DIR = 'public/worlds/yaounde/';
const buf = (f: string) => { const b = readFileSync(DIR + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
await loadYaounde(async (f) => buf(f));
const st = ydeStreets()!, f = ydeFile()!;

/** Is anything solid within `m` of (x, z)? */
const packs = new Map<string, DataView>();
function blocked(x: number, z: number, m: number): boolean {
  const gx = (x - YDE.x - YDE_BOX.x0) / f.tile, gz = (z - YDE.z - YDE_BOX.z0) / f.tile;
  for (const tx of new Set([Math.floor(gx - 0.1), Math.floor(gx + 0.1)])) for (const tz of new Set([Math.floor(gz - 0.1), Math.floor(gz + 0.1)])) {
    const id = `${Math.floor(tx / f.pack)}_${Math.floor(tz / f.pack)}`;
    if (!f.packs.includes(id)) continue;
    if (!packs.has(id)) packs.set(id, new DataView(buf(`b${id}.bin`)));
    const v = packs.get(id)!, i = (tx % 4) + (tz % 4) * 4, u = (k: number) => v.getUint32(i * 28 + k * 4, true);
    const ox = YDE.x + YDE_BOX.x0 + f.tile * (tx + 0.5), oz = YDE.z + YDE_BOX.z0 + f.tile * (tz + 0.5);
    const xz = (o: number): [number, number] => [ox + v.getInt16(o, true) / 20, oz + v.getInt16(o + 2, true) / 20];
    const seg = (a: [number, number], b: [number, number]) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
    };
    let at = 448 + u(0);
    for (let b = 0; b < u(1); b++) {
      const n = v.getUint8(at + 1), p = Array.from({ length: n }, (_, q) => xz(at + 4 + q * 4));
      let inside = false;
      for (let q = 0; q < n; q++) {
        const a = p[q], c = p[(q + 1) % n];
        if (seg(a, c) < m) return true;
        if ((a[1] > z) !== (c[1] > z) && x < ((c[0] - a[0]) * (z - a[1])) / (c[1] - a[1]) + a[0]) inside = !inside;
      }
      if (inside) return true;
      at += 4 + n * 4;
    }
    for (let k = 3; k < 6; k++) for (let q = 0; q < u(k); q++, at += 4) { const p = xz(at); if (Math.hypot(p[0] - x, p[1] - z) < 2) return true; }
    for (let q = 0; q < u(6); q++) {
      const n = v.getUint8(at++);
      for (let s = 0; s + 1 < n; s++) if (seg(xz(at + s * 4), xz(at + s * 4 + 4)) < 1) return true;
      at += n * 4;
    }
  }
  return false;
}

interface Post { id: string; name: string; x: number; y: number; z: number; facing: number; kw: number; street: string }
const out: Post[] = [];
function tryAt(x: number, z: number, max: number, name?: string): boolean {
  const cands: { d: number; p: Post }[] = [];
  for (let e = 0; e < st.count; e++) {
    if (!(st.fl[e] & Y_PAVED) || !(st.fl[e] & Y_NET) || st.k[e] < 1 || st.k[e] > 5 || st.len[e] < 50) continue;
    for (let i = st.from[e]; i + 1 < st.from[e + 1]; i++) {
      const ax = st.px[i], az = st.pz[i], bx = st.px[i + 1], bz = st.pz[i + 1], l = Math.hypot(bx - ax, bz - az);
      if (l < 6 || Math.hypot((ax + bx) / 2 - x, (az + bz) / 2 - z) > max) continue;
      for (const t of [0.5, 0.3, 0.7]) for (const side of [1, -1]) {
        const dx = (bx - ax) / l, dz = (bz - az) / l, mx = ax + (bx - ax) * t, mz = az + (bz - az) * t, off = st.half[e] + 0.7;
        const px = mx - dz * off * side, pz = mz + dx * off * side;
        // (away from the junctions and from the other streets)
        const ja = Math.min(Math.hypot(st.jx[st.a[e]] - mx, st.jz[st.a[e]] - mz), Math.hypot(st.jx[st.b[e]] - mx, st.jz[st.b[e]] - mz));
        if (ja < 14) continue;
        const near = ydeNearestStreet(px, pz, 30);
        if (!near || near.e !== e) continue;
        cands.push({ d: Math.hypot(px - x, pz - z), p: { id: '', name: '', x: px, z: pz, y: 0, facing: Math.atan2(dz * side, -dx * side), kw: 0, street: ydeStreetName(e) } });
      }
    }
  }
  cands.sort((a, b) => a.d - b.d);
  for (const { p } of cands.slice(0, 60)) {
    if (blocked(p.x, p.z, 0.6)) continue;
    const y = yaoundeGroundHeight(p.x, p.z);
    out.push({ ...p, id: `YDE-C${out.length + 1}`, name: name ? `Borne ${name}` : p.street ? `Borne ${p.street}` : `Borne Yaoundé ${out.length + 1}`, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, y: Math.round(y * 100) / 100, facing: Math.round(p.facing * 1000) / 1000, kw: name ? 150 : 50 });
    return true;
  }
  return false;
}
for (const p of YDE_PLACES) tryAt(p.x, p.z, 350, p.name);
for (let gz = YDE_BOX.z0 + 500; gz < YDE_BOX.z1; gz += 1500) {
  for (let gx = YDE_BOX.x0 + 500; gx < YDE_BOX.x1; gx += 1500) {
    const x = YDE.x + gx, z = YDE.z + gz;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 1000)) continue;
    tryAt(x, z, 700);
  }
}
const lines = out.map((o) => `  [${JSON.stringify(o.name)}, ${o.x}, ${o.y}, ${o.z}, ${o.facing}, ${o.kw}, ${JSON.stringify(o.street)}],`);
writeFileSync('src/data/yaoundeChargers.ts', `// The charging posts of Yaoundé. Written by scripts/yaounde/chargers.ts from the
// town's streets and buildings: do not edit by hand. Known without the town's
// files (their height too): the posts are built with those of TENZA City.
import type { ChargingStationDef } from './stations';

type Row = [name: string, x: number, y: number, z: number, facing: number, kw: number, street: string];
const ROWS: Row[] = [
${lines.join('\n')}
];
export const YDE_CHARGERS: (ChargingStationDef & { y: number })[] = ROWS.map(([name, x, y, z, facing, maxKw, street], i) => ({
  id: \`YDE-C\${i + 1}\`, name, x, y, z, type: 'curb', maxKw, facing, street: street || 'Yaoundé',
}));
`);
console.log(out.length, 'posts', out.slice(0, 16));
