// The phone's wallpapers, drawn by the game (no image to download): a neon
// city at night, an aurora, a neon grid, circuits, a sunset, a deep ocean,
// carbon fibre, a synthwave sun, and two that move (CSS only: pulse, nebula).
// Also the "colours of my board" gradient and the plain colour. Each gives a
// CSS background; the moving ones add a class (index.css, off when the player
// asks for less motion or plays in a light quality).
import type { WallpaperChoice } from '../../types';

const svg = (body: string) =>
  `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 360 740' preserveAspectRatio='xMidYMid slice'>${body}</svg>`)}") center / cover no-repeat`;

/** A small deterministic random (the same city every time). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function neonCity(): string {
  const r = rng(7);
  let towers = '', windows = '';
  let x = -10;
  while (x < 370) {
    const w = 26 + Math.floor(r() * 34), h = 160 + Math.floor(r() * 300), y = 740 - h - 60;
    towers += `<rect x='${x}' y='${y}' width='${w}' height='${h + 60}' fill='#070b1a'/>`;
    for (let wy = y + 12; wy < 660; wy += 14) {
      for (let wx = x + 5; wx < x + w - 6; wx += 9) {
        if (r() < 0.32) windows += `<rect x='${wx}' y='${wy}' width='4' height='6' fill='${r() < 0.7 ? '#22d3ee' : '#f472b6'}' opacity='${(0.35 + r() * 0.6).toFixed(2)}'/>`;
      }
    }
    if (r() < 0.35) towers += `<rect x='${x + 3}' y='${y + 20}' width='3' height='${Math.min(140, h - 30)}' fill='#e879f9' opacity='0.8'/>`;
    x += w + 2 + Math.floor(r() * 8);
  }
  let stars = '';
  for (let i = 0; i < 40; i++) stars += `<circle cx='${Math.floor(r() * 360)}' cy='${Math.floor(r() * 300)}' r='${(0.5 + r()).toFixed(1)}' fill='#fff' opacity='${(0.2 + r() * 0.6).toFixed(2)}'/>`;
  return svg(`<defs><linearGradient id='s' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#030712'/><stop offset='.55' stop-color='#1e1b4b'/><stop offset='1' stop-color='#0e7490'/></linearGradient>
<radialGradient id='m' cx='.75' cy='.16' r='.12'><stop offset='0' stop-color='#a5f3fc' stop-opacity='.9'/><stop offset='1' stop-color='#a5f3fc' stop-opacity='0'/></radialGradient></defs>
<rect width='360' height='740' fill='url(#s)'/><rect width='360' height='740' fill='url(#m)'/>${stars}${towers}${windows}
<rect y='680' width='360' height='60' fill='#020617'/><path d='M0 700 Q180 676 360 700' stroke='#22d3ee' stroke-width='2' fill='none' opacity='.8'/><path d='M0 716 Q180 694 360 716' stroke='#f472b6' stroke-width='1.5' fill='none' opacity='.6'/>`);
}

function neonGrid(): string {
  let lines = '';
  for (let i = -8; i <= 8; i++) lines += `<line x1='180' y1='380' x2='${180 + i * 70}' y2='740' stroke='#22d3ee' stroke-width='1.2' opacity='.7'/>`;
  for (let k = 1; k <= 12; k++) {
    const y = 380 + Math.pow(k / 12, 1.8) * 360;
    lines += `<line x1='0' y1='${y.toFixed(1)}' x2='360' y2='${y.toFixed(1)}' stroke='#e879f9' stroke-width='1' opacity='${(0.25 + k / 20).toFixed(2)}'/>`;
  }
  return svg(`<defs><linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#020617'/><stop offset='.5' stop-color='#172554'/><stop offset='1' stop-color='#020617'/></linearGradient></defs>
<rect width='360' height='740' fill='url(#b)'/><rect y='376' width='360' height='6' fill='#22d3ee' opacity='.5'/>${lines}`);
}

function circuits(): string {
  const r = rng(21);
  let paths = '';
  for (let i = 0; i < 26; i++) {
    let x = Math.floor(r() * 12) * 30, y = Math.floor(r() * 25) * 30;
    let d = `M${x} ${y}`;
    for (let s = 0; s < 4; s++) {
      if (r() < 0.5) x += (r() < 0.5 ? -1 : 1) * 30 * (1 + Math.floor(r() * 3));
      else y += 30 * (1 + Math.floor(r() * 3));
      d += ` L${x} ${y}`;
    }
    const c = r() < 0.6 ? '#2dd4bf' : '#a3e635';
    paths += `<path d='${d}' stroke='${c}' stroke-width='2' fill='none' opacity='.55'/><circle cx='${x}' cy='${y}' r='4' fill='#020617' stroke='${c}' stroke-width='2' opacity='.8'/>`;
  }
  return svg(`<rect width='360' height='740' fill='#03140f'/><rect width='360' height='740' fill='#0b3b33' opacity='.35'/>${paths}`);
}

function synthwave(): string {
  let bands = '';
  for (let i = 0; i < 6; i++) bands += `<rect x='60' y='${300 + i * 20}' width='240' height='${4 + i * 2}' fill='#1e1b4b'/>`;
  let grid = '';
  for (let i = -6; i <= 6; i++) grid += `<line x1='180' y1='430' x2='${180 + i * 80}' y2='740' stroke='#f472b6' stroke-width='1.3' opacity='.75'/>`;
  for (let k = 1; k <= 9; k++) grid += `<line x1='0' y1='${(430 + Math.pow(k / 9, 1.7) * 310).toFixed(1)}' x2='360' y2='${(430 + Math.pow(k / 9, 1.7) * 310).toFixed(1)}' stroke='#f472b6' stroke-width='1' opacity='.6'/>`;
  return svg(`<defs><linearGradient id='k' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0f0a2e'/><stop offset='.58' stop-color='#581c87'/><stop offset='.59' stop-color='#0f0a2e'/></linearGradient>
<linearGradient id='u' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#fde047'/><stop offset='1' stop-color='#f43f5e'/></linearGradient></defs>
<rect width='360' height='740' fill='url(#k)'/><circle cx='180' cy='330' r='120' fill='url(#u)'/>${bands}<rect y='430' width='360' height='310' fill='#0f0a2e'/>${grid}`);
}

export interface WallpaperPreset {
  id: string;
  background: string;
  /** CSS class that makes it move (index.css). */
  animated?: string;
}

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  { id: 'neon_city', background: neonCity() },
  { id: 'aurora', background: 'radial-gradient(ellipse 80% 40% at 30% 18%, rgba(52,211,153,.55), transparent 70%), radial-gradient(ellipse 70% 35% at 72% 32%, rgba(167,139,250,.5), transparent 70%), radial-gradient(ellipse 90% 30% at 50% 45%, rgba(34,211,238,.25), transparent 70%), linear-gradient(#020617, #0b1530 60%, #020617)' },
  { id: 'grid', background: neonGrid() },
  { id: 'circuits', background: circuits() },
  { id: 'sunset', background: 'radial-gradient(circle at 50% 62%, rgba(254,240,138,.95) 0 9%, rgba(251,146,60,.6) 16%, transparent 34%), linear-gradient(180deg, #1e1b4b 0%, #6d28d9 34%, #f97316 66%, #7c2d12 100%)' },
  { id: 'ocean', background: 'radial-gradient(ellipse 120% 50% at 50% 0%, rgba(56,189,248,.45), transparent 70%), radial-gradient(circle at 20% 80%, rgba(20,184,166,.35), transparent 40%), linear-gradient(180deg, #0c4a6e, #082f49 45%, #020617)' },
  { id: 'carbon', background: 'radial-gradient(ellipse at 50% 30%, rgba(34,211,238,.15), transparent 60%), repeating-linear-gradient(45deg, #0b0b0f 0 5px, #16161d 5px 10px), repeating-linear-gradient(-45deg, rgba(255,255,255,.03) 0 5px, transparent 5px 10px)' },
  { id: 'synthwave', background: synthwave() },
  { id: 'pulse', background: 'radial-gradient(circle at 50% 45%, rgba(34,211,238,.75), rgba(14,116,144,.35) 25%, rgba(2,6,23,0) 55%), radial-gradient(circle at 50% 45%, #0f172a, #020617 70%)', animated: 'tz-wall-pulse' },
  { id: 'nebula', background: 'radial-gradient(circle at 25% 30%, rgba(236,72,153,.55), transparent 35%), radial-gradient(circle at 75% 55%, rgba(99,102,241,.6), transparent 40%), radial-gradient(circle at 40% 80%, rgba(34,211,238,.45), transparent 35%), linear-gradient(135deg, #020617, #1e1b4b 50%, #020617)', animated: 'tz-wall-nebula' },
];

const PRESET_BY_ID = new Map(WALLPAPER_PRESETS.map((p) => [p.id, p]));
export const presetById = (id: string | undefined) => PRESET_BY_ID.get(id || '') ?? WALLPAPER_PRESETS[0];

/** The gradient of the board's LED colour (follows the board and its colour). */
export const boardWallpaper = (led: string) =>
  `radial-gradient(ellipse 90% 45% at 50% 28%, ${led}cc, transparent 70%), radial-gradient(circle at 50% 100%, ${led}66, transparent 55%), linear-gradient(170deg, ${led}40, #020617 55%)`;

/** CSS background of a wallpaper (`custom`: the image kept on this device, the default when it is missing). */
export function wallpaperBackground(choice: WallpaperChoice, led: string, custom: string | null): { background: string; animated?: string } {
  if (choice.kind === 'color' && choice.color) return { background: choice.color };
  if (choice.kind === 'board') return { background: boardWallpaper(led) };
  if (choice.kind === 'custom' && custom) return { background: `url("${custom}") center / cover no-repeat` };
  const p = choice.kind === 'preset' ? presetById(choice.id) : WALLPAPER_PRESETS[0];
  return { background: p.background, animated: p.animated };
}
