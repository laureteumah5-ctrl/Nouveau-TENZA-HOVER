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
