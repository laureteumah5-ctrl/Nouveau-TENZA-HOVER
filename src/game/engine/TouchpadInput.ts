// Laptop touchpad controls (no mouse, no keyboard): the touchpad's mouse,
// wheel and Safari gesture events on the 3D canvas, recognised by
// touchpadGestures.ts. Only on when the player chose the touchpad (or said
// yes to "touchpad detected"); the mouse and keyboard modes are untouched.
// While playing it also keeps the browser's own gestures away (two-finger
// swipe = page back, pinch = page zoom, two-finger tap = context menu).
// Nothing is allocated per event.
import type { GameAction } from './InputManager';
import {
  createPadState, looksLikeTouchpad, padButton, padGesture, padMove, padPosition, padReset, padTick, padWheel,
  radialItem, type PadConfig, type PadControls, type PadIntent, type PadMode, type PadSample, type RadialItem,
} from './touchpadGestures';

export interface TouchpadSetup {
  mode: PadMode;
  sensitivity: number;
  steerReturn: boolean;
  scrollUpAccelerates: boolean;
  canInteract: boolean;
  /** Board speed (km/h), lane keeping on. */
  speedKmh: number;
  laneKeep: boolean;
}

/** What the radial menu shows (to the interface), sent when it changes. */
export interface RadialView {
  open: boolean;
  ring: 0 | 1;
  sel: number;
}

const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);

export class TouchpadInput {
  /** Touchpad mode chosen. */
  active = false;
  /** In play (no menu open): the gestures count. */
  playing = false;
  private st = createPadState();
  private cfg: PadConfig = { mode: 'ride', sensitivity: 1, steerReturn: true, scrollUpAccelerates: true, canInteract: false, locked: false };
  private look = { dx: 0, dy: 0 };
  private emitFn = (i: PadIntent) => this.intent(i);
  /** The press that captured the cursor is no gesture (nor its release). */
  private skipLeftUp = false;
  // "Touchpad detected" (in mouse mode): the last wheel / gesture events
  private samples: PadSample[] = [];
  private sampleIdx = 0;
  private detected = false;
  private radialView: RadialView = { open: false, ring: 0, sel: -1 };

  constructor(
    private element: HTMLElement,
    private onAction: (a: GameAction) => void,
    /** Intents the engine handles itself (two-finger click → throttle, radial menu, touchpad detected). */
    private onIntent: (i: 'twoFingerClick' | 'touchpadDetected' | 'radial', view?: RadialView, pick?: RadialItem) => void,
    /** True while the current press is the one capturing the cursor. */
    private isCaptureClick: () => boolean,
  ) {
    for (let i = 0; i < 8; i++) this.samples.push({ kind: 'wheel', dx: 0, dy: 0, mode: 0, ctrl: false, t: -1e9 });
    element.addEventListener('mousedown', this.handleDown);
    window.addEventListener('mouseup', this.handleUp);
    window.addEventListener('mousemove', this.handleMove);
    element.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('wheel', this.handleWindowWheel, { passive: false });
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('gesturestart', this.handleGesture as EventListener);
    window.addEventListener('gesturechange', this.handleGesture as EventListener);
    window.addEventListener('gestureend', this.handleGesture as EventListener);
    window.addEventListener('blur', this.handleBlur);
  }

  dispose() {
    const el = this.element;
    el.removeEventListener('mousedown', this.handleDown);
    window.removeEventListener('mouseup', this.handleUp);
    window.removeEventListener('mousemove', this.handleMove);
    el.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('wheel', this.handleWindowWheel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('gesturestart', this.handleGesture as EventListener);
    window.removeEventListener('gesturechange', this.handleGesture as EventListener);
    window.removeEventListener('gestureend', this.handleGesture as EventListener);
    window.removeEventListener('blur', this.handleBlur);
  }

  /** Each frame, from the engine. */
  configure(s: TouchpadSetup, locked: boolean) {
    const c = this.cfg;
    if (s.mode !== c.mode) this.reset();
    c.mode = s.mode;
    c.sensitivity = s.sensitivity;
    c.steerReturn = s.steerReturn;
    c.scrollUpAccelerates = s.scrollUpAccelerates;
    c.canInteract = s.canInteract;
    c.speedKmh = s.speedKmh;
    c.laneKeep = s.laneKeep;
    c.locked = locked;
  }

  /** The clock: controls for this frame (the same object every frame). */
  update(now: number, dt: number): PadControls {
    if (!this.active || !this.playing) {
      if (this.st.leftDown || this.st.rightDown || this.st.radialOpen) this.reset();
      return padTick(this.st, this.cfg, now, dt, this.emitFn);
    }
    return padTick(this.st, this.cfg, now, dt, this.emitFn);
  }

  consumeLook(): { dx: number; dy: number } {
    this.look.dx = this.st.lookDX;
    this.look.dy = this.st.lookDY;
    this.st.lookDX = this.st.lookDY = 0;
    return this.look;
  }

  /** Throttle lever notches (+ = up). */
  consumeLever(): number {
    const n = this.st.lever;
    this.st.lever = 0;
    return n;
  }

  /** Camera zoom factor (1 = unchanged; < 1 closer). */
  consumeZoom(): number {
    const z = this.st.zoom;
    this.st.zoom = 1;
    return z;
  }

  /** Free camera speed notches (×1.25 each). */
  consumeFreeSpeed(): number {
    const n = this.st.freeSpeed;
    this.st.freeSpeed = 0;
    return n;
  }

  /** The handlebar now (-1 … 1), for its gauge. */
  get steer(): number {
    return this.st.steerOut;
  }

  get radialOpen(): boolean {
    return this.st.radialOpen;
  }

  private reset() {
    const wasOpen = this.st.radialOpen;
    padReset(this.st);
    if (wasOpen) this.sendRadial();
  }

  private sendRadial(pick?: RadialItem) {
    this.radialView.open = this.st.radialOpen;
    this.radialView.ring = this.st.radialRing;
    this.radialView.sel = this.st.radialSel;
    this.onIntent('radial', this.radialView, pick);
  }

  private intent(i: PadIntent) {
    switch (i) {
      case 'jump': this.onAction('jump'); return;
      case 'boostBurst': this.onAction('overdriveBurst'); return;
      case 'interact': this.onAction('interact'); return;
      case 'freeCamReset': this.onAction('freeCamReset'); return;
      case 'laneLeft': this.onAction('laneKeepLeft'); return;
      case 'laneRight': this.onAction('laneKeepRight'); return;
      case 'twoFingerClick': this.onIntent('twoFingerClick'); return;
      case 'radialSelect': {
        // the pick: the sector that was under the finger when it opened… the last hover
        const pick = radialItem(this.lastRing, this.lastSel) ?? undefined;
        this.sendRadial(pick);
        return;
      }
      default:
        // radialOpen / radialHover / radialRing / radialCancel
        this.lastRing = this.st.radialRing;
        this.lastSel = this.st.radialSel;
        this.sendRadial();
    }
  }
  private lastRing: 0 | 1 = 0;
  private lastSel = -1;

  private gameEvent(e: Event) {
    return this.active && this.playing && !isTypingTarget(e.target);
  }

  private handleDown = (e: MouseEvent) => {
    if (!this.active || !this.playing) return;
    if (e.button === 0 && this.isCaptureClick()) {
      this.skipLeftUp = true;
      return;
    }
    if (e.button === 2 || e.button === 1) e.preventDefault();
    padButton(this.st, this.cfg, 'down', e.button === 1 ? 2 : e.button, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleUp = (e: MouseEvent) => {
    if (e.button === 0 && this.skipLeftUp) {
      this.skipLeftUp = false;
      return;
    }
    if (!this.active) return;
    padButton(this.st, this.cfg, 'up', e.button === 1 ? 2 : e.button, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleMove = (e: MouseEvent) => {
    if (!this.active || !this.playing) return;
    const locked = document.pointerLockElement === this.element;
    if (!locked) {
      // no pointer lock (iframe, refused): the steering follows the cursor's place
      if (e.target !== this.element && !this.st.radialOpen) return;
      const r = this.element.getBoundingClientRect();
      padPosition(this.st, e.clientX - r.left, r.width);
    }
    padMove(this.st, this.cfg, e.movementX || 0, e.movementY || 0, e.timeStamp || performance.now(), this.emitFn);
  };

  private handleWheel = (e: WheelEvent) => {
    if (!this.active) {
      this.sample('wheel', e.deltaX, e.deltaY, e.deltaMode, e.ctrlKey, e.timeStamp || performance.now());
      return;
    }
    if (!this.playing) return;
    e.preventDefault();
    padWheel(this.st, this.cfg, e.deltaX, e.deltaY, e.deltaMode, e.ctrlKey, e.timeStamp || performance.now(), this.emitFn);
  };

  /** While playing: no page zoom (pinch) nor page back / forward (two-finger swipe) from anywhere. */
  private handleWindowWheel = (e: WheelEvent) => {
    if (e.target === this.element) return;
    if (this.gameEvent(e) && (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) e.preventDefault();
  };

  private handleContextMenu = (e: MouseEvent) => {
    if (this.gameEvent(e)) e.preventDefault();
  };

  private handleGesture = (e: Event & { scale?: number }) => {
    if (!this.active) {
      this.sample('gesture', 0, 0, 0, false, e.timeStamp || performance.now());
      return;
    }
    if (!this.playing || isTypingTarget(e.target)) return;
    e.preventDefault();
    const kind = e.type === 'gesturestart' ? 'start' : e.type === 'gestureend' ? 'end' : 'change';
    padGesture(this.st, this.cfg, kind, e.scale ?? 1);
  };

  private handleBlur = () => this.reset();

  /** Mouse mode: is this a touchpad? Asked once ("touchpad detected"). */
  private sample(kind: 'wheel' | 'gesture', dx: number, dy: number, mode: number, ctrl: boolean, t: number) {
    if (this.detected) return;
    // a fixed ring of 8 (the oldest overwritten)
    const s = this.samples[this.sampleIdx];
    s.kind = kind;
    s.dx = dx;
    s.dy = dy;
    s.mode = mode;
    s.ctrl = ctrl;
    s.t = t;
    this.sampleIdx = (this.sampleIdx + 1) % this.samples.length;
    if (looksLikeTouchpad(this.samples)) {
      this.detected = true;
      this.onIntent('touchpadDetected');
    }
  }
}
