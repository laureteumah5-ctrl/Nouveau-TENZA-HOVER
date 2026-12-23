// Automated checks of the pure game rules (economy, charging, challenges,
// insurance, saves, accounts). Run with: npm test
import assert from 'node:assert/strict';
import type { Group, Object3D, SkinnedMesh, Vector3 } from 'three';

// Minimal localStorage for Node
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
} as Storage;

const { createDefaultGameState, getSaveKey, loadGame, saveGame, sanitizeGameState, SAVE_VERSION } = await import('../src/systems/SaveSystem');
const rules = await import('../src/systems/GameRules');
const statsMod = await import('../src/utils/stats');
const { getEffectiveStats, getGameplayModifiers } = statsMod;
const { ALL_BOARDS, HOVERBOARD_MODELS, getAutopilotModule, getHoverboard } = await import('../src/data/hoverboards');
const { HIGHWAY_LENGTH, getHighwayPointAtS } = await import('../src/utils/navigation');
const hwData = await import('../src/data/highway');
const erData = await import('../src/data/erables');
const resData = await import('../src/data/residential');
const { INSURANCE_PLANS, OFFLINE_CYCLE_DAYS, getDiscountedItemPrice, processOfflineSubscriptionCheck, processSubscriptionPlayTimeTick } = await import('../src/utils/subscriptions');
const accounts = await import('../src/systems/AccountSystem');
const { voltXEnergy, voltXTrail } = await import('../src/game/engine/VoltXModel');
const { voltXStage } = await import('../src/utils/voltXSound');
const { default: voltXData } = await import('../src/assets/models/voltXModel');
const { gunzipSync } = await import('node:zlib');
const THREE = await import('three');
const { PilotRig, RiderBalance, loadPilot } = await import('../src/game/engine/PilotModel');
const { HORN_MODELS, DEFAULT_HORN, hornKey } = await import('../src/data/horns');
const character = await import('../src/data/character');
const { sanitizePresence } = await import('../src/multiplayer/protocol');
const { existsSync, readFileSync } = await import('node:fs');
const accessoriesMod = await import('../src/data/accessories');
const { default: pilotData } = await import('../src/assets/models/pilotModel');
const pilotTemplate = await loadPilot();
const ridex = await import('../src/game/engine/RideXModel');
const { default: rideXData } = await import('../src/assets/models/rideXModel');
const { rideXWhineHz } = await import('../src/utils/rideXSound');
const { HoverboardPhysics } = await import('../src/game/engine/HoverboardPhysics');
const { hoverLift, HOVER_LOW, HOVER_HIGH } = await import('../src/game/engine/hoverLift');
const rideXTemplate = await ridex.loadRideX();
const units = await import('../src/utils/units');
const { t: tr18 } = await import('../src/utils/i18n');
type GS = ReturnType<typeof createDefaultGameState>;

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
const ok = (r: { ok: boolean }) => {
  assert.ok(!('reason' in r), `expected success, got ${JSON.stringify(r)}`);
  return (r as unknown as { state: GS }).state;
};
const base = (patch: Partial<GS> = {}): GS => ({ ...createDefaultGameState(), ...patch });

console.log('Sauvegarde');
test('clé de sauvegarde TENZA_HOVER_SAVE_V1_<USER> et invité', () => {
  assert.equal(getSaveKey('Alice'), 'TENZA_HOVER_SAVE_V1_ALICE');
  assert.equal(getSaveKey(null), 'TENZA_HOVER_SAVE_V1_GUEST');
});
test('sauvegarde versionnée puis rechargement identique', () => {
  const s = base({ money: 1234.5, ownedHoverboardIds: [0, 2], equippedHoverboardId: 2, totalOdometerKm: 42, currentUserAccount: 'bob' });
  assert.ok(saveGame(s));
  const raw = JSON.parse(localStorage.getItem('TENZA_HOVER_SAVE_V1_BOB')!);
  assert.equal(raw.version, SAVE_VERSION);
  const r = loadGame('bob');
  assert.equal(r.found, true);
  assert.equal(r.state.money, 1234.5);
  assert.deepEqual(r.state.ownedHoverboardIds, [0, 2]);
  assert.equal(r.state.equippedHoverboardId, 2);
  assert.equal(r.state.totalOdometerKm, 42);
});
test('migration d’une sauvegarde v1 (objet plat) avec champs manquants', () => {
  localStorage.setItem('TENZA_HOVER_SAVE_V1_OLD', JSON.stringify({ money: 900, ownedHoverboardIds: [0, 1], equippedHoverboardId: 1 }));
  const r = loadGame('old');
  assert.equal(r.migratedFrom, 1);
  assert.equal(r.state.money, 900);
  assert.equal(r.state.equippedHoverboardId, 1);
  assert.ok(r.state.settings, 'settings defaults');
  assert.equal(r.state.settings!.mouseControls, true, 'souris active par défaut');
  assert.ok(Array.isArray(r.state.dynamicChallenges));
});
test('ancienne sauvegarde hors de la ville → retour au départ, destination et champs inconnus effacés', () => {
  const old = { ...createDefaultGameState(), playerPosition: { x: 5200, y: 60, z: -300 }, pinnedWaypoint: { x: 5400, z: 100, name: 'Loin' }, oldBestLap: 95, oldRaces: 3 };
  const s = sanitizeGameState(JSON.parse(JSON.stringify(old)));
  assert.deepEqual(s.playerPosition, createDefaultGameState().playerPosition);
  assert.equal(s.pinnedWaypoint, null);
  assert.ok(!('oldBestLap' in s) && !('oldRaces' in s));
  // A place in the city is kept as it is
  const inCity = sanitizeGameState({ ...old, playerPosition: { x: 120.5, y: 0, z: -60 }, pinnedWaypoint: { x: -300, z: 450, name: 'Gare' } });
  assert.deepEqual(inCity.playerPosition, { x: 120.5, y: 0, z: -60 });
  assert.deepEqual(inCity.pinnedWaypoint, { x: -300, z: 450, name: 'Gare' });
});
test('reprise : on revient comme on est parti (à pied, la planche posée à sa place ; en haut de la montagne)', () => {
  const tick = { x: 120.5, y: 0, z: -60, heading: 1.2, speedKmh: 0, distanceKm: 0, batteryUsedKm: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, moneyEarned: 0, overdriveEnergy: 100, overdriveActive: false, overdriveActivations: 0, maxSpeedKmh: 0, playSeconds: 1, hour: 9, throttlePercent: 0, physicsDebug: base().physicsDebug! };
  // on foot: the board's place follows the ticks; back on it: none
  let s = rules.applySimTick({ ...base({ currentUserAccount: 'resume' }), isMounted: false }, { ...tick, parked: { x: 118, z: -58.5, heading: 0.4 } });
  assert.deepEqual(s.parkedBoard, { x: 118, z: -58.5, heading: 0.4 });
  const same = rules.applySimTick(s, { ...tick, parked: { x: 118, z: -58.5, heading: 0.4 } });
  assert.equal(same.parkedBoard, s.parkedBoard, 'unchanged: the same object');
  assert.ok(saveGame(s));
  let back = loadGame('resume').state;
  assert.equal(back.isMounted, false, 'on foot again');
  assert.deepEqual(back.parkedBoard, { x: 118, z: -58.5, heading: 0.4 });
  assert.deepEqual(back.playerPosition, { x: 120.5, y: 0, z: -60 });
  assert.equal(back.playerRotation, 1.2);
  s = rules.applySimTick(s, { ...tick, parked: null });
  assert.equal(s.parkedBoard, null);
  saveGame(s);
  back = loadGame('resume').state;
  assert.equal(back.isMounted, true, 'on the board');
  // a damaged place for the board: on it; the height kept (the mountain is ~2 km up)
  for (const bad of [{ x: 'a', z: 0, heading: 0 }, { x: 1e9, z: 0, heading: 0 }, 5, { x: 1, z: NaN, heading: 0 }]) {
    const r = sanitizeGameState(JSON.parse(JSON.stringify({ ...createDefaultGameState(), parkedBoard: bad })));
    assert.equal(r.parkedBoard, null, JSON.stringify(bad));
    assert.equal(r.isMounted, true);
  }
  const high = sanitizeGameState({ ...createDefaultGameState(), playerPosition: { x: 120.5, y: 1950, z: -60 } });
  assert.equal(high.playerPosition.y, 1950);
  store.delete(getSaveKey('resume'));
});
test('sauvegarde corrompue → valeurs par défaut + copie de secours', () => {
  localStorage.setItem('TENZA_HOVER_SAVE_V1_BROKEN', '{not json');
  const r = loadGame('broken');
  assert.equal(r.found, false);
  assert.ok(r.error);
  assert.equal(localStorage.getItem('TENZA_HOVER_SAVE_V1_BROKEN_CORRUPTED_BACKUP'), '{not json');
});
test('réglage souris (touche ;) conservé à la sauvegarde', () => {
  const s = base({ currentUserAccount: 'mouse' });
  s.settings = { ...s.settings!, mouseControls: false };
  saveGame(s);
  assert.equal(loadGame('mouse').state.settings!.mouseControls, false);
});
test('valeurs invalides nettoyées (NaN, board inconnu, argent négatif)', () => {
  const s = sanitizeGameState({ money: 'abc', equippedHoverboardId: 99, ownedHoverboardIds: [0, 99, 3], currentBatteryKm: -5 });
  assert.ok(Number.isFinite(s.money));
  assert.ok(s.ownedHoverboardIds.every((id) => id >= 0 && id < 14));
  assert.ok(s.ownedHoverboardIds.includes(s.equippedHoverboardId));
  assert.ok(s.currentBatteryKm >= 0);
});

console.log('Boutique');
test('achat : fonds insuffisants refusé', () => {
  const r = rules.buyHoverboard(base({ money: 10 }), 1);
  assert.ok('reason' in r && r.reason === 'funds');
});
test('achat TTC, planche équipée, batterie pleine', () => {
  const s0 = base({ money: 1000 });
  const price = rules.priceTtc(s0, 'hoverboard', getHoverboard(1).price, 1);
  const s = ok(rules.buyHoverboard(s0, 1));
  assert.equal(s.money, Math.round((1000 - price) * 100) / 100);
  assert.equal(s.equippedHoverboardId, 1);
  assert.equal(s.currentBatteryKm, getHoverboard(1).autonomyKm);
});
test('Hoverboard-X : la TENZA VOLT-X (450 $, 55 km/h, 65 km, épique) s’achète et se conduit à 55 km/h', () => {
  const vx = getHoverboard(14);
  assert.equal(vx.name, 'TENZA VOLT-X');
  assert.deepEqual([vx.price, vx.maxSpeedKmh, vx.autonomyKm, vx.rarity, vx.category], [450, 55, 65, 'epique', 'x']);
  // Its line: the VOLT-X, the RIDE-X and the HOVERBOARD-X; the classic tab keeps the 14 others
  assert.deepEqual(HOVERBOARD_MODELS.filter((b) => b.category === 'x').map((b) => b.id), [14, 15, 16, 17, 18, 19]);
  assert.equal(HOVERBOARD_MODELS.filter((b) => !b.category).length, 14);
  const s = ok(rules.buyHoverboard(base({ money: 1000 }), 14));
  assert.equal(s.equippedHoverboardId, 14);
  assert.equal(s.currentBatteryKm, 65);
  assert.equal(Math.round(getEffectiveStats(s, 14).totalMaxSpeed), 55);
});
test('Hoverboard-X : la TENZA RIDE-X (100 $, 15 km/h, 20 km, sur roues) s’achète et se conduit à 15 km/h', () => {
  const rx = getHoverboard(15);
  assert.equal(rx.name, 'TENZA RIDE-X');
  assert.deepEqual([rx.price, rx.maxSpeedKmh, rx.autonomyKm, rx.category, rx.wheelInches], [100, 15, 20, 'x', 8.5]);
  assert.equal(HOVERBOARD_MODELS.findIndex((b) => b.id === 15), 15, 'its index is its id');
  const s = ok(rules.buyHoverboard(base({ money: 1000 }), 15));
  assert.equal(s.equippedHoverboardId, 15);
  assert.equal(s.currentBatteryKm, 20);
  assert.equal(Math.round(getEffectiveStats(s, 15).totalMaxSpeed), 15);
});
test('RIDE-X : le modèle 3D du créateur est intégré, roues à part (elles tournent), rider face à l’avant sur les plateformes', () => {
  const glb = gunzipSync(Buffer.from(rideXData, 'base64'));
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.equal(json.meshes.length, 124, 'every part of ride_x.py');
  assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined));
  assert.ok(!(json.extensionsUsed ?? []).some((e: string) => /meshopt|draco/.test(e)), 'no decoder needed');
  assert.ok(rideXTemplate, 'read');
  const t = rideXTemplate!;
  assert.equal(t.gauge.length, 4, 'the 4 segments of the battery gauge');
  const board = new ridex.RideXBoard(t, false);
  const box = new THREE.Box3().setFromObject(board.group);
  // On the ground: the wheels touch it when the board's origin is RIDE_X_HEIGHT above it
  assert.ok(Math.abs(box.min.y + ridex.RIDE_X_HEIGHT) < 0.01, `wheels on the ground (${box.min.y.toFixed(3)})`);
  assert.ok(Math.abs(box.max.x - box.min.x - 0.694 * ridex.RIDE_X_SCALE) < 0.02, `real width × scale (${(box.max.x - box.min.x).toFixed(3)})`);
  // Wheels: forward they turn the same way; on the spot (turning left) opposite ways
  const wheels = (board as unknown as { wheels: Group[] }).wheels;
  const led = new THREE.Color(0x1e8bff);
  board.update({ dt: 0.1, speed: 2, yawRate: 0, powered: true, led, headlights: false, battery: 0.6 });
  assert.ok(wheels[0].rotation.x > 0 && Math.abs(wheels[0].rotation.x - wheels[1].rotation.x) < 1e-9, 'rolling forward');
  assert.ok(Math.abs(wheels[0].rotation.x - (2 * 0.1) / ridex.RIDE_X_WHEEL_R) < 1e-9, 'the distance over the radius');
  const before = wheels.map((w) => w.rotation.x);
  board.update({ dt: 0.1, speed: 0, yawRate: 1, powered: true, led, headlights: false, battery: 0.6 });
  assert.ok(wheels[0].rotation.x < before[0] && wheels[1].rotation.x > before[1], 'turning on the spot: the left wheel back, the right one forward');
  // Battery 60 %: 3 segments of 4 lit
  const gauge = (board as unknown as { gauge: { material: unknown }[]; gaugeOn: unknown }).gauge;
  assert.equal(gauge.filter((g) => g.material === (board as unknown as { gaugeOn: unknown }).gaugeOn).length, 3);
  // Off: the lights go dark
  board.update({ dt: 0.1, speed: 0, yawRate: 0, powered: false, led, headlights: false, battery: 0.6 });
  assert.ok(board.glow.r + board.glow.g + board.glow.b === 0);
});
test('HOVERBOARD-X : le modèle de l’original (ses 20 168 triangles, ses couleurs), à 2,6 m, posé sur sa lévitation, nez devant', async () => {
  const hx = getHoverboard(16);
  assert.equal(hx.name, 'HOVERBOARD-X');
  assert.equal(hx.price, 1500);
  assert.equal(hx.maxSpeedKmh, 65);
  assert.equal(hx.autonomyKm, 75);
  assert.equal(hx.category, 'x');
  assert.equal(HOVERBOARD_MODELS.filter((b) => b.id === 16).length, 1, 'one HOVERBOARD-X');
  const data = await import('../src/assets/models/hoverboardXModel');
  const hxm = await import('../src/game/engine/HoverboardXModel');
  assert.equal(data.HOVER_X_TRIANGLES, 20168, 'every triangle of the designer’s file is kept');
  assert.equal(data.HOVER_X_PARTS, 15);
  // the GLB, read back: the parts' boxes in the game's metres
  const glb = Buffer.from(gunzipSync(Buffer.from(data.default, 'base64')));
  const jl = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jl).toString());
  assert.equal(json.nodes.length, 15);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const n of json.nodes as { translation: number[]; scale: number[] }[]) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], n.translation[k]);
      hi[k] = Math.max(hi[k], n.translation[k] + n.scale[k]);
    }
  }
  assert.ok(Math.abs(hi[2] - lo[2] - 2.6) < 0.005, `length ${(hi[2] - lo[2]).toFixed(3)} m (nose along +z, the game’s forward)`);
  assert.ok(Math.abs(hi[0] - lo[0] - data.HOVER_X_WIDTH) < 0.005, `width ${(hi[0] - lo[0]).toFixed(3)} m`);
  assert.ok(Math.abs(lo[1] - data.HOVER_X_BOTTOM) < 0.002 && Math.abs(hi[1] - data.HOVER_X_TOP) < 0.002, 'underside and deck top where the constants say');
  assert.ok(Math.abs(data.HOVER_X_TOP - 0.07) < 0.002, 'the deck top is where the rider’s feet stand (0.07)');
  // parked: the underside rests on the ground; hovering: it clears the ground
  assert.ok(Math.abs(hxm.HOVER_X_PARKED_HEIGHT + data.HOVER_X_BOTTOM - 0.01) < 1e-6);
  assert.ok((hx.floatingHeightCm ?? 0) / 100 + data.HOVER_X_BOTTOM > 0.05, 'the underside clears the ground while it hovers');
  // the thruster glows sit at the rear (-z), where the file’s thrusters are
  for (const k of ['Point.015', 'Point.016']) assert.ok(data.HOVER_X_THRUSTERS[k][2] < 0, `thruster ${k} at the rear`);
  // the file’s materials are kept: the GLB has them, with their colours
  assert.ok(json.materials.length === 15 && json.materials.filter((m: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }) => m.pbrMetallicRoughness?.baseColorFactor).length >= 14, 'the file’s colours');
});
test('RIDE-X : au sol même éteint, plateau à plat en accélérant, freinant et reculant, à plat dans les virages ; son de moteur qui monte avec la vitesse', () => {
  const world = { resolveCircle: () => 0 } as unknown as ConstructorParameters<typeof HoverboardPhysics>[0];
  const params = {
    maxSpeed: 15 / 3.6, reverseMax: 1.5, accel: 2, brakeDecel: 7, steerRate: 2.5, grip: 8, hoverHeight: ridex.RIDE_X_HEIGHT, jumpVelocity: 3.4,
    mass: 86, stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3, wheeled: true,
  };
  const ph = new HoverboardPhysics(world);
  ph.teleport(-16, 100, 0);
  const g = ph.groundHeight;
  for (let i = 0; i < 60; i++) ph.stepMounted(1 / 30, { throttle: 0, brake: 0, steer: 0, jump: false, feetActive: false }, params, false);
  assert.ok(Math.abs(ph.y - g - ridex.RIDE_X_HEIGHT) < 0.01, `off, still on its wheels (${(ph.y - g).toFixed(3)})`);
  for (let i = 0; i < 20; i++) ph.stepMounted(1 / 30, { throttle: 1, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
  assert.ok(Math.abs(ph.pitch) < 0.005, `level while speeding up (${ph.pitch.toFixed(3)})`);
  for (let i = 0; i < 20; i++) ph.stepMounted(1 / 30, { throttle: 0, brake: 1, steer: 0, jump: false, feetActive: false }, params, true);
  assert.ok(Math.abs(ph.pitch) < 0.005, `level while braking (${ph.pitch.toFixed(3)})`);
  for (let i = 0; i < 30; i++) ph.stepMounted(1 / 30, { throttle: -1, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
  assert.ok(Math.abs(ph.pitch) < 0.005, `level going backwards (${ph.pitch.toFixed(3)})`);
  for (let i = 0; i < 40; i++) ph.stepMounted(1 / 30, { throttle: 1, brake: 0, steer: 1, jump: false, feetActive: true }, params, true);
  assert.ok(Math.abs(ph.roll) < 0.05, `no banking (${ph.roll.toFixed(3)})`);
  assert.ok(rideXWhineHz(15) > rideXWhineHz(5) && rideXWhineHz(5) > rideXWhineHz(0));
});
test('lévitation selon la vitesse : basse au ralenti, de plus en plus haute en vitesse (toutes les planches)', () => {
  // the multiplier: low when stopped or walking, rising smoothly, full at top speed (or 100 km/h)
  assert.equal(hoverLift(0, 20), HOVER_LOW);
  assert.equal(hoverLift(0.5, 20), HOVER_LOW, 'au pas : encore bas');
  assert.equal(hoverLift(20, 20), HOVER_HIGH);
  assert.equal(hoverLift(-20, 20), HOVER_HIGH, 'en marche arrière aussi');
  assert.equal(hoverLift(200 / 3.6, 300 / 3.6), HOVER_HIGH, 'planche très rapide : pleine hauteur dès 100 km/h');
  assert.ok(HOVER_LOW < 0.6 && HOVER_HIGH > 1.2);
  let prev = 0;
  for (let v = 0; v <= 25; v += 0.25) {
    const k = hoverLift(v, 25);
    assert.ok(k >= prev - 1e-12, `jamais plus bas en accélérant (${v} m/s)`);
    assert.ok(k - prev < 0.03 || prev === 0, `progressif, sans saut (${v} m/s)`);
    prev = k;
  }
  // in the physics: a 30 cm board stopped, then full throttle up to its top speed
  const world = { resolveCircle: () => 0 } as unknown as ConstructorParameters<typeof HoverboardPhysics>[0];
  const rated = 0.3;
  const params = {
    maxSpeed: 14, reverseMax: 14, accel: 4, brakeDecel: 7, steerRate: 2.5, grip: 8, hoverHeight: rated, jumpVelocity: 5,
    mass: 86, stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3, wheeled: false,
  };
  const ph = new HoverboardPhysics(world);
  ph.teleport(-16, 100, 0);
  const ride = (throttle: number, frames: number) => {
    for (let i = 0; i < frames; i++) {
      params.hoverHeight = Math.max(0.03, rated * hoverLift(ph.forwardSpeed, params.maxSpeed));
      ph.stepMounted(1 / 30, { throttle, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
    }
  };
  ride(0, 90);
  const low = ph.heightAboveGround;
  assert.ok(Math.abs(low - rated * HOVER_LOW) < 0.04, `à l'arrêt : bas (${low.toFixed(3)} m)`);
  ride(1, 60);
  const mid = ph.heightAboveGround;
  ride(1, 600);
  const high = ph.heightAboveGround;
  assert.ok(ph.forwardSpeed > 13, `vitesse de pointe (${ph.forwardSpeed.toFixed(1)})`);
  assert.ok(Math.abs(high - rated * HOVER_HIGH) < 0.05, `en pleine vitesse : plus haut (${high.toFixed(3)} m)`);
  assert.ok(low < mid && mid < high, `monte progressivement (${low.toFixed(2)} < ${mid.toFixed(2)} < ${high.toFixed(2)})`);
  ride(0, 900);
  assert.ok(ph.heightAboveGround < high, 'redescend en ralentissant');
});
test('marche arrière : jamais de vitesse invalide, même en freinant puis en reculant ; aussi vite qu’en avant', () => {
  const world = { resolveCircle: () => 0 } as unknown as ConstructorParameters<typeof HoverboardPhysics>[0];
  const params = {
    maxSpeed: 12, reverseMax: 12, accel: 3, brakeDecel: 7, steerRate: 2.5, grip: 8, hoverHeight: 0.4, jumpVelocity: 3.4,
    mass: 86, stabilization: 14, balanceTolerance: 1, fallImmune: true, instability: 0, airControl: 0.3, wheeled: false,
  };
  const ph = new HoverboardPhysics(world);
  ph.teleport(-16, 100, 0);
  const step = (throttle: number, steer = 0) => {
    ph.stepMounted(1 / 30, { throttle, brake: 0, steer, jump: false, feetActive: false }, params, true);
    assert.ok(Number.isFinite(ph.forwardSpeed) && Number.isFinite(ph.x) && Number.isFinite(ph.z) && Number.isFinite(ph.heading), `finite at ${ph.forwardSpeed}`);
  };
  // forwards, then the lever down: braking, and on into reverse (the speed crosses 0.5 … 0 …)
  for (let i = 0; i < 90; i++) step(1);
  const fwd = ph.forwardSpeed;
  assert.ok(fwd > 6, `forwards (${ph.forwardSpeed.toFixed(1)})`);
  for (let i = 0; i < 400; i++) step(-1, i % 40 < 20 ? 1 : -1);
  assert.ok(ph.forwardSpeed < -fwd * 0.9, `reversing nearly as fast as forwards (${ph.forwardSpeed.toFixed(1)})`);
  // the same keys turn the same way backwards as forwards (the heading turns the same way)
  const turn = (throttle: number) => {
    const q = new HoverboardPhysics(world);
    q.teleport(-16, 100, 0);
    for (let i = 0; i < 90; i++) q.stepMounted(1 / 30, { throttle, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
    const h0 = q.heading;
    for (let i = 0; i < 20; i++) q.stepMounted(1 / 30, { throttle, brake: 0, steer: 1, jump: false, feetActive: false }, params, true);
    return q.heading - h0;
  };
  assert.ok(turn(1) * turn(-1) > 0, `same turning side (${turn(1).toFixed(2)} / ${turn(-1).toFixed(2)})`);
  // from a standstill, and a small lever
  const ph2 = new HoverboardPhysics(world);
  ph2.teleport(-16, 100, 0);
  for (let i = 0; i < 200; i++) ph2.stepMounted(1 / 30, { throttle: -0.05, brake: 0, steer: 0, jump: false, feetActive: false }, params, true);
  assert.ok(Number.isFinite(ph2.forwardSpeed) && ph2.forwardSpeed <= 0, `small lever (${ph2.forwardSpeed})`);
});
test('RIDE-X : le pilote se balance, en avant quand la planche accélère, en arrière quand elle freine, puis se redresse', () => {
  const b = new RiderBalance();
  let v = 0, maxFwd = 0, minBack = 0;
  for (let i = 0; i < 45; i++) { v += 2 / 30; maxFwd = Math.max(maxFwd, b.update(1 / 30, v)); } // +2 m/s² for 1.5 s
  assert.ok(maxFwd > 0.08, `leans forwards speeding up (${maxFwd.toFixed(3)})`);
  for (let i = 0; i < 90; i++) b.update(1 / 30, v); // steady speed
  assert.ok(Math.abs(b.angle) < 0.03, `upright again at a steady speed (${b.angle.toFixed(3)})`);
  for (let i = 0; i < 20; i++) { v = Math.max(0, v - 5 / 30); minBack = Math.min(minBack, b.update(1 / 30, v)); } // braking at 5 m/s²
  assert.ok(minBack < -0.15, `leans backwards braking (${minBack.toFixed(3)})`);
  // stopped: it rocks forwards past upright, then settles
  let over = 0;
  for (let i = 0; i < 120; i++) over = Math.max(over, b.update(1 / 30, 0));
  assert.ok(over > 0.01, `rocks back forwards once stopped (${over.toFixed(3)})`);
  assert.ok(Math.abs(b.angle) < 0.01, `then stands still (${b.angle.toFixed(3)})`);
  assert.ok(Math.abs(b.angle) <= 0.4);
});
test('sons électriques des hoverboards classiques : chaque planche a sa voix, plus aiguë en haut de gamme ; le sifflement monte avec la vitesse', async () => {
  const { hoverProfile, hoverWhineHz } = await import('../src/utils/hoverSound');
  const low = hoverProfile(0), top = hoverProfile(13);
  assert.ok(top.humHz > low.humHz && top.whineHigh > low.whineHigh && top.grit > low.grit, 'the top of the range is higher and harsher');
  for (let id = 0; id <= 13; id++) {
    const p = hoverProfile(id);
    assert.ok(p.humHz >= 40 && p.humHz <= 120 && p.whineLow < p.whineHigh && p.grit > 0 && p.grit <= 1, `board ${id}`);
    assert.ok(hoverWhineHz(p, 0) < hoverWhineHz(p, 0.5) && hoverWhineHz(p, 0.5) < hoverWhineHz(p, 1), `whine climbs (${id})`);
  }
  // Hover colour of the buttons: kept in the save, unknown values fall back to dark blue
  const ok = sanitizeGameState({ ...base({}), settings: { ...base({}).settings, hoverColor: 'gold' } });
  assert.equal(ok.settings.hoverColor, 'gold');
  const bad = sanitizeGameState({ ...base({}), settings: { ...base({}).settings, hoverColor: 'pink' } });
  assert.equal(bad.settings.hoverColor, 'dark');
});
test('devises : toutes les devises du monde, montants convertis et écrits selon la langue', () => {
  assert.ok(units.CURRENCY_CODES.length >= 150, `${units.CURRENCY_CODES.length} currencies`);
  for (const c of ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'INR', 'XOF', 'XAF', 'MAD', 'CAD', 'BRL', 'KWD', 'NGN', 'ZAR']) assert.ok(units.isCurrency(c), c);
  assert.ok(units.CURRENCY_CODES.every((c) => /^[A-Z]{3}$/.test(c) && units.CURRENCY_RATES[c] > 0));
  units.setDisplayPrefs({ currency: 'EUR', units: 'metric', lang: 'fr' });
  assert.equal(units.money(100).replace(/\s/g, ' '), '87,00 €');
  assert.equal(units.fromCurrency(units.toCurrency(123.45)), 123.45);
  units.setDisplayPrefs({ currency: 'JPY', lang: 'ja' });
  assert.ok(!/[.,]\d\d$/.test(units.money(100)), 'no cents in yen');
  // Another dollar never reads as the game's "$" (no double conversion in the texts)
  units.setDisplayPrefs({ currency: 'CAD', lang: 'fr' });
  assert.equal(units.localizeText(units.money(10)), units.money(10));
  assert.match(tr18('n_orb', 'fr', { money: 50 }), /68,50\s\$CA/);
  units.setDisplayPrefs({ currency: 'USD', units: 'metric', lang: 'fr' });
});
test('unités : métriques ou impériales (vitesse, distance, mètres), régulateur par pas de 1 mph', () => {
  units.setDisplayPrefs({ currency: 'USD', units: 'imperial', lang: 'en' });
  assert.equal(units.speed(50), '31 mph');
  assert.equal(units.dist(16.09344), '10.0 mi');
  assert.equal(units.metres(10), '33 ft');
  assert.equal(tr18('n_cruise_on', 'en', { speed: 80.4672 }), 'Cruise control set to 50 mph');
  assert.equal(tr18('cruise_plus', 'en'), 'Cruise +1 mph [+]');
  assert.equal(tr18('units_metric', 'en'), 'Metric — km/h, km, m, cm', 'the setting itself is not converted');
  const s = { ...base({}), drivingMode: 'sport' as const, isCruiseControlOn: true, cruiseSpeedKmh: 5 * units.KM_PER_MILE, settings: { ...base({}).settings, unitSystem: 'imperial' as const } };
  const up = rules.stepCruiseSpeed(s, 1);
  assert.ok(Math.abs(up.cruiseSpeedKmh! / units.KM_PER_MILE - 6) < 1e-9, `one mph more (${up.cruiseSpeedKmh})`);
  const metric = rules.stepCruiseSpeed({ ...s, cruiseSpeedKmh: 5, settings: { ...s.settings, unitSystem: 'metric' } }, 1);
  assert.equal(metric.cruiseSpeedKmh, 6, 'one km/h more');
  units.setDisplayPrefs({ units: 'metric', lang: 'fr' });
  assert.equal(units.speed(50), '50 km/h');
  // Saved settings: a currency and units kept, anything else back to the default
  const ok = sanitizeGameState({ ...createDefaultGameState(), settings: { ...createDefaultGameState().settings, currency: 'XOF', unitSystem: 'imperial' } } as unknown);
  assert.deepEqual([ok.settings.currency, ok.settings.unitSystem], ['XOF', 'imperial']);
  const bad = sanitizeGameState({ ...createDefaultGameState(), settings: { ...createDefaultGameState().settings, currency: 'BTC', unitSystem: 'parsecs' } } as unknown);
  assert.deepEqual([bad.settings.currency, bad.settings.unitSystem], ['USD', 'metric']);
});
test('VOLT-X : cœur bleu faible jusqu’à 20 km/h, énergie qui monte jusqu’à 40, cœur éblouissant et traînée de 40 à 55', () => {
  const e = (kmh: number) => voltXEnergy(kmh / 3.6), tr = (kmh: number) => voltXTrail(kmh / 3.6);
  assert.ok(e(0) > 0 && e(20) <= 0.2 + 1e-9, `faint up to 20 km/h (${e(20).toFixed(2)})`);
  assert.ok(e(30) > e(20) + 0.2 && e(40) >= 0.7 - 1e-9, `rising from 20 to 40 (${e(30).toFixed(2)}, ${e(40).toFixed(2)})`);
  assert.ok(e(55) === 1 && e(80) === 1, 'blazing at 55');
  assert.equal(tr(39), 0, 'no trail below 40 km/h');
  assert.ok(tr(47) > 0.4 && tr(47) < 0.6 && tr(55) === 1, 'the energy trail grows from 40 to 55');
});
test('VOLT-X : son propre son, ses paliers d’énergie à 20 et 40 km/h (sans clignoter autour des seuils)', () => {
  // Going up: 1 below 20 km/h, 2 from 20, 3 from 40
  const up = [0, 10, 19.9, 20, 30, 39.9, 40, 55].map((k) => voltXStage(k, 1));
  assert.deepEqual(up, [1, 1, 1, 2, 2, 2, 3, 3]);
  // Coming down: kept 3 km/h below each threshold, so a speed hovering around it makes no repeated cue
  assert.equal(voltXStage(38, 3), 3);
  assert.equal(voltXStage(36.9, 3), 2);
  assert.equal(voltXStage(18, 2), 2);
  assert.equal(voltXStage(16.9, 2), 1);
  assert.equal(voltXStage(-45, 1), 3, 'reverse counts by its speed too');
});
test('VOLT-X : le modèle 3D du créateur est intégré, lisible sans réseau ni WebAssembly (page claude.ai)', () => {
  const glb = gunzipSync(Buffer.from(voltXData, 'base64'));
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  // The designer's materials (volt_x.py), one mesh each
  const mats = json.materials.map((m: { name: string }) => m.name).sort();
  assert.deepEqual(mats, ['Brushed_Titanium', 'Carbon_Fiber_Matte', 'Dark_Gunmetal', 'Dark_Tech_Glass', 'Energy_Core', 'Grip_AntiSlip', 'LED_Dim', 'LED_Electric_Blue', 'LED_Side_Throttle', 'Satin_Black_Metal']);
  assert.equal(json.meshes.length, 10);
  // 60 990 triangles, as exported from Blender
  const tris = json.meshes.reduce((n: number, m: { primitives: { indices: number }[] }) => n + m.primitives.reduce((k, p) => k + json.accessors[p.indices].count / 3, 0), 0);
  assert.equal(tris, 60990);
  // Nothing that needs a download or a WebAssembly decoder
  assert.ok(!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression') && !(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'));
  assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'geometry inside the file');
});
test('pilote : le personnage TENZA du créateur est intégré, lisible sans réseau ni WebAssembly, articulé', () => {
  const glb = gunzipSync(Buffer.from(pilotData, 'base64'));
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  // perso_01_modele.py's meshes and materials
  const meshes = json.meshes.map((m: { name: string }) => m.name.replace(/_Mesh$/, '')).sort();
  assert.deepEqual(meshes, ['Baskets', 'Cheveux', 'Mains', 'Oreilles', 'Panneau_Poitrine', 'Pantalon', 'Pantalon_Details', 'Tete', 'Tshirt', 'Veste', 'Veste_Details', 'Veste_Neon', 'Visiere_Monture', 'Visiere_Verre']);
  const mats = json.materials.map((m: { name: string }) => m.name);
  for (const m of ['Veste_Tech_Noire', 'Neon_Cyan', 'Tshirt_Noir', 'Panneau_Poitrine_Blanc', 'Logo_TENZA_Vert', 'Visiere_Verre_Cyan', 'Pantalon_Tech_Gris', 'Genouilleres_Noir_Rigide', 'Gants_Noirs', 'Baskets_Blanc', 'Peau_Visage', 'Cheveux_Boucles']) assert.ok(mats.includes(m), m);
  // one skin on the game's 12 joints, carrying the designer's weights
  const nodes = json.nodes.map((n: { name: string }) => n.name);
  const joints = ['Torso', 'Head', 'UpperArm_R', 'UpperArm_L', 'Forearm_R', 'Forearm_L', 'Thigh_R', 'Thigh_L', 'Shin_R', 'Shin_L', 'Foot_R', 'Foot_L'];
  for (const j of joints) assert.ok(nodes.includes(j), j);
  assert.ok(json.skins.every((k: { joints: number[] }) => k.joints.length === 12));
  assert.ok(json.meshes.every((m: { primitives: { attributes: Record<string, number> }[] }) => m.primitives.every((p) => 'JOINTS_0' in p.attributes && 'WEIGHTS_0' in p.attributes)));
  // every triangle of the model kept
  const tris = json.meshes.reduce((n: number, m: { primitives: { indices: number }[] }) => n + m.primitives.reduce((k, p) => k + json.accessors[p.indices].count / 3, 0), 0);
  assert.equal(tris, 24058);
  assert.ok(!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression') && !(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'));
  assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'geometry inside the file');
  assert.ok(pilotTemplate, 'the game reads it');
  // 1.80 m, the soles on the ground, facing +z; the game's materials (fewer draw calls)
  const box = new THREE.Box3();
  for (const p of pilotTemplate!.skin) box.union((p.geo.computeBoundingBox(), p.geo.boundingBox!));
  assert.ok(Math.abs(box.max.y - 1.798) < 0.005 && Math.abs(box.min.y) < 0.005, `height ${box.min.y} … ${box.max.y}`);
  // filled out to a sturdier build than the slim model (its jacket was 0.27 m front to back, 0.92 m arms out)
  assert.ok(box.max.z - box.min.z > 0.36 && box.max.x - box.min.x > 1.0, `build ${box.max.x - box.min.x} × ${box.max.z - box.min.z}`);
  assert.ok(pilotTemplate!.skin.length <= 17, `${pilotTemplate!.skin.length} draw calls`);
  assert.ok(pilotTemplate!.forearm.some((p) => p.mat === 'Pilot_Glove') && pilotTemplate!.forearm.some((p) => p.mat === 'Pilot_Jacket'), 'first-person forearm: sleeve and glove');
});
test('visière : 3 raretés (Core, Pulse, Aurora), les modèles du créateur, une seule à la fois', () => {
  const { ACCESSORY_MODELS, VISOR_FILES, toggleAccessoryInList } = accessoriesMod;
  const visors = ACCESSORY_MODELS.filter((a) => a.category === 'visor');
  assert.deepEqual(visors.map((a) => [a.id, a.name, a.price, a.rarity]), [
    [8, 'Visière TENZA Core', 750, 'commun'],
    [9, 'Visière TENZA Pulse', 2500, 'rare'],
    [10, 'Visière TENZA Aurora', 9900, 'legendaire'],
  ]);
  // the designer's files: one each, inside the file, readable without WebAssembly
  const tris: Record<number, number> = { 8: 2064, 9: 2180, 10: 2418 };
  for (const a of visors) {
    const glb = readFileSync(`public/${VISOR_FILES[a.id]}`);
    assert.equal(glb.toString('latin1', 0, 4), 'glTF');
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    const n = json.meshes.reduce((k: number, m: { primitives: { indices: number }[] }) => k + m.primitives.reduce((i, p) => i + json.accessors[p.indices].count / 3, 0), 0);
    assert.equal(n, tris[a.id], `${a.name}: ${n} triangles`);
    assert.ok(!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression') && !(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'));
    assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'textures and geometry inside the file');
    assert.ok(glb.length < 200_000, `${a.name}: ${glb.length} bytes`);
    // only the Legendary has the holographic sweep
    assert.deepEqual((json.animations ?? []).map((x: { name: string }) => x.name), a.id === 10 ? ['Visiere_Scan_Holo'] : []);
  }
  // rarer = better in the rain
  const mods = (ids: number[]) => getGameplayModifiers(base({ equippedAccessoryIds: ids }));
  assert.deepEqual([8, 9, 10].map((id) => mods([id]).rainPenaltyMult), [0.75, 0.6, 0.4]);
  assert.ok(mods([10]).steeringMult > mods([9]).steeringMult && mods([9]).steeringMult > mods([8]).steeringMult);
  // one visor at a time; worn with the helmet and the Quantum shield (other categories)
  assert.deepEqual(toggleAccessoryInList([8], 10), [10]);
  assert.deepEqual(toggleAccessoryInList([0, 6], 9).sort(), [0, 6, 9]);
});
test('gants : 3 raretés (Grip, Pulse, Aurora), skinnés sur les 12 os du jeu, une paire à la fois', () => {
  const { ACCESSORY_MODELS, GLOVE_FILES, toggleAccessoryInList } = accessoriesMod;
  const gloves = ACCESSORY_MODELS.filter((a) => a.category === 'gloves');
  assert.deepEqual(gloves.map((a) => [a.id, a.name, a.price, a.rarity]), [
    [11, 'Gants TENZA Grip', 650, 'commun'],
    [12, 'Gants TENZA Pulse', 2200, 'rare'],
    [13, 'Gants TENZA Aurora', 8900, 'legendaire'],
  ]);
  const tris: Record<number, number> = { 11: 1980, 12: 2540, 13: 2546 };
  const joints = ['Torso', 'Head', 'UpperArm_R', 'UpperArm_L', 'Forearm_R', 'Forearm_L', 'Thigh_R', 'Thigh_L', 'Shin_R', 'Shin_L', 'Foot_R', 'Foot_L'];
  for (const a of gloves) {
    const glb = readFileSync(`public/${GLOVE_FILES[a.id]}`);
    assert.equal(glb.toString('latin1', 0, 4), 'glTF');
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    const n = json.meshes.reduce((k: number, m: { primitives: { indices: number }[] }) => k + m.primitives.reduce((i, p) => i + json.accessors[p.indices].count / 3, 0), 0);
    assert.equal(n, tris[a.id], `${a.name}: ${n} triangles`);
    // on the game's bones (scripts/gants-export.py), like the rider: they bend with its arms
    assert.equal(json.skins.length, 1);
    assert.deepEqual(json.skins[0].joints.map((i: number) => json.nodes[i].name).sort(), [...joints].sort());
    assert.ok(json.meshes.every((m: { primitives: { attributes: Record<string, number> }[] }) => m.primitives.every((p) => 'JOINTS_0' in p.attributes && 'WEIGHTS_0' in p.attributes && 'TEXCOORD_0' in p.attributes)));
    assert.ok(!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression') && !(json.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'));
    assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'textures and geometry inside the file');
    assert.ok(glb.length < 400_000, `${a.name}: ${glb.length} bytes`);
    // only the Legendary has the energy wave (its two shape keys)
    assert.deepEqual((json.animations ?? []).map((x: { name: string }) => x.name), a.id === 13 ? ['Gants_Pulse_Energie'] : []);
    if (a.id === 13) assert.deepEqual(json.meshes[0].extras?.targetNames, ['Onde_Expansion', 'Onde_Descente']);
  }
  // rarer = steadier, and back up faster after a fall
  const mods = (ids: number[]) => getGameplayModifiers(base({ equippedAccessoryIds: ids }));
  assert.deepEqual([11, 12, 13].map((id) => mods([id]).balanceTolerance), [0.1, 0.18, 0.25]);
  assert.deepEqual([11, 12, 13].map((id) => mods([id]).recoveryTimeMult), [1, 0.85, 0.7]);
  // one pair at a time; worn with a visor and a helmet
  assert.deepEqual(toggleAccessoryInList([11], 13), [13]);
  assert.deepEqual(toggleAccessoryInList([0, 10], 12).sort((x, y) => x - y), [0, 10, 12]);
});
test('sac à dos : 3 raretés (Cargo, Pulse, Aurora), skinné sur les 12 os du jeu, un sac à la fois', () => {
  const { ACCESSORY_MODELS, BACKPACK_FILES, toggleAccessoryInList } = accessoriesMod;
  const bags = ACCESSORY_MODELS.filter((a) => a.category === 'backpack' && a.rarity);
  assert.deepEqual(bags.map((a) => [a.id, a.name, a.price, a.rarity]), [
    [14, 'Sac à dos TENZA Cargo', 950, 'commun'],
    [15, 'Sac à dos TENZA Pulse', 3200, 'rare'],
    [16, 'Sac à dos TENZA Aurora', 12500, 'legendaire'],
  ]);
  const tris: Record<number, number> = { 14: 2034, 15: 2591, 16: 2746 };
  const joints = ['Torso', 'Head', 'UpperArm_R', 'UpperArm_L', 'Forearm_R', 'Forearm_L', 'Thigh_R', 'Thigh_L', 'Shin_R', 'Shin_L', 'Foot_R', 'Foot_L'];
  for (const a of bags) {
    const glb = readFileSync(`public/${BACKPACK_FILES[a.id]}`);
    assert.equal(glb.toString('latin1', 0, 4), 'glTF');
    const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    const n = json.meshes.reduce((k: number, m: { primitives: { indices: number }[] }) => k + m.primitives.reduce((i, p) => i + json.accessors[p.indices].count / 3, 0), 0);
    assert.equal(n, tris[a.id], `${a.name}: ${n} triangles`);
    // on the game's bones (scripts/sac-export.py), like the rider
    assert.deepEqual(json.skins[0].joints.map((i: number) => json.nodes[i].name).sort(), [...joints].sort());
    assert.ok(json.meshes.every((m: { primitives: { attributes: Record<string, number> }[] }) => m.primitives.every((p) => 'JOINTS_0' in p.attributes && 'WEIGHTS_0' in p.attributes && 'TEXCOORD_0' in p.attributes)));
    assert.ok(json.buffers.every((b: { uri?: string }) => b.uri === undefined), 'textures and geometry inside the file');
    assert.ok(glb.length < 400_000, `${a.name}: ${glb.length} bytes`);
    // only the Legendary moves: energy wave and thruster flames
    assert.deepEqual((json.animations ?? []).map((x: { name: string }) => x.name), a.id === 16 ? ['Sac_Energie_Aurora'] : []);
    if (a.id === 16) assert.deepEqual(json.meshes[0].extras?.targetNames, ['Onde_Expansion', 'Onde_Descente', 'Flamme_Poussee']);
  }
  // rarer = a bigger spare battery: more range, faster charging (the Aurora's thrusters: +3 % top speed)
  const mods = (ids: number[]) => getGameplayModifiers(base({ equippedAccessoryIds: ids }));
  assert.deepEqual([14, 15, 16].map((id) => mods([id]).batteryDrainMult), [0.95, 0.9, 0.85]);
  assert.deepEqual([14, 15, 16].map((id) => mods([id]).chargeRateMult), [1.1, 1.2, 1.3]);
  // one backpack at a time (the World Cup one too); worn with the visor and the gloves
  assert.deepEqual(toggleAccessoryInList([2], 16), [16]);
  assert.deepEqual(toggleAccessoryInList([14], 15), [15]);
  assert.deepEqual(toggleAccessoryInList([10, 13], 14).sort((x, y) => x - y), [10, 13, 14]);
});
{
  type Joint = { thigh: Group; knee: Group; foot: Group };
  const motion = (mounted: boolean, dt: number, crouch = 0) => ({ dt, mounted, crouch, pitch: 0, sway: 0, airborne: false, phase: 0, walking: false, bob: 0 });
  const at = (rig: InstanceType<typeof PilotRig>, o: Object3D) => {
    rig.group.updateMatrixWorld(true);
    return rig.group.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
  };
  const near = (v: Vector3, x: number, y: number, z: number, tol: number, what: string) =>
    assert.ok(v.distanceTo(new THREE.Vector3(x, y, z)) < tol, `${what}: ${v.toArray().map((n) => n.toFixed(3))} vs ${[x, y, z]}`);
  test('pilote sur la planche : la posture des rendus (de profil, pieds écartés sur les patins, genoux fléchis)', () => {
    const rig = new PilotRig(pilotTemplate!, false);
    rig.pose(motion(true, 1));
    // turned a quarter: side-on, the left foot towards the nose
    assert.ok(Math.abs(rig.group.rotation.y - Math.PI / 2) < 1e-9);
    const legs = (rig as unknown as { legs: Joint[] }).legs;
    legs.forEach((l, i) => {
      const side = i ? 1 : -1;
      // hips, knees and ankles where tenza_ride.blend puts them (glTF axes)
      near(at(rig, l.thigh), side * 0.11, 0.765, 0, 0.005, 'hip');
      near(at(rig, l.knee), side * 0.2928, 0.4021, 0.1563, 0.01, 'knee');
      near(at(rig, l.foot), side * 0.45, 0.09, -0.06, 0.005, 'ankle');
      // feet flat, square with the rider
      const q = l.foot.getWorldQuaternion(new THREE.Quaternion()).premultiply(rig.group.quaternion.clone().invert());
      assert.ok(q.angleTo(new THREE.Quaternion()) < 1e-6, 'flat foot');
    });
    // each sneaker on its foot (the skin follows the bones), the soles on the deck
    const soles = rig.group.children.filter((o) => (o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).geometry === pilotTemplate!.skin.find((p) => p.mat === 'Pilot_Sole')!.geo) as SkinnedMesh[];
    assert.equal(soles.length, 1);
    for (const side of [-1, 1]) {
      const b = new THREE.Box3();
      const v = new THREE.Vector3();
      const m = soles[0];
      for (let i = 0; i < m.geometry.getAttribute('position').count; i++) {
        m.getVertexPosition(i, v);
        if (Math.sign(v.x) === side) b.expandByPoint(rig.group.worldToLocal(v.applyMatrix4(m.matrixWorld)));
      }
      const c = b.getCenter(v);
      assert.ok(Math.abs(c.x - side * 0.45) < 0.04 && b.min.y > -0.01 && b.min.y < 0.03, `sole under its ankle, on the deck (${c.x.toFixed(3)}, ${b.min.y.toFixed(3)})`);
    }
    // at speed the rider gets lower, feet still planted on the pads
    const knee0 = at(rig, legs[0].knee).y;
    rig.pose(motion(true, 1, 1));
    near(at(rig, legs[0].foot), -0.45, 0.09, -0.06, 0.005, 'planted ankle');
    assert.ok(at(rig, legs[0].thigh).y < 0.72 && at(rig, legs[0].knee).y < knee0, 'hips and knees lower');
  });
  test('pilote sur l’e-skate : les pieds suivent le plateau qui penche et rebondit (semelles à plat dessus)', () => {
    for (const regular of [false, true]) {
      const rig = new PilotRig(pilotTemplate!, false);
      const deck = { roll: 0.22, lift: 0.01 };
      rig.pose({ ...motion(true, 1), regular, deck });
      rig.group.updateMatrixWorld(true);
      const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deck.roll);
      const pivot = new THREE.Vector3(0, -0.07, 0);
      const legs = (rig as unknown as { legs: Joint[] }).legs;
      legs.forEach((l, i) => {
        // the ankle where the deck takes it (rotated about the board's length, lifted by the springs)
        const flat = new THREE.Vector3((i ? 1 : -1) * 0.45, 0.09, -0.06).applyAxisAngle(new THREE.Vector3(0, 1, 0), rig.group.rotation.y);
        const want = flat.sub(pivot).applyQuaternion(tilt).add(pivot);
        want.y += deck.lift;
        const got = l.foot.getWorldPosition(new THREE.Vector3());
        assert.ok(got.distanceTo(want) < 0.006, `ankle on the tilted deck: ${got.toArray().map((n) => n.toFixed(3))} vs ${want.toArray().map((n) => n.toFixed(3))}`);
        // the foot tilted as the deck
        const q = l.foot.getWorldQuaternion(new THREE.Quaternion());
        const wantQ = tilt.clone().multiply(rig.group.quaternion);
        assert.ok(q.angleTo(wantQ) < 1e-3, `foot as the deck (${q.angleTo(wantQ).toFixed(4)})`);
      });
      // the soles flat on the tilted deck (its top 0.07 above the pivot, lifted)
      const sole = rig.group.children.find((o) => (o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).geometry === pilotTemplate!.skin.find((p) => p.mat === 'Pilot_Sole')!.geo) as SkinnedMesh;
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(tilt);
      const top = new THREE.Vector3(0, 0.07, 0).applyQuaternion(tilt).add(pivot);
      top.y += deck.lift;
      let lo = Infinity;
      const v = new THREE.Vector3();
      for (let i = 0; i < sole.geometry.getAttribute('position').count; i++) {
        sole.getVertexPosition(i, v);
        lo = Math.min(lo, v.applyMatrix4(sole.matrixWorld).sub(top).dot(n));
      }
      assert.ok(lo > -0.01 && lo < 0.03, `soles on the deck (${lo.toFixed(3)})`);
      // off the e-skate: the feet flat again
      rig.pose({ ...motion(true, 1), regular });
      const q = legs[0].foot.getWorldQuaternion(new THREE.Quaternion());
      assert.ok(q.angleTo(rig.group.quaternion) < 1e-6, 'flat again');
    }
  });
  test('pilote : en descendant, il se tourne vers l’avant, puis marche les pieds sous les hanches', () => {
    const rig = new PilotRig(pilotTemplate!, false);
    rig.pose(motion(true, 1));
    rig.pose(motion(false, 0.2));
    const mid = rig.group.rotation.y;
    assert.ok(mid > 0.2 && mid < Math.PI / 2 - 0.2, `turning (${mid})`);
    rig.pose(motion(false, 0.2));
    assert.equal(rig.group.rotation.y, 0);
    const legs = (rig as unknown as { legs: Joint[] }).legs;
    legs.forEach((l, i) => near(at(rig, l.foot), (i ? 1 : -1) * 0.135, 0.09, 0, 0.005, 'standing ankle'));
  });
}
test('changer de planche ne recharge pas gratuitement (batterie par planche)', () => {
  let s = ok(rules.buyHoverboard(base({ money: 1000 }), 1));
  s = { ...s, currentBatteryKm: 5 };
  s = rules.equipHoverboard(s, 0);
  s = rules.equipHoverboard(s, 1);
  assert.equal(s.currentBatteryKm, 5);
});
test('changer de hoverboard : seulement une fois descendu de la planche', () => {
  const riding = ok(rules.buyHoverboard(base({ money: 1000, isMounted: true }), 1, false));
  assert.equal(riding.equippedHoverboardId, 0, 'bought while riding: not equipped');
  assert.ok(riding.ownedHoverboardIds.includes(1));
  const refused = rules.switchHoverboard(riding, 1);
  assert.ok('reason' in refused && refused.reason === 'mounted');
  const onFoot = ok(rules.switchHoverboard({ ...riding, isMounted: false }, 1));
  assert.equal(onFoot.equippedHoverboardId, 1);
  const notOwned = rules.switchHoverboard({ ...riding, isMounted: false }, 5);
  assert.ok('reason' in notOwned);
});
test('impossible de vendre la planche équipée', () => {
  const s = ok(rules.buyHoverboard(base({ money: 1000 }), 1));
  const r = rules.sellHoverboard(s, 1);
  assert.ok('reason' in r && r.reason === 'equipped');
});
test('autopilote Pro offert sur la planche de départ (nouvelle partie et ancienne sauvegarde)', () => {
  assert.equal(createDefaultGameState().autopilotModules?.[0], 'pro');
  const old = sanitizeGameState({ ...base(), autopilotModules: {} });
  assert.equal(old.autopilotModules?.[0], 'pro');
  assert.equal(getAutopilotModule({}, 0), 'pro');
  // other boards: no module without an insurance
  const s = ok(rules.buyHoverboard(base({ money: 1000 }), 1));
  assert.equal(getAutopilotModule(s.autopilotModules, 1), undefined);
  assert.equal(getAutopilotModule(s.autopilotModules, 1, null), undefined);
});
test('autopilote inclus dans les assurances (Eco → Basic, Confort → Advanced, Elite → Pro), plus vendu à part', () => {
  assert.equal(getAutopilotModule({}, 1, 'basic'), 'basic');
  assert.equal(getAutopilotModule({}, 5, 'confort'), 'advanced');
  assert.equal(getAutopilotModule({}, 9, 'elite'), 'pro');
  assert.equal(INSURANCE_PLANS.basic.autopilot, 'basic');
  assert.equal(INSURANCE_PLANS.confort.autopilot, 'advanced');
  assert.equal(INSURANCE_PLANS.elite.autopilot, 'pro');
  // starter board: Pro whatever the insurance
  assert.equal(getAutopilotModule({}, 0, 'basic'), 'pro');
  // a module bought before stays, the better one counts
  assert.equal(getAutopilotModule({ 3: 'advanced' }, 3, 'basic'), 'advanced');
  assert.equal(getAutopilotModule({ 3: 'advanced' }, 3, 'elite'), 'pro');
  assert.equal(getAutopilotModule({ 3: 'advanced' }, 3, null), 'advanced');
  assert.equal('buyAutopilot' in rules, false);
});
test('revente Ultimate : bonus distance plafonné (pas d’argent infini)', () => {
  const id = 12;
  const s = base({ ownedHoverboardIds: [0, id], hoverboardOdometers: { [id]: 1e6 } });
  assert.ok(rules.getSellPrice(s, id) <= Math.floor(getHoverboard(id).price * 1.1));
});

test('régulateur : +1 / −1 km/h exactement, dans les limites de la planche', () => {
  const max = Math.round(rules.rideTopSpeedKmh(base()));
  let s = base({ isCruiseControlOn: true, cruiseSpeedKmh: 7 });
  s = rules.stepCruiseSpeed(s, 1);
  assert.equal(s.cruiseSpeedKmh, 8);
  s = rules.stepCruiseSpeed(rules.stepCruiseSpeed(s, -1), -1);
  assert.equal(s.cruiseSpeedKmh, 6);
  for (let i = 0; i < 50; i++) s = rules.stepCruiseSpeed(s, 1);
  assert.equal(s.cruiseSpeedKmh, max);
  for (let i = 0; i < 50; i++) s = rules.stepCruiseSpeed(s, -1);
  assert.equal(s.cruiseSpeedKmh, 3);
  const off = base({ isCruiseControlOn: false, isAutopilotOn: false, cruiseSpeedKmh: 20 });
  assert.equal(rules.stepCruiseSpeed(off, 1).cruiseSpeedKmh, 20);
});
test('régulateur : jusqu’à la vitesse max réelle de la planche (toute la vitesse en SPORT seulement)', () => {
  const fast = base({ ownedHoverboardIds: [0, 8], equippedHoverboardId: 8, isCruiseControlOn: true, cruiseSpeedKmh: 30 });
  const total = getEffectiveStats(fast).totalMaxSpeed;
  for (const [mode, mult] of [['sport', 1], ['standard', 0.85], ['eco', 0.7]] as const) {
    let s = { ...fast, drivingMode: mode };
    for (let i = 0; i < 400; i++) s = rules.stepCruiseSpeed(s, 1);
    assert.equal(s.cruiseSpeedKmh, Math.round(total * mult), mode);
    assert.equal(Math.round(rules.rideTopSpeedKmh(s)), Math.round(total * mult));
  }
});
test('vitesse maximale : en SPORT seulement, pour chaque planche, même avec l’overdrive', () => {
  for (const { id } of ALL_BOARDS) {
    const s = base({ ownedHoverboardIds: [0, id], equippedHoverboardId: id });
    const total = getEffectiveStats(s).totalMaxSpeed;
    const top = (drivingMode: 'eco' | 'standard' | 'sport') => rules.rideTopSpeedKmh({ ...s, drivingMode });
    assert.ok(Math.abs(top('sport') - total) < 1e-6, `${id} sport`);
    assert.ok(top('eco') < top('standard') && top('standard') < total, `${id}`);
    for (const m of ['eco', 'standard'] as const) {
      const od = statsMod.overdriveTopSpeed(top(m), total, 1.55, m);
      assert.ok(od > top(m) && od < total, `${id} ${m} overdrive ${od} / ${total}`);
    }
    assert.ok(statsMod.overdriveTopSpeed(total, total, 1.35, 'sport') > total);
  }
  // les accélérations de chaque mode restent celles d'avant (1 ; +67 % ; −45 %)
  const a = (m: 'eco' | 'standard' | 'sport') => statsMod.DRIVE_MODES[m].accelMult * statsMod.DRIVE_MODES[m].topSpeedMult;
  assert.ok(Math.abs(a('standard') - 1) < 0.01 && Math.abs(a('sport') - 1.6675) < 0.01 && Math.abs(a('eco') - 0.5525) < 0.01);
});
test('autopilote : +1 / −1 règlent la consigne de la route en cours (ville / autoroute)', () => {
  let s = ok(rules.buyHoverboard(base({ money: 1e6 }), 8));
  s = { ...s, isAutopilotOn: true, cruiseSpeedKmh: 40, autopilotHighwayKmh: 110, autopilotModules: { 8: 'pro' } };
  s = rules.stepCruiseSpeed(s, 1, false);
  assert.equal(s.cruiseSpeedKmh, 41);
  assert.equal(s.autopilotHighwayKmh, 110);
  s = rules.stepCruiseSpeed(rules.stepCruiseSpeed(s, -1, true), -1, true);
  assert.equal(s.autopilotHighwayKmh, 108);
  assert.equal(s.cruiseSpeedKmh, 41);
  // Above the posted limits if the rider wants, up to the board's top speed
  const top = Math.round(rules.rideTopSpeedKmh(s));
  for (let i = 0; i < 400; i++) s = rules.stepCruiseSpeed(s, 1, false);
  assert.equal(s.cruiseSpeedKmh, top, 'town: board top speed');
  assert.ok(top > 50, `faster than the town limit (${top})`);
  for (let i = 0; i < 400; i++) s = rules.stepCruiseSpeed(s, 1, true);
  assert.equal(s.autopilotHighwayKmh, top, 'highway: board top speed');
  assert.equal(rules.autopilotSpeedRange(s).hwMax, top);
});

console.log('Recharge');
test('recharge facturée une seule fois, au prix estimé exact, arrêt à 100 %', () => {
  for (const kw of [22, 150, 350]) {
    const st = base({ money: 500, currentBatteryKm: 5, isNearServiceStation: true, currentStationId: 'STATION-NEO-01', isBoardPowered: false });
    const estimate = rules.chargeCostEstimate(st, kw);
    let s = rules.startCharging(st, kw);
    assert.equal(s.isCharging, true);
    for (let i = 0; i < 20000 && s.isCharging; i++) s = rules.chargingStep(s, 0.25);
    assert.equal(s.isCharging, false);
    const max = getEffectiveStats(s).totalMaxAutonomy;
    assert.ok(Math.abs(s.currentBatteryKm - max) < 1e-3);
    // Billed = the estimate shown by the terminal, to the cent
    assert.ok(Math.abs(500 - s.money - estimate) <= 0.0051, `${kw} kW: billed ${(500 - s.money).toFixed(4)} vs estimate ${estimate.toFixed(4)}`);
    assert.equal(Math.round(s.money * 100) / 100, s.money, 'balance rounded to the cent');
    assert.equal(s.isBoardPowered, false, 'stays off after charging (F to switch it on)');
  }
});
test('recharge : il faut éteindre le hoverboard avant de le brancher', () => {
  const on = base({ money: 500, currentBatteryKm: 5, isNearServiceStation: true, currentStationId: 'STATION-NEO-01', isBoardPowered: true });
  assert.equal(rules.startCharging(on, 150).isCharging, false);
  let s = rules.startCharging({ ...on, isBoardPowered: false }, 150);
  assert.equal(s.isCharging, true);
  s = rules.chargingStep(s, 1);
  // Switched back on while plugged in: charging stops
  s = rules.chargingStep({ ...s, isBoardPowered: true }, 1);
  assert.equal(s.isCharging, false);
});
test('recharge refusée hors station', () => {
  const s = rules.startCharging(base({ currentBatteryKm: 5, isNearServiceStation: false, isBoardPowered: false }), 150);
  assert.equal(s.isCharging, false);
});
test('recharge interrompue si fonds insuffisants', () => {
  let s = rules.startCharging(base({ money: 0.001, currentBatteryKm: 1, isNearServiceStation: true, currentStationId: 'STATION-NEO-01', isBoardPowered: false }), 150);
  assert.equal(s.isCharging, true);
  s = rules.chargingStep(s, 5);
  assert.equal(s.isCharging, false);
});

console.log('Assurances');
test('Elite Ultra : -45 % sur tous les achats, recharge gratuite, modules chargeurs payants', () => {
  const none = base({ subscriptionTier: null });
  const elite = base({ subscriptionTier: 'elite' });
  for (const [cat, price] of [['hoverboard', 1200], ['accessory', 300], ['upgrade', 500], ['autopilot', 800], ['customization', 150], ['charger', 250], ['other', 99]] as const) {
    const p0 = rules.priceTtc(none, cat, price, 3);
    const p1 = rules.priceTtc(elite, cat, price, 3);
    assert.ok(Math.abs(p1 - p0 * 0.55) < 0.02, `${cat}: ${p1} vs ${p0} × 0.55`);
  }
  assert.equal(getDiscountedItemPrice('ev_charging', 0.45, 'elite'), 0, 'charging stays free');
  assert.ok(Math.abs(getDiscountedItemPrice('ev_charging', 0.45, 'confort') - 0.09) < 1e-6, 'Confort: -80 % on charging');
  assert.ok(Math.abs(getDiscountedItemPrice('accessory', 100, 'basic') - 95) < 1e-6, 'Eco Basic stays at -5 %');
  // Charging billed with the insurance price, still equal to the estimate
  const st = base({ subscriptionTier: 'confort', money: 500, currentBatteryKm: 5, isNearServiceStation: true, currentStationId: 'STATION-NEO-01', isBoardPowered: false });
  const est = rules.chargeCostEstimate(st, 150);
  let s = rules.startCharging(st, 150);
  for (let i = 0; i < 20000 && s.isCharging; i++) s = rules.chargingStep(s, 0.25);
  assert.ok(Math.abs(500 - s.money - est) <= 0.0051);
});

console.log('Défis & bonus');
test('premier lancement : pas de bonus, compteurs initialisés', () => {
  const s = rules.applyDailyReset(base({ money: 250 }), '2026-01-01', true);
  assert.equal(s.money, 250);
  assert.equal(s.lastLoginDate, '2026-01-01');
});
test('nouveau jour : seulement de l’argent (+200 $) et de nouveaux défis ; batterie et overdrive inchangés', () => {
  const prev = base({ money: 250, lastLoginDate: '2026-01-01', currentBatteryKm: 3.5, overdriveEnergy: 12 });
  const s = rules.applyDailyReset(prev, '2026-01-02');
  assert.equal(s.money, 250 + rules.DAILY_REWARD);
  assert.ok(s.dynamicChallenges.length > 0);
  assert.equal(s.currentBatteryKm, prev.currentBatteryKm, 'battery not refilled');
  assert.equal(s.overdriveEnergy, 12, 'overdrive not refilled');
});
test('récompense de défi jamais versée deux fois', () => {
  let s = rules.applyDailyReset(base({ money: 0 }), '2026-01-02');
  const ch = s.dynamicChallenges[0];
  // Complete every kind of counter
  s = { ...s, dailyMaxSpeedKmh: 999, totalOdometerKm: 999, collectiblesFound: 999, dailyBestNoFallKm: 999, dailyOverdriveCount: 999 };
  const once = rules.claimChallenge(s, ch.id);
  const twice = rules.claimChallenge(once, ch.id);
  assert.ok(once.money > s.money);
  assert.equal(twice.money, once.money);
});

console.log('Dégâts');
test('choc violent plafonné à 30 % par pièce', () => {
  const s = rules.applyImpact(base({ equippedHoverboardId: 3, ownedHoverboardIds: [0, 3] }), 300, 'building', true);
  const p = s.hoverboardConditions?.[3] ?? s.partsCondition!;
  assert.ok(p.thruster >= 70 - 1e-9, `thruster ${p.thruster}`);
});
test('les 3 dernières planches : 300 / 310 / 320 km/h ; Infinity et Hyperion destructibles (400 / 450 km)', () => {
  assert.equal(getHoverboard(11).maxSpeedKmh, 300);
  for (const [id, kmh, km] of [[12, 310, 400], [13, 320, 450]] as const) {
    const b = getHoverboard(id);
    assert.equal(b.maxSpeedKmh, kmh);
    assert.equal(b.autonomyKm, km);
    // as ridden: exactly these figures (the ultimate look brings no bonus)
    const eff = getEffectiveStats(base({ ownedHoverboardIds: [0, id], equippedHoverboardId: id }));
    assert.equal(Math.round(eff.totalMaxSpeed), kmh);
    assert.equal(Math.round(eff.totalMaxAutonomy), km);
    assert.ok(!b.isIndestructible, `${id}: destructible`);
    const s = rules.applyImpact(base({ equippedHoverboardId: id, ownedHoverboardIds: [0, id] }), 300, 'building', true);
    const p = s.hoverboardConditions?.[id] ?? s.partsCondition!;
    assert.ok(p.thruster < 100, `${id}: damaged by a crash (thruster ${p.thruster})`);
  }
  // no board is indestructible any more
  assert.ok(HOVERBOARD_MODELS.every((b) => !b.isIndestructible));
});

test('autoroute A1 de 15 km ; une position sauvée hors du monde (l’ancien anneau) revient au départ, les autres sont gardées', () => {
  assert.ok(HIGHWAY_LENGTH - hwData.HW_KM0 >= 15000 && HIGHWAY_LENGTH - hwData.HW_KM0 < 16000, `length ${HIGHWAY_LENGTH}`);
  const def = sanitizeGameState(base()).playerPosition;
  // A save on the former ring road (1300 m out) or between it and the city: back to the default place, the waypoint dropped
  for (const p of [{ x: 1309.6, z: 600 }, { x: -1300, z: -40 }, { x: -7, z: 900 }, { x: 300, z: -1250 }]) {
    const old = sanitizeGameState({ ...base(), playerPosition: { ...p, y: 0 }, pinnedWaypoint: { x: p.x, z: p.z } });
    assert.deepEqual([old.playerPosition.x, old.playerPosition.z], [def.x, def.z], JSON.stringify(p));
    assert.equal(old.pinnedWaypoint, null);
  }
  // Town, the access road, the highway, a rest area, Les Érables: kept
  const rest = hwData.restPoint(hwData.REST_AREAS[0], 10, 50);
  for (const p of [{ x: 100, z: 200 }, { x: 800, z: 7 }, getHighwayPointAtS(7000, 8.7), getHighwayPointAtS(12000, -4.3), { x: rest.x, z: rest.z }, erData.erWorld(60, 50)]) {
    const st = sanitizeGameState({ ...base(), playerPosition: { ...p, y: 0 }, pinnedWaypoint: { x: p.x, z: p.z } });
    assert.deepEqual([st.playerPosition.x, st.playerPosition.z], [p.x, p.z]);
    assert.ok(st.pinnedWaypoint);
  }
});
console.log('Assurance');
test('prix des assurances +20 % (Eco 20,39 $, Confort 44,39 $, Elite 190,79 $ HT)', () => {
  assert.equal(INSURANCE_PLANS.basic.cost, 20.39);
  assert.equal(INSURANCE_PLANS.confort.cost, 44.39);
  assert.equal(INSURANCE_PLANS.elite.cost, 190.79);
  for (const plan of Object.values(INSURANCE_PLANS)) {
    assert.ok(Math.abs(plan.totalCostTtc - plan.cost * 1.1856) < 0.011, `${plan.id}: TTC ${plan.totalCostTtc}`);
    assert.ok(plan.features.some((f) => f.includes(`Autopilote ${plan.autopilot.toUpperCase()} inclus`)), `${plan.id}: autopilot listed`);
  }
});
test('hors ligne : rien avant 7 jours, puis un prélèvement 15 % moins cher par tranche de 7 jours', () => {
  const day = 24 * 3600 * 1000;
  for (const tier of ['basic', 'confort', 'elite'] as const) {
    const plan = INSURANCE_PLANS[tier];
    const away = (days: number, money = 5000) => processOfflineSubscriptionCheck(base({ money, subscriptionTier: tier, lastActiveTimestamp: Date.now() - days * day }));
    assert.equal(away(OFFLINE_CYCLE_DAYS - 0.1).money, 5000, `${tier}: nothing before 7 days`);
    const one = away(8);
    const charge = 5000 - one.money;
    assert.ok(charge > 0 && Math.abs(charge - plan.totalCostTtc * 0.85) < 0.02, `${tier}: one charge, 15 % off (${charge} vs ${plan.totalCostTtc})`);
    assert.equal(one.subscriptionTier, tier);
    assert.equal(one.subscriptionPaymentHistory?.[0]?.status, 'renewed');
    assert.ok(Math.abs(5000 - away(15).money - 2 * charge) < 0.01, `${tier}: two charges after 15 days`);
    // not enough money: the insurance ends
    const broke = away(8, 1);
    assert.equal(broke.subscriptionTier, null);
    assert.equal(broke.money, 1);
  }
  // no insurance or a paused one: nothing taken
  assert.equal(processOfflineSubscriptionCheck(base({ money: 100, subscriptionTier: null, lastActiveTimestamp: Date.now() - 30 * day })).money, 100);
  assert.equal(processOfflineSubscriptionCheck(base({ money: 100, subscriptionTier: 'basic', subscriptionDeactivated: true, lastActiveTimestamp: Date.now() - 30 * day })).money, 100);
});
test('prélèvement automatique toutes les 30 min de jeu (Eco, Confort, Elite), préavis 5 min avant', () => {
  for (const tier of ['basic', 'confort', 'elite'] as const) {
    const plan = INSURANCE_PLANS[tier];
    let s = base({ money: 1000, subscriptionTier: tier });
    // The first minute starts the cycle: payment 30 minutes later
    let noticeAt = -1;
    for (let i = 1; i <= 30; i++) {
      s = processSubscriptionPlayTimeTick(s, 60);
      if (noticeAt < 0 && s.subscriptionNoticeToast?.includes('PRÉAVIS')) noticeAt = i;
    }
    assert.equal(s.money, 1000, `${tier}: nothing before 30 min`);
    assert.ok(noticeAt >= 25 && noticeAt <= 30, `${tier}: notice ~5 min before (minute ${noticeAt})`);
    s = processSubscriptionPlayTimeTick(s, 60);
    assert.ok(Math.abs(s.money - (1000 - plan.totalCostTtc)) < 0.01, `${tier}: one payment at 30 min (money ${s.money})`);
    assert.equal(s.subscriptionPaymentHistory?.[0]?.status, 'renewed');
    for (let i = 0; i < 30; i++) s = processSubscriptionPlayTimeTick(s, 60);
    assert.ok(Math.abs(s.money - (1000 - 2 * plan.totalCostTtc)) < 0.01, `${tier}: second payment 30 min later (money ${s.money})`);
  }
  // A due date left from the old 2-hour cycle is brought back to 30 minutes at most
  let old = base({ money: 1000, subscriptionTier: 'basic', subscriptionPlayTimeMinutes: 10, subscriptionNextPaymentTimeMin: 120 });
  old = processSubscriptionPlayTimeTick(old, 60);
  assert.ok((old.subscriptionNextPaymentTimeMin ?? 0) <= 11 + 30 + 1e-6, `next ${old.subscriptionNextPaymentTimeMin}`);
});
test('défaut de paiement : résiliation, retour à la planche de départ, batterie conservée', () => {
  let s = ok(rules.buyHoverboard(base({ money: 5000 }), 3));
  s = { ...s, money: 1, subscriptionTier: 'basic', currentBatteryKm: 50 };
  const tick = { x: 0, y: 0, z: 0, heading: 0, speedKmh: 0, distanceKm: 0, batteryUsedKm: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, moneyEarned: 0, overdriveEnergy: 100, overdriveActive: false, overdriveActivations: 0, maxSpeedKmh: 0, playSeconds: 60, hour: 9, throttlePercent: 0, physicsDebug: s.physicsDebug! };
  for (let i = 0; i < 125 && s.subscriptionTier; i++) s = rules.applySimTick(s, tick);
  assert.equal(s.subscriptionTier, null);
  assert.equal(s.equippedHoverboardId, 0);
  assert.equal(s.hoverboardBatteries?.[3], 50);
});

console.log('Comptes');
test('mot de passe haché (jamais en clair) et vérification', () => {
  const acc = accounts.createAccount('Pilote1', 'secret123');
  assert.ok(!JSON.stringify(acc).includes('secret123'));
  assert.ok(accounts.verifyPassword(acc, 'secret123'));
  assert.ok(!accounts.verifyPassword(acc, 'wrong'));
});

// --- Credit -----------------------------------------------------------------
const loans = await import('../src/systems/Loans');
console.log('Crédit');

test('crédit : 5 000 $ au départ, un à la fois, 5 % de frais, dû sous 2 jours de jeu', () => {
  let s = base({ money: 100, totalPlayTimeSec: 1000 });
  assert.equal(loans.loanLimit(s), 5000);
  assert.deepEqual(loans.canBorrow(s, 10000), { ok: false, reason: 'amount' });
  assert.deepEqual(loans.canBorrow(s, 4000), { ok: false, reason: 'amount' });
  s = rules.borrow(s, 5000);
  assert.equal(s.money, 5100);
  assert.equal(loans.loanDue(s.loan!), 5250);
  assert.equal(s.loan!.dueAtSec, 1000 + 2 * 1200, '2 game days = 40 min of play');
  assert.deepEqual(loans.canBorrow(s, 5000), { ok: false, reason: 'active' });
  assert.equal(rules.borrow(s, 5000), s, 'no second loan');
});

test('crédit remboursé à temps (à la main ou à l’échéance) : le plafond monte de 10 000 $ jusqu’à 55 000 $', () => {
  let s = rules.borrow(base({ money: 1000, totalPlayTimeSec: 0 }), 5000);
  s = ok(rules.payBackLoan(s));
  assert.equal(s.money, 750);
  assert.equal(s.loan, null);
  assert.equal(loans.loanLimit(s), 15000);
  assert.ok(loans.canBorrow(s, 15000).ok, 'borrow again, more');
  // Due time with the money there: taken automatically, counts as on time
  s = rules.borrow({ ...s, money: 20000 }, 15000);
  s = rules.applyLoanTick({ ...s, totalPlayTimeSec: s.loan!.dueAtSec });
  assert.equal(s.loan, null);
  assert.equal(s.money, 35000 - 15750);
  assert.equal(loans.loanLimit(s), 25000);
  assert.equal(s.loanHistory![0].outcome, 'auto');
  for (let i = 0; i < 6; i++) s = ok(rules.payBackLoan(rules.borrow({ ...s, money: 100000 }, loans.loanLimit(s))));
  assert.equal(loans.loanLimit(s), 55000, 'capped');
  // Not enough money: no repayment by hand
  const poor = rules.borrow(base({ money: 0 }), 5000);
  assert.ok('reason' in rules.payBackLoan({ ...poor, money: 5000 }));
});

test('crédit non remboursé : achats faits avec repris (planche montée comprise), argent non dépensé saisi, 2 jours sans crédit', () => {
  const boardId = [1, 2, 3, 4, 5].find((id) => getHoverboard(id).price > 0 && getHoverboard(id).price < 12000)!;
  let s = base({ money: 200, totalPlayTimeSec: 0, loanLimit: 25000 });
  s = rules.borrow(s, 25000);
  const before = s;
  s = ok(rules.shopPurchase(before, rules.buyHoverboard(before, boardId)));
  assert.equal(s.equippedHoverboardId, boardId);
  assert.equal(s.loan!.purchases.length, 1);
  assert.equal(s.loan!.purchases[0].kind, 'hoverboard');
  const boardCost = s.loan!.purchases[0].cost;
  assert.ok(boardCost > 0);
  // An upgrade bought with it too
  const b2 = s;
  s = ok(rules.shopPurchase(b2, { ok: true, state: { ...b2, money: b2.money - 1000, boardUpgrades: { ...(b2.boardUpgrades || {}), [boardId]: { gyroAntiFall: true } } } }));
  assert.equal(s.loan!.purchases.length, 2);
  assert.equal(s.loan!.purchases[1].board, boardId);
  // Riding the new board, spending the rest, then the due time comes
  s = { ...s, isMounted: true, money: 3000, totalPlayTimeSec: s.loan!.dueAtSec + 1 };
  const spent = boardCost + 1000;
  s = rules.applyLoanTick(s);
  assert.equal(s.loan, null);
  assert.ok(!s.ownedHoverboardIds.includes(boardId), 'board taken back');
  assert.equal(s.equippedHoverboardId, 0, 'back on the starter board');
  assert.equal(s.isMounted, false);
  assert.equal(s.boardUpgrades?.[boardId]?.gyroAntiFall, false, 'upgrade taken back');
  const seized = Math.min(3000, 25000 - spent);
  assert.equal(s.money, Math.round((3000 - seized) * 100) / 100);
  assert.equal(s.loanHistory![0].outcome, 'default');
  assert.equal(loans.loanLimit(s), 5000, 'limit back to the start');
  assert.deepEqual(loans.canBorrow(s, 5000), { ok: false, reason: 'banned' });
  assert.ok(loans.canBorrow({ ...s, totalPlayTimeSec: s.totalPlayTimeSec! + 2400 }, 5000).ok, 'after 2 game days');
  assert.ok(s.notifications.some((n) => n.tone === 'danger'));
});

test('crédit : un avertissement avant l’échéance, gardé dans la sauvegarde, sauvegarde abîmée nettoyée', () => {
  let s = rules.borrow(base({ money: 0, totalPlayTimeSec: 0 }), 5000);
  s = rules.applyLoanTick({ ...s, totalPlayTimeSec: s.loan!.dueAtSec - 200 });
  assert.equal(s.loan!.warned, true);
  const n = s.notifications.length;
  s = rules.applyLoanTick({ ...s, totalPlayTimeSec: s.loan!.dueAtSec - 100 });
  assert.equal(s.notifications.length, n, 'warned once');
  const back = sanitizeGameState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.loan, s.loan);
  const bad = sanitizeGameState({ ...JSON.parse(JSON.stringify(s)), loan: { amount: 1e9, purchases: 'x' }, loanLimit: -5, loanHistory: [{ outcome: 'hack' }] });
  assert.equal(bad.loan!.amount, 55000);
  assert.deepEqual(bad.loan!.purchases, []);
  assert.equal(bad.loanLimit, 5000);
  assert.deepEqual(bad.loanHistory, []);
});

test('assurance : résiliable seulement après le 2e prélèvement', () => {
  const initial = { id: 'a', day: 1, dateStr: '', planName: 'Eco', amount: 20, baseAmount: 17, taxAmount: 3, accountName: 'x', periodHours: 0.5, status: 'initial', details: '' };
  let s = base({ money: 1000, subscriptionTier: 'basic', subscriptionPlayTimeMinutes: 0, subscriptionNextPaymentTimeMin: 30, subscriptionPaymentHistory: [initial as never] });
  assert.equal(loans.subscriptionPaymentsMade(s), 1);
  assert.equal(loans.canCancelSubscription(s), false);
  s = processSubscriptionPlayTimeTick(s, 31 * 60);
  assert.equal(s.subscriptionPaymentHistory![0].status, 'renewed');
  assert.equal(loans.subscriptionPaymentsMade(s), 2);
  assert.equal(loans.canCancelSubscription(s), true);
  // Older saves without a subscription record: nothing to wait for
  assert.equal(loans.canCancelSubscription(base({ subscriptionTier: 'elite', subscriptionPaymentHistory: [] })), true);
  assert.equal(loans.canCancelSubscription(base({ subscriptionTier: null })), false);
});

console.log('Limitations de vitesse');

const limits = await import('../src/data/speedLimits');
const world = await import('../src/data/world');
const { speedSignSpots } = await import('../src/game/world/SpeedSignBuilder');
const { getHighwayS } = await import('../src/utils/navigation');

test('vitesses limites : ville 50, route d’accès 70, boucles 50, autoroute 110 à droite et 220 à gauche, aires et Les Érables 30', () => {
  assert.equal(limits.speedLimitAt(-7, 150), 50);
  assert.equal(limits.speedLimitAt(600, 30), 50, 'ring road');
  assert.equal(limits.speedLimitAt(800, 7), 70, 'access road');
  assert.equal(limits.speedLimitAt(1000, 0, 6.6), 70, 'on the bridge over the highway');
  assert.equal(limits.speedLimitAt(1000 - 8.7, 0, 0.3), 110, 'under it, on the highway');
  const loop = hwData.SLIP_ROADS.find((r: { kind: string }) => r.kind === 'loop')!, direct = hwData.SLIP_ROADS.find((r: { kind: string }) => r.kind === 'direct')!;
  assert.equal(limits.speedLimitAt(loop.pts[24].x, loop.pts[24].z), 50, 'a loop of the interchange');
  assert.equal(limits.speedLimitAt(direct.pts[30].x, direct.pts[30].z), 70, 'a direct slip road');
  for (const s of [3000, 9000, 14000]) for (const off of [8.7, -8.7, 4.3, -4.3]) {
    const p = getHighwayPointAtS(s, off);
    assert.equal(limits.speedLimitAt(p.x, p.z), Math.abs(off) > 6 ? 110 : 220, `lane ${off} at ${s}`);
  }
  const end = getHighwayPointAtS(HIGHWAY_LENGTH - 100, 4);
  assert.equal(limits.speedLimitAt(end.x, end.z), 70, 'where the highway ends');
  for (const r of hwData.REST_AREAS) {
    const p = hwData.restPoint(r, 0, 50);
    assert.equal(limits.speedLimitAt(p.x, p.z), 30, r.id);
  }
  const e = erData.erWorld(60, 0);
  assert.equal(limits.speedLimitAt(e.x, e.z), 30, 'Les Érables');
});

test('panneaux : chaque limite a les siens, jamais sur une voie de circulation', () => {
  const spots = speedSignSpots();
  for (const kmh of [50, 70, 110, 30]) assert.ok(spots.some((p) => p.kmh === kmh), `signs for ${kmh}`);
  assert.ok(!spots.some((p) => p.kmh === 130));
  assert.ok(spots.length > 150, `${spots.length} signs`);
  for (const p of spots) {
    // The Quartier des Cèdres: on a pavement, off its streets
    if (resData.insideResidential(p.x, p.z)) {
      assert.ok(!resData.onResStreet(p.x - resData.RES.x, p.z - resData.RES.z), `sign ${p.kmh} on a street of the Quartier des Cèdres`);
      continue;
    }
    if (!world.isOnHighwayZone(p.x, p.z) || Math.max(Math.abs(p.x), Math.abs(p.z)) < 613.5) {
      // Town: on a sidewalk, beside the street (outside the roadway on at least one axis)
      const offX = world.distToRoadAxis(p.x), offZ = world.distToRoadAxis(p.z);
      assert.ok(Math.min(offX, offZ) > world.ROAD_HALF || Math.max(offX, offZ) > world.ROAD_HALF + 0.5, `sign ${p.kmh} on the road at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      continue;
    }
    // Outside the city: never on a paved surface (a carriageway, a slip road, a street of Les Érables)
    if (erData.insideErables(p.x, p.z)) assert.ok(!erData.onStreet(p.x - erData.ERABLES.x, p.z - erData.ERABLES.z), `sign ${p.kmh} on a street of Les Érables`);
    else assert.ok(!hwData.onOuterRoad(p.x, p.z), `sign ${p.kmh} on the road at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }
});

console.log('Météo');

const { WEATHER_PERIOD_MS, nextWeather, scheduledWeather, weatherSlot, msToNextWeather } = await import('../src/utils/weatherSchedule');
test('météo : change au hasard toutes les 30 min, la même pour tous les joueurs d’un monde', () => {
  assert.equal(WEATHER_PERIOD_MS, 30 * 60 * 1000);
  const t0 = Date.UTC(2026, 8, 27, 14, 0, 0);
  assert.equal(weatherSlot(t0 + 29 * 60 * 1000), weatherSlot(t0), 'same slot for 30 min');
  assert.equal(weatherSlot(t0 + 30 * 60 * 1000), weatherSlot(t0) + 1, 'new slot at the half hour');
  assert.equal(msToNextWeather(t0 + 10 * 60 * 1000), 20 * 60 * 1000);
  const count: Record<string, number> = { clear: 0, rain: 0, fog: 0 };
  const start = weatherSlot(t0);
  for (let k = 0; k < 3000; k++) {
    const w = scheduledWeather(start + k, 'world:main');
    // Same draw on every game of the world (and again later: deterministic)
    assert.equal(scheduledWeather(start + k, 'world:main'), w);
    // Always a change from one half hour to the next
    assert.notEqual(scheduledWeather(start + k + 1, 'world:main'), w, `slot ${k}`);
    count[w]++;
  }
  for (const w of ['clear', 'rain', 'fog']) assert.ok(count[w] > 450, `${w}: ${count[w]}`);
  assert.ok(count.clear > count.fog, 'clear more often than fog');
  // Another world has its own sky
  let differ = 0;
  for (let k = 0; k < 200; k++) if (scheduledWeather(start + k, 'world:main') !== scheduledWeather(start + k, 'world:ABCD')) differ++;
  assert.ok(differ > 40, `worlds differ ${differ}/200`);
  // At each change the sky really changes, whatever it shows now
  for (let k = 0; k < 300; k++) {
    for (const cur of ['clear', 'rain', 'fog'] as const) {
      const w = nextWeather(start + k, 'world:main', cur);
      assert.notEqual(w, cur);
      if (cur !== scheduledWeather(start + k, 'world:main')) assert.equal(w, scheduledWeather(start + k, 'world:main'), 'the world draw first');
    }
  }
});
test('neige : possible un jour de jeu sur trois (J3, J6, J9…), jamais les autres ; elle cesse quand ce jour est fini', async () => {
  const W = await import('../src/utils/weatherSchedule');
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 12].map(W.isSnowDay), [false, false, true, false, false, true, true, true]);
  let snowOn3 = 0, changes = 0, blizzards = 0;
  for (let slot = 980000; slot < 980400; slot++) {
    for (const day of [1, 2, 4, 5, 7]) assert.ok(!W.isSnowy(W.nextWeather(slot, 'solo', 'clear', day)), `no snow on day ${day}`);
    assert.ok(!W.isSnowy(W.scheduledWeather(slot, 'solo')));
    const w = W.nextWeather(slot, 'solo', 'clear', 3);
    if (W.isSnowy(w)) snowOn3++;
    if (w === 'blizzard') blizzards++;
    assert.notEqual(W.nextWeather(slot, 'solo', 'snow', 3), 'snow', 'the weather still changes');
    for (const day of [3, 4, 5]) assert.equal(W.nextWeather(slot, 'solo', 'blizzard', day), 'blizzard', 'a blizzard lasts its whole day');
    assert.equal(W.nextWeather(slot, 'world:a', 'rain', 6), W.nextWeather(slot, 'world:a', 'rain', 6), 'the same for everyone in a world');
    changes++;
  }
  assert.ok(snowOn3 > changes * 0.4 && snowOn3 < changes * 0.7, `snow at ${snowOn3} of ${changes} changes on a snow day`);
  assert.ok(blizzards > snowOn3 * 0.15 && blizzards < snowOn3 * 0.45, `a blizzard ${blizzards} times of ${snowOn3} snowfalls`);
  // a new day: snow may start on a snow day, always stops after it
  let dawns = 0;
  for (let day = 3; day <= 300; day += 3) if (W.isSnowy(W.weatherAtDawn(day, 'solo', 'clear') ?? 'clear')) dawns++;
  assert.ok(dawns > 35 && dawns < 75, `snow from the morning on ${dawns} of 100 snow days`);
  for (const day of [1, 2, 4, 7, 10]) {
    assert.equal(W.weatherAtDawn(day, 'solo', 'snow'), 'clear');
    assert.equal(W.weatherAtDawn(day, 'solo', 'blizzard'), null, 'a blizzard does not stop at dawn');
    assert.equal(W.weatherAtDawn(day, 'solo', 'rain'), null);
  }
  assert.equal(W.weatherAtDawn(6, 'solo', 'snow'), null, 'it goes on snowing');
  // kept by the save, shared with the other players
  assert.equal(sanitizeGameState({ ...base(), weather: 'snow' }).weather, 'snow');
  assert.equal(sanitizeGameState({ ...base(), weather: 'blizzard' }).weather, 'blizzard');
  // a blizzard lasts a whole day: 24 game hours from its start (kept in the save), then snow on a snow day, else clear
  assert.equal(W.BLIZZARD_HOURS, 24);
  const since = W.gameHour(3, 15);
  assert.equal(since, 63);
  assert.equal(W.blizzardOver(since, 3, 23.9), false);
  assert.equal(W.blizzardOver(since, 4, 14.9), false);
  assert.equal(W.blizzardOver(since, 4, 15), true);
  assert.equal(W.afterBlizzard(4), 'clear');
  assert.equal(W.afterBlizzard(6), 'snow');
  assert.equal(sanitizeGameState({ ...base(), weather: 'blizzard', blizzardSince: 63 }).blizzardSince, 63);
  assert.equal(sanitizeGameState({ ...base(), blizzardSince: -4 }).blizzardSince, undefined);
  assert.equal(sanitizeGameState({ ...base(), weather: 'hail' }).weather, 'clear');
});

test('klaxons : 45 au catalogue (le TENZA d’origine + 29 sons + 15 vrais klaxons), fichiers présents, réglages sains', () => {
  assert.equal(HORN_MODELS.length, 45);
  assert.equal(new Set(HORN_MODELS.map((h) => h.id)).size, 45);
  assert.equal(HORN_MODELS[0].id, DEFAULT_HORN);
  assert.equal(HORN_MODELS[0].file, null);
  assert.equal(HORN_MODELS[0].price, 0);
  for (const h of HORN_MODELS.slice(1)) {
    assert.ok(h.file && existsSync(`public/${h.file}`), `${h.id}: ${h.file}`);
    assert.ok(h.price >= 40 && h.price <= 200, `${h.id} price`);
    assert.ok(h.start >= 0 && h.end > h.start && h.end - h.start < 11, `${h.id} start / end`);
    assert.ok(h.gain >= 0.3 && h.gain <= 8, `${h.id} gain`);
  }
});

test('klaxon : acheté pour un board, gardé par la sauvegarde, le TENZA toujours là', () => {
  let s = { ...createDefaultGameState(), money: 1000 };
  assert.ok(rules.isCustomizationUnlocked(s, hornKey(DEFAULT_HORN)));
  const vine = HORN_MODELS.find((h) => h.id === 'vine_boom')!;
  assert.ok(!rules.isCustomizationUnlocked(s, hornKey(vine.id)));
  const r = rules.buyCustomization(s, hornKey(vine.id), vine.price, { horn: vine.id });
  assert.ok(r.ok);
  s = (r as { state: typeof s }).state;
  assert.equal(s.money, Math.round((1000 - rules.priceTtc(s, 'customization', vine.price)) * 100) / 100);
  assert.equal(s.boardCustomizations?.[s.equippedHoverboardId]?.horn, 'vine_boom');
  // only for this board
  assert.ok(!rules.isCustomizationUnlocked({ ...s, equippedHoverboardId: 1 }, hornKey(vine.id)));
  // through a save
  const back = sanitizeGameState(JSON.parse(JSON.stringify(s)));
  assert.equal(back.boardCustomizations?.[s.equippedHoverboardId]?.horn, 'vine_boom');
  const bad = sanitizeGameState({ ...JSON.parse(JSON.stringify(s)), boardCustomizations: { 0: { horn: 'nope' } } });
  assert.equal(bad.boardCustomizations?.[0]?.horn, undefined, 'unknown horn dropped');
});

test('multijoueur : le klaxon d’un joueur (son klaxon, combien de fois) passe, les valeurs bizarres non', () => {
  const base = { v: 1, code: 'ABCD-EFGH', name: 'A', color: '#ffffff', world: 'public', x: 0, y: 0, z: 0, h: 0, sp: 0, b: 0, led: '#00e0ff', dc: 'standard', m: 1, rg: 0, pw: 1, hl: 0, od: 0, ult: 0, st: 0, pi: 0, ro: 0, t: 1, req: [], acc: [], chat: [] };
  const ok = sanitizePresence({ ...base, hk: 'vine_boom', hn: 3 })!;
  assert.equal(ok.hk, 'vine_boom');
  assert.equal(ok.hn, 3);
  assert.equal(sanitizePresence({ ...base, hk: '<script>', hn: 3 })!.hk, undefined);
  assert.equal(sanitizePresence({ ...base, hk: 'dang', hn: 'x' })!.hn, undefined);
  assert.equal(sanitizePresence(base)!.hn, undefined);
});

test('améliorations : propres à chaque hoverboard, les anciennes sauvegardes gardent ce qui a été payé', () => {
  const { upgradesOf } = statsMod;
  let s = { ...createDefaultGameState(), money: 5000, ownedHoverboardIds: [0, 2], equippedHoverboardId: 0 };
  const r = rules.buyUpgrade(s, 'reinforcedChassis', 300);
  assert.ok(r.ok);
  s = (r as { state: typeof s }).state;
  assert.equal(s.money, Math.round((5000 - rules.priceTtc(s, 'upgrade', 300)) * 100) / 100);
  assert.equal(upgradesOf(s).reinforcedChassis, true, 'on the board ridden');
  assert.equal(upgradesOf({ ...s, equippedHoverboardId: 2 }).reinforcedChassis, undefined, 'not on the other board');
  assert.equal(rules.buyUpgrade(s, 'reinforcedChassis', 300).ok, false, 'not twice');
  // its effect follows the board: half the damage when falling, only on board 0
  assert.equal(getGameplayModifiers(s).damageMult, getGameplayModifiers({ ...s, equippedHoverboardId: 2 }).damageMult * 0.5);
  // kept by the save
  const back = sanitizeGameState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.boardUpgrades, { 0: { reinforcedChassis: true } });
  // an old save (upgrades for every board): the boards owned then keep them
  const old = sanitizeGameState({ ...JSON.parse(JSON.stringify(createDefaultGameState())), ownedHoverboardIds: [0, 3], boardUpgrades: undefined, upgrades: { gyroAntiFall: true, overdriveBoost: true, reinforcedChassis: false } });
  assert.deepEqual(old.boardUpgrades, { 0: { gyroAntiFall: true, overdriveBoost: true }, 3: { gyroAntiFall: true, overdriveBoost: true } });
  assert.equal(old.upgrades?.gyroAntiFall, false, 'the old shared ones are not counted twice');
  // and that is done once: a later save keeps the boards' own
  const again = sanitizeGameState(JSON.parse(JSON.stringify({ ...old, boardUpgrades: { 0: {}, 3: { gyroAntiFall: true } } })));
  assert.deepEqual(again.boardUpgrades, { 0: {}, 3: { gyroAntiFall: true } });
});

test('personnage : les couleurs du nouveau personnage par défaut, y compris pour les anciennes sauvegardes', () => {
  const { DEFAULT_LOOK, cleanLook, decodeLook } = character;
  assert.deepEqual(DEFAULT_LOOK, { skin: '#8a5a3b', hair: '#0a0a0a', jacket: '#111318', shirt: '#0e0f12', pants: '#2e3138', shoes: '#f2f4f7', gloves: '#101114', glow: '#6ff0ff' });
  // the former pilot's defaults (no longer offered) become the character's own
  const old = { skin: '#dfa082', hair: '#1f1f23', jacket: '#111625', shirt: '#f8fafc', pants: '#18181b', shoes: '#18181b', gloves: '#18181b', glow: '#daf7fd' };
  assert.deepEqual(cleanLook(old), DEFAULT_LOOK);
  assert.deepEqual(sanitizeGameState({ ...createDefaultGameState(), characterLook: old }).characterLook, DEFAULT_LOOK);
  assert.deepEqual(decodeLook('dfa0821f1f23111625f8fafc18181b18181b18181bdaf7fd'), DEFAULT_LOOK);
  // chosen colours stay
  assert.equal(cleanLook({ ...old, jacket: '#b91c1c', skin: '#5c3a21' }).jacket, '#b91c1c');
  assert.equal(cleanLook({ ...old, jacket: '#b91c1c', skin: '#5c3a21' }).skin, '#5c3a21');
});
test('personnage : couleurs gratuites ou achetées une fois, gardées, vues des autres joueurs', () => {
  const { DEFAULT_LOOK, encodeLook, decodeLook, lookKey } = character;
  let s = { ...createDefaultGameState(), money: 500 };
  assert.deepEqual(s.characterLook, DEFAULT_LOOK);
  // a skin tone: free
  let r = rules.buyLook(s, 'skin', '#8d5524');
  assert.ok(r.ok);
  s = (r as { state: typeof s }).state;
  assert.equal(s.money, 500);
  assert.equal(s.characterLook?.skin, '#8d5524');
  // a jacket colour: paid once (tax, insurance discount), then free to put back on
  r = rules.buyLook(s, 'jacket', '#b91c1c');
  s = (r as { state: typeof s }).state;
  assert.equal(s.money, Math.round((500 - rules.priceTtc(s, 'customization', 45)) * 100) / 100);
  assert.ok(s.unlockedLooks?.includes(lookKey('jacket', '#b91c1c')));
  s = (rules.buyLook(s, 'jacket', '#111318') as { state: typeof s }).state;
  const money = s.money;
  s = (rules.buyLook(s, 'jacket', '#b91c1c') as { state: typeof s }).state;
  assert.equal(s.money, money, 'already theirs');
  assert.equal(rules.buyLook(s, 'jacket', '#123456').ok, false, 'not on offer');
  assert.equal(rules.buyLook({ ...s, money: 0 }, 'glow', '#facc15').ok, false, 'no money');
  // through a save; odd values replaced by the pilot's own
  const back = sanitizeGameState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back.characterLook, s.characterLook);
  assert.deepEqual(back.unlockedLooks, s.unlockedLooks);
  assert.equal(sanitizeGameState({ ...JSON.parse(JSON.stringify(s)), characterLook: { jacket: '#123456', skin: 7 } }).characterLook?.jacket, DEFAULT_LOOK.jacket);
  // for the other players
  const code = encodeLook(s.characterLook!);
  assert.equal(code.length, 48);
  assert.deepEqual(decodeLook(code), s.characterLook);
  assert.equal(decodeLook('nope'), null);
});

const sk = await import('../src/data/eskate');
test('E-SKATE : boutique (2 000 $, 55 km/h, roues), modes ECO 15 / STREET 35 / SPORT 55, sauvegarde', () => {
  const b = getHoverboard(sk.ESKATE_ID);
  assert.equal(b.name, 'TENZA E-SKATE');
  assert.equal(b.price, 2000);
  assert.equal(b.maxSpeedKmh, 55);
  assert.ok(b.wheelInches && b.wheelInches > 0, 'on wheels');
  assert.deepEqual([sk.SKATE_MODES.eco.kmh, sk.SKATE_MODES.street.kmh, sk.SKATE_MODES.sport.kmh], [15, 35, 55]);
  assert.equal(sk.skateModeOf('standard'), 'street');
  assert.equal(sk.drivingModeOf('street'), 'standard');
  assert.equal(sk.nextSkateMode('sport'), 'eco');
  // bought like any board, the money and the other boards kept
  const s0 = { ...createDefaultGameState(), money: 2500 };
  const r = rules.buyHoverboard(s0, sk.ESKATE_ID);
  assert.ok(r.ok, 'bought');
  assert.ok(r.state.ownedHoverboardIds.includes(sk.ESKATE_ID));
  for (const id of s0.ownedHoverboardIds) assert.ok(r.state.ownedHoverboardIds.includes(id), 'the other boards stay');
  assert.ok(r.state.money < s0.money);
  // its settings through a save (stance, LEDs, remote), odd values replaced
  const back = sanitizeGameState(JSON.parse(JSON.stringify({ ...r.state, eskate: { stance: 'goofy', ledsOn: false, remoteOn: true } })));
  assert.deepEqual(back.eskate, { stance: 'goofy', ledsOn: false, remoteOn: true });
  assert.deepEqual(sanitizeGameState({ ...JSON.parse(JSON.stringify(r.state)), eskate: { stance: 'sideways', ledsOn: 3 } }).eskate, sk.DEFAULT_SKATE);
});

test('E-SKATE : allumage (E maintenu 1 s, LED progressives, BOARD READY), extinction à l’arrêt seulement', () => {
  const off: import('../src/data/eskate').PowerState = { phase: 'off', t: 0 };
  assert.equal(sk.pressPower(off, 0.5, 0).result, 'none', 'a tap does not power it');
  const on = sk.pressPower(off, 1, 0);
  assert.equal(on.result, 'on');
  assert.equal(on.state.phase, 'booting');
  // the button lights up as it is held, the LEDs come on one after the other
  assert.ok(sk.buttonLight(off, 0.5) > 0 && sk.buttonLight(off, 0.5) < sk.buttonLight(off, 1));
  let p = on.state, ready = false, last = -1, steps = 0;
  while (!ready && steps++ < 400) {
    const lv = sk.ledLevel(p);
    assert.ok(lv >= last, 'the LEDs only come on');
    last = lv;
    const st = sk.stepPower(p, 0.02);
    p = st.state;
    ready = st.ready;
  }
  assert.ok(ready, 'BOARD READY');
  assert.ok(Math.abs(steps * 0.02 - sk.BOOT_TIME) < 0.05, 'after the boot time');
  assert.equal(p.phase, 'on');
  assert.equal(sk.ledLevel(p), 1);
  // off: refused while moving, done standing still
  assert.equal(sk.pressPower(p, 1.2, 5).result, 'moving');
  const down = sk.pressPower(p, 1.2, 0.1);
  assert.equal(down.result, 'off');
  let q = down.state, gone = false;
  for (let i = 0; i < 100 && !gone; i++) {
    const st = sk.stepPower(q, 0.02);
    q = st.state;
    gone = st.off;
  }
  assert.ok(gone && q.phase === 'off' && sk.ledLevel(q) === 0);
});

test('E-SKATE : X-REMOTE — connexion, signal faible, déconnexion, pas d’accélération sans liaison', () => {
  let l: import('../src/data/eskate').LinkState = { link: 'disconnected', t: 0 };
  l = sk.stepLink(l, 0.5, { remoteOn: false, boardOn: true, distance: 0 });
  assert.equal(l.link, 'disconnected', 'remote off');
  l = sk.stepLink(l, 0.5, { remoteOn: true, boardOn: true, distance: 0 });
  assert.equal(l.link, 'connecting');
  for (let i = 0; i < 4; i++) l = sk.stepLink(l, 0.5, { remoteOn: true, boardOn: true, distance: 0 });
  assert.equal(l.link, 'connected');
  assert.equal(sk.signalBars('connected', 0), 4);
  l = sk.stepLink(l, 0.1, { remoteOn: true, boardOn: true, distance: 20 });
  assert.equal(l.link, 'low');
  assert.ok(sk.signalBars('low', 20) < 4);
  l = sk.stepLink(l, 0.1, { remoteOn: true, boardOn: true, distance: 40 });
  assert.equal(l.link, 'disconnected');
  l = sk.stepLink(l, 0.1, { remoteOn: true, boardOn: false, distance: 0 });
  assert.equal(l.link, 'disconnected', 'board off');
  // the wheel: forwards accelerates, backwards brakes; without the link no throttle, a gentle brake
  assert.deepEqual(sk.skateDrive(1, 'connected', 1), { throttle: 1, brake: 0, failsafe: false });
  assert.deepEqual(sk.skateDrive(-0.6, 'connected', 1), { throttle: 0, brake: 0.6, failsafe: false });
  const lost = sk.skateDrive(1, 'disconnected', 1);
  assert.equal(lost.throttle, 0);
  assert.ok(lost.brake > 0 && lost.failsafe);
  assert.equal(sk.skateDrive(1, 'connecting', 1).throttle, 0);
  assert.equal(sk.skateDrive(0.5, 'low', 1).throttle, 0.5, 'a weak signal still drives');
  // the direction button: standing still only; backwards the throttle goes backwards
  assert.equal(sk.flipDirection(1, 0), -1);
  assert.equal(sk.flipDirection(1, 3), null);
  assert.equal(sk.skateDrive(1, 'connected', -1).throttle, -1);
});

const ny = await import('../src/data/newYear');
const mtn = await import('../src/data/mountain');
test('NEW YEAR 2027 : 2 027 $, 250 km/h, 100 km, mythique ; achetable le 31 décembre seulement, gratuite le 1er janvier 2027, ensuite au sommet pour 200 000 $', () => {
  const b = getHoverboard(ny.NY_ID);
  assert.equal(b.name, 'TENZA NEW YEAR 2027');
  assert.deepEqual([b.price, b.maxSpeedKmh, b.autonomyKm, b.rarity], [2027, 250, 100, 'mythique']);
  assert.ok((b.accelerationLevel ?? 0) >= 9, 'very high acceleration');
  assert.ok(b.wheelInches && b.wheelInches > 0, 'on four wheels');
  // its days: not before the 31st, bought on the 31st, free on the 1st, then over
  assert.equal(ny.nyPhase(new Date(2026, 11, 4)), 'soon');
  assert.equal(ny.nyPhase(new Date(2026, 11, 30, 23, 59)), 'soon');
  assert.equal(ny.nyPhase(new Date(2026, 11, 31, 0, 0, 1)), 'sale');
  assert.equal(ny.nyPhase(new Date(2026, 11, 31, 23, 59)), 'sale');
  assert.equal(ny.nyPhase(new Date(2027, 0, 1, 12)), 'free');
  assert.equal(ny.nyPhase(new Date(2027, 0, 2, 0, 0, 1)), 'over');
  assert.ok(!ny.nyOnSale(new Date(2026, 11, 4)) && ny.nyOnSale(new Date(2026, 11, 31, 18)) && ny.nyOnSale(new Date(2027, 0, 1, 18)) && !ny.nyOnSale(new Date(2027, 0, 3)));
  const s0 = { ...createDefaultGameState(), money: 500_000 };
  // before the 31st: nowhere
  const early = rules.buyHoverboard(s0, ny.NY_ID, true, new Date(2026, 11, 20));
  assert.ok(!early.ok && (early as { reason: string }).reason === 'nySoon');
  assert.equal((rules.buyNewYearAtSummit(s0, true, new Date(2026, 11, 20)) as { reason: string }).reason, 'nyNotYet');
  // the 31st: about 2 027 $ in a store
  const during = rules.buyHoverboard(s0, ny.NY_ID, true, new Date(2026, 11, 31, 15));
  assert.ok(during.ok, 'bought in a store on the 31st');
  assert.ok(during.ok && s0.money - during.state.money > 2000 && s0.money - during.state.money < 3000, 'about 2 027 $ (with tax)');
  // 1 January: free
  const gift = rules.buyHoverboard({ ...s0, money: 0 }, ny.NY_ID, true, new Date(2027, 0, 1, 10));
  assert.ok(gift.ok && gift.state.money === 0 && gift.state.ownedHoverboardIds.includes(ny.NY_ID), 'free on 1 January, even with no money');
  // after: refused in the stores, sold at the summit for 200 000 $
  const after = rules.buyHoverboard(s0, ny.NY_ID, true, new Date(2027, 0, 3));
  assert.ok(!after.ok && (after as { reason: string }).reason === 'nyOver');
  const top = rules.buyNewYearAtSummit(s0, true, new Date(2027, 0, 3));
  assert.ok(top.ok);
  assert.ok(top.ok && top.state.money === s0.money - 200_000);
  assert.ok(top.ok && top.state.ownedHoverboardIds.includes(ny.NY_ID) && top.state.equippedHoverboardId === ny.NY_ID);
  assert.ok(top.ok && top.state.hoverboardBatteries?.[ny.NY_ID] === 100);
  assert.equal((rules.buyNewYearAtSummit({ ...s0, money: 199_999 }, true, new Date(2027, 0, 3)) as { reason: string }).reason, 'funds');
  assert.equal((rules.buyNewYearAtSummit(top.ok ? top.state : s0, true, new Date(2027, 0, 3)) as { reason: string }).reason, 'owned');
  // the other boards and the money are untouched by the rule
  assert.ok(rules.buyHoverboard(s0, 17, true, new Date(2027, 5, 1)).ok);
  // the save keeps it (and its fireworks played once)
  const back = sanitizeGameState(JSON.parse(JSON.stringify({ ...(top.ok ? top.state : s0), nyCelebrated: true })));
  assert.ok(back.ownedHoverboardIds.includes(ny.NY_ID));
  assert.equal(back.nyCelebrated, true);
  // ordered ahead: paid now, in the garage on the 31st; called off: all the money back
  const dec23 = new Date(2026, 11, 23);
  const order = rules.preorderNewYear(s0, dec23);
  assert.ok(order.ok);
  if (order.ok) {
    const o = order.state, paid = s0.money - o.money;
    assert.ok(paid > 2000 && paid < 3000 && !o.ownedHoverboardIds.includes(ny.NY_ID));
    assert.ok(!rules.preorderNewYear(o, dec23).ok, 'once');
    assert.equal(rules.deliverNewYearPreorder(o, dec23), o, 'not before its day');
    const kept = sanitizeGameState(JSON.parse(JSON.stringify(o)));
    assert.deepEqual(kept.nyPreorder, o.nyPreorder);
    for (const day of [new Date(2026, 11, 31, 0, 0, 5), new Date(2027, 0, 1), new Date(2027, 1, 1)]) {
      const got = rules.deliverNewYearPreorder(kept, day);
      assert.ok(got.ownedHoverboardIds.includes(ny.NY_ID) && !got.nyPreorder && got.money === o.money);
      assert.equal(got.equippedHoverboardId, o.equippedHoverboardId, 'waits in the garage');
    }
    assert.equal(rules.cancelNewYearPreorder(o).money, s0.money);
    assert.equal(rules.cancelNewYearPreorder(s0), s0);
  }
  assert.equal((rules.preorderNewYear({ ...s0, money: 10 }, dec23) as { reason: string }).reason, 'funds');
  assert.ok(!rules.preorderNewYear(s0, new Date(2027, 0, 3)).ok, 'over');
  // the stand: on the summit's plateau, off the road and clear of the chalet
  const st = ny.NY_SUMMIT_STAND;
  assert.ok(Math.hypot(st.x - mtn.MT_PLATEAU.x, st.z - mtn.MT_PLATEAU.z) < mtn.MT_PLATEAU.r - 5);
  const onRoad = mtn.mtProject(st.x, st.z, 30);
  assert.ok(!onRoad || Math.abs(onRoad.d) > 8, 'not on the road');
  assert.ok(ny.nearSummitStand(st.x + 2, st.z) && !ny.nearSummitStand(st.x + 20, st.z));
});

const noel = await import('../src/data/noel');
const { DISPLAY_SLOTS, FESTIVE_SPOTS } = await import('../src/data/store');
test('NOËL 2026 : 2 026 $, planche volante à ventilateurs ; motifs Complets par défaut, Légers / Sans motifs gardés dans la sauvegarde ; vitrines des fêtes en magasin', () => {
  const b = getHoverboard(noel.NOEL_ID);
  assert.equal(b.name, 'TENZA NOËL 2026');
  assert.equal(b.price, 2026);
  assert.ok((b.floatingHeightCm ?? 0) > 0 && !b.wheelInches, 'flying, no wheels');
  const s = ok(rules.buyHoverboard(base({ money: 5000 }), noel.NOEL_ID, true, new Date(2026, 11, 22)));
  assert.equal(s.equippedHoverboardId, noel.NOEL_ID);
  assert.equal(sanitizeGameState(s).noelMotifs, 'full');
  for (const m of ['light', 'none', 'full'] as const) assert.equal(sanitizeGameState(JSON.parse(JSON.stringify({ ...s, noelMotifs: m }))).noelMotifs, m);
  assert.equal(sanitizeGameState({ ...s, noelMotifs: 'beaucoup' } as unknown).noelMotifs, 'full');
  for (const id of [18, noel.NOEL_ID]) {
    const slot = DISPLAY_SLOTS.find((d) => d.boardId === id)!;
    const sp = FESTIVE_SPOTS.find((f) => f.boardId === id)!;
    assert.ok(slot && slot.kind === 'showcase' && slot.x === sp.x && slot.z === sp.z, `${id}: holiday showcase by the entrance`);
  }
  // every board on display once, no two showcases on the same spot
  const ids = DISPLAY_SLOTS.map((d) => d.boardId);
  assert.equal(new Set(ids).size, ids.length);
  const spots = DISPLAY_SLOTS.filter((d) => d.kind === 'showcase').map((d) => `${d.x},${d.z}`);
  assert.equal(new Set(spots).size, spots.length);
});

test('fêtes : NOËL achetable dès la semaine de Noël (2 026 $), à 200 000 $ du 1er au 6 janvier ; ensuite les deux planches hors vente, revendues 3 000 000 $', () => {
  const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
  const rich = base({ money: 5_000_000 });
  assert.equal(noel.noelPhase(at(2026, 12, 6)), 'soon');
  assert.equal((rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2026, 12, 20)) as { reason: string }).reason, 'noelSoon');
  const xmas = ok(rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2026, 12, 21)));
  assert.ok(rich.money - xmas.money < 3000, `week of Christmas: its price (${rich.money - xmas.money})`);
  ok(rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2026, 12, 31)));
  const late = ok(rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2027, 1, 1)));
  assert.equal(rich.money - late.money, 200_000);
  ok(rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2027, 1, 6)));
  // after the holidays: neither is sold anywhere (stores, summit)
  assert.equal((rules.buyHoverboard(rich, noel.NOEL_ID, true, at(2027, 1, 7)) as { reason: string }).reason, 'retired');
  assert.equal((rules.buyHoverboard(rich, 18, true, at(2027, 1, 7)) as { reason: string }).reason, 'retired');
  assert.equal((rules.buyNewYearAtSummit(rich, true, at(2027, 2, 1)) as { reason: string }).reason, 'retired');
  ok(rules.buyNewYearAtSummit(rich, true, at(2027, 1, 3)));
  // owned ones: a collector's value
  const owner = base({ money: 0, ownedHoverboardIds: [0, 18, noel.NOEL_ID], equippedHoverboardId: 0 });
  assert.ok(rules.getSellPrice(owner, noel.NOEL_ID, at(2027, 1, 2)) < 200_000);
  for (const id of [18, noel.NOEL_ID]) {
    assert.equal(rules.getSellPrice(owner, id, at(2027, 1, 7)), 3_000_000);
    assert.equal(ok(rules.sellHoverboard(owner, id, at(2027, 3, 1))).money, 3_000_000);
  }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
