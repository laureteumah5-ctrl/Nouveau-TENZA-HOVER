// The phone's home screen: the grid of apps (those not hidden and not in the
// dock), the dock of 4 favourites, a long press (or right click) for "add to
// / remove from the dock" and "hide", the search (the bar at the top, or a
// swipe down in the middle), and the recent apps. Keyboard: arrows move in
// the grid, Enter opens.
import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { PhoneSettings } from '../../types';
import { DOCK_MAX, REQUIRED_APPS, isPhoneAppId, searchApps, toggleDock, type PhoneAppId } from '../../systems/Phone';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { PHONE_APPS, appDef, searchEntries } from './apps';
import { AppIcon } from './AppIcon';

const ICON_PX: Record<PhoneSettings['iconSize'], number> = { small: 44, normal: 52, large: 60 };
const LONG_MS = 480;

interface HomeProps {
  lang: SupportedLanguage;
  settings: PhoneSettings;
  setPhone: (patch: Partial<PhoneSettings>) => void;
  badges: Partial<Record<PhoneAppId, number | 'dot'>>;
  /** Apps that can be shown here (Dev only where the DevHub button is). */
  available: PhoneAppId[];
  onLaunch: (id: PhoneAppId) => void;
  onSearch: () => void;
  /** A short message (dock full…). */
  toast: (text: string) => void;
}

export const PhoneHome: React.FC<HomeProps> = ({ lang, settings, setPhone, badges, available, onLaunch, onSearch, toast }) => {
  const [menu, setMenu] = useState<{ id: PhoneAppId; x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: PhoneAppId; t: ReturnType<typeof setTimeout> | null; fired: boolean; x: number; y: number } | null>(null);
  const swipe = useRef<{ y: number; x: number; id: number } | null>(null);
  const size = ICON_PX[settings.iconSize];
  const dock = settings.dock.filter((a): a is PhoneAppId => isPhoneAppId(a) && available.includes(a));
  const grid = useMemo(() => PHONE_APPS.map((a) => a.id).filter((id) => available.includes(id) && !dock.includes(id) && !settings.hiddenApps.includes(id)),
    [available, dock, settings.hiddenApps]);

  const startPress = (id: PhoneAppId, e: React.PointerEvent) => {
    const x = e.clientX, y = e.clientY;
    press.current = { id, fired: false, x, y, t: setTimeout(() => {
      if (!press.current) return;
      press.current.fired = true;
      setMenu({ id, x, y });
      try { navigator.vibrate?.(12); } catch { /* not supported */ }
    }, LONG_MS) };
  };
  const endPress = () => {
    if (press.current?.t) clearTimeout(press.current.t);
  };
  const click = (id: PhoneAppId) => {
    // (a long press opened the menu: no launch)
    if (press.current?.fired) {
      press.current = null;
      return;
    }
    press.current = null;
    onLaunch(id);
  };

  // Arrows in the grid (then the dock): the focus moves by one app / one row
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const root = gridRef.current?.closest('[data-testid="phone-home"]');
    const items: HTMLButtonElement[] = root ? Array.from(root.querySelectorAll<HTMLButtonElement>('[data-app-tile]')) : [];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const cols = Math.max(1, (gridRef.current && getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').filter(Boolean).length) || 4);
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols;
    const next = items[Math.max(0, Math.min(items.length - 1, i < 0 ? 0 : i + step))];
    if (next) {
      e.preventDefault();
      e.stopPropagation();
      next.focus();
    }
  };

  const tile = (id: PhoneAppId, inDock: boolean) => {
    const a = appDef(id);
    return (
      <button key={id} data-app-tile={id} data-testid={`app-${id}`} aria-label={a.appName}
        onClick={() => click(id)}
        onPointerDown={(e) => startPress(id, e)} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
        onContextMenu={(e) => { e.preventDefault(); endPress(); setMenu({ id, x: e.clientX, y: e.clientY }); }}
        className="group flex flex-col items-center gap-1 rounded-2xl py-1 min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 select-none touch-manipulation">
        <AppIcon id={id} size={inDock ? Math.min(size, 52) : size} badge={badges[id]} />
        {settings.showNames && !inDock && <span className="w-full px-0.5 text-[10.5px] leading-tight text-white text-center truncate [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">{a.appName}</span>}
      </button>
    );
  };

  return (
    <div className="absolute inset-0 flex flex-col" onKeyDown={onKeyDown} data-testid="phone-home"
      onPointerDown={(e) => { swipe.current = { y: e.clientY, x: e.clientX, id: e.pointerId }; }}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = null;
        // a swipe down in the middle of the home screen: the search
        if (s && s.id === e.pointerId && e.clientY - s.y > 60 && Math.abs(e.clientX - s.x) < 50) onSearch();
      }}>
      <div className="shrink-0 px-4 pt-2">
        <button onClick={onSearch} data-testid="phone-search-open"
          className="w-full h-9 rounded-full bg-white/15 backdrop-blur-md border border-white/15 text-white/70 text-[12px] flex items-center gap-2 px-3">
          <Search className="w-4 h-4" />{t('phone_search', lang)}
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll px-3 pt-3">
        <div ref={gridRef} className="grid gap-x-1 gap-y-3 grid-cols-4 @min-[520px]:grid-cols-6 @min-[720px]:grid-cols-8">
          {grid.map((id) => tile(id, false))}
        </div>
      </div>
      {dock.length > 0 && (
        <div className="shrink-0 mx-3 mb-2 mt-1 p-2 rounded-3xl bg-white/15 backdrop-blur-xl border border-white/15 flex justify-around" data-testid="phone-dock">
          {dock.map((id) => tile(id, true))}
        </div>
      )}
      {menu && (
        <div className="absolute inset-0 z-20 bg-black/50 flex items-center justify-center tz-fade" onClick={() => setMenu(null)}>
          <div className="w-[min(16rem,86%)] rounded-2xl bg-slate-900/95 border border-white/15 overflow-hidden" onClick={(e) => e.stopPropagation()} data-testid="phone-app-menu">
            <div className="flex items-center gap-3 p-3 border-b border-white/10">
              <AppIcon id={menu.id} size={40} />
              <div className="min-w-0"><div className="font-black text-white truncate">{appDef(menu.id).appName}</div><div className="text-[11px] text-white/55 leading-snug">{t(appDef(menu.id).descKey, lang)}</div></div>
            </div>
            <button className="w-full min-h-11 px-3 text-left text-[13px] text-white" onClick={() => { setMenu(null); onLaunch(menu.id); }}>{t('phone_open_app', lang)}</button>
            <button className="w-full min-h-11 px-3 text-left text-[13px] text-white border-t border-white/10" data-testid="phone-dock-toggle"
              onClick={() => {
                const r = toggleDock(settings.dock, menu.id);
                if (r.full) toast(t('phone_dock_full', lang));
                else setPhone({ dock: r.dock });
                setMenu(null);
              }}>
              {settings.dock.includes(menu.id) ? t('phone_dock_remove', lang) : `${t('phone_dock_add', lang)}${settings.dock.length >= DOCK_MAX ? ' (4/4)' : ''}`}
            </button>
            {!REQUIRED_APPS.includes(menu.id) && !settings.dock.includes(menu.id) && (
              <button className="w-full min-h-11 px-3 text-left text-[13px] text-white border-t border-white/10"
                onClick={() => { setPhone({ hiddenApps: [...settings.hiddenApps, menu.id] }); setMenu(null); }}>
                {t('phone_hide_app', lang)}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** The search: an app by its name, its former menu name ("boutique" finds HoverShop) or its description. */
export const SearchPanel: React.FC<{ lang: SupportedLanguage; available: PhoneAppId[]; onLaunch: (id: PhoneAppId) => void; onClose: () => void }> = ({ lang, available, onLaunch, onClose }) => {
  const [q, setQ] = useState('');
  const entries = useMemo(() => searchEntries(lang).filter((e) => available.includes(e.id)), [lang, available]);
  const found = searchApps(q, entries);
  return (
    <div className="absolute inset-0 z-20 bg-slate-950/90 backdrop-blur-xl flex flex-col tz-fade" data-testid="phone-search">
      <div className="shrink-0 p-3 flex items-center gap-2">
        <div className="flex-1 h-10 rounded-full bg-white/15 border border-white/20 flex items-center gap-2 px-3">
          <Search className="w-4 h-4 text-white/60" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('phone_search', lang)} data-testid="phone-search-input"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && found[0]) onLaunch(found[0]);
              if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
            }}
            className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-white placeholder:text-white/40" />
        </div>
        <button onClick={onClose} aria-label={t('phone_back', lang)} className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll px-3 pb-3 space-y-1">
        {found.length === 0 && <p className="text-center text-[12px] text-white/50 pt-8">{t('phone_no_result', lang)}</p>}
        {found.map((id) => (
          <button key={id} onClick={() => onLaunch(id)} data-testid={`search-${id}`} className="w-full min-h-14 px-2 rounded-2xl flex items-center gap-3 text-left">
            <AppIcon id={id} size={40} />
            <span className="min-w-0"><span className="block text-[14px] font-bold text-white truncate">{appDef(id).appName}</span>
              <span className="block text-[11px] text-white/55 truncate">{t(appDef(id).descKey, lang)}</span></span>
          </button>
        ))}
      </div>
    </div>
  );
};

/** The three latest apps. */
export const RecentsPanel: React.FC<{ lang: SupportedLanguage; recents: PhoneAppId[]; onLaunch: (id: PhoneAppId) => void; onClose: () => void }> = ({ lang, recents, onLaunch, onClose }) => (
  <div className="absolute inset-0 z-20 bg-slate-950/85 backdrop-blur-xl flex flex-col items-center justify-center gap-3 p-4 tz-fade" onClick={onClose} data-testid="phone-recents">
    <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/60">{t('phone_recents', lang)}</div>
    {recents.length === 0 && <p className="text-[12px] text-white/50">{t('phone_recents_empty', lang)}</p>}
    <div className="w-full flex flex-wrap justify-center gap-3">
      {recents.map((id) => (
        <button key={id} onClick={(e) => { e.stopPropagation(); onLaunch(id); }}
          className="w-[46%] max-w-[10rem] aspect-[3/4] rounded-2xl bg-white/10 border border-white/15 flex flex-col items-center justify-center gap-2">
          <AppIcon id={id} size={48} />
          <span className="text-[12px] font-bold text-white">{appDef(id).appName}</span>
        </button>
      ))}
    </div>
  </div>
);
