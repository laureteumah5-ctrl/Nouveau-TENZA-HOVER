// Touch controls for phones and tablets: invisible zones, gestures only (no
// button drawn). Pointer events of type touch on the 3D canvas only, so the
// HUD's buttons and the menus stay clickable; each finger is followed by its
// pointerId. The gestures themselves are recognised in touchGestures.ts; this
// file feeds them, reads the tilt (DeviceOrientation) and turns the intents
// into the game's actions. Nothing is allocated per finger move.
import type { GameAction } from './InputManager';
import {
  createGestureState, gestureEvent, gestureReset, gestureTick, smooth, takeLever, takeLook, takePinch, tiltAngle, tiltSteer,
  type GestureConfig, type Intent, type TouchControls, type TouchMode,
} from './touchGestures';
import { haptic } from '../../utils/device';

/** Tilt smoothing (s) and how long without a reading before the tilt is given up (s). */
const TILT_TAU = 0.08;
const TILT_TIMEOUT = 1.5;

export interface TouchSetup {
  mode: TouchMode;
  leftHanded: boolean;
  sensitivity: number;
  tilt: boolean;
  autoAccel: boolean;
  interactAvailable: boolean;
  speedKmh: number;
  haptics: boolean;
}

export class TouchInput {
  /** Touch mode on (a touch device, or forced in the settings). */
  enabled = false;
  private st = createGestureState();
  private cfg: GestureConfig = {
    width: 1, height: 1, mode: 'ride', leftHanded: false, sensitivity: 1, tilt: false, autoAccel: true, interactAvailable: false, speedKmh: 0,
  };
  private haptics = true;
  private look = { dx: 0, dy: 0 };
  // Tilt: last reading, its zero, the smoothed steering
  private tiltOn = false;
  private tiltRaw = 0;
  private tiltZero: number | null = null;
  private tiltSmoothed = 0;
  private tiltSeen = false;
  private tiltWait = 0;
  private tiltListening = false;
  /** The tilt gave nothing: not tried again until it is chosen again. */
  private tiltGaveUp = false;
  private emitFn = (i: Intent) => this.intent(i);

  constructor(
    private element: HTMLElement,
    private onAction: (a: GameAction) => void,
    /** Intents the engine handles itself: camera recentring, horn held, tilt given up. */
    private onIntent: (i: Intent | 'tiltUnavailable') => void,
  ) {
    element.style.touchAction = 'none';
    element.addEventListener('pointerdown', this.handleDown);
    element.addEventListener('pointermove', this.handleMove);
    element.addEventListener('pointerup', this.handleUp);
    element.addEventListener('pointercancel', this.handleCancel);
    // No emulated mouse events after a touch (they would look like foot clicks)
    element.addEventListener('touchstart', this.preventTouch, { passive: false });
    element.addEventListener('touchmove', this.preventTouch, { passive: false });
    window.addEventListener('blur', this.handleBlur);
    // Leaving the app and coming back (a fingers' release is then often never reported): start from nothing
    document.addEventListener('visibilitychange', this.handleBlur);
    window.addEventListener('pagehide', this.handleBlur);
    window.addEventListener('pageshow', this.handleBlur);
    window.addEventListener('focus', this.handleBlur);
    window.addEventListener('orientationchange', this.handleBlur);
  }

  dispose() {
    const el = this.element;
    el.removeEventListener('pointerdown', this.handleDown);
    el.removeEventListener('pointermove', this.handleMove);
    el.removeEventListener('pointerup', this.handleUp);
    el.removeEventListener('pointercancel', this.handleCancel);
    el.removeEventListener('touchstart', this.preventTouch);
    el.removeEventListener('touchmove', this.preventTouch);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleBlur);
    window.removeEventListener('pagehide', this.handleBlur);
    window.removeEventListener('pageshow', this.handleBlur);
    window.removeEventListener('focus', this.handleBlur);
    window.removeEventListener('orientationchange', this.handleBlur);
    this.listenTilt(false);
  }

  /** Each frame, from the engine: mode, settings, what is around. */
  configure(s: TouchSetup) {
    const c = this.cfg;
    const r = this.element.getBoundingClientRect();
    c.width = r.width || window.innerWidth;
    c.height = r.height || window.innerHeight;
    if (s.mode !== c.mode) gestureReset(this.st, this.emitFn);
    c.mode = s.mode;
    c.leftHanded = s.leftHanded;
    c.sensitivity = s.sensitivity;
    c.autoAccel = s.autoAccel;
    c.interactAvailable = s.interactAvailable;
    c.speedKmh = s.speedKmh;
    this.haptics = s.haptics;
    if (!s.tilt) this.tiltGaveUp = false;
    const wantTilt = this.enabled && s.tilt && !this.tiltGaveUp;
    if (wantTilt !== this.tiltOn) {
      this.tiltOn = wantTilt;
      this.tiltZero = null; // calibrated again on the first reading (a new game, or tilt just chosen)
      this.tiltSeen = false;
      this.tiltWait = 0;
      this.listenTilt(wantTilt);
    }
    c.tilt = this.tiltOn;
  }

  /** The clock: continuous controls for this frame (the same object every frame). */
  update(now: number, dt: number): TouchControls {
    if (!this.enabled) {
      if (this.st.count) gestureReset(this.st, this.emitFn);
      return this.st.out;
    }
    if (this.tiltOn) {
      if (!this.tiltSeen) {
        this.tiltWait += dt;
        if (this.tiltWait > TILT_TIMEOUT) {
          // No gyroscope (or permission refused): back to swiping
          this.tiltOn = false;
          this.tiltGaveUp = true;
          this.listenTilt(false);
          this.onIntent('tiltUnavailable');
        }
      } else {
        const target = tiltSteer(this.tiltRaw, this.tiltZero ?? this.tiltRaw, this.cfg.sensitivity);
        this.tiltSmoothed = smooth(this.tiltSmoothed, target, dt, TILT_TAU);
      }
    } else this.tiltSmoothed = 0;
    const o = gestureTick(this.st, this.cfg, now, dt, this.emitFn);
    // (the thumb slid sideways wins over the tilt)
    if (this.tiltOn && this.cfg.mode === 'ride' && o.steer === 0) o.steer = this.tiltSmoothed;
    return o;
  }

  /** Camera look gathered from the fingers (px). */
  consumeLook(): { dx: number; dy: number } {
    return takeLook(this.st, this.look);
  }

  /** Throttle lever notches from the left half slid up / down (+ = up), like mouse wheel notches. */
  consumeLever(): number {
    return takeLever(this.st);
  }

  /** Pinch since the last call (scale: > 1 fingers spread). */
  consumePinch(): number {
    return takePinch(this.st);
  }

  /** Fingers on the screen now. */
  get fingers(): number {
    return this.st.count;
  }

  private intent(i: Intent) {
    switch (i) {
      case 'jump':
        this.buzz(18);
        this.onAction('jump');
        return;
      case 'boostBurst':
        this.buzz([12, 30, 12]);
        this.onAction('overdriveBurst');
        return;
      case 'view': this.onAction('view'); return;
      case 'pause': this.onAction('pause'); return;
      case 'interact': this.onAction('interact'); return;
      case 'freeCamReset': this.onAction('freeCamReset'); return;
      case 'freeCamExit': this.onAction('freeCam'); return;
      case 'calibrate':
        this.tiltZero = this.tiltRaw;
        this.buzz(10);
        this.onIntent(i);
        return;
      default:
        this.onIntent(i);
    }
  }

  buzz(ms: number | number[]) {
    if (this.haptics) haptic(ms);
  }

  private preventTouch = (e: TouchEvent) => {
    if (this.enabled && e.cancelable) e.preventDefault();
  };

  private handleDown = (e: PointerEvent) => {
    if (!this.enabled || e.pointerType !== 'touch') return;
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    // A first finger (primary) means none is down: any finger still held in the state is a lost one (never released)
    if (e.isPrimary && this.st.count > 0) gestureReset(this.st, this.emitFn);
    const r = this.element.getBoundingClientRect();
    gestureEvent(this.st, this.cfg, 'down', e.pointerId, e.clientX - r.left, e.clientY - r.top, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleMove = (e: PointerEvent) => {
    if (!this.enabled || e.pointerType !== 'touch') return;
    const r = this.element.getBoundingClientRect();
    gestureEvent(this.st, this.cfg, 'move', e.pointerId, e.clientX - r.left, e.clientY - r.top, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const r = this.element.getBoundingClientRect();
    gestureEvent(this.st, this.cfg, 'up', e.pointerId, e.clientX - r.left, e.clientY - r.top, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleCancel = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    gestureEvent(this.st, this.cfg, 'cancel', e.pointerId, 0, 0, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleBlur = () => gestureReset(this.st, this.emitFn);

  private handleOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    const angle = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
    this.tiltRaw = tiltAngle(e.beta, e.gamma, angle);
    if (this.tiltZero === null) this.tiltZero = this.tiltRaw;
    this.tiltSeen = true;
  };

  private listenTilt(on: boolean) {
    if (on === this.tiltListening) return;
    this.tiltListening = on;
    if (on) window.addEventListener('deviceorientation', this.handleOrientation);
    else window.removeEventListener('deviceorientation', this.handleOrientation);
  }
}
