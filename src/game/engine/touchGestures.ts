// Touch gestures, as pure functions: fed timestamped finger events (and a
// clock tick), they keep a small state and give back intents (discrete) and
// controls (continuous). No DOM here, so they are tested without a browser
// (scripts/test-touch.ts); TouchInput.ts feeds them the pointer events.
//
// Screen (landscape only; the halves swapped for left-handed players):
//   left half  = SPEED: slide up / down = the throttle lever, notch by notch
//                like the mouse wheel, however fast the finger goes (it stays
//                where it is put; below 0 % it brakes, then reverses);
//                double tap = boost burst, double tap held = boost as long as
//                the finger stays down, two fingers up = boost held, two
//                fingers held = horn (with the optional automatic acceleration
//                the throttle opens by itself while no finger is on this half)
//   right half = DIRECTION: lower part = invisible joystick where the thumb
//                lands, left / right = steer; upper part (above CAM_SPLIT) =
//                drag to turn the camera; double tap anywhere = jump; two
//                fingers = turn the camera too
//   top band (15 %) = ignored (the HUD's buttons), except a swipe down from the
//                very edge = pause
//   anywhere: pinch = zoom, three-finger tap = view, four fingers = pause,
//             tap in the middle third when something is there = interact
// On foot the left half is a joystick that walks and the right half looks
// around (double tap = jump, two-finger tap = camera behind the rider); in the
// free camera the left joystick flies, the right half looks, two fingers go
// up / down, pinch = speed.
// Finger distances are for a phone; on a bigger screen (a tablet) they grow
// with its short side (screenScale: ×1 up to 420 px, ×1.5 at most), so the
// same thumb movement does the same thing whatever the screen.
// The state is allocated once: nothing is created per finger move.

export type TouchMode = 'ride' | 'walk' | 'free';
export type Zone = 'steer' | 'action' | 'top';
export type Intent =
  | 'jump' | 'boostBurst' | 'view' | 'pause' | 'interact' | 'recenter' | 'calibrate'
  | 'freeCamReset' | 'freeCamExit' | 'hornOn' | 'hornOff';
export type Emit = (i: Intent) => void;

export const TOUCH = {
  /** Top band left to the HUD (share of the height), and the edge a pause swipe starts from (px). */
  TOP_BAND: 0.15,
  EDGE_PX: 20,
  EDGE_SWIPE_PX: 60,
  /** Joystick: dead zone, full deflection (px, divided by the sensitivity), curve exponent. */
  DEAD_PX: 8,
  FULL_PX: 70,
  CURVE: 1.5,
  /** Tap: shorter than this and moving less than the slop. */
  TAP_MS: 200,
  TAP_SLOP: 12,
  /** Double tap: second tap within this time and distance of the first. */
  DOUBLE_MS: 300,
  DOUBLE_PX: 60,
  /** Riding: above this share of the height the right half turns the camera, below it steers. */
  CAM_SPLIT: 0.45,
  /** Left half slid up / down: one throttle notch (12.5 %, like a mouse wheel notch) per this many px. */
  LEVER_PX: 22,
  /** Two fingers: held this long = horn; distance change = pinch; centre moved up = boost held. */
  LONG_MS: 500,
  PINCH_PX: 24,
  DRAG_PX: 12,
  BOOST_UP_PX: 40,
  /** Two fingers that land this close in time form a pair even across zones. */
  PAIR_MS: 150,
  /** In one half, two fingers are a pair only if the second lands this soon after the first (ms):
   *  later, the first is a resting finger or a palm (holding a tablet), and the new one drives. */
  PAIR_LATE_MS: 400,
  PAIR_SPAN: 0.3,
  /** Three-finger tap: all up within this time, little movement. */
  MULTI_TAP_MS: 350,
  MULTI_SLOP: 30,
  /** Steering back to 0 after the thumb lifts (time constant, s: ~0.1 s to settle). */
  RELAX_S: 0.033,
  /** Tilt: dead zone and full lock (degrees, the full lock divided by the sensitivity). */
  TILT_DEAD: 3,
  TILT_FULL: 25,
  MAX_FINGERS: 5,
  /** Screen short side (px) the distances above are made for, and the most they grow on a tablet. */
  REF_SIDE: 420,
  MAX_SCALE: 1.5,
};

/** How much bigger the finger distances are on this screen: 1 on a phone, up to 1.5 on a large tablet. */
export function screenScale(width: number, height: number): number {
  const side = Math.min(width, height);
  return Math.max(1, Math.min(TOUCH.MAX_SCALE, side / TOUCH.REF_SIDE));
}

export interface GestureConfig {
  width: number;
  height: number;
  mode: TouchMode;
  leftHanded: boolean;
  /** 0.5 … 2: higher = less finger travel for full lock. */
  sensitivity: number;
  /** Steering by tilting the device: the drive thumb does not steer (it still goes / slows down). */
  tilt: boolean;
  autoAccel: boolean;
  /** Something to interact with (station, NPC, board) or stopped on the board. */
  interactAvailable: boolean;
  speedKmh: number;
}

/** What a finger does: steering / walking joystick, camera, throttle lever. */
type Role = 'stick' | 'look' | 'lever';

interface Finger {
  active: boolean;
  id: number;
  zone: Zone;
  role: Role;
  x0: number; y0: number; t0: number;
  x: number; y: number;
  maxMove: number;
  /** Fresh from the screen edge (pause swipe). */
  edge: boolean;
  /** Part of the two-finger pair (no single-finger role). */
  paired: boolean;
  /** Second tap of a double tap on the speed half, held: boost while it stays down. */
  boostHold: boolean;
  fired: boolean;
  /** Throttle lever: px slid since the last notch. */
  leverAcc: number;
}

export interface TouchControls {
  steer: number;
  /** Throttle 0 … 1 and brake 0 … 1. */
  throttle: number;
  brake: number;
  boost: boolean;
  horn: boolean;
  walkX: number;
  walkY: number;
  /** Free camera: x = sideways, y = up, z = forwards. */
  freeX: number;
  freeY: number;
  freeZ: number;
}

export interface GestureState {
  fingers: Finger[];
  count: number;
  /** Fingers down since the screen was last empty, when it started and how far they went. */
  maxCount: number;
  seqT0: number;
  seqMove: number;
  fourFired: boolean;
  stickId: number;
  stickX: number;
  stickY: number;
  holdId: number;
  /** Two-finger pair. */
  pairA: number;
  pairB: number;
  pairZone: Zone | 'both';
  pairT0: number;
  pairMode: 'none' | 'pinch' | 'drag';
  pairDist0: number;
  pairDist: number;
  pairCx0: number;
  pairCy0: number;
  pairCx: number;
  pairCy: number;
  pairMoved: boolean;
  /** Two fingers slid up on the speed half: boost held while they stay. */
  pairBoost: boolean;
  /** Fingers that came down after the pair formed (then it is not a two-finger tap). */
  pairJoined: number;
  /** Accumulated camera look (px) and pinch (scale factor), consumed by the engine. */
  lookDX: number;
  lookDY: number;
  pinch: number;
  /** Throttle lever notches (+ = up), consumed by the engine like mouse wheel notches. */
  lever: number;
  lastTapT: number;
  lastTapX: number;
  lastTapY: number;
  lastTapZone: Zone;
  out: TouchControls;
}

export function createGestureState(): GestureState {
  const fingers: Finger[] = [];
  for (let i = 0; i < TOUCH.MAX_FINGERS; i++) {
    fingers.push({ active: false, id: -1, zone: 'steer', role: 'stick', x0: 0, y0: 0, t0: 0, x: 0, y: 0, maxMove: 0, edge: false, paired: false, boostHold: false, fired: false, leverAcc: 0 });
  }
  return {
    fingers, count: 0, maxCount: 0, seqT0: 0, seqMove: 0, fourFired: false,
    stickId: -1, stickX: 0, stickY: 0, holdId: -1,
    pairA: -1, pairB: -1, pairZone: 'steer', pairT0: 0, pairMode: 'none', pairDist0: 0, pairDist: 0, pairCx0: 0, pairCy0: 0, pairCx: 0, pairCy: 0, pairMoved: false, pairBoost: false, pairJoined: 0,
    lookDX: 0, lookDY: 0, pinch: 1, lever: 0, lastTapT: -1e9, lastTapX: 0, lastTapY: 0, lastTapZone: 'steer',
    out: { steer: 0, throttle: 0, brake: 0, boost: false, horn: false, walkX: 0, walkY: 0, freeX: 0, freeY: 0, freeZ: 0 },
  };
}

// --- Small pure helpers ---------------------------------------------------------------------

/** Which zone a point is in: direction on the right, speed on the left (swapped for left-handed players). */
export function zoneOf(x: number, y: number, cfg: Pick<GestureConfig, 'width' | 'height' | 'leftHanded'>): Zone {
  if (y < cfg.height * TOUCH.TOP_BAND) return 'top';
  const right = x >= cfg.width / 2;
  return right !== cfg.leftHanded ? 'steer' : 'action';
}

/**
 * What a finger landing there does: riding, the lower right steers and the
 * upper right turns the camera, the left half is the throttle lever; on foot
 * and in the free camera the left half is the joystick and the right half looks.
 */
export function roleOf(zone: Exclude<Zone, 'top'>, y: number, cfg: Pick<GestureConfig, 'height' | 'mode'>): Role {
  if (cfg.mode === 'ride') {
    if (zone === 'action') return 'lever';
    return y >= cfg.height * TOUCH.CAM_SPLIT ? 'stick' : 'look';
  }
  return zone === 'action' ? 'stick' : 'look';
}

/** Invisible joystick axis: dead zone, then a soft curve up to full deflection. */
export function stickAxis(d: number, sensitivity = 1, scale = 1): number {
  const a = Math.abs(d);
  const dead = TOUCH.DEAD_PX * scale;
  if (a <= dead) return 0;
  const full = (TOUCH.FULL_PX * scale) / Math.max(0.5, Math.min(2, sensitivity));
  const k = Math.min(1, (a - dead) / Math.max(1, full - dead));
  return Math.sign(d) * Math.pow(k, TOUCH.CURVE);
}

/** Steering going back to 0 once the thumb lifts (exponential, ~0.1 s). */
export function relax(v: number, dt: number): number {
  const r = v * Math.exp(-Math.max(0, dt) / TOUCH.RELAX_S);
  return Math.abs(r) < 0.02 ? 0 : r;
}

/**
 * Sideways tilt of the device (degrees, + = right side down) from the
 * DeviceOrientation angles and the screen orientation angle: landscape uses
 * beta (90: as is, 270 / -90: reversed), portrait gamma (180: reversed).
 */
export function tiltAngle(beta: number, gamma: number, screenAngle: number): number {
  const a = ((Math.round(screenAngle) % 360) + 360) % 360;
  if (a === 90) return beta;
  if (a === 270) return -beta;
  if (a === 180) return -gamma;
  return gamma;
}

/** Steering from the tilt (relative to the calibrated zero): dead zone 3°, full lock at 25° / sensitivity. */
export function tiltSteer(angle: number, zero: number, sensitivity = 1): number {
  let d = angle - zero;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  const a = Math.abs(d);
  if (a <= TOUCH.TILT_DEAD) return 0;
  const full = TOUCH.TILT_FULL / Math.max(0.5, Math.min(2, sensitivity));
  return Math.sign(d) * Math.min(1, (a - TOUCH.TILT_DEAD) / Math.max(1, full - TOUCH.TILT_DEAD));
}

/** Exponential smoothing toward `target` (time constant tau, s). */
export function smooth(v: number, target: number, dt: number, tau: number): number {
  return v + (target - v) * (1 - Math.exp(-Math.max(0, dt) / Math.max(1e-3, tau)));
}

// --- The recogniser ---------------------------------------------------------------------------

const findFinger = (st: GestureState, id: number) => {
  for (const f of st.fingers) if (f.active && f.id === id) return f;
  return null;
};

function pairFingers(st: GestureState): [Finger | null, Finger | null] {
  return [findFinger(st, st.pairA), findFinger(st, st.pairB)];
}

function startPair(st: GestureState, a: Finger, b: Finger, t: number) {
  st.pairA = a.id;
  st.pairB = b.id;
  st.pairZone = a.zone === b.zone ? a.zone : 'both';
  st.pairT0 = t;
  st.pairMode = 'none';
  st.pairMoved = false;
  st.pairJoined = 0;
  a.paired = b.paired = true;
  // their single-finger roles stop (no steering / braking by a pinch)
  if (st.stickId === a.id || st.stickId === b.id) {
    st.stickId = -1;
    st.stickX = st.stickY = 0;
  }
  if (st.holdId === a.id || st.holdId === b.id) st.holdId = -1;
  st.pairDist0 = st.pairDist = Math.hypot(a.x - b.x, a.y - b.y);
  st.pairCx0 = st.pairCx = (a.x + b.x) / 2;
  st.pairCy0 = st.pairCy = (a.y + b.y) / 2;
}

function endPair(st: GestureState, t: number, cfg: GestureConfig, emit: Emit) {
  if (st.pairA < 0) return;
  // a quick two-finger tap
  if (!st.pairMoved && st.pairJoined === 0 && t - st.pairT0 < TOUCH.MULTI_TAP_MS) {
    if (cfg.mode === 'free') emit('freeCamReset');
    else if (cfg.mode === 'walk') emit('recenter');
    else if (st.pairZone === 'steer' && cfg.tilt) emit('calibrate');
  }
  if (st.out.horn) emit('hornOff');
  st.out.horn = false;
  // (the next tick puts the boost back if a double tap is still held)
  st.pairBoost = st.out.boost = false;
  st.out.freeY = 0;
  st.pairA = st.pairB = -1;
}

/** One finger event (t in ms). */
export function gestureEvent(st: GestureState, cfg: GestureConfig, kind: 'down' | 'move' | 'up' | 'cancel', id: number, x: number, y: number, t: number, emit: Emit) {
  if (kind === 'down') {
    if (findFinger(st, id)) return;
    let f: Finger | null = null;
    for (const g of st.fingers) if (!g.active) { f = g; break; }
    if (!f) return;
    f.active = true;
    f.id = id;
    f.zone = zoneOf(x, y, cfg);
    f.x0 = f.x = x;
    f.y0 = f.y = y;
    f.t0 = t;
    f.maxMove = 0;
    f.edge = y <= TOUCH.EDGE_PX;
    f.paired = f.boostHold = f.fired = false;
    f.leverAcc = 0;
    if (st.count === 0) {
      st.maxCount = 0;
      st.seqT0 = t;
      st.seqMove = 0;
      st.fourFired = false;
    }
    st.count++;
    st.maxCount = Math.max(st.maxCount, st.count);
    if (st.count >= 4 && !st.fourFired) {
      st.fourFired = true;
      emit('pause');
      return;
    }
    if (st.pairA >= 0) st.pairJoined++;
    if (f.zone === 'top') return;
    f.role = roleOf(f.zone, y, cfg);
    // A second finger in the same zone landing with the first (or two landing
    // together across the halves) makes a pair
    if (st.pairA < 0) {
      for (const g of st.fingers) {
        if (!g.active || g === f || g.paired || g.zone === 'top') continue;
        // (across the halves only two fingers landing together and close: a pinch, not two thumbs)
        const together = g.zone === f.zone ? t - g.t0 < TOUCH.PAIR_LATE_MS : t - g.t0 < TOUCH.PAIR_MS && Math.hypot(g.x - x, g.y - y) < cfg.width * TOUCH.PAIR_SPAN;
        if (together) {
          startPair(st, g, f, t);
          return;
        }
        // (the steering thumb and a finger turning the camera above it do not compete)
        if (g.zone === f.zone && g.role === f.role) {
          if (g.maxMove < TOUCH.TAP_SLOP * screenScale(cfg.width, cfg.height)) {
            // A finger that has been resting there, still (a palm, the hand
            // holding the tablet): set aside, the new one takes its role
            if (st.stickId === g.id) st.stickId = -1;
            if (st.holdId === g.id) st.holdId = -1;
            g.zone = 'top';
          } else {
            // The thumb there is at work (steering, the lever): the newcomer is the stray one
            f.zone = 'top';
            return;
          }
        }
      }
    }
    if (f.role === 'stick') {
      if (st.stickId < 0) {
        st.stickId = id;
        st.stickX = st.stickY = 0;
      }
    } else if (f.role === 'lever') {
      if (st.holdId < 0) st.holdId = id;
      // Second tap of a double tap, held down: boost as long as it stays
      const k = screenScale(cfg.width, cfg.height);
      if (st.lastTapZone === 'action' && t - st.lastTapT < TOUCH.DOUBLE_MS && Math.hypot(x - st.lastTapX, y - st.lastTapY) < TOUCH.DOUBLE_PX * k) f.boostHold = true;
    }
    return;
  }

  const f = findFinger(st, id);
  if (!f) return;

  if (kind === 'move') {
    const px = f.x, py = f.y;
    f.x = x;
    f.y = y;
    const moved = Math.hypot(x - f.x0, y - f.y0);
    if (moved > f.maxMove) f.maxMove = moved;
    if (moved > st.seqMove) st.seqMove = moved;
    // Swipe down from the very top edge: pause
    const k = screenScale(cfg.width, cfg.height);
    if (f.edge && !f.fired && y - f.y0 > TOUCH.EDGE_SWIPE_PX * k) {
      f.fired = true;
      emit('pause');
      return;
    }
    if (f.paired) {
      const [a, b] = pairFingers(st);
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      if (st.pairMode === 'none') {
        if (Math.abs(d - st.pairDist0) > TOUCH.PINCH_PX * k) st.pairMode = 'pinch';
        else if (Math.hypot(cx - st.pairCx0, cy - st.pairCy0) > TOUCH.DRAG_PX * k) st.pairMode = 'drag';
        if (st.pairMode !== 'none') st.pairMoved = true;
      }
      if (st.pairMode === 'pinch' && st.pairDist > 1 && d > 1) st.pinch *= d / st.pairDist;
      else if (st.pairMode === 'drag') {
        if (cfg.mode === 'free') {
          // two fingers up / down: the free camera climbs / sinks
          st.out.freeY = -stickAxis(cy - st.pairCy0, cfg.sensitivity, k);
        } else if (st.pairZone === 'action' && cfg.mode === 'ride') {
          if (st.pairCy0 - cy > TOUCH.BOOST_UP_PX * k) st.pairBoost = st.out.boost = true;
        } else {
          // two fingers on the steering side (or across): orbit the camera
          st.lookDX += cx - st.pairCx;
          st.lookDY += cy - st.pairCy;
        }
      }
      st.pairDist = d;
      st.pairCx = cx;
      st.pairCy = cy;
      return;
    }
    if (f.zone === 'top') return;
    if (st.stickId === id) {
      const dx = x - f.x0, dy = y - f.y0;
      st.stickX = stickAxis(dx, cfg.sensitivity, k);
      st.stickY = stickAxis(-dy, cfg.sensitivity, k);
      return;
    }
    if (f.role === 'look') {
      // The camera follows the finger (from its last position)
      st.lookDX += x - px;
      st.lookDY += y - py;
      return;
    }
    if (f.role === 'lever' && st.holdId === id) {
      // Slid up / down: the throttle lever, one notch per LEVER_PX (like the
      // mouse wheel), whatever the speed of the finger
      f.leverAcc += py - y;
      const notch = TOUCH.LEVER_PX * k;
      const n = Math.trunc(f.leverAcc / notch);
      if (n !== 0) {
        f.leverAcc -= n * notch;
        st.lever += n;
      }
    }
    return;
  }

  // up / cancel
  const dur = t - f.t0;
  const wasPaired = f.paired;
  f.active = false;
  st.count = Math.max(0, st.count - 1);
  if (wasPaired) endPair(st, t, cfg, emit);
  if (st.stickId === id) {
    st.stickId = -1;
    st.stickX = st.stickY = 0;
  }
  if (st.holdId === id) st.holdId = -1;
  const k = screenScale(cfg.width, cfg.height);
  if (kind === 'up' && !wasPaired && f.zone !== 'top' && dur < TOUCH.TAP_MS && f.maxMove < TOUCH.TAP_SLOP * k && st.maxCount <= 2) {
    tap(st, cfg, f, t, emit);
  }
  // Three fingers tapped together: first / third person (free camera: leave it)
  if (st.count === 0 && st.maxCount === 3 && t - st.seqT0 < TOUCH.MULTI_TAP_MS && st.seqMove < TOUCH.MULTI_SLOP * k) {
    emit(cfg.mode === 'free' ? 'freeCamExit' : 'view');
  }
}

function tap(st: GestureState, cfg: GestureConfig, f: Finger, t: number, emit: Emit) {
  // Something to interact with: a tap in the middle third
  if (cfg.interactAvailable && f.x0 > cfg.width / 3 && f.x0 < (2 * cfg.width) / 3) {
    emit('interact');
    st.lastTapT = -1e9;
    return;
  }
  const double = f.zone === st.lastTapZone && t - st.lastTapT < TOUCH.DOUBLE_MS && Math.hypot(f.x0 - st.lastTapX, f.y0 - st.lastTapY) < TOUCH.DOUBLE_PX * screenScale(cfg.width, cfg.height);
  if (double) {
    // speed half: boost burst · direction half: jump (on the board and on foot)
    if (f.zone === 'action' && cfg.mode === 'ride') emit('boostBurst');
    else if (f.zone === 'steer' && cfg.mode !== 'free') emit('jump');
    st.lastTapT = -1e9;
    return;
  }
  st.lastTapT = t;
  st.lastTapX = f.x0;
  st.lastTapY = f.y0;
  st.lastTapZone = f.zone;
}

/**
 * The clock (t in ms, dt in s): steering relaxes, the brake builds up, the
 * horn comes on with two fingers held, the controls are written to `st.out`.
 */
export function gestureTick(st: GestureState, cfg: GestureConfig, t: number, dt: number, emit: Emit): TouchControls {
  const o = st.out;
  // Two fingers held still in the action zone: the horn
  if (st.pairA >= 0 && cfg.mode === 'ride' && st.pairZone === 'action' && st.pairMode === 'none' && !o.horn && t - st.pairT0 > TOUCH.LONG_MS) {
    o.horn = true;
    emit('hornOn');
  }
  const stick = st.stickId >= 0;
  if (cfg.mode === 'ride') {
    o.walkX = o.walkY = 0;
    o.freeX = o.freeZ = 0;
    // (with the tilt on, the thumb still steers when it is slid sideways: it wins over the tilt)
    if (!cfg.tilt || (stick && st.stickX !== 0)) o.steer = stick ? st.stickX : relax(o.steer, dt);
    else o.steer = 0;
    // The speed is the lever of the left half (the engine reads its notches);
    // with the automatic acceleration the throttle opens by itself while no
    // finger is on that half (a finger there takes the speed back by hand)
    o.brake = 0;
    o.throttle = cfg.autoAccel && st.holdId < 0 ? 1 : 0;
    let held = st.pairBoost;
    for (const f of st.fingers) if (f.active && f.boostHold && f.zone === 'action') held = true;
    o.boost = held;
  } else {
    o.steer = 0;
    o.brake = 0;
    o.throttle = 0;
    o.boost = false;
    const x = stick ? st.stickX : 0, y = stick ? st.stickY : 0;
    if (cfg.mode === 'walk') {
      o.walkX = x;
      o.walkY = y;
      o.freeX = o.freeZ = 0;
    } else {
      o.freeX = x;
      o.freeZ = y;
      o.walkX = o.walkY = 0;
    }
  }
  return o;
}

/** Look (px) and pinch (scale) gathered since the last call. */
export function takeLook(st: GestureState, into: { dx: number; dy: number }) {
  into.dx = st.lookDX;
  into.dy = st.lookDY;
  st.lookDX = st.lookDY = 0;
  return into;
}

/** Throttle lever notches gathered since the last call (+ = up). */
export function takeLever(st: GestureState): number {
  const n = st.lever;
  st.lever = 0;
  return n;
}

export function takePinch(st: GestureState): number {
  const p = st.pinch;
  st.pinch = 1;
  return p;
}

/** Every finger lifted (blur, menu opened): nothing stays held. */
export function gestureReset(st: GestureState, emit: Emit) {
  if (st.out.horn) emit('hornOff');
  for (const f of st.fingers) f.active = false;
  st.count = 0;
  st.stickId = st.holdId = st.pairA = st.pairB = -1;
  st.stickX = st.stickY = 0;
  st.lookDX = st.lookDY = 0;
  st.pinch = 1;
  st.lever = 0;
  st.pairBoost = false;
  const o = st.out;
  o.steer = o.throttle = o.brake = o.walkX = o.walkY = o.freeX = o.freeY = o.freeZ = 0;
  o.boost = o.horn = false;
}

/** Test helper: run a list of timestamped events and return the intents. */
export function recognize(cfg: GestureConfig, events: { kind: 'down' | 'move' | 'up' | 'cancel' | 'tick'; id?: number; x?: number; y?: number; t: number }[], st = createGestureState()) {
  const intents: Intent[] = [];
  const emit: Emit = (i) => intents.push(i);
  let last = events.length ? events[0].t : 0;
  for (const e of events) {
    if (e.kind === 'tick') gestureTick(st, cfg, e.t, (e.t - last) / 1000, emit);
    else gestureEvent(st, cfg, e.kind, e.id ?? 0, e.x ?? 0, e.y ?? 0, e.t, emit);
    last = e.t;
  }
  return { intents, state: st, out: st.out };
}
