// The living room TV's remote: a YouTube video chosen here (a link pasted,
// or one watched lately) plays on the 3D TV itself (HomeTvScreenLayer); the
// search opens YouTube in a new tab (the embedded player cannot search).
import React, { useState, useSyncExternalStore } from 'react';
import { Play, Search, Tv, X } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { youtubeSearchUrl, youtubeVideo, type YoutubeVideo } from '../systems/youtube';
import { homeTvScreen } from '../game/homeTvScreen';

const RECENT_KEY = 'tenza-tv-recent';
const RECENT_MAX = 6;

function readRecent(): YoutubeVideo[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((v) => {
      const id = typeof v?.id === 'string' ? v.id : '';
      const ok = youtubeVideo(id);
      return ok ? [{ id: ok.id, start: Number(v.start) > 0 ? Number(v.start) : 0 }] : [];
    }).slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

function saveRecent(list: YoutubeVideo[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch {
    // (private window, storage full: the list is simply not kept)
  }
}

export const HomeTvOverlay: React.FC<{ lang: SupportedLanguage; onClose: () => void }> = ({ lang, onClose }) => {
  const tr = (k: string) => t(k, lang);
  const [link, setLink] = useState('');
  const [query, setQuery] = useState('');
  const [bad, setBad] = useState(false);
  const video = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.video, () => null);
  const [recent, setRecent] = useState<YoutubeVideo[]>(readRecent);

  // (the remote closes: the video starts on the TV, framed)
  const watch = (v: YoutubeVideo) => {
    setBad(false);
    const next = [v, ...recent.filter((r) => r.id !== v.id)].slice(0, RECENT_MAX);
    setRecent(next);
    saveRecent(next);
    homeTvScreen.setVideo(v);
    onClose();
  };
  const turnOff = () => {
    homeTvScreen.setVideo(null);
    onClose();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = youtubeVideo(link);
    if (!v) {
      setBad(true);
      return;
    }
    watch(v);
    setLink('');
  };
  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    window.open(youtubeSearchUrl(query), '_blank', 'noopener,noreferrer');
  };
  // (typing: Escape closes here; elsewhere the game's Escape closes the window)
  const escape = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    <div className="fixed inset-0 z-[9000] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-y-auto rounded-2xl border border-indigo-400/40 bg-[#0b0f19] p-4 text-white shadow-[0_0_50px_rgba(99,102,241,0.3)] sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-lg font-bold">
            <Tv className="h-5 w-5 text-indigo-300" />
            {tr('tv_title')}
          </div>
          <button type="button" onClick={onClose} className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20" aria-label={tr('tv_close')} data-testid="tv-close">
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">{tr('tv_close')}</span>
          </button>
        </div>

        {video ? (
          <div className="flex items-center gap-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2" data-testid="tv-now">
            <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" className="aspect-video w-28 shrink-0 rounded-lg bg-black object-cover" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-red-200">{tr('tv_now')}</div>
              <div className="text-xs text-slate-400">{tr('tv_on_screen')}</div>
            </div>
            <button type="button" onClick={turnOff} className="shrink-0 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20" data-testid="tv-off">{tr('tv_off')}</button>
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-400">
            <Play className="h-8 w-8 shrink-0 text-red-500" />
            <div>
              <div>{tr('tv_idle')}</div>
              <div className="text-xs text-slate-500">{tr('tv_hint')}</div>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-1">
          <label className="text-xs text-slate-400" htmlFor="tv-link">{tr('tv_paste')}</label>
          <div className="flex gap-2">
            <input
              id="tv-link"
              value={link}
              onChange={(e) => (setLink(e.target.value), setBad(false))}
              onKeyDown={escape}
              placeholder="https://www.youtube.com/watch?v=…"
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold hover:bg-red-500">
              <Play className="h-4 w-4" />
              {tr('tv_play')}
            </button>
          </div>
          {bad && <div className="text-xs text-red-400">{tr('tv_bad')}</div>}
        </form>

        <form onSubmit={search} className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={escape}
            placeholder={tr('tv_search_ph')}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            autoComplete="off"
          />
          <button type="submit" className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20">
            <Search className="h-4 w-4" />
            <span className="hidden sm:inline">{tr('tv_search')}</span>
          </button>
        </form>

        {recent.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="text-xs text-slate-400">{tr('tv_recent')}</div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {recent.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => watch(v)}
                  className={`overflow-hidden rounded-lg border ${video?.id === v.id ? 'border-red-500' : 'border-white/10'} bg-black hover:border-indigo-400`}
                  title={v.id}
                >
                  <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt={v.id} className="aspect-video w-full object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default HomeTvOverlay;
