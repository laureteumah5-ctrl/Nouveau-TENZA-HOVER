// The in-game phone, as pure functions (no React, no DOM): its apps' ids, its
// settings and their validation, the status bar (clock, battery), the badges,
// the app search, the TENZA app's dashboard alerts, the size of an imported
// wallpaper and the curve of the "phone in hand" pose. Tested by
// scripts/test-phone.ts.
import type { GameNotification, GameState, PhoneSettings, WallpaperChoice } from '../types';
import { getHoverboard } from '../data/hoverboards';
import { UPGRADE_MODELS } from '../data/upgrades';
import { getBoardParts, getEffectiveStats, upgradesOf } from '../utils/stats';
import { LOAN_WARN_SEC, loanTimeLeft } from './Loans';
import { priceTtc } from './GameRules';

// --- Apps --------------------------------------------------------------------------------------

/** Every app of the phone (each menu of the game is one, plus the TENZA app). */
export const PHONE_APP_IDS = [
  'tenza', 'map', 'challenges', 'station', 'charging', 'home', 'stats', 'insurance', 'bank', 'music',
  'crew', 'messages', 'gifts', 'codes', 'feedback', 'weather', 'clock', 'profile', 'settings', 'manual', 'storage', 'pause', 'dev', 'admin',
] as const;
export type PhoneAppId = (typeof PHONE_APP_IDS)[number];
export const isPhoneAppId = (v: unknown): v is PhoneAppId => typeof v === 'string' && (PHONE_APP_IDS as readonly string[]).includes(v);

/** Apps that cannot be hidden from the home screen. */
export const REQUIRED_APPS: readonly PhoneAppId[] = ['tenza', 'settings', 'pause'];
export const DOCK_MAX = 4;
export const DEFAULT_DOCK: PhoneAppId[] = ['tenza', 'map', 'challenges', 'pause'];

// --- Settings --------------------------------------------------------------------------------

/** Wallpapers drawn by the game (two of them move: CSS only). */
export const WALLPAPER_PRESET_IDS = ['neon_city', 'aurora', 'grid', 'circuits', 'sunset', 'ocean', 'carbon', 'synthwave', 'pulse', 'nebula'] as const;
export const ANIMATED_WALLPAPERS: readonly string[] = ['pulse', 'nebula'];

export const DEFAULT_PHONE_SETTINGS: PhoneSettings = {
  wallpaperHome: { kind: 'preset', id: 'neon_city' },
  wallpaperLock: { kind: 'preset', id: 'neon_city' },
  blur: 0,
  dim: 20,
  iconSize: 'normal',
  showNames: true,
  lockScreen: true,
  clock24h: null,
  frame: 'tenza',
  notifSound: 'chime',
  phoneVolume: 0.7,
  vibrate: true,
  doNotDisturb: false,
  dock: [...DEFAULT_DOCK],
  hiddenApps: [],
  showInHand: true,
  fpHeadDown: true,
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : d);
const HEX = /^#[0-9a-f]{6}$/i;

/** A wallpaper from a save: unknown presets and colours fall back to the default. */
export function sanitizeWallpaper(v: unknown, d: WallpaperChoice): WallpaperChoice {
  if (!isObj(v)) return { ...d };
  if (v.kind === 'preset') return typeof v.id === 'string' && (WALLPAPER_PRESET_IDS as readonly string[]).includes(v.id) ? { kind: 'preset', id: v.id } : { ...d };
  if (v.kind === 'color') return typeof v.color === 'string' && HEX.test(v.color) ? { kind: 'color', color: v.color.toLowerCase() } : { ...d };
  if (v.kind === 'board') return { kind: 'board' };
  // (the image itself stays on the device, never in the save)
  if (v.kind === 'custom') return { kind: 'custom' };
  return { ...d };
}

/** Phone settings from a save: unknown apps dropped, the dock 4 apps at most, required apps never hidden. */
export function sanitizePhoneSettings(raw: unknown): PhoneSettings {
  const d = DEFAULT_PHONE_SETTINGS;
  const r = isObj(raw) ? raw : {};
  const ids = (v: unknown): PhoneAppId[] => (Array.isArray(v) ? [...new Set(v.filter(isPhoneAppId))] : []);
  const dock = Array.isArray(r.dock) ? ids(r.dock).slice(0, DOCK_MAX) : [...d.dock];
  const hidden = ids(r.hiddenApps).filter((a) => !REQUIRED_APPS.includes(a));
  return {
    wallpaperHome: sanitizeWallpaper(r.wallpaperHome, d.wallpaperHome),
    wallpaperLock: sanitizeWallpaper(r.wallpaperLock, d.wallpaperLock),
    blur: Math.round(num(r.blur, d.blur, 0, 20)),
    dim: Math.round(num(r.dim, d.dim, 0, 60)),
    iconSize: oneOf(r.iconSize, ['small', 'normal', 'large'] as const, d.iconSize),
    showNames: bool(r.showNames, d.showNames),
    lockScreen: bool(r.lockScreen, d.lockScreen),
    clock24h: typeof r.clock24h === 'boolean' ? r.clock24h : null,
    frame: oneOf(r.frame, ['tenza', 'black', 'white', 'titanium', 'board'] as const, d.frame),
    notifSound: oneOf(r.notifSound, ['chime', 'ping', 'pop', 'bell', 'none'] as const, d.notifSound),
    phoneVolume: num(r.phoneVolume, d.phoneVolume, 0, 1),
    vibrate: bool(r.vibrate, d.vibrate),
    doNotDisturb: bool(r.doNotDisturb, d.doNotDisturb),
    dock,
    hiddenApps: hidden,
    showInHand: bool(r.showInHand, d.showInHand),
    fpHeadDown: bool(r.fpHeadDown, d.fpHeadDown),
  };
}

/** The phone's settings of a game state (defaults where nothing is set). */
export function phoneSettingsOf(s: Pick<GameState, 'settings'>): PhoneSettings {
  return s.settings?.phone ?? DEFAULT_PHONE_SETTINGS;
}

/** Adds an app to the dock (false: already there or the dock is full) or takes it out. */
export function toggleDock(dock: readonly string[], id: PhoneAppId): { dock: string[]; full?: boolean } {
  if (dock.includes(id)) return { dock: dock.filter((a) => a !== id) };
  if (dock.length >= DOCK_MAX) return { dock: [...dock], full: true };
  return { dock: [...dock, id] };
}

/** Moves a dock app one place left (-1) or right (+1). */
export function moveInDock(dock: readonly string[], id: string, dir: -1 | 1): string[] {
  const i = dock.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= dock.length) return [...dock];
  const out = [...dock];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// --- Status bar -------------------------------------------------------------------------------

/** 24 h clock unless the language counts in 12 h (English), or as the player chose. */
export function uses24h(lang: string, setting: boolean | null | undefined): boolean {
  if (typeof setting === 'boolean') return setting;
  return lang !== 'en';
}

/** The game's time of day (hours, 0 … 24) as the phone shows it. */
export function phoneClock(hour: number, h24: boolean): string {
  const total = Math.floor((((hour % 24) + 24) % 24) * 60);
  const h = Math.floor(total / 60), m = total % 60;
  const mm = String(m).padStart(2, '0');
  if (h24) return `${String(h).padStart(2, '0')}:${mm}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The battery of the status bar: the equipped board's (%), red under 15 %, a bolt while charging. */
export function statusBattery(s: GameState): { pct: number; low: boolean; charging: boolean } {
  const max = Math.max(0.001, getEffectiveStats(s).totalMaxAutonomy);
  const board = getHoverboard(s.equippedHoverboardId);
  const pct = board.isIndestructible || board.autonomyKm >= 9999 ? 100 : Math.max(0, Math.min(100, Math.round(((s.currentBatteryKm ?? 0) / max) * 100)));
  return { pct, low: pct < 15, charging: Boolean(s.isCharging) };
}

// The phone's own battery: src/systems/phoneBattery.ts
export * from './phoneBattery';

// --- Badges -----------------------------------------------------------------------------------

/** The insurance asks for something: the last payment failed, or it was stopped for lack of money. */
export function insuranceNeedsAction(s: GameState): boolean {
  if (s.subscriptionDeactivated) return true;
  const last = (s.subscriptionPaymentHistory || [])[(s.subscriptionPaymentHistory || []).length - 1];
  return Boolean(s.subscriptionTier) && last?.status === 'failed';
}

/** A loan is running and due within LOAN_WARN_SEC (5 min of play). */
export function creditNeedsAction(s: GameState): boolean {
  return Boolean(s.loan) && loanTimeLeft(s) <= LOAN_WARN_SEC;
}

export interface BadgeInput {
  /** Challenges to claim, multiplayer requests waiting. */
  claimable: number;
  mpIncoming: number;
}

/** Each app's badge: a number, or a dot when something asks for an action. */
export function appBadges(s: GameState, b: BadgeInput): Partial<Record<PhoneAppId, number | 'dot'>> {
  const out: Partial<Record<PhoneAppId, number | 'dot'>> = {};
  if (b.claimable > 0) out.challenges = b.claimable;
  if (b.mpIncoming > 0) out.crew = b.mpIncoming;
  if (insuranceNeedsAction(s)) out.insurance = 'dot';
  if (creditNeedsAction(s)) out.bank = 'dot';
  const alerts = dashboardAlerts(s);
  if (alerts.some((a) => a.level !== 'info')) out.tenza = 'dot';
  return out;
}

/** The HUD's phone button: challenges to claim + multiplayer requests, and a dot when the insurance or the credit ask for something. */
export function phoneButtonBadge(s: GameState, b: BadgeInput): { count: number; dot: boolean } {
  return { count: b.claimable + b.mpIncoming, dot: insuranceNeedsAction(s) || creditNeedsAction(s) };
}

// --- Search -----------------------------------------------------------------------------------

export interface SearchEntry {
  id: PhoneAppId;
  appName: string;
  /** The menu's former name ("Boutique" finds HoverShop) and the app's description. */
  oldName: string;
  desc: string;
}

/** Lower case, no accents, no apostrophes: "Assur'Hover" and "assurhover" match. */
export const foldText = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’\s-]+/g, '').toLowerCase();

/** Apps matching a search, the app names first, then the former names, then the descriptions. */
export function searchApps(query: string, entries: readonly SearchEntry[]): PhoneAppId[] {
  const q = foldText(query);
  if (!q) return entries.map((e) => e.id);
  const scored: { id: PhoneAppId; score: number }[] = [];
  for (const e of entries) {
    const name = foldText(e.appName), old = foldText(e.oldName), desc = foldText(e.desc);
    const score = name.startsWith(q) ? 0 : name.includes(q) ? 1 : old.startsWith(q) ? 2 : old.includes(q) ? 3 : desc.includes(q) ? 4 : -1;
    if (score >= 0) scored.push({ id: e.id, score });
  }
  return scored.sort((a, b) => a.score - b.score).map((x) => x.id);
}

// --- TENZA app: dashboard alerts ------------------------------------------------------------------

export interface DashAlert {
  id: 'battery' | 'part' | 'insurance' | 'credit' | 'upgrade';
  level: 'info' | 'warn' | 'danger';
  /** The screen of the TENZA app it leads to. */
  target: 'charge' | 'maintenance' | 'insurance' | 'workshop';
  part?: 'thruster' | 'levitation' | 'coupling';
  value?: number;
}

/** Battery under 20 % (10 %: danger), a part under 40 %, insurance stopped, loan due soon, an upgrade the rider can afford. */
export function dashboardAlerts(s: GameState): DashAlert[] {
  const out: DashAlert[] = [];
  const bat = statusBattery(s);
  if (bat.pct < 20 && !bat.charging) out.push({ id: 'battery', level: bat.pct < 10 ? 'danger' : 'warn', target: 'charge', value: bat.pct });
  const board = getHoverboard(s.equippedHoverboardId);
  if (!board.isIndestructible) {
    const parts = getBoardParts(s);
    const worst = (['thruster', 'levitation', 'coupling'] as const).reduce((a, k) => (parts[k] < parts[a] ? k : a), 'thruster' as 'thruster' | 'levitation' | 'coupling');
    if (parts[worst] < 40) out.push({ id: 'part', level: 'danger', target: 'maintenance', part: worst, value: Math.round(parts[worst]) });
  }
  if (insuranceNeedsAction(s)) out.push({ id: 'insurance', level: 'warn', target: 'insurance' });
  if (creditNeedsAction(s)) out.push({ id: 'credit', level: 'warn', target: 'insurance' });
  const ups = upgradesOf(s);
  const affordable = UPGRADE_MODELS.find((u) => !ups[u.id] && priceTtc(s, 'upgrade', u.price) <= s.money);
  if (affordable) out.push({ id: 'upgrade', level: 'info', target: 'workshop' });
  return out;
}

// --- Notifications (runtime only) -----------------------------------------------------------------

export interface PhoneNotif {
  id: number;
  text: string;
  tone: GameNotification['tone'];
  at: number;
}

/** The latest notifications of the game (newest first), at most `max`, each once. */
export function pushNotifications(list: readonly PhoneNotif[], incoming: readonly GameNotification[] | undefined, max = 30): PhoneNotif[] {
  if (!incoming?.length) return list as PhoneNotif[];
  const seen = new Set(list.map((n) => n.id));
  const fresh = incoming.filter((n) => !seen.has(n.id)).map((n) => ({ id: n.id, text: n.text, tone: n.tone, at: n.createdAt }));
  if (!fresh.length) return list as PhoneNotif[];
  return [...fresh.reverse(), ...list].slice(0, max);
}

// --- Imported wallpaper -------------------------------------------------------------------------

/** The phone's screen shape (CSS px) and the largest image kept (px). */
export const PHONE_W = 360;
export const PHONE_H = 740;
export const WALL_MAX_W = 720;
export const WALL_MAX_H = 1480;

/**
 * Part of an image (px) shown on the phone's screen: the phone's shape, as
 * large as the image allows divided by the zoom (1 … 4), centred on (cx, cy)
 * (0 … 1 of the image) but kept inside it; and the size it is saved at
 * (at most 720 × 1480, never enlarged).
 */
export function wallpaperCrop(srcW: number, srcH: number, zoom = 1, cx = 0.5, cy = 0.5): { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number } {
  const ratio = PHONE_W / PHONE_H;
  const z = Math.max(1, Math.min(4, zoom || 1));
  let sw = srcW, sh = srcW / ratio;
  if (sh > srcH) {
    sh = srcH;
    sw = srcH * ratio;
  }
  sw /= z;
  sh /= z;
  const sx = Math.max(0, Math.min(srcW - sw, cx * srcW - sw / 2));
  const sy = Math.max(0, Math.min(srcH - sh, cy * srcH - sh / 2));
  const scale = Math.min(1, WALL_MAX_W / sw, WALL_MAX_H / sh);
  return { sx, sy, sw, sh, outW: Math.max(1, Math.round(sw * scale)), outH: Math.max(1, Math.round(sh * scale)) };
}

/** Where an imported wallpaper is kept on this device (never in the game save). */
export const wallpaperStorageKey = (user: string | null | undefined) => `TENZA_PHONE_WALLPAPER_${user ? user.toUpperCase() : 'GUEST'}`;

// --- "Phone in hand" pose -----------------------------------------------------------------------

/** Time the rider takes to take the phone out / put it away (s). */
export const PHONE_POSE_TIME = 0.35;

/** The pose (0 … 1) moves toward its target at a steady pace; a fall puts the phone away at once. */
export function phonePoseStep(v: number, target: number, dt: number, ragdoll: boolean): number {
  if (ragdoll) return 0;
  const step = Math.max(0, dt) / PHONE_POSE_TIME;
  return target > v ? Math.min(target, v + step) : Math.max(target, v - step);
}

/** The pose as drawn: a soft start and end (smoothstep). */
export function phonePoseEase(v: number): number {
  const x = Math.max(0, Math.min(1, v));
  return x * x * (3 - 2 * x);
}
