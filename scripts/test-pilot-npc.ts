// TENZA PILOT for the NPC hoverboarders (npm test): the nearest ones ride on the
// game's physics with the shared model, a few at a time; minutes of town with it
// and without: nobody hits a vehicle, no more bumps, red lights or waits than before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../ai/lab/headless';
import type { PilotCard } from '../src/ai/PilotMind';
import type { PilotFile } from '../ai/lab/network';

const THREE = await import('three');
const { town } = await import('../ai/lab/npcTown');
const { answers } = await import('../ai/lab/network');
const { cityWorld, makeScenario } = await import('../ai/lab/scenarios');
const { LabEnv } = await import('../ai/lab/LabEnv');
const { guard } = await import('../src/ai/guard');
const { Track } = await import('../src/ai/track');
const { PilotMind } = await import('../src/ai/PilotMind');
const { layoutOf } = await import('../src/ai/observation');
const { PedestrianSystem, noseOn } = await import('../src/game/engine/PedestrianSystem');
const { QUALITY_PROFILES } = await import('../src/game/engine/quality');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}
const book = JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/versions.json'), 'utf8')) as { current: number };
const file = path.join(root, `ai/brain/pilot-v${book.current}.json`), made = JSON.parse(fs.readFileSync(file, 'utf8')) as PilotFile, net = answers(made), SIZE = made.sizes[0];

console.log('TENZA PILOT, chez les PNJ');

await test('garde-fou : laisse passer ce qui coupe la route, même en biais ; ne repart pas sur la ligne d’un feu', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
  sc.start = { lat: 0, turn: 0, speed: 9 };
  sc.track.limit.fill(20);
  env.reset(sc);
  const o = { ...env.sense() }, q = sc.track.at(8), along = Math.atan2(q.hx, q.hz);
  const from = (lat: number, heading: number, speed: number) => ({ x: q.x - q.hz * lat, z: q.z + q.hx * lat, heading, speed, hl: 2.3, hw: 0.9 });
  // (heading + π/2: to the left; there at the same time as the board, 8 m on)
  assert.equal(guard({ ...o, movers: [from(7, along + Math.PI / 2, 9)] }, { drive: 1, steer: 0 }).why, 'mover', 'square across');
  assert.equal(guard({ ...o, movers: [from(60, along + Math.PI / 2, 9)] }, { drive: 1, steer: 0 }).why, null, 'far from there: we are past before it comes');
  assert.equal(guard({ ...o, movers: [from(7, along - Math.PI / 2, 9)] }, { drive: 1, steer: 0 }).why, null, 'going away');
  // turning, 7 m/s, onto someone walking beside the way (rehearsal 780, trip 130098): it brakes; turning away from them, it does not
  const walker = { ...from(1.6, along - Math.PI / 2, 1), x: o.body.x + 3 * q.hx - 1.6 * q.hz, z: o.body.z + 3 * q.hz + 1.6 * q.hx, hl: 0.45, hw: 0.35 };
  const turning = (yawRate: number) => guard({ ...o, body: { ...o.body, vx: 7 * q.hx, vz: 7 * q.hz, yawRate }, movers: [walker] }, { drive: 0, steer: 0 }).why;
  assert.equal(turning(-2), 'mover', 'the curve goes onto them');
  assert.equal(turning(2), null, 'the curve goes away from them');
  // drifting onto someone who stands beside the way; onto a rider beside us; much faster past a rider just beside: it brakes
  const beside = (ahead: number, lat: number, speed: number) => ({ x: o.body.x + ahead * q.hx - lat * q.hz, z: o.body.z + ahead * q.hz + lat * q.hx, heading: along, speed, hl: 0.45, hw: 0.35 });
  const riding = (v: number, yawRate: number, m: ReturnType<typeof beside>) => guard({ ...o, body: { ...o.body, vx: v * q.hx, vz: v * q.hz, yawRate }, movers: [m] }, { drive: 0, steer: 0 }).why;
  assert.equal(riding(9, -2, beside(4, 1.8, 0)), 'mover', 'swerving onto someone standing');
  assert.equal(riding(9, 0, beside(4, 1.8, 0)), null, 'straight past them');
  assert.equal(riding(7, -1.5, beside(0.3, 1.5, 7)), 'mover', 'closing in on the rider beside');
  assert.equal(riding(7, 0, beside(0.3, 1.5, 7)), null, 'side by side');
  assert.equal(riding(7, -2, beside(-0.8, 1.6, 5)), 'mover', 'cutting in on the rider a little behind');
  assert.equal(riding(7, 0, beside(-0.8, 1.6, 7)), null, 'a rider a little behind, each on its way');
  assert.equal(riding(9, 0, beside(2, 1.5, 3)), 'mover', 'brushing past a slow rider');
  assert.equal(riding(9, 0, beside(2, 3.5, 3)), null, 'the next lane');
  // going past a car (icy trip 22810: it moved back over too early): towards its side it brakes, along it or away from it, it does not
  const past = (over: number, ahead: number) => guard({ ...o, body: { ...o.body, vx: 5 * q.hx - over * q.hz, vz: 5 * q.hz + over * q.hx, yawRate: 0 }, movers: [{ ...beside(ahead, 1.85, 3), hl: 2.2, hw: 0.95 }] }, { drive: 0, steer: 0 }).why;
  assert.deepEqual([past(1, 1), past(1, -0.5), past(0, 1), past(-1, 1), past(1, -4.5)], ['mover', 'mover', null, null, null], 'moving back over onto the car beside');
  sc.start.speed = 0;
  env.reset(sc);
  assert.deepEqual(guard({ ...env.sense(), stopAt: 0.2 }, { drive: 1, steer: 0 }), { drive: 0, steer: 0, why: 'stop' });
  // a road that ends exactly on a metre still has a direction there
  const t = new Track([{ x: 0, z: 0 }, { x: 0, z: 50 }], 2, 10), end = t.at(53);
  assert.ok(Math.abs(end.hz - 1) < 1e-6 && Math.abs(end.z - 53) < 0.01, JSON.stringify(end));
});

await test('les plus proches seulement, 16 au plus selon la qualité, une place chacun, sans saut à la prise ni au retour ; rien sur les appareils légers', async () => {
  assert.equal(QUALITY_PROFILES.mobile.npcPilots, 0);
  assert.equal(QUALITY_PROFILES.light.npcPilots, 0);
  assert.ok(QUALITY_PROFILES.standard.npcPilots > 0 && QUALITY_PROFILES.ultra.npcPilots <= 16);
  let r = 4242;
  const was = Math.random;
  Math.random = () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296;
  const peds = new PedestrianSystem(new THREE.Scene(), false);
  peds.setTarget(120);
  peds.setScenery(cityWorld());
  let clock = 0, silent = false;
  peds.pilots.clock = () => clock;
  peds.pilots.anySpeed = true;
  const mind = new PilotMind({ version: 0, obsVersion: layoutOf(SIZE), obsSize: SIZE, parameters: 0, bytes: 0, sha256: '' } as PilotCard, {
    run: async (o, n) => (silent ? new Promise<Float32Array>(() => {}) : Float32Array.from(Array.from({ length: n }, (_, i) => net(o.slice(i * SIZE, (i + 1) * SIZE))).flatMap((a) => [a.drive, a.steer]))),
  });
  peds.pilots.use(mind);
  type P = { id: number; kind: string; x: number; z: number; v: number; gone?: boolean; stumble: number };
  const inner = peds as unknown as { peds: P[] }, last = new Map<number, { x: number; z: number; ai: boolean }>();
  let most = 0, changes = 0, worst = 0;
  const ride = (from: number, to: number, player: { x: number; z: number }) => {
    return (async () => {
      for (let i = from * 30; i < to * 30; i++) {
        clock = (i * 1000) / 30;
        for (const p of inner.peds) if ((p.kind === 'walker' || p.kind === 'jogger') && p.id % 4) p.gone = true;
        peds.update(1 / 30, i / 30, player);
        await null; await null; await null; await null;
        most = Math.max(most, peds.pilots.rides.size);
        assert.equal(mind.seated, peds.pilots.rides.size, 'one seat each');
        for (const p of inner.peds) {
          if (p.kind !== 'hoverboarder') continue;
          const ai = peds.pilots.rides.has(p as never), l = last.get(p.id);
          if (l && l.ai !== ai) {
            changes++;
            worst = Math.max(worst, Math.hypot(p.x - l.x, p.z - l.z) - (p.v * 1.3) / 30);
          }
          last.set(p.id, { x: p.x, z: p.z, ai });
        }
      }
    })();
  };
  try {
    const at = { x: 60, z: -20 };
    await ride(0, 20, at);
    assert.equal(most, 0, 'none asked for: none');
    peds.pilots.max = 3;
    await ride(20, 70, at);
    assert.equal(most, 3);
    assert.ok(changes >= 4 && worst < 0.12, `${changes} changes of hands, ${worst.toFixed(2)} m at worst`);
    // the model gone quiet: they ride on
    silent = true;
    const s = inner.peds.filter((p) => peds.pilots.rides.has(p as never)).length;
    await ride(70, 80, at);
    assert.ok(s > 0 && [...peds.pilots.rides.values()].every((q) => q.co.driver === 'usual' && Math.abs(q.co.place.lat) < 1.2));
    // someone else's world: no seat kept
    peds.setShared('puppet');
    assert.equal(mind.seated, 0);
  } finally {
    Math.random = was;
  }
});

await test('au carrefour : la voiture passe devant qui la laisse passer ; le PNJ n’avance pas dans une voiture juste devant lui', async () => {
  // (town of 28 December: each waited for the other, then the rider rode into the van)
  const { TrafficSystem } = await import('../src/game/engine/TrafficSystem');
  const traffic = new TrafficSystem(new THREE.Scene(), false) as unknown as { letsBy: (v: unknown, r: unknown, ahead: number, lat: number) => boolean };
  const van = { type: 'van', turning: false }, still = { x: 0, z: 0, speed: 0 };
  assert.equal(traffic.letsBy(van, still, 1.06, 1.46), true, 'beside its nose, its side clear of them');
  assert.equal(traffic.letsBy(van, still, 1.06, 1.1), false, 'too close to its side');
  assert.equal(traffic.letsBy(van, still, 4, 1.46), false, 'in front of it');
  assert.equal(traffic.letsBy(van, { ...still, speed: 2 }, 1.06, 1.46), false, 'they are riding on');
  const car = (x: number, z: number, heading: number) => ({ x, z, heading, speed: 0 }), p = { x: 0, z: 0, heading: 0, v: 0 };
  assert.equal(noseOn(p, car(1.6, 1.6, -Math.PI / 2)), true, 'its nose right across the way');
  assert.equal(noseOn(p, car(3.4, 1.6, -Math.PI / 2)), false, 'its nose short of the way');
  assert.equal(noseOn(p, car(1.6, 0.5, 0)), false, 'side by side');
  assert.equal(noseOn(p, car(0, -2.6, 0)), false, 'behind');
  assert.equal(noseOn({ ...p, v: 5 }, car(0, 4, Math.PI / 2)), true, 'across, further on, at speed');
});

await test('quatre minutes de ville avec circulation : aucun véhicule touché ; ni plus de chocs, ni plus de feux grillés, ni plus de blocages qu’avec les règles seules', async () => {
  const add = (l: Awaited<ReturnType<typeof town>>[], k: 'things' | 'cars' | 'npcs' | 'reds' | 'stuck' | 'ridden' | 'stops' | 'kmDone') => l.reduce((a, m) => a + m[k], 0);
  const rules = [], pilot = [];
  for (const seed of [21, 25]) {
    rules.push(await town(null, seed, 2));
    pilot.push(await town(file, seed, 2));
  }
  const say = (l: typeof rules) => `${add(l, 'kmDone').toFixed(1)} km, ${add(l, 'cars')} cars, ${add(l, 'things')} things, ${add(l, 'npcs')} riders, ${add(l, 'reds')} reds of ${add(l, 'stops')}, stuck ${add(l, 'stuck').toFixed(0)} s`;
  console.log(`      règles : ${say(rules)}\n      IA     : ${say(pilot)}, elle conduit ${pilot.map((m) => `${(100 * (m.pilot.pilotShare as number)).toFixed(0)} %`).join(', ')}`);
  assert.equal(add(pilot, 'cars'), 0);
  assert.ok(add(pilot, 'things') + add(pilot, 'npcs') <= add(rules, 'things') + add(rules, 'npcs') + 1);
  assert.ok(add(pilot, 'reds') <= add(rules, 'reds') + 1);
  assert.ok(add(pilot, 'stuck') <= add(rules, 'stuck') + 10);
  for (const m of pilot) assert.ok((m.pilot.pilotShare as number) > 0.85 && (m.pilot.taken as number) > 5 && m.worstLat < 1.2, JSON.stringify(m));
});

console.log(`${passed} ok${failures.length ? `, FAIL: ${failures.join(' | ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
