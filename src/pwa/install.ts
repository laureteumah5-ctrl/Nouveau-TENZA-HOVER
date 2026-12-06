// Installing the game (imported first in main.tsx, so that the browser's
// install offer is never missed): keeps `beforeinstallprompt` for a click on
// « Installer », knows when the game is installed, and the one reminder after
// the second finished game (« Plus tard » = 14 days, not while installed). If
// the installed app is removed, the browser offers the install again
// (beforeinstallprompt): the button and the reminder come back.
import { useSyncExternalStore } from 'react';
import { isIOS, isStandalone } from '../utils/device';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SNOOZE_KEY = 'TENZA_PWA_INSTALL_SNOOZE_UNTIL';
const INSTALLED_KEY = 'TENZA_PWA_INSTALLED';
const GAMES_KEY = 'TENZA_PWA_GAMES_DONE';
const SNOOZE_MS = 14 * 24 * 3600 * 1000;

const store = (k: string, v?: string) => {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch { /* private mode */ }
  return null;
};

/** How the game can be installed here. */
export type InstallWay = 'prompt' | 'ios' | 'menu' | 'none';
interface State {
  way: InstallWay;
  installed: boolean;
  /** The reminder toast is up. */
  toast: boolean;
  /** Just installed: the « TENZA HOVER installé » notice. */
  justInstalled: boolean;
}

let deferred: InstallPromptEvent | null = null;
/** Started from the home screen (checked once, before any full screen of the page). */
export const launchedStandalone = isStandalone();
let state: State = {
  way: 'none',
  installed: launchedStandalone || store(INSTALLED_KEY) === '1',
  toast: false,
  justInstalled: false,
};
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

function guessWay(): InstallWay {
  if (state.installed || typeof navigator === 'undefined') return 'none';
  if (deferred) return 'prompt';
  if (isIOS()) return 'ios';
  // (Chrome / Edge fire beforeinstallprompt when they can install; other browsers install from their menu)
  const ua = navigator.userAgent;
  return /Android/.test(ua) && /Firefox|SamsungBrowser|OPR|Opera|YaBrowser/.test(ua) ? 'menu' : 'none';
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // (no mini-bar: our button asks, from a click)
    deferred = e as InstallPromptEvent;
    // (the browser offers it again: the app was removed — it can be installed again)
    if (!launchedStandalone) {
      try { localStorage.removeItem(INSTALLED_KEY); } catch { /* private mode */ }
      set({ installed: false, way: 'prompt' });
    }
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    store(INSTALLED_KEY, '1');
    set({ installed: true, way: 'none', toast: false, justInstalled: true });
  });
  state = { ...state, way: guessWay() };
}

export function useInstall(): State {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
}

/** The browser's install dialog (only from a click). Returns true if accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  set({ way: 'none', toast: false });
  await e.prompt();
  const { outcome } = await e.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
  if (outcome !== 'accepted') set({ way: guessWay() });
  return outcome === 'accepted';
}

/** « Plus tard » on the reminder: not again for 14 days. */
export function snoozeInstall(now = Date.now()) {
  store(SNOOZE_KEY, String(now + SNOOZE_MS));
  set({ toast: false });
}
export const dismissInstalledNotice = () => set({ justInstalled: false });

/** A game was finished: after the second one, the reminder shows once (when the game can be installed). */
export function noteGameFinished(now = Date.now()) {
  const n = Number(store(GAMES_KEY) ?? 0) + 1;
  store(GAMES_KEY, String(n));
  if (n < 2 || state.installed || state.way === 'none') return;
  if (now < Number(store(SNOOZE_KEY) ?? 0)) return;
  // (shown once: then snoozed until the player chooses)
  store(SNOOZE_KEY, String(now + SNOOZE_MS));
  set({ toast: true });
}
