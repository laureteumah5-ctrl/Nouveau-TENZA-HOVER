// Tracks in snow and mud (game/world/TrackGround over GroundsJS): the marks
// left on foot, on wheels and under a floating board, and what the ground keeps.
import { strict as assert } from 'node:assert';
import { TRACK_DRAG, trackStamps } from '../src/game/world/TrackGround';
import { createField } from '../src/vendor/groundsjs/field';

let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ✓ ${name}`); };
const walker = (z: number, how: 'foot' | 'wheels' | 'board') => ({ x: 0, z, heading: 0, speed: 1.5, how });

test('on foot: a print every 65 cm, left then right', () => {
  let from = { x: 0, z: 0 }, gone = 0, side: -1 | 1 = 1;
  const marks = [];
  for (let z = 0.1; z <= 2.01; z += 0.1) {
    const r = trackStamps(from, walker(z, 'foot'), gone, side);
    marks.push(...r.marks); gone = r.gone; side = r.side; from = { x: 0, z };
  }
  assert.equal(marks.length, 3);
  assert.deepEqual(marks.map((m) => m.side), [1, -1, 1]);
});
test('wheels leave two lines, a board a wide faint sweep; standing or moved at once, nothing', () => {
  assert.equal(trackStamps({ x: 0, z: 0 }, walker(0.3, 'wheels'), 0, 1).marks.length, 2);
  const board = trackStamps({ x: 0, z: 0 }, walker(0.3, 'board'), 0, 1).marks;
  assert.ok(board.length === 1 && board[0].pressure! < 0.3 && board[0].width! > 0.4);
  assert.equal(trackStamps({ x: 0, z: 0 }, walker(0.001, 'foot'), 0.6, 1).marks.length, 0);
  assert.equal(trackStamps({ x: 0, z: 0 }, walker(50, 'wheels'), 0, 1).marks.length, 0);
});
test('the ground keeps a print in the snow and in the mud', () => {
  for (const material of ['snow', 'mud'] as const) {
    const f = createField({ material, height: () => 0, relief: 0, depth: 0.1, quality: 'low', size: 12 });
    assert.ok(f.api.stamp({ kind: 'foot', x: 1, z: 1, pressure: 0.95 }));
    f.api.step(0.5);
    let low = 0;
    for (let k = 1; k < f.near.data.length; k += 4) low = Math.min(low, f.near.data[k]);
    assert.ok(low < -0.03, `${material}: ${low}`);
    f.api.dispose();
  }
  assert.ok(TRACK_DRAG.snow > 0 && TRACK_DRAG.mud < 0.5);
});
console.log(`tracks: ${passed} ok`);
