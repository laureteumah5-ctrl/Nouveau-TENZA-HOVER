// The game's media files (public/), for « Rendre disponible hors ligne »: the
// service worker caches each one the first time it is used; this list lets
// the player fetch them all at once. scripts/test-pwa.ts checks that every
// file exists and that every model the code loads is listed here.
import { CHRISTMAS_TRACKS, GAME_TRACKS, NEW_YEAR_EVE_TRACK } from '../data/music';
import { HORN_MODELS } from '../data/horns';

export const OFFLINE_MODELS = [
  'models/feu-de-circulation.glb',
  'models/camion-deneigeur.glb',
  'models/agent-lucas.glb',
  'models/agent-lucas-hd.glb',
  'models/visiere-commun.glb',
  'models/visiere-rare.glb',
  'models/visiere-legendaire.glb',
  'models/visiere-supporter.glb',
  'models/gants-commun.glb',
  'models/gants-rare.glb',
  'models/gants-legendaire.glb',
  'models/sac-a-dos-commun.glb',
  'models/sac-a-dos-rare.glb',
  'models/sac-a-dos-legendaire.glb',
  'models/tenza-titan-godmode-genesis.glb',
  'models/tenza-ultimate-godmode-infinity.glb',
  'models/tenza-apex-hyperion-100k.glb',
  'models/tenza-eclat-supporter.glb',
  'models/tenza-eclat-supporter-leger.glb',
  'models/tenza-new-year-2027.glb',
  'models/tenza-noel-2026.glb',
  'models/noel/noel_red_albedo_4k.webp',
  'models/noel/noel_red_normal_4k.webp',
  'models/noel/noel_red_lightmask.png',
  'models/noel/noel_green_lightmask.png',
];
export const OFFLINE_TEXTURES = [
  'textures/a1-road-color.jpg', 'textures/a1-road-normal.jpg', 'textures/a1-road-orm.jpg',
  // (the Supporter Pack skin)
  'textures/supporter-skin-neon-motif.webp', 'textures/supporter-skin-neon-logo.webp',
];

/** Every media file, as paths from the site root ("/models/…"). */
export function offlineAssets(): string[] {
  const files = [
    ...OFFLINE_MODELS,
    ...OFFLINE_TEXTURES,
    ...[...GAME_TRACKS, ...CHRISTMAS_TRACKS, NEW_YEAR_EVE_TRACK].map((t) => t.file),
    ...HORN_MODELS.map((h) => h.file).filter((f): f is string => Boolean(f)),
  ];
  return [...new Set(files.map((f) => `/${f.replace(/^\/+/, '')}`))];
}
