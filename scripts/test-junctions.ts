// The city's junctions with the real traffic, a few minutes of it (npm test):
// nobody stands still in the middle of a junction (cars used to block one
// another face to face there), nobody drives through another; and the snow
// builds up on the cars while it falls, then melts.
import assert from 'node:assert/strict';

const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
(globalThis as unknown as { document: unknown }).document = { createElement: el, createElementNS: () => el() };
const THREE = await import('three');
const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
const { controlJunctions, tickJunctions } = await import('../src/game/world/signals');
const { BLOCK_SIZE, ROAD_HALF } = await import('../src/data/world');

interface Car { id: number; active: boolean; highway: boolean; gas?: unknown; ramp?: unknown; vanish: number; x: number; z: number; speed: number; snow?: number }

/** `secs` of traffic round a player standing at a junction: what happened in the junctions. */
function drive(seed: number, night: boolean, deep: number, secs: number) {
  let s = seed;
  const random = Math.random;
  Math.random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const t = new TrafficSystem(new THREE.Scene(), false);
  t.setDensity(60, 0);
  if (deep) t.setSnow(1, 1, deep);
  // (the list itself is replaced as cars come and go)
  const cars = () => (t as unknown as { vehicles: Car[] }).vehicles;
  const p = { x: night ? 480 : 40, z: 40, heading: 0, speed: 0, mounted: false };
  const still = new Map<Car, number>();
  let longest = 0, crossed = 0, through = 0;
  const dt = 1 / 30;
  for (let i = 0; i < secs * 30; i++) {
    if (i % 30 === 0) controlJunctions(p.x, p.z, i * dt, night ? 3 : 14);
    if (i % 8 === 0) {
      const d = t.signalDemand(p);
      tickJunctions(8 * dt, (ix, iz) => ({ ns: d.get(`${ix},${iz}`)?.ns ?? 0, ew: d.get(`${ix},${iz}`)?.ew ?? 0, walkNS: 0, walkEW: 0 }));
    }
    t.update(dt, i * dt, p);
    for (const v of cars()) {
      const ix = Math.round(v.x / BLOCK_SIZE) * BLOCK_SIZE, iz = Math.round(v.z / BLOCK_SIZE) * BLOCK_SIZE;
      if (!v.active || v.highway || v.gas || v.ramp || v.vanish || Math.abs(v.x - ix) >= ROAD_HALF || Math.abs(v.z - iz) >= ROAD_HALF) {
        if (still.delete(v)) crossed++;
        continue;
      }
      const h = v.speed < 0.4 ? (still.get(v) ?? 0) + dt : still.get(v) ?? 0;
      longest = Math.max(longest, h);
      still.set(v, h);
      if (i % 15 === 0) for (const o of cars()) if (o.id > v.id && o.active && !o.gas && !o.vanish && Math.hypot(o.x - v.x, o.z - v.z) < 1.9) through++;
    }
  }
  Math.random = random;
  return { longest, crossed, through, t, cars, p };
}

console.log('Carrefours');
for (const [name, night, deep] of [['le jour', false, 0], ['la nuit, feux clignotants', true, 0], ['dans la neige profonde', false, 0.8]] as const) {
  const r = drive(7, night, deep, 150);
  assert.ok(r.crossed > 60, `${name}: ${r.crossed} cars through the junctions`);
  assert.ok(r.longest < 6, `${name}: a car stood ${r.longest.toFixed(1)} s in the middle of a junction`);
  assert.equal(r.through, 0, `${name}: cars through one another`);
  console.log(`  ✓ ${name} : ${r.crossed} passages, personne bloqué au milieu (au plus ${r.longest.toFixed(1)} s)`);
}
{
  // the snow on the cars
  const { t, cars, p } = drive(3, false, 0, 5);
  const mean = () => { const a = cars().filter((v) => v.active); return a.reduce((n, v) => n + (v.snow ?? 0), 0) / a.length; };
  const run = (secs: number) => { for (let i = 0; i < secs * 30; i++) t.update(1 / 30, i / 30, p); };
  assert.ok(mean() < 0.01, 'dry cars in dry weather');
  t.setSnow(1, 0.3, 0);
  run(45);
  const white = mean();
  assert.ok(white > 0.3, `white after 45 s of snow (${white.toFixed(2)})`);
  t.setSnow(0, 0, 0);
  run(45);
  assert.ok(mean() < white - 0.1, 'it melts once the snow has stopped');
  console.log('  ✓ la neige s’accumule sur les voitures pendant qu’il neige, puis fond');
}
console.log('4 tests réussis.');
process.exit(0);
