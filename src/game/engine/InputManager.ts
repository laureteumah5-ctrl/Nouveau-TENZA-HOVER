// Keyboard + mouse input for the 3D game.
//
// Controls (PC):
//   W / Z / ↑      accelerate            S / ↓   brake, then reverse
//   A / Q / ←      steer left            D / →   steer right
//   SHIFT          overdrive boost       SPACE   jump
//   E              interact / mount      F       board power
//   M map · ESC pause · L lights · R cruise · +/- cruise speed (1 km/h, hold to repeat)
//   P P (twice quickly) autopilot on, P off · X autopilot: take the next highway exit (in town: lane to the right)
//   Z autopilot in town: lane to the left (hover lanes are two-way)
//   J lane keeping (every board): Z / X lane to the left / right, A / D turn at the next junction
//   Q regenerative braking on / off · ↑ / ↓ following distance closer / farther (ACC)
//   ; mouse on/off for the game (off = the cursor only operates the interface)
//   V drive mode · C first / third person view · F8 / B free camera · N speed limit
//   (autopilot / cruise control) · K horn (as long as held) · Y time of day · G music · H help · I/O zoom
// Mouse: the only way to drive the board (W/A/S/D drive it only when the
// mouse is switched off for the game with ";"; on foot they walk):
//   wheel = throttle lever (-100% … 100%) · left / right button = left / right foot (steer)
//   middle click ×1 / ×2 / ×3 = throttle 0% / 100% (+burst with upgrade) / -100% (full reverse);
//   with regenerative braking on: ×1 = hold the throttle where it is (the lever no longer
//   springs back) · ×2 = throttle back to 0% (and no longer held)
//   move (pointer locked) = camera
//   Ctrl + right drag or left + middle drag = orbit camera without pointer lock
// Free camera (F8 or B, again to leave): the hoverboard keys and mouse buttons
// no longer drive anything. ZQSD / WASD fly, Space / C up / down, Shift faster,
// X slower, wheel = camera speed, mouse = look, R = back behind the player,
// I / O zoom. Escape and ; keep their roles.
// Movement keys use physical key codes, so ZQSD works on AZERTY keyboards.

export type GameAction =
  | 'jump' | 'interact' | 'power' | 'map' | 'pause' | 'lights' | 'cruise' | 'cruiseUp' | 'cruiseDown'
  | 'autopilot' | 'freeCam' | 'freeCamReset' | 'view' | 'speedLimit' | 'driveMode' | 'timeCycle' | 'horn' | 'music' | 'help' | 'zoomIn' | 'zoomOut'
  | 'throttleZero' | 'throttleMax' | 'throttleReverse' | 'throttleHold' | 'throttleReset' | 'overdriveBurst' | 'emergencyBrake'
  | 'autopilotLeft' | 'autopilotRight' | 'autopilotExit' | 'autopilotEntry' | 'autopilotLaneLeft' | 'autopilotLaneRight' | 'toggleMouse' | 'cursorFree' | 'chat'
  | 'laneKeep' | 'laneKeepLeft' | 'laneKeepRight' | 'laneKeepTurnLeft' | 'laneKeepTurnRight'
  | 'regen' | 'accCloser' | 'accFarther' | 'autopilotArm';

/** Two presses of P within this time (ms) turn the autopilot on. */
export const DOUBLE_P = 450;

export interface InputSnapshot {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  boost: boolean;
  leftFoot: boolean;
  rightFoot: boolean;
  middle: boolean;
  ctrl: boolean;
  orbiting: boolean;
  pointerLocked: boolean;
  /** K held down: the horn keeps sounding. */
  horn: boolean;
}

/** Keys held for the free camera (all false when it is off). */
export interface FreeCamKeys {
  forward: boolean; back: boolean; left: boolean; right: boolean;
  up: boolean; down: boolean; fast: boolean; slow: boolean;
  /** Analog moves (touch): x = sideways, y = up, z = forwards. */
  ax?: number; ay?: number; az?: number;
}

const isTypingTarget = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);

export class InputManager {
  private keys = new Set<string>();
  private leftDown = false;
  private rightDown = false;
  private middleDown = false;
  private ctrl = false;
  private mouseDX = 0;
  private mouseDY = 0;
  private wheelNotches = 0;
  private lastMiddleReset = -Infinity;
  private lastMiddleClick = 0;
  private middleClicks = 0;
  private middleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastShiftTap = 0;
  private lastCruiseRepeat = 0;
  /** First press of P (the autopilot comes on with a second one within DOUBLE_P ms). */
  private lastAutopilotTap = 0;
  private ignoreNextClick = false;
  pointerLocked = false;
  /** When false (menus open), gameplay actions are not emitted. */
  enabled = true;
  pointerLockEnabled = true;
  /** False: the mouse no longer drives the game (camera, feet, wheel). */
  private mouseEnabled = true;
  mounted = true;
  /** Regenerative braking on: the middle click holds / resets the throttle (else 0 / 100 / -100 %). */
  regenMode = false;
  autopilotOn = false;
  /** Lane keeping (J) on: Z / X change lane. */
  laneKeepOn = false;
  /** Free camera on: the keys and the mouse fly the camera, not the board. */
  freeCam = false;
  /** Touch mode (TouchInput drives): mouse events from the touch screen are ignored. */
  touchMode = false;

  constructor(
    private element: HTMLElement,
    private onAction: (a: GameAction) => void,
    private onPointerLockLost: () => void,
  ) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    element.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    element.addEventListener('wheel', this.handleWheel, { passive: false });
    element.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
  }

  dispose() {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.element.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.element.removeEventListener('wheel', this.handleWheel);
    this.element.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    if (this.middleTimer) clearTimeout(this.middleTimer);
    this.releasePointerLock();
  }

  snapshot(): InputSnapshot {
    const k = this.keys;
    if (this.freeCam) {
      // Nothing reaches the hoverboard while the camera flies
      return {
        forward: false, back: false, left: false, right: false, boost: false, leftFoot: false, rightFoot: false,
        middle: false, ctrl: this.ctrl, orbiting: false, pointerLocked: this.pointerLocked, horn: false,
      };
    }
    const orbiting = (this.ctrl && this.rightDown) || (this.leftDown && this.middleDown);
    return {
      forward: this.enabled && (k.has('KeyW') || k.has('ArrowUp') || k.has('key:z') || k.has('key:w')),
      back: this.enabled && (k.has('KeyS') || k.has('ArrowDown') || k.has('key:s')),
      left: this.enabled && (k.has('KeyA') || k.has('ArrowLeft') || k.has('key:q') || k.has('key:a')),
      right: this.enabled && (k.has('KeyD') || k.has('ArrowRight') || k.has('key:d')),
      boost: this.enabled && (k.has('ShiftLeft') || k.has('ShiftRight')),
      // Left / right button = left / right foot pressure (steering)
      leftFoot: this.enabled && this.leftDown && !orbiting,
      rightFoot: this.enabled && this.rightDown && !this.ctrl && !orbiting,
      middle: this.middleDown,
      ctrl: this.ctrl,
      orbiting,
      pointerLocked: this.pointerLocked,
      horn: this.enabled && (k.has('KeyK') || k.has('key:k')),
    };
  }

  freeCamKeys(): FreeCamKeys {
    const k = this.keys;
    const on = this.freeCam && this.enabled;
    return {
      forward: on && (k.has('KeyW') || k.has('ArrowUp')),
      back: on && (k.has('KeyS') || k.has('ArrowDown')),
      left: on && (k.has('KeyA') || k.has('ArrowLeft')),
      right: on && (k.has('KeyD') || k.has('ArrowRight')),
      up: on && k.has('Space'),
      down: on && (k.has('KeyC') || k.has('key:c')),
      fast: on && (k.has('ShiftLeft') || k.has('ShiftRight')),
      slow: on && (k.has('KeyX') || k.has('key:x')),
    };
  }

  /** Free camera in / out: keys held from before are let go (W must not fly, nor drive after). */
  setFreeCam(on: boolean) {
    if (on === this.freeCam) return;
    this.freeCam = on;
    this.keys.clear();
    this.leftDown = this.rightDown = this.middleDown = false;
    this.wheelNotches = 0;
    this.mouseDX = this.mouseDY = 0;
    // Leaving with the mouse switched off for the game: the cursor comes back
    // (released on purpose, not a "lock lost" that would pause)
    if (!on && !this.mouseEnabled) {
      this.pointerLocked = false;
      this.releasePointerLock();
    }
  }

  /** Mouse movement since last call (pixels). Only counts while looking around. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const d = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return d;
  }

  consumeWheel(): number {
    const n = this.wheelNotches;
    this.wheelNotches = 0;
    return n;
  }

  setMouseEnabled(on: boolean) {
    if (on === this.mouseEnabled) return;
    this.mouseEnabled = on;
    // Mouse off for the game: the normal cursor is shown over the 3D view.
    this.element.style.cursor = on ? '' : 'default';
    if (!on) {
      this.leftDown = this.rightDown = this.middleDown = false;
      this.mouseDX = this.mouseDY = 0;
      this.wheelNotches = 0;
      // Released on purpose: must not be treated as "lock lost" (which pauses).
      this.pointerLocked = false;
      this.releasePointerLock();
    }
  }

  releasePointerLock() {
    if (document.pointerLockElement === this.element) {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
  }

  private emit(a: GameAction) {
    this.onAction(a);
  }

  private handleBlur = () => {
    this.keys.clear();
    this.leftDown = this.rightDown = this.middleDown = this.ctrl = false;
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return;
    const key = (e.key || '').toLowerCase();
    if (e.key === 'Control') this.ctrl = true;
    if (e.code === 'Escape' || e.key === 'Escape') {
      this.emit('pause');
      return;
    }
    // ";" (character, any keyboard layout): shows the cursor like Escape, but
    // without opening the menu; again (or a click in the game) takes it back.
    // With the mouse switched off (keyboard riding), it gives the mouse back.
    if (e.key === ';' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (e.repeat) return;
      if (!this.mouseEnabled) {
        this.emit('toggleMouse');
        return;
      }
      if (this.pointerLocked || document.pointerLockElement === this.element) {
        // Released on purpose: not a "lock lost" (which opens the pause menu)
        this.pointerLocked = false;
        this.leftDown = this.rightDown = this.middleDown = false;
        this.releasePointerLock();
        this.emit('cursorFree');
      } else if (this.enabled && this.pointerLockEnabled) {
        try {
          const p = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === 'function') p.catch(() => undefined);
        } catch {
          // pointer lock not available (iframe / headless): the cursor stays
        }
      }
      return;
    }
    if (!this.enabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // F8 or B: free camera in / out
    if (e.code === 'F8' || key === 'b') {
      e.preventDefault();
      if (e.repeat) return;
      // switched here at once (keys pressed right after already fly); the
      // engine keeps it in step with the game state every frame
      this.setFreeCam(!this.freeCam);
      this.emit('freeCam');
      return;
    }
    if (this.freeCam) {
      // Only the camera keys work; the hoverboard ones do nothing
      if (e.code.startsWith('Arrow') || e.code === 'Space' || ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.keys.add(`key:${key}`);
      if (e.repeat) return;
      if (key === 'r') this.emit('freeCamReset');
      else if (key === 'i') this.emit('zoomIn');
      else if (key === 'o') this.emit('zoomOut');
      return;
    }

    const isMove = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) || ['z', 'q'].includes(key);
    if (isMove || e.code === 'Space') e.preventDefault();
    if (e.repeat) {
      this.keys.add(e.code);
      this.keys.add(`key:${key}`);
      // Holding + / - keeps changing the cruise speed (1 km/h steps)
      const now = performance.now();
      if (now - this.lastCruiseRepeat > 110) {
        const up = key === '+' || key === '=' || e.code === 'NumpadAdd';
        const down = key === '-' || key === '_' || e.code === 'NumpadSubtract';
        if (up || down) {
          this.lastCruiseRepeat = now;
          this.emit(up ? 'cruiseUp' : 'cruiseDown');
        }
      }
      return;
    }
    this.keys.add(e.code);
    this.keys.add(`key:${key}`);

    // Autopilot: steering keys queue turns, braking disengages. A / D are the
    // letters (on AZERTY the key left of S is Q, the regenerative brake).
    if (this.autopilotOn && this.mounted) {
      if (key === 'a' || e.code === 'ArrowLeft') this.emit('autopilotLeft');
      if (key === 'd' || e.code === 'ArrowRight') this.emit('autopilotRight');
      if (e.code === 'KeyS' || e.code === 'ArrowDown') this.emit('emergencyBrake');
      // Z (the character, any layout): lane to the left (X, lane to the right, is handled with the exit)
      if (key === 'z') this.emit('autopilotLaneLeft');
    }
    // Lane keeping: Z / X = lane to the left / right. Riding with the keyboard
    // (mouse off) on AZERTY, the Z key is the throttle and keeps that role.
    const laneKey = this.laneKeepOn && !this.autopilotOn && this.mounted && (this.mouseEnabled || e.code !== 'KeyW');
    if (laneKey && key === 'z') this.emit('laneKeepLeft');
    // Lane keeping with the mouse driving: the letters A / D or the arrows ask
    // for a turn at the next junction (riding with the keyboard they steer)
    if (this.laneKeepOn && !this.autopilotOn && this.mounted && this.mouseEnabled) {
      if (key === 'a' || e.code === 'ArrowLeft') this.emit('laneKeepTurnLeft');
      if (key === 'd' || e.code === 'ArrowRight') this.emit('laneKeepTurnRight');
    }
    // Following distance (lane keeping, adaptive cruise, autopilot): ↑ closer,
    // ↓ farther, while the mouse drives (riding with the keyboard they drive)
    if (this.mounted && this.mouseEnabled) {
      if (e.code === 'ArrowUp') this.emit('accCloser');
      if (e.code === 'ArrowDown') this.emit('accFarther');
    }
    // Q (the letter): regenerative braking on / off. On AZERTY the Q key is
    // also "left" for walking and keyboard riding: it keeps that role then.
    if (key === 'q' && !(e.code === 'KeyA' && (!this.mounted || !this.mouseEnabled))) this.emit('regen');

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      const now = performance.now();
      if (now - this.lastShiftTap < 300) this.emit('overdriveBurst');
      this.lastShiftTap = now;
    }

    if (e.code === 'Space') { this.emit('jump'); return; }
    // T / Enter: write to the other players (online). The cursor is freed on
    // purpose (typing, and Escape then closes the chat, not the game).
    if (key === 't' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      if (this.pointerLocked || document.pointerLockElement === this.element) {
        this.pointerLocked = false;
        this.leftDown = this.rightDown = this.middleDown = false;
        this.releasePointerLock();
      }
      this.emit('chat');
      return;
    }
    switch (key) {
      case 'e': this.emit('interact'); break;
      case 'f': this.emit('power'); break;
      case 'm': this.emit('map'); break;
      case 'l': this.emit('lights'); break;
      case 'r': this.emit('cruise'); break;
      case 'p': {
        // On: one press takes the autopilot off (take over at once). Off: it
        // comes on only with a second press right after the first.
        const now = performance.now();
        if (this.autopilotOn || now - this.lastAutopilotTap < DOUBLE_P) {
          this.lastAutopilotTap = 0;
          this.emit('autopilot');
        } else {
          this.lastAutopilotTap = now;
          this.emit('autopilotArm');
        }
        break;
      }
      case 'x': this.emit(laneKey ? 'laneKeepRight' : 'autopilotExit'); break;
      case 'u': this.emit('autopilotEntry'); break; // take the highway (autopilot, in town)
      case 'j': this.emit('laneKeep'); break;
      case 'c': this.emit('view'); break;
      case 'n': this.emit('speedLimit'); break;
      case 'v': this.emit('driveMode'); break;
      case 'k': this.emit('horn'); break;
      case 'y': this.emit('timeCycle'); break;
      case 'g': this.emit('music'); break;
      case 'h': this.emit('help'); break;
      case 'i': this.emit('zoomIn'); break;
      case 'o': this.emit('zoomOut'); break;
      case '+': case '=': this.emit('cruiseUp'); break;
      case '-': case '_': this.emit('cruiseDown'); break;
      default: break;
    }
    // (numpad + / - already arrive as the '+' / '-' characters above: one step each)
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const key = (e.key || '').toLowerCase();
    if (e.key === 'Control') this.ctrl = false;
    this.keys.delete(e.code);
    this.keys.delete(`key:${key}`);
    // Shift+letter changes e.key case; clear both variants.
    this.keys.delete(`key:${key.toUpperCase()}`);
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.touchMode) return;
    // (the free camera always takes the mouse: it is how it looks around)
    if (!this.enabled || !(this.mouseEnabled || this.freeCam)) return;
    if (e.ctrlKey) this.ctrl = true;
    if (this.pointerLockEnabled && !this.pointerLocked && e.button === 0 && !e.ctrlKey) {
      // First click captures the mouse; it must not count as a foot press.
      this.ignoreNextClick = true;
      try {
        const p = this.element.requestPointerLock() as unknown as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(() => undefined);
      } catch {
        // pointer lock not available (iframe / headless): ignore
      }
      return;
    }
    // Free camera: the buttons are not the feet (held, they only drag the view)
    if (this.freeCam) {
      if (e.button === 0) this.leftDown = true;
      if (e.button === 2) this.rightDown = true;
      if (e.button === 1) e.preventDefault();
      return;
    }
    if (e.button === 0) this.leftDown = true;
    if (e.button === 2) this.rightDown = true;
    if (e.button === 1) {
      e.preventDefault();
      this.middleDown = true;
      if (!this.leftDown && this.mounted) this.registerMiddleClick();
    }
  };

  private registerMiddleClick() {
    const now = performance.now();
    if (!this.regenMode) {
      // ×1 = 0 %, ×2 = 100 % (+ burst with the upgrade), ×3 = -100 % (full reverse)
      this.middleClicks = now - this.lastMiddleClick < 450 ? this.middleClicks + 1 : 1;
      this.lastMiddleClick = now;
      if (this.middleTimer) clearTimeout(this.middleTimer);
      if (this.middleClicks >= 3) {
        this.middleClicks = 0;
        this.emit('throttleReverse');
        return;
      }
      this.middleTimer = setTimeout(() => {
        if (this.middleClicks === 1) this.emit('throttleZero');
        if (this.middleClicks === 2) {
          this.emit('throttleMax');
          this.emit('overdriveBurst');
        }
        this.middleClicks = 0;
      }, 460);
      return;
    }
    // Regenerative braking on. A click right after a double click (a triple click) is part of it: ignored
    if (now - this.lastMiddleReset < 450) {
      this.lastMiddleReset = now;
      return;
    }
    this.middleClicks = now - this.lastMiddleClick < 450 ? this.middleClicks + 1 : 1;
    this.lastMiddleClick = now;
    if (this.middleTimer) clearTimeout(this.middleTimer);
    if (this.middleClicks >= 2) {
      // Double click: throttle back to 0 % right away
      this.middleClicks = 0;
      this.lastMiddleReset = now;
      this.emit('throttleReset');
      return;
    }
    // Single click (no second one coming): hold the throttle where it is
    this.middleTimer = setTimeout(() => {
      if (this.middleClicks === 1) this.emit('throttleHold');
      this.middleClicks = 0;
    }, 460);
  }

  private handleMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.leftDown = false;
      this.ignoreNextClick = false;
    }
    if (e.button === 2) this.rightDown = false;
    if (e.button === 1) this.middleDown = false;
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (!this.mouseEnabled && !this.freeCam) return;
    const orbiting = (this.ctrl && this.rightDown) || (this.leftDown && this.middleDown);
    if (this.pointerLocked || orbiting || (this.freeCam && (this.leftDown || this.rightDown))) {
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (!this.enabled || !(this.mouseEnabled || this.freeCam)) return;
    e.preventDefault();
    if (e.deltaY === 0) return;
    // Normalise trackpads (many small deltas) and mice (±100).
    const step = Math.sign(e.deltaY) * Math.max(1, Math.min(3, Math.round(Math.abs(e.deltaY) / 100)));
    this.wheelNotches -= step; // wheel up = throttle up
  };

  private handleContextMenu = (e: MouseEvent) => e.preventDefault();

  private handlePointerLockChange = () => {
    const locked = document.pointerLockElement === this.element;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = locked;
    if (!locked) {
      this.leftDown = this.rightDown = this.middleDown = false;
      if (wasLocked && this.enabled) this.onPointerLockLost();
    }
  };

  get isIgnoringClick() {
    return this.ignoreNextClick;
  }
}
