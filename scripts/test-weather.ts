// The weather (npm test): the storm's slow changes, the lightning's shape, the
// amounts per quality, the recorded sounds and where they loop, the snow layer
// on the roofs and the vehicles.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { MAX_RAIN, MAX_RINGS, MAX_SNOW, boltPath, wander } from '../src/game/engine/WeatherFx';
import { QUALITY_ORDER, getQualityProfile } from '../src/game/engine/quality';
import { groundGrip, groundWaterStep, rainMelt, slushDrag } from '../src/systems/Grime';
import { SEAMLESS } from '../src/utils/soundSamples';

const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log(`  ✓ ${name}`); };
console.log('Météo');

test('les averses et le vent changent doucement, entre 0 et 1', () => {
  let lo = 1, hi = 0;
  for (let t = 0; t < 400; t += 0.05) {
    const v = wander(t, 2);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(wander(t + 0.05, 2) - v) < 0.12, 'no jump');
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  assert.ok(lo < 0.1 && hi > 0.9, 'light showers and downpours');
});

test('un éclair va des nuages au sol, avec des branches', () => {
  let branches = 0;
  for (let i = 0; i < 40; i++) {
    const b = boltPath(200);
    assert.equal(b.main[0][1], 200);
    assert.equal(b.main.at(-1)![1], 0);
    for (let k = 1; k < b.main.length; k++) assert.ok(b.main[k][1] < b.main[k - 1][1]);
    for (const br of b.branches) assert.ok(br.every(([, y]) => y >= 0 && y <= 200));
    branches += b.branches.length;
  }
  assert.ok(branches > 40);
});

test('plus la qualité est haute, plus la météo est riche ; rien de lourd sur les appareils faibles', () => {
  const q = QUALITY_ORDER.map((m) => getQualityProfile(m));
  for (let i = 1; i < q.length; i++) assert.ok(q[i].rainParticles > q[i - 1].rainParticles && q[i].rainRings > q[i - 1].rainRings && q[i].snowParticles > q[i - 1].snowParticles && q[i].puddles >= q[i - 1].puddles);
  assert.ok(!q[0].lightningBolts && !q[1].lightningBolts && q[3].lightningBolts && q[4].lightningBolts);
  assert.ok(q[0].puddles === 0 && q[1].puddles === 0);
  assert.ok(q[4].rainParticles <= MAX_RAIN && q[4].rainRings <= MAX_RINGS && q[4].snowParticles <= MAX_SNOW);
});

test('les sons enregistrés : légers, lus seulement quand il le faut, en boucle sans coupure', () => {
  let total = 0;
  for (const f of ['weather-rain', 'weather-visor', 'weather-wind', 'weather-blizzard', 'thunder-close-a', 'thunder-close-b', 'thunder-far']) total += statSync(new URL(`../src/assets/sounds/${f}.mp3`, import.meta.url)).size;
  assert.ok(total < 1.2e6, `${total} bytes`);
  const s = src('utils/soundSamples.ts');
  assert.match(s, /if \(!onDemand\(n\)\) this\.get\(n\);/);
  for (const k of ['wxRain', 'wxVisor', 'wxWind', 'wxBlizzard'] as const) assert.ok(SEAMLESS[k]!.from > 0 && SEAMLESS[k]!.length > 10, k);
  // (free for a game that sells something: CC0 only, each source written down)
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const id of [234317, 663947, 876000, 505999, 534023, 505113, 570334]) assert.ok(readme.includes(`/sounds/${id}/`), `source ${id}`);
});

test('jamais deux éclairs à moins de 5 secondes', () => {
  assert.match(src('game/engine/Environment.ts'), /const FLASH_GAP = 5;/);
  assert.match(src('game/engine/Environment.ts'), /this\.nextLightning <= 0 && this\.flashT > FLASH_GAP/);
});

test('la neige en texture : toits de la ville, véhicules, déneigeuses', () => {
  assert.match(src('game/engine/GameEngine.ts'), /for \(const m of this\.city\.roofMaterials\) addSnowLayer\(m, 1\)/);
  const cars = src('game/engine/CarModels.ts');
  for (const m of ['paint', 'farPaint', 'glass', 'trim']) assert.match(cars, new RegExp(`addVehicleSnow\\(${m}[,)]`));
  assert.match(src('game/engine/SnowPlowModel.ts'), /addVehicleSnow\(/);
  for (const b of ['Residential', 'Erables']) assert.match(src(`game/world/${b}Builder.ts`), /addSnowLayer\(crownMat, 1\)/);
});

const GROUND = { snowCover: 0, roadSnow: 0, mud: 0, gravel: false, wet: 0 };
const rainOn = (secs: number, rain: number, snowCover = 0, from = { water: 0, slush: 0 }, snowFalling = 0) => {
  let g = from;
  for (let i = 0; i < secs * 30; i++) g = groundWaterStep(g, 1 / 30, { rain, snowFalling, snowCover });
  return g;
};
test('forte pluie : l’eau reste sur la route et la rend glissante, plus encore en allant vite ; une petite pluie, non', () => {
  assert.equal(rainOn(120, 0.4).water, 0);
  const g = rainOn(40, 0.9);
  assert.ok(g.water > 0.95 && g.slush === 0);
  const at = (speedKmh: number, water = g.water, hoverCm = 10) => groundGrip({ ...GROUND, water, speedKmh, hoverCm });
  assert.equal(at(50, 0), 1);
  assert.ok(at(100) < 0.7 && at(100) >= 0.6, `${at(100)}`);
  assert.ok(at(100) < at(20) && at(20) < 0.85);
  assert.ok(at(100, 0.4) > at(100), 'the rain gear helps');
  // (it drains once the rain stops)
  assert.ok(rainOn(100, 0, 0, g).water === 0);
});

test('la pluie sur la neige en fait de la gadoue : elle glisse plus, freine un peu et fond plus vite', () => {
  const g = rainOn(35, 0.8, 1);
  assert.ok(g.slush > 0.95);
  assert.ok(groundGrip({ ...GROUND, snowCover: 1, slush: g.slush, wheeled: true }) < groundGrip({ ...GROUND, snowCover: 1, wheeled: true }) - 0.05);
  assert.ok(slushDrag(1, true) > slushDrag(1, false, 40) && slushDrag(1, true) <= 0.12 && slushDrag(0, true) === 0);
  assert.ok(rainMelt(0.8) > 2 && rainMelt(0) === 1);
  // no snow, no slush; new snow buries it
  assert.equal(rainOn(1, 0.8, 0, g).slush, 0);
  assert.ok(rainOn(60, 0, 1, g, 1).slush < 0.1);
});

test('la gadoue et la route mouillée se voient et se lisent (5 langues) ; le trafic ralentit', () => {
  assert.match(src('game/engine/SnowLayer.ts'), /uniform float uSlush;/);
  const i18n = src('utils/i18n_game.ts');
  for (const k of ['hud_slush', 'hud_flooded']) assert.equal(i18n.match(new RegExp(`${k}: '`, 'g'))?.length, 5, k);
  assert.match(src('game/engine/TrafficSystem.ts'), /0\.12 \* Math\.max\(this\.water, this\.slush \* this\.snowCover\)/);
});
console.log(`${n} tests réussis.`);
