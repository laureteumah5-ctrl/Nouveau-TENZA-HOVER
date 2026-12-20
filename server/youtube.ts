// The home TV's YouTube browser: search and popular videos, asked of the
// YouTube Data API v3 by the server (the key stays here: YOUTUBE_API_KEY, a
// Render environment variable). Without the key the routes answer
// { error: 'off' } and the TV keeps the pasted links.
//
// Quota: Google gives 10 000 units a day for free; a search costs 100, a
// popular list 1. Answers are kept 30 min to spare it.
import express, { type Express } from 'express';
import { Limiter } from './accounts';
import { TV_PICKS, searchPicks } from '../src/data/tvPicks';

export interface TvVideo {
  id: string;
  title: string;
  channel: string;
  /** Thumbnail (https, i.ytimg.com). */
  thumb: string;
  /** Length in seconds (0: unknown, e.g. search results). */
  seconds: number;
}
export interface TvPage {
  items: TvVideo[];
  /** For the next page (search only; '' at the end). */
  next: string;
}
/** key: the key is refused; api: YouTube Data API v3 not switched on for it; restricted: its restrictions block the server. */
export type TvError = 'off' | 'quota' | 'bad' | 'busy' | 'down' | 'key' | 'api' | 'restricted';

/** Why Google refused (its error body) → what the TV can tell. */
export function googleError(status: number, body: unknown): TvError {
  const e = (body as { error?: { message?: unknown; status?: unknown; errors?: { reason?: unknown }[]; details?: { reason?: unknown }[] } } | null)?.error;
  const words = [e?.status, e?.message, ...(e?.errors ?? []).map((x) => x?.reason), ...(e?.details ?? []).map((x) => x?.reason)]
    .filter((x): x is string => typeof x === 'string').join(' ');
  if (/quota|rateLimit/i.test(words)) return 'quota';
  if (/REFERRER|IP_ADDRESS|ANDROID_APP|IOS_APP|API_KEY_SERVICE_BLOCKED|blocked/i.test(words)) return 'restricted';
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(words)) return 'api';
  if (/keyInvalid|API_KEY_INVALID|key not valid|keyExpired|API_KEY_EXPIRED/i.test(words) || (status === 400 && /key/i.test(words))) return 'key';
  return 'down';
}

const API = 'https://www.googleapis.com/youtube/v3';
const ID = /^[A-Za-z0-9_-]{11}$/;
const TTL = 30 * 60 * 1000;
/** YouTube's video categories offered on the TV (ids of the Data API). */
export const TV_CATEGORIES: Record<string, string> = { music: '10', gaming: '20', sports: '17', fun: '23', films: '1' };

/** « PT1H2M3S » → 3723 (0 if unreadable). */
export function isoSeconds(d: unknown): number {
  const m = typeof d === 'string' ? /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d) : null;
  if (!m) return 0;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

/** Search titles come HTML-escaped (&#39; &amp; …). */
export function unescapeHtml(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (all, e: string) => {
    const k = e.toLowerCase();
    if (k[0] === '#') {
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k] ?? all;
  });
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? unescapeHtml(v).slice(0, max) : '');

/** One item of search.list or videos.list → a TV video (null if unusable). */
export function tvVideoOf(item: unknown): TvVideo | null {
  const it = item as { id?: unknown; snippet?: Record<string, unknown>; contentDetails?: { duration?: unknown } } | null;
  if (!it || typeof it !== 'object') return null;
  const raw = typeof it.id === 'string' ? it.id : (it.id as { videoId?: unknown } | undefined)?.videoId;
  if (typeof raw !== 'string' || !ID.test(raw)) return null;
  const sn = it.snippet ?? {};
  if (sn.liveBroadcastContent === 'upcoming') return null;
  return {
    id: raw,
    title: text(sn.title, 160) || raw,
    channel: text(sn.channelTitle, 80),
    thumb: `https://i.ytimg.com/vi/${raw}/mqdefault.jpg`,
    seconds: isoSeconds(it.contentDetails?.duration),
  };
}

type Fetch = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function attachYoutube(app: Express, env: NodeJS.ProcessEnv = process.env, get: Fetch = (u) => fetch(u)) {
  const cache = new Map<string, { at: number; page: TvPage }>();
  const limiter = new Limiter(60, 10 * 60 * 1000);
  const router = express.Router();
  router.use((req, res, next) => {
    // (any copy of the game may ask: no cookies, nothing private)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  const region = (v: unknown) => (typeof v === 'string' && /^[A-Z]{2}$/.test(v) ? v : 'CA');
  const lang = (v: unknown) => (v === 'en' || v === 'es' ? v : 'fr');

  async function ask(key: string, url: string): Promise<TvPage | TvError> {
    const kept = cache.get(key);
    if (kept && Date.now() - kept.at < TTL) return kept.page;
    let r;
    try {
      r = await get(url);
    } catch (e) {
      console.warn(`YouTube TV: Google unreachable (${e instanceof Error ? e.message : 'error'})`);
      return 'down';
    }
    const body = (await r.json().catch(() => null)) as { items?: unknown[]; nextPageToken?: unknown; error?: { errors?: { reason?: string }[] } } | null;
    if (!r.ok) {
      const why = googleError(r.status, body);
      // (the reason only: Google's message never holds the key)
      const reason = [body?.error?.errors?.[0]?.reason, (body?.error as { status?: unknown } | undefined)?.status].filter((x) => typeof x === 'string').join(' / ');
      console.warn(`YouTube TV: Google answered ${r.status} (${reason || 'no reason'}) → ${why}`);
      return why;
    }
    const items = (body?.items ?? []).map(tvVideoOf).filter((v): v is TvVideo => v !== null);
    const page = { items, next: typeof body?.nextPageToken === 'string' ? body.nextPageToken.slice(0, 200) : '' };
    cache.set(key, { at: Date.now(), page });
    if (cache.size > 400) cache.delete(cache.keys().next().value as string);
    return page;
  }

  const send = (res: express.Response, out: TvPage | TvError) => {
    if (typeof out === 'string') res.status(out === 'quota' ? 429 : out === 'bad' ? 400 : out === 'key' || out === 'api' || out === 'restricted' ? 503 : 502).json({ error: out });
    else res.json(out);
  };
  const guard = (req: express.Request, res: express.Response): string | null => {
    const k = env.YOUTUBE_API_KEY?.trim();
    if (!k) {
      res.status(503).json({ error: 'off' });
      return null;
    }
    const who = req.ip ?? '?';
    if (limiter.blocked(who)) {
      res.status(429).json({ error: 'busy' });
      return null;
    }
    limiter.hit(who);
    return k;
  };

  // The TV's own selection (no key needed): each video checked once a day with
  // YouTube's oEmbed (404 gone, 401 not embeddable: left out; anything else: kept)
  const checked = new Map<string, { at: number; ok: boolean; title?: string; channel?: string }>();
  const check = async (v: TvVideo): Promise<TvVideo | null> => {
    const kept = checked.get(v.id);
    if (kept && Date.now() - kept.at < 24 * 3600 * 1000) return kept.ok ? { ...v, title: kept.title ?? v.title, channel: kept.channel ?? v.channel } : null;
    const watch = `https://www.youtube.com/watch?v=${v.id}`;
    try {
      const r = await get(`https://www.youtube.com/oembed?${new URLSearchParams({ url: watch, format: 'json' })}`);
      if (r.status === 401 || r.status === 404) {
        checked.set(v.id, { at: Date.now(), ok: false });
        return null;
      }
      if (!r.ok) return v;
      const j = (await r.json().catch(() => null)) as { title?: unknown; author_name?: unknown } | null;
      const title = text(j?.title, 160) || undefined, channel = text(j?.author_name, 80) || undefined;
      checked.set(v.id, { at: Date.now(), ok: true, title, channel });
      return { ...v, title: title ?? v.title, channel: channel ?? v.channel };
    } catch {
      return v;
    }
  };
  const picksLimiter = new Limiter(120, 10 * 60 * 1000);
  router.get('/picks', async (req, res) => {
    const cat = typeof req.query.cat === 'string' ? req.query.cat : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (cat && !(cat in TV_CATEGORIES)) {
      send(res, 'bad');
      return;
    }
    const who = req.ip ?? '?';
    if (picksLimiter.blocked(who)) {
      res.status(429).json({ error: 'busy' });
      return;
    }
    picksLimiter.hit(who);
    const list = q ? searchPicks(q) : TV_PICKS[cat as keyof typeof TV_PICKS] ?? [];
    const items = (await Promise.all(list.map(check))).filter((v): v is TvVideo => v !== null);
    res.json({ items, next: '', picks: true });
  });

  router.get('/status', (_req, res) => {
    res.json({ on: Boolean(env.YOUTUBE_API_KEY?.trim()) });
  });

  router.get('/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const token = typeof req.query.page === 'string' ? req.query.page.slice(0, 200) : '';
    if (!q || /[\u0000-\u001f]/.test(q) || /[^A-Za-z0-9_-]/.test(token)) {
      send(res, 'bad');
      return;
    }
    const key = guard(req, res);
    if (!key) return;
    const p = new URLSearchParams({
      part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'moderate', maxResults: '24',
      q, regionCode: region(req.query.region), relevanceLanguage: lang(req.query.lang), key,
    });
    if (token) p.set('pageToken', token);
    send(res, await ask(`s:${p.get('regionCode')}:${p.get('relevanceLanguage')}:${q.toLowerCase()}:${token}`, `${API}/search?${p}`));
  });

  router.get('/popular', async (req, res) => {
    const cat = typeof req.query.cat === 'string' ? req.query.cat : '';
    if (cat && !(cat in TV_CATEGORIES)) {
      send(res, 'bad');
      return;
    }
    const key = guard(req, res);
    if (!key) return;
    const p = new URLSearchParams({ part: 'snippet,contentDetails', chart: 'mostPopular', maxResults: '24', regionCode: region(req.query.region), key });
    if (cat) p.set('videoCategoryId', TV_CATEGORIES[cat]);
    send(res, await ask(`p:${p.get('regionCode')}:${cat}`, `${API}/videos?${p}`));
  });

  app.use('/api/tv', router);
  console.log(`YouTube TV: ${env.YOUTUBE_API_KEY?.trim() ? 'search on (YOUTUBE_API_KEY set)' : 'TENZA picks only (no YOUTUBE_API_KEY)'}`);
}
