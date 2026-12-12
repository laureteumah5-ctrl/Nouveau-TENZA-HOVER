// Snow on the ground and the music in the save (npm test): snow lying on the
// ground costs grip (up to 45 % once fully covered); the snow layer is on the
// city's, the highway's and Les Érables' ground; Les Érables' parked cars are
// the traffic's models; their residents get a label; the music player's
// settings and place are kept in the save (broken values dropped).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

const { groundGrip } = await import('../src/systems/Grime');
const { createDefaultGameState, extractPersisted, sanitizeMusic, saveGame, loadGame } = await import('../src/systems/SaveSystem');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}
const src = (f: string) => fs.readFileSync(f, 'utf8');

console.log('Neige au sol, Érables, musique');
test('snow on the ground: less grip as it builds up (wheels feel it fully)', () => {
  const at = (c: number) => groundGrip({ snowCover: c, roadSnow: 0, mud: 0, gravel: false, wet: 0, wheeled: true });
  assert.equal(at(0), 1);
  assert.ok(at(0.5) < 0.8 && at(0.5) > 0.7);
  assert.ok(Math.abs(at(1) - 0.55) < 1e-9);
  const hover = groundGrip({ snowCover: 1, roadSnow: 0, mud: 0, gravel: false, wet: 0, hoverCm: 10 });
  assert.ok(hover < 1 && hover > at(1), 'a low board feels most of it');
});
test('the snow layer whitens the city, the highway and Les Érables (thinner on roads)', () => {
  const e = src('src/game/engine/GameEngine.ts');
  assert.match(e, /addSnowLayer\(road, 0\.8\)/);
  assert.match(e, /addSnowLayer\(this\.city\.grassMaterial, 1\)/);
  assert.match(e, /addSnowLayer\(this\.highway\.surfaceMaterial, 0\.8\)/);
  assert.match(e, /addSnowLayer\(erGround, 1\)/);
  assert.match(src('src/game/engine/Environment.ts'), /snowLayer\.value = this\.snowCover/);
});
test("Les Érables: parked cars with the city's models, residents with a label", () => {
  assert.ok(!/Parked cars on the drives -+\n\s+for \(const c of cars\)/.test(src('src/game/world/ErablesBuilder.ts')), 'no more box cars');
  assert.match(src('src/game/engine/TrafficSystem.ts'), /homeCars/);
  assert.match(src('src/game/engine/PedestrianSystem.ts'), /npc_goal_water/);
});
test('NPC hoverboarders: the new boards too, the nearest ones on their real model', () => {
  const ped = src('src/game/engine/PedestrianSystem.ts');
  assert.match(ped, /b\.id === 17 \? 0 : b\.category === 'x' \? NEW_BOARD_WEIGHT/);
  assert.match(ped, /if \(real\.has\(p\.id\)\) this\.realBoard\(/);
  assert.match(ped, /NEAR_REAL_BOARDS = 6/);
});
test('the music player in the save: kept, broken values dropped', () => {
  const m = { volume: 0.3, muted: true, loop: 'track' as const, shuffle: true, trackId: 'ost_nitro_bounce', time: 42, liked: ['ost_after_hours_rush'], removed: ['ost_midnight_apex_slide'] };
  assert.deepEqual(sanitizeMusic(m), m);
  assert.deepEqual(sanitizeMusic({ volume: 9, loop: 'x', liked: [1, 'a'], time: -5 }), { volume: 1, muted: false, loop: 'all', shuffle: false, trackId: null, time: 0, liked: ['a'], removed: [] });
  assert.equal(sanitizeMusic('nope'), undefined);
  const s = { ...createDefaultGameState(), music: m };
  assert.deepEqual(extractPersisted(s).music, m);
  saveGame(s);
  assert.deepEqual(loadGame(s.currentUserAccount).state.music, m);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
