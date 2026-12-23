// Which version's news the player has already seen (kept on the device).
import { APP_VERSION } from '../version';

const KEY = 'TENZA_NEWS_SEEN';
const known = () => /^\d+\.\d+/.test(APP_VERSION);

/**
 * At start-up: the version last seen when there is news since, else null.
 * A new player has nothing to catch up on; someone who played before the
 * journal existed sees this version's news.
 */
export function newsSince(playedBefore: boolean): string | null {
  if (!known()) return null;
  try {
    const seen = localStorage.getItem(KEY);
    if (seen === APP_VERSION) return null;
    if (!seen && !playedBefore) {
      markNewsSeen();
      return null;
    }
    return seen ?? '';
  } catch {
    return null;
  }
}
export function markNewsSeen() {
  try {
    if (known()) localStorage.setItem(KEY, APP_VERSION);
  } catch {
    // (no storage: shown again next time)
  }
}
