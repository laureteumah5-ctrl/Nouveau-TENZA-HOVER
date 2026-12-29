// TENZA PILOT on the player's board (npm test): who may have it, its guard, and
// its rides through the real city with the game's autopilot, against the same
// rides without it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../ai/lab/headless';
import type { PilotSense } from '../src/ai/observation';
import type { PilotFile } from '../ai/lab/network';

const { LabEnv } = await import('../ai/lab/LabEnv');
const { makeScenario } = await import('../ai/lab/scenarios');
const { Overtake } = await import('../src/ai/overtake');
const { GiveWay } = await import('../src/ai/giveWay');
const { autopilotTrip, overtakingTrip, policeTrip, speedTrip, sumUp } = await import('../ai/lab/autopilotTrip');
const { answers } = await import('../ai/lab/network');
const { guard, lookout } = await import('../src/ai/guard');
const { hasTenzaPilot } = await import('../src/game/engine/PilotRide');
const { pilotAutoBy, pilotMode, setPilotAutoBy, setPilotMode } = await import('../src/systems/tenzaPilot');
const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem');
const { t } = await import('../src/utils/i18n');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}
const book = JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/versions.json'), 'utf8')) as { current: number };
const model = answers(JSON.parse(fs.readFileSync(path.join(root, `ai/brain/pilot-v${book.current}.json`), 'utf8')) as PilotFile);

console.log('TENZA PILOT, sur la planche du joueur');

test('réservé à l’Assurance Elite Ultra : ni sans assurance, ni Eco Basic, ni Confort Pro', () => {
  const s = createDefaultGameState();
  for (const tier of [null, 'basic', 'confort'] as const) {
    const st = { ...s, subscriptionTier: tier };
    assert.equal(hasTenzaPilot(st), false);
    for (const m of ['ai', 'auto'] as const) assert.equal(pilotMode(setPilotMode(st, m)), 'usual', `${tier} ${m}`);
  }
  const elite = { ...s, subscriptionTier: 'elite' as const };
  for (const m of ['ai', 'auto', 'usual'] as const) assert.equal(pilotMode(setPilotMode(elite, m)), m);
  assert.equal(setPilotMode(setPilotMode(elite, 'ai'), 'usual').tenzaPilot, false);
  // (the insurance ends: the usual autopilot; the mode is kept in the save)
  assert.equal(pilotMode({ ...setPilotMode(elite, 'auto'), subscriptionTier: null }), 'usual');
  assert.equal(pilotMode(sanitizeGameState(JSON.parse(JSON.stringify(setPilotMode(elite, 'auto'))))), 'auto');
  assert.equal(pilotMode(sanitizeGameState(JSON.parse(JSON.stringify(setPilotMode(elite, 'ai'))))), 'ai');
  // "Auto" goes by the road unless the trip's length is asked for
  const by = (st: typeof s) => pilotAutoBy(sanitizeGameState(JSON.parse(JSON.stringify(st))));
  assert.deepEqual([by(elite), by(setPilotAutoBy(elite, 'trip')), by(setPilotAutoBy(setPilotAutoBy(elite, 'trip'), 'road'))], ['road', 'trip', 'road']);
  assert.equal(Boolean(s.tenzaPilot), false, 'off until asked for');
  for (const l of ['fr', 'en', 'es'] as const) for (const k of ['tp_name', 'tp_off', 'tp_loading', 'tp_none', 'tp_pilot', 'tp_usual', 'tp_locked', 'n_tp_on', 'n_tp_on_later', 'n_tp_off', 'n_tp_locked', 'n_tp_auto_road', 'n_tp_auto_trip', 'n_tp_trip_highway', 'n_tp_trip_town', 'n_tp_trip_short', 'n_tp_trip_long', 'n_tp_trip_freeLong', 'tp_auto_by', 'tp_by_road', 'tp_by_trip', 'tp_trip_highway', 'tp_trip_town', 'tp_auto_road_desc', 'tp_mode', 'tp_mode_usual', 'tp_mode_auto', 'tp_mode_ai', 'tp_trip_short', 'tp_trip_long', 'tp_trip_free', 'tp_trip_freeLong', 'tp_auto_trip_desc']) assert.notEqual(t(k, l), k, `${k} (${l})`);
});

test('garde-fou : freine pour une personne, une voiture arrêtée, un mur, un feu ; ne tourne et n’accélère jamais', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
  // (a board 30 cm up: the snow under it does not lengthen its braking, 10 m/s stop in 4.3 m)
  sc.start = { lat: 0, turn: 0, speed: 10 };
  sc.track.limit.fill(20);
  const sense = (edit: (o: PilotSense) => void) => {
    env.reset(sc);
    const o = { ...env.sense() };
    edit(o);
    return o;
  };
  const q = sc.track.at(9), full = { drive: 1, steer: 0.4 };
  const thing = (speed: number, heading: number, hl: number, hw: number, lat = 0) => ({ x: q.x - q.hz * lat, z: q.z + q.hx * lat, heading, speed, hl, hw });
  const along = Math.atan2(q.hx, q.hz);
  assert.equal(guard(sense(() => undefined), full).why, null, 'nothing ahead: the model decides');
  const cases: [string, (o: PilotSense) => void][] = [
    ['mover', (o) => (o.movers = [thing(0, along, 0.45, 0.35)])],
    ['mover', (o) => (o.movers = [thing(0, along, 2.3, 1)])],
    // someone stepping in from the side
    ['mover', (o) => (o.movers = [thing(1.6, Math.atan2(q.hz, -q.hx), 0.45, 0.35, 1.6)])],
    ['obstacle', (o) => (o.ray = (_x, _z, reach) => (reach > 4 ? 4 : Infinity))],
    ['stop', (o) => (o.stopAt = 5)],
  ];
  for (const [why, edit] of cases) {
    const g = guard(sense(edit), full);
    assert.equal(g.why, why);
    assert.ok(g.drive < 0 && g.steer === full.steer, `${why}: ${g.drive}`);
  }
  // a car leaving faster than we come, someone walking away: nothing
  assert.equal(guard(sense((o) => (o.movers = [thing(14, along, 2.3, 1)])), full).why, null);
  assert.equal(guard(sense((o) => (o.movers = [thing(1.6, Math.atan2(-q.hz, q.hx), 0.45, 0.35, 3)])), full).why, null);
  // already braking hard: left alone
  assert.equal(guard(sense((o) => (o.stopAt = 5)), { drive: -1, steer: 0 }).why, null);
});

test('garde-fou : même à fond, il arrête la planche avant une personne sur sa route, planche haute ou basse, dans la neige', () => {
  for (const id of [2, 4, 6, 12]) for (const speed of [4, 7, 10]) {
    const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
    sc.board = { ...sc.board, id };
    sc.start = { lat: 0, turn: 0, speed };
    sc.track.limit.fill(20);
    env.reset(sc);
    const q = sc.track.at(16);
    let gap = Infinity, asked = false;
    for (let i = 0; i < 120; i++) {
      const o = { ...env.sense() };
      o.movers = [{ x: q.x, z: q.z, heading: Math.atan2(q.hx, q.hz), speed: 0, hl: 0.45, hw: 0.35 }];
      const g = guard(o, { drive: 1, steer: 0 });
      asked ||= g.why === 'mover';
      env.step(g.drive, g.steer);
      gap = Math.min(gap, (q.x - env.sense().body.x) * q.hx + (q.z - env.sense().body.z) * q.hz);
    }
    assert.ok(asked && gap > 0.6 && gap < 8, `board ${id}, ${speed} m/s: ${gap.toFixed(2)} m`);
  }
});

test('garde-fou : passe au pas à côté d’une personne immobile, jamais sur un coin d’elle, même déjà dépassée', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
  // Standing, turned by `turn`, `ahead` and `right` of the board, which sets off
  const go = (ahead: number, right: number, turn: number) => {
    sc.start = { lat: 0, turn: 0, speed: 0 };
    env.reset(sc);
    const o = { ...env.sense() }, fx = Math.sin(o.body.heading), fz = Math.cos(o.body.heading);
    o.movers = [{ x: o.body.x + fx * ahead - fz * right, z: o.body.z + fz * ahead + fx * right, heading: o.body.heading + turn, speed: 0, hl: 0.45, hw: 0.35 }];
    return guard(o, { drive: 0.8, steer: 0 }).why;
  };
  assert.equal(go(0.8, 0.5, 0), 'mover', 'right in front');
  assert.equal(go(0.8, 1.15, 0), null, 'the way beside them is free');
  assert.equal(go(0.8, 1.15, Math.PI / 4), 'mover', 'seen cornerwise they take more room');
  assert.equal(go(-0.2, 1.15, Math.PI / 6), 'mover', 'nearly past them, the corner is still on the way');
  assert.equal(go(-1.2, 0.3, 0), null, 'behind: free to go');
});

test('en ville, avec l’autopilote du jeu : l’IA conduit, arrive, sans choc, aussi bien que l’autopilote seul', () => {
  const run = (m: typeof model | null) => sumUp(Array.from({ length: 16 }, (_, i) => autopilotTrip(700 + i, (i % 8) / 5, m, 0.05)));
  const usual = run(null), pilot = run(model);
  assert.ok(pilot.pilot > 0.8, `the model drives ${(100 * pilot.pilot).toFixed(0)} % of the time`);
  assert.ok(!pilot.bad.hitPerson && !pilot.bad.hitVehicle && !pilot.bad.crash && !pilot.bad.fell, JSON.stringify(pilot.bad));
  assert.ok(pilot.ok >= usual.ok, `${pilot.ok} / ${usual.ok} of ${pilot.trips}: ${JSON.stringify(pilot.bad)}`);
});

test('dépasse un véhicule lent quand la voie de gauche est libre, sans toucher personne ; l’autopilote seul reste derrière', () => {
  const run = (m: typeof model | null) => Array.from({ length: 6 }, (_, i) => overtakingTrip(100 + i, m, m ? 0.05 : 0));
  const alone = run(null), pilot = run(model), gone = (l: typeof alone) => l.reduce((n, t) => n + t.passed, 0);
  assert.ok(alone.every((t) => t.passed === 0), 'no lane change by itself without the model');
  assert.ok(pilot.every((t) => t.outcome === 'arrived' && !t.reds), JSON.stringify(pilot.map((t) => t.outcome)));
  // (most of them; the exact share is the judge's business)
  assert.ok(gone(pilot) >= 7, `${gone(pilot)} of 12`);
});

test('police en poursuite derrière : se range à droite et ralentit, elle passe, puis il reprend sa voie (IA et autopilote habituel, ville et autoroute)', () => {
  for (const m of [null, model]) for (let i = 0; i < 4; i++) {
    const r = policeTrip(i, m), before = policeTrip(i, m, false);
    assert.equal(before.past, null, 'without the rule it stays stuck behind');
    assert.ok(r.trip.outcome === 'arrived' && !r.trip.reds, `${m ? 'AI' : 'usual'} ${i}: ${r.trip.outcome}`);
    assert.ok(r.past !== null && r.aside > 3.5, `${i}: past ${r.past}, ${r.aside.toFixed(1)} m aside`);
    assert.ok(r.home < 0.5, `${i}: back in its lane, ${r.home.toFixed(1)} m`);
  }
});

test('ne cède le passage qu’à la police qui arrive de derrière, plus vite que lui', () => {
  const me = { x: 0, z: 0, heading: 0, speed: 14 }, own = { cityLane: 'inner', highwayLane: 'left' } as const;
  const asked = (p: { x: number; z: number; heading: number; speed: number }) => {
    const w = new GiveWay();
    w.update(0.03, me, [p]);
    return w.lanes(own);
  };
  assert.deepEqual(asked({ x: 1, z: -60, heading: 0, speed: 25 }), { cityLane: 'outer', highwayLane: 'right' });
  assert.deepEqual(asked({ x: 1, z: 60, heading: 0, speed: 25 }), own, 'in front');
  assert.deepEqual(asked({ x: 1, z: -60, heading: Math.PI, speed: 25 }), own, 'going the other way');
  assert.deepEqual(asked({ x: 40, z: -60, heading: 0, speed: 25 }), own, 'on another street');
  assert.deepEqual(asked({ x: 1, z: -60, heading: 0, speed: 14 }), own, 'behind at our pace');
  // Told once, and over a few seconds after it has gone
  const w = new GiveWay();
  w.update(0.03, me, [{ x: 1, z: -60, heading: 0, speed: 25 }]);
  assert.ok(w.news() && !w.news() && w.pace < 1);
  assert.equal(w.lanes({ cityLane: 'hover', highwayLane: 'left' }).cityLane, 'hover', 'the hover lane is out of its way');
  for (let t = 0; t < 3.1; t += 0.1) w.update(0.1, me, []);
  assert.ok(!w.on && w.pace === 1 && w.lanes(own) === own);
});

test('bouton « Dépasser » avec l’autopilote habituel : dépasse, revient, arrive, sans feu rouge grillé', () => {
  const trips = Array.from({ length: 6 }, (_, i) => overtakingTrip(100 + i, null, 0, true));
  for (const t of trips) assert.equal(t.outcome, 'arrived');
  assert.equal(trips.reduce((n, t) => n + t.reds, 0), 0);
  const past = trips.reduce((n, t) => n + t.passed, 0);
  assert.ok(past >= 8, `${past} of 12`);
  // pressed again: never mind
  const o = new Overtake(), states = [1, 2, 3].map(() => (o.ask(), o.state));
  assert.deepEqual(states, [1, 0, 1]);
});

test('tient la vitesse choisie sur l’autopilote, de 10 à 130 km/h, en ville et sur l’autoroute', () => {
  for (let i = 0; i < 14; i++) {
    const t = speedTrip(i, model, 0.05);
    assert.ok(t.held! >= 0.95 * t.clear! && t.above! < 5 && t.clear! > 3 && ['arrived', 'tooLong'].includes(t.outcome), `${t.set} km/h: ${t.cruise!.toFixed(1)}, ${t.held!.toFixed(0)} of ${t.clear!.toFixed(0)} s, ${t.outcome}`);
  }
});

test('ne va jamais à plus de 5 km/h au-dessus de la limite, même si le modèle accélère à fond', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 4, 0.2);
  env.reset(sc);
  const o = env.sense(), at = o.track.at(o.s), v = o.track.limitAt(o.s), ride = (kmh: number) => guard({ ...o, body: { ...o.body, heading: Math.atan2(at.hx, at.hz), vx: at.hx * (v + kmh / 3.6), vz: at.hz * (v + kmh / 3.6) } }, { drive: 1, steer: 0 });
  assert.ok(ride(2).why === 'speed' && ride(2).drive < 0.5, JSON.stringify(ride(2)));
  assert.ok(ride(4).why === 'speed' && ride(4).drive < 0, JSON.stringify(ride(4)));
});

test('à l’arrêt, quelqu’un arrive dans son dos : il peut repartir ; l’autopilote seul freine pour qui se trouve sur sa courbe', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
  // Somebody walking, `ahead` and `left` of the board at speed `v`, turned by `turn` from it
  const at = (v: number, ahead: number, left: number, speed: number, turn: number, yawRate = 0) => {
    sc.start = { lat: 0, turn: 0, speed: 0 };
    env.reset(sc);
    const o = { ...env.sense() }, fx = Math.sin(o.body.heading), fz = Math.cos(o.body.heading);
    o.body = { ...o.body, vx: v * fx, vz: v * fz, yawRate };
    o.movers = [{ x: o.body.x + fx * ahead + fz * left, z: o.body.z + fz * ahead - fx * left, heading: o.body.heading + turn, speed, hl: 0.35, hw: 0.35 }];
    return o;
  };
  const go = { drive: 0.35, steer: 0 };
  assert.equal(guard(at(0, -1.3, -0.1, 0.2, 0.8), go).why, null, 'behind us');
  assert.equal(guard(at(0, 1.1, 0.1, 0.2, Math.PI), go).why, 'mover', 'in front of us');
  assert.equal(lookout(at(5, 3, -1.3, 1.3, Math.PI / 2), go).why, 'mover', 'they walk onto its way');
  assert.equal(lookout(at(5, 3, -1.3, 1.3, -Math.PI / 2), go).why, null, 'they walk away');
  assert.equal(lookout(at(5, 2.5, 1.1, 0, 0), go).why, null, 'standing beside its way');
  assert.equal(lookout(at(5, 2.5, 1.1, 0, 0, 1.3), go).why, 'mover', 'turning onto them');
});

test('les trajets où un piéton était touché (juge du 28 décembre) : arrivés sans toucher personne', () => {
  for (const seed of [202239, 202118]) assert.equal(autopilotTrip(seed, (seed % 10) / 5, model, 0.05).outcome, 'arrived', `trip ${seed}`);
});

test('sans réponse du modèle (panne, retard) : l’autopilote habituel, exactement', () => {
  const a = autopilotTrip(705, 0.4, null), b = autopilotTrip(705, 0.4, () => ({ drive: NaN, steer: NaN }), Infinity);
  assert.deepEqual([b.outcome, b.time.toFixed(3), b.maxLat.toFixed(3), b.pilot], [a.outcome, a.time.toFixed(3), a.maxLat.toFixed(3), 0]);
});

console.log(`\n${passed} tests ok${failures.length ? `, ${failures.length} FAILED` : ''}`);
if (failures.length) process.exit(1);
