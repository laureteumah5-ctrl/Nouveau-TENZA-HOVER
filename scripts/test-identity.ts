// The police's description of the rider (engine/PoliceDescription), the identity
// card (systems/IdentityCard), the check on the motorway (engine/IdentityCheck
// in engine/PoliceSystem) and the films (engine/CinemaCamera, PoliceFilm).
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DEFAULT_LOOK, encodeLook, type CharacterLook } from '../src/data/character';
import { HW_FAST_MIN, HW_HALF_WIDTH, HW_LANE_OFFSETS, HW_RIGHT_MIN, hwFrame, hwHeight, hwPoint, hwProject } from '../src/data/highway';
import { CHECK_MAX, CHECK_SECS, IdentityCheck, LEAVE_STARS, POLICE_MIN_KMH, POLICE_MIN_LEFT_KMH, REFUSE_STARS, SLOW_DUE, SLOW_FINE, SLOW_JOIN, SLOW_WARN, SlowWatch, highwayWay, papersFirst, photoFine, policeMinKmh, type CheckCase, type CheckInput, type CheckOutcome, type SlowRide } from '../src/game/engine/IdentityCheck';
import { PoliceDescription, RECOGNISE, appearanceOf, disguise, sanitizeAppearance, type Appearance } from '../src/game/engine/PoliceDescription';
import { CHASE_AGAIN, CHASE_SECS, ChaseOpening, SKIP_FROM, chaseShot, checkShot, cinemaBars, cinemaPose, filmFov, type CinemaPose, type CinemaShot } from '../src/game/engine/CinemaCamera';
import { ASIDE, PoliceFilm, pullAside } from '../src/game/engine/PoliceFilm';
import { CHECK_AGAIN, PoliceSystem, type PoliceEvent, type PoliceRider } from '../src/game/engine/PoliceSystem';
import { TrafficSystem } from '../src/game/engine/TrafficSystem';
import { NOT_YOU, RENEW_PRICE, faceDiff, looksLikeCard, matchesCard, photograph, renewPhoto, sanitizeIdCard, withIdCard } from '../src/systems/IdentityCard';
import { MAX_FINE, commit, fineOf, loseTime, noWanted, sanitizeWanted, type Offence } from '../src/systems/Wanted';
import { applyPolice } from '../src/systems/policeNotices';
import { createDefaultGameState, loadGame, saveGame } from '../src/systems/SaveSystem';
import { IDENTITY_TRANSLATIONS } from '../src/utils/i18n_identity';
import type { GameState } from '../src/types';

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
const seq = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const DT = 1 / 30;
const look = (o: Partial<CharacterLook>): CharacterLook => ({ ...DEFAULT_LOOK, ...o });
// (colours of the shop: the others are not kept)
const HAIR = '#2563eb', JACKET = '#b91c1c', PANTS = '#e5e7eb', SKIN = '#ffdbac', SHOES = '#2563eb', GLOVES = '#22d3ee';
const plain = appearanceOf(DEFAULT_LOOK, [], 3), clothes = appearanceOf(look({ jacket: JACKET, pants: PANTS }), [], 3), board = appearanceOf(DEFAULT_LOOK, [], 5), both = appearanceOf(look({ jacket: JACKET }), [], 5);

// --- The identity card ---------------------------------------------------------------------------------
test('carte d’identité : faite au premier chargement, une seule fois ; une ancienne sauvegarde reste telle quelle', () => {
  const s0 = createDefaultGameState();
  assert.equal(s0.idCard, undefined);
  const s1 = withIdCard({ ...s0, characterLook: look({ hair: HAIR }), equippedAccessoryIds: [2, 8] }, seq(5));
  assert.match(s1.idCard!.no, /^TZ-\d{4}-\d{4}$/);
  assert.deepEqual([s1.idCard!.look.hair, s1.idCard!.gear], [HAIR, [8]]);
  assert.equal(withIdCard({ ...s1, characterLook: look({ skin: SKIN }) }).idCard, s1.idCard);
  assert.deepEqual(sanitizeIdCard(JSON.parse(JSON.stringify(s1.idCard))), s1.idCard);
  for (const bad of [null, 3, {}, { no: '<b>' }, { no: 'TZ-1-2' }]) assert.equal(sanitizeIdCard(bad), null);
  // the save: with it, and without
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  saveGame(s0);
  assert.equal('idCard' in loadGame(null).state, false, 'an old save gets no card by itself');
  saveGame(s1);
  assert.deepEqual(loadGame(null).state.idCard, s1.idCard);
});

test('la photo : une chose changée passe, deux non ; les cheveux ne comptent pas sous un casque ; chaussures et pantalon jamais', () => {
  const card = { look: look({}), gear: [] as number[] };
  assert.equal(NOT_YOU, 2);
  assert.deepEqual(faceDiff(card, look({}), []), []);
  assert.ok(matchesCard(card, look({ jacket: JACKET }), [2]));
  assert.ok(matchesCard(card, look({ hair: HAIR, shoes: SHOES, pants: PANTS, gloves: GLOVES }), []));
  assert.deepEqual(faceDiff(card, look({ jacket: JACKET, hair: HAIR }), []), ['hair', 'jacket']);
  assert.ok(!matchesCard(card, look({ jacket: JACKET, hair: HAIR }), []));
  assert.ok(matchesCard(card, look({ hair: HAIR }), [0]), 'under a helmet: only the helmet');
  assert.ok(!matchesCard(card, look({ jacket: JACKET }), [0]));
});

test('refaire la photo : payée, refusée si on est recherché ou sans argent ; le numéro reste', () => {
  const s = { ...withIdCard({ ...createDefaultGameState(), money: 100 }), characterLook: look({ skin: SKIN, jacket: JACKET }) } as GameState;
  assert.ok(!looksLikeCard(s));
  const r = renewPhoto(s);
  assert.ok(r.ok);
  assert.deepEqual([r.ok && r.state.money, r.ok && r.state.idCard!.no, r.ok && looksLikeCard(r.state)], [100 - RENEW_PRICE, s.idCard!.no, true]);
  assert.deepEqual(renewPhoto({ ...s, wanted: { fine: 1, offences: {}, returns: 1, returnStars: 1 } }), { ok: false, reason: 'wanted' });
  assert.deepEqual(renewPhoto({ ...s, money: 3 }), { ok: false, reason: 'funds' });
});

// --- The description -------------------------------------------------------------------------------------
test('signalement : changer de tenue ou de planche hors de vue ; sous ses yeux, rien ; l’ancienne tenue est reconnue', () => {
  assert.deepEqual([disguise(plain, plain), disguise(plain, clothes), disguise(plain, board), disguise(plain, both)], [0, 1, 1, 2]);
  assert.equal(disguise(plain, appearanceOf(look({ shoes: SHOES }), [], 3)), 0, 'shoes alone: nobody notices');
  const d = new PoliceDescription(), far = () => false, near = () => true;
  assert.equal(d.update(clothes, false, far, false), null, 'not wanted: no description');
  assert.equal(d.update(plain, true, far, true), null);
  assert.equal(d.update(both, true, far, false), 'changed');
  assert.equal(d.level, 2);
  assert.equal(d.update(both, true, far, false), null, 'told once');
  assert.equal(d.update(plain, true, far, false), 'back');
  assert.equal(d.level, 0);
  d.update(clothes, true, near, true);
  assert.equal(d.level, 0, 'before its eyes: the new look is the description');
  assert.equal(d.update(plain, true, far, false), 'changed', 'now the old one is the disguise');
  // recognised all the same: described as they are
  d.update(plain, true, far, true);
  assert.equal(d.level, 0);
  const saved = sanitizeAppearance(JSON.parse(JSON.stringify(clothes)));
  assert.deepEqual(saved, clothes);
  for (const bad of [null, 'x', {}, { look: 5 }]) assert.equal(sanitizeAppearance(bad), null);
});

/** One police car standing where `at` says, and a rider going 8 m/s on the motorway. */
const lane = (s: number, off: number) => {
  const p = hwPoint(s, off), f = hwFrame(s), w = Math.sign(off);
  return { x: p.x, y: hwHeight(s), z: p.z, heading: Math.atan2(f.fx * w, f.fz * w) };
};
const RIGHT = Math.abs(HW_LANE_OFFSETS[1]), LEFT = Math.abs(HW_LANE_OFFSETS[0]);
function watch(o: { behind: number; secs: number; w: ReturnType<typeof noWanted>; as: (t: number) => Appearance; seen?: Appearance }) {
  let car = lane(3000 - o.behind, RIGHT);
  const pol = new PoliceSystem({
    chaseWith: () => false, chaseSpawn: () => 0, chaseCar: () => null, chaseMove: () => {}, chaseSiren: () => {}, chaseEnd: () => true, getNearby: () => [],
    policeOnBeat: (x, z, r) => (Math.hypot(car.x - x, car.z - z) <= r ? [{ id: 5, ...car, speed: 8 }] : []),
  }, () => true, seq(4));
  pol.restore(null);
  pol.wanted = o.w;
  pol.desc.known = o.seen ?? plain;
  const events: { t: number; type: string }[] = [];
  for (let t = 0; t < o.secs; t += DT) {
    const q = lane(3000 + 8 * t, RIGHT);
    car = lane(3000 + 8 * t - o.behind, RIGHT);
    pol.update(DT, { ...q, vx: Math.sin(q.heading) * 8, vz: Math.cos(q.heading) * 8, mounted: true, ragdoll: false, hidden: false, autopilot: false, appearance: o.as(t) });
    for (const e of pol.drain()) events.push({ t, type: e.type });
  }
  return { pol, events };
}
test('déguisé, la police reconnaît de moins loin, plus lentement, et abandonne plus tôt', () => {
  assert.ok(RECOGNISE[0].sight > RECOGNISE[1].sight && RECOGNISE[1].sight > RECOGNISE[2].sight);
  const two = () => commit(noWanted(), 'police'), known = () => ({ ...noWanted(), fine: 300, offences: { radar: 2 }, returns: 2, returnStars: 2, returnIn: 60 });
  // known to the police, a car 12 m behind: recognised soon as described, later in other clothes, never at that distance with both changed
  const at = (as: Appearance) => watch({ behind: 12, secs: 12, w: known(), as: () => as }).events.find((e) => e.type === 'spotted')?.t ?? Infinity;
  const [t0, t1, t2] = [at(plain), at(clothes), at(both)];
  assert.ok(t0 < 1, `${t0}`);
  assert.ok(t1 > t0 * 2 && t1 < 5, `${t1}`);
  assert.equal(t2, Infinity);
  // lost sooner (no car near)
  const lost = (as: Appearance) => watch({ behind: 400, secs: loseTime(2) + 2, w: two(), as: () => as }).events.find((e) => e.type === 'lost')?.t ?? Infinity;
  const [l0, l1, l2] = [lost(plain), lost(clothes), lost(both)];
  assert.ok(Math.abs(l0 - loseTime(2)) < 0.3 && Math.abs(l1 - loseTime(2) * RECOGNISE[1].lose) < 0.3 && Math.abs(l2 - loseTime(2) * RECOGNISE[2].lose) < 0.3, `${l0} ${l1} ${l2}`);
  // changed right in front of the car behind: it still knows them
  const eyes = watch({ behind: 12, secs: 6, w: two(), as: (t) => (t < 2 ? plain : both) });
  assert.deepEqual([eyes.events, eyes.pol.desc.level, eyes.pol.seen], [[], 0, true]);
});
test('le signalement est gardé avec la partie seulement s’il sert ; une vieille mémoire est lue comme avant', () => {
  const r = watch({ behind: 400, secs: 1, w: commit(noWanted(), 'police'), as: () => both });
  assert.deepEqual(r.pol.memory!.desc, plain);
  assert.deepEqual(sanitizeWanted(JSON.parse(JSON.stringify(r.pol.memory)))!.desc, plain);
  assert.equal('desc' in watch({ behind: 400, secs: 1, w: commit(noWanted(), 'police'), as: () => plain }).pol.memory!, false);
  const old = { returns: 2, returnStars: 2, fine: 300, offences: { radar: 1 } };
  assert.deepEqual(sanitizeWanted(old), old);
});

// --- Too slow --------------------------------------------------------------------------------------------
test('minimum de l’autoroute : 60 km/h, 110 sur la voie de gauche, rien sur la bande d’arrêt ni en ville', () => {
  const at = (off: number) => policeMinKmh(hwPoint(3000, off).x, hwPoint(3000, off).z);
  const fast = [LEFT, RIGHT].map((o) => at(o));
  assert.deepEqual([...fast].sort((a, b) => a - b), [POLICE_MIN_KMH, POLICE_MIN_LEFT_KMH]);
  assert.deepEqual([POLICE_MIN_KMH, POLICE_MIN_LEFT_KMH, HW_RIGHT_MIN], [60, HW_FAST_MIN, 6]);
  assert.equal(at(ASIDE), 0);
  assert.equal(policeMinKmh(0, 0), 0);
  assert.deepEqual([highwayWay(hwPoint(3000, 6).x, hwPoint(3000, 6).z), highwayWay(hwPoint(3000, -6).x, hwPoint(3000, -6).z)], [1, -1]);
});
const slowFor = (r: Partial<SlowRide> | ((t: number) => Partial<SlowRide>), secs: number) => {
  const w = new SlowWatch();
  let told = Infinity, due = Infinity, n = 0;
  for (let t = 0; t < secs; t += DT) {
    if (w.update(DT, { min: 60, topKmh: 110, kmh: 40, excused: false, ...(typeof r === 'function' ? r(t) : r) }) === 'warn') {
      n++;
      told = Math.min(told, t);
    }
    if (w.due) due = Math.min(due, t);
  }
  return { told, due, n };
};
test('trop lent : prévenu d’abord, contrôlé après 15 s ; planche sous 60 tout de suite ; bouchon, panne, neige, bretelle : jamais', () => {
  const a = slowFor({}, 40);
  assert.ok(Math.abs(a.told - SLOW_JOIN - SLOW_WARN) < 0.2 && Math.abs(a.due - SLOW_JOIN - SLOW_DUE) < 0.2 && a.n === 1, JSON.stringify(a));
  const b = slowFor({ topKmh: 45, kmh: 45 }, 40);
  assert.ok(b.told < 2 && Math.abs(b.due - SLOW_DUE) < 0.2 && b.n === 1, JSON.stringify(b));
  for (const [why, r] of Object.entries<Partial<SlowRide>>({ jam: { excused: true }, fast: { kmh: 90 }, 'nearly 60': { kmh: 54 }, ramp: { min: 0 }, 'weak but held up': { topKmh: 45, excused: true } })) assert.deepEqual([slowFor(r, 60).told, slowFor(r, 60).due], [Infinity, Infinity], why);
  assert.equal(slowFor({ min: 110, kmh: 90 }, 40).n, 1, 'left lane');
  assert.equal(slowFor((t) => ({ kmh: t < 16 ? 40 : 80 }), 60).due, Infinity, 'speeding up after the warning');
});

// --- The check, step by step -------------------------------------------------------------------------------
/** A check with everyone where they should be; `at` acts at the start of a step. */
function steps(o: { of?: CheckCase; foot?: boolean; matches?: boolean; wanted?: boolean; act?: (k: IdentityCheck, i: CheckInput) => void; secs?: number }) {
  const k = new IdentityCheck(1, o.of), i: CheckInput = { x: 0, z: 0, speed: 0, mounted: !o.foot, down: false, car: true, carBy: true, officer: 'in', matches: o.matches ?? true, wanted: o.wanted ?? false };
  const seen: string[] = [];
  let out: CheckOutcome | null = null, t = 0;
  for (; t < (o.secs ?? 200) && !out; t += DT) {
    if (seen[seen.length - 1] !== k.phase) seen.push(k.phase);
    i.officer = k.phase === 'stop' ? 'in' : k.phase === 'walk' ? (k.t > 2 ? 'here' : 'coming') : 'here';
    o.act?.(k, i);
    out = k.update(DT, i);
  }
  return { k, out, seen: seen.join(' '), t };
}
test('contrôle : papiers en règle, petite amende ; sans réponse aussi ; recherché, arrêté', () => {
  const ok = steps({ act: (k) => k.phase === 'ask' && k.answer('papers') });
  assert.deepEqual([ok.out, ok.seen, ok.k.fine], ['fine', 'stop walk ask card face ok', SLOW_FINE]);
  const mute = steps({});
  assert.deepEqual([mute.out, mute.seen], ['fine', ok.seen]);
  assert.ok(mute.t < CHECK_MAX);
  const w = steps({ wanted: true });
  assert.deepEqual([w.out, w.seen], ['arrest', 'stop walk ask card face known']);
});
test('contrôle : pas la même tête, descendre : vérification, nouvelle photo ; recherché, arrêté ; le temps passé, on le fait descendre', () => {
  const off = (k: IdentityCheck, i: CheckInput) => void (k.phase === 'getoff' && k.t > 1 && (i.mounted = false));
  const a = steps({ matches: false, act: off });
  assert.deepEqual([a.out, a.seen, a.k.fine, a.k.photo], ['fine', 'stop walk ask card face getoff verify ok', SLOW_FINE + photoFine(SLOW_FINE), true]);
  const b = steps({ matches: false, wanted: true, act: off });
  assert.deepEqual([b.out, b.seen], ['arrest', 'stop walk ask card face getoff verify known']);
  const late = steps({ matches: false, act: (k, i) => void (k.helpOff && (i.mounted = false)) });
  assert.equal(late.out, 'fine');
});
test('contrôle après un excès de vitesse : amende normale si on ressemble, au moins doublée sinon, avec ce qu’on a fait', () => {
  const of: CheckCase = { why: 'chase', fine: 220, offences: { radar: 1 }, stars: 2 };
  const same = steps({ of }), other = steps({ of, matches: false, act: (k, i) => void (k.phase === 'getoff' && (i.mounted = false)) }), foot = steps({ of, matches: false, foot: true });
  assert.deepEqual([same.out, same.k.fine, same.k.offences], ['fine', 220, { radar: 1 }]);
  assert.deepEqual([other.out, other.k.fine, other.k.offences], ['fine', 440, { radar: 1, papers: 1 }]);
  assert.deepEqual([foot.out, foot.k.fine, foot.seen], ['fine', 440, 'stop walk ask card face stranger verify ok'], 'on foot: nobody has them get off a board');
  for (const fine of [40, 60, 300, 900]) assert.ok(photoFine(fine) >= Math.max(100, fine));
  assert.equal(steps({ of: { ...of, fine: 4000 }, matches: false, foot: true }).k.fine, MAX_FINE);
  // leaving: never fewer stars than they had
  for (const stars of [1, 2, 3, 4]) {
    const r = steps({ of: { ...of, stars }, act: (k) => k.phase === 'ask' && k.answer('leave') });
    assert.ok(r.out === 'flee' && r.k.stars >= Math.max(LEAVE_STARS, stars), `${stars} → ${r.k.stars}`);
  }
  const m = lane(3000, RIGHT);
  assert.deepEqual([papersFirst({ radar: 1 }, 0, 30), papersFirst({ speed: 1, vehicle: 1 }, 0, 30), papersFirst({ vehicle: 1 }, 0, 30), papersFirst({ red: 1 }, 0, 30), papersFirst({ vehicle: 1 }, m.x, m.z)], [true, true, false, false, true]);
});
test('contrôle : partir à chaque étape lance la poursuite, 3 étoiles si on devait descendre, 2 sinon', () => {
  for (const at of ['stop', 'walk', 'ask', 'card', 'face'] as const) {
    const r = steps({ act: (k, i) => {
      i.speed = at === 'stop' ? 9 : 0;
      if (k.phase === at && k.t > 0.5) k.answer('leave');
    } });
    assert.deepEqual([r.out, r.k.stars], ['flee', LEAVE_STARS], at);
  }
  const known = steps({ wanted: true, act: (k) => k.phase === 'known' && k.answer('leave') });
  assert.deepEqual([known.out, known.k.stars], ['flee', LEAVE_STARS]);
  const button = steps({ matches: false, act: (k) => k.phase === 'getoff' && k.answer('leave') });
  assert.deepEqual([button.out, button.k.stars], ['flee', REFUSE_STARS]);
  const ride = steps({ matches: false, act: (k, i) => void (k.phase === 'getoff' && (i.speed = 5)) });
  assert.deepEqual([ride.out, ride.k.stars, REFUSE_STARS], ['flee', 3, 3]);
});
test('contrôle : jamais bloqué (voiture ou agent parti, chute, téléporté, personne ne vient)', () => {
  assert.equal(steps({ act: (k, i) => void (k.phase === 'card' && (i.car = false)) }).out, 'void');
  assert.equal(steps({ act: (k, i) => void (k.phase === 'ask' && k.t > 1 && (i.officer = 'gone')) }).out, 'void');
  assert.equal(steps({ act: (_k, i) => void (i.down = true) }).out, 'void');
  assert.equal(steps({ act: (k, i) => void (k.phase === 'face' && (i.x = 500)) }).out, 'void');
  const none = steps({ act: (_k, i) => void (i.carBy = false) });
  assert.ok(none.out === 'void' && none.t < CHECK_SECS.stop + 1);
  const walk = steps({ act: (k, i) => void (k.phase === 'walk' && (i.officer = 'coming')) });
  assert.ok(walk.out === 'void' && walk.t < CHECK_SECS.stop + CHECK_SECS.walk + 1);
  const stay = steps({ matches: false });
  assert.ok(stay.out === 'void' && stay.t <= CHECK_MAX + 1, `never off the board: ${stay.out} ${stay.t}`);
});

// --- The whole of it, in the police system -----------------------------------------------------------------
interface Play { events: PoliceEvent[]; pol: PoliceSystem; film: PoliceFilm; phases: string; states: string; off: number; shots: string[]; car: { x: number; z: number }; p: PoliceRider; bump: number; openings: number }
/** A rider at 40 km/h on the right lane, a patrol 45 m behind; `act` plays. */
function play(o: { secs: number; act?: (p: PoliceSystem, r: PoliceRider & { v: number }, t: number) => void; matches?: boolean; wanted?: boolean; /** chased for this from the start */ offence?: Offence }): Play {
  const at = lane(3000, RIGHT);
  const car = { id: 1, ...lane(2955, RIGHT), speed: 11, l: 4.6, w: 1.9 };
  let free = true;
  const pol = new PoliceSystem({
    policeOnBeat: (x, z, r) => (free && Math.hypot(car.x - x, car.z - z) <= r ? [car] : []), chaseWith: () => !(free = false), chaseSpawn: () => 0, chaseCar: () => (free ? null : car),
    chaseMove: (_id, x, z, heading, speed) => void Object.assign(car, { x, z, heading, speed }), chaseSiren: () => {}, chaseEnd: () => false, getNearby: () => [car],
  }, () => true, seq(5), { solid: () => false, people: () => [] });
  if (o.wanted) pol.restore({ fine: 400, offences: { person: 1 }, returns: 2, returnStars: 1 });
  if (o.offence) pol.wanted = commit(noWanted(), o.offence, 30);
  const film = new PoliceFilm(pol, { reach: (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz), ground: (x, z) => hwHeight(hwProject(x, z)!.s) });
  const r = { ...at, vx: 0, vz: 0, v: 11, mounted: true, ragdoll: false, hidden: false, autopilot: false, matches: o.matches ?? true, appearance: plain } as PoliceRider & { v: number };
  const events: PoliceEvent[] = [], phases: string[] = [], states: string[] = [], shots: string[] = [];
  let off = 0, bump = Infinity, openings = 0, was: unknown = null;
  for (let t = 0; t < o.secs; t += DT) {
    const k = pol.check, c = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false };
    if (free) {
      // (the patrol, at the rider's pace)
      const q = hwProject(r.x, r.z)!;
      Object.assign(car, lane(q.s - 45, RIGHT));
    }
    r.slow = { min: r.mounted ? policeMinKmh(r.x, r.z) : 0, topKmh: 45, kmh: Math.abs(r.v) * 3.6, excused: false };
    o.act?.(pol, r, t);
    if (k?.holds) {
      pullAside(c, { x: r.x, z: r.z, heading: r.heading, v: r.v, steerRate: 2, brakeDecel: 7 }, k.phase === 'stop' ? k.t : Infinity);
      if (r.mounted) {
        r.v = Math.max(0, r.v + (c.throttle * 3 - c.brake * 7) * DT);
        r.heading -= c.steer * 2 * Math.min(1, r.v / 3) * DT;
      }
    }
    if (!r.mounted) r.v = 0;
    else if (!k?.holds) r.heading = lane(hwProject(r.x, r.z)!.s, RIGHT).heading;
    r.vx = Math.sin(r.heading) * r.v;
    r.vz = Math.cos(r.heading) * r.v;
    r.x += r.vx * DT;
    r.z += r.vz * DT;
    r.y = hwHeight(hwProject(r.x, r.z)?.s ?? 3000);
    pol.update(DT, r);
    events.push(...pol.drain());
    film.update(DT, { x: r.x, z: r.z, speed: r.v, on: true, alone: true });
    const shot = film.camera(DT, r, r.mounted, r.v);
    if (shot?.cut) shots.push(film.kind!);
    if (film.kind === 'chase' && was !== 'chase') openings++;
    was = film.kind;
    if (pol.check && phases[phases.length - 1] !== pol.check.phase) phases.push(pol.check.phase);
    if (pol.officer && states[states.length - 1] !== pol.officer.state) states.push(pol.officer.state);
    off = Math.max(off, Math.abs(hwProject(r.x, r.z)?.off ?? 0));
    if (pol.check) bump = Math.min(bump, Math.hypot(car.x - r.x, car.z - r.z));
  }
  return { events, pol, film, phases: phases.join(' '), states: states.join(' '), off, shots, car, p: r, bump, openings };
}
const names = (e: PoliceEvent[]) => e.map((x) => (x.type === 'check' ? `check:${x.what}` : x.type)).join(' ');
test('en jeu : prévenu, arrêté sur la bande d’arrêt, l’agent vient à pied, papiers, amende, il repart à sa voiture', () => {
  const r = play({ secs: 75, act: (p) => p.check?.phase === 'ask' && p.check.t > 1 && p.check.answer('papers') });
  assert.equal(names(r.events), 'slow check:start check:fine');
  assert.equal(r.phases, 'stop walk ask card face ok');
  assert.equal(r.states, 'out walk talk back in');
  assert.ok(r.off > 11 && r.off < HW_HALF_WIDTH, `on the hard shoulder: ${r.off.toFixed(1)} m`);
  assert.ok(r.bump > 5, `the car stops behind: ${r.bump.toFixed(1)} m`);
  assert.deepEqual([r.pol.stars, r.pol.memory, r.pol.officer], [0, null, null]);
  assert.ok(CHECK_AGAIN > 60);
});
test('en jeu : recherché, reconnu grâce à la carte, arrêté sur place par la même arrestation (l’amende seulement là)', () => {
  const r = play({ secs: 110, wanted: true, act: (p, q) => void (p.officer?.holding && (q.mounted = false)) });
  assert.ok(/^slow (spotted )?check:start/.test(names(r.events)) || names(r.events).includes('spotted'), names(r.events));
  assert.ok(names(r.events).endsWith('arrested'), names(r.events));
  assert.ok(r.states.includes('grab cuff held'), r.states);
});
test('en jeu : pris en chasse pour vitesse, on s’arrête : papiers et amende, pas de menottes ; plus chère si on ne ressemble pas', () => {
  const stop = (p: PoliceSystem, q: PoliceRider & { v: number }, t: number) => {
    if (t > 3 && !p.check?.holds) q.v = Math.max(0, q.v - 6 * DT);
    if (p.check?.phase === 'ask' && p.check.t > 1) p.check.answer('papers');
    if (p.check?.phase === 'getoff' && p.check.t > 2) q.mounted = false;
  };
  const fine = (r: Play) => r.events.flatMap((e) => (e.type === 'check' && e.what === 'fine' ? [e] : []))[0];
  const same = play({ secs: 60, offence: 'radar', act: stop }), other = play({ secs: 70, offence: 'radar', matches: false, act: stop });
  assert.equal(names(same.events), 'check:start check:fine');
  assert.equal(same.states, 'out walk talk back in');
  assert.deepEqual([fine(same).fine, fine(same).offences, same.pol.stars, same.pol.memory], [fineOf('radar', 30), { radar: 1 }, 0, null]);
  assert.equal(names(other.events), 'check:start check:getoff check:photo check:fine');
  assert.deepEqual([fine(other).fine, fine(other).offences, other.pol.stars], [2 * fineOf('radar', 30), { radar: 1, papers: 1 }, 0]);
  // someone knocked down: the papers all the same, then the handcuffs, with what it costs
  const bad = play({ secs: 80, offence: 'person', matches: false, act: (p, q, t) => {
    stop(p, q, t);
    if (p.officer?.holding) q.mounted = false;
  } }), end = bad.events[bad.events.length - 1];
  assert.ok(bad.phases.endsWith('verify known') && bad.states.includes('grab cuff held'), `${bad.phases} · ${bad.states}`);
  assert.deepEqual(end.type === 'arrested' && [end.fine, end.offences, end.stars], [2 * fineOf('person'), { person: 1, papers: 1 }, 1]);
  // riding off instead: one more star, not fewer; the next time, the handcuffs after the papers
  const off = play({ secs: 20, offence: 'radar', act: (p, q, t) => {
    if (p.check?.phase === 'ask' && p.check.t > 1) p.check.answer('leave');
    else if (!p.events.length && p.wanted.offences.flee) q.v = 14;
    else stop(p, q, t);
  } });
  assert.ok(names(off.events).startsWith('check:start offence') && off.pol.stars >= 2, names(off.events));
});
test('en jeu : il refuse de descendre et s’en va : 3 étoiles, la voiture le poursuit, un seul film', () => {
  const r = play({ secs: 60, matches: false, act: (p, q) => {
    if (p.check?.phase === 'getoff' && p.check.t > 2) q.v = Math.min(15, q.v + 6 * DT);
    if (p.stars) q.v = 15;
  } });
  assert.ok(names(r.events).startsWith('slow check:start check:getoff offence'), names(r.events));
  const e = r.events.find((x) => x.type === 'offence');
  assert.deepEqual([e?.type === 'offence' && e.offence, e?.type === 'offence' && e.stars], ['flee', 3]);
  assert.equal(r.openings, 1);
  assert.ok(r.phases.endsWith('getoff'));
});
test('en jeu : il descend : vérification, nouvelle photo, amende ; puis il repart', () => {
  const r = play({ secs: 80, matches: false, act: (p, q) => void (p.check?.phase === 'getoff' && p.check.t > 2 && (q.mounted = false)) });
  assert.equal(names(r.events), 'slow check:start check:getoff check:photo check:fine');
  assert.equal(r.pol.stars, 0);
});
test('en jeu : emmené ailleurs pendant le contrôle, plus de contrôle ; radars et police coupés aussi', () => {
  const r = play({ secs: 40, act: (p, q) => void (p.check?.phase === 'ask' && p.cancelCheck(q)) });
  assert.ok(names(r.events).includes('check:void') && r.pol.check === null);
});
test('en jeu, avec le vrai trafic : une patrouille arrive derrière celui qui se traîne', () => {
  Math.random = seq(99);
  const traffic = new TrafficSystem(new THREE.Scene(), false);
  traffic.setDensity(26, 12);
  const pol = new PoliceSystem(traffic, () => true, seq(3), { solid: () => false, people: () => [] });
  const r = { ...lane(2600, RIGHT), v: 45 / 3.6 };
  let started = Infinity, told = Infinity, asked = Infinity, close = Infinity;
  for (let t = 0; t < 240 && asked === Infinity; t += DT) {
    const k = pol.check;
    if (k?.holds) {
      const c = { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false };
      pullAside(c, { ...r, steerRate: 2, brakeDecel: 7 }, k.phase === 'stop' ? k.t : Infinity);
      r.v = Math.max(0, r.v + (c.throttle * 3 - c.brake * 7) * DT);
      r.heading -= c.steer * 2 * Math.min(1, r.v / 3) * DT;
    } else r.heading = lane(hwProject(r.x, r.z)!.s, RIGHT).heading;
    const vx = Math.sin(r.heading) * r.v, vz = Math.cos(r.heading) * r.v;
    r.x += vx * DT;
    r.z += vz * DT;
    r.y = hwHeight(hwProject(r.x, r.z)!.s);
    pol.update(DT, { ...r, vx, vz, mounted: true, ragdoll: false, hidden: false, autopilot: false, slow: { min: policeMinKmh(r.x, r.z), topKmh: 45, kmh: r.v * 3.6, excused: false } });
    traffic.patrolDue = pol.patrolDue;
    traffic.update(DT, t, { x: r.x, z: r.z, heading: r.heading, speed: r.v, mounted: true });
    const car = k && traffic.chaseCar(k.unit);
    if (car) for (const o of traffic.getNearby(car.x, car.z, 12)) if (o.id !== car.id) close = Math.min(close, Math.hypot(o.x - car.x, o.z - car.z));
    for (const e of pol.drain()) {
      if (e.type === 'slow') told = Math.min(told, t);
      if (e.type === 'check' && e.what === 'start') started = t;
    }
    if (pol.check?.phase === 'ask') asked = t;
  }
  assert.ok(asked - started < 45 && close > 1.9, `papers asked ${(asked - started).toFixed(1)} s after, a car ${close.toFixed(1)} m from the patrol`);
  assert.ok(told < 3 && started >= SLOW_DUE - 0.1 && started < 200, `told ${told.toFixed(1)} s, stopped ${started.toFixed(1)} s`);
});

test('les suites : avis, amende à payer ou en dette, nouvelle photo ; rien d’autre ne bouge', () => {
  const s0 = withIdCard({ ...createDefaultGameState(), money: 500, isAutopilotOn: true, characterLook: look({ skin: SKIN, jacket: JACKET }) });
  s0.idCard = photograph(createDefaultGameState());
  const start = applyPolice(s0, { type: 'check', what: 'start' });
  assert.deepEqual([start.isAutopilotOn, start.pendingBill ?? null], [false, null]);
  assert.ok(looksLikeCard(applyPolice(s0, { type: 'check', what: 'photo' })));
  const f = applyPolice(s0, { type: 'check', what: 'fine', fine: 100, photo: true, offences: { slow: 1, papers: 1 } });
  assert.deepEqual([f.money, f.pendingBill?.kind, f.pendingBill?.total, f.pendingBill?.offences], [500, 'fine', 100, { slow: 1, papers: 1 }]);
  const other = applyPolice({ ...s0, pendingBill: { kind: 'repair', boardId: 1, base: 10, discount: 0, total: 12 } }, { type: 'check', what: 'fine', fine: 60, photo: false, offences: { radar: 1 } });
  assert.deepEqual([other.pendingBill?.kind, other.debts?.[0].amount], ['repair', 60]);
  for (const e of [{ type: 'slow' }, { type: 'looks', what: 'changed', both: true }, { type: 'looks', what: 'back', both: false }, { type: 'check', what: 'void' }] as PoliceEvent[]) assert.equal(applyPolice(s0, e).money, 500);
});

// --- The films ---------------------------------------------------------------------------------------------
test('format 16:9 : bandes en haut et en bas d’une fenêtre haute, sur les côtés d’une fenêtre large, rien en 16:9', () => {
  assert.deepEqual(cinemaBars(1280, 720), { x: 0, y: 0 });
  for (const [w, h] of [[740, 360], [390, 844], [1024, 768], [2560, 1080], [844, 390]]) {
    const b = cinemaBars(w, h), pw = w - 2 * b.x, ph = h - 2 * b.y;
    assert.ok(Math.abs(pw / ph - 16 / 9) < 0.03 && (b.x === 0 || b.y === 0), `${w}×${h}: ${pw}×${ph}`);
  }
  assert.equal(Math.round(filmFov(40, 2)), 40);
  // the band shows the same height as the whole of a 16:9 window
  const tan = (d: number) => Math.tan((d * Math.PI) / 360);
  assert.ok(Math.abs(tan(filmFov(40, 390 / 844)) * ((390 * 9) / 16 / 844) - tan(40)) < 1e-6);
});
test('caméra : chaque plan regarde ce qu’il montre, à distance, au-dessus du sol', () => {
  const rider = { x: 10, y: 2, z: 20, heading: 0.7 }, s = Math.sin(0.7), c = Math.cos(0.7);
  const car = { x: 10 - s * 8, y: 2, z: 20 - c * 8, heading: 0.7 }, him = { x: 10 + c * 1.15 + s * 0.75, y: 2, z: 20 - s * 1.15 + c * 0.75, heading: 0 };
  const q = {} as CinemaPose;
  for (const shot of ['lights', 'pull', 'walk', 'talk', 'card', 'face', 'officer', 'off', 'start', 'flee', 'gap'] as CinemaShot[]) for (const side of [1, -1] as const) for (const [k, o] of [[car, him], [null, null]] as const) {
    cinemaPose(shot, 1, rider, true, k, o, side, q);
    assert.ok(Object.values(q).every(Number.isFinite), shot);
    const d = Math.hypot(q.px - q.lx, q.pz - q.lz);
    assert.ok(d > 0.8 && d < 16 && q.py > 2.5 && q.fov >= 28 && q.fov <= 60, `${shot}: ${d.toFixed(1)} m, ${q.fov}°`);
  }
  cinemaPose('face', 0, rider, true, car, him, 1, q);
  assert.ok(Math.hypot(q.lx - rider.x, q.lz - rider.z) < 0.25, 'the face');
  assert.deepEqual([checkShot('stop', 1, true), checkShot('stop', 3, false), checkShot('card', 1, false), checkShot('face', 1, false)], ['lights', 'pull', 'card', 'face']);
});
test('début de poursuite : 2,5 à 3,5 s, dès 3 étoiles ou un contrôle fui, passé d’une touche, pas deux fois en une minute', () => {
  assert.ok(CHASE_SECS >= 2.5 && CHASE_SECS <= 3.5);
  assert.deepEqual([chaseShot(0), chaseShot(1.5), chaseShot(3)], ['start', 'flee', 'gap']);
  const base = { stars: 3, fled: false, car: 40, speed: 20, on: true, alone: true };
  const run = (o: ChaseOpening, i: Partial<typeof base>, secs: number) => {
    let n = 0;
    for (let t = 0; t < secs; t += DT) if (o.update(DT, { ...base, ...i })) n += DT;
    return n;
  };
  const o = new ChaseOpening();
  assert.ok(Math.abs(run(o, {}, 10) - CHASE_SECS) < 0.1);
  run(o, { stars: 0 }, 5);
  assert.equal(run(o, {}, 5), 0, 'not again within a minute');
  run(o, { stars: 0 }, CHASE_AGAIN);
  assert.ok(run(o, {}, 5) > 2);
  assert.equal(run(new ChaseOpening(), { stars: 2 }, 10), 0, 'two stars: none');
  assert.equal(run(new ChaseOpening(), { on: false }, 10), 0, 'switched off');
  assert.equal(run(new ChaseOpening(), { car: 900 }, 20), 0, 'no police car near');
  const fled = new ChaseOpening();
  fled.update(DT, { ...base, stars: 2, fled: true });
  assert.ok(fled.t !== null && fled.pace < 1);
  assert.equal(fled.skip(), false, 'not by the key that was just pressed');
  run(fled, { stars: 2 }, SKIP_FROM + 0.1);
  assert.ok(fled.skip() && fled.t === null && fled.pace === 1);
  const net = new ChaseOpening();
  net.update(DT, { ...base, alone: false });
  assert.equal(net.pace, 1, 'online: no slow motion');
});

test('tous les textes en français, anglais et espagnol ; l’agent dit « vous », le jeu « tu »', () => {
  const { fr, en, es } = IDENTITY_TRANSLATIONS;
  for (const k of Object.keys(fr) as (keyof typeof fr)[]) for (const [l, d] of Object.entries({ en, es })) {
    assert.ok(d[k], `${k} (${l})`);
    assert.deepEqual((d[k].match(/\{\w+\}/g) ?? []).sort(), (fr[k].match(/\{\w+\}/g) ?? []).sort(), `${k} (${l})`);
  }
  assert.equal(fr.police_slow, 'Trop lent pour l’autoroute : sors ou accélère');
  assert.equal(encodeLook(DEFAULT_LOOK), plain.look);
});

console.log(failed ? `\nIdentité : ${failed} en échec` : '\nIdentité : tout est bon');
process.exit(failed ? 1 : 0);
