// The TENZA Stores of a town: writes src/data/<town>StoreRows.ts from its
// streets and buildings (npx tsx scripts/yaounde/stores.ts [yaounde|dakar]).
// Fifty free plots beside a tarred street, spread from the centre outwards:
// clear of the buildings, the walls, the trees, the junctions, the charging
// posts and the sea.
import { readFileSync, writeFileSync } from 'node:fs';
import { YAOUNDE, YDE_BOX } from '../../src/data/yaounde';
import { DAKAR, DKR_BOX, DKR_PLATEAU } from '../../src/data/dakar';
import { Y_NET, Y_PAVED } from '../../src/data/openCity';
import { YDE_CHARGERS } from '../../src/data/yaoundeChargers';
import { AIRPORTS } from '../../src/data/airports';
import { YDE_STORE_D, YDE_STORE_W } from '../../src/data/yaoundeStoreSize';

const TOWN = process.argv[2] === 'dakar' ? 'dakar' : 'yaounde';
const city = TOWN === 'dakar' ? DAKAR : YAOUNDE, YDE = city.origin, YDE_BOX_ = TOWN === 'dakar' ? DKR_BOX : YDE_BOX;
// (where they start from: the Poste Centrale, the Place de l'Indépendance)
const MID = TOWN === 'dakar' ? DKR_PLATEAU : YDE;
const CHARGERS = TOWN === 'dakar' ? [] : YDE_CHARGERS;
const DIR = `public/worlds/${TOWN}/`;
const buf = (f: string) => { const b = readFileSync(DIR + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
await city.load(async (f) => buf(f));
const st = city.streets()!, f = city.file()!;
const ydeNearestStreet = (x: number, z: number, r: number) => city.nearestStreet(x, z, r);
const ydeStreetName = (e: number) => city.streetName(e);
const yaoundeGroundHeight = (x: number, z: number) => city.groundHeight(x, z);

/** Is anything solid within `m` of (x, z)? */
const packs = new Map<string, DataView>();
function blocked(x: number, z: number, m: number): boolean {
  const gx = (x - YDE.x - YDE_BOX_.x0) / f.tile, gz = (z - YDE.z - YDE_BOX_.z0) / f.tile;
  for (const tx of new Set([Math.floor(gx - 0.1), Math.floor(gx + 0.1)])) for (const tz of new Set([Math.floor(gz - 0.1), Math.floor(gz + 0.1)])) {
    const id = `${Math.floor(tx / f.pack)}_${Math.floor(tz / f.pack)}`;
    if (!f.packs.includes(id)) continue;
    if (!packs.has(id)) packs.set(id, new DataView(buf(`b${id}.bin`)));
    const v = packs.get(id)!, i = (tx % 4) + (tz % 4) * 4, u = (k: number) => v.getUint32(i * 28 + k * 4, true);
    const ox = YDE.x + YDE_BOX_.x0 + f.tile * (tx + 0.5), oz = YDE.z + YDE_BOX_.z0 + f.tile * (tz + 0.5);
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

const COUNT = 50;
type Row = { x: number; y: number; z: number; facing: number; street: string };
const cands: (Row & { rank: number })[] = [];
const air = AIRPORTS[TOWN].door;
for (let e = 0; e < st.count; e++) {
  if (!(st.fl[e] & Y_PAVED) || !(st.fl[e] & Y_NET) || st.k[e] < 2 || st.k[e] > 5 || st.len[e] < 40) continue;
  const i = (st.from[e] + st.from[e + 1] - 2) >> 1;
  const ax = st.px[i], az = st.pz[i], bx = st.px[i + 1], bz = st.pz[i + 1], l = Math.hypot(bx - ax, bz - az);
  if (l < 4) continue;
  const mx = (ax + bx) / 2, mz = (az + bz) / 2, dx = (bx - ax) / l, dz = (bz - az) / l;
  if (Math.min(Math.hypot(st.jx[st.a[e]] - mx, st.jz[st.a[e]] - mz), Math.hypot(st.jx[st.b[e]] - mx, st.jz[st.b[e]] - mz)) < 16) continue;
  for (const side of [1, -1]) {
    // (the middle of the shop: a pavement's width and its forecourt off the street)
    const off = st.half[e] + 2 + YDE_STORE_D / 2;
    const x = mx - dz * off * side, z = mz + dx * off * side;
    // (+z of the shop: towards the street)
    cands.push({ x, z, y: 0, facing: Math.atan2(dz * side, -dx * side), street: ydeStreetName(e), rank: Math.hypot(x - MID.x, z - MID.z) });
  }
}
/** The plot is free: its whole ground and the forecourt, off every street, on land flat enough. */
function free(c: Row): number | null {
  const s = Math.sin(c.facing), k = Math.cos(c.facing), ys: number[] = [];
  for (let u = -YDE_STORE_W / 2 - 0.5; u <= YDE_STORE_W / 2 + 0.5; u += 1.5) for (let v = -YDE_STORE_D / 2 - 0.5; v <= YDE_STORE_D / 2 + 1.5; v += 1.5) {
    const x = c.x + u * k + v * s, z = c.z - u * s + v * k;
    if (blocked(x, z, 1) || city.seaAt(x, z)) return null;
    const near = ydeNearestStreet(x, z, 25);
    if (near && near.d < st.half[near.e] + 0.6) return null;
    ys.push(yaoundeGroundHeight(x, z));
  }
  return Math.max(...ys) - Math.min(...ys) > 0.7 ? null : Math.max(...ys);
}
const out: Row[] = [];
// (denser in the centre: first 320 m apart, then 650 m further out)
cands.sort((a, b) => a.rank - b.rank);
for (const [reach, gap] of [[2000, 320], [4500, 650], [9000, 900]]) {
  for (const c of cands) {
    if (out.length >= COUNT) break;
    if (c.rank > reach || out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < gap)) continue;
    if (Math.hypot(c.x - air.x, c.z - air.z) < 120 || CHARGERS.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 30)) continue;
    const y = free(c);
    if (y === null) continue;
    out.push({ ...c, y });
  }
}
const r = (v: number, n = 100) => Math.round(v * n) / n;
const lines = out.map((o) => `  [${r(o.x)}, ${r(o.y)}, ${r(o.z)}, ${r(o.facing, 1000)}, ${JSON.stringify(o.street)}],`);
const NAME = TOWN === 'dakar' ? 'DKR' : 'YDE';
writeFileSync(`src/data/${TOWN}StoreRows.ts`, `// Written by scripts/yaounde/stores.ts${TOWN === 'dakar' ? ' dakar' : ''}: do not edit by hand.
export const ${NAME}_STORE_ROWS: [x: number, y: number, z: number, facing: number, street: string][] = [
${lines.join('\n')}
];
`);
console.log(out.length, 'stores, furthest', Math.round(Math.max(...out.map((o) => Math.hypot(o.x - MID.x, o.z - MID.z)))), 'm');
