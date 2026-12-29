// Charging posts outside the city: the kerbside posts of the Quartier des
// Cèdres (along its boulevard and its avenues) and of Les Érables (its avenue
// and its streets), the posts of the Route du Mont Givré (one in each wash
// lay-by, two on the summit's plateau). Posts like the city's (data/
// curbChargers.ts): a slim post on the pavement, its front towards the road,
// the rider stops in the lane beside it. Each one is clear of the lamps, the
// trees, the drives, the junctions and what stands there.
import type { ChargingStationDef } from './stations';
import { RES, RES_JUNCTIONS, RES_LAMPS, RES_STREETS, onResStore, onResWash, type ResStreet } from './residential';
import { LOT_W, RES_HOMES, RES_TREES, homeToLocal } from './residentialLots';
import { ERABLES, ER_JUNCTIONS, STREETS as ER_STREETS, type Street } from './erables';
import { BENCHES, FACING_DIR, HOUSES, PLACES, erablesLamps, erablesTrees, garageRect, inBuilding } from './erablesLots';
import { YDE_CHARGERS } from './yaoundeChargers';
import { MT_FLANK, MT_PLATEAU, MT_PTS, WASH_STATIONS, mtFrame } from './mountain';

/** How far from the centre line a post stands: past the kerb, on the pavement. */
const POST_OUT = 0.6;
type Rect = { x0: number; x1: number; z0: number; z1: number };
const near = (pts: { x: number; z: number }[], x: number, z: number, r: number) => pts.some((p) => Math.hypot(p.x - x, p.z - z) < r);
const inR = (r: Rect, x: number, z: number, m: number) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;

/**
 * A post on a straight street (local frame): `t` along it (x or z), on `side`
 * (±1) of it; moved along by a few metres until `clear` (null: no room near).
 */
function streetPost(st: { a: { x: number; z: number }; b: { x: number; z: number }; half: number }, t: number, side: 1 | -1, clear: (x: number, z: number) => boolean) {
  const alongX = st.a.z === st.b.z;
  const lo = alongX ? Math.min(st.a.x, st.b.x) : Math.min(st.a.z, st.b.z), hi = alongX ? Math.max(st.a.x, st.b.x) : Math.max(st.a.z, st.b.z);
  const o = st.half + POST_OUT;
  for (const shift of [0, 7, -7, 14, -14, 21, -21, 28, -28, 35, -35]) {
    const tt = t + shift;
    if (tt < lo + 25 || tt > hi - 25) continue;
    const x = alongX ? tt : st.a.x + side * o, z = alongX ? st.a.z + side * o : tt;
    // (its front to the road)
    const facing = alongX ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2;
    if (clear(x, z)) return { x, z, facing };
  }
  return null;
}

// --- Quartier des Cèdres ------------------------------------------------------------------------
const resDrives = RES_HOMES.map((h) => h.drive);
const resSigns = RES_HOMES.filter((h) => h.forSale).map((h) => homeToLocal(h, h.garageX > 0 ? -LOT_W / 2 + 7 : LOT_W / 2 - 7, h.d / 2 + 8.6));
const resClear = (x: number, z: number) =>
  !near(RES_LAMPS, x, z, 3) && !near(RES_TREES, x, z, 2.5) && !resDrives.some((d) => inR(d, x, z, 3.6)) && !near(resSigns, x, z, 2.5) && !onResStore(x, z, 4) && !onResWash(x, z, 4)
  && !RES_JUNCTIONS.some((j) => Math.abs(j.x - x) < j.box + 22 && Math.abs(j.z - z) < j.box + 22);

function cedres(): ChargingStationDef[] {
  const out: ChargingStationDef[] = [];
  const add = (st: ResStreet, t: number, side: 1 | -1, fast: boolean) => {
    const p = streetPost(st, t, side, resClear);
    if (p) out.push({ id: `RES-C${out.length + 1}`, name: `Borne ${st.name}`, x: p.x + RES.x, z: p.z + RES.z, type: 'curb', maxKw: fast ? 150 : 50, facing: p.facing, street: st.name });
  };
  const blvd = RES_STREETS.find((s) => s.main)!;
  // the boulevard: every 700 m or so, one side then the other (fast ones)
  [-350, -1250, -2400, -3600, -4750].forEach((z, i) => add(blvd, z, i % 2 ? 1 : -1, true));
  // the avenues: a post each side of the boulevard
  for (const st of RES_STREETS.filter((s) => s.avenue)) {
    add(st, -420, 1, false);
    add(st, 420, -1, false);
  }
  return out;
}

// --- Les Érables ------------------------------------------------------------------------------------
const erLamps = erablesLamps(), erTrees = erablesTrees();
const erDrives: Rect[] = HOUSES.map((h) => {
  const g = garageRect(h), f = FACING_DIR[h.facing];
  const xs = [g.x0, g.x1, g.x0 + f.x * 14, g.x1 + f.x * 14], zs = [g.z0, g.z1, g.z0 + f.z * 14, g.z1 + f.z * 14];
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
});
/** The paths from the street to the school's and the church's doors (in line with their middle). */
const erPaths = PLACES.filter((p) => p.building).map((p) => ({ a: p.area, cx: (p.building!.x0 + p.building!.x1) / 2, cz: (p.building!.z0 + p.building!.z1) / 2 }));
const onPath = (x: number, z: number) => erPaths.some((p) => inR(p.a, x, z, 10) && (Math.abs(x - p.cx) < 8 || Math.abs(z - p.cz) < 8));
const erClear = (x: number, z: number) =>
  !onPath(x, z) &&
  !near(erLamps, x, z, 3) && !near(erTrees, x, z, 2.5) && !erDrives.some((d) => inR(d, x, z, 2)) && !near(BENCHES, x, z, 3) && !inBuilding(x, z, 1.5)
  && !ER_JUNCTIONS.some((j) => Math.hypot(j.x - x, j.z - z) < 24);

function erables(): ChargingStationDef[] {
  const out: ChargingStationDef[] = [];
  const st = (id: string) => ER_STREETS.find((s) => s.id === id) as Street;
  const add = (s: Street, t: number, side: 1 | -1, fast: boolean) => {
    const p = streetPost(s, t, side, erClear);
    if (p) out.push({ id: `ER-C${out.length + 1}`, name: `Borne ${s.name}`, x: p.x + ERABLES.x, z: p.z + ERABLES.z, type: 'curb', maxKw: fast ? 150 : 22, facing: p.facing, street: s.name });
  };
  add(st('erables'), -150, 1, true);
  add(st('erables'), -45, -1, true);
  add(st('erables'), 50, 1, false);
  add(st('lilas'), -60, 1, false);
  add(st('bouleaux'), 60, -1, false);
  add(st('tilleuls'), 330, 1, false);
  add(st('peupliers'), -50, -1, false);
  return out;
}

// --- Route du Mont Givré ------------------------------------------------------------------------------
function mountain(): ChargingStationDef[] {
  const out: ChargingStationDef[] = [];
  // in each wash lay-by, before its bay, at its outer edge, its front to the road
  for (const w of WASH_STATIONS) {
    if (w.summit) continue;
    const f = mtFrame(w.s - 16), d = w.width - 1.2;
    out.push({
      id: `MT-C${out.length + 1}`, name: `Borne ${w.name.replace(/^Lavage/, 'Aire')}`, x: f.x + f.rx * d, z: f.z + f.rz * d, type: 'curb', maxKw: 150,
      facing: Math.atan2(-f.rx, -f.rz), street: 'Route du Mont Givré',
    });
  }
  // two on the summit's plateau, away from the chalet, the viewpoint, the sign, the stand, the wash and the road coming up
  const u = MT_FLANK.u, n = MT_FLANK.n, P = MT_PLATEAU;
  const at = (a: number, b: number) => ({ x: P.x + u.x * a + n.x * b, z: P.z + u.z * a + n.z * b });
  const busy = [at(24, -22), at(40, 0), at(18, 14), at(10, 24), at(-6, -24)];
  const prev = MT_PTS[MT_PTS.length - 6];
  const inA = Math.atan2(prev.z - P.z, prev.x - P.x);
  const spots: { x: number; z: number; a: number; score: number }[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, x = P.x + Math.cos(a) * 34, z = P.z + Math.sin(a) * 34;
    const off = Math.abs(Math.atan2(Math.sin(a - inA), Math.cos(a - inA)));
    if (off < 0.6) continue;
    spots.push({ x, z, a, score: Math.min(...busy.map((b) => Math.hypot(b.x - x, b.z - z))) });
  }
  spots.sort((p, q) => q.score - p.score);
  const first = spots[0], second = spots.find((s) => Math.hypot(s.x - first.x, s.z - first.z) > 6 && Math.hypot(s.x - first.x, s.z - first.z) < 14) ?? spots[1];
  for (const s of [first, second]) {
    out.push({ id: `MT-C${out.length + 1}`, name: 'Borne du Sommet', x: s.x, z: s.z, type: 'curb', maxKw: 150, facing: Math.atan2(P.x - s.x, P.z - s.z), street: 'Mont Givré' });
  }
  return out;
}

export const RES_CHARGERS: ChargingStationDef[] = cedres();
export const ER_CHARGERS: ChargingStationDef[] = erables();
export const MT_CHARGERS: ChargingStationDef[] = mountain();
/** Every post outside the city (Cèdres, Érables, Mont Givré). */
export const DISTRICT_CHARGERS: ChargingStationDef[] = [...RES_CHARGERS, ...ER_CHARGERS, ...MT_CHARGERS, ...YDE_CHARGERS];
