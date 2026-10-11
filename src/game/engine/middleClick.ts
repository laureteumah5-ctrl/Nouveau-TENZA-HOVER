// Throttle clicks and wheel notches, as pure logic shared by the mouse
// (middle button, wheel) and the laptop touchpad (two-finger click, two-finger
// scroll): InputManager and TouchpadInput feed them timestamps (ms).

/** What a series of throttle clicks asks for. */
export type ThrottleClick = 'throttleZero' | 'throttleMax' | 'throttleReverse' | 'throttleHold' | 'throttleReset';

/** Clicks closer than this count together (ms); the decision falls this long after the last one (ms). */
export const CLICK_GAP_MS = 450;
export const CLICK_DECIDE_MS = 460;

/**
 * Middle click (mouse) or two-finger click (touchpad) on the board:
 * ×1 / ×2 / ×3 = throttle 0 % / 100 % (+ burst) / -100 % (full reverse);
 * with regenerative braking on: ×1 = hold the throttle where it is,
 * ×2 = back to 0 % (a third click right after is part of it: ignored).
 * `press` gives an immediate answer (×3, or ×2 with regen), else `due` gives
 * the answer once no other click came within CLICK_DECIDE_MS.
 */
export class ThrottleClickCounter {
  regen = false;
  private clicks = 0;
  private last = -Infinity;
  private lastReset = -Infinity;
  private dueAt = -1;

  press(t: number): ThrottleClick | null {
    if (!this.regen) {
      this.clicks = t - this.last < CLICK_GAP_MS ? this.clicks + 1 : 1;
      this.last = t;
      if (this.clicks >= 3) {
        this.clicks = 0;
        this.dueAt = -1;
        return 'throttleReverse';
      }
      this.dueAt = t + CLICK_DECIDE_MS;
      return null;
    }
    if (t - this.lastReset < CLICK_GAP_MS) {
      this.lastReset = t;
      return null;
    }
    this.clicks = t - this.last < CLICK_GAP_MS ? this.clicks + 1 : 1;
    this.last = t;
    if (this.clicks >= 2) {
      // double click: back to 0 % right away
      this.clicks = 0;
      this.lastReset = t;
      this.dueAt = -1;
      return 'throttleReset';
    }
    this.dueAt = t + CLICK_DECIDE_MS;
    return null;
  }

  /** The pending decision, once its time has come (else null). */
  due(t: number): ThrottleClick | null {
    if (this.dueAt < 0 || t < this.dueAt) return null;
    this.dueAt = -1;
    const n = this.clicks;
    this.clicks = 0;
    if (this.regen) return n === 1 ? 'throttleHold' : null;
    return n === 1 ? 'throttleZero' : n === 2 ? 'throttleMax' : null;
  }

  /** A decision is waiting (for a timer). */
  get pending(): boolean {
    return this.dueAt >= 0;
  }
}

/** A touchpad scroll gives a notch every this many pixels. */
export const TOUCHPAD_NOTCH_PX = 40;
/** A scroll gap longer than this (ms) starts counting afresh. */
const NOTCH_RESET_MS = 300;

export interface WheelAccumulator {
  acc: number;
  lastT: number;
}

/** A classic wheel notch (deltaMode 1 / 2, or 100 / 120 px steps of a mouse wheel). */
export function isClassicWheel(delta: number, deltaMode: number): boolean {
  if (deltaMode !== 0) return true;
  const a = Math.abs(delta);
  if (a === 0) return false;
  return a >= 100 || (Number.isInteger(a) && (a % 100 === 0 || a % 120 === 0));
}

/**
 * Notches from one wheel event (in the deltaY direction: positive = wheel down).
 * A classic wheel keeps its old count (1 to 3 notches per event); a touchpad's
 * stream of small pixel deltas is accumulated, one notch per `px` pixels.
 */
export function wheelNotches(w: WheelAccumulator, delta: number, deltaMode: number, t: number, px = TOUCHPAD_NOTCH_PX): number {
  if (delta === 0) return 0;
  if (isClassicWheel(delta, deltaMode)) {
    w.acc = 0;
    w.lastT = t;
    return Math.sign(delta) * Math.max(1, Math.min(3, Math.round(Math.abs(delta) / 100)));
  }
  if (t - w.lastT > NOTCH_RESET_MS || Math.sign(w.acc) === -Math.sign(delta)) w.acc = 0;
  w.lastT = t;
  w.acc += delta;
  const n = Math.trunc(w.acc / Math.max(1, px)) || 0;
  w.acc -= n * px;
  return n;
}
