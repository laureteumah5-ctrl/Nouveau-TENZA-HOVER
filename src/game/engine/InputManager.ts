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
//   TAB or ² (Backquote) phone: out / away (also in the free camera; Escape puts it away first).
//   While it is out the cursor is free and the mouse works the phone (it no longer
//   drives); the keyboard, cruise control, lane keeping and the autopilot carry on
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
// Laptop touchpad mode (Pause › Settings › Touchpad, or chosen at start-up):
// no mouse, no keyboard. Here only the cursor capture (the first tap, raw
// movement where allowed); the gestures are TouchpadInput's
// (touchpadGestures.ts): one finger = handlebar, two-finger scroll = throttle
// lever / camera, click held = boost, double tap = burst, quick flick up =
// jump, two-finger click ×1 / ×2 / ×3 = throttle 0 / 100 / -100 % (the middle
// click's logic), two-finger long press = radial menu (pause, view, lights,
// autopilot…), tap = interact, pinch = zoom. A touchpad scroll in mouse mode
// counts one wheel notch every ~40 px (middleClick.ts).
// Movement keys use physical key codes, so ZQSD works on AZERTY keyboards.

import { CLICK_DECIDE_MS, ThrottleClickCounter, wheelNotches, type ThrottleClick, type WheelAccumulator } from './middleClick';

export type GameAction =
  | 'jump' | 'interact' | 'power' | 'map' | 'pause' | 'lights' | 'cruise' | 'cruiseUp' | 'cruiseDown'
  | 'autopilot' | 'freeCam' | 'freeCamReset' | 'view' | 'speedLimit' | 'driveMode' | 'timeCycle' | 'horn' | 'music' | 'help' | 'zoomIn' | 'zoomOut'
  | 'throttleZero' | 'throttleMax' | 'throttleReverse' | 'throttleHold' | 'throttleReset' | 'overdriveBurst' | 'emergencyBrake'
  | 'autopilotLeft' | 'autopilotRight' | 'autopilotExit' | 'autopilotEntry' | 'autopilotLaneLeft' | 'autopilotLaneRight' | 'toggleMouse' | 'cursorFree' | 'chat'
  | 'laneKeep' | 'laneKeepLeft' | 'laneKeepRight' | 'laneKeepTurnLeft' | 'laneKeepTurnRight'
  | 'regen' | 'accCloser' | 'accFarther' | 'autopilotArm'
  /** Phone / tablet buttons: get on (or call the board when it is far) / get off. */
  | 'boardMount' | 'boardMountHere' | 'boardDismount'
  /** Touchpad: the browser refused to capture the cursor again (right after a release): tap again. */
  | 'cursorRetry'
  /** Tab / ² / the HUD button: the phone out or away. */
  | 'phone'
  /** R on foot: the home's things (garage, TV, rack, front door lock, doorbell). */
  | 'homeUse'
  /** TENZA E-SKATE (keys 1 … 5, the X-REMOTE's buttons): remote on / off, LED strips, direction, stance (the mode is driveMode). */
  | 'skateRemote' | 'skateLights' | 'skateDirection' | 'skateStance'
  /** Mode tournage: no interface (F9), the cinematic camera's next shot (F10). */
  | 'filmMode' | 'filmShot';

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
  private middleCounter = new ThrottleClickCounter();
  private wheelAcc: WheelAccumulator = { acc: 0, lastT: -Infinity };
  private middleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastShiftTap = 0;
  private lastCruiseRepeat = 0;
  /** First press of P (the autopilot comes on with a second one within DOUBLE_P ms). */
  private lastAutopilotTap = 0;
  private ignoreNextClick = false;
  /** Touchpad: refused captures in a row; from 2 on (iframe, no permission) the cursor stays free and steers by its place. */
  private lockFails = 0;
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
  /** Laptop touchpad mode (TouchpadInput reads the gestures): only the cursor capture stays here. */
  touchpadMode = false;
  /** The phone is out: the mouse works it (no capture, no feet, no wheel), Tab / ² put it away even in a menu-less pause. */
  phoneOpen = false;
  /** A left click on the 3D view (where: -1..1, the middle while the cursor is captured), e.g. on a board to take. */
  onWorldClick: ((x: number, y: number) => void) | null = null;

  constructor(
    private element: HTMLElement,
    private onAction: (a: GameAction) => void,
    private onPointerLockLost: () => void,
  ) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleBlur);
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
    document.removeEventListener('visibilitychange', this.handleBlur);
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
      back: this.enabled && (k.has('KeyS') || k.has('key:s')),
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

  /** When E was last let go (ms, performance.now()): how long it was held, whatever the frame rate. */
  interactUpAt = 0;

  /** E held down (the e-skate's power: held a second). */
  get holdingInteract(): boolean {
    return this.enabled && (this.keys.has('KeyE') || this.keys.has('key:e'));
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

  /**
   * Capture the cursor. On a touchpad, raw movement where the browser allows
   * it (no pointer acceleration on Windows); a refusal (right after a release
   * the browser waits ~1 s) asks the player to tap again.
   */
  lockPointer() {
    const el = this.element as HTMLElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    const fail = () => {
      this.lockFails++;
      if (this.touchpadMode && this.lockFails < 2) this.emit('cursorRetry');
    };
    try {
      if (this.touchpadMode) {
        const p = el.requestPointerLock({ unadjustedMovement: true });
        if (p && typeof p.catch === 'function') {
          p.catch((err: unknown) => {
            if ((err as { name?: string })?.name === 'NotSupportedError') {
              try {
                const q = el.requestPointerLock();
                if (q && typeof q.catch === 'function') q.catch(fail);
              } catch {
                fail();
              }
            } else fail();
          });
        }
        return;
      }
      const p = el.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      // pointer lock not available (iframe / headless): the cursor stays
      fail();
    }
  }

  /** The phone out / away: the cursor is freed for it (on purpose: no pause), the feet let go. */
  setPhoneOpen(open: boolean) {
    if (open === this.phoneOpen) return;
    this.phoneOpen = open;
    if (open) {
      this.releaseCursor();
      this.wheelNotches = 0;
      this.mouseDX = this.mouseDY = 0;
    }
  }

  /** Free the cursor on purpose (touchpad radial menu › pause): not a "lock lost" that would pause twice. */
  releaseCursor() {
    this.pointerLocked = false;
    this.leftDown = this.rightDown = this.middleDown = false;
    this.releasePointerLock();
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
    // Tab or ² (the key left of 1, Backquote): the phone. Out only while the
    // game runs (in the menus Tab moves the focus as usual); put away any time.
    if ((e.code === 'Tab' || e.code === 'Backquote') && !e.ctrlKey && !e.metaKey && !e.altKey && (this.enabled || this.phoneOpen)) {
      e.preventDefault();
      if (!e.repeat) this.emit('phone');
      return;
    }
    if (!this.enabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // F8 or B: free camera in / out
    // F9: mode tournage (no interface) · F10: the cinematic camera's next shot
    if (e.code === 'F9' || e.code === 'F10') {
      e.preventDefault();
      if (!e.repeat) this.emit(e.code === 'F9' ? 'filmMode' : 'filmShot');
      return;
    }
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
      if (e.code === 'KeyS') this.emit('emergencyBrake');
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
    // Following distance (lane keeping, adaptive cruise, autopilot): ↓ only
    // ever shortens it (it never brakes nor reverses); ↑ lengthens it while
    // the mouse drives (riding with the keyboard ↑ is the throttle)
    if (this.mounted) {
      if (e.code === 'ArrowDown') this.emit('accCloser');
      if (e.code === 'ArrowUp' && this.mouseEnabled) this.emit('accFarther');
    }
    // Q (the letter): regenerative braking on / off. On AZERTY the Q key is
    // also "left" for walking and keyboard riding: it keeps that role then.
    if (this.mounted && key === 'q' && !(e.code === 'KeyA' && !this.mouseEnabled)) this.emit('regen');

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      const now = performance.now();
      if (this.mounted && now - this.lastShiftTap < 300) this.emit('overdriveBurst');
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
    // On foot the hoverboard's keys (lights, cruise control, autopilot, lane keeping, drive mode,
    // horn, regenerative braking, speed limit, overdrive …) do nothing: only the walking keys,
    // E / F to get on and power the board, and the general ones (map, camera, chat, music, help …)
    const ride = this.mounted;
    // 1 … 5 (the digit keys, whatever the layout: on AZERTY they give & é " ' ( ):
    // the e-skate's X-REMOTE buttons (nothing for the other boards)
    const digit = /^(Digit|Numpad)([1-5])$/.exec(e.code);
    if (digit) {
      const acts: GameAction[] = ['skateRemote', 'driveMode', 'skateLights', 'skateDirection', 'skateStance'];
      this.emit(acts[Number(digit[2]) - 1]);
      return;
    }
    switch (key) {
      case 'e': this.emit('interact'); break;
      case 'f': this.emit('power'); break;
      case 'm': this.emit('map'); break;
      case 'l': if (ride) this.emit('lights'); break;
      case 'r': this.emit(ride ? 'cruise' : 'homeUse'); break;
      case 'p': {
        if (!ride) break;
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
      case 'x': if (ride) this.emit(laneKey ? 'laneKeepRight' : 'autopilotExit'); break;
      case 'u': if (ride) this.emit('autopilotEntry'); break; // take the highway (autopilot, in town)
      case 'j': if (ride) this.emit('laneKeep'); break;
      case 'c': this.emit('view'); break;
      case 'n': if (ride) this.emit('speedLimit'); break;
      case 'v': if (ride) this.emit('driveMode'); break;
      case 'k': if (ride) this.emit('horn'); break;
      case 'y': this.emit('timeCycle'); break;
      case 'g': this.emit('music'); break;
      case 'h': this.emit('help'); break;
      case 'i': this.emit('zoomIn'); break;
      case 'o': this.emit('zoomOut'); break;
      case '+': case '=': if (ride) this.emit('cruiseUp'); break;
      case '-': case '_': if (ride) this.emit('cruiseDown'); break;
      default: break;
    }
    // (numpad + / - already arrive as the '+' / '-' characters above: one step each)
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const key = (e.key || '').toLowerCase();
    if (e.code === 'KeyE' || key === 'e') this.interactUpAt = performance.now();
    if (e.key === 'Control') this.ctrl = false;
    this.keys.delete(e.code);
    this.keys.delete(`key:${key}`);
    // Shift+letter changes e.key case; clear both variants.
    this.keys.delete(`key:${key.toUpperCase()}`);
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.touchMode) return;
    // (the phone is out: the cursor stays free for it, a click in the game does nothing)
    if (this.phoneOpen) return;
    if (this.touchpadMode) {
      // The first tap captures the cursor (and is no gesture); the rest is TouchpadInput's
      if (this.enabled && this.pointerLockEnabled && !this.pointerLocked && e.button === 0 && this.lockFails < 2) {
        this.ignoreNextClick = true;
        this.lockPointer();
      }
      return;
    }
    // (the free camera always takes the mouse: it is how it looks around)
    if (!this.enabled || !(this.mouseEnabled || this.freeCam)) return;
    if (e.button === 0 && !this.freeCam && !e.ctrlKey && this.onWorldClick) {
      const r = this.element.getBoundingClientRect();
      if (this.pointerLocked) this.onWorldClick(0, 0);
      else if (r.width > 0 && r.height > 0) this.onWorldClick(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    }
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

  /**
   * Middle click (mouse) — or two-finger click (touchpad): ×1 / ×2 / ×3 =
   * throttle 0 % / 100 % (+ burst with the upgrade) / -100 % (full reverse);
   * with regenerative braking on: ×1 = hold the throttle where it is, ×2 =
   * back to 0 % (ThrottleClickCounter, middleClick.ts).
   */
  registerMiddleClick() {
    const now = performance.now();
    this.middleCounter.regen = this.regenMode;
    if (this.middleTimer) clearTimeout(this.middleTimer);
    const immediate = this.middleCounter.press(now);
    if (immediate) {
      this.emitThrottle(immediate);
      return;
    }
    this.middleTimer = setTimeout(() => {
      const a = this.middleCounter.due(Number.POSITIVE_INFINITY);
      if (a) this.emitThrottle(a);
    }, CLICK_DECIDE_MS);
  }

  private emitThrottle(a: ThrottleClick) {
    this.emit(a);
    if (a === 'throttleMax') this.emit('overdriveBurst');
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
    if (this.touchpadMode) return;
    if (!this.mouseEnabled && !this.freeCam) return;
    const orbiting = (this.ctrl && this.rightDown) || (this.leftDown && this.middleDown);
    if (this.pointerLocked || orbiting || (this.freeCam && (this.leftDown || this.rightDown))) {
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.touchpadMode || this.phoneOpen) return;
    if (!this.enabled || !(this.mouseEnabled || this.freeCam)) return;
    e.preventDefault();
    if (e.deltaY === 0) return;
    // A mouse wheel notch (±100 / 120, or lines) counts as before; a touchpad's
    // stream of small pixel deltas gives a notch every ~40 px (not one per event)
    this.wheelNotches -= wheelNotches(this.wheelAcc, e.deltaY, e.deltaMode, e.timeStamp || performance.now()); // wheel up = throttle up
  };

  private handleContextMenu = (e: MouseEvent) => e.preventDefault();

  private handlePointerLockChange = () => {
    const locked = document.pointerLockElement === this.element;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = locked;
    if (locked) this.lockFails = 0;
    if (!locked) {
      this.leftDown = this.rightDown = this.middleDown = false;
      if (wasLocked && this.enabled) this.onPointerLockLost();
    }
  };

  get isIgnoringClick() {
    return this.ignoreNextClick;
  }
}
