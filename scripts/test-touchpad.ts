// Laptop touchpad (npm test): pure logic of middleClick.ts (wheel notches,
// throttle clicks) and touchpadGestures.ts, fed timestamped events (no
// browser).
import assert from 'node:assert/strict';
const mc = await import('../src/game/engine/middleClick');
const tp = await import('../src/game/engine/touchpadGestures');
const { PAD } = tp;
type PadCfg = import('../src/game/engine/touchpadGestures').PadConfig;
const cfg = (o: Partial<PadCfg> = {}): PadCfg => ({ mode: 'ride', sensitivity: 1, steerReturn: true, scrollUpAccelerates: true, canInteract: false, locked: true, ...o });
const collect = () => {
  const intents: string[] = [];
  return { intents, emit: (i: string) => { intents.push(i); } };
};
/** A finger stroke: n moves of (dx, dy) every `every` ms from t0. */
const stroke = (st: ReturnType<typeof tp.createPadState>, c: PadCfg, n: number, dx: number, dy: number, t0: number, every: number, emit: (i: never) => void) => {
  for (let i = 0; i < n; i++) tp.padMove(st, c, dx, dy, t0 + i * every, emit as never);
  return t0 + (n - 1) * every;
};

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

await test('guidon virtuel : 110 px pour braquer à fond, zone morte 0,04, courbe x^1,6, borné, tient 0,3 s doigt posé puis revient en douceur, lissé', () => {
  assert.equal(tp.steerCurve(0.03), 0);
  assert.equal(tp.steerCurve(1), 1);
  assert.equal(tp.steerCurve(-1), -1);
  assert.ok(Math.abs(tp.steerCurve(0.53) - Math.pow((0.53 - 0.04) / 0.96, 1.6)) < 1e-9);
  assert.ok(tp.steerCurve(0.2) < 0.12, 'fine near the centre');
  const st = tp.createPadState(), c = cfg(), k = collect();
  const end = stroke(st, c, 11, 10, 0, 0, 20, k.emit as never);
  assert.ok(Math.abs(st.steerPos - 1) < 1e-9, `110 px right: full lock (${st.steerPos})`);
  tp.padMove(st, c, 40, 0, end + 20, k.emit);
  assert.equal(st.steerPos, 1, 'bounded');
  let o = tp.padTick(st, c, end + 40, 0.016, k.emit);
  assert.ok(o.steer > 0.3 && o.steer < 1, `smoothed on the way (${o.steer})`);
  for (let t = end + 60; t <= end + 280; t += 20) o = tp.padTick(st, c, t, 0.02, k.emit);
  assert.ok(o.steer > 0.99, `held while the finger rests < 300 ms (${o.steer})`);
  assert.equal(st.steerPos, 1);
  o = tp.padTick(st, c, end + 420, 0.18, k.emit);
  assert.ok(Math.abs(st.steerPos - Math.exp(-1)) < 1e-6, `then back softly (τ 0.18 s: ${st.steerPos})`);
  for (let t = end + 500; t < end + 2000; t += 50) o = tp.padTick(st, c, t, 0.05, k.emit);
  assert.equal(o.steer, 0, 'centred');
  // without the return the handlebar stays
  const s2 = tp.createPadState(), c2 = cfg({ steerReturn: false });
  stroke(s2, c2, 5, 10, 0, 0, 20, k.emit as never);
  tp.padTick(s2, c2, 2000, 1, k.emit);
  assert.ok(s2.steerPos > 0.4);
  // twice as sensitive: half the travel
  const s3 = tp.createPadState();
  stroke(s3, cfg({ sensitivity: 2 }), 6, 10, 0, 0, 20, k.emit as never);
  assert.ok(Math.abs(s3.steerPos - 60 / 55) < 1e-9 || s3.steerPos === 1);
  // vertical moves tilt the camera, they do not steer
  const s4 = tp.createPadState();
  stroke(s4, c, 10, 0, 6, 0, 30, k.emit as never);
  tp.padTick(s4, c, 400, 0.016, k.emit);
  assert.equal(s4.steerPos, 0);
  assert.equal(s4.lookDY, 60);
  assert.equal(k.intents.length, 0);
});

await test('à vitesse le guidon est plus fin : ×1 jusqu’à 15 km/h, ×1,6 de course à 60 km/h et plus', () => {
  assert.equal(tp.steerTravel({ sensitivity: 1, speedKmh: 10 }), 110);
  assert.ok(Math.abs(tp.steerTravel({ sensitivity: 1, speedKmh: 60 }) - 176) < 1e-9);
  assert.ok(Math.abs(tp.steerTravel({ sensitivity: 1, speedKmh: 120 }) - 176) < 1e-9);
  assert.ok(Math.abs(tp.steerTravel({ sensitivity: 2, speedKmh: 37.5 }) - 55 * 1.3) < 1e-9);
  const st = tp.createPadState(), k = collect();
  stroke(st, cfg({ speedKmh: 80 }), 11, 10, 0, 0, 20, k.emit as never);
  assert.ok(Math.abs(st.steerPos - 110 / 176) < 1e-9, `110 px at 80 km/h: ${st.steerPos}`);
});

await test('maintien de voie : un glissé à deux doigts sur le côté = une voie (sens des doigts, défilement naturel ou non) ; sans : la caméra', () => {
  const st = tp.createPadState(), k = collect(), c = cfg({ laneKeep: true });
  for (let i = 0; i < 12; i++) tp.padWheel(st, c, 12, 1, 0, false, i * 16, k.emit);
  assert.deepEqual(k.intents, ['laneRight'], 'one lane per swipe, however long');
  assert.equal(st.lookDX, 0, 'the camera does not turn');
  for (let i = 0; i < 8; i++) tp.padWheel(st, c, -12, 0, 0, false, 600 + i * 16, k.emit);
  assert.deepEqual(k.intents, ['laneRight', 'laneLeft'], 'a new swipe after a pause');
  // natural scrolling: the fingers to the right give deltaX < 0
  const n = tp.createPadState(), kn = collect(), cn = cfg({ laneKeep: true, scrollUpAccelerates: false });
  for (let i = 0; i < 8; i++) tp.padWheel(n, cn, -12, 0, 0, false, i * 16, kn.emit);
  assert.deepEqual(kn.intents, ['laneRight']);
  // too short: nothing
  const sh = tp.createPadState(), ks = collect();
  for (let i = 0; i < 5; i++) tp.padWheel(sh, c, 12, 0, 0, false, i * 16, ks.emit);
  assert.deepEqual(ks.intents, []);
  // without lane keeping: the camera turns
  const cam = tp.createPadState(), kc = collect();
  for (let i = 0; i < 12; i++) tp.padWheel(cam, cfg(), 12, 1, 0, false, i * 16, kc.emit);
  assert.deepEqual(kc.intents, []);
  assert.equal(cam.lookDX, 144);
});

await test('coup rapide vers le haut = saut (> 70 px en < 160 ms, surtout vertical) ; il ne dirige pas et ne bouge pas la caméra', () => {
  const st = tp.createPadState(), c = cfg(), k = collect();
  stroke(st, c, 4, 3, -20, 1000, 30, k.emit as never);
  assert.deepEqual(k.intents, ['jump']);
  tp.padTick(st, c, 1300, 0.016, k.emit);
  assert.equal(st.steerPos, 0, 'no steering from the flick');
  assert.equal(st.lookDY, 0, 'no camera move from the flick');
  const slow = collect(), s2 = tp.createPadState();
  stroke(s2, c, 8, 0, -12, 0, 40, slow.emit as never);
  assert.deepEqual(slow.intents, [], 'too slow');
  const short = collect(), s3 = tp.createPadState();
  stroke(s3, c, 3, 0, -20, 0, 30, short.emit as never);
  assert.deepEqual(short.intents, [], 'too short');
  const diag = collect(), s4 = tp.createPadState();
  stroke(s4, c, 4, 15, -20, 0, 30, diag.emit as never);
  assert.deepEqual(diag.intents, [], 'not vertical enough');
  const down = collect(), s5 = tp.createPadState();
  stroke(s5, c, 4, 0, 25, 0, 30, down.emit as never);
  assert.deepEqual(down.intents, [], 'downwards: no jump');
  // a palm (one huge jump) is ignored
  const palm = tp.createPadState();
  tp.padMove(palm, c, 450, 0, 0, k.emit);
  assert.equal(palm.steerPos, 0);
});

await test('tap / appui maintenu / double tap : maintien = boost, double tap = boost burst, tap seul = interagir (seulement s’il y a quelque chose), jamais deux interactions', () => {
  const c = cfg({ canInteract: true });
  const st = tp.createPadState(), k = collect();
  tp.padButton(st, c, 'down', 0, 0, k.emit);
  assert.equal(tp.padTick(st, c, 100, 0.016, k.emit).boost, false, 'not yet');
  assert.equal(tp.padTick(st, c, 200, 0.016, k.emit).boost, true, 'held > 180 ms: boost');
  stroke(st, c, 3, 10, 0, 210, 20, k.emit as never);
  assert.ok(tp.padTick(st, c, 280, 0.016, k.emit).steer > 0, 'steering while boosting (click and drag)');
  tp.padButton(st, c, 'up', 0, 600, k.emit);
  assert.equal(tp.padTick(st, c, 620, 0.016, k.emit).boost, false);
  assert.deepEqual(k.intents, [], 'a hold is no tap');
  // single tap: interact after 300 ms (no second tap)
  const s2 = tp.createPadState(), k2 = collect();
  tp.padButton(s2, c, 'down', 0, 0, k2.emit);
  tp.padButton(s2, c, 'up', 0, 90, k2.emit);
  tp.padTick(s2, c, 200, 0.016, k2.emit);
  assert.deepEqual(k2.intents, [], 'waits for a possible second tap');
  tp.padTick(s2, c, 400, 0.016, k2.emit);
  assert.deepEqual(k2.intents, ['interact']);
  // nothing to interact with: a tap does nothing
  const s3 = tp.createPadState(), k3 = collect();
  tp.padButton(s3, cfg(), 'down', 0, 0, k3.emit);
  tp.padButton(s3, cfg(), 'up', 0, 90, k3.emit);
  tp.padTick(s3, cfg(), 500, 0.016, k3.emit);
  assert.deepEqual(k3.intents, []);
  // double tap: boost burst, no interaction at all
  const s4 = tp.createPadState(), k4 = collect();
  tp.padButton(s4, c, 'down', 0, 0, k4.emit);
  tp.padButton(s4, c, 'up', 0, 80, k4.emit);
  tp.padButton(s4, c, 'down', 0, 180, k4.emit);
  tp.padButton(s4, c, 'up', 0, 250, k4.emit);
  tp.padTick(s4, c, 800, 0.016, k4.emit);
  assert.deepEqual(k4.intents, ['boostBurst']);
  // free camera: double tap = back behind the player
  const s5 = tp.createPadState(), k5 = collect(), cf = cfg({ mode: 'free' });
  tp.padButton(s5, cf, 'down', 0, 0, k5.emit);
  tp.padButton(s5, cf, 'up', 0, 80, k5.emit);
  tp.padButton(s5, cf, 'down', 0, 180, k5.emit);
  tp.padButton(s5, cf, 'up', 0, 250, k5.emit);
  assert.deepEqual(k5.intents, ['freeCamReset']);
});

await test('défilement à deux doigts : vertical = levier (1 cran / 40 px, sens réglable), horizontal = caméra, mélange ignoré ; pincement ctrlKey et Safari', () => {
  const st = tp.createPadState(), c = cfg();
  for (let i = 0; i < 10; i++) tp.padWheel(st, c, 0, -8, 0, false, i * 10);
  assert.equal(st.lever, 2, 'pushed up 80 px: 2 notches up');
  const inv = tp.createPadState(), ci = cfg({ scrollUpAccelerates: false });
  for (let i = 0; i < 10; i++) tp.padWheel(inv, ci, 0, 8, 0, false, i * 10);
  assert.equal(inv.lever, 2, 'natural scrolling inverted: deltaY > 0 is up');
  tp.padWheel(st, c, 30, 2, 0, false, 500);
  assert.equal(st.lookDX, 30, 'sideways: the camera turns');
  const lever = st.lever;
  tp.padWheel(st, c, 10, -9, 0, false, 600);
  assert.equal(st.lever, lever, 'mixed: ignored');
  assert.equal(st.lookDX, 30);
  // pinch (Chrome / Edge / Firefox): wheel + ctrlKey; fingers apart (deltaY < 0) = closer
  const p = tp.createPadState();
  tp.padWheel(p, c, 0, -20, 0, true, 0);
  assert.ok(Math.abs(p.zoom - Math.exp(-0.2)) < 1e-9 && p.zoom < 1);
  assert.equal(p.lever, 0, 'a pinch is no throttle');
  // Safari: gesture scale
  const sf = tp.createPadState();
  tp.padGesture(sf, c, 'start', 1);
  tp.padGesture(sf, c, 'change', 1.25);
  tp.padGesture(sf, c, 'change', 1.5);
  assert.ok(Math.abs(sf.zoom - 1 / 1.5) < 1e-9);
  // free camera: the pinch sets the flying speed
  const fc = tp.createPadState(), cf = cfg({ mode: 'free' });
  tp.padGesture(fc, cf, 'start', 1);
  tp.padGesture(fc, cf, 'change', 1.25);
  assert.ok(Math.abs(fc.freeSpeed - 1) < 1e-9);
  assert.equal(fc.zoom, 1);
});

await test('sens du défilement naturel : calibré par le tutoriel (deux doigts poussés vers le haut)', () => {
  assert.equal(tp.scrollUpAcceleratesFrom(-180), true);
  assert.equal(tp.scrollUpAcceleratesFrom(240), false);
});

await test('clic à deux doigts : court = clic 0 / 100 / -100 % ; maintenu ≥ 600 ms = menu radial (pas un clic) ; 8 secteurs, centre = annuler, « plus… » = second anneau', () => {
  assert.equal(tp.radialSector(0, -60, 8), 0, 'top');
  assert.equal(tp.radialSector(60, 0, 8), 2, 'right');
  assert.equal(tp.radialSector(0, 60, 8), 4, 'bottom');
  assert.equal(tp.radialSector(-60, 0, 8), 6, 'left');
  assert.equal(tp.radialSector(40, -40, 8), 1);
  assert.equal(tp.radialSector(10, 10, 8), -1, 'centre: cancel');
  assert.equal(tp.radialItem(0, 0), 'pause');
  assert.equal(tp.radialItem(0, 7), 'more');
  assert.equal(tp.radialItem(1, 0), 'power');
  assert.equal(tp.radialItem(0, -1), null);
  const c = cfg();
  const st = tp.createPadState(), k = collect();
  tp.padButton(st, c, 'down', 2, 0, k.emit);
  tp.padButton(st, c, 'up', 2, 120, k.emit);
  assert.deepEqual(k.intents, ['twoFingerClick']);
  // held: the menu opens, the finger picks a sector, release = that action
  const s2 = tp.createPadState(), k2 = collect();
  tp.padButton(s2, c, 'down', 2, 0, k2.emit);
  tp.padTick(s2, c, 500, 0.016, k2.emit);
  assert.equal(s2.radialOpen, false);
  tp.padTick(s2, c, 620, 0.016, k2.emit);
  assert.equal(s2.radialOpen, true);
  stroke(s2, c, 3, 20, 0, 650, 20, k2.emit as never);
  assert.equal(s2.radialSel, 2, 'right: the third sector');
  assert.equal(s2.steerPos, 0, 'the menu does not steer');
  tp.padButton(s2, c, 'up', 2, 900, k2.emit);
  assert.deepEqual(k2.intents, ['radialOpen', 'radialHover', 'radialSelect'], 'no throttle click');
  assert.equal(s2.radialOpen, false);
  // released at the centre: cancel
  const s3 = tp.createPadState(), k3 = collect();
  tp.padButton(s3, c, 'down', 2, 0, k3.emit);
  tp.padTick(s3, c, 700, 0.016, k3.emit);
  tp.padButton(s3, c, 'up', 2, 800, k3.emit);
  assert.deepEqual(k3.intents, ['radialOpen', 'radialCancel']);
  // "more…": the second ring stays open, the next click picks
  const s4 = tp.createPadState(), k4 = collect();
  tp.padButton(s4, c, 'down', 2, 0, k4.emit);
  tp.padTick(s4, c, 700, 0.016, k4.emit);
  stroke(s4, c, 3, -15, -15, 720, 20, k4.emit as never);
  assert.equal(tp.radialItem(0, s4.radialSel), 'more');
  tp.padButton(s4, c, 'up', 2, 900, k4.emit);
  assert.equal(s4.radialOpen, true);
  assert.equal(s4.radialRing, 1);
  stroke(s4, c, 3, 0, -20, 1000, 20, k4.emit as never);
  tp.padButton(s4, c, 'down', 0, 1200, k4.emit);
  tp.padButton(s4, c, 'up', 0, 1260, k4.emit);
  assert.equal(k4.intents.at(-1), 'radialSelect');
  assert.equal(s4.radialOpen, false);
  tp.padTick(s4, c, 1700, 0.016, k4.emit);
  assert.equal(k4.intents.filter((i) => i === 'boostBurst' || i === 'interact').length, 0, 'the picking click is nothing else');
});

await test('à pied : glisser = regarder, maintenir = marcher, double tap maintenu = courir, défilement = avancer / pas de côté (élan ~0,3 s) ; caméra libre : maintenir = voler, coup ↑ avec clic = monter', () => {
  const w = cfg({ mode: 'walk' }), k = collect();
  const st = tp.createPadState();
  stroke(st, w, 5, 8, 0, 0, 40, k.emit as never);
  tp.padTick(st, w, 400, 0.016, k.emit);
  assert.equal(st.lookDX, 40);
  tp.padButton(st, w, 'down', 0, 500, k.emit);
  assert.equal(tp.padTick(st, w, 800, 0.016, k.emit).walkY, 1);
  assert.equal(st.out.run, false);
  tp.padButton(st, w, 'up', 0, 900, k.emit);
  // double tap held = run
  tp.padButton(st, w, 'down', 0, 1500, k.emit);
  tp.padButton(st, w, 'up', 0, 1560, k.emit);
  tp.padButton(st, w, 'down', 0, 1700, k.emit);
  const o = tp.padTick(st, w, 2000, 0.016, k.emit);
  assert.ok(o.walkY === 1 && o.run, 'running');
  tp.padButton(st, w, 'up', 0, 2100, k.emit);
  // scroll: a push that fades out
  const s2 = tp.createPadState();
  tp.padWheel(s2, w, 0, -10, 0, false, 0);
  assert.ok(tp.padTick(s2, w, 10, 0.01, k.emit).walkY > 0.5);
  for (let t = 60; t < 400; t += 20) tp.padTick(s2, w, t, 0.02, k.emit);
  assert.equal(s2.out.walkY, 0, 'faded out');
  tp.padWheel(s2, w, -12, 1, 0, false, 500);
  assert.ok(tp.padTick(s2, w, 510, 0.01, k.emit).walkX < 0, 'sidestep left');
  // free camera
  const f = cfg({ mode: 'free' });
  const s3 = tp.createPadState();
  tp.padButton(s3, f, 'down', 0, 0, k.emit);
  assert.equal(tp.padTick(s3, f, 300, 0.016, k.emit).freeZ, 1, 'held: fly forwards');
  stroke(s3, f, 4, 0, -25, 400, 30, k.emit as never);
  assert.equal(tp.padTick(s3, f, 500, 0.016, k.emit).freeY, 1, 'flick up with the click held: climb');
  assert.equal(tp.padTick(s3, f, 1000, 0.016, k.emit).freeY, 0);
  assert.ok(!k.intents.includes('jump'), 'no jump in the free camera');
});

await test('sans pointer lock : la direction suit la position du curseur (zone morte 6 %, plein braquage à 35 % de la largeur)', () => {
  assert.equal(tp.positionSteer(500, 1000), 0);
  assert.equal(tp.positionSteer(540, 1000), 0, 'within 6 %');
  assert.equal(tp.positionSteer(850, 1000), 1);
  assert.equal(tp.positionSteer(100, 1000), -1);
  assert.ok(Math.abs(tp.positionSteer(700, 1000) - (0.2 - 0.06) / (0.35 - 0.06)) < 1e-9);
  const st = tp.createPadState(), c = cfg({ locked: false }), k = collect();
  tp.padPosition(st, 850, 1000);
  stroke(st, c, 3, 20, 0, 0, 20, k.emit as never);
  let steer = 0;
  for (let t = 100; t <= 400; t += 20) steer = tp.padTick(st, c, t, 0.02, k.emit).steer;
  assert.equal(steer, 1, 'reached (smoothed)');
  assert.equal(st.steerPos, 0, 'the movement does not add a handlebar on top');
});

await test('détection du pavé tactile : pincement, geste Safari, ou petits défilements en pixels ; une molette classique non', () => {
  const w = (dx: number, dy: number, t: number, mode = 0, ctrl = false) => ({ kind: 'wheel' as const, dx, dy, mode, ctrl, t });
  assert.equal(tp.looksLikeTouchpad([w(0, -3, 0, 0, true)]), true, 'pinch');
  assert.equal(tp.looksLikeTouchpad([{ kind: 'gesture', dx: 0, dy: 0, mode: 0, ctrl: false, t: 0 }]), true);
  assert.equal(tp.looksLikeTouchpad([w(0, 4.5, 0), w(0, 6, 16), w(0, 7.25, 32), w(0, 5, 48)]), true, 'small pixel scrolls');
  assert.equal(tp.looksLikeTouchpad([w(2, 0, 0), w(3, 0, 16), w(4, 0, 32), w(2, 0, 48)]), true, 'sideways');
  assert.equal(tp.looksLikeTouchpad([w(0, 100, 0), w(0, 100, 100), w(0, -120, 200), w(0, 100, 300), w(0, 200, 400)]), false, 'a mouse wheel');
  assert.equal(tp.looksLikeTouchpad([w(0, 3, 0, 1), w(0, 3, 10, 1), w(0, 3, 20, 1), w(0, 3, 30, 1)]), false, 'lines (deltaMode 1)');
  assert.equal(tp.looksLikeTouchpad([w(0, 5, 0), w(0, 5, 900), w(0, 5, 1800), w(0, 5, 2700)]), false, 'too spread out');
  assert.equal(tp.looksLikeTouchpad([]), false);
});

await test('aucune allocation par événement : l’état et la sortie restent les mêmes objets', () => {
  const st = tp.createPadState(), c = cfg(), out = st.out, k = collect();
  for (let i = 0; i < 100; i++) {
    tp.padMove(st, c, 3, 1, i * 10, k.emit);
    tp.padWheel(st, c, 0, -5, 0, false, i * 10);
  }
  assert.equal(tp.padTick(st, c, 2000, 0.016, k.emit), out);
  tp.padReset(st);
  assert.equal(st.lever, 0);
  assert.equal(st.steerPos, 0);
  assert.ok(PAD.LONG2_MS === 600 && PAD.TAP_MS === 180 && PAD.FLICK_PX === 70);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
