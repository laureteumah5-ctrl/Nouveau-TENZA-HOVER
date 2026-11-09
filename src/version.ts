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
