// Game soundtrack (public/music): menu background music and the default
// playlist of the hoverboard music player.

export interface GameTrack {
  id: string;
  title: string;
  file: string; // relative to the page
  duration: number; // seconds (approximate, replaced by the real value once loaded)
}

export const GAME_TRACKS: GameTrack[] = [
  { id: 'ost_midnight_apex_slide', title: 'Midnight Apex Slide', file: 'music/midnight-apex-slide.mp3', duration: 31 },
  { id: 'ost_after_hours_rush', title: 'After Hours Rush', file: 'music/after-hours-rush.mp3', duration: 119 },
  { id: 'ost_nitro_bounce', title: 'Nitro Bounce', file: 'music/nitro-bounce.mp3', duration: 31 },
];

export const GAME_TRACK_ARTIST = 'TENZA HOVER';

/** Absolute URL of a soundtrack file (works from the site root and from a sub-folder). */
export function gameTrackUrl(file: string): string {
  if (typeof document === 'undefined') return file;
  return new URL(file, document.baseURI).href;
}

// --- The Christmas menu (theme « Noël »): its own playlist ------------------------------------
export const CHRISTMAS_TRACKS: GameTrack[] = [
  { id: 'xmas_frost_on_the_console', title: 'Frost On The Console', file: 'music/frost-on-the-console.mp3', duration: 157 },
  { id: 'xmas_jingle_bells', title: 'Jingle Bells', file: 'music/jingle-bells.mp3', duration: 130 },
  { id: 'xmas_december_after_hours', title: 'December After Hours', file: 'music/december-after-hours.mp3', duration: 157 },
];
/** Played only on 31 December and 1 January (with the countdown to the new year). */
export const NEW_YEAR_EVE_TRACK: GameTrack = { id: 'xmas_velvet_december', title: 'Velvet December', file: 'music/velvet-december.mp3', duration: 177 };

/** 31 December or 1 January (local time). */
export const isNewYearWindow = (d: Date = new Date()) => (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() === 1);

/** The menus' playlist: the soundtrack, or the Christmas one (with Velvet December first on 31 December / 1 January). */
export function menuPlaylist(christmas: boolean, d: Date = new Date()): GameTrack[] {
  if (!christmas) return GAME_TRACKS;
  return isNewYearWindow(d) ? [NEW_YEAR_EVE_TRACK, ...CHRISTMAS_TRACKS] : CHRISTMAS_TRACKS;
}
