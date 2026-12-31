// The airports and the trip by plane (data/airports.ts, engine/Flight.ts): one
// per main city, on free ground, a street before the doors; the trip in order,
// the plane without a jump, the camera up in three steps (npm test).
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { loadYaounde, ydeNearestStreet } from '../src/data/yaounde';
import { AIRPORTS, AIRPORT_BLOCK, AIRPORT_REACH, planeFare, airportAt, inAirfield } from '../src/data/airports';
import { WORLDS, worldAt } from '../src/data/worlds';
import { getDistrict, getGroundHeight, isInsideWorld } from '../src/data/world';
import { placesNear } from '../src/data/places';
import { stallsIn } from '../src/game/world/YaoundeStalls';
import { Flight, FLIGHT_SECS, STEPS, type FlightPhase } from '../src/game/engine/Flight';
import { WORLDS_TRANSLATIONS } from '../src/utils/i18n_worlds';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
await loadYaounde(async (f) => {
  const b = readFileSync(`public/worlds/yaounde/${f}`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
});
const ground = (x: number, z: number) => getGroundHeight(x, z);

test('one airport per world, in its main city only', () => {
  assert.deepEqual(Object.keys(AIRPORTS).sort(), [...WORLDS].sort());
  for (const w of WORLDS) {
    const a = AIRPORTS[w];
    assert.equal(a.world, w);
    assert.equal(worldAt(a.exit.x, a.exit.z), w);
    assert.equal(placesNear(a.exit.x, a.exit.z, 'airport').length, 1);
    assert.equal(placesNear(a.exit.x, a.exit.z, 'airport')[0].id, a.id);
  }
  assert.equal(getDistrict(AIRPORT_BLOCK.x, AIRPORT_BLOCK.z), 'airport');
  // (TENZA City itself is under 1 km across from its middle; the quarters are km away)
  assert.ok(Math.hypot(AIRPORTS.tenza.exit.x, AIRPORTS.tenza.exit.z) < 700);
});

test('the doors: within reach from the exit, inside the world, by a street', () => {
  for (const a of Object.values(AIRPORTS)) {
    assert.ok(isInsideWorld(a.exit.x, a.exit.z));
    assert.equal(airportAt(a.exit.x, a.exit.z), a);
    assert.equal(airportAt(a.door.x + AIRPORT_REACH + 40, a.door.z), null);
    for (const w of a.walks) assert.ok(Math.hypot(w[w.length - 1].x - a.door.x, w[w.length - 1].z - a.door.z) < 3, 'the travellers reach the doors');
  }
  const y = AIRPORTS.yaounde.exit;
  assert.ok(ydeNearestStreet(y.x, y.z, 60), 'a street near Yaoundé’s');
  const near = stallsIn(AIRPORTS.yaounde.door.x - 250, AIRPORTS.yaounde.door.z - 250, 500, []).filter((s) => Math.hypot(s.x - AIRPORTS.yaounde.door.x, s.z - AIRPORTS.yaounde.door.z) < 34);
  assert.equal(near.length, 0, 'no stall before the doors');
});

test('the runways: long enough, flat enough, off the city’s streets', () => {
  for (const a of Object.values(AIRPORTS)) {
    const r = a.runway, L = Math.hypot(r.bx - r.ax, r.bz - r.az);
    assert.ok(a.world === 'dakar' ? L > 3400 && L < 3600 /* Yoff's real 03/21, 3,490 m */ : L > 1700 && L < 2100, `${a.world}: ${L}`);
    if (a.world === 'tenza') {
      assert.ok(inAirfield(r.ax, r.az) && inAirfield(r.bx, r.bz));
      continue;
    }
    for (let s = 0; s + 30 <= L; s += 30) {
      const p = (q: number) => ground(r.ax + ((r.bx - r.ax) * q) / L, r.az + ((r.bz - r.az) * q) / L);
      assert.ok(Math.abs(p(s + 30) - p(s)) < 0.9, `a slope at ${s} m`);
    }
  }
});

const ORDER: FlightPhase[] = ['board', 'takeoff', 'up1', 'up2', 'up3', 'away', 'down1', 'down2', 'down3', 'land', 'done'];
test('the trip: every phase in order; it waits for the other world', () => {
  for (const [from, to] of [['tenza', 'yaounde'], ['yaounde', 'tenza'], ['tenza', 'dakar'], ['dakar', 'tenza']] as const) {
    const f = new Flight(from, to, ground), seen: FlightPhase[] = [f.phase];
    for (let t = 0; t < 30; t += 1 / 30) {
      const p = f.update(1 / 30, false);
      if (p) seen.push(p);
    }
    assert.equal(f.phase, 'away', 'on the map until it is there');
    for (let t = 0; t < 20; t += 1 / 30) {
      const p = f.update(1 / 30, true);
      if (p) seen.push(p);
    }
    assert.deepEqual(seen, ORDER);
    assert.equal(f.update(1, true), null);
  }
});

test('the plane: no jump, never under the ground, the wheels down on the runway', () => {
  for (const [from, to] of [['tenza', 'yaounde'], ['yaounde', 'tenza']] as const) {
    const f = new Flight(from, to, ground);
    let last: { x: number; y: number; z: number } | null = null, was: FlightPhase = f.phase;
    while (f.phase !== 'done') {
      const p = f.plane();
      if (p) {
        assert.ok(p.y >= -0.01 && Number.isFinite(p.x + p.y + p.z + p.pitch));
        const cut = f.phase === 'takeoff' && was === 'board';
        if (last && !cut) assert.ok(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < 100 / 30 + 0.6, `${from} ${f.phase} ${f.t.toFixed(2)}: ${Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)}`);
        if (p.y > ground(f.airport.exit.x, f.airport.exit.z) + 90) assert.ok(!p.gear);
        last = { x: p.x, y: p.y, z: p.z };
      } else last = null;
      was = f.phase;
      f.update(1 / 30, true);
    }
  }
});

test('the camera: three steps up, three down, always over the plane; the player walks up the stairs', () => {
  const f = new Flight('tenza', 'dakar', ground), high: Record<string, number> = {};
  let top = 0;
  while (f.phase !== 'done') {
    const v = f.view(), p = f.plane(), w = f.walker();
    if (v && p) high[f.phase] = v.pos.y - p.y;
    if (w) {
      assert.equal(f.phase, 'board');
      top = w.y - ground(w.x, w.z);
    }
    f.update(1 / 30, true);
  }
  assert.ok(Math.abs(high.up1 - STEPS[0]) < 25 && Math.abs(high.up2 - STEPS[1]) < 60 && Math.abs(high.up3 - STEPS[2]) < 130, JSON.stringify(high));
  assert.ok(high.down1 > high.down2 && high.down2 > high.down3 && high.down3 > high.land);
  assert.ok(top > 2, 'up to the door');
});

test('a key goes on: to the map, then out; not in the first instants', () => {
  const f = new Flight('yaounde', 'tenza', ground);
  assert.equal(f.skip(), null);
  f.update(1, false);
  assert.equal(f.skip(), 'away');
  assert.equal(f.skip(), null, 'the map waits for the world');
  assert.equal(f.update(FLIGHT_SECS.away + 0.1, true), 'down1');
  assert.equal(f.skip(), 'done');
});

test('a ticket is paid; its words are there in every language', () => {
  assert.equal(planeFare('tenza', 'yaounde'), 850);
  assert.equal(planeFare('yaounde', 'tenza'), 850);
  assert.equal(planeFare('tenza', 'dakar'), 500);
  assert.equal(planeFare('dakar', 'tenza'), 500);
  assert.ok(planeFare('yaounde', 'dakar') > planeFare('tenza', 'dakar'));
  for (const [lang, w] of Object.entries(WORLDS_TRANSLATIONS)) for (const k of ['world_fly', 'n_fly_money', 'n_fly_paid', 'n_fly_refund']) assert.ok((w as Record<string, string>)[k]?.includes('{price}'), `${lang} ${k}`);
});

console.log(`airports: ${passed} tests ok`);
