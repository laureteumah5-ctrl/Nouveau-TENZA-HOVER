// The game's version, shown in the pause menu: package.json's "version"
// (raised at every update: 2.10 = the 10th update since 2.0) and the day the
// build was made, both written in by vite.config.ts at build time.
declare const __APP_VERSION__: string | undefined;
declare const __BUILD_DATE__: string | undefined;

/** "2.10" (a ".0" patch is left out). */
export const APP_VERSION = (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev').replace(/\.0$/, '');
/** The build day, YYYY-MM-DD ('' when unknown). */
export const BUILD_DATE = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '';

/** The build day for the player, in their language ('' when unknown). */
export function buildDateLabel(lang: string): string {
  if (!BUILD_DATE) return '';
  const d = new Date(`${BUILD_DATE}T12:00:00`);
  try {
    return d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return BUILD_DATE;
  }
}

/**
 * A service worker's version (CACHE_VERSION: "2.11.0-20261213-ab12cd34", older
 * ones "2.10.0-ab12cd34") as the player reads it: "2.11", and its build day.
 */
export function swRelease(v: string | null | undefined, lang: string): { version: string; date: string } {
  const [ver = '', day = ''] = (v ?? '').split('-');
  const version = ver.replace(/\.0$/, '') || '?';
  if (!/^\d{8}$/.test(day)) return { version, date: '' };
  const d = new Date(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T12:00:00`);
  try {
    return { version, date: d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) };
  } catch {
    return { version, date: '' };
  }
}
