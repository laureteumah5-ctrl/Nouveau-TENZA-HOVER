// The Route du Mont Givré (data/mountain.ts) and what came with it: its line
// and its climb, the ground and the rails, the wash stations, the lanes of the
// GPS and the traffic, the snow and the dirt on the boards (systems/Grime.ts),
// the grip and the slopes in the physics, the Christmas theme (npm test).
import { strict as assert } from 'node:assert';
import '../ai/lab/headless';
import {
  MT_CUM, MT_EDGE, MT_HAIRPINS, MT_LEG_LIST, MT_LENGTH, MT_PLATEAU, MT_PTS, MT_RAIL, MT_SNOWLINE, MT_START, MT_TOP, WASH_BAY_OFF, MT_CHARGE_LAYBYS, WASH_STATIONS,
  inHairpin, mountainGroundHeight, mountainSurface, mtElevation, mtFrame, mtProject, onMountain, roadSnowAt, washStationAt,
} from '../src/data/mountain';
import { WORLD_BOUNDS, distanceToWorldEdge, getDistrict, getGroundHeight, isInsideWorld, zoneAt } from '../src/data/world';
import { ERABLES, ER_BOUNDS, insideErables } from '../src/data/erables';
import { NET_LINKS, linksFrom } from '../src/game/engine/OuterNet';
import { planRoute } from '../src/game/engine/RoutePlanner';
import { CLEAN, grimeStep, groundGrip, washed, type GrimeEnv } from '../src/systems/Grime';
import { HoverboardPhysics, type BoardParams } from '../src/game/engine/HoverboardPhysics';
import { CollisionWorld } from '../src/game/engine/CollisionSystem';
import { NPC_SPEED_KMH, bendSpeed, carCruise } from '../src/game/engine/NpcSpeeds';
import { speedLimitAt } from '../src/data/speedLimits';
import { LANDMARKS } from '../src/data/stations';
import { christmasTheme, isChristmasSeason } from '../src/components/christmas';
import * as MT from '../src/data/mountain';
import * as CW from '../src/data/cityWash';

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
};

console.log('Route du Mont Givré');

test('55 km de Rue des Ormes au sommet (1 950 m), pente régulière (< 5 %), lacets de 36 m de rayon', () => {
  assert.ok(Math.abs(MT_LENGTH - 55_000) < 30, `length ${MT_LENGTH}`);
  assert.ok(Math.hypot(MT_PTS[0].x - MT_START.x, MT_PTS[0].z - MT_START.z) < 0.01);
  assert.equal(Math.round(mtElevation(MT_LENGTH)), MT_TOP);
  assert.ok(Math.abs(mtElevation(0)) < 0.01 && Math.abs(mtElevation(80)) < 0.5, 'flat in Les Érables');
  let maxGrade = 0;
  for (let s = 0; s + 10 <= MT_LENGTH; s += 10) {
    const g = (mtElevation(s + 10) - mtElevation(s)) / 10;
    assert.ok(g >= -1e-6, `never downhill on the way up (${s})`);
    maxGrade = Math.max(maxGrade, g);
  }
  assert.ok(maxGrade < 0.05, `max grade ${(maxGrade * 100).toFixed(2)} %`);
  assert.ok(MT_HAIRPINS.length >= 40 && MT_LEG_LIST.length === MT_HAIRPINS.length + 1);
  for (let i = 1; i < MT_PTS.length; i++) assert.ok(MT_CUM[i] - MT_CUM[i - 1] <= 3, `points ≤ 3 m apart (${i})`);
});

test('jamais de croisement : deux bouts de route éloignés le long du tracé restent à plus de 60 m', () => {
  const P = MT_PTS, C = MT_CUM;
  for (let i = 0; i < P.length; i += 10) {
    const h = mtProject(P[i].x, P[i].z, 58);
    for (const k of [-58, -30, 30, 58]) {
      // (sideways from the road: the nearest road is still this one, or none)
      const f = mtFrame(C[i]);
      const q = mtProject(f.x + f.rx * k * 0.5, f.z + f.rz * k * 0.5, 40);
      if (q) assert.ok(Math.abs(q.s - C[i]) < 120, `at ${Math.round(C[i])}, ${k / 2} m across: road at ${Math.round(q.s)}`);
    }
    assert.ok(h && Math.abs(h.s - C[i]) < 1, `projection at ${Math.round(C[i])}`);
  }
});

test('le sol : la chaussée à sa hauteur sur toute sa largeur, le plateau plat, zone « montagne », dans le monde', () => {
  for (let s = 60; s <= MT_LENGTH - 50; s += 97) {
    const f = mtFrame(s);
    for (const d of [-MT_EDGE, -1.75, 0, 1.75, MT_EDGE]) {
      const x = f.x + f.rx * d, z = f.z + f.rz * d;
      assert.ok(onMountain(x, z), `on the road at ${s}, ${d}`);
      assert.ok(Math.abs(getGroundHeight(x, z) - f.y) < 0.05, `ground at ${s}, ${d}: ${getGroundHeight(x, z)} vs ${f.y}`);
      assert.equal(zoneAt(x, z), 'mountain');
      assert.ok(isInsideWorld(x, z));
      assert.ok(distanceToWorldEdge(x, z) > 0.4, `edge at ${s}, ${d}`);
    }
    // beyond the rails (not at a lay-by): out of the world
    if (![...WASH_STATIONS, ...MT_CHARGE_LAYBYS].some((w) => Math.abs(w.s - s) < 60)) {
      const x = f.x + f.rx * (MT_RAIL + 6), z = f.z + f.rz * (MT_RAIL + 6);
      assert.ok(!onMountain(x, z) || (mtProject(x, z)!.s - s > 100), `off the road at ${s}`);
    }
  }
  assert.equal(getGroundHeight(MT_PLATEAU.x + 20, MT_PLATEAU.z), MT_TOP);
  assert.ok(WORLD_BOUNDS.maxX > MT_PLATEAU.x && WORLD_BOUNDS.minZ < MT_PLATEAU.z);
  // out of Les Érables by the opening in its hedge, Rue des Tilleuls carried on
  const out = mtFrame(30);
  assert.ok(insideErables(out.x, out.z) && Math.abs(out.z - ERABLES.z) < 0.5);
  const past = mtFrame(80);
  assert.ok(!insideErables(past.x, past.z) && onMountain(past.x, past.z));
  assert.ok(distanceToWorldEdge(ERABLES.x + ER_BOUNDS.x1 - 1, ERABLES.z) > 3, 'the hedge is open there');
});

test('neige tassée au-dessus de 900 m, boue plus bas, gravier sur les accotements ; 70 km/h, 40 dans les lacets', () => {
  assert.equal(roadSnowAt(MT_SNOWLINE + 400), 1);
  assert.equal(roadSnowAt(MT_SNOWLINE - 200), 0);
  let mud = 0, snow = 0;
  for (let s = 300; s < MT_LENGTH; s += 50) {
    const f = mtFrame(s), m = mountainSurface(f.x, f.z);
    if (m.mud > 0.3) mud++;
    if (m.snow > 0.5) snow++;
    if (m.mud > 0) assert.ok(f.y <= MT_SNOWLINE, 'no mud in the snow');
  }
  assert.ok(mud > 10 && snow > 300, `mud ${mud}, snow ${snow}`);
  const f = mtFrame(20_000);
  assert.ok(mountainSurface(f.x + f.rx * 4.5, f.z + f.rz * 4.5).gravel && !mountainSurface(f.x, f.z).gravel);
  const leg = MT_LEG_LIST[20], mid = mtFrame((leg.s0 + leg.s1) / 2), pin = mtFrame((MT_HAIRPINS[20].s0 + MT_HAIRPINS[20].s1) / 2);
  assert.equal(speedLimitAt(mid.x, mid.z), 70);
  assert.ok(inHairpin((MT_HAIRPINS[20].s0 + MT_HAIRPINS[20].s1) / 2));
  assert.equal(speedLimitAt(pin.x, pin.z), 40);
});

test('stations de lavage : 5 (pied, km 14, 28, 42, sommet), sur un terre-plein hors des lacets, au sol de la route', () => {
  assert.equal(WASH_STATIONS.length, 5);
  for (const w of WASH_STATIONS) {
    assert.ok(onMountain(w.x, w.z), `${w.id} reachable`);
    assert.ok(Math.abs(mountainGroundHeight(w.x, w.z) - w.y) < 0.05, `${w.id} at the road's height`);
    assert.equal(washStationAt(w.x + 1, w.z - 1)?.id, w.id);
    if (!w.summit) {
      assert.ok(!inHairpin(w.s, 60), `${w.id} not in a hairpin`);
      const h = mtProject(w.x, w.z)!;
      assert.ok(Math.abs(h.d - WASH_BAY_OFF) < 0.5, `${w.id} bay right of the road`);
      assert.ok(distanceToWorldEdge(w.x, w.z) > 2);
    }
    assert.ok(LANDMARKS.some((l) => l.id === w.id), `${w.id} on the map`);
  }
  assert.ok(LANDMARKS.some((l) => l.id === 'mont-givre'));
  assert.equal(washStationAt(mtFrame(5000).x, mtFrame(5000).z), null);
});

test('réseau : deux voies de 55 km reliées à Rue des Ormes, demi-tour au sommet, le GPS y mène depuis Les Érables', () => {
  const lanes = NET_LINKS.filter((l) => l.zone === 'mountain' && l.kind === 'lane');
  assert.equal(lanes.length, 2);
  for (const l of lanes) assert.ok(l.len > 54_900 && l.name === 'Route du Mont Givré', `lane ${l.len}`);
  const up = lanes.find((l) => Math.hypot(l.pts[0].x - MT_START.x, l.pts[0].z - MT_START.z) < 30)!;
  assert.ok(linksFrom(up.to).some((l) => l.turn === 'uturn'), 'turning circle at the top');
  const path = planRoute({ x: ERABLES.x + 4, z: ERABLES.z - 120, heading: Math.PI }, { x: MT_PLATEAU.x + 10, z: MT_PLATEAU.z })!;
  assert.ok(path && path.length > 54_000 && path.length < 57_500, `route ${path?.length}`);
  const end = path.pts[path.pts.length - 1];
  assert.ok(Math.hypot(end.x - MT_PLATEAU.x, end.z - MT_PLATEAU.z) < MT_PLATEAU.r, 'ends on the plateau');
});

test('trafic : 40 à 70 km/h sur la route de montagne, plus lent dans les lacets et sur la neige', () => {
  assert.deepEqual(NPC_SPEED_KMH.mountain, [40, 70]);
  for (let i = 0; i < 50; i++) {
    const v = carCruise('sedan', 'mountain', i / 50, (i * 7 % 50) / 50) * 3.6;
    assert.ok(v >= 39.99 && v <= 70.01, `cruise ${v}`);
  }
  assert.ok(bendSpeed(36) < bendSpeed(200) && bendSpeed(36, 0.55) < bendSpeed(36));
  assert.ok(bendSpeed(36) * 3.6 < 40, 'a hairpin under 40 km/h');
});

const env = (o: Partial<GrimeEnv> = {}): GrimeEnv => ({ snowFalling: 0, snowCover: 0, rain: 0, roadSnow: 0, mud: 0, gravel: false, speedKmh: 0, indoors: false, ...o });
const run = (g = CLEAN, sec: number, e: GrimeEnv) => {
  let x = g;
  for (let t = 0; t < sec; t += 0.25) x = grimeStep(x, 0.25, e);
  return x;
};

test('neige et boue sur la planche : la neige tombe dessus, la route enneigée en projette, la boue colle, elles restent jusqu’au lavage', () => {
  const parked = run(CLEAN, 90, env({ snowFalling: 1 }));
  const riding = run(CLEAN, 90, env({ snowFalling: 1, speedKmh: 50 }));
  assert.ok(parked.snow > 0.5 && riding.snow < parked.snow, `parked ${parked.snow}, riding ${riding.snow}`);
  assert.ok(run(CLEAN, 150, env({ snowFalling: 1 })).snow === 1, 'covered after 2.5 min');
  const mountain = run(CLEAN, 60, env({ roadSnow: 1, speedKmh: 40 }));
  assert.ok(mountain.snow > 0.5, `spray of the snowy road ${mountain.snow}`);
  const mud = run(CLEAN, 40, env({ mud: 1, speedKmh: 40 }));
  assert.ok(mud.dirt > 0.7 && mud.snow === 0, `mud ${mud.dirt}`);
  assert.equal(run(CLEAN, 40, env({ mud: 1, speedKmh: 0 })).dirt, 0, 'standing in the mud: nothing thrown');
  // the snow stays on the board until it is washed: no melting, not even indoors; the mud stays too
  const after = run({ snow: 0.8, dirt: 0.5 }, 1800, env());
  assert.deepEqual(after, { snow: 0.8, dirt: 0.5 });
  assert.equal(run({ snow: 0.8, dirt: 0 }, 600, env({ indoors: true })).snow, 0.8);
  assert.deepEqual(washed(), CLEAN);
});

test('adhérence : sec 100 %, sol enneigé moins, neige tassée encore moins ; roues et planches basses la perdent plus', () => {
  const dry = groundGrip({ snowCover: 0, roadSnow: 0, mud: 0, gravel: false, wet: 0 });
  const cover = groundGrip({ snowCover: 1, roadSnow: 0, mud: 0, gravel: false, wet: 0 });
  const packed = groundGrip({ snowCover: 0, roadSnow: 1, mud: 0, gravel: false, wet: 0 });
  const wheels = groundGrip({ snowCover: 0, roadSnow: 1, mud: 0, gravel: false, wet: 0, wheeled: true });
  const iced = groundGrip({ snowCover: 0, roadSnow: 1, mud: 0, gravel: false, wet: 0, boardSnow: 1 });
  assert.equal(dry, 1);
  assert.ok(cover < 1 && packed < cover && wheels < packed && iced < packed, JSON.stringify({ cover, packed, wheels, iced }));
  assert.ok(packed > 0.6 && wheels > 0.5);
  // the lower a board floats, the more grip it loses
  const at = (cm: number) => groundGrip({ snowCover: 0, roadSnow: 1, mud: 0, gravel: false, wet: 0, hoverCm: cm });
  assert.ok(at(5) < at(15) && at(15) < at(18) && at(18) < at(22), [5, 15, 18, 22].map(at).join(' / '));
  assert.ok(Math.abs(at(5) - wheels) < 1e-9 && at(22) === 1 && at(90) === 1, 'skimming the ground = on wheels; 22 cm and up: clear of it');
});

test('physique : la pente freine en montée et pousse en descente ; sur la neige le freinage est plus long', () => {
  const params: BoardParams = {
    maxSpeed: 20, reverseMax: 20, accel: 3, brakeDecel: 8, steerRate: 2.4, grip: 7, hoverHeight: 0.3, jumpVelocity: 7, mass: 85,
    stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3,
  };
  const ride = (heading: number, p: BoardParams, brake = 0) => {
    const ph = new HoverboardPhysics(new CollisionWorld());
    const f = mtFrame(30_000);
    ph.teleport(f.x + f.rx * 1.75, f.z + f.rz * 1.75, heading);
    ph.y = getGroundHeight(ph.x, ph.z) + p.hoverHeight;
    ph.vx = Math.sin(heading) * 12;
    ph.vz = Math.cos(heading) * 12;
    let t = 0;
    for (; t < 6; t += 1 / 60) {
      ph.stepMounted(1 / 60, { throttle: 0, brake, steer: 0, jump: false, feetActive: false }, p, true);
      if (brake && ph.speed < 0.1) break;
    }
    return { v: ph.forwardSpeed, t };
  };
  const f = mtFrame(30_000), up = Math.atan2(f.dx, f.dz);
  const climbing = ride(up, params), descending = ride(up + Math.PI, params);
  assert.ok(descending.v > climbing.v + 2, `up ${climbing.v.toFixed(2)}, down ${descending.v.toFixed(2)}`);
  const mu = groundGrip({ snowCover: 0, roadSnow: 1, mud: 0, gravel: false, wet: 0 });
  const dryStop = ride(up + Math.PI, params, 1), snowStop = ride(up + Math.PI, { ...params, brakeDecel: params.brakeDecel * (0.4 + 0.6 * mu) }, 1);
  assert.ok(snowStop.t > dryStop.t * 1.15, `stop dry ${dryStop.t.toFixed(2)} s, snow ${snowStop.t.toFixed(2)} s`);
});

test('pentes raides hors route : la planche descend toute seule ; en l’air, tourner la planche ne courbe presque pas la trajectoire', () => {
  const params: BoardParams = {
    maxSpeed: 30, reverseMax: 10, accel: 3, brakeDecel: 8, steerRate: 2.4, grip: 7, hoverHeight: 0.3, jumpVelocity: 7, mass: 85,
    stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3,
  };
  // a steep face off the road (more than 20 %), smooth (no step under the board)
  let spot: { x: number; z: number; h: number } | null = null;
  for (let v = 300; v < 6000 && !spot; v += 97) {
    for (let t = -2000; t <= 2000 && !spot; t += 131) {
      const x = MT.MT_FLANK.F.x + MT.MT_FLANK.u.x * v + MT.MT_FLANK.n.x * t, z = MT.MT_FLANK.F.z + MT.MT_FLANK.u.z * v + MT.MT_FLANK.n.z * t;
      if (!isInsideWorld(x, z) || MT.mtProject(x, z, 30)) continue;
      const grad = (e: number) => [(getGroundHeight(x + e, z) - getGroundHeight(x - e, z)) / (2 * e), (getGroundHeight(x, z + e) - getGroundHeight(x, z - e)) / (2 * e)];
      const [gx, gz] = grad(2), [hx, hz] = grad(12);
      const g = Math.hypot(gx, gz), h = Math.hypot(hx, hz);
      if (!(g > 0.2 && g < 0.6 && h > 0.2)) continue;
      // (still going down 20 % or more over the next 24 m: a face, not the edge of a flat)
      const dx = -gx / g, dz = -gz / g;
      let face = true;
      for (let d = 0; d < 24 && face; d += 4) face = getGroundHeight(x + dx * (d + 4), z + dz * (d + 4)) < getGroundHeight(x + dx * d, z + dz * d) - 0.8;
      if (face) spot = { x, z, h: Math.atan2(dx, dz) };
    }
  }
  assert.ok(spot, 'a steep face');
  const ph = new HoverboardPhysics(new CollisionWorld());
  ph.teleport(spot!.x, spot!.z, spot!.h);
  ph.y = getGroundHeight(ph.x, ph.z) + params.hoverHeight;
  for (let i = 0; i < 120; i++) ph.stepMounted(1 / 60, { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
  assert.ok(ph.forwardSpeed > 3, `down a steep face after 2 s: ${ph.forwardSpeed.toFixed(2)} m/s`);

  // in the air over the city: full steering turns the board, the path hardly
  const a = new HoverboardPhysics(new CollisionWorld());
  a.teleport(0, 0, 0);
  a.y = getGroundHeight(0, 0) + 30;
  a.vz = 15;
  a.airborne = true;
  a.airTime = 1;
  const h0 = a.heading;
  for (let i = 0; i < 30; i++) a.stepMounted(1 / 60, { throttle: 0, brake: 0, steer: 1, jump: false, feetActive: false }, params, true);
  const turned = Math.abs(a.heading - h0), path = Math.abs(Math.atan2(a.vx, a.vz));
  assert.ok(a.airborne && turned > 0.05 && path < turned * 0.6, `board ${turned.toFixed(3)} rad, path ${path.toFixed(3)} rad`);
});

test('lavages en ville : 4 stations de 3 pistes, sur un bloc sans immeuble, chaque piste se lave et s’atteint depuis la rue', () => {
  assert.equal(CW.CITY_WASH_SITES.length, 4);
  assert.equal(CW.CITY_WASH_STATIONS.length, 12);
  for (const site of CW.CITY_WASH_SITES) {
    assert.equal(getDistrict(site.x, site.z), 'wash', `${site.name}: its own block`);
    const obstacles = [...CW.cityWashPosts(site).map((p) => ({ ...p, r: 0.2 })), ...CW.cityWashers(site).map((p) => ({ ...p, r: 0.5 }))];
    for (const w of CW.CITY_WASH_STATIONS.filter((q) => q.name === site.name)) {
      assert.equal(MT.washStationAt(w.x, w.z)?.id, w.id, `${w.id}: washes there`);
      // straight in from the street to the south (+z): nothing within the board's radius on the way
      for (let z = w.z; z < site.z + 30; z += 0.5) {
        for (const o of obstacles) assert.ok(Math.hypot(o.x - w.x, o.z - z) > o.r + 0.6, `${w.id}: clear way in (z ${z.toFixed(1)})`);
      }
    }
  }
  assert.equal(MT.washStationAt(0, 0), null);
});

test('thème de Noël du menu : automatique du 20 novembre au 6 janvier, ou choisi', () => {
  assert.ok(isChristmasSeason(new Date(2026, 10, 28)) && isChristmasSeason(new Date(2026, 11, 25)) && isChristmasSeason(new Date(2027, 0, 6)));
  assert.ok(!isChristmasSeason(new Date(2026, 6, 14)) && !isChristmasSeason(new Date(2027, 0, 7)) && !isChristmasSeason(new Date(2026, 10, 19)));
  assert.ok(christmasTheme({ menuTheme: 'noel' }, new Date(2026, 6, 1)));
  assert.ok(!christmasTheme({ menuTheme: 'classic' }, new Date(2026, 11, 24)));
  assert.ok(christmasTheme(undefined, new Date(2026, 11, 24)));
});

test('pas de mur invisible : hors de la route, toute la montagne se parcourt, au sol tel qu’il est dessiné', () => {
  const M = MT;
  // off the road, on the flank, beside a traverse, and far out on the mountain
  for (const s of [8000, 20000, 41000]) {
    const f = M.mtFrame(s);
    for (const off of [8, 25, 60, 150]) {
      const x = f.x + f.rx * off, z = f.z + f.rz * off;
      if (M.mtProject(x, z, 30) && Math.abs(M.mtProject(x, z, 30)!.d) < off - 1) continue; // (another leg of the road there)
      assert.ok(isInsideWorld(x, z), `inside the world ${off} m off the road at s=${s}`);
      assert.equal(zoneAt(x, z), 'mountain');
      assert.ok(distanceToWorldEdge(x, z) > 100, 'far from any edge');
      const g = getGroundHeight(x, z);
      assert.ok(Number.isFinite(g) && g > -10 && g < 2100);
    }
  }
  // far from the road: the ground is the coarse mesh, exactly at its vertices
  const fx = M.MT_FAR_X0 + 200 * M.MT_FAR_STEP, fz = M.MT_FAR_Z0 + 120 * M.MT_FAR_STEP;
  if (!M.mtProject(fx, fz, 60)) assert.ok(Math.abs(M.mountainFarHeight(fx, fz) - M.mtFarVertex(fx, fz)) < 1e-6);
  // never over the road (its cells are far wider than the cut the road lies in)
  for (let s = 60; s < M.MT_PLATEAU_IN_S; s += 7) {
    const q = M.mtFrame(s);
    for (const d of [-5.4, -3, 0, 3, 5.4]) {
      const h = M.mountainFarHeight(q.x + q.rx * d, q.z + q.rz * d);
      assert.ok(h < q.y - 0.05, `the far land ${(h - q.y).toFixed(2)} m over the road at ${s}, ${d}`);
    }
  }
  // between vertices: on the plane of the triangle (continuous)
  const a = M.mountainFarHeight(fx + 19.99, fz + 20.0), b = M.mountainFarHeight(fx + 20.01, fz + 20.0);
  assert.ok(Math.abs(a - b) < 0.05, 'no step across the diagonal');
  // the summit's plateau is still flat, the road still the road
  assert.equal(getGroundHeight(M.MT_PLATEAU.x, M.MT_PLATEAU.z), M.MT_TOP);
  const r = M.mtFrame(30000);
  assert.ok(Math.abs(getGroundHeight(r.x, r.z) - r.y) < 0.05);
  // out of the mountain's land (far east): outside the world as before
  assert.ok(!isInsideWorld(M.MT_BOX.x1 + 2000, M.MT_BOX.z0));
});

const { fullWorld } = await import('../ai/lab/fullWorld');
const { buildMountain } = await import('../src/game/world/MountainBuilder');
const THREE = await import('three');
test('rien en travers de la route, du pied au sommet ; une planche monte sur le plateau et en redescend', () => {
  const world = fullWorld();
  buildMountain(new THREE.Scene(), world, { shadows: false, detail: 0.35 });
  const hits = (x: number, z: number) => world.resolveCircle({ x, z }, 0.45, getGroundHeight(x, z) + 0.15, []);
  for (let s = 60; s <= MT_LENGTH; s += 2.5) {
    const f = mtFrame(s);
    for (const d of [-3, -1.75, 0, 1.75, 3]) assert.equal(hits(f.x + f.rx * d, f.z + f.rz * d), 0, `km ${(s / 1000).toFixed(2)}, ${d} m du milieu`);
  }
  // (the railing itself still stands round the plateau)
  const far = mtFrame(MT_LENGTH - 90);
  const away = Math.hypot(MT_PLATEAU.x - far.x, MT_PLATEAU.z - far.z), ux = (MT_PLATEAU.x - far.x) / away, uz = (MT_PLATEAU.z - far.z) / away;
  const rail = [45.5, 46, 46.5, 47].map((r) => world.resolveCircle({ x: MT_PLATEAU.x + ux * r, z: MT_PLATEAU.z + uz * r }, 0.45, MT_TOP + 0.15, []));
  assert.ok(Math.max(...rail) > 0, `pas de rambarde : ${rail}`);
  const params: BoardParams = {
    maxSpeed: 15, reverseMax: 15, accel: 6, brakeDecel: 8, steerRate: 2.4, grip: 7, hoverHeight: 0.3, jumpVelocity: 7, mass: 85,
    stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3,
  };
  for (const way of [1, -1]) for (const d of [-2.5, 0, 2.5]) {
    const at = (s: number) => { const f = mtFrame(s); return { x: f.x + f.rx * d, z: f.z + f.rz * d }; };
    const a = at(MT_LENGTH - 44 - way * 40), b = at(MT_LENGTH - 44 + way * 40), h = Math.atan2(b.x - a.x, b.z - a.z);
    const ph = new HoverboardPhysics(world);
    ph.teleport(a.x, a.z, h);
    ph.y = getGroundHeight(a.x, a.z) + params.hoverHeight;
    let t = 0;
    for (; t < 15 && (b.x - ph.x) * Math.sin(h) + (b.z - ph.z) * Math.cos(h) > 0; t += 1 / 60) ph.stepMounted(1 / 60, { throttle: 0.8, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
    assert.ok(t < 14, `${way > 0 ? 'en montant' : 'en descendant'}, à ${d} m : arrêtée à ${Math.hypot(ph.x - a.x, ph.z - a.z).toFixed(0)} m`);
  }
});

console.log(`\n${passed} tests passed`);
