// The phone's apps: one declarative list, the single source of their names,
// icons and colours. Every menu of the game is an app with a brand name (the
// same in every language); the modals, the HUD's former buttons and the pause
// menu read their names here. Adding an app = adding an entry. The internal
// ids (ModalId, GameAction, i18n keys) do not change, only what is shown.
import {
  BarChart3, BatteryCharging, Code2, Gift, HardDrive, Keyboard, Landmark, Map as MapIcon, MessageCircle, Music, Pause, Settings, Shield,
  Trophy, User, Users, Wrench, Smartphone, Ticket, ShieldCheck, AlarmClock, House, MessageSquareText, CloudSun, type LucideIcon,
} from 'lucide-react';
import { PHONE_APP_IDS, type PhoneAppId, type SearchEntry } from '../../systems/Phone';
import { t, type SupportedLanguage } from '../../utils/i18n';

export type AppColor =
  | 'cyan' | 'amber' | 'emerald' | 'yellow' | 'orange' | 'lime' | 'sky' | 'blue' | 'teal' | 'fuchsia'
  | 'violet' | 'green' | 'pink' | 'slate' | 'gray' | 'indigo' | 'stone' | 'rose' | 'zinc';

export interface PhoneAppDef {
  id: PhoneAppId;
  appName: string;
  icon: LucideIcon;
  color: AppColor;
  /** i18n key of the short description (search, settings). */
  descKey: string;
  /** i18n key of the former menu name ("Boutique" still finds HoverShop). */
  oldNameKey: string;
  /** The window it opens (null: an app drawn in the phone). */
  modal: string | null;
}

export const PHONE_APPS: PhoneAppDef[] = [
  { id: 'tenza', appName: 'TENZA', icon: Smartphone, color: 'cyan', descKey: 'app_d_tenza', oldNameKey: 'app_o_tenza', modal: null },
  { id: 'map', appName: 'NaviCity', icon: MapIcon, color: 'emerald', descKey: 'app_d_map', oldNameKey: 'map', modal: 'map' },
  { id: 'challenges', appName: 'Challenger', icon: Trophy, color: 'yellow', descKey: 'app_d_challenges', oldNameKey: 'challenges', modal: 'challenges' },
  { id: 'station', appName: 'PitStop', icon: Wrench, color: 'orange', descKey: 'app_d_station', oldNameKey: 'station', modal: 'station' },
  { id: 'charging', appName: 'VoltMap', icon: BatteryCharging, color: 'lime', descKey: 'app_d_charging', oldNameKey: 'app_o_charging', modal: 'charging' },
  { id: 'home', appName: 'HoverHome', icon: House, color: 'amber', descKey: 'app_d_home', oldNameKey: 'app_o_home', modal: null },
  { id: 'stats', appName: 'Compteur', icon: BarChart3, color: 'sky', descKey: 'app_d_stats', oldNameKey: 'statistics', modal: 'stats' },
  { id: 'insurance', appName: 'Assur’Hover', icon: Shield, color: 'blue', descKey: 'app_d_insurance', oldNameKey: 'insurance', modal: 'insurance' },
  { id: 'bank', appName: 'HoverBank', icon: Landmark, color: 'teal', descKey: 'app_d_bank', oldNameKey: 'app_o_bank', modal: 'insurance' },
  { id: 'music', appName: 'Sonix', icon: Music, color: 'fuchsia', descKey: 'app_d_music', oldNameKey: 'music', modal: 'music' },
  { id: 'crew', appName: 'Crew', icon: Users, color: 'violet', descKey: 'app_d_crew', oldNameKey: 'multiplayer', modal: 'multiplayer' },
  { id: 'messages', appName: 'Messages', icon: MessageCircle, color: 'green', descKey: 'app_d_messages', oldNameKey: 'app_o_messages', modal: 'chat' },
  { id: 'gifts', appName: 'Gifty', icon: Gift, color: 'pink', descKey: 'app_d_gifts', oldNameKey: 'app_o_gifts', modal: 'multiplayer' },
  { id: 'weather', appName: 'Météo', icon: CloudSun, color: 'sky', descKey: 'app_d_weather', oldNameKey: 'app_o_weather', modal: null },
  { id: 'clock', appName: 'Horloge', icon: AlarmClock, color: 'indigo', descKey: 'app_d_clock', oldNameKey: 'app_o_clock', modal: null },
  { id: 'codes', appName: 'Codes', icon: Ticket, color: 'amber', descKey: 'app_d_codes', oldNameKey: 'app_o_codes', modal: null },
  { id: 'feedback', appName: 'Commentaires', icon: MessageSquareText, color: 'cyan', descKey: 'app_d_feedback', oldNameKey: 'app_o_feedback', modal: null },
  { id: 'profile', appName: 'Profil', icon: User, color: 'slate', descKey: 'app_d_profile', oldNameKey: 'account', modal: null },
  { id: 'settings', appName: 'Paramètres', icon: Settings, color: 'gray', descKey: 'app_d_settings', oldNameKey: 'pause_tab_settings', modal: null },
  { id: 'manual', appName: 'Manuel', icon: Keyboard, color: 'indigo', descKey: 'app_d_manual', oldNameKey: 'pause_tab_controls', modal: 'pause' },
  { id: 'storage', appName: 'Stockage', icon: HardDrive, color: 'stone', descKey: 'app_d_storage', oldNameKey: 'data_optimizer', modal: 'optimizer' },
  { id: 'pause', appName: 'Pause', icon: Pause, color: 'rose', descKey: 'app_d_pause', oldNameKey: 'menu', modal: 'pause' },
  { id: 'admin', appName: 'Admin', icon: ShieldCheck, color: 'amber', descKey: 'app_d_admin', oldNameKey: 'app_o_admin', modal: null },
  { id: 'dev', appName: 'Dev', icon: Code2, color: 'zinc', descKey: 'app_d_dev', oldNameKey: 'dev_hub', modal: 'devhub' },
];

const BY_ID = new Map(PHONE_APPS.map((a) => [a.id, a]));
export const appDef = (id: PhoneAppId): PhoneAppDef => BY_ID.get(id) ?? PHONE_APPS[0];
export const appName = (id: PhoneAppId) => appDef(id).appName;

/** The app shown in a window's title (ModalId → app). */
const MODAL_APP: Record<string, PhoneAppId> = {
  map: 'map', challenges: 'challenges', station: 'station', charging: 'charging', stats: 'stats', insurance: 'insurance',
  credit: 'bank', music: 'music', multiplayer: 'crew', gifts: 'gifts', chat: 'messages', login: 'profile', optimizer: 'storage', devhub: 'dev',
};
export const appForModal = (modal: string): PhoneAppId | null => MODAL_APP[modal] ?? null;

/** What the search looks through, in the player's language. */
export function searchEntries(lang: SupportedLanguage): SearchEntry[] {
  return PHONE_APPS.map((a) => ({ id: a.id, appName: a.appName, oldName: t(a.oldNameKey, lang), desc: t(a.descKey, lang) }));
}

/** Every app id has its entry (checked by the tests). */
export const allAppsListed = () => PHONE_APP_IDS.every((id) => BY_ID.has(id));

/** Icon tiles: a translucent gradient of the app's colour, a lit border, a glow (literal classes for Tailwind). */
export const APP_COLOR_CLASSES: Record<AppColor, string> = {
  cyan: 'from-cyan-400/55 to-cyan-900/80 border-cyan-300/70 text-cyan-50 shadow-[0_0_14px_rgba(34,211,238,0.45)]',
  amber: 'from-amber-400/60 to-amber-900/80 border-amber-300/70 text-amber-50 shadow-[0_0_14px_rgba(251,191,36,0.4)]',
  emerald: 'from-emerald-400/55 to-emerald-900/80 border-emerald-300/70 text-emerald-50 shadow-[0_0_14px_rgba(52,211,153,0.4)]',
  yellow: 'from-yellow-300/60 to-yellow-800/80 border-yellow-200/70 text-yellow-50 shadow-[0_0_14px_rgba(250,204,21,0.4)]',
  orange: 'from-orange-400/60 to-orange-900/80 border-orange-300/70 text-orange-50 shadow-[0_0_14px_rgba(251,146,60,0.4)]',
  lime: 'from-lime-400/55 to-lime-900/80 border-lime-300/70 text-lime-50 shadow-[0_0_14px_rgba(163,230,53,0.4)]',
  sky: 'from-sky-400/55 to-sky-900/80 border-sky-300/70 text-sky-50 shadow-[0_0_14px_rgba(56,189,248,0.4)]',
  blue: 'from-blue-400/55 to-blue-900/80 border-blue-300/70 text-blue-50 shadow-[0_0_14px_rgba(96,165,250,0.4)]',
  teal: 'from-teal-400/55 to-teal-900/80 border-teal-300/70 text-teal-50 shadow-[0_0_14px_rgba(45,212,191,0.4)]',
  fuchsia: 'from-fuchsia-400/55 to-fuchsia-900/80 border-fuchsia-300/70 text-fuchsia-50 shadow-[0_0_14px_rgba(232,121,249,0.4)]',
  violet: 'from-violet-400/55 to-violet-900/80 border-violet-300/70 text-violet-50 shadow-[0_0_14px_rgba(167,139,250,0.4)]',
  green: 'from-green-400/55 to-green-900/80 border-green-300/70 text-green-50 shadow-[0_0_14px_rgba(74,222,128,0.4)]',
  pink: 'from-pink-400/55 to-pink-900/80 border-pink-300/70 text-pink-50 shadow-[0_0_14px_rgba(244,114,182,0.4)]',
  slate: 'from-slate-400/50 to-slate-800/80 border-slate-300/60 text-slate-50 shadow-[0_0_12px_rgba(148,163,184,0.35)]',
  gray: 'from-gray-400/50 to-gray-800/80 border-gray-300/60 text-gray-50 shadow-[0_0_12px_rgba(156,163,175,0.35)]',
  indigo: 'from-indigo-400/55 to-indigo-900/80 border-indigo-300/70 text-indigo-50 shadow-[0_0_14px_rgba(129,140,248,0.4)]',
  stone: 'from-stone-400/50 to-stone-800/80 border-stone-300/60 text-stone-50 shadow-[0_0_12px_rgba(168,162,158,0.35)]',
  rose: 'from-rose-400/55 to-rose-900/80 border-rose-300/70 text-rose-50 shadow-[0_0_14px_rgba(251,113,133,0.4)]',
  zinc: 'from-zinc-400/50 to-zinc-800/80 border-zinc-300/60 text-zinc-50 shadow-[0_0_12px_rgba(161,161,170,0.35)]',
};

/** The same colours as plain hex (the 3D phone's screen draws the icons on a canvas). */
export const APP_HEX: Record<AppColor, string> = {
  cyan: '#22d3ee', amber: '#f59e0b', emerald: '#10b981', yellow: '#facc15', orange: '#f97316', lime: '#84cc16', sky: '#0ea5e9',
  blue: '#3b82f6', teal: '#14b8a6', fuchsia: '#d946ef', violet: '#8b5cf6', green: '#22c55e', pink: '#ec4899', slate: '#64748b',
  gray: '#6b7280', indigo: '#6366f1', stone: '#78716c', rose: '#f43f5e', zinc: '#71717a',
};
