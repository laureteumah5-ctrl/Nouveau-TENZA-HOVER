// NPC riders at the junctions (npm test): the turn curves start after the
// stop line and end in the same lane of the crossing street, the ways out
// stay inside the city, and a left turn waits for the traffic coming the
// other way.
import assert from 'node:assert/strict';
import { lanePos, leftTurnClear, nextJunction, turnOptions, turnPath, turnPoint, type LaneState } from '../src/game/engine/RiderNav';
import { CITY_HALF, ROAD_HALF } from '../src/data/world';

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

const STOP_LINE = ROAD_HALF + 4.6;
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

console.log('PNJ : virages aux carrefours');

test('toutes les voies, directions et virages : courbe continue d’une voie à la même voie', () => {
  let n = 0;
  for (const axis of ['x', 'z'] as const) for (const dir of [1, -1] as const) for (const laneOff of [11.2, 7]) {
    for (const kind of ['left', 'right'] as const) {
      const l: LaneState = { axis, dir, road: 120, laneOff };
      const j = nextJunction(l, dir > 0 ? 70 : 170);
      assert.equal(j.at, 120);
      const t = turnPath(l, j.ix, j.iz, kind);
      // Starts on the incoming lane, after the stop line
      const s0 = lanePos(l, t.startS);
      assert.ok(near(s0.x, t.s.x) && near(s0.z, t.s.z), 'start on the incoming lane');
      const before = (j.at - t.startS) * dir;
      assert.ok(before > 0 && before < STOP_LINE, `${axis}${dir} ${laneOff} ${kind}: starts ${before.toFixed(1)} m before the centre`);
      // Ends on the same lane of the crossing street, heading along it
      const e0 = lanePos(t.next, t.next.s);
      assert.ok(near(e0.x, t.e.x) && near(e0.z, t.e.z), 'end on the outgoing lane');
      const end = turnPoint(t, 1);
      const h = Math.atan2(end.tx, end.tz);
      const want = t.next.axis === 'x' ? (t.next.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : t.next.dir > 0 ? 0 : Math.PI;
      assert.ok(Math.abs(Math.atan2(Math.sin(h - want), Math.cos(h - want))) < 1e-6, 'heading along the new street');
      // Right turn → the new direction is on the right of the old one
      const f = axis === 'x' ? { x: dir, z: 0 } : { x: 0, z: dir };
      const g = t.next.axis === 'x' ? { x: t.next.dir, z: 0 } : { x: 0, z: t.next.dir };
      const cross = f.x * g.z - f.z * g.x; // right of f is (-f.z, f.x)
      assert.equal(Math.sign(-cross), kind === 'right' ? -1 : 1, `${kind} turn goes the right way`);
      // The curve stays inside the junction area (no shortcut across a building lot)
      for (let u = 0; u <= 1; u += 0.05) {
        const q = turnPoint(t, u);
        assert.ok(Math.abs(q.x - j.ix) < ROAD_HALF + 12 && Math.abs(q.z - j.iz) < ROAD_HALF + 12, 'inside the junction area');
        assert.ok(Math.abs(q.x - j.ix) <= ROAD_HALF || Math.abs(q.z - j.iz) <= ROAD_HALF, `on the road at u=${u.toFixed(2)}`);
      }
      n++;
    }
  }
  assert.equal(n, 16);
});

test('sorties possibles : jamais hors de la ville, l’autre moitié de la voie double sens va tout droit', () => {
  const edge: LaneState = { axis: 'z', dir: 1, road: 0, laneOff: 11.2 };
  assert.deepEqual(turnOptions(edge, 0, CITY_HALF).sort(), ['left', 'right']);
  const corner: LaneState = { axis: 'z', dir: 1, road: CITY_HALF, laneOff: 11.2 };
  // Riding south on the east boulevard (x = 600) into the south-east corner: only right (west)
  assert.deepEqual(turnOptions(corner, CITY_HALF, CITY_HALF), ['right']);
  const against: LaneState = { axis: 'z', dir: 1, road: 0, laneOff: -9.95 };
  assert.deepEqual(turnOptions(against, 0, 60), ['straight']);
  assert.deepEqual(turnOptions(against, 0, CITY_HALF), []);
  const mid: LaneState = { axis: 'x', dir: -1, road: 60, laneOff: 7 };
  assert.deepEqual(turnOptions(mid, 0, 60).sort(), ['left', 'right', 'straight']);
});

test('tourner à gauche : attend la voiture d’en face, pas celle qui va dans le même sens', () => {
  const l: LaneState = { axis: 'z', dir: 1, road: 0, laneOff: 7 }; // riding south (+z) on x = 0
  const oncoming = { x: 7, z: 60 + 40, heading: Math.PI, speed: 12 }; // coming north, 40 m past the junction at z = 60
  assert.equal(leftTurnClear(l, 0, 60, [oncoming]), false);
  assert.equal(leftTurnClear(l, 0, 60, [{ ...oncoming, z: 60 + 120 }]), true, 'far away: go');
  assert.equal(leftTurnClear(l, 0, 60, [{ ...oncoming, z: 60 - 30 }]), true, 'already through');
  assert.equal(leftTurnClear(l, 0, 60, [{ ...oncoming, heading: 0 }]), true, 'same direction');
  assert.equal(leftTurnClear(l, 0, 60, [{ x: 40, z: 60, heading: -Math.PI / 2, speed: 10 }]), true, 'cross street (lights handle it)');
  assert.equal(leftTurnClear(l, 0, 60, [{ ...oncoming, z: 64, speed: 0 }]), false, 'stopped in the junction');
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
