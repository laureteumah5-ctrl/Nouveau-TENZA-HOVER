// The living room TV's YouTube: search, trending and categories (through the
// game's server, /api/tv), a link pasted, or one watched lately. The chosen
// video plays on the 3D TV itself (HomeTvScreenLayer); the list it came from
// follows (next / previous on the remote, HomeTvRemote).
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ExternalLink, Link2, Play, Search, Tv, UserRound, X } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { youtubeSearchUrl, youtubeVideo, type YoutubeVideo } from '../systems/youtube';
import { homeTvScreen, type TvItem } from '../game/homeTvScreen';
import { TV_CATEGORY_LIST, tvDuration, tvPopular, tvSearch, type TvBrowseError, type TvCategory, type TvVideo } from '../systems/tvBrowse';

const RECENT_KEY = 'tenza-tv-recent';
const RECENT_MAX = 12;

function readRecent(): TvItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((v) => {
      const ok = youtubeVideo(typeof v?.id === 'string' ? v.id : '');
      if (!ok) return [];
      return [{
        id: ok.id,
        start: Number(v.start) > 0 ? Number(v.start) : 0,
        title: typeof v.title === 'string' ? v.title.slice(0, 160) : undefined,
        channel: typeof v.channel === 'string' ? v.channel.slice(0, 80) : undefined,
      }];
    }).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function saveRecent(list: TvItem[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    // (private window, storage full: the list is simply not kept)
  }
}

const itemOf = (v: TvVideo): TvItem => ({ id: v.id, start: 0, title: v.title, channel: v.channel });

/** What the grid shows: a category, or a search. */
type View = { kind: 'cat'; cat: TvCategory } | { kind: 'search'; q: string };

export const HomeTvOverlay: React.FC<{ lang: SupportedLanguage; onClose: () => void }> = ({ lang, onClose }) => {
  const tr = (k: string, p?: Record<string, string>) => t(k, lang, p);
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  const account = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.account, () => false);
  const [recent, setRecent] = useState<TvItem[]>(readRecent);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>({ kind: 'cat', cat: '' });
  const [items, setItems] = useState<TvVideo[]>([]);
  const [next, setNext] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<TvBrowseError | null>(null);
  const [picks, setPicks] = useState(false);
  // (thumbnails that do not load: the video is left out)
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const [showLink, setShowLink] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const asked = useRef(0);

  // (one answer at a time: a slower earlier one is dropped)
  const load = (v: View, page = '') => {
    const n = ++asked.current;
    setLoading(true);
    if (!page) {
      setView(v);
      setItems([]);
      setNext('');
    }
    const req = v.kind === 'search' ? tvSearch(v.q, lang, page) : tvPopular(v.cat);
    req.then((r) => {
      if (n !== asked.current) return;
      setLoading(false);
      if (typeof r === 'string') {
        setError(r);
        return;
      }
      setError(r.problem ?? null);
      setPicks(r.picks === true);
      setItems((old) => {
        const seen = new Set(page ? old.map((o) => o.id) : []);
        return [...(page ? old : []), ...r.items.filter((x) => !seen.has(x.id))];
      });
      setNext(v.kind === 'search' ? r.next : '');
    });
  };
  useEffect(() => {
    load({ kind: 'cat', cat: '' });
    return () => {
      asked.current++;
    };
  }, []);

  // (the window closes: the video starts on the TV, framed)
  const remember = (v: TvItem) => {
    const list = [v, ...recent.filter((r) => r.id !== v.id)].slice(0, RECENT_MAX);
    setRecent(list);
    saveRecent(list);
  };
  const watchList = (list: TvItem[], i: number) => {
    remember(list[i]);
    homeTvScreen.playFrom(list, i);
    onClose();
  };
  const watchOne = (v: YoutubeVideo) => {
    setBad(false);
    remember(v);
    homeTvScreen.playFrom([v], 0);
    onClose();
  };
  const turnOff = () => {
    homeTvScreen.setVideo(null);
    onClose();
  };
  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const v = youtubeVideo(link);
    if (!v) {
      setBad(true);
      return;
    }
    watchOne(v);
    setLink('');
  };
  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    load({ kind: 'search', q });
  };
  // (typing: Escape closes here; elsewhere the game's Escape closes the window)
  const escape = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  };
  const shown = items.filter((v) => !broken.has(v.id));
  const chip = (on: boolean) => `shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${on ? 'bg-white text-black' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`;

  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-full w-full max-w-4xl flex-col gap-3 overflow-hidden rounded-2xl border border-red-500/30 bg-[#0f0f0f] p-3 text-white shadow-[0_0_50px_rgba(239,68,68,0.2)] sm:p-4" data-testid="tv-browser">
        <div className="flex items-center gap-2">
          <div className="flex shrink-0 items-center gap-2 text-base font-bold">
            <Tv className="h-5 w-5 text-red-500" />
            <span className="hidden sm:inline">{tr('tv_title')}</span>
          </div>
          <form onSubmit={search} className="flex min-w-0 flex-1 gap-1">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={escape}
              placeholder={tr('tv_search_ph')}
              className="min-w-0 flex-1 rounded-l-full border border-white/15 bg-[#121212] px-4 py-2 text-sm outline-none focus:border-blue-400"
              autoComplete="off"
              data-testid="tv-search"
            />
            <button type="submit" className="flex items-center rounded-r-full border border-white/15 bg-white/10 px-4 hover:bg-white/20" aria-label={tr('tv_search')} title={tr('tv_search')} data-testid="tv-search-go">
              <Search className="h-4 w-4" />
            </button>
          </form>
          <button type="button" onClick={() => setShowAccount((s) => !s)} className={`shrink-0 rounded-full p-2 ${account ? 'bg-red-600' : 'bg-white/10 hover:bg-white/20'}`} aria-label={tr('tv_account')} title={tr('tv_account')} data-testid="tv-account">
            <UserRound className="h-4 w-4" />
          </button>
          <button type="button" onClick={onClose} className="shrink-0 rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label={tr('tv_close')} title={tr('tv_close')} data-testid="tv-close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {showAccount && (
          <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm" data-testid="tv-account-panel">
            <div className="font-semibold">{tr('tv_account')}</div>
            <div className="text-xs text-slate-400">{tr('tv_account_hint')}</div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => homeTvScreen.setAccount(false)} className={chip(!account)} data-testid="tv-account-off">{tr('tv_account_off')}</button>
              <button type="button" onClick={() => homeTvScreen.setAccount(true)} className={chip(account)} data-testid="tv-account-on">{tr('tv_account_on')}</button>
              <a href="https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-xs font-semibold hover:bg-red-500">
                <ExternalLink className="h-3 w-3" />
                {tr('tv_signin')}
              </a>
            </div>
          </div>
        )}

        {video && (
          <div className="flex items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2" data-testid="tv-now">
            <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" className="aspect-video w-24 shrink-0 rounded-lg bg-black object-cover" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-red-100">{video.title ?? tr('tv_now')}</div>
              <div className="text-xs text-slate-400">{tr('tv_now')} · {tr('tv_on_screen')}</div>
            </div>
            <button type="button" onClick={turnOff} className="shrink-0 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20" data-testid="tv-off">{tr('tv_off')}</button>
          </div>
        )}

        <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" data-testid="tv-cats">
          {TV_CATEGORY_LIST.map((c) => (
            <button key={c || 'top'} type="button" onClick={() => load({ kind: 'cat', cat: c })} className={chip(view.kind === 'cat' && view.cat === c)} data-testid={`tv-cat-${c || 'top'}`}>
              {tr(`tv_cat_${c}`)}
            </button>
          ))}
          <button type="button" onClick={() => setShowLink((s) => !s)} className={`${chip(showLink)} flex items-center gap-1`} data-testid="tv-link-toggle">
            <Link2 className="h-3 w-3" />
            {tr('tv_link_toggle')}
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {showLink && (
            <form onSubmit={submitLink} className="flex flex-col gap-1">
              <label className="text-xs text-slate-400" htmlFor="tv-link">{tr('tv_paste')}</label>
              <div className="flex gap-2">
                <input
                  id="tv-link"
                  value={link}
                  onChange={(e) => (setLink(e.target.value), setBad(false))}
                  onKeyDown={escape}
                  placeholder="https://www.youtube.com/watch?v=…"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm outline-none focus:border-blue-400"
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="submit" className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold hover:bg-red-500">
                  <Play className="h-4 w-4" />
                  {tr('tv_play')}
                </button>
                <a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20">
                  <ExternalLink className="h-4 w-4" />
                  <span className="hidden sm:inline">{tr('tv_open_yt')}</span>
                </a>
              </div>
              {bad && <div className="text-xs text-red-400">{tr('tv_bad')}</div>}
            </form>
          )}

          {error && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-200" data-testid="tv-error">{tr(`tv_err_${error}`)}</div>}

          {view.kind === 'search' && <div className="text-sm font-semibold">{tr('tv_results', { q: view.q })}</div>}
          {picks && !loading && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] p-2 text-xs text-slate-300" data-testid="tv-picks-note">
              <span className="min-w-0 flex-1">{tr('tv_picks_note')}</span>
              <a href={view.kind === 'search' ? youtubeSearchUrl(view.q) : 'https://www.youtube.com/'} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1 font-semibold hover:bg-white/20">
                <ExternalLink className="h-3 w-3" />
                {view.kind === 'search' ? tr('tv_search') : tr('tv_open_yt')}
              </a>
            </div>
          )}
          {!loading && shown.length === 0 && (!error || picks) && <div className="text-sm text-slate-400">{tr('tv_empty')}</div>}
          {shown.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="tv-results">
              {shown.map((v, i) => (
                <button key={v.id} type="button" onClick={() => watchList(shown.map(itemOf), i)} className="group flex flex-col gap-1 text-left" data-testid="tv-result">
                  <div className={`relative overflow-hidden rounded-xl border ${video?.id === v.id ? 'border-red-500' : 'border-transparent'} bg-black`}>
                    <img src={v.thumb} alt="" className="aspect-video w-full object-cover transition group-hover:scale-105" loading="lazy" onError={() => setBroken((b) => new Set(b).add(v.id))} />
                    {v.seconds > 0 && <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 text-[10px] font-semibold">{tvDuration(v.seconds)}</span>}
                  </div>
                  <div className="line-clamp-2 text-xs font-semibold leading-snug">{v.title}</div>
                  <div className="truncate text-[11px] text-slate-400">{v.channel}</div>
                </button>
              ))}
            </div>
          )}
          {loading && <div className="text-center text-sm text-slate-400">{tr('tv_loading')}</div>}
          {!loading && next && view.kind === 'search' && (
            <button type="button" onClick={() => load(view, next)} className="self-center rounded-full bg-white/10 px-4 py-1.5 text-sm hover:bg-white/20" data-testid="tv-more">{tr('tv_more')}</button>
          )}

          {recent.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">{tr('tv_recent')}</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {recent.map((v, i) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => watchList(recent, i)}
                    className={`overflow-hidden rounded-lg border ${video?.id === v.id ? 'border-red-500' : 'border-white/10'} bg-black hover:border-blue-400`}
                    title={v.title ?? v.id}
                  >
                    <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt={v.title ?? v.id} className="aspect-video w-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default HomeTvOverlay;
