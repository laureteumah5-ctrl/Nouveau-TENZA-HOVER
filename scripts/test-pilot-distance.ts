// The safety distance (npm test): 5, 10, 25, 40, 60 m asked for. What the model
// is shown of it, what it is paid for, and how the game's pilot really keeps it.
import '../ai/lab/headless';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { LabEnv, DECISION } = await import('../ai/lab/LabEnv');
const { DISTANCES, KINDS, makeScenario } = await import('../ai/lab/scenarios');
const { network } = await import('../ai/lab/network');
const { referenceDrive } = await import('../ai/lab/reference');
const { OBS_FULL, OBS_SIZE } = await import('../src/ai/observation');
const { keeping, leadOf, wantedGap } = await import('../src/ai/follow');
const { FRESH, GAPS, verdict } = await import('../ai/learn/verdict');
type Trip = import('../ai/learn/verdict').Trip;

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
const root = path.resolve(import.meta.dirname, '..');
type Env = InstanceType<typeof LabEnv>;
const leadNow = (e: Env) => leadOf(e.sense());
/** Holds the line like the reference driver, and `want(v)` metres behind whoever is in front. */
const holding = (want: (v: number) => number) => (e: Env) => {
  const d = referenceDrive(e.sense()), l = leadNow(e), v = Math.max(0, e.phys.forwardSpeed);
  if (!l) return d;
  const target = l.speed + 0.35 * (l.gap - want(v));
  return { drive: Math.min(d.drive, Math.max(-1, Math.min(1, (target - v) * 0.5))), steer: d.steer };
};

console.log('TENZA PILOT, distances de sécurité');

await test('ce qui est demandé : les mètres choisis dès 20 km/h, à toutes les vitesses ; moins au pas', () => {
  for (const d of DISTANCES) for (const kmh of [20, 35, 50, 90, 130, 250]) assert.equal(wantedGap(d, kmh / 3.6), d, `${d} m at ${kmh} km/h`);
  for (const d of DISTANCES) {
    assert.ok(wantedGap(d, 0) >= 2.25 && wantedGap(d, 0) <= 5);
    for (let v = 0; v < 30; v++) assert.ok(wantedGap(d, v + 1) >= wantedGap(d, v) && wantedGap(d + 5, v) >= wantedGap(d, v));
  }
  assert.deepEqual([wantedGap(-3, 10), wantedGap(900, 10)], [wantedGap(5, 10), 60]);
});

await test('ce qui est vu : la distance demandée, celui devant, l’écart ; rien de ce qui croise ou vient en face', () => {
  const env = new LabEnv(), obs = new Float32Array(OBS_FULL);
  for (const d of DISTANCES) {
    env.reset(makeScenario('follow', 3, 0.5, d));
    env.observe(obs);
    const v = Math.max(0, env.phys.forwardSpeed), l = leadNow(env)!;
    assert.ok(Math.abs(obs[OBS_SIZE] - wantedGap(d, v) / 60) < 1e-6);
    assert.ok(l && Math.abs(obs[OBS_SIZE + 1] - (1 - l.gap / 100)) < 1e-6);
    // (the gap: from the front of the rider to its rear bumper)
    const a = env.actors[0];
    assert.ok(Math.abs(l.gap - (a.s - env.s - a.hl - 0.55)) < 1.5, `${l.gap} / ${a.s - env.s}`);
  }
  const at = (env.sc.track.at(env.s + 15)), front = { x: at.x, z: at.z, speed: 5, hl: 2.2, hw: 0.9, heading: Math.atan2(at.hx, at.hz) }, o = env.sense();
  assert.ok(leadOf({ ...o, movers: [front] }));
  for (const turn of [Math.PI, Math.PI / 2, -Math.PI / 2]) assert.equal(leadOf({ ...o, movers: [{ ...front, heading: front.heading + turn }] }), null);
  assert.equal(leadOf({ ...o, movers: [{ ...front, x: at.x - at.hz * 4, z: at.z + at.hx * 4 }] }), null, 'in the next lane');
});

await test('la récompense : à la bonne distance elle est pleine ; trop près elle est reprise ; à la traîne elle s’en va', () => {
  assert.deepEqual([1, 1.2, 0.85, 0.7, 0.35, 0, 1.6, 3].map((r) => Math.round(keeping(r * 20, 20) * 100) / 100 + 0), [1, 1, 0, -1, -1.5, -2, 0, 0]);
  const env = new LabEnv();
  for (const d of [10, 25, 40, 60]) {
    const play = (part: number) => Array.from({ length: 10 }, (_, i) => {
      env.reset(makeScenario('follow', 700 + i, 0.4, d));
      const drive = holding((v) => part * wantedGap(d, v));
      while (env.outcome === 'running') {
        const a = drive(env);
        env.step(a.drive, a.steer);
      }
      return env.stats();
    });
    const good = play(1.08), close = play(0.6), sum = (l: { reward: number }[]) => l.reduce((s, t) => s + t.reward, 0) / l.length;
    const kept = (l: { kept: number; behind: number }[]) => l.reduce((s, t) => s + t.kept, 0) / l.reduce((s, t) => s + t.behind, 0);
    assert.ok(sum(good) > sum(close) + 5, `${d} m: ${sum(good).toFixed(1)} at the distance, ${sum(close).toFixed(1)} too close`);
    assert.ok(kept(good) > 0.75 && kept(close) < 0.2, `${d} m: kept ${kept(good).toFixed(2)} / ${kept(close).toFixed(2)}`);
  }
});

await test('les anciens examens n’ont pas bougé : mêmes trajets, avec les 20 m habituels', () => {
  assert.ok(!(KINDS as readonly string[]).includes('follow') && KINDS.length === 12);
  assert.equal(makeScenario('traffic', 5, 0.5).distance, undefined);
  assert.deepEqual([0, 1, 2, 3, 4].map((s) => makeScenario('follow', s, 0).distance), [...DISTANCES]);
});

await test('le juge : une distance moins bien tenue refuse ; une bien mieux tenue peut suffire', () => {
  const trips = (part: Record<number, number>, reward = 0): Trip[] => [
    ...Array.from({ length: 1200 }, (_, i): Trip => ({ test: FRESH, id: `${i}`, kind: 'city', ok: i % 100 > 0, out: i % 100 ? 'arrived' : 'offTrack', reward: reward + (i % 7), time: 30, guard: 0.001 })),
    ...DISTANCES.flatMap((d) => Array.from({ length: 40 }, (_, i): Trip => ({ test: GAPS, id: `${d} ${i}`, kind: `${d} m`, ok: true, out: 'arrived', reward: 1, time: 30, guard: 0, behind: 20, kept: 20 * part[d] }))),
  ];
  const says = (a: Record<number, number>, reward = 0) => verdict({ trips: trips(a, reward), towns: [] }, { trips: trips({ 5: 0.95, 10: 0.5, 25: 0.2, 40: 0.2, 60: 0.2 }), towns: [] });
  assert.match(says({ 5: 0.91, 10: 0.9, 25: 0.9, 40: 0.9, 60: 0.9 }).why, /safety distance of 5 m kept less often \(91.0 % of the time against 95.0 %\)/);
  assert.match(says({ 5: 0.95, 10: 0.9, 25: 0.9, 40: 0.9, 60: 0.9 }).why, /far more often/);
  // (the player's rule: 90 % of the time at each distance, however much better than before)
  assert.match(says({ 5: 0.95, 10: 0.9, 25: 0.9, 40: 0.89, 60: 0.9 }).why, /40 m kept 89.0 % of the time only/);
  assert.equal(says({ 5: 0.95, 10: 0.5, 25: 0.2, 40: 0.2, 60: 0.22 }).accepted, false);
  assert.equal(says({ 5: 0.95, 10: 0.9, 25: 0.9, 40: 0.9, 60: 0.9 }, -1).accepted, false, 'not at the price of a worse ride');
});

await test('pour de vrai : le pilote du jeu à 5, 10, 25, 40 et 60 m', () => {
  const book = JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/versions.json'), 'utf8')) as { current: number; versions: { id: number; file: string; observation: { size: number }; distances?: Record<string, { kept: number }> }[] };
  const v = book.versions.find((x) => x.id === book.current)!, drive = network(JSON.parse(fs.readFileSync(path.join(root, 'ai/brain', v.file.replace('.pt', '.json')), 'utf8')));
  const env = new LabEnv();
  env.guarded = true;
  const line: string[] = [];
  for (const d of DISTANCES) {
    let behind = 0, kept = 0, ratio = 0;
    for (let i = 0; i < 20; i++) {
      env.reset(makeScenario('follow', 900 + i, (i % 11) / 10, d));
      while (env.outcome === 'running') {
        const a = drive(env);
        env.step(a.drive, a.steer);
      }
      const s = env.stats();
      assert.ok(s.outcome !== 'hitVehicle' && s.outcome !== 'hitPerson', `${d} m, trip ${900 + i}: ${s.outcome}`);
      behind += s.behind;
      kept += s.kept;
      ratio += s.ratio;
    }
    assert.ok(behind > 60 * DECISION);
    line.push(`${d} m : ${((100 * kept) / behind).toFixed(0)} % (×${(ratio / behind).toFixed(2)})`);
    // (a pilot judged on it keeps it here as at its exam)
    const said = v.distances?.[`${d} m`]?.kept;
    if (said !== undefined) assert.ok(kept / behind > said - 0.12, `${d} m: ${(kept / behind).toFixed(2)}, the judge said ${said}`);
  }
  console.log(`    (version ${v.id}, distance tenue : ${line.join(', ')})`);
});

await test('l’agent qui demande au hasard (5 à 60 m, 20 km/h jusqu’au maximum de la planche) : les deux autopilotes le tiennent', async () => {
  const { askedTrip } = await import('../ai/lab/autopilotTrip'), { answers } = await import('../ai/lab/network');
  const book = JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/versions.json'), 'utf8')) as { current: number };
  const model = answers(JSON.parse(fs.readFileSync(path.join(root, `ai/brain/pilot-v${book.current}.json`), 'utf8')));
  let speed = 0, metres = 0, top = 0;
  for (const seed of [500, 501, 502, 503, 504]) for (const m of [null, model]) {
    const a = askedTrip(seed, m, m ? 0.05 : 0), who = `${m ? 'IA' : 'habituel'}, trajet ${seed} (${a.speed} km/h, ${a.distance} m)`;
    assert.equal(a.trip.outcome, 'arrived', who);
    assert.ok(Math.abs(a.rode - a.speed) < 3, `${who} : ${a.rode.toFixed(1)} km/h`);
    for (const g of a.gaps) assert.ok(Math.abs(g.mean - a.distance) < 2, `${who} : ${g.mean.toFixed(1)} m`);
    speed = Math.max(speed, Math.abs(a.rode - a.speed));
    metres = Math.max(metres, ...a.gaps.map((g) => Math.abs(g.mean - a.distance)));
    top = Math.max(top, a.speed);
  }
  console.log(`    (jusqu’à ${top} km/h ; au pire ${speed.toFixed(1)} km/h et ${metres.toFixed(1)} m d’écart)`);
});

console.log(`\n${passed} ok, ${failures.length} échec(s)`);
if (failures.length) process.exit(1);
