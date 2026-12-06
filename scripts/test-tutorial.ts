// Interactive tutorial (npm test): each step's goal ticks off only when the
// player has done it (ride 15 m, reach 15 km/h, brake to a stop after riding,
// toggle regen / the view, boost, charge, lane keeping, destination / autopilot);
// reading steps have no goal; every goal has its text in FR / EN / ES.
import assert from 'node:assert/strict';
import { goalDone, goalProgress, goalStart, hasGoal, type TutKey } from '../src/systems/tutorialGoals';
import { TUTORIAL_TRANSLATIONS } from '../src/utils/i18n_tutorial';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}

type St = Parameters<typeof goalStart>[0];
const base = (p: Partial<St> = {}): St => ({
  playerPosition: { x: 0, y: 0, z: 0 }, playerSpeedKmh: 0, isFirstPersonView: false, isRegenOn: false, isOverdriveActive: false,
  isCharging: false, isLaneKeepOn: false, isAutopilotOn: false, pinnedWaypoint: null,
  mouseState: { leftDown: false, rightDown: false, wheelDelta: 0 }, ...p,
});
const KEYS: TutKey[] = ['move', 'accel', 'brake', 'regen', 'camera', 'boost', 'charge', 'assist', 'autopilot', 'shop', 'multiplayer', 'challenges'];

console.log('Tutoriel interactif');
test('nothing is done at the start of a step', () => {
  for (const k of KEYS) assert.equal(goalDone(k, base(), goalStart(base())), false, k);
});
test('move: 15 m from where the step started', () => {
  const m = goalStart(base({ playerPosition: { x: 100, y: 0, z: 50 } }));
  assert.equal(goalDone('move', base({ playerPosition: { x: 110, y: 0, z: 50 } }), m), false);
  assert.equal(goalDone('move', base({ playerPosition: { x: 112, y: 0, z: 60 } }), m), true);
  assert.ok(goalProgress('move', base({ playerPosition: { x: 107.5, y: 0, z: 50 } }), m) > 0.45);
});
test('accel: 15 km/h; brake: a stop after riding', () => {
  const m = goalStart(base());
  assert.equal(goalDone('accel', base({ playerSpeedKmh: 12 }), m), false);
  assert.equal(goalDone('accel', base({ playerSpeedKmh: 16 }), m), true);
  const b = goalStart(base());
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 0 }), b), false, 'standing still is not braking');
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 20 }), b), false);
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 9 }), b), false);
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 1 }), b), true);
});
test('regen / view: a change from the start; boost, charge, lane keeping, GPS', () => {
  const on = goalStart(base({ isRegenOn: true }));
  assert.equal(goalDone('regen', base({ isRegenOn: true }), on), false);
  assert.equal(goalDone('regen', base({ isRegenOn: false }), on), true);
  assert.equal(goalDone('camera', base({ isFirstPersonView: true }), goalStart(base())), true);
  assert.equal(goalDone('boost', base({ isOverdriveActive: true }), goalStart(base())), true);
  assert.equal(goalDone('charge', base({ isCharging: true }), goalStart(base())), true);
  assert.equal(goalDone('assist', base({ isLaneKeepOn: true }), goalStart(base())), true);
  assert.equal(goalDone('autopilot', base({ pinnedWaypoint: { x: 1, z: 2 } }), goalStart(base())), true);
});
test('reading steps have no goal; every goal has its texts', () => {
  assert.deepEqual(KEYS.filter((k) => !hasGoal(k)), ['shop', 'multiplayer', 'challenges']);
  for (const l of ['fr', 'en', 'es'] as const)
    for (const k of KEYS.filter(hasGoal)) assert.ok(TUTORIAL_TRANSLATIONS[l][`tut_goal_${k}`], `${l} tut_goal_${k}`);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
