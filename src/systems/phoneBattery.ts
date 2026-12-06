// The phone's own battery (pure, tested by scripts/test-phone-battery.ts):
// it runs down in 2 days of the game and charges only when put on the
// hoverboard. Kept apart from Phone.ts so that GameRules can use it.
import type { GameState } from '../types';
import { getHoverboard } from '../data/hoverboards';

// --- The phone's own battery ------------------------------------------------------------------

/** Full to empty in 2 days of the game (48 game hours). */
export const PHONE_DRAIN_PER_HOUR = 100 / 48;
/** Put on the hoverboard: empty to full in 2 game hours (from the board's battery). */
export const PHONE_CHARGE_PER_HOUR = 50;
/** Levels that bring a notice on the way down (%). */
export const PHONE_LOW_LEVELS = [20, 5];

/** The phone's battery (%), 100 when never set. */
export const phoneBatteryOf = (s: Pick<GameState, 'phoneBattery'>) => Math.max(0, Math.min(100, s.phoneBattery ?? 100));
/** The phone can be put on the hoverboard: riding it, or standing next to it. */
export const canDockPhone = (s: Pick<GameState, 'isMounted' | 'nearbyInteraction'>) => Boolean(s.isMounted) || s.nearbyInteraction?.kind === 'board';
/** It charges when it is on the board and the board has some battery left. */
export const phoneCharging = (s: Pick<GameState, 'phoneDocked' | 'currentBatteryKm' | 'equippedHoverboardId'>) =>
  Boolean(s.phoneDocked) && ((s.currentBatteryKm ?? 0) > 0 || getHoverboard(s.equippedHoverboardId).isIndestructible === true);

/**
 * The phone's battery after `hours` of game time: it charges on the board,
 * else it runs down. `event`: a level crossed (low / empty / full), for a notice.
 */
export function phoneBatteryStep(s: Pick<GameState, 'phoneBattery' | 'phoneDocked' | 'currentBatteryKm' | 'equippedHoverboardId'>, hours: number): { pct: number; event: 'low20' | 'low5' | 'empty' | 'full' | null } {
  const was = phoneBatteryOf(s);
  const h = Math.max(0, Math.min(1, hours));
  const charging = phoneCharging(s);
  const raw = Math.max(0, Math.min(100, was + (charging ? PHONE_CHARGE_PER_HOUR : -PHONE_DRAIN_PER_HOUR) * h));
  // (a few millionths left by the sums count as empty / full)
  const pct = raw < 1e-4 ? 0 : raw > 100 - 1e-4 ? 100 : raw;
  let event: 'low20' | 'low5' | 'empty' | 'full' | null = null;
  if (charging && was < 100 && pct >= 100) event = 'full';
  else if (!charging && was > 0 && pct <= 0) event = 'empty';
  else if (!charging && was > 5 && pct <= 5) event = 'low5';
  else if (!charging && was > 20 && pct <= 20) event = 'low20';
  return { pct, event };
}

/** The phone's status bar: its own battery, a bolt while it charges on the board. */
export function phoneStatusBattery(s: GameState): { pct: number; low: boolean; charging: boolean } {
  const pct = Math.round(phoneBatteryOf(s));
  return { pct, low: pct < 15, charging: phoneCharging(s) && pct < 100 };
}

