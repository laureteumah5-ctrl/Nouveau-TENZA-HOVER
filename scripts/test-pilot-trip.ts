// TENZA PILOT's "Auto" mode (npm test): the AI on the highway and the usual
// autopilot elsewhere; or, by the length of the trip, the AI on trips under 20 km, the usual
// autopilot from 20 km, decided once per trip; on made-up ways and on real ones.
import assert from 'node:assert/strict';
import { PLACES } from '../src/data/places';
import { PilotRide } from '../src/game/engine/PilotRide';
import { PilotRoad, PilotTrip, ROAD_HOLD, SHORT_TRIP_M, forAi } from '../src/game/engine/PilotTrip';
import { isOnHighwayZone } from '../src/data/world';
import { planRoute } from '../src/game/engine/RoutePlanner';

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
const way = (m: number) => [{ x: 0, z: 0 }, { x: 0, z: m / 2 }, { x: m / 2, z: m / 2 }];
const A = { x: 1, z: 1 }, B = { x: 2, z: 2 };

console.log('TENZA PILOT, mode Auto');

test('moins de 20 km : l’IA ; 20 km et plus : l’autopilote habituel', () => {
  for (const [m, kind] of [[500, 'short'], [19_999, 'short'], [SHORT_TRIP_M, 'long'], [55_000, 'long']] as const) {
    const t = new PilotTrip();
    assert.equal(t.kind, null);
    t.update(0.02, 10, A, way(m));
    assert.equal(t.kind, kind, `${m} m`);
    assert.equal(forAi(t.kind), kind === 'short');
  }
});

test('décidé une fois au départ : ne change pas en approchant, ni avec un nouveau calcul de la route', () => {
  const t = new PilotTrip();
  t.update(0.02, 30, A, way(30_000));
  for (let i = 0; i < 100; i++) t.update(1, 30, A, i % 10 ? null : way(30_000 - i * 290));
  assert.equal(t.kind, 'long');
  // another destination: another trip
  t.update(0.02, 30, B, way(3000));
  assert.equal(t.kind, 'short');
  t.reset();
  t.update(0.02, 30, A, null);
  assert.equal(t.kind, null, 'no way planned yet');
});

test('sans destination : l’IA, puis l’autopilote habituel après 20 km roulés', () => {
  const t = new PilotTrip();
  for (let m = 0; m < SHORT_TRIP_M - 100; m += 50) t.update(1, 50, null, null);
  assert.equal(t.kind, 'free');
  for (let i = 0; i < 4; i++) t.update(1, 50, null, null);
  assert.equal(t.kind, 'freeLong');
});

test('le joueur est prévenu une seule fois par trajet, et seulement en mode Auto', () => {
  const ride = new PilotRide();
  const go = (auto: boolean, plan: { x: number; z: number }[] | null) => {
    ride.prepare({ tenzaPilot: true, tenzaPilotAuto: auto, tenzaPilotAutoBy: 'trip', subscriptionTier: 'elite' });
    ride.drive(0.02, {} as never, { plan, arrived: false, disengage: null } as never, { body: { vx: 0, vz: 0 } } as never, A);
    return ride.news();
  };
  assert.equal(go(false, way(30_000)), null);
  assert.deepEqual(go(true, null), { kind: 'long', km: 30 });
  assert.equal(go(true, null), null);
  // a fall is not the end of the trip; switching the autopilot off is
  ride.release(true);
  assert.equal(go(true, way(5000)), null);
  assert.equal(ride.trip.kind, 'long');
  ride.release();
  assert.deepEqual(go(true, way(25_000)), { kind: 'long', km: 25 });
});

test('sur la vraie carte : des trajets courts et des trajets longs, mesurés comme la route prévue', () => {
  const from = { x: -307, z: -270, heading: 0 };
  let short = 0, long = 0;
  for (const p of PLACES.filter((_, i) => i % 4 === 0)) {
    const r = planRoute(from, p);
    if (!r) continue;
    const t = new PilotTrip();
    t.update(0.02, 0, p, r.summary);
    assert.ok(Math.abs(t.length! - r.length) < 0.02 * r.length + 20, `${p.name}: ${t.length} for ${r.length}`);
    if (Math.abs(r.length - SHORT_TRIP_M) > 400) assert.equal(t.kind, r.length < SHORT_TRIP_M ? 'short' : 'long', p.name);
    if (t.kind === 'short') short++; else long++;
  }
  console.log(`    ${short} courts, ${long} longs`);
  assert.ok(short > 3 && long > 3);
});

test('selon la route : l’IA sur l’autoroute, l’autopilote habituel ailleurs, sans va-et-vient au bord', () => {
  const r = new PilotRoad();
  r.update(0.02, false);
  assert.equal(r.kind, 'town', 'known at once');
  // half a second on, half a second off: nothing changes
  for (let i = 0; i < 400; i++) r.update(0.02, Math.floor(i / 25) % 2 === 0);
  assert.equal(r.kind, 'town');
  for (let s = 0; s < ROAD_HOLD + 0.1; s += 0.02) r.update(0.02, true);
  assert.equal(r.kind, 'highway');
  assert.deepEqual([forAi('highway'), forAi('town')], [true, false]);
});

test('selon la route : un long trajet réel commence en ville, passe par l’autoroute ; un message à chaque changement', () => {
  const ride = new PilotRide(), from = { x: -307, z: -270, heading: 0 };
  const far = PLACES.map((p) => planRoute(from, p)).find((r) => r && r.length > 21_000)!;
  const told: string[] = [];
  ride.prepare({ tenzaPilot: true, tenzaPilotAuto: true, subscriptionTier: 'elite' });
  for (const [i, p] of far.pts.entries()) {
    ride.drive(0.1, {} as never, { plan: i ? null : far.summary, arrived: false, disengage: null } as never, { body: { vx: 0, vz: 0 } } as never, A, isOnHighwayZone(p.x, p.z));
    if (told[told.length - 1] !== ride.kind) told.push(ride.kind!);
    if (ride.kind === 'town') { const n = ride.news(); if (n) assert.equal(n.kind, 'town'); assert.equal(ride.news(), null, 'told once'); }
    // (no model here: the AI is not announced before it can drive)
    else assert.equal(ride.news(), null);
  }
  assert.deepEqual(told.slice(0, 2), ['town', 'highway']);
  assert.ok(told.length <= 4, told.join(' '));
});

console.log(`\n${passed} tests ok${failures.length ? `, ${failures.length} FAILED` : ''}`);
if (failures.length) process.exit(1);
