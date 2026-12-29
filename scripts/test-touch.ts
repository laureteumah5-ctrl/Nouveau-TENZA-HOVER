// Touch controls (npm test): the gesture recogniser of touchGestures.ts, pure
// functions fed timestamped finger events (no browser): joystick dead zone and
// curve, taps vs holds vs swipes, double tap, the left half (throttle lever,
// boost: double tap, double tap held), the right half (steering below, camera
// above, double tap = jump), the automatic acceleration, pinch, finger counts,
// left-handed zones, the top band, the tilt per screen orientation, on foot
// (left = walk, right = look) and the free camera.
import assert from 'node:assert/strict';
const g = await import('../src/game/engine/touchGestures');
const { TOUCH } = g;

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

type Cfg = import('../src/game/engine/touchGestures').GestureConfig;
const W = 800, H = 400;
const cfg = (o: Partial<Cfg> = {}): Cfg => ({
  width: W, height: H, mode: 'ride', leftHanded: false, sensitivity: 1, tilt: false, autoAccel: true, interactAvailable: false, speedKmh: 0, ...o,
});
type Ev = { kind: 'down' | 'move' | 'up' | 'cancel' | 'tick'; id?: number; x?: number; y?: number; t: number };
const tap = (id: number, x: number, y: number, t: number, ms = 80): Ev[] => [{ kind: 'down', id, x, y, t }, { kind: 'up', id, x, y, t: t + ms }];
/** Two fingers moving together by (dx, dy), in small steps like real touch events. */
const together = (a: [number, number, number], b: [number, number, number], dx: number, dy: number, t0: number, steps = 8): Ev[] => {
  const ev: Ev[] = [];
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    ev.push({ kind: 'move', id: a[0], x: a[1] + dx * k, y: a[2] + dy * k, t: t0 + i * 16 });
    ev.push({ kind: 'move', id: b[0], x: b[1] + dx * k, y: b[2] + dy * k, t: t0 + i * 16 + 4 });
  }
  return ev;
};
// Steering half (right) and action half (left), below the top band and outside the middle third
const S = { x: 640, y: 260 }, A = { x: 160, y: 260 };
const noop = () => {};

console.log('Commandes tactiles');

await test('joystick : zone morte de 8 px, plein braquage à 70 px / sensibilité, courbe douce (x^1,5)', () => {
  assert.equal(g.stickAxis(0), 0);
  assert.equal(g.stickAxis(8), 0);
  assert.equal(g.stickAxis(-8), 0);
  assert.equal(g.stickAxis(70), 1);
  assert.equal(g.stickAxis(-200), -1);
  const half = g.stickAxis(8 + (70 - 8) / 2);
  assert.ok(Math.abs(half - Math.pow(0.5, 1.5)) < 1e-9, `curve (${half})`);
  assert.equal(g.stickAxis(35, 2), 1, 'twice as sensitive: full at 35 px');
  assert.ok(g.stickAxis(70, 0.5) < 1, 'half as sensitive: not full at 70 px');
});

await test('tablette : les distances du doigt grandissent avec l’écran (×1 sur téléphone, ×1,5 au plus) — joystick, levier, tap, double tap', () => {
  assert.equal(g.screenScale(844, 390), 1, 'phone');
  assert.equal(g.screenScale(390, 844), 1, 'phone in portrait');
  assert.ok(Math.abs(g.screenScale(1180, 820) - 1.5) < 1e-9, 'big tablet: capped');
  assert.ok(Math.abs(g.screenScale(1024, 600) - 600 / 420) < 1e-9, 'small tablet');
  assert.equal(g.stickAxis(105, 1, 1.5), 1, 'full lock at 105 px on a tablet');
  assert.ok(g.stickAxis(70, 1, 1.5) < 1, 'not yet at 70 px');
  const tab = cfg({ width: 1180, height: 820 });
  const slide = (c: Cfg, dy: number): Ev[] => [{ kind: 'down', id: 1, x: 200, y: 600, t: 0 }, { kind: 'move', id: 1, x: 200, y: 600 + dy / 2, t: 100 }, { kind: 'move', id: 1, x: 200, y: 600 + dy, t: 200 }, { kind: 'up', id: 1, x: 200, y: 600 + dy, t: 220 }];
  // the same 132 px swipe: 6 notches on a phone, 4 on a tablet (33 px each)
  assert.equal(g.takeLever(g.recognize(cfg(), slide(cfg(), -132)).state), 6);
  assert.equal(g.takeLever(g.recognize(tab, slide(tab, -132)).state), 4);
  // a tap that moves 15 px still counts on a tablet (slop 18 px), a double tap 80 px apart too
  const wobbly: Ev[] = [{ kind: 'down', id: 1, x: 900, y: 500, t: 0 }, { kind: 'move', id: 1, x: 915, y: 500, t: 40 }, { kind: 'up', id: 1, x: 915, y: 500, t: 90 },
    { kind: 'down', id: 2, x: 980, y: 500, t: 200 }, { kind: 'up', id: 2, x: 980, y: 500, t: 260 }];
  assert.deepEqual(g.recognize(tab, wobbly).intents, ['jump']);
});

await test('direction : le pouce posé à droite fait un joystick invisible ; relâché, retour à 0 en ~0,1 s', () => {
  const r = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: S.x, y: S.y, t: 0 },
    { kind: 'move', id: 1, x: S.x + 70, y: S.y, t: 50 },
    { kind: 'tick', t: 60 },
  ]);
  assert.equal(r.out.steer, 1, 'full right');
  g.gestureEvent(r.state, cfg(), 'move', 1, S.x - 30, S.y, 80, noop);
  g.gestureTick(r.state, cfg(), 90, 0.016, noop);
  assert.ok(r.out.steer < 0 && r.out.steer > -1, `partly left (${r.out.steer})`);
  g.gestureEvent(r.state, cfg(), 'up', 1, S.x - 30, S.y, 100, noop);
  g.gestureTick(r.state, cfg(), 150, 0.05, noop);
  assert.ok(Math.abs(r.out.steer) < Math.abs(g.stickAxis(-30)) * 0.5, 'relaxing');
  g.gestureTick(r.state, cfg(), 200, 0.05, noop);
  assert.equal(r.out.steer, 0, 'back to 0 after 0.1 s');
  // the action half does not steer
  const a = g.recognize(cfg(), [{ kind: 'down', id: 1, x: A.x, y: A.y, t: 0 }, { kind: 'move', id: 1, x: A.x + 70, y: A.y, t: 50 }, { kind: 'tick', t: 60 }]);
  assert.equal(a.out.steer, 0);
});

await test('tap court vs appui long vs glissement : seul le tap compte comme un tap', () => {
  // a double tap on the action half = boost, only if both are real taps
  assert.deepEqual(g.recognize(cfg(), [...tap(1, A.x, A.y, 0, 120), ...tap(2, A.x, A.y, 250, 100)]).intents, ['boostBurst']);
  assert.deepEqual(g.recognize(cfg(), [...tap(1, A.x, A.y, 0, 450), ...tap(2, A.x, A.y, 520, 100)]).intents, [], 'the first one held too long');
  assert.deepEqual(g.recognize(cfg(), [
    { kind: 'down', id: 1, x: A.x, y: A.y, t: 0 }, { kind: 'move', id: 1, x: A.x + 40, y: A.y, t: 50 }, { kind: 'up', id: 1, x: A.x + 40, y: A.y, t: 100 },
    ...tap(2, A.x, A.y, 200, 80),
  ]).intents, [], 'the first one moved');
});

await test('double tap à gauche = boost ; double tap à droite = saut, sur la planche comme à pied (en haut aussi) ; trop espacés ou dans deux moitiés = rien', () => {
  assert.deepEqual(g.recognize(cfg(), [...tap(1, A.x, A.y, 0), ...tap(2, A.x + 10, A.y, 200)]).intents, ['boostBurst']);
  assert.deepEqual(g.recognize(cfg(), [...tap(1, S.x, S.y, 0), ...tap(2, S.x, S.y + 10, 200)]).intents, ['jump']);
  assert.deepEqual(g.recognize(cfg(), [...tap(1, S.x, 100, 0), ...tap(2, S.x, 105, 200)]).intents, ['jump'], 'in the camera part too');
  assert.deepEqual(g.recognize(cfg({ mode: 'walk' }), [...tap(1, S.x, S.y, 0), ...tap(2, S.x, S.y + 10, 200)]).intents, ['jump']);
  assert.deepEqual(g.recognize(cfg({ mode: 'walk' }), [...tap(1, A.x, A.y, 0), ...tap(2, A.x, A.y, 200)]).intents, [], 'on foot the left half walks');
  assert.deepEqual(g.recognize(cfg(), [...tap(1, A.x, A.y, 0), ...tap(2, A.x, A.y, 600)]).intents, []);
  assert.deepEqual(g.recognize(cfg(), [...tap(1, A.x, A.y, 0), ...tap(2, S.x, S.y, 150)]).intents, [], 'not in the same half');
});

await test('double tap maintenu à gauche = boost tant que le doigt reste (il bouge aussi le levier) ; un doigt posé seul ou à pied = pas de boost', () => {
  const st = g.createGestureState();
  const c = cfg();
  const got: string[] = [];
  const emit = (i: string) => got.push(i);
  g.gestureEvent(st, c, 'down', 1, A.x, A.y, 0, emit);
  g.gestureEvent(st, c, 'up', 1, A.x, A.y, 80, emit);
  g.gestureEvent(st, c, 'down', 2, A.x + 5, A.y, 200, emit);
  g.gestureTick(st, c, 600, 0.016, emit);
  assert.equal(st.out.boost, true, 'held: boost');
  g.gestureEvent(st, c, 'move', 2, A.x + 5, A.y - 44, 700, emit);
  assert.equal(g.takeLever(st), 2, 'and it still moves the lever');
  g.gestureEvent(st, c, 'up', 2, A.x + 5, A.y - 44, 900, emit);
  g.gestureTick(st, c, 910, 0.016, emit);
  assert.equal(st.out.boost, false, 'let go: no more boost');
  assert.deepEqual(got, [], 'no burst for a held second tap');
  const rest = g.recognize(c, [{ kind: 'down', id: 1, x: A.x, y: A.y, t: 0 }, { kind: 'tick', t: 900 }]);
  assert.equal(rest.out.boost, false, 'the lever finger resting there');
  const foot = g.recognize(cfg({ mode: 'walk' }), [...tap(1, A.x, A.y, 0), { kind: 'down', id: 2, x: A.x, y: A.y, t: 200 }, { kind: 'tick', t: 600 }]);
  assert.equal(foot.out.boost, false);
});

await test('moitié gauche glissée ↑ / ↓ = levier des gaz cran par cran comme la molette (22 px par cran), même vite ; double tap à droite = saut', () => {
  const slide = (y1: number, ms: number, steps = 10): Ev[] => {
    const ev: Ev[] = [{ kind: 'down', id: 1, x: A.x, y: 300, t: 0 }];
    for (let i = 1; i <= steps; i++) ev.push({ kind: 'move', id: 1, x: A.x, y: 300 + ((y1 - 300) * i) / steps, t: (ms * i) / steps });
    ev.push({ kind: 'up', id: 1, x: A.x, y: y1, t: ms + 20 });
    return ev;
  };
  // up 110 px: 5 notches (62.5 %), no jump, slow or quick
  for (const ms of [600, 120]) {
    const up = g.recognize(cfg(), slide(190, ms, 4));
    assert.deepEqual(up.intents, [], `no jump (${ms} ms)`);
    assert.equal(g.takeLever(up.state), 5, `${ms} ms`);
    assert.equal(g.takeLever(up.state), 0, 'taken once');
  }
  // down 66 px: -3 notches (below 0 %: brake, then reverse, like the wheel)
  assert.equal(g.takeLever(g.recognize(cfg(), slide(366, 600)).state), -3);
  // the notches come while the finger moves, not at the end
  const st = g.createGestureState();
  const emit = () => undefined;
  g.gestureEvent(st, cfg(), 'down', 1, A.x, 300, 0, emit);
  g.gestureEvent(st, cfg(), 'move', 1, A.x, 250, 60, emit);
  assert.equal(g.takeLever(st), 2);
  // not on foot (the left half walks there), nor with a small move (a tap)
  const foot = g.recognize(cfg({ mode: 'walk' }), slide(190, 120, 4));
  assert.equal(g.takeLever(foot.state), 0);
  assert.deepEqual(foot.intents, []);
  assert.equal(g.takeLever(g.recognize(cfg(), slide(290, 100)).state), 0);
  // the jump on the board: a double tap on the drive half
  assert.deepEqual(g.recognize(cfg(), [...tap(1, S.x, S.y, 0), ...tap(2, S.x, S.y + 10, 200)]).intents, ['jump']);
});

await test('côté droit : le pouce en bas ne fait que diriger (ni gaz ni frein), en haut il tourne la caméra ; accélération auto en option tant qu’aucun doigt n’est à gauche', () => {
  const c = cfg({ autoAccel: false, speedKmh: 30 });
  const m = g.recognize(c, [{ kind: 'tick', t: 0 }]);
  assert.equal(m.out.throttle, 0, 'nothing by itself');
  g.gestureEvent(m.state, c, 'down', 1, S.x, 300, 10, noop);
  g.gestureEvent(m.state, c, 'move', 1, S.x + 70, 300 - 90, 600, noop);
  g.gestureTick(m.state, c, 620, 0.02, noop);
  assert.equal(m.out.steer, 1, 'slid right: steering');
  assert.ok((m.out.throttle as number) === 0 && (m.out.brake as number) === 0, 'slid up: no throttle (the speed is on the left)');
  g.gestureEvent(m.state, c, 'move', 1, S.x, 300 + 60, 700, noop);
  g.gestureTick(m.state, c, 720, 0.02, noop);
  assert.equal(m.out.brake, 0, 'slid down: no brake');
  // the upper part of the right half: the camera, not the steering
  const cam = g.recognize(c, [{ kind: 'down', id: 1, x: S.x, y: 120, t: 0 }, { kind: 'move', id: 1, x: S.x + 60, y: 110, t: 80 }, { kind: 'tick', t: 90 }]);
  assert.equal(cam.out.steer, 0);
  assert.deepEqual(g.takeLook(cam.state, { dx: 0, dy: 0 }), { dx: 60, dy: -10 });
  // the steering thumb resting and a finger turning the camera above it: both work
  const both = g.recognize(c, [
    { kind: 'down', id: 1, x: S.x, y: 320, t: 0 }, { kind: 'tick', t: 600 },
    { kind: 'down', id: 2, x: 700, y: 110, t: 1000 }, { kind: 'move', id: 2, x: 650, y: 110, t: 1050 },
    { kind: 'move', id: 1, x: S.x + 70, y: 320, t: 1060 }, { kind: 'tick', t: 1070 },
  ]);
  assert.equal(both.out.steer, 1, 'the resting thumb keeps steering');
  assert.equal(g.takeLook(both.state, { dx: 0, dy: 0 }).dx, -50, 'the camera turned');
  // the automatic acceleration (option): open while no finger is on the left half
  const auto = cfg({ autoAccel: true, speedKmh: 30 });
  const r = g.recognize(auto, [{ kind: 'tick', t: 0 }]);
  assert.equal(r.out.throttle, 1, 'auto acceleration');
  g.gestureEvent(r.state, auto, 'down', 2, S.x, 300, 50, noop);
  g.gestureEvent(r.state, auto, 'move', 2, S.x, 360, 100, noop);
  g.gestureTick(r.state, auto, 110, 0.01, noop);
  assert.equal(r.out.throttle, 1, 'the steering thumb does not brake');
  g.gestureEvent(r.state, auto, 'down', 1, A.x, A.y, 200, noop);
  g.gestureTick(r.state, auto, 300, 0.1, noop);
  assert.equal(r.out.throttle, 0, 'a finger on the left half: the speed by hand (the lever)');
  g.gestureEvent(r.state, auto, 'up', 1, A.x, A.y, 900, noop);
  g.gestureTick(r.state, auto, 910, 0.01, noop);
  assert.equal(r.out.throttle, 1, 'let go: open again');
});

await test('deux doigts : pincer = zoom (échelle), glisser à droite = orbite de la caméra', () => {
  const pinch = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 350, y: 250, t: 0 }, { kind: 'down', id: 2, x: 450, y: 250, t: 30 },
    { kind: 'move', id: 1, x: 300, y: 250, t: 80 }, { kind: 'move', id: 2, x: 500, y: 250, t: 90 },
  ]);
  const scale = g.takePinch(pinch.state);
  assert.ok(Math.abs(scale - 2) < 0.05, `fingers twice as far apart (${scale.toFixed(2)})`);
  assert.equal(g.takePinch(pinch.state), 1, 'consumed');
  assert.equal(pinch.out.steer, 0, 'a pinch does not steer');
  const orbit = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 580, y: 250, t: 0 }, { kind: 'down', id: 2, x: 650, y: 260, t: 300 },
    ...together([1, 580, 250], [2, 650, 260], 40, 0, 320),
  ]);
  const look = g.takeLook(orbit.state, { dx: 0, dy: 0 });
  assert.ok(look.dx > 15, `camera turned (${look.dx})`);
  assert.equal(orbit.out.steer, 0, 'the orbit does not steer');
});

await test('deux doigts à gauche : vers le haut = boost maintenu, immobiles > 500 ms = klaxon tant qu’ils restent', () => {
  const up = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 120, y: 330, t: 0 }, { kind: 'down', id: 2, x: 200, y: 330, t: 20 },
    ...together([1, 120, 330], [2, 200, 330], 0, -60, 40),
  ]);
  assert.equal(up.out.boost, true);
  g.gestureEvent(up.state, cfg(), 'up', 1, 120, 270, 400, noop);
  assert.equal(up.out.boost, false, 'let go: no more boost');
  const horn = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 120, y: 300, t: 0 }, { kind: 'down', id: 2, x: 200, y: 300, t: 20 },
    { kind: 'tick', t: 400 }, { kind: 'tick', t: 600 },
  ]);
  assert.deepEqual(horn.intents, ['hornOn']);
  assert.equal(horn.out.horn, true);
  const ends: string[] = [];
  g.gestureEvent(horn.state, cfg(), 'up', 2, 200, 300, 900, (i) => ends.push(i));
  assert.deepEqual(ends, ['hornOff']);
  assert.equal(horn.out.horn, false);
});

await test('nombre de doigts : tap à trois doigts = vue ; quatre doigts = pause ; les deux pouces posés ensemble ne font pas une paire', () => {
  assert.deepEqual(g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 300, y: 250, t: 0 }, { kind: 'down', id: 2, x: 400, y: 250, t: 10 }, { kind: 'down', id: 3, x: 500, y: 250, t: 20 },
    { kind: 'up', id: 1, x: 300, y: 250, t: 120 }, { kind: 'up', id: 2, x: 400, y: 250, t: 130 }, { kind: 'up', id: 3, x: 500, y: 250, t: 140 },
  ]).intents, ['view']);
  assert.deepEqual(g.recognize(cfg(), [1, 2, 3, 4].map((id) => ({ kind: 'down' as const, id, x: 100 + id * 120, y: 250, t: id * 10 }))).intents, ['pause']);
  // both thumbs landing together, far apart: steering still works
  const thumbs = g.recognize(cfg(), [
    { kind: 'down', id: 1, x: 700, y: 300, t: 0 }, { kind: 'down', id: 2, x: 100, y: 300, t: 40 },
    { kind: 'move', id: 1, x: 770, y: 300, t: 100 }, { kind: 'tick', t: 110 },
  ]);
  assert.equal(thumbs.out.steer, 1);
});

await test('gaucher : moitiés inversées ; bande haute (15 %) ignorée ; glisser depuis le bord haut = pause', () => {
  assert.equal(g.zoneOf(700, 300, { width: W, height: H, leftHanded: false }), 'steer');
  assert.equal(g.zoneOf(100, 300, { width: W, height: H, leftHanded: false }), 'action');
  assert.equal(g.zoneOf(100, 300, { width: W, height: H, leftHanded: true }), 'steer');
  assert.equal(g.zoneOf(700, 300, { width: W, height: H, leftHanded: true }), 'action');
  assert.equal(g.zoneOf(400, H * 0.1, { width: W, height: H, leftHanded: false }), 'top');
  const lefty = g.recognize(cfg({ leftHanded: true }), [{ kind: 'down', id: 1, x: 160, y: 300, t: 0 }, { kind: 'move', id: 1, x: 230, y: 300, t: 50 }, { kind: 'tick', t: 60 }]);
  assert.equal(lefty.out.steer, 1, 'the left thumb steers');
  assert.deepEqual(g.recognize(cfg({ leftHanded: true }), [...tap(1, 640, 260, 0), ...tap(2, 645, 260, 150)]).intents, ['boostBurst'], 'actions on the right');
  assert.deepEqual(g.recognize(cfg(), [...tap(1, 160, 30, 0), ...tap(2, 165, 30, 150)]).intents, [], 'taps in the top band do nothing');
  assert.deepEqual(g.recognize(cfg(), [{ kind: 'down', id: 1, x: 400, y: 5, t: 0 }, { kind: 'move', id: 1, x: 400, y: 90, t: 150 }]).intents, ['pause']);
});

await test('tablette tenue à deux mains : un doigt ou une paume posé qui ne bouge pas ne vole pas la direction ; le pouce arrivé après dirige', () => {
  const tab = cfg({ width: 1180, height: 820 });
  // a palm resting on the right half since t=0, the thumb lands at t=1000 and slides right
  const r = g.recognize(tab, [
    { kind: 'down', id: 1, x: 1150, y: 700, t: 0 }, { kind: 'tick', t: 500 },
    { kind: 'down', id: 2, x: 950, y: 550, t: 1000 },
    { kind: 'move', id: 2, x: 1010, y: 550, t: 1040 }, { kind: 'move', id: 2, x: 1110, y: 550, t: 1080 }, { kind: 'tick', t: 1100 },
  ]);
  assert.equal(r.out.steer, 1, 'the thumb steers');
  assert.equal(r.state.pairA, -1, 'no pair (no camera orbit)');
  // a resting left palm and the left thumb: the lever, not the horn
  const l = g.recognize(tab, [
    { kind: 'down', id: 1, x: 20, y: 700, t: 0 },
    { kind: 'down', id: 2, x: 200, y: 600, t: 1000 }, { kind: 'move', id: 2, x: 200, y: 550, t: 1050 }, { kind: 'tick', t: 2000 },
  ]);
  assert.equal(l.out.horn, false);
  assert.equal(g.takeLever(l.state), 1);
  // the thumb steering and a stray finger landing later on that half: the thumb keeps steering
  const k = g.recognize(tab, [
    { kind: 'down', id: 1, x: 950, y: 550, t: 0 }, { kind: 'move', id: 1, x: 1100, y: 550, t: 60 },
    { kind: 'down', id: 2, x: 1150, y: 750, t: 1000 }, { kind: 'tick', t: 1020 },
  ]);
  assert.equal(k.out.steer, 1);
  // two fingers landing together on the right half: still the camera orbit / pinch pair
  const p = g.recognize(tab, [{ kind: 'down', id: 1, x: 900, y: 400, t: 0 }, { kind: 'down', id: 2, x: 1000, y: 400, t: 120 }]);
  assert.ok(p.state.pairA >= 0);
});

await test('tap au centre = interagir quand c’est possible (pas de boost alors)', () => {
  const c = cfg({ interactAvailable: true });
  assert.deepEqual(g.recognize(c, tap(1, 380, 250, 0)).intents, ['interact']);
  assert.deepEqual(g.recognize(c, [...tap(1, 350, 250, 0), ...tap(2, 350, 250, 150)]).intents, ['interact', 'interact'], 'no boost from the middle');
  assert.deepEqual(g.recognize(cfg({ interactAvailable: false }), tap(1, 380, 250, 0)).intents, []);
  assert.deepEqual(g.recognize(c, [...tap(1, A.x, A.y, 0), ...tap(2, A.x, A.y, 150)]).intents, ['boostBurst'], 'outside the middle third');
});

await test('gyroscope : inclinaison selon l’orientation (90 / 270 / portrait), zone morte 3°, plein braquage à 25°', () => {
  assert.equal(g.tiltAngle(12, 4, 90), 12);
  assert.equal(g.tiltAngle(12, 4, 270), -12);
  assert.equal(g.tiltAngle(12, 4, -90), -12);
  assert.equal(g.tiltAngle(12, 4, 0), 4);
  assert.equal(g.tiltAngle(12, 4, 180), -4);
  assert.equal(g.tiltSteer(2, 0), 0, 'dead zone');
  assert.equal(g.tiltSteer(25, 0), 1);
  assert.equal(g.tiltSteer(-40, 0), -1);
  assert.ok(Math.abs(g.tiltSteer(14, 0) - (14 - 3) / 22) < 1e-9);
  assert.equal(g.tiltSteer(15, 15), 0, 'relative to the calibrated zero');
  assert.equal(g.tiltSteer(12.5 + 10, 10, 2), 1, 'more sensitive: full at 12.5°');
  // smoothing ~80 ms
  const v = g.smooth(0, 1, 0.08, 0.08);
  assert.ok(Math.abs(v - (1 - Math.exp(-1))) < 1e-9);
  // tilt on: the thumb slid sideways still steers (it wins over the tilt), held still it leaves the tilt be;
  // a two-finger tap there recalibrates
  const t = g.recognize(cfg({ tilt: true }), [{ kind: 'down', id: 1, x: S.x, y: S.y, t: 0 }, { kind: 'move', id: 1, x: S.x + 70, y: S.y, t: 40 }, { kind: 'tick', t: 50 }]);
  assert.equal(t.out.steer, 1);
  const still = g.recognize(cfg({ tilt: true }), [{ kind: 'down', id: 1, x: S.x, y: S.y, t: 0 }, { kind: 'move', id: 1, x: S.x, y: S.y - 40, t: 40 }, { kind: 'tick', t: 50 }]);
  assert.equal(still.out.steer, 0);
  assert.deepEqual(g.recognize(cfg({ tilt: true }), [
    { kind: 'down', id: 1, x: 600, y: 250, t: 0 }, { kind: 'down', id: 2, x: 680, y: 250, t: 20 },
    { kind: 'up', id: 1, x: 600, y: 250, t: 120 }, { kind: 'up', id: 2, x: 680, y: 250, t: 130 },
  ]).intents, ['calibrate']);
});

await test('à pied : joystick 2 axes à gauche, regarder à droite, tap à deux doigts = caméra derrière ; caméra libre : voler à gauche, monter à deux doigts, tap à 2 / 3 doigts', () => {
  const walk = g.recognize(cfg({ mode: 'walk' }), [{ kind: 'down', id: 1, x: A.x, y: A.y, t: 0 }, { kind: 'move', id: 1, x: A.x + 20, y: A.y - 70, t: 50 }, { kind: 'tick', t: 60 }]);
  assert.equal(walk.out.walkY, 1, 'forwards');
  assert.ok(walk.out.walkX > 0 && walk.out.walkX < 0.2);
  assert.equal(walk.out.steer, 0);
  const look = g.recognize(cfg({ mode: 'walk' }), [{ kind: 'down', id: 1, x: S.x, y: S.y, t: 0 }, { kind: 'move', id: 1, x: S.x - 50, y: S.y + 10, t: 400 }]);
  assert.deepEqual(g.takeLook(look.state, { dx: 0, dy: 0 }), { dx: -50, dy: 10 });
  assert.deepEqual(g.recognize(cfg({ mode: 'walk' }), [
    { kind: 'down', id: 1, x: 600, y: 250, t: 0 }, { kind: 'down', id: 2, x: 680, y: 250, t: 20 },
    { kind: 'up', id: 1, x: 600, y: 250, t: 120 }, { kind: 'up', id: 2, x: 680, y: 250, t: 130 },
  ]).intents, ['recenter']);
  const free = g.recognize(cfg({ mode: 'free' }), [{ kind: 'down', id: 1, x: A.x, y: A.y, t: 0 }, { kind: 'move', id: 1, x: A.x - 70, y: A.y, t: 50 }, { kind: 'tick', t: 60 }]);
  assert.equal(free.out.freeX, -1);
  assert.equal(free.out.freeZ, 0);
  const up = g.recognize(cfg({ mode: 'free' }), [
    { kind: 'down', id: 1, x: 120, y: 300, t: 0 }, { kind: 'down', id: 2, x: 200, y: 300, t: 20 },
    ...together([1, 120, 300], [2, 200, 300], 0, -80, 40),
  ]);
  assert.equal(up.out.freeY, 1, 'two fingers up: climb');
  assert.deepEqual(g.recognize(cfg({ mode: 'free' }), [
    { kind: 'down', id: 1, x: 120, y: 300, t: 0 }, { kind: 'down', id: 2, x: 200, y: 300, t: 20 },
    { kind: 'up', id: 1, x: 120, y: 300, t: 120 }, { kind: 'up', id: 2, x: 200, y: 300, t: 130 },
  ]).intents, ['freeCamReset']);
  assert.deepEqual(g.recognize(cfg({ mode: 'free' }), [
    { kind: 'down', id: 1, x: 300, y: 250, t: 0 }, { kind: 'down', id: 2, x: 400, y: 250, t: 10 }, { kind: 'down', id: 3, x: 500, y: 250, t: 20 },
    { kind: 'up', id: 1, x: 300, y: 250, t: 120 }, { kind: 'up', id: 2, x: 400, y: 250, t: 130 }, { kind: 'up', id: 3, x: 500, y: 250, t: 140 },
  ]).intents, ['freeCamExit']);
});

await test('aucune allocation par mouvement : l’état et la sortie restent les mêmes objets', () => {
  const st = g.createGestureState();
  const out = st.out;
  const fingers = st.fingers;
  const c = cfg();
  g.gestureEvent(st, c, 'down', 1, S.x, S.y, 0, noop);
  for (let i = 1; i < 50; i++) g.gestureEvent(st, c, 'move', 1, S.x + i, S.y, i * 16, noop);
  assert.equal(g.gestureTick(st, c, 900, 0.016, noop), out);
  assert.equal(st.fingers, fingers);
  assert.equal(st.fingers.length, TOUCH.MAX_FINGERS);
  g.gestureReset(st, noop);
  assert.equal(st.count, 0);
  assert.equal(st.out.steer, 0);
});

await test('performance mobile : qualité légère au premier lancement, résolution qui baisse sous 40 i/s (jusqu’à 0,6) et remonte au-dessus de 55', async () => {
  const { DynamicResolution, touchDefaultQuality, getQualityProfile } = await import('../src/game/engine/quality');
  assert.equal(touchDefaultQuality(true), 'light');
  assert.equal(touchDefaultQuality(false), 'standard');
  const m = getQualityProfile('mobile');
  assert.ok(m.pixelRatioCap === 1 && !m.shadows && !m.antialias && m.viewDistance <= 400 && m.rainParticles <= 400 && m.trafficMultiplier <= 0.4);
  const d = new DynamicResolution(1.25);
  assert.equal(d.sample(30), false);
  assert.equal(d.sample(30), false);
  assert.equal(d.sample(30), true, 'after 3 s under 40 fps');
  assert.equal(d.ratio, 1.125);
  for (let i = 0; i < 30; i++) d.sample(20);
  assert.equal(d.ratio, 0.6, 'not below 0.6');
  assert.ok(d.atFloor);
  d.sample(48);
  assert.equal(d.sample(60), false, 'the count starts again after a middle second');
  for (let i = 0; i < 3; i++) d.sample(60);
  assert.ok(Math.abs(d.ratio - 0.725) < 1e-9, 'back up a step after 3 s over 55 fps');
  assert.ok(!d.atFloor);
  for (let i = 0; i < 60; i++) d.sample(60);
  assert.equal(d.ratio, 1.25, 'not above the quality\'s own');
  const { sanitizeGameState, createDefaultGameState } = await import('../src/systems/SaveSystem');
  assert.equal(sanitizeGameState({ ...createDefaultGameState(), performanceMode: 'mobile' }).performanceMode, 'mobile');
  const touchSet = sanitizeGameState({ ...createDefaultGameState(), settings: { ...createDefaultGameState().settings, touchControls: 'on', touchSteering: 'tilt', touchSensitivity: 9, touchLeftHanded: true } }).settings;
  assert.deepEqual([touchSet.touchControls, touchSet.touchSteering, touchSet.touchSensitivity, touchSet.touchLeftHanded, touchSet.touchAutoAccel], ['on', 'tilt', 2, true, false]);
  const bad = sanitizeGameState({ ...createDefaultGameState(), settings: { ...createDefaultGameState().settings, touchControls: 'maybe', touchSteering: 'wheel' } as never }).settings;
  assert.deepEqual([bad.touchControls, bad.touchSteering], ['auto', 'swipe']);
});

await test('ordinateur faible : qualité légère au premier lancement selon la machine, qualité baissée d’un cran si ça rame encore à la plus basse résolution', async () => {
  const { AutoQuality, lowerQuality, weakHardwareQuality, QUALITY_ORDER } = await import('../src/game/engine/quality');
  // machine
  assert.equal(weakHardwareQuality({ cores: 16, memoryGb: 8, gpu: 'ANGLE (NVIDIA GeForce RTX 3060)' }), null);
  assert.equal(weakHardwareQuality({ cores: 8, memoryGb: 8, gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)' }), 'light');
  assert.equal(weakHardwareQuality({ cores: 8, memoryGb: 8, gpu: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)' }), null, 'Iris Xe is fine');
  assert.equal(weakHardwareQuality({ cores: 4, memoryGb: 4, gpu: '' }), 'light');
  assert.equal(weakHardwareQuality({ cores: 4, memoryGb: 8, gpu: 'AMD Radeon RX 6600' }), null);
  assert.equal(weakHardwareQuality({ cores: 2, memoryGb: 8 }), 'mobile');
  assert.equal(weakHardwareQuality({ gpu: 'Google SwiftShader' }), 'mobile');
  assert.equal(weakHardwareQuality({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)' }), 'mobile');
  assert.equal(weakHardwareQuality({}), null, 'nothing known: the usual quality');
  // one step lighter, down to mobile
  assert.deepEqual(QUALITY_ORDER, ['mobile', 'light', 'standard', 'high', 'ultra']);
  assert.equal(lowerQuality('ultra'), 'high');
  assert.equal(lowerQuality('light'), 'mobile');
  assert.equal(lowerQuality('mobile'), null);
  // settles 8 s, then 5 s under 26 fps at the lowest resolution
  const a = new AutoQuality();
  for (let i = 0; i < 8; i++) assert.equal(a.sample(10, 1, true), false, 'settling');
  for (let i = 0; i < 4; i++) assert.equal(a.sample(20, 1, true), false);
  assert.equal(a.sample(20, 1, true), true, 'after 5 s');
  for (let i = 0; i < 8; i++) assert.equal(a.sample(10, 1, true), false, 'settles again after a change');
  for (let i = 0; i < 10; i++) assert.equal(a.sample(20, 1, false), false, 'the resolution can still go down: not yet');
  for (let i = 0; i < 4; i++) a.sample(20, 1, true);
  assert.equal(a.sample(40, 1, true), false, 'a fluid second starts the count again');
  for (let i = 0; i < 4; i++) assert.equal(a.sample(20, 1, true), false);
  assert.equal(a.sample(20, 1, true), true);
  a.reset();
  assert.equal(a.sample(10, 1, true), false, 'reset: settles');
});

await test('chaque qualité a son propre rendu : mobile et léger simples, élevé et ultra avec lueur et couleurs', async () => {
  const { QUALITY_ORDER, getQualityLook } = await import('../src/game/engine/quality');
  const looks = QUALITY_ORDER.map((m) => getQualityLook(m));
  // (light ones: nothing worked over, fewer texture samples)
  for (const m of ['mobile', 'light', 'standard'] as const) assert.equal(getQualityLook(m).bloom, 0, `${m}: drawn straight`);
  assert.ok(getQualityLook('mobile').maxAnisotropy < getQualityLook('light').maxAnisotropy);
  assert.equal(getQualityLook('standard').maxAnisotropy, 0, 'standard: as before');
  for (const m of ['high', 'ultra'] as const) {
    const l = getQualityLook(m);
    assert.ok(l.bloom > 0 && l.bloomThreshold > 0.5 && l.bloomThreshold < 0.97, `${m}: lamps glow at night`);
    assert.ok(l.saturation > 1 && l.contrast > 1 && l.vignette > 0, `${m}: graded`);
    assert.ok(l.samples >= 4, `${m}: antialiased`);
  }
  const hi = getQualityLook('high'), ul = getQualityLook('ultra');
  assert.ok(ul.bloomScale > hi.bloomScale && ul.anisotropy > hi.anisotropy && ul.vignette > hi.vignette, 'ultra above high');
  // (no two of them alike)
  assert.equal(new Set(looks.map((l) => JSON.stringify(l))).size, QUALITY_ORDER.length);
});

console.log(`\n${passed} réussis, ${failures.length} échoués`);
if (failures.length) process.exit(1);
