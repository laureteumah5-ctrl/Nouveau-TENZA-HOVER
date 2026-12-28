// The temperatures, the ice and the cold (npm test): systems/Climate, the
// forecast, sliding on ice, the board stuck in the ice, the weather app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOARD_STUCK, COLD_FLOOR, DRY_ROAD, HURT_FROM, RIDDEN_ICE, SHIVER_FROM, TEMP_MAX, TEMP_MIN, WARM, WATER_BEARS,
  airStep, blowsLeft, boardIceStep, coldStep, feltTemp, gearWarmth, glazeStep, iceAt, isSnowDay, naturalTemp, roadIceStep, roadState, shiverOf, skyTemp, strikeIce, waterIceStep,
  type RoadIce, type RoadIceEnv,
} from '../src/systems/Climate';
import { GAME_HOUR_MS, WEATHER_PERIOD_MS, forecast, nextWeather, weatherSlot } from '../src/utils/weatherSchedule';
import { groundGrip, hoverExposure, slushDrag, wetGrip } from '../src/systems/Grime';
import { SnowRide } from '../src/systems/snowRide';
import { boardParams } from '../src/game/engine/boardParams';
import { HoverboardPhysics } from '../src/game/engine/HoverboardPhysics';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { HOVERBOARD_MODELS, getHoverboard } from '../src/data/hoverboards';
import { DRIVE_MODES, getGameplayModifiers } from '../src/utils/stats';
import { createDefaultGameState, sanitizeGameState } from '../src/systems/SaveSystem';
import { applySimTick } from '../src/systems/GameRules';
import { TENZA_LOTS, heatedAt } from '../src/data/parking';
import { TENZA_STORES } from '../src/data/store';
import { fmtTemp, setDisplayPrefs } from '../src/utils/units';
import { TRANSLATIONS } from '../src/utils/i18n';
import { PHONE_APPS } from '../src/components/phone/apps';
import type { SimTick } from '../src/game/engine/GameEngine';

(globalThis as unknown as { localStorage: Pick<Storage, 'getItem' | 'setItem'> }).localStorage = { getItem: () => null, setItem: () => undefined };

let n = 0;
const test = (name: string, fn: () => void) => { fn(); n++; console.log(`  ✓ ${name}`); };
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
console.log('Températures, glace et froid');

test('entre −20 et 15 °C, chaque jour et chaque heure sont différents, les mêmes pour tout le monde', () => {
  let lo = 99, hi = -99, jump = 0;
  const days = new Set<number>();
  for (let day = 1; day <= 400; day++) {
    for (let h = 0; h < 24; h++) {
      const t = naturalTemp(day, h, 'world:x');
      assert.ok(t >= TEMP_MIN && t <= TEMP_MAX, `${day}/${h}: ${t}`);
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
      jump = Math.max(jump, Math.abs(naturalTemp(day, h + 1 > 23 ? 23 : h + 1, 'world:x') - t));
      if (h === 12) days.add(Math.round(t));
    }
  }
  assert.ok(TEMP_MIN === -20 && TEMP_MAX === 15);
  assert.ok(lo < -16 && hi > 11, `${lo} … ${hi}`);
  assert.ok(days.size > 15 && jump < 7, `${days.size} / ${jump}`);
  assert.equal(naturalTemp(7, 13.4, 'solo'), naturalTemp(7, 13.4, 'solo'));
  assert.notEqual(naturalTemp(7, 13.4, 'solo'), naturalTemp(7, 13.4, 'world:x'));
  assert.ok(naturalTemp(1, 12, 'solo') > 3, 'the first day is mild');
});
test('le ciel suit : il gèle sous la pluie verglaçante et la neige, l’air change petit à petit', () => {
  assert.ok(skyTemp(10, 'freezing') < 0 && skyTemp(-18, 'freezing') >= -7);
  assert.ok(skyTemp(10, 'snow') < 0 && skyTemp(10, 'blizzard') <= -8 && skyTemp(10, 'clear') === 10);
  let a = 8;
  for (let i = 0; i < 60; i++) a = airStep(a, -10, 1 / 60);
  assert.ok(a < 8 && a > 7, `${a} after one second`);
  for (let i = 0; i < 120 * 60; i++) a = airStep(a, -10, 1 / 60);
  assert.ok(a < -9, `${a} after two minutes`);
});

const env = (o: Partial<RoadIceEnv>): RoadIceEnv => ({ temp: 5, rain: 0, freezing: 0, snowCover: 0, slush: 0, plows: 0, ...o });
const road = (from: RoadIce, secs: number, o: Partial<RoadIceEnv>) => {
  let r = from;
  for (let i = 0; i < secs * 20; i++) r = roadIceStep(r, 0.05, env(o));
  return r;
};
test('la pluie puis −10 °C : la route mouillée devient de la glace ; elle fond au-dessus de zéro', () => {
  const wet = road(DRY_ROAD, 40, { rain: 0.8 });
  assert.ok(wet.damp > 0.9 && wet.ice === 0, 'rain alone makes no ice');
  assert.ok(road(DRY_ROAD, 120, { temp: -10 }).ice < 0.01, 'dry cold makes no ice');
  assert.ok(road(wet, 60, { temp: 2 }).ice === 0);
  const iced = road(wet, 60, { temp: -10 });
  assert.ok(iced.ice > 0.8, `${iced.ice}`);
  assert.ok(road(wet, 20, { temp: -3 }).ice < iced.ice / 2, 'slower just under zero');
  assert.ok(road(iced, 120, { temp: 6 }).ice < 0.05, 'melts');
  assert.ok(road(iced, 120, { temp: -5, plows: 1 }).ice < iced.ice - 0.3, 'the plows salt it');
});
test('la neige aussi gèle, et la pluie verglaçante couvre tout en moins d’une minute', () => {
  assert.ok(road(DRY_ROAD, 200, { temp: -10, snowCover: 1, slush: 0.7 }).ice > 0.5);
  assert.ok(road(DRY_ROAD, 200, { temp: -3, snowCover: 1 }).ice < 0.1, 'fresh snow, mild cold: snow');
  assert.ok(road(DRY_ROAD, 55, { temp: -4, freezing: 1 }).ice > 0.95);
  assert.equal(roadState({ ice: 0.8, snow: 1, water: 0, wet: 0 }), 'ice');
  assert.equal(roadState({ ice: 0, snow: 0, water: 0, wet: 0 }), 'dry');
});
test('les plaques de glace couvrent la bonne part de la route', () => {
  for (const ice of [0.3, 0.5, 0.8, 1]) {
    let on = 0, all = 0;
    for (let x = 0; x < 96; x += 1.5) for (let z = 0; z < 96; z += 1.5, all++) on += iceAt(ice, x, z);
    assert.ok(Math.abs(on / all - ice) < 0.06, `${ice}: ${on / all}`);
  }
  assert.equal(iceAt(0, 10, 10), 0);
});

// --- sliding ---
const board = getHoverboard(2), mods = getGameplayModifiers(createDefaultGameState());
const params = (ice: number, speed: number) => {
  const mu = groundGrip({ snowCover: 0, roadSnow: 0, mud: 0, gravel: false, wet: 0, ice, speedKmh: speed * 3.6 });
  return boardParams({ board, mode: DRIVE_MODES.standard, mods, maxSpeed: 20, skate: null, overdrive: false, mu, rainGrip: 1, fogGrip: 1, ice, fixedHeight: null, ratedHover: 0.15, speed, extraKg: 0, gyro: true, antiFall: false, health: 100, levitation: 100 });
};
const drive = (ice: number, secs: number, input: { throttle: number; brake: number; steer: number }) => {
  const p = new HoverboardPhysics(new CollisionWorld());
  // (a long straight of a flat road, far from the city)
  p.teleport(0, 3000, 0);
  p.vz = 12;
  let slip = 0;
  for (let i = 0; i < secs * 60; i++) {
    p.stepMounted(1 / 60, { ...input, jump: false, feetActive: false }, params(ice, Math.hypot(p.vx, p.vz)), true);
    const v = Math.hypot(p.vx, p.vz);
    if (v > 1) slip = Math.max(slip, Math.abs(Math.sin(Math.atan2(p.vx, p.vz) - p.heading)));
  }
  return { slip, gone: Math.hypot(p.x, p.z - 3000), speed: Math.hypot(p.vx, p.vz) };
};
test('sur la glace le hoverboard glisse : il tourne, mais continue tout droit ; il freine bien moins', () => {
  const dry = drive(0, 1, { throttle: 0.4, brake: 0, steer: 1 }), ice = drive(1, 1, { throttle: 0.4, brake: 0, steer: 1 });
  assert.ok(ice.slip > 0.3 && ice.slip > dry.slip * 2, `slip ${dry.slip} / ${ice.slip}`);
  const b0 = drive(0, 6, { throttle: 0, brake: 1, steer: 0 }), b1 = drive(1, 6, { throttle: 0, brake: 1, steer: 0 });
  assert.ok(b0.speed < 0.01 && b1.gone > b0.gone * 1.6, `brakes ${b0.gone} / ${b1.gone}`);
  assert.equal(params(0, 5).hold, undefined, 'no ice: the driving core (and the AI pilots) as before');
});

test('une planche qui lévite haut (22 cm et plus) ne perd rien : ni sur la glace, ni sur la neige, ni sous la pluie ; les basses et les roues, si', () => {
  const dryGround = { snowCover: 0, roadSnow: 0, mud: 0, gravel: false, wet: 0 };
  const worst = [{ ...dryGround, ice: 1 }, { ...dryGround, snowCover: 1, deep: 1, slush: 1, boardSnow: 1 }, { ...dryGround, water: 1, speedKmh: 120 }, { ...dryGround, mud: 1, gravel: true, roadSnow: 1 }];
  let high = 0, low = 0;
  for (const b of HOVERBOARD_MODELS) {
    const wheeled = Boolean(b.wheelInches), hoverCm = b.floatingHeightCm ?? 10, touch = wheeled ? 1 : hoverExposure(hoverCm);
    const at = (g: Parameters<typeof groundGrip>[0], ice: number) => {
      const { mu, rainGrip } = { mu: groundGrip({ ...g, wheeled, hoverCm }), rainGrip: wetGrip(ice, 1, wheeled, hoverCm) };
      return boardParams({ board: b, mode: DRIVE_MODES.standard, mods, maxSpeed: 20, skate: null, overdrive: false, mu, rainGrip, fogGrip: 1, ice: ice * touch, fixedHeight: null, ratedHover: hoverCm / 100, speed: 12, extraKg: 0, gyro: true, antiFall: false, health: 100, levitation: 100 });
    };
    const dry = at(dryGround, 0);
    for (const g of worst) {
      const p = at(g, 1);
      if (touch === 0) assert.deepEqual(p, dry, b.name);
      else assert.ok(p.accel < dry.accel && p.brakeDecel < dry.brakeDecel && p.grip < dry.grip && p.hold !== undefined, b.name);
    }
    const snow = new SnowRide();
    let drag = 0;
    for (let i = 0; i < 120; i++) drag = snow.step(1 / 60, { x: 0, z: i * 0.2, speed: 12, depth: 0.3, wheeled, hoverCm, falling: 0, wind: 0, airborne: false }).drag;
    assert.equal(drag === 0 && slushDrag(1, wheeled, hoverCm) === 0, touch === 0, `${b.name}: ${drag}`);
    if (touch === 0) high++; else low++;
  }
  assert.ok(high >= 10 && low >= 6, `${high} / ${low}`);
  // a damaged levitation brings it back down on the ice
  assert.ok(hoverExposure(25 * 0.35) > 0.9);
});

// --- the board in the ice ---
test('pluie verglaçante : la planche garée est prise en moins d’une minute, puis 4 coups la libèrent', () => {
  const rain = { freezing: 1, temp: -4, sheltered: false, running: false };
  let ice = 0, secs = 0;
  while (ice < BOARD_STUCK) { ice = boardIceStep(ice, 0.1, rain); secs += 0.1; }
  assert.ok(secs > 20 && secs < 60, `${secs}`);
  for (let i = 0; i < 1200; i++) ice = boardIceStep(ice, 0.1, rain);
  assert.equal(ice, 1);
  let blows = 0;
  for (let left = blowsLeft(ice); left > 0; left--) {
    assert.equal(blowsLeft(ice), left);
    ice = strikeIce(ice);
    blows++;
  }
  assert.equal(blows, 4);
  assert.equal(ice, 0);
});
test('sous un toit elle ne gèle pas et dégèle ; en roulant elle n’est jamais prise ; dehors par grand froid la glace reste', () => {
  assert.equal(boardIceStep(0, 60, { freezing: 1, temp: -4, sheltered: true, running: false }), 0);
  let ridden = 0, cold = 1;
  for (let i = 0; i < 6000; i++) {
    ridden = boardIceStep(ridden, 0.1, { freezing: 1, temp: -4, sheltered: false, running: true });
    cold = boardIceStep(cold, 0.1, { freezing: 0, temp: -10, sheltered: false, running: false });
  }
  assert.ok(ridden <= RIDDEN_ICE && RIDDEN_ICE < BOARD_STUCK);
  assert.equal(cold, 1);
  assert.ok(glazeStep(0, 30, 1, -4) > 0.4 && glazeStep(1, 200, 0, 10) === 0, 'the cars too');
});
test('les étangs gèlent assez pour porter à −10 °C, et fondent au-dessus de zéro', () => {
  let w = 0;
  for (let i = 0; i < 150; i++) w = waterIceStep(w, 1, -10);
  assert.ok(w >= WATER_BEARS);
  for (let i = 0; i < 200; i++) w = waterIceStep(w, 1, 6);
  assert.equal(w, 0);
  assert.equal(waterIceStep(0, 100, -1), 0);
});

// --- the cold ---
const ride = (secs: number, temp: number, kmh: number, o: { warmth?: number; health?: number; sheltered?: boolean } = {}, from = WARM) => {
  let c = from, health = o.health ?? 100;
  for (let i = 0; i < secs * 10; i++) {
    const r = coldStep(c, 0.1, { felt: feltTemp(temp, kmh), speedKmh: kmh, sheltered: o.sheltered ?? false, warmth: o.warmth ?? 0, health });
    c = r.chill;
    health += r.health;
  }
  return { c, health };
};
test('en vitesse par grand froid : on a froid, on grelotte, puis on perd de la santé, jamais jusqu’au bout', () => {
  assert.ok(feltTemp(-15, 60) < -28 && feltTemp(-15, 0) === -15);
  const soon = ride(60, -15, 60);
  assert.ok(shiverOf(soon.c.cold) > 0 && soon.health === 100, 'shivers first');
  const later = ride(240, -15, 60);
  assert.ok(later.c.cold > HURT_FROM && later.health < 95 && later.health > 60, `${later.health}`);
  assert.ok(ride(3000, -20, 100).health >= COLD_FLOOR - 0.1, 'never dead of cold');
  assert.equal(ride(600, 5, 60).c.cold, 0, 'mild weather: fine');
  const still = ride(1200, -18, 0);
  assert.ok(still.c.cold > SHIVER_FROM && still.health === 100, 'slow or on foot: cold, not hurt');
});
test('gants et visière tiennent chaud ; à l’abri on se réchauffe et la santé revient', () => {
  const best = gearWarmth([10, 13]);
  assert.ok(best >= 8 && gearWarmth([]) === 0 && gearWarmth([1, 2, 99]) === 0);
  assert.ok(ride(300, -8, 40, { warmth: best }).c.cold === 0 && ride(300, -8, 40).c.cold > SHIVER_FROM);
  const hurt = ride(300, -16, 70), back = ride(600, -16, 0, { sheltered: true, health: hurt.health }, hurt.c);
  assert.ok(back.c.cold === 0 && Math.abs(back.health - 100) < 0.5, `${back.health}`);
});

// --- the game around it ---
test('la pluie devient verglaçante seulement quand il gèle ; une seule sorte de pluie à la fois', () => {
  let freezing = 0;
  for (let slot = 0; slot < 1500; slot++) {
    const day = 2 + (slot % 40), hour = slot % 24, w = nextWeather(slot, 'solo', 'clear', day, hour);
    if (w === 'freezing') {
      freezing++;
      assert.ok(naturalTemp(day, hour, 'solo') < 0);
    }
    assert.ok(!['rain', 'freezing'].includes(nextWeather(slot, 'solo', 'freezing', day, hour)));
  }
  assert.ok(freezing > 60, `${freezing}`);
});
test('les prévisions annoncent le ciel que le jeu suivra', () => {
  const now = 1_798_000_000_000, day = 4, hour = 9.5, seed = 'world:x';
  const f = forecast({ day, hour, weather: 'clear', seed, hours: 72, auto: true, now });
  assert.equal(f.length, 72);
  // the first half hour of the clock: what App draws then
  const at = (weatherSlot(now) + 1) * WEATHER_PERIOD_MS, i = f.findIndex((a, k) => now + (k + 10 - hour) * GAME_HOUR_MS >= at);
  const a = f[i], before = f[i - 1];
  if (a.day === before.day) assert.equal(a.weather, nextWeather(weatherSlot(now) + 1, seed, before.weather, a.day, a.hour));
  for (const h of f) assert.ok(h.temp >= TEMP_MIN && h.temp <= TEMP_MAX && (!['snow', 'blizzard'].includes(h.weather) || isSnowDay(h.day) || h.weather === 'blizzard'));
  assert.ok(forecast({ day: 4, hour: 9, weather: 'fog', seed, hours: 10, auto: false, now }).every((h) => h.weather === 'fog'), 'by hand: it stays');
});
test('sauvegarde : la glace de la planche et la santé ; le froid ne descend jamais sous 10 %', () => {
  const s = sanitizeGameState({ ...createDefaultGameState(), weather: 'freezing', boardGrime: { 1: { snow: 0, dirt: 0, ice: 0.7 } } });
  assert.equal(s.weather, 'freezing');
  assert.equal(s.boardGrime?.[1]?.ice, 0.7);
  const tick = { x: 0, y: 0, z: 0, heading: 0, speedKmh: 0, distanceKm: 0, batteryUsedKm: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, moneyEarned: 0, overdriveEnergy: 100, overdriveActive: false, overdriveActivations: 0, maxSpeedKmh: 0, playSeconds: 0, hour: 12, throttlePercent: 0 } as unknown as SimTick;
  const g = applySimTick({ ...s, equippedHoverboardId: 1, playerHealth: 50 }, { ...tick, coldHealth: -2, grime: { snow: 0, dirt: 0, ice: 0.9 } });
  assert.equal(g.playerHealth, 48);
  assert.equal(g.boardGrime?.[1]?.ice, 0.9);
  assert.equal(applySimTick({ ...s, playerHealth: 11 }, { ...tick, coldHealth: -9 }).playerHealth, COLD_FLOOR);
  assert.equal(applySimTick({ ...s, playerHealth: 4 }, { ...tick, coldHealth: -1 }).playerHealth, 4, 'hurt by something else: the cold adds nothing');
  assert.equal(applySimTick({ ...s, playerHealth: 99 }, { ...tick, coldHealth: 3 }).playerHealth, 100);
});
test('l’app Météo : dans le téléphone, tous ses textes en FR / EN / ES, °C ou °F', () => {
  const app = PHONE_APPS.find((a) => a.id === 'weather');
  assert.ok(app && app.modal === null);
  assert.match(src('src/components/phone/Phone.tsx'), /api\.route\.app === 'weather' && <WeatherApp \/>/);
  assert.match(src('src/App.tsx'), /case 'weather': case 'home': ph\.showApp\(id\)/);
  const used = [...src('src/components/phone/WeatherApp.tsx').matchAll(/t\('((?:wx|clk|phone)_\w+)'/g)].map((m) => m[1]);
  assert.ok(used.length > 12);
  const keys = [...new Set([...used, 'app_d_weather', 'app_o_weather', ...['freezing', 'blizzard', 'ice', 'cold', 'snow', 'fog', 'rain', 'clear'].map((k) => `wx_tip_${k}`),
    ...['dry', 'wet', 'snow', 'ice'].map((k) => `wx_road_${k}`), ...['clear', 'rain', 'freezing', 'fog', 'snow', 'blizzard'].map((k) => `weather_${k}`),
    'n_weather_freezing', 'n_ice_stuck', 'n_ice_free', 'n_ice_defrost', 'n_ice_thawed', 'n_cold_shiver', 'n_cold_hurt', 'n_cold_warm', 'prompt_ice', 'mbtn_ice', 'hud_ice', 'hud_iced', 'hud_cold'])];
  for (const l of ['fr', 'en', 'es'] as const) for (const k of keys) assert.ok((TRANSLATIONS[l] as Record<string, string>)[k], `${l}: ${k}`);
  assert.equal(fmtTemp(-4.4), '−4°');
  assert.equal(fmtTemp(0.3), '0°');
  setDisplayPrefs({ units: 'imperial' });
  assert.equal(fmtTemp(-10), '14°');
  setDisplayPrefs({ units: 'metric' });
});
test('le terrain de TENZA (magasins, parkings, pistes) est chauffé : pas de glace dessus ; la rue à côté, si', () => {
  for (const l of TENZA_LOTS) assert.ok(heatedAt(l.x, l.z) && heatedAt(l.x + 14, l.z - 14) && !heatedAt(l.x + 30, l.z + 30), l.id);
  for (const st of TENZA_STORES) assert.ok(heatedAt(st.x, st.z), st.id);
  assert.equal(heatedAt(1.9, 40), false);
});
test('en ligne : l’hôte donne le jour (les mêmes températures pour tous) et la pluie verglaçante', () => {
  const engine = src('src/game/engine/GameEngine.ts');
  assert.match(engine, /this\.sharedDay = f\.w\.d \?\? null/);
  assert.match(engine, /d: Math\.max\(1, Math\.floor\(s\.currentInGameDay \|\| 1\)\)/);
  assert.match(engine, /WEATHER_CODES: WeatherType\[\] = \[[^\]]*'freezing'\]/);
});
console.log(`${n} tests OK`);
