// The police: the stars and what they cost (systems/Wanted), the speed radars
// (data/radars), the stations (data/police), and real chases with the real
// traffic (engine/PoliceSystem, engine/TrafficSystem) in every kind of place.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLEE_TIME, MAX_FINE, commit, fineOf, fromMemory, isKnown, loseTime, noWanted, patrolGone, returnsFor, sanitizeWanted, spotted, tickWanted, toMemory, type Wanted } from '../src/systems/Wanted';
import { RADARS, passesRadar, radarAhead, radarFrame, radarsNear } from '../src/data/radars';
import { POLICE_STATIONS, isPoliceBlock, nearestPoliceStation, policeCars, policeDoor, policeExit, policePlan, policeStationAt, policeWorld } from '../src/data/police';
import { ALL_CARS, carsOverlap, MAX_CARS, SEE_SPEED, PoliceSystem, type PoliceEvent, type PoliceRider } from '../src/game/engine/PoliceSystem';
import { CHASE_LAYOUT as CHASE, RecordBuffer } from '../src/multiplayer/worldSync';
import { TrafficSystem } from '../src/game/engine/TrafficSystem';
import { planRoute, type LanePath } from '../src/game/engine/RoutePlanner';
import { CITY_HALF, ROAD_HALF, blockCenterOf, getDistrict, getGroundHeight, getSurfaceKind, isInCityArea } from '../src/data/world';
import { HW_KM0, hwFrame, hwHeight, hwKerbFree, onOuterRoad } from '../src/data/highway';
import { RES, RES_LAMPS, RES_WALK, insideResidential, onResStation, onResStore, onResStreet, resWorld } from '../src/data/residential';
import { RES_TREES, homeAt } from '../src/data/residentialLots';
import { ERABLES, ER_WALK, erWorld, insideErables, onStreet } from '../src/data/erables';
import { BENCHES, erablesLamps, erablesTrees, houseAt, inBuilding } from '../src/data/erablesLots';
import { DISTRICT_CHARGERS } from '../src/data/districtChargers';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';
import { speedLimitAt } from '../src/data/speedLimits';
import { deferBill, fineBill, payBillNow, sanitizeBill, sanitizeDebts } from '../src/systems/Hospital';
import { applyPolice } from '../src/systems/policeNotices';
import { createDefaultGameState } from '../src/systems/SaveSystem';
import { t } from '../src/utils/i18n';

(globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: () => null, setItem: () => {} };
let failed = 0;
const only = process.argv[2];
const test = (name: string, f: () => void) => {
  if (only && !name.includes(only)) return;
  try {
    f();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${name}\n  ${(e as Error).message}`);
  }
};
type P = { x: number; z: number };
const onRoadAsphalt = (x: number, z: number) => getSurfaceKind(x, z) === 'road';
const seq = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// --- The rules -----------------------------------------------------------------------------------------
test('étoiles : un excès de vitesse 1 (2 dès 40, 3 dès 80 km/h de trop), 5 au plus, chaque faute ajoute à l’amende', () => {
  let w = commit(noWanted(), 'radar', 15);
  assert.deepEqual([w.stars, w.fine], [1, fineOf('radar', 15)]);
  assert.equal(commit(noWanted(), 'speed', 41).stars, 2);
  assert.equal(commit(noWanted(), 'radar', 95).stars, 3);
  for (let i = 0; i < 6; i++) w = commit(w, 'radar', 20);
  assert.equal(w.stars, 3, 'speeding alone: 3 stars at most');
  assert.equal(commit(noWanted(), 'police').stars, 2);
  for (let i = 0; i < 6; i++) w = commit(w, 'vehicle');
  assert.equal(w.stars, 4, 'cars and people: 4 at most');
  w = commit(w, 'police');
  assert.equal(w.stars, 5, 'police cars: 5');
  for (let i = 0; i < 20; i++) w = commit(w, 'police');
  assert.deepEqual([w.stars, w.fine], [5, MAX_FINE]);
  assert.equal(commit(commit(noWanted(), 'police'), 'radar', 12).stars, 3);
});

test('semer la police : hors de vue assez longtemps ; elle se souvient, revient plusieurs fois, puis abandonne', () => {
  let w: Wanted = commit(commit(noWanted(), 'police'), 'vehicle');
  assert.equal(w.stars, 3);
  let r = tickWanted(w, loseTime(3) - 0.1, false, () => 0.5);
  assert.equal(r.w.stars, 3);
  r = tickWanted(tickWanted(r.w, 0.05, true).w, loseTime(3) - 0.1, false);
  assert.equal(r.w.stars, 3, 'seen again: the count starts again');
  r = tickWanted(r.w, 0.2, false, () => 0.5);
  assert.equal(r.event, 'lost');
  assert.deepEqual([r.w.stars, r.w.returns, r.w.returnStars], [0, returnsFor(3), 2]);
  assert.ok(isKnown(r.w) && r.w.fine > 0, 'remembered, the fine too');
  // it comes back; recognised: the stars are back; lost again: one return less
  r = tickWanted(r.w, r.w.returnIn, false);
  assert.equal(r.event, 'patrol');
  w = spotted(r.w);
  assert.equal(w.stars, 2);
  r = tickWanted(w, loseTime(2) + 1, false);
  assert.deepEqual([r.event, r.w.returns], ['lost', returnsFor(3) - 1]);
  // then it finds nobody, and gives up
  w = r.w;
  for (let i = 0; i < 5 && w.returns; i++) w = patrolGone(w);
  assert.deepEqual(w, noWanted());
});

test('fuir longtemps sous leurs yeux : une étoile de plus, jusqu’à 4', () => {
  let w = commit(noWanted(), 'radar', 12), n = 0;
  for (let i = 0; i < FLEE_TIME * 6; i++) {
    const r = tickWanted(w, 1, true);
    w = r.w;
    if (r.event === 'flee') n++;
  }
  assert.deepEqual([w.stars, n], [4, 3]);
});

test('sauvegarde : partir avec des étoiles, la police s’en souvient ; valeurs folles nettoyées', () => {
  const w = commit(noWanted(), 'police');
  const m = JSON.parse(JSON.stringify(toMemory(w)));
  const back = fromMemory(m, () => 0);
  assert.deepEqual([back.stars, back.fine, back.returnStars, back.offences.police], [0, w.fine, 2, 1]);
  assert.ok(back.returns > 0 && back.returnIn > 0);
  assert.equal(toMemory(noWanted()), null);
  for (const v of [null, 3, 'x', {}, { returns: -2 }, { returns: NaN }]) assert.equal(sanitizeWanted(v), null);
  const s = sanitizeWanted({ returns: 99, returnStars: 50, fine: 1e9, offences: { radar: -3, police: 2, hack: 5 } })!;
  assert.deepEqual(s, { returns: 4, returnStars: 5, fine: MAX_FINE, offences: { police: 2 } });
});

test('amende : payée ou en dette, 25 % de moins au poste ; elle ne soigne pas ; les anciennes sauvegardes vont bien', () => {
  const s0 = { ...createDefaultGameState(), money: 2000, playerHealth: 40 };
  const ev: PoliceEvent = { type: 'arrested', fine: 800, stars: 4, offences: { police: 1 } };
  const s = applyPolice(s0, ev);
  assert.deepEqual([s.pendingBill?.kind, s.pendingBill?.total, s.pendingBill?.station], ['fine', 800, true]);
  assert.deepEqual(sanitizeBill(JSON.parse(JSON.stringify(s.pendingBill))), s.pendingBill);
  const paid = payBillNow(s)!;
  assert.deepEqual([paid.money, paid.playerHealth, paid.pendingBill], [1200, 40, null]);
  const debt = deferBill(s);
  assert.deepEqual([debt.money, debt.playerHealth, debt.debts?.[0].kind, debt.debts?.[0].amount], [2000, 40, 'fine', 800]);
  assert.equal(sanitizeDebts(debt.debts).length, 1);
  const own = fineBill({ fine: 800, offences: {} }, 0, true);
  assert.equal(own.total, 600);
  // (another bill already waits: the fine goes to the debts, that bill stays)
  const both = applyPolice({ ...s0, pendingBill: { kind: 'repair', boardId: 1, base: 1000, discount: 0, total: 1200 } }, ev);
  assert.deepEqual([both.pendingBill?.kind, both.debts?.length], ['repair', 1]);
});

test('pas d’amende avant l’arrestation : ni argent, ni facture, ni dette, ni montant annoncé', () => {
  let s = { ...createDefaultGameState(), money: 2000 };
  const before: PoliceEvent[] = [
    ...(['radar', 'speed', 'vehicle', 'police', 'person', 'flee'] as const).map((offence): PoliceEvent => ({ type: 'offence', offence, stars: 3, fine: 750, kmh: 120, limit: 50 })),
    { type: 'all' }, { type: 'lost', returns: 2 }, { type: 'patrol' }, { type: 'spotted', stars: 2 }, { type: 'over' },
  ];
  for (const e of before) {
    s = applyPolice(s, e);
    assert.deepEqual([s.money, s.pendingBill ?? null, (s.debts ?? []).length], [2000, null, 0], e.type);
  }
  for (const l of ['fr', 'en', 'es'] as const) for (const o of ['radar', 'speed', 'vehicle', 'police', 'person', 'flee']) assert.ok(!/amende|fine|multa|amount/i.test(t(`n_police_${o}`, l)), `${o} (${l})`);
  s = applyPolice(s, { type: 'arrested', fine: 750, stars: 3, offences: { police: 1 } });
  assert.deepEqual([s.money, s.pendingBill?.kind, s.pendingBill?.total], [2000, 'fine', 750]);
});

test('tous les textes existent, en français, anglais et espagnol', () => {
  for (const l of ['fr', 'en', 'es'] as const) {
    for (const o of ['radar', 'speed', 'vehicle', 'police', 'person', 'flee']) for (const k of [`n_police_${o}`, `offence_${o}`]) assert.notEqual(t(k, l), k, `${k} (${l})`);
    for (const k of ['n_police_lost', 'n_police_patrol', 'n_police_spotted', 'n_police_over', 'n_bill_fine_paid', 'n_bill_fine_debt', 'debt_fine', 'prompt_police', 'police_setting', 'hud_radar']) assert.notEqual(t(k, l), k, `${k} (${l})`);
  }
});

// --- The radars ------------------------------------------------------------------------------------------
test('radars : partout sur les routes, surtout l’autoroute et les petits quartiers ; jamais sur la chaussée ni dans un arbre', () => {
  const n = (z: string) => RADARS.filter((r) => r.zone === z).length;
  assert.ok(n('highway') >= 30 && n('city') >= 12 && n('erables') >= 4 && n('residential') >= 12 && n('mountain') >= 6, JSON.stringify([n('highway'), n('city'), n('erables'), n('residential'), n('mountain')]));
  assert.equal(new Set(RADARS.map((r) => r.id)).size, RADARS.length);
  const signs = speedSignSpots();
  const things: P[] = [...RES_TREES.map((p) => resWorld(p.x, p.z)), ...RES_LAMPS.map((p) => resWorld(p.x, p.z)), ...erablesTrees().map((p) => erWorld(p.x, p.z)), ...erablesLamps().map((p) => erWorld(p.x, p.z)), ...DISTRICT_CHARGERS, ...signs];
  for (const r of RADARS) {
    if (r.zone !== 'mountain') assert.ok(!onRoadAsphalt(r.x, r.z), `${r.id}: on the road (${r.x.toFixed(1)}, ${r.z.toFixed(1)})`);
    if (r.zone === 'highway' && r.road !== 'Accès A1') assert.ok(!onOuterRoad(r.x, r.z), `${r.id}: on a road`);
    assert.ok(Math.abs(getGroundHeight(r.x, r.z, r.y) - r.y) < 0.8, `${r.id}: height ${r.y.toFixed(2)} / ground ${getGroundHeight(r.x, r.z, r.y).toFixed(2)}`);
    const near = things.find((p) => Math.hypot(p.x - r.x, p.z - r.z) < 0.8);
    assert.ok(!near, `${r.id}: in something at (${near?.x}, ${near?.z})`);
    for (const st of POLICE_STATIONS) assert.ok(Math.hypot(st.x - r.x, st.z - r.z) > 12, `${r.id}: at ${st.name}`);
    assert.ok(radarsNear(r.x, r.z).includes(r));
  }
});

test('un radar voit chaque voie de sa route, dans son sens, et rien d’autre', () => {
  for (const r of RADARS) {
    const s = Math.sin(r.heading), c = Math.cos(r.heading);
    // (from its post, over the road: to the left of the traffic's way)
    const at = (along: number, across: number): P => ({ x: r.x + s * along + c * across, z: r.z + c * along - s * across });
    const f = radarFrame(r, at(-3, 4).x, at(-3, 4).z);
    assert.ok(Math.abs(f.along + 3) < 1e-6 && Math.abs(f.across - 4) < 1e-6);
    // the middle of the lane next to it: asphalt, going past it
    const a = at(-1, r.reach * 0.55), b = at(1, r.reach * 0.55);
    if (r.zone !== 'mountain') assert.ok(onRoadAsphalt(b.x, b.z) || onOuterRoad(b.x, b.z), `${r.id}: watches a road`);
    assert.ok(passesRadar(r, a.x, a.z, b.x, b.z, r.y), `${r.id}: its way`);
    assert.equal(passesRadar(r, b.x, b.z, a.x, a.z, r.y), r.both, `${r.id}: the other way`);
    const o = at(-1, r.reach + 6), q = at(1, r.reach + 6);
    assert.ok(!passesRadar(r, o.x, o.z, q.x, q.z, r.y), `${r.id}: the other carriageway`);
    assert.ok(!passesRadar(r, a.x, a.z, b.x, b.z, r.y + 9), `${r.id}: on the bridge above`);
    // announced ahead (unless another one comes first)
    const h = at(-120, r.reach * 0.55), n = radarAhead(h.x, h.z, r.y, s * 20, c * 20);
    if (r.zone !== 'mountain') assert.ok(n && n.dist <= 121, `${r.id}: announced`);
  }
  // on the highway: the two lanes of its carriageway, not those of the other one
  const r = RADARS.find((q) => q.road === 'A1')!;
  const side = r.id.includes('-E') ? 1 : -1;
  for (let sAt = HW_KM0; sAt < 14000; sAt += 1) {
    const f = hwFrame(sAt);
    if (Math.hypot(f.x - r.x, f.z - r.z) > 20) continue;
    let mine = 0, other = 0;
    for (const off of [4.3, 8.7]) for (const sg of [side, -side]) {
      const p = { x: f.x + f.rx * sg * off, z: f.z + f.rz * sg * off }, k = radarFrame(r, p.x, p.z);
      if (k.across > -0.8 && k.across < r.reach) sg === side ? mine++ : other++;
    }
    assert.deepEqual([mine, other], [2, 0]);
  }
});

test('panneaux de l’autoroute : la règle partagée avec les radars n’a rien changé, le bord est libre', () => {
  assert.equal(hwKerbFree(HW_KM0, 1), false);
  assert.equal(hwKerbFree(3500, 1) || hwKerbFree(3600, 1), true);
  assert.ok(Number.isFinite(hwHeight(3000)));
});

// --- The stations -----------------------------------------------------------------------------------------
test('postes de police : trois en ville, un aux Érables, deux aux Cèdres ; rien d’autre dessus, la porte et les voitures libres', () => {
  const zones = POLICE_STATIONS.map((s) => s.zone);
  assert.deepEqual(['city', 'erables', 'residential'].map((z) => zones.filter((q) => q === z).length), [3, 1, 2]);
  const erThings: P[] = [...erablesTrees(), ...erablesLamps(), ...BENCHES].map((p) => ({ x: p.x + ERABLES.x, z: p.z + ERABLES.z }));
  const resThings: P[] = [...RES_TREES, ...RES_LAMPS].map((p) => resWorld(p.x, p.z));
  for (const st of POLICE_STATIONS) {
    const H = policePlan(st).half;
    if (st.zone === 'city') {
      assert.ok(isPoliceBlock(st.x, st.z) && getDistrict(st.x, st.z) === 'police' && blockCenterOf(st.x) === st.x && blockCenterOf(st.z) === st.z, st.id);
    }
    for (let a = -H; a <= H; a += 1) for (let b = -H; b <= H; b += 1) {
      const p = policeWorld(st, a, b);
      if (st.zone === 'erables') {
        const l = { x: p.x - ERABLES.x, z: p.z - ERABLES.z };
        assert.ok(insideErables(p.x, p.z) && !onStreet(l.x, l.z, ER_WALK) && !inBuilding(l.x, l.z, 0.5) && !houseAt(l.x, l.z), `${st.id}: (${a}, ${b})`);
      } else if (st.zone === 'residential') {
        const l = { x: p.x - RES.x, z: p.z - RES.z };
        assert.ok(insideResidential(p.x, p.z) && !onResStreet(l.x, l.z, RES_WALK) && !homeAt(l.x, l.z) && !onResStore(l.x, l.z, 2) && !onResStation(l.x, l.z, 2), `${st.id}: (${a}, ${b})`);
      }
      assert.ok(Math.abs(getGroundHeight(p.x, p.z) - 0.3) < 0.02, `${st.id}: flat ground (${a}, ${b}): ${getGroundHeight(p.x, p.z)}`);
    }
    const on = [...erThings, ...resThings, ...DISTRICT_CHARGERS].filter((p) => Math.abs(p.x - st.x) < H && Math.abs(p.z - st.z) < H);
    assert.equal(on.length, 0, `${st.id}: something on it (${JSON.stringify(on[0])})`);
    // the door: at the front, reached from the street; the exit in front of it
    const d = policeDoor(st), e = policeExit(st);
    assert.equal(policeStationAt(d.x, d.z)?.id, st.id);
    assert.equal(nearestPoliceStation(e.x, e.z).id, st.id);
    // the street is just past the site
    const street = policeWorld(st, 0, H + 6);
    assert.ok(onRoadAsphalt(street.x, street.z), `${st.id}: a street in front`);
    for (const c of policeCars(st)) assert.ok(Math.hypot(c.x - e.x, c.z - e.z) > 3, `${st.id}: a car on the way out`);
    assert.ok(planRoute({ x: 0, z: 30, heading: 0 }, d), `${st.id}: the GPS goes there`);
  }
});

// (the cars' textures need a canvas, the language a storage)
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };

// --- Chases, with the real traffic ------------------------------------------------------------------------
/** Nothing solid but the city's blocks (their buildings) — the walls the police has to go round. */
const clear = (a: P, b: P, y: number) => {
  const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / 2);
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / Math.max(1, n), z = a.z + ((b.z - a.z) * i) / Math.max(1, n);
    if (y < 12 && isInCityArea(x, z) && Math.abs(x - blockCenterOf(x)) < 15 && Math.abs(z - blockCenterOf(z)) < 15) return false;
  }
  return true;
};

interface Ride { events: (PoliceEvent & { at: number })[]; police: PoliceSystem; time: number; worst: { speed: number; offRoad: number; close: number; knock: number; overlap: number }; maxUnits: number }
/**
 * A rider on a route at `kmh`, in the traffic, wanted from the start (`w`);
 * stops after `stopAt` s. Ends when arrested, or after `secs`.
 */
function ride(path: LanePath, kmh: number, opts: { stars?: number; stopAt?: number; secs: number; traffic?: boolean; seed?: number; until?: PoliceEvent['type'] }): Ride {
  // (the same traffic each time)
  Math.random = seq((opts.seed ?? 7) * 7919 + Number(process.env.SEED ?? 0));
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(opts.traffic === false ? 0 : 26, 12);
  const police = new PoliceSystem(traffic, clear, seq(opts.seed ?? 7));
  let along = 0, v = 0, i = 0;
  const dt = 1 / 30, out: Ride = { events: [], police, time: 0, worst: { speed: 0, offRoad: 0, close: Infinity, knock: 0, overlap: 0 }, maxUnits: 0 };
  const seen = new Map<number, { x: number; z: number; h: number }>();
  let first = false;
  for (let time = 0; time < opts.secs; time += dt) {
    const stop = opts.stopAt !== undefined && time > opts.stopAt;
    const top = stop ? 0 : Math.min(kmh / 3.6, path.vmax[Math.min(path.vmax.length - 1, i + 2)] * 1.6);
    v += Math.max(-9 * dt, Math.min(6 * dt, top - v));
    along += v * dt;
    if (along > path.length - 5) break;
    while (i < path.cum.length - 2 && path.cum[i + 1] < along) i++;
    const a = path.pts[i], b = path.pts[i + 1], k = (along - path.cum[i]) / Math.max(1e-6, path.cum[i + 1] - path.cum[i]);
    const h = Math.atan2(b.x - a.x, b.z - a.z), x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
    const p: PoliceRider = { x, z, y: getGroundHeight(x, z), heading: h, vx: Math.sin(h) * v, vz: Math.cos(h) * v, mounted: true, ragdoll: false, hidden: false, autopilot: false };
    if (!first && time > 2) {
      first = true;
      for (let s = 0; s < 6 && police.stars < (opts.stars ?? 0); s++) police.wanted = commit(police.wanted, police.stars >= 3 || opts.stars! >= 4 ? 'police' : 'vehicle');
    }
    police.update(dt, p);
    traffic.update(dt, time, { x, z, heading: h, speed: v, mounted: true });
    out.time = time;
    out.maxUnits = Math.max(out.maxUnits, police.units.filter((u) => u.mode === 'chase').length);
    // (two police cars one in the other, how deep: m)
    const cars = police.units.map((u) => traffic.chaseCar(u.id)).filter((c) => c !== null);
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) out.worst.overlap = Math.max(out.worst.overlap, carsOverlap(cars[a], cars[b]));
    for (const u of police.units) {
      const c = traffic.chaseCar(u.id);
      if (!c) continue;
      const was = seen.get(u.id);
      if (was) {
        // no jump, no spin: a car
        assert.ok(Math.hypot(c.x - was.x, c.z - was.z) <= 72 * dt, `a police car jumped ${Math.hypot(c.x - was.x, c.z - was.z).toFixed(1)} m`);
        assert.ok(Math.abs(Math.atan2(Math.sin(c.heading - was.h), Math.cos(c.heading - was.h))) < 0.35, 'a police car spun');
      }
      seen.set(u.id, { x: c.x, z: c.z, h: c.heading });
      out.worst.speed = Math.max(out.worst.speed, c.speed);
      if (!onRoadAsphalt(c.x, c.z) && !onOuterRoad(c.x, c.z)) out.worst.offRoad += dt;
      // touching the rider: how hard the police car's own way hits (m/s; not the rider riding into it)
      const dx = x - c.x, dz = z - c.z, fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      if (Math.abs(dx * fx + dz * fz) < 2.95 && Math.abs(dx * fz - dz * fx) < 1.55) {
        const l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
        out.worst.knock = Math.max(out.worst.knock, c.speed * (fx * nx + fz * nz) - Math.max(0, p.vx * nx + p.vz * nz));
      }
      if (u.mode === 'chase') out.worst.close = Math.min(out.worst.close, Math.hypot(c.x - x, c.z - z));
    }
    for (const e of police.drain()) out.events.push({ ...e, at: time });
    if (opts.until && out.events.some((e) => e.type === opts.until)) break;
  }
  return out;
}
const route = (from: P & { heading: number }, to: P, highwayLane: 'right' | 'left' = 'right') => {
  const p = planRoute(from, to, { highwayLane });
  assert.ok(p, `a way from (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
  return p;
};
const places: [string, () => LanePath, number][] = [
  ['en ville', () => route({ x: 0, z: 30, heading: 0 }, { x: 420, z: -330 }), 60],
  ['aux Érables', () => route({ x: ERABLES.x, z: ERABLES.z + 20, heading: 0 }, erWorld(-150, 0)), 40],
  ['au Quartier des Cèdres', () => route({ ...resWorld(3, -1500), heading: Math.PI }, resWorld(900, -4242)), 70],
  ['sur l’autoroute', () => { const f = hwFrame(4000); return route({ x: f.x + f.rx * 4.3, z: f.z + f.rz * 4.3, heading: f.h }, { x: hwFrame(13000).x, z: hwFrame(13000).z }); }, 160],
];
for (const [where, way, kmh] of places) {
  test(`poursuite ${where} : la police arrive derrière, suit, et arrête le joueur qui s’arrête`, () => {
    for (const seed of [3, 11, 23]) {
      const r = ride(way(), kmh, { stars: 3, stopAt: 16, secs: 75, seed, until: 'arrested' });
      const end = r.events.find((e) => e.type === 'arrested');
      assert.ok(end, `arrested (seed ${seed}): cars ${r.maxUnits}, nearest ${r.worst.close.toFixed(1)} m, events ${r.events.map((e) => e.type)}`);
      assert.ok(r.maxUnits >= 1 && r.maxUnits <= 5);
      assert.equal(r.police.stars, 0);
      assert.ok(r.worst.knock < 4.5, `ran into the rider at ${(r.worst.knock * 3.6).toFixed(0)} km/h (seed ${seed})`);
      assert.ok(r.worst.offRoad < 25, `off the road ${r.worst.offRoad.toFixed(0)} s`);
    }
  });
}

test('5 étoiles en ville : tous les policiers en service quittent leur ronde, d’autres arrivent, sans se rentrer dedans', () => {
  for (const seed of [3, 11]) {
    const path = route({ x: 0, z: 30, heading: 0 }, { x: 420, z: -330 });
    const r = ride(path, 55, { stars: 5, stopAt: 24, secs: 24, seed });
    assert.ok(r.maxUnits >= ALL_CARS && r.maxUnits <= MAX_CARS, `cars: ${r.maxUnits}`);
    assert.ok(r.worst.knock < 4.5, `ran into the rider at ${(r.worst.knock * 3.6).toFixed(0)} km/h`);
    assert.ok(r.worst.overlap < 1, `police cars ${r.worst.overlap.toFixed(2)} m one in the other`);
    const end = ride(path, 55, { stars: 5, stopAt: 16, secs: 60, seed, until: 'arrested' });
    assert.ok(end.events.some((e) => e.type === 'arrested'), `arrested (seed ${seed})`);
    assert.ok(end.worst.overlap < 1, `police cars ${end.worst.overlap.toFixed(2)} m one in the other`);
  }
  // every one of them: four patrols round there, even the far one; at four stars only those near
  for (const stars of [4, 5]) {
    const cars = [40, 180, 400, 650].map((x, i) => ({ id: i + 1, x, y: 0, z: 0, heading: 0, speed: 8, chase: false }));
    const police = new PoliceSystem({
      policeOnBeat: (x, z, r) => cars.filter((c) => !c.chase && Math.hypot(c.x - x, c.z - z) <= r), chaseWith: (id) => (cars[id - 1].chase = true),
      chaseSpawn: () => 0, chaseCar: (id) => (cars[id - 1].chase ? cars[id - 1] : null), chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [],
    }, () => true, seq(4));
    const me: PoliceRider = { x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: 12, mounted: true, ragdoll: false, hidden: false, autopilot: false };
    for (let k = 0; k < 9 && police.stars < stars; k++) {
      police.hit('police', 9, me);
      for (let t = 0; t < 2.6; t += 0.1) police.update(0.1, me);
    }
    assert.equal(police.stars, stars);
    assert.equal(police.drain().filter((e) => e.type === 'all').length, stars === 5 ? 1 : 0, 'told once');
    for (let t = 0; t < 4; t += 0.1) police.update(0.1, me);
    assert.equal(cars.filter((c) => c.chase).length, stars === 5 ? 4 : 1, `${stars} stars`);
  }
});

test('en ligne : un joueur suit le monde d’un autre ; ses poursuivants (la patrouille de l’hôte aussi) se voient partout, une seule fois', () => {
  Math.random = seq(4242);
  const mk = () => {
    const t = new TrafficSystem(new THREE.Scene(), false);
    t.setDensity(26, 12);
    return t;
  };
  const host = mk(), guest = mk(), third = mk();
  const at = { x: 0, z: 30, heading: 0, speed: 0, mounted: true }, dt = 1 / 30;
  guest.setShared('puppet');
  third.setShared('puppet');
  let clock = 1000;
  const real = performance.now;
  performance.now = () => clock;
  try {
    const police = new PoliceSystem(guest, clear, seq(9));
    const rider: PoliceRider = { ...at, y: 0, vx: 0, vz: 0, ragdoll: false, hidden: false, autopilot: false };
    let took = 0, twice = 0, most = 0, siren = 0, frame: number[] = [];
    const late: number[] = [], since = new Map<number, number>();
    const bufs = { h: new RecordBuffer(CHASE, 12), t: new RecordBuffer(CHASE, 12) };
    // (a patrol of the host near the rider)
    for (let time = 0, i = 0; time < 40; time += dt, i++) {
      clock += dt * 1000;
      host.update(dt, time, at);
      if (i % 8 === 0) {
        frame = host.exportShared(6300, [at]);
        guest.pushShared(frame, clock);
        third.pushShared(frame, clock);
      }
      if (time > 4 && police.stars < 5) police.wanted = commit(police.wanted, 'police');
      police.update(dt, rider);
      // (never arrested here: held in the chase)
      police.arrest = 0;
      guest.update(dt, time, at);
      const { pc, pt } = guest.exportChase();
      if (i % 3 === 0) for (const b of [bufs.h, bufs.t]) b.push(clock, pc);
      const cars = (b: RecordBuffer) => [...b.sample(clock).values()].map((c) => ({ id: c[0], x: c[1] / 10, z: c[2] / 10, heading: c[3] / 1000, speed: c[4] / 10, siren: c[5] === 1 }));
      host.setGuestChases([{ key: 'g', x: at.x, z: at.z, cars: cars(bufs.h), taken: pt }]);
      third.setGuestChases([{ key: 'g', x: at.x, z: at.z, cars: cars(bufs.t), taken: pt }]);
      third.update(dt, time, at);
      if (third.drainHonks().some((h) => h.reason === 'siren')) siren++;
      took = Math.max(took, pt.length);
      for (const id of pt) if (!since.has(id)) since.set(id, time);
      if (time < 6) continue;
      const mine = police.positions();
      most = Math.max(most, mine.length);
      // the third player sees them where the rider has them (a third of a second late), each one once
      late.push(mine.length);
      for (const t of [host, third]) assert.ok(t.othersPolice().length >= Math.min(...late.slice(-20)), `${t.othersPolice().length} shown of ${mine.length}`);
      const all = third.othersPolice();
      if (all.length > Math.max(...late.slice(-20)) || all.some((a, j) => all.some((b, k) => k > j && Math.hypot(a.x - b.x, a.z - b.z) < 1.4))) twice++;
      // and the host does not send them back
      assert.ok(!host.exportShared(6300, [at]).some((v, k, f) => k % 8 === 0 && f[k + 1] === 1 && time - (since.get(v) ?? time) > 0.7), 'the patrol taken is no longer the host’s');
    }
    assert.ok(most >= 6, `cars after the rider: ${most}`);
    assert.ok(took >= 1, 'a patrol of the host joined in');
    assert.ok(twice < 5, `seen twice: ${twice} frames`);
    assert.ok(siren >= 4, `sirens heard by the others: ${siren}`);
    // the chase over: gone everywhere
    guest.setShared('local');
    host.setGuestChases([]);
    third.setGuestChases([]);
    assert.equal(host.othersPolice().length + third.othersPolice().length, 0);
  } finally {
    performance.now = real;
  }
});

test('5 étoiles sur l’autoroute ; une planche plus rapide les sème, et la police revient plus tard', () => {
  const f = hwFrame(3000);
  const path = route({ x: f.x + f.rx * 4.3, z: f.z + f.rz * 4.3, heading: f.h }, { x: hwFrame(14500).x, z: hwFrame(14500).z });
  const slow = ride(path, 90, { stars: 5, secs: 50, seed: 5 });
  assert.ok(slow.maxUnits >= 3, `cars: ${slow.maxUnits}`);
  assert.ok(slow.worst.knock < 4.5, `ran into the rider at ${(slow.worst.knock * 3.6).toFixed(0)} km/h`);
  assert.ok(slow.worst.close < 14, `nearest ${slow.worst.close.toFixed(1)} m`);
  // (in the left lane, for 220: no radar flashes on the way)
  const left = route({ x: f.x + f.rx * 4.3, z: f.z + f.rz * 4.3, heading: f.h }, { x: hwFrame(14500).x, z: hwFrame(14500).z }, 'left');
  const fast = ride(left, 228, { traffic: false, stars: 2, secs: 110, seed: 5, until: 'lost' });
  assert.ok(fast.events.some((e) => e.type === 'lost'), `lost: ${fast.events.map((e) => e.type)}`);
  assert.ok(fast.police.wanted.returns > 0 && fast.police.wanted.returnIn > 0);
});

test('la police revient : une patrouille retrouve le joueur et les étoiles reviennent', () => {
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(0, 0);
  const police = new PoliceSystem(traffic, clear, seq(9));
  police.wanted = { ...noWanted(), fine: 300, offences: { radar: 2 }, returns: 2, returnStars: 2, returnIn: 3 };
  const events: PoliceEvent[] = [], path = route({ x: 0, z: 30, heading: 0 }, { x: 300, z: 300 });
  for (let time = 0, along = 0; time < 70 && !events.some((e) => e.type === 'spotted' || e.type === 'over'); time += 1 / 30) {
    along = Math.min(path.length - 6, along + 7 / 30);
    const i = path.cum.findIndex((c) => c > along) - 1, a = path.pts[i], b = path.pts[i + 1], h = Math.atan2(b.x - a.x, b.z - a.z);
    police.update(1 / 30, { x: a.x, z: a.z, y: 0, heading: h, vx: Math.sin(h) * 7, vz: Math.cos(h) * 7, mounted: true, ragdoll: false, hidden: false, autopilot: false });
    traffic.update(1 / 30, time, { x: a.x, z: a.z, heading: h, speed: 7, mounted: true });
    events.push(...police.drain());
  }
  assert.deepEqual(events.map((e) => e.type), ['patrol', 'spotted']);
  assert.equal(police.stars, 2);
  // paid: everything stops
  police.reset();
  assert.ok(!isKnown(police.wanted) && police.memory === null && police.units.every((u) => u.mode === 'leave'));
});

test('radar dans le jeu : +15 km/h flashé, +8 non ; une patrouille à côté voit aussi l’excès ; heurts comptés à celui qui roule', () => {
  const empty = { policeOnBeat: () => [], chaseWith: () => false, chaseSpawn: () => 0, chaseCar: () => null, chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [] };
  const pass = (over: number, cop = false) => {
    const r = RADARS.find((q) => q.zone === 'city')!;
    const s = Math.sin(r.heading), c = Math.cos(r.heading), v = (50 + over) / 3.6;
    const beat = cop ? { ...empty, policeOnBeat: (x: number, z: number, d: number) => (d >= SEE_SPEED ? [{ id: 4, x: x + 9, y: 0, z, heading: 0, speed: 5 }] : []) } : empty;
    const pol = new PoliceSystem(beat, () => true, seq(2)), ev: PoliceEvent[] = [];
    for (let a = cop ? -60 : -30; a < (cop ? -15 : 30); a += v / 30) {
      const x = r.x + s * a + c * r.reach * 0.6, z = r.z + c * a - s * r.reach * 0.6;
      assert.equal(speedLimitAt(x, z, 0), 50);
      pol.update(1 / 30, { x, z, y: 0, heading: r.heading, vx: s * v, vz: c * v, mounted: true, ragdoll: false, hidden: false, autopilot: false });
      ev.push(...pol.drain());
    }
    return ev;
  };
  assert.deepEqual(pass(15).map((e) => e.type === 'offence' && e.offence), ['radar']);
  assert.deepEqual(pass(8), []);
  assert.deepEqual(pass(20, true).map((e) => e.type === 'offence' && e.offence), ['speed']);
  assert.deepEqual(pass(8, true), []);
  const pol = new PoliceSystem(empty, () => true), rider: PoliceRider = { x: 0, z: 0, y: 0, heading: 0, vx: 0, vz: 8, mounted: true, ragdoll: false, hidden: false, autopilot: false };
  pol.hit('police', 1, rider);
  pol.hit('vehicle', 6, { ...rider, autopilot: true });
  pol.hit('vehicle', 6, { ...rider, hidden: true });
  assert.equal(pol.stars, 0, 'a touch, the autopilot, a test ride: nothing');
  pol.hit('police', 6, rider);
  pol.hit('police', 6, rider);
  assert.equal(pol.stars, 2, 'one crash counts once');
  pol.enabled = false;
  pol.update(0.1, rider);
  assert.equal(pol.stars, 0, 'turned off in the settings');
  void CITY_HALF;
  void ROAD_HALF;
});

if (failed) {
  console.error(`\n${failed} test(s) en échec`);
  process.exit(1);
}
console.log('\nPolice : tout est bon');
