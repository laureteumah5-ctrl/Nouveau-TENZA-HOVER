// Laptop touchpad (npm test): pure logic of middleClick.ts (wheel notches,
// throttle clicks) and touchpadGestures.ts, fed timestamped events (no
// browser).
import assert from 'node:assert/strict';
const mc = await import('../src/game/engine/middleClick');

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✗ ${name}\n    ${(e as Error).message.split('\n').join('\n    ')}`);
  }
}

console.log('Pavé tactile');

await test('crans de molette : pavé = 1 cran / 40 px (plus un cran par événement), molette classique et deltaMode 1 inchangés', () => {
  const w = { acc: 0, lastT: -Infinity };
  // a touchpad scroll: 20 events of 6 px in 160 ms = 120 px = 3 notches (it used to be 20)
  let n = 0;
  for (let i = 0; i < 20; i++) n += mc.wheelNotches(w, -6, 0, i * 8);
  assert.equal(n, -3);
  // a classic wheel notch (100 / 120 px) or lines: as before, 1 to 3 notches per event
  const c = { acc: 0, lastT: -Infinity };
  assert.equal(mc.wheelNotches(c, 100, 0, 0), 1);
  assert.equal(mc.wheelNotches(c, -120, 0, 10), -1);
  assert.equal(mc.wheelNotches(c, 300, 0, 20), 3);
  assert.equal(mc.wheelNotches(c, 3, 1, 30), 1, 'deltaMode 1 (lines)');
  assert.equal(mc.wheelNotches(c, -1, 2, 40), -1, 'deltaMode 2 (pages)');
  assert.ok(mc.isClassicWheel(100, 0) && mc.isClassicWheel(240, 0) && !mc.isClassicWheel(4.5, 0) && !mc.isClassicWheel(37, 0));
  // a pause starts counting afresh; reversing direction too
  const r = { acc: 0, lastT: -Infinity };
  assert.equal(mc.wheelNotches(r, 30, 0, 0), 0);
  assert.equal(mc.wheelNotches(r, 30, 0, 600), 0, 'the first 30 px are forgotten after a pause');
  assert.equal(mc.wheelNotches(r, 15, 0, 620), 1);
  assert.equal(mc.wheelNotches(r, -30, 0, 640), 0, 'turning back does not inherit the rest');
  assert.equal(mc.wheelNotches(r, -15, 0, 650), -1);
  // a different notch size
  const s = { acc: 0, lastT: -Infinity };
  assert.equal(mc.wheelNotches(s, 25, 0, 0, 20), 1);
});

await test('clics à deux doigts / clic du milieu : ×1 = 0 %, ×2 = 100 %, ×3 = -100 % ; freinage régénératif : ×1 = garder, ×2 = 0 %', () => {
  const run = (times: number[], regen = false, end = 2000) => {
    const c = new mc.ThrottleClickCounter();
    c.regen = regen;
    const out: string[] = [];
    for (const t of times) {
      const due = c.due(t);
      if (due) out.push(due);
      const a = c.press(t);
      if (a) out.push(a);
    }
    const last = c.due(end);
    if (last) out.push(last);
    return out;
  };
  assert.deepEqual(run([0]), ['throttleZero']);
  assert.deepEqual(run([0, 200]), ['throttleMax']);
  assert.deepEqual(run([0, 200, 400]), ['throttleReverse'], 'at once on the third');
  assert.deepEqual(run([0, 600]), ['throttleZero', 'throttleZero'], 'too far apart: two single clicks');
  const c = new mc.ThrottleClickCounter();
  c.press(0);
  assert.equal(c.due(300), null, 'no decision before 460 ms');
  assert.equal(c.due(460), 'throttleZero');
  // regenerative braking
  assert.deepEqual(run([0], true), ['throttleHold']);
  assert.deepEqual(run([0, 200], true), ['throttleReset']);
  assert.deepEqual(run([0, 200, 350], true), ['throttleReset'], 'a third click right after is part of it');
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
