// The Loop (npm test): the real buildings of the centre of Chicago on the
// city's central blocks, inside their lots, clear of the streets; the places
// of the game still there; the doors; the streets' names.
import assert from 'node:assert/strict';
import { LOOP_BOXES } from '../src/data/loopBoxes';
import { WILLIS, blockDoors, blockFootprints, loopBuildings } from '../src/data/cityLots';
import { BLOCK_COORDS, LOT_HALF, getDistrict, streetName } from '../src/data/world';

let n = 0, doors = 0, kept = 0, high = 0;
for (const bx of BLOCK_COORDS) for (const bz of BLOCK_COORDS) {
  const l = loopBuildings(bx, bz), middle = Math.max(Math.abs(bx), Math.abs(bz)) <= 210, d = getDistrict(bx, bz);
  if (!middle) assert.equal(l, null, `${bx},${bz}: outside the Loop`);
  else if (d !== 'downtown' && d !== 'midtown') {
    kept++;
    assert.equal(l, null, `${d} ${bx},${bz}: the game's own`);
  } else assert.ok(l && l.length, `${bx},${bz}: no building`);
  if (!l) continue;
  n++;
  for (const b of l) {
    assert.ok(Math.abs(b.cx - bx) + b.w / 2 <= LOT_HALF + 1e-6 && Math.abs(b.cz - bz) + b.d / 2 <= LOT_HALF + 1e-6, `${bx},${bz}: on the pavement`);
    assert.ok(b.h >= 5 && b.from + b.h <= WILLIS.top && b.w >= 2 && b.d >= 2, `${bx},${bz}: ${b.w} x ${b.d} x ${b.h}`);
    if (b.from + b.h > high) high = b.from + b.h;
  }
  // (one volume each: none in another)
  const fps = blockFootprints(bx, bz);
  for (const [i, a] of fps.entries()) for (const b of fps.slice(i + 1)) assert.ok(Math.abs(a.cx - b.cx) >= (a.w + b.w) / 2 - 1e-6 || Math.abs(a.cz - b.cz) >= (a.d + b.d) / 2 - 1e-6, `${bx},${bz}: one in another`);
  doors += blockDoors(bx, bz).length;
}
assert.equal(n + kept, 64);
assert.equal(Object.keys(LOOP_BOXES).length, 64);
assert.equal(high, WILLIS.top);
assert.ok(doors > n * 4, `${doors} doors`);
assert.deepEqual([streetName(true, 0), streetName(false, 120), streetName(false, 240), streetName(true, 240)], ['Boulevard Tenza', 'State Street', 'Michigan Avenue', 'Van Buren Street']);
assert.equal(new Set(Array.from({ length: 21 }, (_, i) => [streetName(true, (i - 10) * 60), streetName(false, (i - 10) * 60)]).flat()).size, 42, 'every street its own name');
console.log(`  ✓ le Loop : ${n} vrais pâtés de Chicago, ${kept} lieux du jeu gardés, ${doors} portes, Willis Tower ${high} m`);
