// Checks the route planner (GPS, autopilot) on many trips: in town, out by
// the east gate and the cloverleaf, along the A1, into the rest areas, down to
// Les Érables and through its streets, and back (npm test).
import assert from 'node:assert/strict';
import {
  arrivalPointFor, endPose, isOnHighwayCarriageway, joinPaths, nextHighwayExit, pickRoamTarget, planFree, planHighwayEntry, planRoute, highwayOffset,
  type LanePath, type P, type Pose,
} from '../src/game/engine/RoutePlanner';
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF, blockCenterOf, distToRoadAxis, getGroundHeight, isInsideWorld, isParkBlock, isPlazaBlock } from '../src/data/world';
import { CHARGING_STATIONS, STATION_INTERACT_RADIUS } from '../src/data/stations';
import { RES, RES_EDGES, insideResidential, onResStreet, resWorld } from '../src/data/residential';
import { HW_HALF_WIDTH, HW_KM0, HW_LANE_OFFSETS, HW_LENGTH, HW_START, REST, REST_AREAS, UT, UTURNS, UT_PATH, hwHeight, hwPoint, hwFrame, hwProject, onOuterRoad, restPoint } from '../src/data/highway';
import { ERABLES, ER_EDGES, ER_KERB, erWorld, insideErables, onStreet } from '../src/data/erables';
import { HOUSES, inBuilding } from '../src/data/erablesLots';
import { NET_LINKS, NET_NODES, linksFrom, nearestOnNet } from '../src/game/engine/OuterNet';

let seed = Number(process.env.PLANNER_SEED || 12345);
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

function inBuildingLot(p: P): boolean {
  if (Math.max(Math.abs(p.x), Math.abs(p.z)) > CITY_HALF) return false;
  if (distToRoadAxis(p.x) <= ROAD_HALF || distToRoadAxis(p.z) <= ROAD_HALF) return false;
  const bx = blockCenterOf(p.x), bz = blockCenterOf(p.z);
  if (isParkBlock(bx, bz) || isPlazaBlock(bx, bz)) return false;
  return Math.abs(p.x - bx) < 13.5 && Math.abs(p.z - bz) < 13.5;
}
const kinkAt = (pts: P[], i: number) => {
  const h1 = Math.atan2(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z), h2 = Math.atan2(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
  return Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
};

/** Problems found on a path (empty = valid). */
function check(path: LanePath, label: string): string[] {
  const errs: string[] = [];
  const pts = path.pts;
  if (pts.length < 2) return [`${label}: path too short`];
  assert.equal(path.kind.length, pts.length);
  assert.equal(path.vmax.length, pts.length);
  let y = getGroundHeight(pts[0].x, pts[0].z);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i], k = path.kind[i];
    const d = Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    if (d > 10.5) errs.push(`${label}: gap ${d.toFixed(1)} m at ${i} (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    if (inBuildingLot(p)) errs.push(`${label}: through a building at (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    if (!isInsideWorld(p.x, p.z)) errs.push(`${label}: outside the world at (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    const city = Math.max(Math.abs(p.x), Math.abs(p.z)) <= CITY_HALF + ROAD_HALF + 14;
    if (!city && k !== 'offroad' && k !== 'uturn') {
      // outside the city a route stays on the paved roads (the streets, in Les Érables) and off the houses
      if (insideErables(p.x, p.z)) {
        const lx = p.x - ERABLES.x, lz = p.z - ERABLES.z;
        if (!onStreet(lx, lz, 0.3)) errs.push(`${label}: off the street in Les Érables at (${lx.toFixed(1)},${lz.toFixed(1)}) ${k}`);
        if (inBuilding(lx, lz)) errs.push(`${label}: through a house at (${lx.toFixed(1)},${lz.toFixed(1)})`);
      } else if (insideResidential(p.x, p.z)) {
        if (!onResStreet(p.x - RES.x, p.z - RES.z, 0.3)) errs.push(`${label}: off the street in the district at (${(p.x - RES.x).toFixed(1)},${(p.z - RES.z).toFixed(1)}) ${k}`);
      } else if (!onOuterRoad(p.x, p.z)) errs.push(`${label}: off the road at (${p.x.toFixed(0)},${p.z.toFixed(0)}) ${k}`);
    }
    // never a step in the ground along the way (the bridge is reached by its ramp, the kerbs are not climbed)
    const g = getGroundHeight(p.x, p.z, y);
    if (!city && k !== 'offroad' && Math.abs(g - y) > 0.12 + d * 0.08) errs.push(`${label}: step of ${(g - y).toFixed(2)} m at (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    y = g;
    if (k === 'highway' && i < pts.length - 1 && kinkAt(pts, i) > 0.09) errs.push(`${label}: kink on the highway at (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
    if ((k === 'ramp' || k === 'lane') && !city && i < pts.length - 1 && kinkAt(pts, i) > 0.5) errs.push(`${label}: kink ${kinkAt(pts, i).toFixed(2)} on a ${k} at (${p.x.toFixed(0)},${p.z.toFixed(0)})`);
  }
  for (const st of path.stops) if (st.index < 0 || st.index >= pts.length) errs.push(`${label}: stop out of range`);
  for (const t of path.turns) if (t.index < 0 || t.index >= pts.length) errs.push(`${label}: turn out of range`);
  if (path.dest && path.vmax[pts.length - 1] !== 0) errs.push(`${label}: no stop at the destination`);
  return errs;
}
const ok = (path: LanePath | null, label: string): LanePath => {
  assert.ok(path, `${label}: no route`);
  const errs = check(path, label);
  assert.equal(errs.length, 0, errs.slice(0, 4).join('\n'));
  return path;
};
const E = (x: number, z: number): P => erWorld(x, z);
const erLocalDbg = (p: P) => ({ x: Math.round(p.x - ERABLES.x), z: Math.round(p.z - ERABLES.z) });
const cityPose = (): Pose => {
  const c = (Math.floor(rnd() * 19) - 9) * BLOCK_SIZE, a = (Math.floor(rnd() * 18) - 9) * BLOCK_SIZE + 30;
  return rnd() < 0.5 ? { x: a, z: c + 7, heading: Math.PI / 2 } : { x: c - 7, z: a, heading: 0 };
};
const hwPose = (s: number, side: 1 | -1, lane = 1): Pose => ({ ...hwPoint(s, side * HW_LANE_OFFSETS[lane]), heading: hwFrame(s).h + (side > 0 ? 0 : Math.PI) });
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.z - b.z);

console.log('Planificateur');

test('en ville : 300 trajets au hasard, sans traverser d’immeuble, de longueur raisonnable', () => {
  for (let i = 0; i < 300; i++) {
    const from = cityPose(), to = { x: (rnd() - 0.5) * 1100, z: (rnd() - 0.5) * 1100 };
    const path = ok(planRoute(from, to), `city trip ${i}`);
    const man = Math.abs(from.x - to.x) + Math.abs(from.z - to.z);
    assert.ok(path.length < man * 1.7 + 320, `city trip ${i}: ${path.length.toFixed(0)} m for ${man.toFixed(0)}`);
    assert.equal(path.highwaySide, 0);
    assert.ok(dist(endPose(path), arrivalPointFor(to.x, to.z)) < 40, `city trip ${i}: ends near its arrival point`);
  }
});

test('le réseau hors de la ville : voies raccordées sans cassure, aucune impasse', () => {
  const into = new Map<number, number>();
  for (const l of NET_LINKS) into.set(l.to, (into.get(l.to) ?? 0) + 1);
  let dead = 0, source = 0;
  NET_NODES.forEach((_, n) => {
    if (!linksFrom(n).length) dead++;
    if (!into.get(n)) source++;
  });
  assert.equal(dead, 1, 'only the way into the city ends');
  assert.equal(source, 1, 'only the way out of the city starts');
  for (const l of NET_LINKS) {
    for (let i = 1; i + 1 < l.pts.length; i++) assert.ok(kinkAt(l.pts, i) < 0.3, `link ${l.name ?? l.kind} #${l.id}: kink`);
    for (const n of linksFrom(l.to)) {
      const a = l.pts[l.pts.length - 2], b = l.pts[l.pts.length - 1], c = n.pts[1];
      assert.ok(kinkAt([a, b, c], 1) < 0.2, `links ${l.id} → ${n.id}: not tangent`);
    }
  }
});

let toErables: LanePath;
test('de la ville aux Érables : porte est, bretelle directe, 15 km d’autoroute, bretelle courbe, rues du quartier', () => {
  const h = HOUSES[20];
  toErables = ok(planRoute({ x: 7, z: -30, heading: Math.PI }, E(h.x, h.z)), 'city → Les Érables');
  assert.ok(toErables.length > 16000 && toErables.length < 18200, `length ${toErables.length.toFixed(0)}`);
  const kinds = new Set(toErables.kind);
  for (const k of ['lane', 'ramp', 'highway', 'turn']) assert.ok(kinds.has(k as never), `kind ${k}`);
  // on the carriageway to Les Érables all the way, never on the other one
  let hw = 0;
  toErables.pts.forEach((p, i) => {
    if (toErables.kind[i] !== 'highway') return;
    hw++;
    const o = highwayOffset(p.x, p.z);
    assert.ok(o.off > 1.5 && o.off < HW_HALF_WIDTH, `offset ${o.off.toFixed(1)} at s ${o.s.toFixed(0)}`);
  });
  assert.ok(hw > 4500);
  const end = endPose(toErables);
  assert.ok(insideErables(end.x, end.z) && dist(end, E(h.x, h.z)) < 30, 'ends in front of the house');
  assert.ok(toErables.stops.some((s) => s.sign && insideErables(s.ix, s.iz)), 'a STOP sign of Les Érables on the way');
  assert.equal(toErables.highwaySide, 1);
});

test('des Érables à la ville : bretelle, chaussée vers la ville, boucle, pont au-dessus de l’autoroute, porte est', () => {
  const path = ok(planRoute({ ...E(-2.75, -120), heading: Math.PI }, { x: -150, z: 210 }), 'Les Érables → city');
  assert.ok(path.length > 16500 && path.length < 18800, `length ${path.length.toFixed(0)}`);
  let y = 0, top = 0;
  path.pts.forEach((p, i) => {
    y = getGroundHeight(p.x, p.z, y);
    top = Math.max(top, y);
    if (path.kind[i] === 'highway') assert.ok(highwayOffset(p.x, p.z).off < -1.5);
  });
  assert.ok(top > 6, 'over the bridge');
  assert.equal(path.highwaySide, 0);
  assert.ok(dist(endPose(path), arrivalPointFor(-150, 210)) < 1.5);
});

test('aires de repos : toutes atteintes, arrivée devant le kiosque à portée des bornes ; on en repart', () => {
  for (const r of REST_AREAS) {
    const st = CHARGING_STATIONS.find((c) => c.type === 'highway' && Math.hypot(c.x - restPoint(r, 0, REST.stationW).x, c.z - restPoint(r, 0, REST.stationW).z) < 1)!;
    assert.ok(st, `station of ${r.id}`);
    const s0 = Math.min(HW_LENGTH - 110, r.s - r.side * 1500), far = Math.abs(s0 - r.s);
    const from = hwPose(s0, r.side);
    const path = ok(planRoute(from, st, { speed: 28 }), `→ ${r.id}`);
    assert.ok(path.length > far - 60 && path.length < far + 200, `${r.id}: ${path.length.toFixed(0)} m for ${far}`);
    const end = endPose(path);
    assert.ok(dist(end, st) < STATION_INTERACT_RADIUS, `${r.id}: ${dist(end, st).toFixed(1)} m from its station`);
    assert.ok(path.kind.includes('rest'));
    const back = ok(planRoute({ x: end.x, z: end.z, heading: end.heading }, hwPoint(r.s + r.side * 1200, r.side * 8.7)), `${r.id} → highway`);
    assert.ok(back.length < 1500, `${r.id}: leaving, ${back.length.toFixed(0)} m`);
  }
});

test('autoroute : voie choisie (gauche / droite), sortie toujours prise par la voie de droite', () => {
  for (const lane of ['left', 'right'] as const) {
    const path = ok(planRoute(hwPose(3000, 1), hwPoint(9000, 8.7), { highwayLane: lane, speed: 30 }), `lane ${lane}`);
    const mid = path.pts[Math.floor(path.pts.length / 2)];
    assert.ok(Math.abs(highwayOffset(mid.x, mid.z).off - HW_LANE_OFFSETS[lane === 'left' ? 0 : 1]) < 0.2, `rides the ${lane} lane`);
  }
  const out = ok(planRoute(hwPose(4000, -1, 0), { x: 0, z: 0 }, { highwayLane: 'left', speed: 30 }), 'left lane → city');
  const i = out.kind.indexOf('ramp');
  assert.ok(Math.abs(highwayOffset(out.pts[i - 1].x, out.pts[i - 1].z).off + HW_LANE_OFFSETS[1]) < 0.6, 'in the right lane before the loop');
});

test('demi-tour du km 10 : vers la ville depuis la chaussée des Érables, par la sortie, la boucle et le pont', () => {
  for (const lane of ['left', 'right'] as const) {
    const path = ok(planRoute(hwPose(8200, 1, lane === 'left' ? 0 : 1), { x: -150, z: 210 }, { highwayLane: lane, speed: 30 }), `km 7.7 (${lane}) → city`);
    // (not to the end of the A1 and back, 32 km: 2 km on, the loop, 10 km back and into town)
    assert.ok(path.length < 16000, `length ${path.length.toFixed(0)}`);
    // along the loop (its right lane), over its bridge
    let near = 0, top = 0, y = hwHeight(8200);
    for (const p of path.pts) {
      if (UT_PATH.pts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < UT.half)) near++;
      y = getGroundHeight(p.x, p.z, y);
      const h = hwProject(p.x, p.z, true)!;
      if (Math.abs(h.s - UT.s) < 4 && Math.abs(h.off) < 14) top = Math.max(top, y - hwHeight(h.s));
    }
    assert.ok(near > 300, `${near} points on the U-turn`);
    assert.ok(top > UT.lift - 0.3, `over the bridge (${top.toFixed(1)} m)`);
    // into the right lane before the exit
    const i = path.pts.findIndex((p) => hwProject(p.x, p.z, true)!.s > UT.s - 540);
    assert.ok(Math.abs(highwayOffset(path.pts[i].x, path.pts[i].z).off - HW_LANE_OFFSETS[1]) < 1.5, 'right lane at the exit');
  }
  // past it, or going the other way: not taken
  const far = ok(planRoute(hwPose(UT.s + 800, 1), { x: -150, z: 210 }, { speed: 30 }), 'past km 10 → city');
  assert.ok(!far.pts.some((p) => Math.hypot(p.x - UT_PATH.pts[300].x, p.z - UT_PATH.pts[300].z) < 3));
  const along = ok(planRoute(hwPose(8200, 1), hwPoint(12500, 8.7), { speed: 30 }), 'on to km 12');
  assert.ok(!along.pts.some((p) => Math.hypot(p.x - UT_PATH.pts[300].x, p.z - UT_PATH.pts[300].z) < 3));
});

test('demi-tours du km 10 dans l’autre sens : vers Les Érables depuis la chaussée de la ville, vers les Cèdres depuis celle de l’A1 Nord', () => {
  const ute = UTURNS.find((u) => u.id === 'UTE')!, utc = UTURNS.find((u) => u.id === 'UTC')!;
  const round = (path: LanePath, u: typeof ute) => path.pts.filter((p) => u.path.pts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < UT.half)).length;
  // on the A1 towards the city at km 12.5: back to Les Érables by the loop of km 10 (not into town and back, 24 km)
  const er = ok(planRoute(hwPose(13000, -1), { x: ERABLES.x, z: ERABLES.z + 60 }, { speed: 30 }), 'km 12.5 (to the city) → Les Érables');
  assert.ok(er.length < 12000, `length ${er.length.toFixed(0)}`);
  assert.ok(round(er, ute) > 300, `${round(er, ute)} points on the U-turn to Les Érables`);
  // on the A1 Nord towards the city at its km 12.5: back to the Cèdres by its loop of km 10
  const ce = ok(planRoute(hwPose(-12000, 1), resWorld(-1400, -2500), { speed: 30 }), 'A1 Nord km 12.5 (to the city) → district');
  assert.ok(round(ce, utc) > 300, `${round(ce, utc)} points on the U-turn to the Cèdres`);
  // (2 km on, the loop, 10 km back north, into the district: not 12 km to the city and 20 back)
  assert.ok(ce.length < 22000, `length ${ce.length.toFixed(0)}`);
  // the loops of the other way are not taken
  assert.equal(round(er, UTURNS[0]), 0);
  assert.equal(round(ce, UTURNS[1]), 0);
});

test('A1 Nord : au bout, la route du quartier des Cèdres ; demi-tour par son rond-point pour la ville', () => {
  const path = ok(planRoute(hwPose(HW_START + 800, -1), { x: 30, z: 30 }), 'A1 Nord → city');
  assert.ok(path.pts.some((p) => insideResidential(p.x, p.z, -5)), 'into the district');
  assert.ok(path.length < 25500, `length ${path.length.toFixed(0)}`);
  // (northbound from km 2.5: back by the U-turn of km 10 of the A1 Nord, over its bridge)
  const far = ok(planRoute(hwPose(-2000, -1), { x: 30, z: 30 }), 'A1 Nord km 2.5 → city');
  assert.ok(far.length > 15000 && far.length < 21000, `length ${far.length.toFixed(0)}`);
  const utn = UTURNS[1];
  assert.ok(utn.s === HW_KM0 - 10_000 && utn.dir === -1);
  assert.ok(far.pts.some((p) => Math.hypot(p.x - utn.path.pts[300].x, p.z - utn.path.pts[300].z) < 4), 'round the A1 Nord loop');
  assert.ok(!far.pts.some((p) => insideResidential(p.x, p.z, -5)), 'not into the district');
  // from the city to the far end of the district, and from there to Les Érables
  const go = ok(planRoute({ x: 30, z: 30, heading: Math.PI / 2 }, resWorld(2600, -5300)), 'city → district');
  assert.ok(go.length > 24000 && go.length < 40000, `length ${go.length.toFixed(0)}`);
  assert.ok(dist(endPose(go), arrivalPointFor(resWorld(2600, -5300).x, resWorld(2600, -5300).z)) < 12);
  const er = ok(planRoute({ ...resWorld(-1400, -2500), heading: Math.PI }, { x: ERABLES.x, z: ERABLES.z + 60 }), 'district → Les Érables');
  assert.ok(er.length > 35000, `length ${er.length.toFixed(0)}`);
});

test('quartier des Cèdres : 120 trajets au hasard entre ses rues, sans quitter ses rues', () => {
  for (let i = 0; i < 120; i++) {
    const e = RES_EDGES[Math.floor(rnd() * RES_EDGES.length)], f = RES_EDGES[Math.floor(rnd() * RES_EDGES.length)];
    const a = e.pts[0], b = e.pts[1], l = Math.hypot(b.x - a.x, b.z - a.z);
    const t = 0.3 + rnd() * 0.4;
    const from = resWorld(a.x + (b.x - a.x) * t - ((b.z - a.z) / l) * e.lane, a.z + (b.z - a.z) * t + ((b.x - a.x) / l) * e.lane);
    const u = 0.3 + rnd() * 0.4;
    const to = resWorld(f.pts[0].x + (f.pts[1].x - f.pts[0].x) * u, f.pts[0].z + (f.pts[1].z - f.pts[0].z) * u);
    const path = ok(planRoute({ ...from, heading: Math.atan2(b.x - a.x, b.z - a.z) }, to), `district trip ${i}`);
    assert.ok(path.length < 16000, `district trip ${i}: ${path.length.toFixed(0)} m`);
    assert.ok(path.pts.every((p) => insideResidential(p.x, p.z, 2)), `district trip ${i}: stays in the district`);
    assert.ok(path.pts.every((p) => onResStreet(p.x - RES.x, p.z - RES.z, 0.5)), `district trip ${i}: on its streets`);
    assert.ok(dist(endPose(path), arrivalPointFor(to.x, to.z)) < 12, `district trip ${i}: ends where announced`);
  }
});

test('dans Les Érables : 150 trajets au hasard entre ses rues, sans toucher une maison ni un trottoir', () => {
  for (let i = 0; i < 150; i++) {
    const e = ER_EDGES[Math.floor(rnd() * ER_EDGES.length)], f = ER_EDGES[Math.floor(rnd() * ER_EDGES.length)];
    const a = e.pts[0], b = e.pts[1], l = Math.hypot(b.x - a.x, b.z - a.z);
    const t = 0.35 + rnd() * 0.3;
    const from = E(a.x + (b.x - a.x) * t - ((b.z - a.z) / l) * e.lane, a.z + (b.z - a.z) * t + ((b.x - a.x) / l) * e.lane);
    const q = f.pts[Math.floor(f.pts.length / 2)];
    const to = E(q.x + (rnd() - 0.5) * 30, q.z + (rnd() - 0.5) * 30);
    const path = ok(planRoute({ ...from, heading: Math.atan2(b.x - a.x, b.z - a.z) }, to), `Érables trip ${i}`);
    assert.ok(path.length < 1500, `Érables trip ${i}: ${path.length.toFixed(0)} m`);
    assert.ok(path.pts.every((p) => insideErables(p.x, p.z, 2)), `Érables trip ${i}: stays in the neighbourhood`);
    if (process.env.PLANNER_DEBUG && dist(endPose(path), arrivalPointFor(to.x, to.z)) >= 12) console.log(JSON.stringify({ i, from: erLocalDbg(from), to: erLocalDbg(to), end: erLocalDbg(endPose(path)), arr: erLocalDbg(arrivalPointFor(to.x, to.z)), e: e.id, f: f.id }));
    assert.ok(dist(endPose(path), arrivalPointFor(to.x, to.z)) < 12, `Érables trip ${i}: ends where announced`);
    void ER_KERB;
  }
});

test('destination au milieu d’une rue à double sens : par la voie la plus rapide à atteindre, pas par l’autoroute', () => {
  const path = ok(planRoute({ ...E(2.75, -60), heading: 0 }, E(0, -150)), 'wrong way on the avenue');
  assert.ok(path.length < 400, `length ${path.length.toFixed(0)}`);
});

test('prochaine sortie et prendre l’autoroute', () => {
  const a = nextHighwayExit(hwPose(2500, 1))!, b = nextHighwayExit(hwPose(2500, -1))!;
  assert.equal(a.k, 1);
  assert.ok(insideErables(a.target.x, a.target.z) && Math.abs(a.dist - (HW_LENGTH - 2500)) < 5);
  assert.equal(b.k, 0);
  assert.ok(Math.abs(b.target.x) < CITY_HALF && b.dist > 1900 && b.dist < 2100);
  assert.equal(nextHighwayExit({ x: 0, z: 30, heading: 0 }), null);
  ok(planRoute(hwPose(2500, -1), b.target, { speed: 30 }), 'to the exit');
  const en = planHighwayEntry({ x: 7, z: 30, heading: 0 })!;
  ok(en.path, 'entry from the city');
  assert.equal(en.k, 0);
  assert.ok(isOnHighwayCarriageway(en.target.x, en.target.z) && highwayOffset(en.target.x, en.target.z).off > 0);
  const en2 = planHighwayEntry({ ...E(-2.75, -100), heading: Math.PI })!;
  ok(en2.path, 'entry from Les Érables');
  assert.equal(en2.k, 1);
  assert.ok(highwayOffset(en2.target.x, en2.target.z).off < 0);
  assert.equal(planHighwayEntry(hwPose(3000, 1)), null, 'already on it');
});

test('conduite libre : suit la route, sort à la demande, tourne aux carrefours des Érables', () => {
  const f1 = planFree({ x: 500, z: 7, heading: Math.PI / 2 })!;
  ok(f1.path, 'free: out of the gate');
  assert.ok(f1.path.kind.includes('ramp') && endPose(f1.path).z > 200, 'onto the slip road to Les Érables');
  const f2 = planFree(hwPose(4800, 1))!;
  ok(f2.path, 'free: along the highway');
  assert.ok(f2.path.kind.every((k) => k === 'highway') && f2.path.length > 400);
  const f3 = planFree(hwPose(4800, 1), { queuedTurn: 'right' })!;
  ok(f3.path, 'free: next exit');
  assert.ok(f3.turnAt && f3.path.kind.includes('ramp'), 'takes the rest area');
  const f4 = planFree({ ...E(-2.75, -150), heading: 0 }, { queuedTurn: 'left' })!;
  ok(f4.path, 'free: Les Érables');
  assert.ok(f4.turnAt && f4.path.turns.some((t) => t.turn === 'left'));
  const f5 = planFree(hwPose(700, -1))!;
  ok(f5.path, 'free: to the city');
  assert.ok(f5.path.kind.includes('ramp'), 'leaves by the loop rather than into the tunnel');
  const joined = joinPaths(f2.path, 5, planFree(endPose(f2.path))!.path);
  ok(joined, 'joined');
  assert.ok(joined.free && joined.length > f2.path.length);
});

test('balade : une destination atteignable partout (ville, autoroute, Les Érables)', () => {
  for (const from of [{ x: 7, z: 30, heading: 0 }, hwPose(6000, 1), hwPose(6000, -1), { ...E(-2.75, -100), heading: 0 }, { ...E(100, -98.25), heading: Math.PI / 2 }]) {
    for (let i = 0; i < 12; i++) {
      const t = pickRoamTarget(from, rnd);
      ok(planRoute(from, t, { roam: true }), `roam from (${from.x.toFixed(0)},${from.z.toFixed(0)}) to (${t.x.toFixed(0)},${t.z.toFixed(0)})`);
    }
  }
});

test('n’importe quel point cliqué mène quelque part ; hors des routes on rejoint la voie la plus proche', () => {
  for (let i = 0; i < 120; i++) {
    const to = { x: -600 + rnd() * 9900, z: -600 + rnd() * 12700 };
    const a = arrivalPointFor(to.x, to.z);
    assert.ok(isInsideWorld(a.x, a.z), `arrival for (${to.x.toFixed(0)},${to.z.toFixed(0)})`);
  }
  const lawn = restPoint(REST_AREAS[0], 40, 75);
  ok(planRoute({ x: lawn.x, z: lawn.z, heading: 1 }, { x: 0, z: 0 }), 'from a rest area’s lawn');
  assert.equal(planRoute({ x: 3000, z: -400, heading: 0 }, { x: 0, z: 0 }), null, 'from outside the world: no route');
  assert.ok(nearestOnNet(E(0, 0).x, E(0, 0).z), 'lanes near the roundabout');
});

console.log(`\n${passed} tests passed`);
