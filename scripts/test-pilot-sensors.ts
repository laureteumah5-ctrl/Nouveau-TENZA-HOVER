// The cameras and distance sensors of TENZA PILOT on the board (npm test): the
// same senses as the model's (ai/observation), who sees what, where they sit on
// the boards, and the panel "what the AI sees" closed until asked for.
import assert from 'node:assert/strict';
import '../ai/lab/headless';
import * as THREE from 'three';
import type { Mover, PilotSense } from '../src/ai/observation';

const { OBS_AT, OBS_SIZE, buildObservation, castFan } = await import('../src/ai/observation');
const { CAMERAS, CAMERA_RANGE, DISTANCE_SENSORS, READ_MOVERS, SENSORS, cameraAt, senseView } = await import('../src/ai/sensors');
const { LabEnv } = await import('../ai/lab/LabEnv');
const { makeScenario } = await import('../ai/lab/scenarios');
const { createDefaultGameState, sanitizeGameState } = await import('../src/systems/SaveSystem');
const { pilotOn, togglePilotView } = await import('../src/systems/tenzaPilot');
const { t } = await import('../src/utils/i18n');
const { BoardMesh } = await import('../src/game/engine/BoardMesh');
const { BoardSensors, PILOT_LED, sensorSpots } = await import('../src/game/engine/BoardSensors');

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

const env = new LabEnv(), sc = makeScenario('straight', 1, 0);
sc.start = { lat: 0, turn: 0, speed: 5 };
/** The lab's board on a straight road, with these around it: `ahead` and `right` of it (m). */
const sense = (movers: { ahead: number; right: number; car?: boolean }[], ray: PilotSense['ray'] = () => Infinity): PilotSense => {
  env.reset(sc);
  const o = { ...env.sense() }, b = o.body, fx = Math.sin(b.heading), fz = Math.cos(b.heading);
  o.movers = movers.map((m): Mover => ({ x: b.x + fx * m.ahead - fz * m.right, z: b.z + fz * m.ahead + fx * m.right, heading: b.heading, speed: 1, hl: m.car ? 2.25 : 0.45, hw: m.car ? 1 : 0.35 }));
  o.ray = ray;
  return o;
};
const seenBy = (o: PilotSense) => Object.fromEntries(senseView(o).cameras.map((c) => [c.sensor.id, c.seen.map((m) => m.kind)]));

console.log('TENZA PILOT, ses caméras et ses capteurs');

test('quatre caméras : 360°, chaque direction vue par une seule', () => {
  assert.equal(CAMERAS.length, 4);
  assert.ok(Math.abs(CAMERAS.reduce((n, c) => n + c.fov, 0) - 2 * Math.PI) < 1e-9);
  for (let d = -180; d < 180; d++) {
    const a = (d * Math.PI) / 180, by = CAMERAS.filter((c) => { const r = Math.atan2(Math.sin(a - c.angle), Math.cos(a - c.angle)); return r >= -c.fov / 2 - 1e-9 && r <= c.fov / 2 + 1e-9; });
    assert.ok(by.length >= 1 && by.includes(cameraAt(a)), `${d}°`);
  }
  assert.deepEqual([0, 90, 180, -90].map((d) => cameraAt((d * Math.PI) / 180).id), ['cam-front', 'cam-right', 'cam-rear', 'cam-left']);
});

test('portées et directions : exactement celles de observation.ts', () => {
  // the reach of the cameras: the last metre at which the observation still shows somebody
  const shows = (d: number) => { const out = new Float32Array(OBS_SIZE); buildObservation(sense([{ ahead: d, right: 0 }]), out); return out[OBS_AT.movers]; };
  assert.ok(shows(CAMERA_RANGE - 0.05) > 0 && shows(CAMERA_RANGE + 0.05) === 0, 'the range');
  assert.ok(Math.abs(shows(10) - (1 - 10 / CAMERA_RANGE)) < 1e-4, 'the scale');
  assert.equal(READ_MOVERS, Math.round(READ_MOVERS));
  assert.ok(CAMERAS.every((c) => c.range === CAMERA_RANGE));
  // the rays: as many as in an observation, one reading each, in its order
  assert.equal(DISTANCE_SENSORS.length, OBS_AT.movers - OBS_AT.rays);
  for (const h of [0, 1.1, -2.5]) {
    let i = 0;
    castFan(h, (dx, dz, reach) => {
      const s = DISTANCE_SENSORS[i++], sin = Math.sin(h), cos = Math.cos(h);
      assert.equal(reach, s.range, s.id);
      assert.ok(Math.abs(dx - (sin * Math.cos(s.angle) - cos * Math.sin(s.angle))) < 1e-9 && Math.abs(dz - (cos * Math.cos(s.angle) + sin * Math.sin(s.angle))) < 1e-9, s.id);
      return Infinity;
    });
  }
});

test('une personne devant : la caméra avant seulement ; un véhicule derrière : la caméra arrière', () => {
  assert.deepEqual(seenBy(sense([{ ahead: 12, right: 1 }])), { 'cam-front': ['person'], 'cam-right': [], 'cam-rear': [], 'cam-left': [] });
  assert.deepEqual(seenBy(sense([{ ahead: -15, right: 1, car: true }])), { 'cam-front': [], 'cam-right': [], 'cam-rear': ['vehicle'], 'cam-left': [] });
  assert.deepEqual(seenBy(sense([{ ahead: 1, right: 6 }, { ahead: 0, right: -6, car: true }])), { 'cam-front': [], 'cam-right': ['person'], 'cam-rear': [], 'cam-left': ['vehicle'] });
  assert.deepEqual(seenBy(sense([{ ahead: CAMERA_RANGE + 1, right: 0 }])), { 'cam-front': [], 'cam-right': [], 'cam-rear': [], 'cam-left': [] }, 'too far');
});

test('le plus proche devant, et la distance libre ; personne sur notre chemin : rien', () => {
  const near = senseView(sense([{ ahead: 30, right: 0, car: true }, { ahead: 12, right: 0.2 }])).front!;
  assert.equal(near.kind, 'person');
  assert.ok(Math.abs(near.gap - (12 - 0.45 - 0.55)) < 0.2, `${near.gap}`);
  const o = sense([{ ahead: 12, right: 0.2 }]);
  assert.ok(Math.abs(senseView({ body: o.body, movers: o.movers, ray: o.ray }).front!.gap - 11) < 0.2, 'without a line: straight ahead');
  assert.equal(senseView(sense([{ ahead: 12, right: 5 }, { ahead: -5, right: 0 }])).front, null);
});

test('les plus proches sont ceux que le modèle lit', () => {
  const v = senseView(sense(Array.from({ length: READ_MOVERS + 3 }, (_, i) => ({ ahead: 5 + i * 3, right: 0 }))));
  assert.deepEqual(v.cameras[0].seen.map((m) => m.read), [...Array(READ_MOVERS).fill(true), false, false, false]);
});

test('un mur raccourcit le rayon qui le touche, et lui seul', () => {
  const o = sense([]), sin = Math.sin(o.body.heading), cos = Math.cos(o.body.heading);
  // a wall 8 m ahead, across the road
  const v = senseView(sense([], (dx, dz, reach) => { const k = dx * sin + dz * cos, d = k > 0.01 ? 8 / k : Infinity; return d < reach ? d : Infinity; }));
  assert.ok(v.rays[0].hit && Math.abs(v.rays[0].distance - 8) < 1e-6, 'the one ahead');
  for (const r of v.rays) {
    const back = Math.cos(r.sensor.angle) <= 0.01;
    if (back) assert.ok(!r.hit && r.distance === r.sensor.range, `${r.sensor.id}: free, its whole reach`);
    assert.ok(r.distance <= r.sensor.range);
  }
  assert.ok(senseView(sense([])).rays.every((r) => !r.hit), 'an empty road');
});

test('sur la planche : chaque capteur au bord, du bon côté ; éteint tant que l’IA ne conduit pas', () => {
  // (a minimal document while the boards are built: their glows and decals are drawn on canvases)
  const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });
  const el = () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
  const g = globalThis as unknown as { document?: unknown }, had = g.document;
  g.document = { createElement: el, createElementNS: () => el(), baseURI: 'http://localhost/' };
  try {
    for (const boardId of [0, 9, 17]) {
      const bm = new BoardMesh(false);
      bm.update({
        time: 0, dt: 0.016, boardId, bodyColor: 0x222222, bodyMetal: 0.5, bodyRough: 0.5, decal: 'standard', ledColor: new THREE.Color(0x00e0ff),
        animatedLed: false, lowBattery: false, powered: true, mounted: true, ragdoll: false, speed: 0, speedRatio: 0, overdrive: false,
        headlightOn: false, headlightColor: '#ffffff', isUltimate: false, groundOffset: 0.3, yawRate: 0,
      });
      bm.group.rotation.set(0.1, 1.2, -0.15);
      const { spots } = sensorSpots(bm.group, [], SENSORS)!;
      assert.equal(spots.length, SENSORS.length);
      for (const { sensor, pos } of spots) {
        // (three.js: the board's right is -x)
        const { x, z } = sensor.mount;
        if (z === 1) assert.ok(pos.z > 0.35, `board ${boardId}, ${sensor.id}: on the nose (${pos.z.toFixed(2)})`);
        if (z === -1) assert.ok(pos.z < -0.35, `board ${boardId}, ${sensor.id}: on the tail (${pos.z.toFixed(2)})`);
        if (Math.abs(x) > 0.02) assert.ok(-pos.x * x > 0, `board ${boardId}, ${sensor.id}: on its side (${pos.x.toFixed(2)})`);
        assert.ok(pos.y > -0.35 && pos.y < 0.35, `board ${boardId}, ${sensor.id}: on the deck's edge (${pos.y.toFixed(2)})`);
      }
      const s = new BoardSensors(bm.group, () => []);
      for (const time of [0, 1, 2]) s.update('idle', boardId, 'standard', time);
      const idle = s.debug();
      assert.ok(idle.shown && idle.triangles > 100 && idle.triangles < 5000 && idle.led !== PILOT_LED, JSON.stringify(idle));
      s.update('driving', boardId, 'standard', 2.1);
      assert.equal(s.debug().led, PILOT_LED);
      for (const time of [3, 4]) s.update('idle', boardId, 'light', time);
      assert.ok(s.debug().shown && s.debug().triangles < idle.triangles, 'light quality: the cameras only');
      s.update('driving', boardId, 'mobile', 5);
      assert.equal(s.debug().shown, false, 'lightest quality: none');
      s.update('none', boardId, 'high', 6);
      assert.equal(s.debug().shown, false, 'not without TENZA Pilot');
    }
  } finally { g.document = had; }
});

test('« Ce que l’IA voit » : fermé par défaut et dans les anciennes sauvegardes, gardé une fois ouvert', () => {
  const s = createDefaultGameState(), clean = (r: unknown) => (sanitizeGameState as (r: unknown) => typeof s)(r);
  assert.ok(!s.settings!.pilotView);
  const { pilotView: _, ...old } = s.settings!;
  assert.ok(!clean({ ...s, settings: old }).settings!.pilotView, 'an old save');
  assert.ok(!clean({ ...s, settings: undefined }).settings!.pilotView, 'no settings at all');
  assert.ok(!clean({ ...s, settings: { ...old, pilotView: 'yes' } }).settings!.pilotView);
  const open = togglePilotView(s);
  assert.equal(clean(JSON.parse(JSON.stringify(open))).settings!.pilotView, true);
  assert.deepEqual({ ...togglePilotView(open).settings, pilotView: undefined }, { ...s.settings, pilotView: undefined }, 'nothing else changes');
  assert.equal(pilotOn({ ...s, tenzaPilot: true, subscriptionTier: null }), false);
  assert.equal(pilotOn({ ...s, tenzaPilot: true, subscriptionTier: 'elite' }), true);
  const keys = [...new Set(SENSORS.map((x) => x.name)), 'tp_view', 'tp_view_people', 'tp_view_vehicles', 'tp_view_front', 'tp_view_clear', 'tp_view_person', 'tp_view_vehicle', 'tp_view_close', 'tp_view_idle'];
  for (const l of ['fr', 'en', 'es'] as const) for (const k of keys) assert.notEqual(t(k, l), k, `${k} (${l})`);
});

console.log(`\n${passed} tests ok${failures.length ? `, ${failures.length} FAILED` : ''}`);
if (failures.length) process.exit(1);
