// The police: the stars and what they cost (systems/Wanted), the speed radars
// (data/radars), the stations (data/police), and real chases with the real
// traffic (engine/PoliceSystem, engine/TrafficSystem) in every kind of place.
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLEE_TIME, MAX_FINE, commit, fineOf, fromMemory, isKnown, loseTime, noWanted, patrolGone, returnsFor, sanitizeWanted, spotted, tickWanted, toMemory, type Wanted } from '../src/systems/Wanted';
import { RADARS, passesRadar, radarAhead, radarFrame, radarsNear } from '../src/data/radars';
import { POLICE_STATIONS, isPoliceBlock, nearestPoliceStation, policeCars, policeDoor, policeExit, policePlan, policeStationAt, policeWorld } from '../src/data/police';
import { boxPush, carsOverlap } from '../src/game/engine/carBox';
import { ALL_CARS, FAR_SIGHT, HIDDEN, MAX_CARS, SEE_SPEED, PoliceSystem, type PoliceEvent, type PoliceRider, type PoliceWorld } from '../src/game/engine/PoliceSystem';
import { CUFF_SECS } from '../src/game/engine/PoliceOfficer';
import { CHASE_LAYOUT as CHASE, RecordBuffer } from '../src/multiplayer/worldSync';
import { TrafficSystem } from '../src/game/engine/TrafficSystem';
import { planRoute, type LanePath } from '../src/game/engine/RoutePlanner';
import { BLOCK_SIZE, CITY_HALF, ROAD_HALF, blockCenterOf, getDistrict, getGroundHeight, getSurfaceKind, isInCityArea } from '../src/data/world';
import { HW_KM0, IC, SLIP_ROADS, hwFrame, hwHeight, hwKerbFree, hwProject, onOuterRoad } from '../src/data/highway';
import { RES, RES_LAMPS, RES_WALK, insideResidential, onResStation, onResStore, onResStreet, resWorld } from '../src/data/residential';
import { RES_TREES, homeAt } from '../src/data/residentialLots';
import { ERABLES, ER_WALK, erWorld, insideErables, onStreet } from '../src/data/erables';
import { BENCHES, erablesLamps, erablesTrees, houseAt, inBuilding } from '../src/data/erablesLots';
import { DISTRICT_CHARGERS } from '../src/data/districtChargers';
import { speedSignSpots } from '../src/game/world/SpeedSignBuilder';
import { SIGNAL_CYCLE, getSignal, ranRedLight } from '../src/game/world/signals';
import { speedLimitAt } from '../src/data/speedLimits';
import { deferBill, fineBill, payBillNow, sanitizeBill, sanitizeDebts } from '../src/systems/Hospital';
import { applyPolice } from '../src/systems/policeNotices';
import { createDefaultGameState } from '../src/systems/SaveSystem';
import { t } from '../src/utils/i18n';
import { acrossRoad, roadSideAt, sameSide } from '../src/data/roadSide';
import { mtFrame } from '../src/data/mountain';
import { fullWorld } from '../ai/lab/fullWorld';
import { CollisionWorld, type Contact } from '../src/game/engine/CollisionSystem';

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
    ...(['radar', 'speed', 'red', 'vehicle', 'police', 'person', 'flee'] as const).map((offence): PoliceEvent => ({ type: 'offence', offence, stars: 3, fine: 750, kmh: 120, limit: 50 })),
    { type: 'all' }, { type: 'lost', returns: 2 }, { type: 'patrol' }, { type: 'spotted', stars: 2 }, { type: 'found', stars: 2 }, { type: 'over' },
  ];
  for (const e of before) {
    s = applyPolice(s, e);
    assert.deepEqual([s.money, s.pendingBill ?? null, (s.debts ?? []).length], [2000, null, 0], e.type);
  }
  for (const l of ['fr', 'en', 'es'] as const) for (const o of ['radar', 'speed', 'red', 'vehicle', 'police', 'person', 'flee']) assert.ok(!/amende|fine|multa|amount/i.test(t(`n_police_${o}`, l)), `${o} (${l})`);
  s = applyPolice(s, { type: 'arrested', fine: 750, stars: 3, offences: { police: 1 } });
  assert.deepEqual([s.money, s.pendingBill?.kind, s.pendingBill?.total], [2000, 'fine', 750]);
});

test('tous les textes existent, en français, anglais et espagnol', () => {
  for (const l of ['fr', 'en', 'es'] as const) {
    for (const o of ['radar', 'speed', 'red', 'vehicle', 'police', 'person', 'flee']) for (const k of [`n_police_${o}`, `offence_${o}`]) assert.notEqual(t(k, l), k, `${k} (${l})`);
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
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el(), baseURI: 'http://localhost/' };

// --- Chases, with the real traffic ------------------------------------------------------------------------
/** The real map's scenery, as in the game. */
const scenery = fullWorld(), touch: Contact[] = [];
const clear = (a: P, b: P, y: number) => {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  return d < 0.5 || scenery.castRay(a.x, a.z, dx / d, dz / d, d, 0.15, y) >= d - 0.4;
};
const world: PoliceWorld = { solid: (q, r, y) => scenery.resolveCircle(q, r, y, touch) > 0, people: () => [] };
/** How deep a police car is in the scenery (m). */
const inScenery = (c: { x: number; y: number; z: number; heading: number }) => Math.max(...[1.35, 0, -1.35].map((k) => {
  const q = { x: c.x + Math.sin(c.heading) * k, z: c.z + Math.cos(c.heading) * k }, x = q.x, z = q.z;
  scenery.resolveCircle(q, 0.95, c.y + 0.35, touch);
  return Math.hypot(q.x - x, q.z - z);
}));
/** The rider would see it there: near, some of it in view. */
const inSight = (c: P, p: PoliceRider) => {
  const d = Math.hypot(c.x - p.x, c.z - p.z);
  return d < HIDDEN - 5 || (d < FAR_SIGHT - 10 && [-2, 0, 2].some((k) => clear({ x: c.x + ((c.z - p.z) / d) * k, z: c.z - ((c.x - p.x) / d) * k }, p, p.y + 2.5)));
};

interface Ride { events: (PoliceEvent & { at: number })[]; police: PoliceSystem; time: number; worst: { speed: number; offRoad: number; close: number; knock: number; overlap: number; wall: number; car: number; pop: number; step: number; body: number }; maxUnits: number; /** the officer: what he did, one after the other; his sounds */ officer: string[]; cues: string[] }
/**
 * A rider on a route at `kmh`, in the traffic, wanted from the start (`w`);
 * stops after `stopAt` s. Ends when arrested, or after `secs`.
 */
function ride(path: LanePath, kmh: number, opts: { stars?: number; /** instead: just this */ only?: 'speed' | 'red'; stopAt?: number; secs: number; traffic?: boolean; seed?: number; until?: PoliceEvent['type']; /** goes on this long after `until` (s) */ after?: number }): Ride {
  // (the same traffic each time)
  Math.random = seq((opts.seed ?? 7) * 7919 + Number(process.env.SEED ?? 0));
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(opts.traffic === false ? 0 : 26, 12);
  const police = new PoliceSystem(traffic, clear, seq(opts.seed ?? 7), world);
  // (the officer on foot: someone in the street for the cars, as in the game)
  traffic.setPedestrianSource(() => (police.officer ? [police.officer] : []));
  let along = 0, v = 0, i = 0;
  const dt = 1 / 30, out: Ride = { events: [], police, time: 0, worst: { speed: 0, offRoad: 0, close: Infinity, knock: 0, overlap: 0, wall: 0, car: 0, pop: 0, step: 0, body: 0 }, maxUnits: 0, officer: [], cues: [] };
  let foot: P | null = null;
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
    const p: PoliceRider = { x, z, y: getGroundHeight(x, z), heading: h, vx: Math.sin(h) * v, vz: Math.cos(h) * v, mounted: !police.officer?.holding, ragdoll: false, hidden: false, autopilot: false };
    if (police.officer?.rider) Object.assign(p, police.officer.rider);
    if (!first && time > 2) {
      first = true;
      if (opts.only) police.wanted = commit(police.wanted, opts.only, opts.only === 'speed' ? 30 : 0);
      for (let s = 0; s < 6 && police.stars < (opts.stars ?? 0); s++) police.wanted = commit(police.wanted, police.stars >= 3 || opts.stars! >= 4 ? 'police' : 'vehicle');
    }
    const patrols = new Set(traffic.policeOnBeat(x, z, 2000).map((c) => c.id));
    police.update(dt, p);
    traffic.update(dt, time, { x, z, heading: h, speed: v, mounted: true });
    out.time = time;
    out.maxUnits = Math.max(out.maxUnits, police.units.filter((u) => u.mode === 'chase').length);
    // the officer: on his feet from his car's door to the rider and back, in nothing
    const o = police.officer;
    out.cues.push(...police.drainCues());
    if (o) {
      if (out.officer[out.officer.length - 1] !== o.state) out.officer.push(o.state);
      if (foot) out.worst.step = Math.max(out.worst.step, Math.hypot(o.x - foot.x, o.z - foot.z) / dt);
      foot = { x: o.x, z: o.z };
      if (!['out', 'in'].includes(o.state)) for (const c of traffic.getNearby(o.x, o.z, 7)) {
        const s = Math.sin(c.heading), k = Math.cos(c.heading), dx = o.x - c.x, dz = o.z - c.z;
        out.worst.body = Math.max(out.worst.body, Math.min(c.l! / 2 - Math.abs(dx * s + dz * k), c.w! / 2 - Math.abs(dx * k - dz * s)));
      }
    } else foot = null;
    // (two police cars one in the other, how deep: m)
    const cars = police.units.map((u) => traffic.chaseCar(u.id)).filter((c) => c !== null);
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) out.worst.overlap = Math.max(out.worst.overlap, carsOverlap(cars[a], cars[b]));
    // come or gone in the rider's sight? (not those of the traffic that took up the chase, or went back to their beat)
    const now = new Set(police.units.map((u) => u.id)), beat = new Set(traffic.policeOnBeat(x, z, 2000).map((c) => c.id));
    for (const [id, q] of seen) if (!now.has(id)) {
      seen.delete(id);
      if (!beat.has(id) && inSight(q, p)) out.worst.pop++;
    }
    for (const u of police.units) {
      const c = traffic.chaseCar(u.id);
      if (!c) continue;
      const was = seen.get(u.id);
      if (!was && !patrols.has(u.id) && inSight(c, p)) out.worst.pop++;
      out.worst.wall = Math.max(out.worst.wall, inScenery(c));
      for (const o of traffic.getNearby(c.x, c.z, 9)) if (Math.hypot(o.x - c.x, o.z - c.z) > 0.55) out.worst.car = Math.max(out.worst.car, carsOverlap(c, o));
      if (was) {
        // no jump, no spin: a car
        assert.ok(Math.hypot(c.x - was.x, c.z - was.z) <= 72 * dt, `a police car jumped ${Math.hypot(c.x - was.x, c.z - was.z).toFixed(1)} m`);
        assert.ok(Math.abs(Math.atan2(Math.sin(c.heading - was.h), Math.cos(c.heading - was.h))) < 0.35, 'a police car spun');
      }
      seen.set(u.id, { x: c.x, z: c.z, h: c.heading });
      out.worst.speed = Math.max(out.worst.speed, c.speed);
      if (c.speed > 1 && !onRoadAsphalt(c.x, c.z) && !onOuterRoad(c.x, c.z)) out.worst.offRoad += dt;
      // touching the rider: how hard the police car's own way hits (m/s; not the rider riding into it)
      const dx = x - c.x, dz = z - c.z, fx = Math.sin(c.heading), fz = Math.cos(c.heading);
      if (Math.abs(dx * fx + dz * fz) < 2.95 && Math.abs(dx * fz - dz * fx) < 1.55) {
        const l = Math.hypot(dx, dz) || 1, nx = dx / l, nz = dz / l;
        out.worst.knock = Math.max(out.worst.knock, c.speed * (fx * nx + fz * nz) - Math.max(0, p.vx * nx + p.vz * nz));
      }
      if (u.mode === 'chase') out.worst.close = Math.min(out.worst.close, Math.hypot(c.x - x, c.z - z));
    }
    for (const e of police.drain()) out.events.push({ ...e, at: time });
    if (opts.until && out.events.some((e) => e.type === opts.until && time - e.at >= (opts.after ?? 0))) break;
  }
  return out;
}
const route = (from: P & { heading: number }, to: P, highwayLane: 'right' | 'left' = 'right') => {
  const p = planRoute(from, to, { highwayLane });
  assert.ok(p, `a way from (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
  return p;
};
const solid = (r: Ride, seed: number) => {
  if (process.env.SHOW) console.log(seed, JSON.stringify(r.worst), r.maxUnits, r.time.toFixed(0), r.events.map((e) => e.type).join());
  assert.equal(r.worst.pop, 0, `came or went in the rider's sight ${r.worst.pop} times (seed ${seed})`);
  assert.ok(r.worst.overlap < 0.1, `police cars ${r.worst.overlap.toFixed(2)} m one in the other (seed ${seed})`);
  assert.ok(r.worst.car < 0.1, `${r.worst.car.toFixed(2)} m into a car (seed ${seed})`);
  assert.ok(r.worst.wall < 0.3, `${r.worst.wall.toFixed(2)} m into the scenery (seed ${seed})`);
  assert.ok(r.worst.step < 6.5, `the officer moved at ${r.worst.step.toFixed(1)} m/s (seed ${seed})`);
  assert.ok(r.worst.body < 0.1, `the officer ${r.worst.body.toFixed(2)} m into a car (seed ${seed})`);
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
      // (on the motorway, the papers first)
      const papers = where === 'sur l’autoroute';
      assert.deepEqual(r.officer.filter((s) => s !== 'run').slice(papers ? -7 : -5), ['out', ...(papers ? ['walk', 'talk'] : []), 'stop', 'grab', 'cuff', 'held'], `the officer: ${r.officer}`);
      assert.deepEqual(r.cues.slice(-4), ['door', 'cuffs', 'click', 'click']);
      assert.ok(r.worst.knock < 4.5, `ran into the rider at ${(r.worst.knock * 3.6).toFixed(0)} km/h (seed ${seed})`);
      assert.ok(r.worst.offRoad < 25, `off the road ${r.worst.offRoad.toFixed(0)} s`);
      solid(r, seed);
    }
  });
}

test('pris en chasse pour vitesse ou feu rouge, puis arrêté : papiers et amende partout, jamais les menottes', () => {
  for (const [where, way, kmh, only] of [...places.map((p) => [...p, 'speed'] as const), [...places[0], 'red'] as const]) {
    const r = ride(way(), kmh, { only, stopAt: 16, secs: 100, seed: 11, until: 'arrested' });
    const got = r.events.filter((e) => e.type === 'check' || e.type === 'arrested').map((e) => (e.type === 'check' ? e.what : e.type));
    assert.deepEqual(got, ['start', 'fine'], `${where}: ${r.events.map((e) => e.type)} (${r.officer})`);
    assert.equal(r.police.stars, 0);
    assert.ok(!r.officer.includes('cuff') && r.officer.includes('talk'), `${where}: ${r.officer}`);
    solid(r, 11);
  }
});

test('deux voitures : la distance entre leurs côtés et leurs coins, et le plus court chemin pour sortir', () => {
  const at = (x: number, z: number, deg = 0) => ({ x, z, heading: (deg * Math.PI) / 180, l: 4.8, w: 2 });
  assert.equal(boxPush(at(2.05, 0), at(0, 0)), null);
  assert.equal(boxPush(at(0, 4.85), at(0, 0)), null);
  // across its nose: half a length and half a width
  assert.equal(boxPush(at(0, 3.45, 90), at(0, 0)), null);
  const side = boxPush(at(1.7, 0.5), at(0, 0))!;
  assert.ok(Math.abs(side.deep - 0.3) < 1e-9 && side.nx > 0.99, 'pushed out by the side');
  // a corner in the door (the discs of before missed it)
  assert.ok(carsOverlap(at(2.9, 0, 45), at(0, 0)) > 0.3);
  const a = at(0.4, 3.9, 30), out = boxPush(a, at(0, 0))!;
  assert.ok(carsOverlap({ ...a, x: a.x + out.nx * out.deep, z: a.z + out.nz * out.deep }, at(0, 0)) < 1e-9, 'out of it, once moved that far');
});

test('une voiture de police en travers de l’autoroute : le trafic la voit de loin, freine, ne lui apparaît pas dessus', () => {
  for (const seed of [1, 2, 3]) {
    Math.random = seq(seed * 101);
    const traffic = new TrafficSystem(new THREE.Scene(), false);
    traffic.setDensity(26, 20);
    const f = hwFrame(5000), eye = { x: f.x - f.rx * 40, z: f.z - f.rz * 40, heading: f.h, speed: 0, mounted: true };
    const c = { x: f.x + f.rx * 4.3, z: f.z + f.rz * 4.3, heading: f.h + Math.PI / 2, l: 4.8, w: 2 };
    let id = 0, deep = 0, hit = 0, stopped = 0, came = 0;
    for (let t = 0, end = 200; t < end; t += 1 / 30) {
      if (id && end > 199) end = t + 25;
      // (judged 15 s after a car of its lane came up to it: other draws send them all down the other lane a while)
      if (id && (!came || t - came < 15) && end - t < 1 && t < 320) end += 1;
      // (a gap in the traffic of that side, and there it is)
      const free = () => traffic.getNearby(c.x, c.z, 90).every((o) => { const p = hwProject(o.x, o.z); return !p || p.off < 0 || p.s > 5012 || p.s < 4925; });
      if (!id && t > 8 && free()) id = traffic.chaseSpawn(c.x, getGroundHeight(c.x, c.z), c.z, c.heading, 0);
      traffic.update(1 / 30, t, eye);
      if (!id) continue;
      for (const o of traffic.getNearby(c.x, c.z, 120)) {
        if (o.id === id) continue;
        deep = Math.max(deep, carsOverlap(o, c));
        if (carsOverlap({ ...o, l: o.l! + 1 }, c) > 0) hit = Math.max(hit, o.speed);
        if (o.speed < 0.3 && Math.hypot(o.x - c.x, o.z - c.z) < 12) stopped++;
        const q = hwProject(o.x, o.z);
        const toward = (c.x - o.x) * Math.sin(o.heading) + (c.z - o.z) * Math.cos(o.heading);
        if (q && Math.abs(q.off - 4.3) < 1.2 && toward > 3 && Math.hypot(o.x - c.x, o.z - c.z) < 40) {
          came ||= t;
          // (braked to a crawl behind it, a little way back)
          if (o.speed < 1) stopped++;
        }
      }
    }
    assert.ok(id, 'the police car stood there');
    assert.ok(came > 0, `a car came in its lane (seed ${seed})`);
    assert.ok(deep < 0.05, `${deep.toFixed(2)} m into the police car (seed ${seed})`);
    assert.ok(hit < 1.5, `up against it at ${(hit * 3.6).toFixed(0)} km/h (seed ${seed})`);
    assert.ok(stopped > 0, `cars waited behind it (seed ${seed})`);
  }
});

test('5 étoiles en ville : tous les policiers en service quittent leur ronde, d’autres arrivent, sans se rentrer dedans', () => {
  for (const seed of [3, 11]) {
    const path = route({ x: 0, z: 30, heading: 0 }, { x: 420, z: -330 });
    const r = ride(path, 55, { stars: 5, stopAt: 24, secs: 24, seed });
    assert.ok(r.maxUnits >= ALL_CARS && r.maxUnits <= MAX_CARS, `cars: ${r.maxUnits}`);
    assert.ok(r.worst.knock < 4.5, `ran into the rider at ${(r.worst.knock * 3.6).toFixed(0)} km/h`);
    assert.ok(r.worst.overlap < 0.1 && r.worst.car < 0.1, `police cars ${r.worst.overlap.toFixed(2)} m one in the other, ${r.worst.car.toFixed(2)} m into a car`);
    const end = ride(path, 55, { stars: 5, stopAt: 16, secs: 60, seed, until: 'arrested' });
    assert.ok(end.events.some((e) => e.type === 'arrested'), `arrested (seed ${seed})`);
    assert.ok(end.worst.overlap < 0.1 && end.worst.car < 0.1, `police cars ${end.worst.overlap.toFixed(2)} m one in the other, ${end.worst.car.toFixed(2)} m into a car`);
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
    let took = 0, twice = 0, most = 0, siren = 0, deep = 0, frame: number[] = [];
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
      police.heldT = 0;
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
      // in the rider's game: none of them in a car, though the traffic is the host's (which hears of them a moment late)
      const cars2 = guest.getNearby(at.x, at.z, 200), ids = new Set(police.units.map((u) => u.id));
      for (const a of cars2) if (ids.has(a.id!)) for (const b of cars2) if (a !== b) deep = Math.max(deep, carsOverlap(a, b));
      // the third player sees them where the rider has them (a third of a second late), each one once
      late.push(mine.length);
      for (const t of [host, third]) assert.ok(t.othersPolice().length >= Math.min(...late.slice(-20)), `${t.othersPolice().length} shown of ${mine.length}`);
      const all = third.othersPolice();
      if (all.length > Math.max(...late.slice(-20)) || all.some((a, j) => all.some((b, k) => k > j && Math.hypot(a.x - b.x, a.z - b.z) < 1.4))) twice++;
      // and the host does not send them back
      assert.ok(!host.exportShared(6300, [at]).some((v, k, f) => k % 8 === 0 && f[k + 1] === 1 && time - (since.get(v) ?? time) > 0.7), 'the patrol taken is no longer the host’s');
    }
    assert.ok(most >= 6, `cars after the rider: ${most}`);
    assert.ok(deep < 0.1, `a police car ${deep.toFixed(2)} m in another car`);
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

test('les voitures de police qui arrivent d’en face, ou devant sur l’autoroute, passent sur notre voie et ne nous perdent plus', () => {
  const f = hwFrame(4000);
  const ways: [string, LanePath, number, number[]][] = [
    ['au Quartier des Cèdres', route({ ...resWorld(3, -1500), heading: Math.PI }, resWorld(1400, -4242)), 60, [11, 31]],
    ['sur l’autoroute', route({ x: f.x + f.rx * 4.3, z: f.z + f.rz * 4.3, heading: f.h }, { x: hwFrame(13000).x, z: hwFrame(13000).z }), 118, [11, 23]],
  ];
  for (const [where, way, kmh, seeds] of ways) for (const seed of seeds) {
    const r = ride(way, kmh, { stars: 2, secs: 45, seed });
    solid(r, seed);
    assert.ok(!r.events.some((e) => e.type === 'lost') && r.police.stars > 0, `${where} (seed ${seed}): ${r.events.map((e) => e.type)}`);
  }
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

// --- The side of the road ---------------------------------------------------------------------------------
/** A lane of a road: the point `u` m along it, its heading. Both ways, the same road. */
type Lane = (u: number) => { x: number; y: number; z: number; heading: number };
const line = (x: number, z: number, h: number, off: number): Lane => (u) => {
  const s = Math.sin(h), c = Math.cos(h), px = x + s * u - c * off, pz = z + c * u + s * off;
  return { x: px, z: pz, y: getGroundHeight(px, pz), heading: h };
};
const onHw = (s0: number, side: 1 | -1, off = 4.3): Lane => (u) => {
  const s = s0 + u * side, f = hwFrame(s), o = off * side;
  return { x: f.x + f.rx * o, z: f.z + f.rz * o, y: hwHeight(s), heading: side > 0 ? f.h : f.h + Math.PI };
};
const onMt = (s0: number, side: 1 | -1): Lane => (u) => {
  const f = mtFrame(s0 + u * side), h = Math.atan2(f.dx, f.dz);
  return { x: f.x + f.rx * 1.75 * side, z: f.z + f.rz * 1.75 * side, y: f.y, heading: side > 0 ? h : h + Math.PI };
};
const er = erWorld(145, 0), ced = resWorld(3, -1300), av = resWorld(700, -1800);
/** [where, our lane, the lane in front of it, on the other side (its `u` goes the other way)] */
const roads: [string, Lane, Lane][] = [
  ['une avenue de la ville', line(120, -540, 0, 2.6), line(120, -540, Math.PI, 2.6)],
  ['une rue de la ville, voie des planches', line(-540, 180, Math.PI / 2, 10.6), line(-540, 180, -Math.PI / 2, 10.6)],
  ['l’autoroute A1', onHw(3000, 1), onHw(3000, -1)],
  ['l’autoroute A1 Nord, voie de droite', onHw(-5000, 1, 8.7), onHw(-5000, -1, 8.7)],
  ['Rue des Tilleuls', line(er.x, er.z, Math.PI / 2, 1.75), line(er.x, er.z, -Math.PI / 2, 1.75)],
  ['Boulevard des Cèdres', line(ced.x - 3, ced.z, Math.PI, 3), line(ced.x - 3, ced.z, 0, 3)],
  ['Avenue des Sapins', line(av.x, av.z, Math.PI / 2, 2.25), line(av.x, av.z, -Math.PI / 2, 2.25)],
  ['Route du Mont Givré', onMt(3000, 1), onMt(3000, -1)],
];
const sideOf = (q: ReturnType<Lane>) => roadSideAt(q.x, q.z, q.heading, q.y);
test('le côté de la route : la même voie est du même côté, celle d’en face non, partout ; aux carrefours, la rue où l’on va', () => {
  for (const [where, ours, theirs] of roads) for (const u of [0, 6, 12]) {
    const a = sideOf(ours(u)), b = sideOf(ours(u - 12)), c = sideOf(theirs(-u)), d = sideOf(theirs(-u + 12));
    assert.ok(a && b && c && d, `${where}: on the road`);
    assert.ok(sameSide(a, b, 12) && !acrossRoad(a, b), `${where}: right behind`);
    for (const o of [c, d]) assert.ok(acrossRoad(a, o) && !sameSide(a, o, 12), `${where}: across`);
  }
  // in a crossing: its street is the one it goes along
  const n = roadSideAt(122, -118, 0)!, e = roadSideAt(122, -118, Math.PI / 2)!;
  assert.deepEqual([n.road, e.road], ['X120', 'Z-120']);
  assert.ok(!sameSide(n, e, 5) && !acrossRoad(n, e));
  // on the middle line: both sides; in a park: none
  assert.ok(sameSide(roadSideAt(120.2, -90, 0)!, roadSideAt(116, -80, 0)!, 10) && sameSide(roadSideAt(120.2, -90, 0)!, roadSideAt(124, -80, 0)!, 10));
  assert.equal(roadSideAt(150, -90, 0), null);
  // a slip road has one side only; the bridge is not the highway under it
  const slip = SLIP_ROADS.find((r) => r.kind === 'loop')!, m = slip.pts[slip.pts.length >> 1];
  assert.deepEqual(roadSideAt(m.x, m.z, 0, m.y), { road: slip.id, lat: 0 });
  const over = roadSideAt(IC.x + 5, IC.z + 4, Math.PI / 2, 6.4)!, under = roadSideAt(IC.x + 5, IC.z + 4, 0, 0)!;
  assert.deepEqual([over.road, under.road], ['ACCESS', 'A1']);
  // past a hairpin, the road above is another stretch of it
  const low = mtFrame(3000), up = mtFrame(3400);
  assert.ok(!sameSide(roadSideAt(low.x, low.z, 0)!, roadSideAt(up.x, up.z, 0)!, 40));
});

/** The rider along `ours` at 29 km/h, one police car on its beat where `cop` says (t: s); `w`: what the police knows. */
function beside(ours: Lane, cop: (t: number, u: number) => ReturnType<Lane>, w: Wanted, secs: number) {
  let car = cop(0, 0);
  const beat = {
    chaseWith: () => false, chaseSpawn: () => 0, chaseCar: () => null, chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [],
    policeOnBeat: (x: number, z: number, r: number) => (Math.hypot(car.x - x, car.z - z) <= r ? [{ id: 5, ...car, speed: 14 }] : []),
  };
  const pol = new PoliceSystem(beat, () => true, seq(4)), out: { t: number; type: string }[] = [], log = { seen: 0, across: 0, out };
  pol.wanted = w;
  for (let t = 0; t < secs; t += 1 / 30) {
    const u = t * 8, q = ours(u);
    car = cop(t, u);
    pol.update(1 / 30, { ...q, vx: Math.sin(q.heading) * 8, vz: Math.cos(q.heading) * 8, mounted: true, ragdoll: false, hidden: false, autopilot: false });
    log.seen += pol.seen ? 1 / 30 : 0;
    log.across += pol.across ? 1 / 30 : 0;
    for (const e of pol.drain()) out.push({ t, type: e.type });
  }
  return { ...log, pol };
}
test('de l’autre côté de la route, la police ne nous poursuit pas et ne nous retrouve pas ; sur notre voie, la poursuite repart', () => {
  const two = commit(noWanted(), 'police');
  for (const [where, ours, theirs] of roads) {
    // it goes along with us, across the road, all the way: lost, as if it was not there
    const far = beside(ours, (_t, u) => theirs(-u + 8), two, loseTime(2) + 1);
    assert.deepEqual(far.out.map((e) => e.type), ['lost'], where);
    assert.ok(far.seen === 0 && far.across > loseTime(2) - 1, `${where}: seen ${far.seen.toFixed(1)} s, across ${far.across.toFixed(1)} s`);
    // behind us on our lane: never lost
    const near = beside(ours, (_t, u) => ours(u - 15), two, loseTime(2) + 1);
    assert.deepEqual(near.out, [], where);
    assert.ok(near.seen > loseTime(2) - 1 && near.across === 0, `${where}: seen ${near.seen.toFixed(1)} s`);
    // behind us, then across for 10 s, then behind us again: found, the chase starts again, each time
    const back = beside(ours, (t, u) => (t % 12 < 2 ? ours(u - 15) : theirs(-u + 8)), two, 27);
    assert.deepEqual(back.out.map((e) => [e.type, Math.round(e.t)]), [['found', 12], ['found', 24]], where);
    assert.equal(back.pol.stars, 2);
    // it remembers us: across the road it goes past; on our side it knows us, the stars are back
    const known = { ...noWanted(), fine: 300, offences: { radar: 2 }, returns: 2, returnStars: 2, returnIn: 60 };
    assert.deepEqual(beside(ours, (_t, u) => theirs(-u + 5), known, 10).out, [], where);
    const again = beside(ours, (_t, u) => ours(u - 15), known, 5);
    assert.deepEqual([again.out.map((e) => e.type), again.pol.stars], [['spotted'], 2], where);
  }
  // in a park, off the roads, there is no side: it sees us from its street
  const grass: Lane = (u) => ({ x: 150 + (u % 2) * 0.1, y: 0.3, z: -90, heading: 0 });
  assert.equal(beside(grass, (_t, _u) => line(120, -90, 0, 2.6)(0), two, loseTime(2) + 1).out.length, 0);
});

test('autoroute : un policier sur les voies d’en face ne traverse pas ; un autre arrive derrière nous', () => {
  const ours = onHw(3000, 1), theirs = onHw(3000, -1);
  const taken: number[] = [], beat = (car: () => ReturnType<Lane>) => ({
    chaseWith: (id: number) => (taken.push(id), false), chaseSpawn: () => 0, chaseCar: () => null, chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [],
    policeOnBeat: () => [{ id: 5, ...car(), speed: 14 }],
  });
  for (const [lane, want] of [[(u: number) => theirs(-u), false], [(u: number) => ours(u - 30), true]] as [(u: number) => ReturnType<Lane>, boolean][]) for (const stars of [2, 5]) {
    let u = 0;
    taken.length = 0;
    const pol = new PoliceSystem(beat(() => lane(u)), () => true, seq(4));
    pol.wanted = { ...noWanted(), stars, fine: 100 };
    for (let t = 0; t < 8; t += 1 / 30, u += 1) {
      const q = ours(u);
      pol.update(1 / 30, { ...q, vx: Math.sin(q.heading) * 30, vz: Math.cos(q.heading) * 30, mounted: true, ragdoll: false, hidden: false, autopilot: false });
    }
    assert.equal(taken.length > 0, want, `${stars} stars, ${want ? 'behind' : 'across'}`);
  }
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

test('feu rouge devant un policier : 1 étoile, il prend le joueur en chasse ; au vert, au jaune, sans témoin ou sous l’autopilote : rien', () => {
  const heading = 0, light = (want: string) => {
    for (let time = 0; time < SIGNAL_CYCLE; time += 0.5) if ([0, 0.5].every((d) => getSignal(0, BLOCK_SIZE, 'ns', time + d) === want)) return time;
    throw new Error(`no ${want}`);
  };
  const cross = (colour: string, opts: { cop?: number; autopilot?: boolean; walk?: boolean; kmh?: number; back?: boolean } = {}) => {
    const time = light(colour), cars = [{ id: 1, x: 9, y: 0, z: BLOCK_SIZE + (opts.cop ?? 20), heading: Math.PI, speed: 0, chase: false }];
    const pol = new PoliceSystem({
      policeOnBeat: (x, z, r) => cars.filter((c) => !c.chase && Math.hypot(c.x - x, c.z - z) <= r), chaseWith: (id) => (cars[id - 1].chase = true),
      chaseSpawn: () => 0, chaseCar: (id) => (cars[id - 1].chase ? cars[id - 1] : null), chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [],
    }, () => true, seq(2), { solid: () => false, people: () => [], ranRed: (a, b) => ranRedLight(a, b, time) });
    const v = (opts.kmh ?? 35) / 3.6, ev: PoliceEvent[] = [];
    // (over the stop line, into the junction and through it)
    for (let s = -30; s < 20; s += v / 30) {
      pol.update(1 / 30, { x: -9, z: BLOCK_SIZE + s, y: 0, heading, vx: 0, vz: v, mounted: !opts.walk, ragdoll: false, hidden: false, autopilot: Boolean(opts.autopilot) });
      ev.push(...pol.drain());
    }
    return { ev: ev.map((e) => (e.type === 'offence' ? e.offence : e.type)), stars: pol.stars, chased: cars[0].chase, hurt: ev };
  };
  const r = cross('red');
  assert.deepEqual([r.ev, r.stars, r.chased], [['red'], 1, true]);
  for (const [what, o] of [['green', cross('green')], ['amber', cross('yellow')], ['nobody there', cross('red', { cop: 120 })], ['autopilot', cross('red', { autopilot: true })], ['on foot', cross('red', { walk: true })]] as const) assert.deepEqual([o.ev, o.stars], [[], 0], what);
  // each junction, each way: only when its own light is red
  for (const h of [0, 1, 2, 3]) {
    const fx = [0, 1, 0, -1][h], fz = [1, 0, -1, 0][h];
    for (let time = 0; time < SIGNAL_CYCLE; time += 1) {
      const at = (s: number) => ({ x: 2 * BLOCK_SIZE + fx * s - fz * 9, z: BLOCK_SIZE + fz * s + fx * 9 });
      let n = 0;
      for (let s = -40; s < 40; s += 0.7) if (ranRedLight(at(s), at(s + 0.7), time)) n++;
      assert.equal(n, getSignal(2 * BLOCK_SIZE, BLOCK_SIZE, fx ? 'ew' : 'ns', time) === 'red' ? 1 : 0, `way ${h}, ${time} s`);
    }
  }
  assert.equal(fineOf('red'), 150);
});

test('les voitures de police s’en vont sans disparaître sous les yeux du joueur (en ville, aux Érables)', () => {
  for (const [, way, kmh] of places.slice(0, 2)) for (const seed of [3, 11]) {
    const r = ride(way(), kmh, { stars: 3, stopAt: 14, secs: 120, seed, until: 'arrested', after: 40 });
    assert.ok(r.events.some((e) => e.type === 'arrested'));
    solid(r, seed);
  }
});

test('l’agent à pied : il court au joueur, le remet dans sa voiture s’il fuit, ne saute jamais, le relâche après l’amende', () => {
  /** A stopped police car 8 m from the rider, who does as `move` says; what is in the way: `things`. */
  const scene = (move: (o: PoliceSystem['officer'], time: number) => { vx?: number; vz?: number; x?: number; z?: number; mounted?: boolean; ragdoll?: boolean; hidden?: boolean }, secs: number, build?: (w: CollisionWorld) => void, reset = Infinity, things: { x: number; z: number; heading: number; l: number; w: number }[] = []) => {
    const w = new CollisionWorld(), box: Contact[] = [];
    build?.(w);
    const car = { id: 1, x: 0, y: 0, z: 0, heading: 0, speed: 0, l: 4.6, w: 1.9 };
    let free = true, done = Infinity;
    const pol = new PoliceSystem({
      policeOnBeat: () => (free ? [car] : []), chaseWith: () => !(free = false), chaseSpawn: () => 0, chaseCar: () => (free ? null : car),
      chaseMove: (_id, x, z, heading, speed) => void Object.assign(car, { x, z, heading, speed }), chaseSiren: () => {}, chaseEnd: () => false, getNearby: () => [car],
    }, () => true, seq(5), { solid: (q, r, y) => w.resolveCircle(q, r, y, box) > 0, people: () => [], things: () => things });
    const p: PoliceRider = { x: 0, y: 0, z: 8, heading: 0, vx: 0, vz: 0, mounted: true, ragdoll: false, hidden: false, autopilot: false };
    const states: string[] = [], events: { type: string; at: number }[] = [], cues: string[] = [];
    let was: P | null = null, parked: P | null = null, fastest = 0, gap = 0, turned = 0, at = NaN, away = 0;
    for (let time = 0; time < secs; time += 1 / 60) {
      if (time > 0.2 && pol.stars < 2 && !events.length) pol.wanted = commit(pol.wanted, 'police');
      const o0 = pol.officer;
      Object.assign(p, { mounted: true, ragdoll: false, hidden: false, vx: 0, vz: 0 }, move(o0, time));
      if (o0?.rider) Object.assign(p, o0.rider, { vx: 0, vz: 0, mounted: false });
      p.x += p.vx / 60;
      p.z += p.vz / 60;
      pol.update(1 / 60, p);
      const o = pol.officer;
      if (o && states[states.length - 1] !== o.state) states.push(o.state);
      if (o && was) fastest = Math.max(fastest, Math.hypot(o.x - was.x, o.z - was.z) * 60);
      was = o ? { x: o.x, z: o.z } : null;
      if (o?.state === 'cuff') {
        at = Math.min(Number.isNaN(at) ? Infinity : at, time);
        gap = Math.max(gap, Math.abs(Math.hypot(o.x - o.rider!.x, o.z - o.rider!.z) - 0.7));
        turned = Math.max(turned, Math.abs(Math.sin(o.heading - o.rider!.heading)), Math.abs(Math.sin(o.heading - Math.atan2(o.rider!.x - o.x, o.rider!.z - o.z))));
      }
      if (o) away = Math.max(away, Math.hypot(car.x - (parked ??= { x: car.x, z: car.z }).x, car.z - parked.z));
      else parked = null;
      cues.push(...pol.drainCues());
      for (const e of pol.drain()) {
        events.push({ type: e.type, at: time });
        if (e.type === 'arrested') done = time;
      }
      if (time > done + reset) {
        pol.reset();
        done = Infinity;
      }
    }
    assert.ok(fastest < 6, `never a jump: ${fastest.toFixed(1)} m/s`);
    assert.ok(away < 0.6, 'his car waits for him');
    return { states, events, cues, gap, turned, at, pol, car };
  };
  const full = ['out', 'run', 'stop', 'grab', 'cuff', 'held'];
  // stopped: arrested, right behind the rider and facing the same way; the fine answered: back in the car
  const a = scene(() => ({}), 30, undefined, 1);
  assert.deepEqual(a.states, [...full, 'back', 'in']);
  assert.deepEqual(a.cues, ['door', 'cuffs', 'click', 'click', 'door']);
  assert.deepEqual(a.events.map((e) => e.type), ['arrested']);
  assert.ok(a.gap < 0.01 && a.turned < 0.01, `0.7 m behind (${a.gap}), the same way (${a.turned})`);
  assert.ok(Math.abs(a.events[0].at - a.at - CUFF_SECS) < 0.1, 'the fine once the handcuffs are on');
  assert.ok(a.events[0].at < 14, `${a.events[0].at.toFixed(1)} s in all`);
  assert.equal(a.pol.officer, null);
  // the fine not answered yet: he holds them
  assert.deepEqual(scene(() => ({}), 30).states, full);
  // the board set down between them: he stands clear of it, still right behind the rider
  const board = { x: 0, z: 6.75, heading: Math.PI / 2, l: 1.4, w: 0.7 };
  const by = scene(() => ({ mounted: false }), 30, undefined, Infinity, [board]);
  assert.deepEqual(by.states, full);
  assert.ok(by.gap < 0.01 && by.turned < 0.01);
  const o = by.pol.officer!;
  assert.ok(Math.abs(o.z - board.z) > 0.6 || Math.abs(o.x - board.x) > 0.95, `on the board (${o.x.toFixed(2)}, ${o.z.toFixed(2)})`);
  // a wall between them: round it
  assert.deepEqual(scene(() => ({}), 30, (w) => w.addBox(-3, 3, 4.5, 5, 3, 'building')).states, full);
  // knocked down: he waits for them to be on their feet
  const down = scene((o, time) => ({ ragdoll: time < 5 }), 30);
  assert.deepEqual(down.states, full);
  // riding off as he runs up: back to his car, no arrest
  let off = false;
  const flee = scene((o) => ((off ||= o?.state === 'run') ? { vz: 14 } : {}), 20);
  assert.deepEqual(flee.states, ['out', 'run', 'back', 'in']);
  assert.equal(flee.events.filter((e) => e.type === 'arrested').length, 0);
  // running away on foot: caught
  assert.ok(scene((o) => (o && !o.holding && o.state === 'run' ? { mounted: false, vz: 4.8 } : { mounted: false }), 60).states.includes('cuff'));
  // taken elsewhere (into a shop, back home…) as he runs: he goes back; nothing more
  assert.deepEqual(scene((o, time) => ({ hidden: time > 1.6 }), 20).states, ['out', 'run', 'back', 'in']);
  // no way to them (walled in): arrested all the same after a while, and he goes back
  const shut = scene(() => ({}), 40, (w) => {
    w.addBox(-3, 3, 4.5, 5, 3, 'building');
    w.addBox(-3, 3, 11, 11.5, 3, 'building');
    w.addBox(-3.5, -3, 4.5, 11.5, 3, 'building');
    w.addBox(3, 3.5, 4.5, 11.5, 3, 'building');
  });
  assert.ok(!shut.states.includes('cuff') && shut.events.some((e) => e.type === 'arrested') && shut.states[shut.states.length - 1] !== 'run', `${shut.states}`);
});

test('une voiture de police est arrêtée par un mur, un poteau, un camion ; elle fait le tour, sans saut', () => {
  // the rider went through a gap in a wall, too narrow for a car; round the wall there is room
  for (const what of ['wall', 'pole', 'truck'] as const) {
    const w = new CollisionWorld(), hitBox: Contact[] = [];
    if (what === 'wall') {
      w.addBox(-12, -0.6, 30, 31, 5, 'building');
      w.addBox(0.6, 12, 30, 31, 5, 'building');
    }
    if (what === 'pole') w.addCircle(0.3, 30, 0.2, 6, 'pole');
    const truck = { x: 0, z: 30, heading: Math.PI / 2, speed: 0, l: 8, w: 2.4 }, there = what === 'truck' ? [truck] : [];
    const car = { id: 1, x: 0, y: 0, z: -10, heading: 0, speed: 0 };
    let free = true;
    const los = (a: P, b: P, y: number) => {
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      return d < 0.5 || w.castRay(a.x, a.z, dx / d, dz / d, d, 0.15, y) >= d - 0.4;
    };
    const pol = new PoliceSystem({
      policeOnBeat: () => (free ? [car] : []), chaseWith: () => !(free = false), chaseSpawn: () => 0, chaseCar: () => (free ? null : car),
      chaseMove: (_id, x, z, heading, speed) => void Object.assign(car, { x, z, heading, speed }), chaseSiren: () => {}, chaseEnd: () => true,
      getNearby: (x, z, r) => there.filter((o) => Math.hypot(o.x - x, o.z - z) <= r), 
    }, los, seq(5), { solid: (q, r, y) => w.resolveCircle(q, r, y, hitBox) > 0, people: () => [] });
    let near = Infinity;
    for (let time = 0, z = 6; time < 40; time += 1 / 30) {
      const v = z < 60 ? 9 : 0;
      z += v / 30;
      const was = { ...car };
      if (time > 0.5 && pol.stars < 3) pol.wanted = commit(pol.wanted, 'police');
      pol.update(1 / 30, { x: 0, y: 0, z, heading: 0, vx: 0, vz: v, mounted: true, ragdoll: false, hidden: false, autopilot: false });
      assert.ok(Math.hypot(car.x - was.x, car.z - was.z) < 2.4, `${what}: a jump of ${Math.hypot(car.x - was.x, car.z - was.z).toFixed(1)} m`);
      for (const k of [1.35, 0, -1.35]) {
        const q = { x: car.x + Math.sin(car.heading) * k, z: car.z + Math.cos(car.heading) * k }, a = { ...q };
        w.resolveCircle(q, 0.95, 0.35, hitBox);
        assert.ok(Math.hypot(q.x - a.x, q.z - a.z) < 0.35, `${what}: into it`);
        if (there.length) assert.ok(Math.hypot(Math.max(Math.abs(a.x) - 4, 0), Math.max(Math.abs(a.z - 30) - 1.2, 0)) > 0.45, `into the truck (${a.x.toFixed(1)}, ${(a.z - 30).toFixed(1)})`); // (its rounded corners)
      }
      near = Math.min(near, Math.hypot(car.x, car.z - z));
      if (pol.drain().some((e) => e.type === 'arrested')) near = 0;
    }
    assert.ok(near < 12, `${what}: gets to the rider all the same (${near.toFixed(0)} m)`);
  }
});

if (failed) {
  console.error(`\n${failed} test(s) en échec`);
  process.exit(1);
}
console.log('\nPolice : tout est bon');
