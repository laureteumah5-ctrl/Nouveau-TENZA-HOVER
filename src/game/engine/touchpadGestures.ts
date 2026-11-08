// Laptop touchpad gestures, as pure functions: fed timestamped mouse / wheel /
// gesture events (and a clock tick), they keep a small state and give back
// intents and controls. No DOM here: TouchpadInput.ts feeds them, and
// scripts/test-touchpad.ts checks them without a browser. Nothing is
// allocated per event.
//
// The browser sees a touchpad as a mouse: one finger moving = mousemove, a tap
// or a click = button 0, a two-finger tap / click = button 2, a two-finger
// scroll = wheel (small pixel deltas, X and Y), a pinch = wheel with ctrlKey
// (Chrome, Edge, Firefox) or gesturechange with a scale (Safari).
//
// On the board: one finger left / right = a virtual handlebar (it holds while
// the finger rests a moment, then eases back to the centre; finer near the
// centre and at speed, smoothed), slow up / down = camera tilt, a quick flick
// up = jump; two-finger scroll up / down = throttle lever, sideways = turn the
// camera (with lane keeping: one swipe = one lane to that side); click held =
// boost (steer while holding), double tap = boost burst;
// two-finger click ×1 / ×2 / ×3 = throttle 0 / 100 / -100 % (the middle-click
// logic); two-finger click held = the radial menu; tap = interact when
// something is there. On foot: finger = look, click held = walk (double tap
// held = run), two-finger scroll = walk / sidestep. Free camera: finger =
// look, click held = fly forwards, scroll = fly / sidestep, pinch = speed,
// flick up / down with the click held = climb / sink, double tap = reset.
import { wheelNotches, isClassicWheel, type WheelAccumulator } from './middleClick';

export type PadMode = 'ride' | 'walk' | 'free';
export type PadIntent =
  | 'jump' | 'boostBurst' | 'interact' | 'freeCamReset' | 'twoFingerClick'
  | 'radialOpen' | 'radialHover' | 'radialRing' | 'radialSelect' | 'radialCancel'
  | 'laneLeft' | 'laneRight';
export type PadEmit = (i: PadIntent) => void;

export const PAD = {
  /** Handlebar: finger travel for full lock (px, times the sensitivity), dead zone, curve (finer near the centre). */
  STEER_PX: 110,
  DEAD: 0.04,
  CURVE: 1.6,
  /** At speed the same finger travel steers less: up to this much more travel, from SPEED_FROM to SPEED_TO km/h. */
  SPEED_TRAVEL: 0.6,
  SPEED_FROM: 15,
  SPEED_TO: 60,
  /** The handlebar holds while the finger rests this long (ms), then eases back to the centre (time constant, s). */
  RETURN_IDLE_MS: 300,
  RETURN_TAU: 0.18,
  /** Steering smoothed over this time constant (s): no jitter from the touchpad. */
  STEER_SMOOTH: 0.04,
  /** Lane keeping on: two fingers swept sideways this far (px) = one lane; a pause this long ends the swipe (ms). */
  LANE_SWIPE_PX: 80,
  LANE_GAP_MS: 250,
  /** Tap: shorter and stiller than this; double tap within DOUBLE_MS; held past HOLD_MS. */
  TAP_MS: 180,
  TAP_SLOP: 6,
  DOUBLE_MS: 300,
  HOLD_MS: 180,
  /** Flick up (jump): this far up within this time, mostly vertical. */
  FLICK_PX: 70,
  FLICK_MS: 160,
  /** A pause this long between moves starts a new stroke (ms). */
  STROKE_GAP_MS: 80,
  /** Two-finger click held this long = radial menu (not a throttle click). */
  LONG2_MS: 600,
  /** A move bigger than this in one event is a palm (ignored); the first move this soon after a press too. */
  PALM_PX: 300,
  SETTLE_MS: 25,
  /** A scroll counts as vertical / horizontal past this ratio (mixed: ignored). */
  AXIS_RATIO: 1.5,
  /** Pinch (wheel + ctrlKey): zoom factor per pixel. */
  PINCH_K: 0.01,
  /** On foot / free camera: the scroll's push fades out within ~0.3 s. */
  MOMENTUM_TAU: 0.07,
  /** Radial menu: centre (cancel) radius and the farthest the selector goes (px). */
  RADIAL_DEAD: 28,
  RADIAL_MAX: 120,
  /** Without pointer lock: steering from the cursor position (dead zone, full lock, share of the width). */
  POS_DEAD: 0.06,
  POS_FULL: 0.35,
  /** Free camera: a flick with the click held climbs / sinks this long (ms). */
  FREE_CLIMB_MS: 450,
};

/** Radial menu: the first ring (8 sectors, clockwise from the top), then "more". */
export const RADIAL_RING0 = ['pause', 'view', 'freeCam', 'lights', 'autopilot', 'cruise', 'horn', 'more'] as const;
export const RADIAL_RING1 = ['power', 'laneKeep', 'regen', 'driveMode', 'timeCycle', 'speedLimit', 'map', 'chat', 'help'] as const;
export type RadialItem = (typeof RADIAL_RING0)[number] | (typeof RADIAL_RING1)[number];

export interface PadConfig {
  mode: PadMode;
  /** 0.5 … 2: higher = less finger travel for full lock. */
  sensitivity: number;
  /** The handlebar comes back to the centre when the finger rests. */
  steerReturn: boolean;
  /** Two fingers pushed up give deltaY < 0 (true) or > 0 (false, "natural" scrolling inverted). */
  scrollUpAccelerates: boolean;
  /** Something to interact with now (station, NPC, board). */
  canInteract: boolean;
  /** Pointer lock on (else the steering follows the cursor position). */
  locked: boolean;
  /** Board speed (km/h): the handlebar gets finer at speed. */
  speedKmh?: number;
  /** Lane keeping on: a sideways two-finger swipe changes lane. */
  laneKeep?: boolean;
}

export interface PadControls {
  steer: number;
  boost: boolean;
  /** On foot: run (double tap held). */
  run: boolean;
  walkX: number;
  walkY: number;
  freeX: number;
  freeY: number;
  freeZ: number;
}

export interface PadState {
  steerPos: number;
  /** Steering from the cursor position (no pointer lock). */
  posSteer: number;
  lastMoveT: number;
  strokeT0: number;
  strokeDx: number;
  strokeDy: number;
  strokeSteer0: number;
  strokeFlicked: boolean;
  pendLookX: number;
  pendLookY: number;
  leftDown: boolean;
  leftT0: number;
  leftMoved: number;
  lastTapT: number;
  tapDueAt: number;
  runHeld: boolean;
  rightDown: boolean;
  rightT0: number;
  lastDownT: number;
  settled: boolean;
  radialOpen: boolean;
  radialRing: 0 | 1;
  radialSticky: boolean;
  radialX: number;
  radialY: number;
  radialSel: number;
  /** The button whose release belongs to a radial pick (ignored). */
  lastSkipUp: number;
  /** Accumulated for the engine: look (px), lever notches (+ = throttle up), zoom factor, free-camera speed notches. */
  lookDX: number;
  lookDY: number;
  lever: number;
  zoom: number;
  freeSpeed: number;
  wheel: WheelAccumulator;
  momX: number;
  momY: number;
  lastScrollT: number;
  climbUntil: number;
  climbDir: number;
  lastScale: number;
  /** The steering given (smoothed). */
  steerOut: number;
  /** Sideways two-finger swipe: px so far, last event, lane already changed by this swipe. */
  laneAcc: number;
  laneT: number;
  laneFired: boolean;
  out: PadControls;
}

export function createPadState(): PadState {
  return {
    steerPos: 0, posSteer: 0, lastMoveT: -1e9, strokeT0: -1e9, strokeDx: 0, strokeDy: 0, strokeSteer0: 0, strokeFlicked: false, pendLookX: 0, pendLookY: 0,
    leftDown: false, leftT0: 0, leftMoved: 0, lastTapT: -1e9, tapDueAt: -1, runHeld: false,
    rightDown: false, rightT0: 0, lastDownT: -1e9, settled: true,
    radialOpen: false, radialRing: 0, radialSticky: false, radialX: 0, radialY: 0, radialSel: -1, lastSkipUp: -1,
    lookDX: 0, lookDY: 0, lever: 0, zoom: 1, freeSpeed: 0, wheel: { acc: 0, lastT: -1e9 },
    momX: 0, momY: 0, lastScrollT: -1e9, climbUntil: -1, climbDir: 0, lastScale: 1,
    steerOut: 0, laneAcc: 0, laneT: -1e9, laneFired: false,
    out: { steer: 0, boost: false, run: false, walkX: 0, walkY: 0, freeX: 0, freeY: 0, freeZ: 0 },
  };
}

// --- Small pure helpers -----------------------------------------------------------------------

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Handlebar position to steering: dead zone, then a soft curve. */
export function steerCurve(pos: number): number {
  const a = Math.abs(pos);
  if (a <= PAD.DEAD) return 0;
  return Math.sign(pos) * Math.pow(Math.min(1, (a - PAD.DEAD) / (1 - PAD.DEAD)), PAD.CURVE);
}

/** Finger travel for full lock (px): the sensitivity, and more travel at speed (finer). */
export function steerTravel(cfg: Pick<PadConfig, 'sensitivity' | 'speedKmh'>): number {
  const k = Math.max(0, Math.min(1, ((cfg.speedKmh ?? 0) - PAD.SPEED_FROM) / (PAD.SPEED_TO - PAD.SPEED_FROM)));
  return (PAD.STEER_PX / Math.max(0.5, Math.min(2, cfg.sensitivity))) * (1 + PAD.SPEED_TRAVEL * k);
}

/** Steering from the cursor's x in the canvas (no pointer lock). */
export function positionSteer(x: number, width: number): number {
  const w = Math.max(1, width);
  const d = (x - w / 2) / w;
  const a = Math.abs(d);
  if (a <= PAD.POS_DEAD) return 0;
  return Math.sign(d) * Math.min(1, (a - PAD.POS_DEAD) / (PAD.POS_FULL - PAD.POS_DEAD));
}

/** Radial menu sector under (dx, dy) from the centre: 0 = top, clockwise; -1 = the centre (cancel). */
export function radialSector(dx: number, dy: number, count: number, dead = PAD.RADIAL_DEAD): number {
  if (Math.hypot(dx, dy) < dead || count <= 0) return -1;
  let a = Math.atan2(dx, -dy);
  if (a < 0) a += Math.PI * 2;
  const step = (Math.PI * 2) / count;
  return Math.floor((a + step / 2) / step) % count;
}

/** The radial item at a sector of a ring (null for the centre). */
export function radialItem(ring: 0 | 1, sector: number): RadialItem | null {
  const items = ring === 0 ? RADIAL_RING0 : RADIAL_RING1;
  return sector >= 0 && sector < items.length ? items[sector] : null;
}

/** Natural scrolling: two fingers pushed up gave this total deltaY. */
export function scrollUpAcceleratesFrom(sumDeltaY: number): boolean {
  return sumDeltaY < 0;
}

export interface PadSample {
  kind: 'wheel' | 'gesture';
  dx: number;
  dy: number;
  mode: number;
  ctrl: boolean;
  t: number;
}

/**
 * A touchpad, from recent wheel / gesture events: a Safari gesture, a pinch
 * (wheel + ctrlKey), or several small pixel scrolls (sideways, or not whole
 * mouse-wheel notches) within half a second.
 */
export function looksLikeTouchpad(events: readonly PadSample[]): boolean {
  if (!events.length) return false;
  // (in any order: a ring buffer is fine)
  let last = -Infinity;
  for (const e of events) last = Math.max(last, e.t);
  let fine = 0;
  for (const e of events) {
    if (e.kind === 'gesture') return true;
    if (e.ctrl) return true;
    if (last - e.t > 500 || e.mode !== 0) continue;
    if (e.dx !== 0 || (e.dy !== 0 && !isClassicWheel(e.dy, 0))) fine++;
  }
  return fine >= 4;
}

// --- The recogniser -----------------------------------------------------------------------------

function flushLook(st: PadState) {
  st.lookDX += st.pendLookX;
  st.lookDY += st.pendLookY;
  st.pendLookX = st.pendLookY = 0;
}

/** One finger moving (movementX / Y, px). */
export function padMove(st: PadState, cfg: PadConfig, dx: number, dy: number, t: number, emit: PadEmit) {
  if (st.radialOpen) {
    st.radialX = Math.max(-PAD.RADIAL_MAX, Math.min(PAD.RADIAL_MAX, st.radialX + dx));
    st.radialY = Math.max(-PAD.RADIAL_MAX, Math.min(PAD.RADIAL_MAX, st.radialY + dy));
    const sel = radialSector(st.radialX, st.radialY, st.radialRing === 0 ? RADIAL_RING0.length : RADIAL_RING1.length);
    if (sel !== st.radialSel) {
      st.radialSel = sel;
      emit('radialHover');
    }
    return;
  }
  // a palm, or the jolt right after a press
  if (Math.abs(dx) > PAD.PALM_PX || Math.abs(dy) > PAD.PALM_PX) return;
  if (!st.settled && t - st.lastDownT < PAD.SETTLE_MS) {
    st.settled = true;
    return;
  }
  st.settled = true;
  if (t - st.lastMoveT > PAD.STROKE_GAP_MS) {
    flushLook(st);
    st.strokeT0 = t;
    st.strokeDx = st.strokeDy = 0;
    st.strokeSteer0 = st.steerPos;
    st.strokeFlicked = false;
  }
  st.lastMoveT = t;
  st.strokeDx += dx;
  st.strokeDy += dy;
  if (st.leftDown) st.leftMoved += Math.abs(dx) + Math.abs(dy);
  if (st.strokeFlicked) return;
  // A quick flick, mostly vertical: jump (free camera with the click held: climb / sink)
  const young = t - st.strokeT0 < PAD.FLICK_MS;
  const vertical = Math.abs(st.strokeDy) > 2 * Math.abs(st.strokeDx);
  if (young && vertical && Math.abs(st.strokeDy) > PAD.FLICK_PX && (st.strokeDy < 0 || (cfg.mode === 'free' && st.leftDown))) {
    st.strokeFlicked = true;
    // nothing of this stroke steers or turns the camera
    st.steerPos = st.strokeSteer0;
    st.pendLookX = st.pendLookY = 0;
    if (cfg.mode === 'free') {
      if (st.leftDown) {
        st.climbDir = st.strokeDy < 0 ? 1 : -1;
        st.climbUntil = t + PAD.FREE_CLIMB_MS;
      }
    } else emit('jump');
    return;
  }
  if (cfg.mode === 'ride') {
    if (cfg.locked) st.steerPos = clamp1(st.steerPos + dx / steerTravel(cfg));
    st.pendLookY += dy;
  } else {
    st.pendLookX += dx;
    st.pendLookY += dy;
  }
  if (!young) flushLook(st);
}

/** Cursor position (no pointer lock): x in the canvas and its width. */
export function padPosition(st: PadState, x: number, width: number) {
  st.posSteer = positionSteer(x, width);
}

/** Button 0 (tap / click) or 2 (two-finger tap / click) going down or up. */
export function padButton(st: PadState, cfg: PadConfig, kind: 'down' | 'up', button: number, t: number, emit: PadEmit) {
  // Second ring of the radial menu (it stays open): the next click picks
  if (kind === 'down' && st.radialSticky) {
    const sel = st.radialSel;
    closeRadial(st);
    emit(sel >= 0 ? 'radialSelect' : 'radialCancel');
    st.leftDown = st.rightDown = false;
    st.lastSkipUp = button;
    return;
  }
  if (kind === 'up' && st.lastSkipUp === button) {
    st.lastSkipUp = -1;
    return;
  }
  if (button === 0) {
    if (kind === 'down') {
      st.leftDown = true;
      st.leftT0 = t;
      st.leftMoved = 0;
      st.lastDownT = t;
      st.settled = false;
      // double tap held on foot: run
      st.runHeld = cfg.mode === 'walk' && t - st.lastTapT < PAD.DOUBLE_MS;
      if (st.runHeld) st.tapDueAt = -1;
      return;
    }
    if (!st.leftDown) return;
    st.leftDown = false;
    st.runHeld = false;
    const dur = t - st.leftT0;
    if (dur < PAD.TAP_MS && st.leftMoved < PAD.TAP_SLOP) {
      if (t - st.lastTapT < PAD.DOUBLE_MS) {
        // double tap: boost burst (free camera: back behind the player); never two interactions
        st.lastTapT = -1e9;
        st.tapDueAt = -1;
        if (cfg.mode === 'ride') emit('boostBurst');
        else if (cfg.mode === 'free') emit('freeCamReset');
      } else {
        st.lastTapT = t;
        st.tapDueAt = t + PAD.DOUBLE_MS;
      }
    }
    return;
  }
  if (button === 2) {
    if (kind === 'down') {
      st.rightDown = true;
      st.rightT0 = t;
      st.lastDownT = t;
      st.settled = false;
      return;
    }
    if (!st.rightDown) return;
    st.rightDown = false;
    if (st.radialOpen) {
      if (st.radialRing === 0 && radialItem(0, st.radialSel) === 'more') {
        // the second ring stays open: move, then click to pick (centre = cancel)
        st.radialRing = 1;
        st.radialSticky = true;
        st.radialX = st.radialY = 0;
        st.radialSel = -1;
        emit('radialRing');
        return;
      }
      const sel = st.radialSel;
      closeRadial(st);
      emit(sel >= 0 ? 'radialSelect' : 'radialCancel');
      return;
    }
    // a short two-finger click (a long one opened the radial menu)
    if (t - st.rightT0 < PAD.LONG2_MS) emit('twoFingerClick');
  }
}

function closeRadial(st: PadState) {
  st.radialOpen = false;
  st.radialSticky = false;
  st.radialRing = 0;
}

/** Two-finger scroll or pinch (wheel; ctrl = pinch in Chrome / Edge / Firefox). */
export function padWheel(st: PadState, cfg: PadConfig, dx: number, dy: number, deltaMode: number, ctrl: boolean, t: number, emit?: PadEmit) {
  if (ctrl) {
    // pinch: fingers apart (deltaY < 0) = closer / faster
    if (cfg.mode === 'free') st.freeSpeed += (-dy * PAD.PINCH_K) / Math.log(1.25);
    else st.zoom *= Math.exp(dy * PAD.PINCH_K);
    return;
  }
  const ax = Math.abs(dx), ay = Math.abs(dy);
  const vertical = ay > PAD.AXIS_RATIO * ax;
  const horizontal = ax > PAD.AXIS_RATIO * ay;
  if (!vertical && !horizontal) return;
  // pushed up = positive, whatever the system's scrolling direction
  const up = vertical ? (cfg.scrollUpAccelerates ? -dy : dy) : 0;
  if (cfg.mode === 'ride') {
    if (vertical) st.lever -= wheelNotches(st.wheel, -up, deltaMode, t);
    else if (cfg.laneKeep) {
      // one sideways swipe = one lane (the fingers' way, whatever the system's scrolling direction)
      if (t - st.laneT > PAD.LANE_GAP_MS) {
        st.laneAcc = 0;
        st.laneFired = false;
      }
      st.laneT = t;
      st.laneAcc += cfg.scrollUpAccelerates ? dx : -dx;
      if (!st.laneFired && Math.abs(st.laneAcc) >= PAD.LANE_SWIPE_PX) {
        st.laneFired = true;
        emit?.(st.laneAcc > 0 ? 'laneRight' : 'laneLeft');
      }
    } else st.lookDX += dx;
    return;
  }
  // on foot / free camera: a push that fades out
  if (vertical) st.momY = clamp1(Math.sign(up) * Math.min(1, 0.4 + ay / 20));
  else st.momX = clamp1(Math.sign(dx) * Math.min(1, 0.4 + ax / 20));
  st.lastScrollT = t;
}

/** Safari pinch (gesturestart / gesturechange / gestureend, e.scale). */
export function padGesture(st: PadState, cfg: PadConfig, kind: 'start' | 'change' | 'end', scale: number) {
  if (kind === 'start') {
    st.lastScale = 1;
    return;
  }
  if (kind === 'end' || !(scale > 0)) return;
  const ratio = scale / (st.lastScale || 1);
  st.lastScale = scale;
  if (cfg.mode === 'free') st.freeSpeed += Math.log(ratio) / Math.log(1.25);
  else st.zoom /= ratio;
}

/** The clock (t in ms, dt in s): handlebar return, holds, the radial menu, the outputs. */
export function padTick(st: PadState, cfg: PadConfig, t: number, dt: number, emit: PadEmit): PadControls {
  const o = st.out;
  if (t - st.strokeT0 >= PAD.FLICK_MS && (st.pendLookX || st.pendLookY)) flushLook(st);
  // Two fingers held: the radial menu
  if (st.rightDown && !st.radialOpen && t - st.rightT0 >= PAD.LONG2_MS) {
    st.radialOpen = true;
    st.radialRing = 0;
    st.radialSticky = false;
    st.radialX = st.radialY = 0;
    st.radialSel = -1;
    emit('radialOpen');
  }
  // A single tap that no second one followed: interact (when something is there)
  if (st.tapDueAt >= 0 && t >= st.tapDueAt) {
    st.tapDueAt = -1;
    if (cfg.canInteract && !st.radialOpen) emit('interact');
  }
  // The handlebar holds while the finger rests a moment, then eases back to the centre
  if (cfg.steerReturn && t - st.lastMoveT > PAD.RETURN_IDLE_MS && st.steerPos !== 0) {
    st.steerPos *= Math.exp(-Math.max(0, dt) / PAD.RETURN_TAU);
    if (Math.abs(st.steerPos) < 0.01) st.steerPos = 0;
  }
  // Scroll pushes fade out
  if (t - st.lastScrollT > 50) {
    const k = Math.exp(-Math.max(0, dt) / PAD.MOMENTUM_TAU);
    st.momX = Math.abs(st.momX * k) < 0.02 ? 0 : st.momX * k;
    st.momY = Math.abs(st.momY * k) < 0.02 ? 0 : st.momY * k;
  }
  const held = st.leftDown && t - st.leftT0 > PAD.HOLD_MS && !st.radialOpen;
  o.steer = 0;
  o.boost = false;
  o.run = false;
  o.walkX = o.walkY = o.freeX = o.freeY = o.freeZ = 0;
  if (cfg.mode === 'ride') {
    // smoothed (no jitter), straight to 0 when centred
    const target = cfg.locked ? steerCurve(st.steerPos) : st.posSteer;
    st.steerOut += (target - st.steerOut) * (1 - Math.exp(-Math.max(0, dt) / PAD.STEER_SMOOTH));
    if (Math.abs(st.steerOut - target) < 0.002) st.steerOut = target;
    o.steer = st.steerOut;
    o.boost = held;
  } else if (cfg.mode === 'walk') {
    o.walkX = st.momX;
    o.walkY = held ? 1 : st.momY;
    o.run = held && st.runHeld;
  } else {
    o.freeX = st.momX;
    o.freeZ = held ? 1 : st.momY;
    o.freeY = t < st.climbUntil ? st.climbDir : 0;
  }
  return o;
}

/** Everything let go (menu opened, blur): nothing stays held. */
export function padReset(st: PadState) {
  st.leftDown = st.rightDown = false;
  st.runHeld = false;
  st.tapDueAt = -1;
  closeRadial(st);
  st.steerPos = 0;
  st.steerOut = 0;
  st.laneAcc = 0;
  st.laneFired = false;
  st.momX = st.momY = 0;
  st.pendLookX = st.pendLookY = 0;
  st.lookDX = st.lookDY = 0;
  st.lever = 0;
  st.zoom = 1;
  st.freeSpeed = 0;
  st.climbUntil = -1;
}
