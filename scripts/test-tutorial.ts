// Interactive tutorial (npm test): each step's goal ticks off only when the
// player has done it (ride 15 m, reach a speed the board can do, turn, brake
// to a stop after riding, switch the view, boost, lane keeping, destination /
// autopilot); reading steps have no goal; every step has its texts and its
// controls (mouse, keyboard, touch, touchpad) in FR / EN / ES.
import assert from 'node:assert/strict';
import { GOAL_BRAKE_TO_KMH, TUT_STEPS as KEYS, goalAccelKmh, goalBrakeFromKmh, goalDone, goalProgress, goalStart, hasGoal } from '../src/systems/tutorialGoals';
import { TUTORIAL_TRANSLATIONS } from '../src/utils/i18n_tutorial';
import { createDefaultGameState } from '../src/systems/SaveSystem';
import { rideTopSpeedKmh } from '../src/systems/GameRules';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n    ${(e as Error).message}`); }
}

type St = Parameters<typeof goalStart>[0];
const base = (p: Partial<St> = {}): St => ({
  playerPosition: { x: 0, y: 0, z: 0 }, playerRotation: 0, playerSpeedKmh: 0, isFirstPersonView: false, isOverdriveActive: false,
  isLaneKeepOn: false, isAutopilotOn: false, pinnedWaypoint: null,
  mouseState: { leftDown: false, rightDown: false, wheelDelta: 0 }, ...p,
});
const TOP = 60;

console.log('Tutoriel interactif');
test('nothing is done at the start of a step', () => {
  for (const k of KEYS) assert.equal(goalDone(k, base(), goalStart(base()), TOP), false, k);
});
test('move: 15 m from where the step started', () => {
  const m = goalStart(base({ playerPosition: { x: 100, y: 0, z: 50 } }));
  assert.equal(goalDone('move', base({ playerPosition: { x: 110, y: 0, z: 50 } }), m, TOP), false);
  assert.equal(goalDone('move', base({ playerPosition: { x: 112, y: 0, z: 60 } }), m, TOP), true);
  assert.ok(goalProgress('move', base({ playerPosition: { x: 107.5, y: 0, z: 50 } }), m, TOP) > 0.45);
});
test('accel: 15 km/h; brake: a stop after riding', () => {
  const m = goalStart(base());
  assert.equal(goalDone('accel', base({ playerSpeedKmh: 12 }), m, TOP), false);
  assert.equal(goalDone('accel', base({ playerSpeedKmh: 16 }), m, TOP), true);
  const b = goalStart(base());
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 0 }), b, TOP), false, 'standing still is not braking');
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 20 }), b, TOP), false);
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 9 }), b, TOP), false);
  assert.equal(goalDone('brake', base({ playerSpeedKmh: 1 }), b, TOP), true);
});
test('the starter board can do it, in every driving mode (10 km/h, less in ECO)', () => {
  for (const drivingMode of ['eco', 'standard', 'sport'] as const) {
    const top = rideTopSpeedKmh({ ...createDefaultGameState(), drivingMode });
    assert.ok(goalAccelKmh(top) <= top * 0.8, `${drivingMode}: ${goalAccelKmh(top)} of ${top}`);
    assert.ok(goalBrakeFromKmh(top) < goalAccelKmh(top) && goalBrakeFromKmh(top) > GOAL_BRAKE_TO_KMH, drivingMode);
  }
  assert.equal(goalAccelKmh(300), 15);
});
test('steer: 25° either way, across ±180° too', () => {
  const m = goalStart(base({ playerRotation: 3.1 }));
  assert.equal(goalDone('steer', base({ playerRotation: 3.1 + 0.3 }), m, TOP), false);
  assert.equal(goalDone('steer', base({ playerRotation: 3.1 + 0.5 - 2 * Math.PI }), m, TOP), true);
  assert.equal(goalDone('steer', base({ playerRotation: 2.6 }), m, TOP), true);
});
test('view, boost, lane keeping, GPS', () => {
  const m = goalStart(base());
  assert.equal(goalDone('camera', base({ isFirstPersonView: true }), m, TOP), true);
  assert.equal(goalDone('boost', base({ isOverdriveActive: true }), m, TOP), true);
  assert.equal(goalDone('assist', base({ isLaneKeepOn: true }), m, TOP), true);
  assert.equal(goalDone('autopilot', base({ pinnedWaypoint: { x: 1, z: 2 } }), m, TOP), true);
});
test('reading steps have no goal; every step has its texts and its controls', () => {
  assert.deepEqual(KEYS.filter((k) => !hasGoal(k)), ['charge', 'more']);
  for (const l of ['fr', 'en', 'es'] as const)
    for (const k of KEYS) {
      const T = TUTORIAL_TRANSLATIONS[l];
      for (const id of [`tut_${k}_title`, `tut_${k}_text`, ...(hasGoal(k) ? [`tut_goal_${k}`] : []), ...['mouse', 'keyboard', 'touch', 'touchpad'].map((c) => `tut_how_${k}_${c}`)])
        assert.ok(T[id], `${l} ${id}`);
      assert.ok(T[`tut_${k}_text`].length <= 220, `${l} ${k}: too long`);
    }
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
