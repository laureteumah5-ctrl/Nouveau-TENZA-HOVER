// Phones and tablets: touch detection, phone vs tablet, and the touch mode of
// the session. A tablet with a real mouse / keyboard plugged in goes back to
// the PC controls for the session as soon as one of them is used.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GameSettings } from '../types';

/** Smallest screen side under which the device is a phone (CSS px). */
export const PHONE_MAX_SIDE = 600;

const hasWindow = () => typeof window !== 'undefined';

/** A touch screen is the main pointer (or at least present). */
export function isTouchDevice(): boolean {
  if (!hasWindow()) return false;
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
  } catch {
    // ignore
  }
  return (navigator.maxTouchPoints ?? 0) > 0;
}

const smallestSide = () => (hasWindow() ? Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight) : 9999);

export function isPhone(): boolean {
  return isTouchDevice() && smallestSide() < PHONE_MAX_SIDE;
}

export function isTablet(): boolean {
  return isTouchDevice() && smallestSide() >= PHONE_MAX_SIDE;
}

/** What the browser says of the computer: processors, memory (GB), graphics renderer (read once). */
let hint: { cores?: number; memoryGb?: number; gpu?: string } | null = null;
export function hardwareHint(): { cores?: number; memoryGb?: number; gpu?: string } {
  if (hint) return hint;
  let gpu = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl') || c.getContext('experimental-webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // no WebGL here: the game says so itself
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  hint = { cores: nav.hardwareConcurrency || undefined, memoryGb: nav.deviceMemory || undefined, gpu };
  return hint;
}

/** iOS / iPadOS (Safari and every browser there): no orientation lock, permission for the gyroscope. */
export function isIOS(): boolean {
  if (!hasWindow()) return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/** Started as the installed app (home screen / desktop), not in a browser tab. */
export function isStandalone(): boolean {
  if (!hasWindow()) return false;
  const mq = (m: string) => typeof matchMedia === 'function' && matchMedia(`(display-mode: ${m})`).matches;
  return mq('fullscreen') || mq('standalone') || mq('minimal-ui') || (navigator as { standalone?: boolean }).standalone === true;
}

// --- Touch mode of the session ---------------------------------------------------------------
let touchNow = isTouchDevice();
/** A real mouse or keyboard was used: PC controls for the rest of the session. */
let pcUsed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function markPc() {
  if (pcUsed) return;
  pcUsed = true;
  emit();
}

if (hasWindow()) {
  // A mouse that really moves (touch screens fire no pointermove of type mouse)
  window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) markPc(); }, { passive: true });
  window.addEventListener('keydown', (e) => { if (!e.isComposing && e.key && e.key.length === 1 && touchNow && !isTypingTarget(e.target)) markPc(); });
  try {
    window.matchMedia?.('(pointer: coarse)').addEventListener?.('change', () => {
      touchNow = isTouchDevice();
      emit();
    });
  } catch {
    // ignore
  }
}

function isTypingTarget(t: EventTarget | null) {
  return t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);
}

/** The touch screen drives the game (auto: a touch device nobody used a mouse / keyboard on). */
export function touchModeFor(setting: GameSettings['touchControls'] | undefined): boolean {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return touchNow && !pcUsed;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => `${touchNow ? 1 : 0}${pcUsed ? 1 : 0}`;

/** Touch mode, re-rendering when it changes (a mouse plugged into a tablet, …). */
export function useIsTouch(setting?: GameSettings['touchControls']): boolean {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return touchModeFor(setting);
}

/** A touch screen is there at all (the Touch settings are shown). */
export function useHasTouch(): boolean {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  return touchNow;
}

/**
 * Tilt steering: iOS asks the player first (from a tap). Resolves false when
 * refused or when there is no gyroscope at all.
 */
export async function requestTiltPermission(): Promise<boolean> {
  if (!hasWindow() || typeof DeviceOrientationEvent === 'undefined') return false;
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
  if (typeof D.requestPermission !== 'function') return true;
  try {
    return (await D.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/**
 * Height of the on-screen keyboard (px, 0 when closed), from visualViewport:
 * a text field opened over the game sits just above it, the game itself does
 * not move.
 */
export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!active || !vv) {
      setInset(0);
      return;
    }
    const on = () => {
      setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
      // (iOS scrolls the page to the field: the game stays put)
      if (window.scrollY) window.scrollTo(0, 0);
    };
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, [active]);
  return inset;
}

/** Light vibration when the device can (and the player wants it). */
export function haptic(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // ignore
  }
}
