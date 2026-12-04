// Mode tournage (src/game/cinematic.ts): the cinematic camera's shots (npm test).
import { strict as assert } from 'node:assert';
import { SHOTS, WORLD_SHOTS, nextShot, shotPose, type ShotMemory } from '../src/game/cinematic';
import { getGroundHeight } from '../src/data/world';
import { inMountainLand, mountainTerrain, mtFrame } from '../src/data/mountain';
import { getHighwayPointAtS } from '../src/utils/navigation';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};
const ground = (x: number, z: number) => (inMountainLand(x, z) ? Math.max(mountainTerrain(x, z), getGroundHeight(x, z)) : getGroundHeight(x, z));

test('F10 passe par tous les plans puis revient à la caméra normale', () => {
  let s = nextShot(null);
  const seen = [];
  while (s) { seen.push(s); s = nextShot(s); }
  assert.deepEqual(seen, SHOTS);
  assert.equal(SHOTS.length, 9);
  for (const w of ['peak', 'mtroad', 'highway', 'city'] as const) assert.ok(WORLD_SHOTS.has(w));
});

test('chaque plan reste au-dessus du sol et regarde ailleurs que sa propre position, partout (ville, autoroute, montagne)', () => {
  const m = mtFrame(30000), h = getHighwayPointAtS(4000);
  const riders = [
    { x: -10.6, y: 0.1, z: 50, heading: 0, speed: 8 },
    { x: h.x, y: getGroundHeight(h.x, h.z), z: h.z, heading: 1, speed: 20 },
    { x: m.x, y: m.y, z: m.z, heading: Math.atan2(m.dx, m.dz), speed: 12 },
  ];
  for (const r of riders) for (const shot of SHOTS) {
    const mem: ShotMemory = {};
    for (let t = 0; t <= 60; t += 2.5) {
      const p = shotPose(shot, t, r, mem, ground);
      for (const v of [p.pos.x, p.pos.y, p.pos.z, p.look.x, p.look.y, p.look.z, p.fov]) assert.ok(Number.isFinite(v), `${shot} finite`);
      assert.ok(p.pos.y >= ground(p.pos.x, p.pos.z) + 0.3, `${shot} at t=${t}: above the ground (${p.pos.y.toFixed(1)} vs ${ground(p.pos.x, p.pos.z).toFixed(1)})`);
      assert.ok(Math.hypot(p.pos.x - p.look.x, p.pos.y - p.look.y, p.pos.z - p.look.z) > 1, `${shot}: looks somewhere`);
      assert.ok(p.fov >= 35 && p.fov <= 70);
    }
  }
});

test('plans autour du pilote : près de lui ; passage : la caméra attend au bord de la route puis repart devant', () => {
  const r = { x: 0, y: 0, z: 0, heading: 0, speed: 10 };
  for (const shot of ['orbit', 'side', 'front', 'drone'] as const) {
    const p = shotPose(shot, 3, r, {}, () => 0);
    assert.ok(Math.hypot(p.pos.x - r.x, p.pos.z - r.z) < 45, `${shot} near the rider`);
  }
  const mem: ShotMemory = {};
  const a = shotPose('flyby', 0, r, mem, () => 0);
  assert.ok(a.pos.z > 10, 'ahead of the rider');
  // the rider rides on: the camera stays put until it is passed, then goes ahead again
  const b = shotPose('flyby', 1, { ...r, z: 20 }, mem, () => 0);
  assert.deepEqual(b.pos, a.pos);
  const c = shotPose('flyby', 3, { ...r, z: a.pos.z + 30 }, mem, () => 0);
  assert.ok(c.pos.z > a.pos.z + 30, 'moved on ahead');
});

test('survols : le sommet du Mont Givré (tour du plateau), le vol suit la route depuis le pilote', () => {
  const r = { x: -10, y: 0, z: 50, heading: 0, speed: 0 };
  const p0 = shotPose('peak', 0, r, {}, ground), p1 = shotPose('peak', 30, r, {}, ground);
  assert.ok(Math.hypot(p0.pos.x - p1.pos.x, p0.pos.z - p1.pos.z) > 150, 'it flies round');
  assert.ok(p0.pos.y > 1960, 'above the summit');
  const m = mtFrame(20000);
  const mem: ShotMemory = {};
  shotPose('mtroad', 0, { x: m.x, y: m.y, z: m.z, heading: 0, speed: 0 }, mem, ground);
  assert.ok(Math.abs((mem.s0 ?? 0) - 20000) < 50, 'starts where the rider is on the road');
});

console.log(`\n${passed} tests passed`);
