// The training lab of TENZA PILOT AI (npm test): it rides exactly like the game
// (two rides recorded in the real game, replayed here), its senses are right
// (sides, distances), a trip is the same each time, every kind of scenario can
// be done, bad driving is punished, and the worker answers Python's messages.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../ai/lab/headless';
import type { PilotFile } from '../ai/lab/network';

const { LOW_IDS, boardOf, DRY } = await import('../ai/lab/board');
const { LabEnv } = await import('../ai/lab/LabEnv');
const { referenceDrive } = await import('../ai/lab/reference');
const { ICE, KINDS, cityWorld, makeScenario } = await import('../ai/lab/scenarios');
const { Rng } = await import('../ai/lab/rng');
const { network } = await import('../ai/lab/network');
const { LAYOUTS, OBS_FULL, OBS_SIZE } = await import('../src/ai/observation');
const { guard } = await import('../src/ai/guard');
const { iceAt, iceWorst } = await import('../src/systems/Climate');
const { CollisionWorld } = await import('../src/game/engine/CollisionSystem');
const { HoverboardPhysics } = await import('../src/game/engine/HoverboardPhysics');
type Env = InstanceType<typeof LabEnv>;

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
function ride(env: Env, drive: (e: Env) => { drive: number; steer: number }) {
  while (env.outcome === 'running') {
    const d = drive(env);
    env.step(d.drive, d.steer);
  }
  return env.stats();
}
const reference = (e: Env) => referenceDrive(e.sense());

console.log('TENZA AI TRAINING LAB');

await test('même physique que le jeu : deux trajets enregistrés dans le vrai jeu, refaits à un centimètre près', () => {
  const f = JSON.parse(fs.readFileSync(path.join(root, 'ai/lab/fixtures/game-rides.json'), 'utf8')) as {
    rides: { board: number; mode: 'eco' | 'standard' | 'sport'; start: Record<string, number | boolean>; steps: number[][] }[];
  };
  for (const r of f.rides) {
    const paramsAt = boardOf({ id: r.board, mode: r.mode, gyro: true, accessories: [0] }, DRY);
    const p = Object.assign(new HoverboardPhysics(cityWorld()), r.start);
    let worst = 0, dist = 0, lx = p.x, lz = p.z;
    for (const [dt, throttle, brake, steer, feet, x, z] of r.steps) {
      p.stepMounted(dt, { throttle, brake, steer, jump: false, feetActive: feet === 1 }, paramsAt(p.speed), true);
      worst = Math.max(worst, Math.hypot(p.x - x, p.z - z));
      dist += Math.hypot(x - lx, z - lz);
      lx = x;
      lz = z;
    }
    assert.ok(dist > 10, `${dist.toFixed(0)} m ridden`);
    assert.ok(worst < 0.01, `board ${r.board}: ${worst.toFixed(4)} m apart after ${dist.toFixed(0)} m`);
  }
});

await test('capteurs : distance exacte aux obstacles, même les poteaux fins', () => {
  const w = cityWorld(), r = new Rng(5);
  let seen = 0;
  for (let i = 0; i < 1500; i++) {
    const x = r.range(-500, 500), z = r.range(-500, 500), a = r.range(0, 6.283);
    if (w.isBlocked(x, z, 0.5)) continue;
    const exact = w.castRay(x, z, Math.sin(a), Math.cos(a), 30, 0.4, 0.2);
    const fine = w.raycast(x, z, Math.sin(a), Math.cos(a), 30, 0.4, 0.2, 0.05);
    if (fine < 29) seen++;
    // (raycast looks every 5 cm, and counts from the front of the body)
    const d = (exact === Infinity ? 30 : exact) - (fine === Infinity ? 30 : Math.min(30, fine + 0.4));
    assert.ok((d < 0.01 && d > -0.06) || fine === 0, `ray ${i}: ${exact} / ${fine}`);
  }
  assert.ok(seen > 200, `${seen} obstacles met`);
});

await test('capteurs : la droite est à droite (tracé, rayons, volant)', () => {
  const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
  sc.start = { lat: 0, turn: 0, speed: 6 };
  sc.world = new CollisionWorld();
  env.reset(sc);
  const q = sc.track.at(12), right = { x: -q.hz, z: q.hx };
  sc.world.addCircle(q.x + right.x * 2, q.z + right.z * 2, 0.6, 1.5, 'prop');
  const obs = new Float32Array(OBS_FULL);
  env.observe(obs);
  const rays = OBS_SIZE - 5 * 7 - 16; // first ray
  assert.ok(obs[rays + 4] > 0 && obs[rays + 3] === 0, 'the ray 9° to the right meets the post, not the one to the left');
  const lat = env.lat;
  for (let i = 0; i < 6; i++) env.step(0, 0.3);
  assert.ok(env.lat > lat + 0.2, `steer + goes right (${env.lat.toFixed(2)} m)`);
  env.observe(obs);
  assert.ok(obs[16] > 0 && obs[21] < 0, 'right of the line, and the line ahead on the left');
});

await test('même numéro, même trajet : tout est rejouable', () => {
  for (const kind of KINDS) {
    const run = () => {
      const env = new LabEnv();
      env.reset(makeScenario(kind, 7, 0.8));
      const s = ride(env, reference);
      return JSON.stringify([s, env.phys.x, env.phys.z]);
    };
    assert.equal(run(), run(), kind);
  }
});

await test('chaque scénario est faisable (conducteur de référence), à 10 comme à 60 images par seconde', () => {
  const env = new LabEnv(), obs = new Float32Array(OBS_FULL);
  const bad: string[] = [];
  let n = 0;
  for (const kind of KINDS) {
    for (let i = 0; i < 16; i++) {
      env.frames = i % 2 ? 6 : 1;
      env.reset(makeScenario(kind, 500 + i, (i % 8) / 7));
      ride(env, (e) => {
        e.observe(obs);
        assert.ok(obs.every((v) => Number.isFinite(v) && Math.abs(v) <= 2.001), `${kind} ${i}: observation out of range`);
        return reference(e);
      });
      n++;
      if (!env.success) bad.push(`${kind}:${500 + i} ${env.outcome}`);
    }
  }
  assert.ok(bad.length <= n * 0.02, `${bad.length} of ${n} missed: ${bad.join(', ')}`);
});

await test('glace : elle fait glisser les planches basses et à roues, pas les autres, et chaque trajet glacé reste faisable', () => {
  const o = { mode: 'standard' as const, gyro: true, accessories: [] }, icy = { ...DRY, ice: 0.6 };
  for (const id of [0, 2, 15, 17]) {
    const at = boardOf({ id, ...o }, icy), dry = boardOf({ id, ...o }, DRY)(8), spot = at(8), sheet = at(8, 1);
    // On a dry spot of an icy road: the usual board, but the brakes to count on are those of the ice
    assert.deepEqual({ ...spot, brakeAhead: undefined }, { ...dry, brakeAhead: undefined }, `${id}: dry spot`);
    assert.equal(spot.brakeAhead, sheet.brakeDecel);
    assert.ok(sheet.brakeDecel < 0.62 * dry.brakeDecel && sheet.grip < 0.3 * dry.grip && sheet.hold! < 0.8, `${id}: on ice`);
  }
  for (const id of [5, 9, 16]) {
    assert.ok(!LOW_IDS.includes(id));
    assert.deepEqual(boardOf({ id, ...o }, icy)(8, 1), boardOf({ id, ...o }, DRY)(8), `${id}: clear of the ice`);
  }
  // The iciest one may meet: never less than what is there
  for (const ice of [0, 0.03, 0.08, 0.3, 1]) for (let i = 0; i < 400; i++) assert.ok(iceAt(ice, i * 1.7, i * 3.1) <= iceWorst(ice) + 1e-9);
  const env = new LabEnv(), bad: string[] = [];
  let slid = 0;
  for (let i = 0; i < 96; i++) {
    env.frames = i % 2 ? 6 : 1;
    env.reset(makeScenario(ICE, 600 + i, (i % 8) / 7));
    assert.equal(env.sc.kind, ICE);
    ride(env, (e) => {
      if (e.under > 0.5 && LOW_IDS.includes(e.sc.board.id)) slid++;
      return reference(e);
    });
    if (!env.success) bad.push(`${600 + i} ${env.outcome}`);
  }
  assert.ok(slid > 3000, `${slid} moments on ice`);
  assert.ok(bad.length <= 4, `${bad.length} of 96 missed: ${bad.join(', ')}`);
});

await test('garde-fou : sur une route glacée, il freine plus tôt, avant d\'être sur la plaque', () => {
  // Straight at someone standing in the lane, on a dry spot; `ice`: the road has sheets of ice
  const starts = (ice: number) => {
    const env = new LabEnv();
    env.reset(makeScenario('straight', 3, 0));
    const at = boardOf({ id: 2, mode: 'standard', gyro: true, accessories: [] }, { ...DRY, ice }), b = env.phys, fx = Math.sin(b.heading), fz = Math.cos(b.heading), params = at(5);
    b.vx = 5 * fx;
    b.vz = 5 * fz;
    for (let d = 25; d > 0; d -= 0.1) {
      const o = { ...env.sense(), params, movers: [{ x: b.x + fx * d, z: b.z + fz * d, heading: 0, speed: 0, hl: 0.45, hw: 0.35 }] };
      if (guard(o, { drive: 0.5, steer: 0 }).why === 'mover') return d;
    }
    return 0;
  };
  const dry = starts(0), icy = starts(0.6);
  // (it has the metres to stop on the ice itself: 25 / 2 / 5.28 = 2.4 m, and a margin)
  assert.ok(icy > dry + 1 && icy > 3.5, `dry ${dry.toFixed(1)} m, icy road ${icy.toFixed(1)} m`);
});

await test('mal conduire coûte : plein gaz sans tourner, ou ne rien faire, ne réussit jamais', () => {
  const env = new LabEnv();
  for (const kind of KINDS) {
    env.reset(makeScenario(kind, 3, 0.6));
    const good = ride(env, reference).reward;
    env.reset(makeScenario(kind, 3, 0.6));
    const flat = ride(env, () => ({ drive: 1, steer: 0 }));
    assert.ok(!env.success && flat.reward < good, `${kind}: full throttle ${flat.outcome} ${flat.reward.toFixed(1)} / ${good.toFixed(1)}`);
    env.reset(makeScenario(kind, 3, 0.6));
    const still = ride(env, () => ({ drive: -1, steer: 0 }));
    assert.ok(still.outcome !== 'arrived' && still.reward < 0, `${kind}: standing still ${still.outcome} ${still.reward.toFixed(1)}`);
  }
});

await test('récompense : rouler à la limite rapporte plus que lentement, et plus que la dépasser', () => {
  const env = new LabEnv();
  for (const seed of [1, 2, 3, 4]) {
    // (the reference steers and brakes; the pedals hold a share of the posted limit)
    const at = (share: number) => {
      env.reset(makeScenario('straight', seed, 0.5));
      const r = ride(env, (e) => {
        const a = reference(e), want = e.sc.track.limitAt(e.s) * share;
        return { drive: a.drive < -0.05 && e.sc.track.length - e.s < 80 ? a.drive : Math.max(-1, Math.min(1, (want - e.phys.speed) * 0.6)), steer: a.steer };
      });
      return { ...r, ok: env.success };
    };
    const slow = at(0.6), near = at(0.8), limit = at(0.98), over = at(1.1);
    assert.ok(limit.ok && slow.ok, `seed ${seed}: ${limit.outcome} ${slow.outcome}`);
    const say = `seed ${seed}: ${[slow, near, limit, over].map((r) => `${r.reward.toFixed(1)} (${(3.6 * r.meanSpeed).toFixed(0)} km/h, over ${(100 * r.over).toFixed(0)} %)`).join(', ')}`;
    assert.ok(limit.reward > near.reward + 1 && near.reward > slow.reward + 1 && limit.reward > over.reward + 3, say);
    assert.ok(limit.over < 0.05 && over.over > 0.3, say);
  }
});

await test('derrière une déneigeuse, dans la neige : arrive, garde sa distance ; une police pressée qui double : jamais touchée par sa faute', () => {
  const run = (kind: 'plow' | 'siren') => Array.from({ length: 40 }, (_, i) => {
    const e = new LabEnv(), pilot = network(JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/pilot-v5.json'), 'utf8')));
    e.guarded = true;
    e.reset(makeScenario(kind, 700_000 + i, (i % 21) / 10));
    while (e.outcome === 'running') {
      const a = pilot(e);
      e.step(a.drive, a.steer);
    }
    return { ok: e.success, ...e.stats(), gone: e.actors[0].s > e.s };
  });
  const plow = run('plow'), siren = run('siren');
  assert.ok(plow.filter((t) => t.ok).length >= 38, `${plow.filter((t) => t.ok).length} of 40`);
  assert.ok(plow.reduce((n, t) => n + t.kept, 0) / plow.reduce((n, t) => n + t.behind, 0) > 0.85);
  assert.ok(siren.every((t) => t.outcome !== 'hitVehicle') && siren.filter((t) => t.gone).length >= 35);
});

test('un lacet qui revient sur lui-même : jamais pris pour l\'autre branche de la route', () => {
  // (it was: 24 m further on from one moment to the next, facing the other way, and the pilot turned round)
  const drive = network(JSON.parse(fs.readFileSync(path.join(root, 'ai/brain/pilot-v5.json'), 'utf8')) as PilotFile), env = new LabEnv();
  Object.assign(env, { guarded: true, frames: 6 });
  for (const [seed, hard] of [[5028, 1.9], [90147, 1.8], [90149, 2]]) {
    env.reset(makeScenario('tight', seed, hard));
    let s = env.s, most = 0;
    while (env.outcome === 'running') {
      const a = drive(env);
      env.step(a.drive, a.steer);
      most = Math.max(most, env.s - s);
      s = env.s;
    }
    assert.ok(env.success && most < 4, `tight ${seed}: ${env.outcome}, ${most.toFixed(1)} m at once`);
  }
});

await test('feux et STOP : passer sans s\'arrêter compte comme une faute', () => {
  const env = new LabEnv();
  let run = 0;
  for (let i = 0; i < 12; i++) {
    env.reset(makeScenario('stops', i, 0.5));
    // (the reference driver who does not see the lines)
    run += ride(env, (e) => referenceDrive({ ...e.sense(), stopAt: null })).reds;
  }
  assert.ok(run > 8, `${run} lines run`);
});

await test('lien avec Python : le programme du laboratoire répond aux messages', async () => {
  const out = path.join(root, 'ai/.build/worker.mjs');
  await import('../ai/lab/build.mjs' as string);
  const p = spawn('node', [out], { stdio: ['pipe', 'pipe', 'inherit'] });
  const got: Buffer[] = [];
  let want: { n: number; done: () => void } | null = null;
  const size = () => got.reduce((a, b) => a + b.length, 0);
  p.stdout.on('data', (b: Buffer) => {
    got.push(b);
    if (want && size() >= want.n) want.done();
  });
  const read = async (n: number) => {
    if (size() < n) await new Promise<void>((done) => (want = { n, done }));
    want = null;
    const all = Buffer.concat(got);
    got.length = 0;
    got.push(all.subarray(n));
    return all.subarray(0, n);
  };
  const send = (type: number, body: Uint8Array) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(type, 0);
    h.writeUInt32LE(body.length, 4);
    p.stdin.write(Buffer.concat([h, body]));
  };
  const json = async () => JSON.parse((await read((await read(4)).readUInt32LE(0))).toString());
  const info = await json();
  assert.deepEqual([info.obsVersion, info.obsSize], [2, OBS_FULL]);
  const n = 8, floats = n * (OBS_FULL + 2) + n * 2;
  send(3, Buffer.from(JSON.stringify({ n, teacher: true, trips: Array.from({ length: 10 }, (_, i) => ['curves', i, 0.3]) })));
  const trips: { ok: boolean }[] = [];
  for (let k = 0; k < 6000 && trips.length < 10; k++) {
    const b = await read(floats * 4);
    trips.push(...(await json()));
    const ref = Buffer.from(b.subarray(n * (OBS_FULL + 2) * 4));
    if (trips.length < 10) send(2, ref);
  }
  p.stdin.end();
  assert.equal(trips.length, 10);
  assert.ok(trips.every((t) => t.ok), 'the reference driver, through the messages, arrives each time');
});

await test('modèle retenu : il roule ici comme à son examen, et le livre des versions se tient', () => {
  const brain = path.join(root, 'ai/brain');
  interface Marks { trips: number; success: number }
  interface Version { id: number; file: string; accepted: boolean; chosen?: { why: string }; guard?: boolean; observation: { version: number; size: number }; exams: { normal: Record<string, Marks>; hard: Record<string, Marks> } }
  const book = JSON.parse(fs.readFileSync(path.join(brain, 'versions.json'), 'utf8')) as { current: number; versions: Version[] };
  const v = book.versions.find((x) => x.id === book.current)!;
  assert.ok(v?.accepted || v?.chosen?.why, 'the current pilot was accepted, or chosen by the owner of the game');
  assert.equal(LAYOUTS[v.observation.version], v.observation.size, 'pilot made for what the game shows');
  const pilot = network(JSON.parse(fs.readFileSync(path.join(brain, v.file.replace('.pt', '.json')), 'utf8')) as PilotFile);
  const env = new LabEnv();
  env.guarded = Boolean(v.guard);
  let n = 0, ok = 0;
  // (the first ten trips of each kind at the normal exam: the same numbers, the same difficulty)
  for (const kind of KINDS) {
    for (let i = 0; i < 10; i++) {
      env.reset(makeScenario(kind, i, (i % 10) / 9));
      ride(env, pilot);
      n++;
      if (env.success) ok++;
    }
  }
  const said = v.exams.normal.all.success;
  assert.ok(ok / n >= said - 0.05, `${ok} of ${n}, the exam said ${(100 * said).toFixed(1)} %`);
});

await test('le laboratoire reste hors du jeu publié', () => {
  const look = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? look(path.join(d, f.name)) : [path.join(d, f.name)]));
  const bad = look(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f) && /from '[^']*ai\/lab|import\('[^']*ai\/lab/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(bad, []);
});

console.log(`\n${passed} ok, ${failures.length} échec(s)`);
if (failures.length) process.exit(1);
