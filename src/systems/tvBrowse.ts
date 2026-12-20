// The home TV's YouTube browser, client side: search and popular videos asked
// of the game's server (/api/tv, which holds the YouTube key).
import { cloudServer } from './CloudAccounts';
import type { SupportedLanguage } from '../utils/i18n';
import { TV_PICKS, searchPicks } from '../data/tvPicks';

export interface TvVideo {
  id: string;
  title: string;
  channel: string;
  thumb: string;
  seconds: number;
}
export interface TvPage {
  items: TvVideo[];
  next: string;
  /** The TV's own selection (no YouTube key on the server, or no server). */
  picks?: boolean;
  /** Why the selection is shown instead of YouTube's answer (key refused, quota…). */
  problem?: TvBrowseError;
}
/** off: no YouTube key on the server; none: no server answers; quota: today's YouTube quota is spent. */
export type TvBrowseError = 'off' | 'none' | 'quota' | 'busy' | 'bad' | 'down' | 'key' | 'api' | 'restricted';
export type TvCategory = '' | 'music' | 'gaming' | 'sports' | 'fun' | 'films';
export const TV_CATEGORY_LIST: TvCategory[] = ['', 'music', 'gaming', 'sports', 'fun', 'films'];

const ID = /^[A-Za-z0-9_-]{11}$/;

/** A server answer → a page (videos with a bad id or thumbnail left out). */
export function tvPageOf(body: unknown): TvPage {
  const b = body as { items?: unknown; next?: unknown } | null;
  const items = Array.isArray(b?.items) ? b.items : [];
  return {
    items: items.flatMap((v: Partial<TvVideo>) => (v && typeof v.id === 'string' && ID.test(v.id)
      ? [{
        id: v.id,
        title: typeof v.title === 'string' ? v.title.slice(0, 160) : v.id,
        channel: typeof v.channel === 'string' ? v.channel.slice(0, 80) : '',
        thumb: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
        seconds: typeof v.seconds === 'number' && v.seconds > 0 ? Math.floor(v.seconds) : 0,
      }]
      : [])).slice(0, 50),
    next: typeof b?.next === 'string' && /^[A-Za-z0-9_-]{0,200}$/.test(b.next) ? b.next : '',
    ...((b as { picks?: unknown } | null)?.picks === true ? { picks: true } : {}),
  };
}

/** « 3:07 », « 1:02:03 » ('' when unknown). */
export function tvDuration(s: number): string {
  if (!(s > 0)) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

async function ask(path: string): Promise<TvPage | TvBrowseError> {
  const base = await cloudServer();
  if (base === null) return 'none';
  try {
    const r = await fetch(`${base}/api/tv${path}`, { cache: 'no-store' });
    const body = (await r.json().catch(() => null)) as { error?: unknown } | null;
    if (!r.ok) {
      const e = body?.error;
      return e === 'off' || e === 'quota' || e === 'busy' || e === 'bad' || e === 'key' || e === 'api' || e === 'restricted' ? e : 'down';
    }
    return tvPageOf(body);
  } catch {
    return 'down';
  }
}

/** No YouTube key: the server's checked selection; no server: the selection as is. */
async function fallback(r: TvPage | TvBrowseError, server: string, local: () => TvVideo[]): Promise<TvPage | TvBrowseError> {
  if (typeof r !== 'string' || r === 'bad' || r === 'busy') return r;
  if (r === 'none') return { items: local(), next: '', picks: true };
  // (YouTube said no, or no key: still videos to watch, and the reason told)
  const p = await ask(server);
  const page = typeof p === 'string' ? { items: local(), next: '', picks: true } : p;
  return r === 'off' ? page : { ...page, problem: r };
}

export async function tvSearch(q: string, lang: SupportedLanguage, page = ''): Promise<TvPage | TvBrowseError> {
  const text = q.trim().slice(0, 100);
  const p = new URLSearchParams({ q: text, lang });
  if (page) p.set('page', page);
  return fallback(await ask(`/search?${p}`), `/picks?${new URLSearchParams({ q: text })}`, () => searchPicks(text));
}

export async function tvPopular(cat: TvCategory): Promise<TvPage | TvBrowseError> {
  return fallback(await ask(`/popular${cat ? `?cat=${cat}` : ''}`), `/picks${cat ? `?cat=${cat}` : ''}`, () => TV_PICKS[cat]);
}
