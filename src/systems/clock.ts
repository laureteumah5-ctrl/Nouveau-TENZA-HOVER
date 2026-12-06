// The phone's « Horloge » app and the new year's countdown, as pure functions
// (tested by scripts/test-clock.ts), plus the small stores of the timers and
// the stopwatch (kept on the device: they go on while the phone is away).
//
// The game's time: « heure du jeu » (the day/night cycle, 24 h in 20 min,
// set by hand in the app) or « heure en direct » (the device's real time).
// On 31 December 2026 and 1 January 2027, connecting to the game puts it on
// the real time (for the countdown to midnight); otherwise nothing changes.
import { useSyncExternalStore } from 'react';

export type ClockMode = 'game' | 'live';

/** The device's time as a game hour (0..24). */
export const realHour = (d: Date = new Date()) => d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;

/** 31 December 2026 or 1 January 2027 (local): the game follows the real time when one connects. */
export const isNewYear2027Window = (d: Date = new Date()) =>
  (d.getFullYear() === 2026 && d.getMonth() === 11 && d.getDate() === 31) || (d.getFullYear() === 2027 && d.getMonth() === 0 && d.getDate() === 1);

/**
 * The new year's countdown: before midnight on 31 December 2026, the time
 * left; on 1 January 2027, « Bonne année ». It reads only the device's real
 * date: the game's time (« heure du jeu », set by hand or running 24 h in
 * 20 min) never starts it.
 */
export function newYearCountdown(d: Date = new Date()): { phase: 'none' } | { phase: 'before'; msLeft: number; year: number } | { phase: 'after'; year: number; msSince: number } {
  if (!isNewYear2027Window(d)) return { phase: 'none' };
  const y = d.getFullYear();
  if (d.getMonth() === 11 && d.getDate() === 31) {
    const midnight = new Date(y + 1, 0, 1).getTime();
    return { phase: 'before', msLeft: Math.max(0, midnight - d.getTime()), year: y + 1 };
  }
  if (d.getMonth() === 0 && d.getDate() === 1) return { phase: 'after', year: y, msSince: d.getTime() - new Date(y, 0, 1).getTime() };
  return { phase: 'none' };
}

/** « 02:14:09 » (hours shown when there are some), « 09.4 » under 10 s with `tenths`. */
export function fmtDuration(ms: number, tenths = false): string {
  const t = Math.max(0, ms);
  const h = Math.floor(t / 3600000), m = Math.floor((t % 3600000) / 60000), s = Math.floor((t % 60000) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = h ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return tenths ? `${base}.${Math.floor((t % 1000) / 100)}` : base;
}

/** A game hour typed as hours and minutes (wrapped to 0..24). */
export const toHour = (h: number, m: number) => ((((h + m / 60) % 24) + 24) % 24);

// --- Timers and stopwatch (the device's own, real time) --------------------------------------
export interface ClockTimer { id: string; label: string; durationMs: number; /** When it rings (ms), or null while paused. */ endsAt: number | null; /** Time left while paused. */ leftMs: number; rung: boolean }
export interface Stopwatch { startedAt: number | null; accMs: number; laps: number[] }
interface ClockData { timers: ClockTimer[]; stopwatch: Stopwatch }

const KEY = 'TENZA_CLOCK';
let data: ClockData = { timers: [], stopwatch: { startedAt: null, accMs: 0, laps: [] } };
try {
  const raw = typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem(KEY) || 'null') : null;
  if (raw && Array.isArray(raw.timers) && raw.stopwatch) data = raw;
} catch { /* a fresh clock */ }
const subs = new Set<() => void>();
function set(next: ClockData) {
  data = next;
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* this session only */ }
  subs.forEach((f) => f());
}
export const useClockData = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => data, () => data);
export const clockData = () => data;

export const timerLeft = (t: ClockTimer, now = Date.now()) => (t.endsAt == null ? t.leftMs : Math.max(0, t.endsAt - now));
export const stopwatchMs = (s: Stopwatch, now = Date.now()) => s.accMs + (s.startedAt != null ? now - s.startedAt : 0);

export const clock = {
  addTimer(durationMs: number, label: string, now = Date.now()) {
    const t: ClockTimer = { id: `t${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, label: label.slice(0, 30), durationMs, endsAt: now + durationMs, leftMs: durationMs, rung: false };
    set({ ...data, timers: [t, ...data.timers].slice(0, 8) });
  },
  pauseTimer(id: string, now = Date.now()) {
    set({ ...data, timers: data.timers.map((t) => (t.id === id && t.endsAt != null ? { ...t, leftMs: timerLeft(t, now), endsAt: null } : t)) });
  },
  resumeTimer(id: string, now = Date.now()) {
    set({ ...data, timers: data.timers.map((t) => (t.id === id && t.endsAt == null && t.leftMs > 0 ? { ...t, endsAt: now + t.leftMs } : t)) });
  },
  restartTimer(id: string, now = Date.now()) {
    set({ ...data, timers: data.timers.map((t) => (t.id === id ? { ...t, endsAt: now + t.durationMs, leftMs: t.durationMs, rung: false } : t)) });
  },
  removeTimer(id: string) {
    set({ ...data, timers: data.timers.filter((t) => t.id !== id) });
  },
  /** Timers that have just finished (each one once): marked as rung. */
  takeRung(now = Date.now()): ClockTimer[] {
    const due = data.timers.filter((t) => !t.rung && t.endsAt != null && t.endsAt <= now);
    if (due.length) set({ ...data, timers: data.timers.map((t) => (due.includes(t) ? { ...t, rung: true, leftMs: 0 } : t)) });
    return due;
  },
  startStopwatch(now = Date.now()) {
    if (data.stopwatch.startedAt == null) set({ ...data, stopwatch: { ...data.stopwatch, startedAt: now } });
  },
  pauseStopwatch(now = Date.now()) {
    const s = data.stopwatch;
    if (s.startedAt != null) set({ ...data, stopwatch: { ...s, accMs: stopwatchMs(s, now), startedAt: null } });
  },
  lap(now = Date.now()) {
    const s = data.stopwatch;
    set({ ...data, stopwatch: { ...s, laps: [stopwatchMs(s, now), ...s.laps].slice(0, 50) } });
  },
  resetStopwatch() {
    set({ ...data, stopwatch: { startedAt: null, accMs: 0, laps: [] } });
  },
};
