// The in-game phone: an original TENZA smartphone that slides in from the
// bottom right (transform + opacity, no layout), with its status bar (the
// game's time, the multiplayer as the network, the equipped board's battery),
// a short lock screen, the home screen of apps, the apps drawn in the phone,
// the navigation bar (back, home, recent apps), the control centre (swipe
// down on the status bar) and the notification banners.
// It adapts to the device: a framed upright phone at the bottom right on a
// computer, a larger sideways one on a tablet, the whole screen on a real
// phone (no phone frame inside a phone), inside the safe areas.
import React, { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BatteryCharging, BatteryWarning, ChevronLeft, Circle, Square, X, Zap } from 'lucide-react';
import { notify, tr } from '../../systems/GameRules';
import type { GameState, PhoneSettings } from '../../types';
import type { GameAction } from '../../game/engine/InputManager';
import { getHoverboard } from '../../data/hoverboards';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { DOCK_MAX_KMH, canDockPhone, dockPhoneBlock, phoneClock, phoneSettingsOf, phoneStatusBattery, uses24h, type PhoneAppId, type PhoneNotif } from '../../systems/Phone';
import { telemetryStore } from '../../systems/telemetry';
import { mp } from '../../multiplayer/service';
import { audioEngine } from '../../utils/audio';
import { PhoneContext, type PhoneCtx, type PhoneLayout, type PhoneTarget } from './PhoneContext';
import { fpPhoneScreen } from '../../game/fpPhoneScreen';
import { haptic } from '../../utils/device';
import type { PhoneApi } from './usePhone';
import { Wallpaper, useCustomWallpaper } from './Wallpaper';
import { PhoneHome, RecentsPanel, SearchPanel } from './PhoneHome';
import { ControlCenter } from './ControlCenter';
import { PitStopApp } from './PitStopApp';
import { CodesApp } from './CodesApp';
import { AdminApp } from './AdminApp';
import { FeedbackApp } from './FeedbackApp';
import { ClockApp } from './ClockApp';
import { WeatherApp } from './WeatherApp';
import { VoltMapApp } from './VoltMapApp';
import { HoverHomeApp } from './HoverHomeApp';
import { SettingsApp } from './settings/SettingsApp';
import { ProfileApp } from './account/ProfileApp';

const TenzaApp = React.lazy(() => import('./tenza/TenzaApp'));
const TENZA_LOGO = new URL('../../assets/brand/tenza-logo.webp', import.meta.url).href;

export interface PhoneProps {
  api: PhoneApi;
  /** Out and not behind a window of the game. */
  shown: boolean;
  gs: GameState;
  setGs: React.Dispatch<React.SetStateAction<GameState>>;
  lang: SupportedLanguage;
  layout: PhoneLayout;
  touch: boolean;
  badges: Partial<Record<PhoneAppId, number | 'dot'>>;
  available: PhoneAppId[];
  notifs: PhoneNotif[];
  clearNotifs: () => void;
  onLaunch: (id: PhoneAppId) => void;
  act: (a: GameAction) => void;
  open: (target: PhoneTarget) => void;
  horn: (on: boolean) => void;
  onClose: () => void;
  /** Logs the player out (Profile app). */
  onLogout: () => void;
}

/** Touch screens: the round home button held this long puts the phone away (ms). */
export const HOME_HOLD_MS = 3000;

/** In first person the interface is laid out this wide (px), then scaled onto the 3D phone's screen. */
const HELD_W = 360;

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLElement && el.isContentEditable);

const FRAME: Record<Exclude<PhoneSettings['frame'], 'board'>, string> = {
  // TENZA: turquoise aluminium edges (the designer's render)
  tenza: 'bg-gradient-to-b from-teal-300 via-teal-600 to-teal-900 shadow-[0_0_0_1.5px_#5eead4,inset_0_0_0_1px_rgba(255,255,255,0.25),0_30px_70px_rgba(0,0,0,0.6)]',
  black: 'bg-gradient-to-b from-zinc-700 via-zinc-900 to-black shadow-[0_0_0_1.5px_#52525b,0_30px_70px_rgba(0,0,0,0.65)]',
  white: 'bg-gradient-to-b from-zinc-50 via-zinc-200 to-zinc-400 shadow-[0_0_0_1.5px_#e4e4e7,0_30px_70px_rgba(0,0,0,0.55)]',
  titanium: 'bg-gradient-to-b from-stone-300 via-stone-500 to-stone-700 shadow-[0_0_0_1.5px_#a8a29e,0_30px_70px_rgba(0,0,0,0.6)]',
};

/** The battery of the status bar (the board's), with its level, red when low, a bolt while charging. */
const BatteryGlyph: React.FC<{ pct: number; low: boolean; charging: boolean }> = ({ pct, low, charging }) => (
  <span className="relative inline-flex items-center">
    <span className={`relative w-6 h-3 rounded-[4px] border ${low ? 'border-rose-400' : 'border-white/80'} p-[1.5px]`}>
      <span className={`block h-full rounded-[2px] ${low ? 'bg-rose-500' : charging ? 'bg-emerald-400' : 'bg-white'}`} style={{ width: `${Math.max(6, pct)}%` }} />
    </span>
    <span className={`w-[2px] h-1.5 rounded-r ml-[1px] ${low ? 'bg-rose-400' : 'bg-white/80'}`} />
    {charging && <Zap className="absolute left-1.5 w-3 h-3 text-amber-300 fill-amber-300 drop-shadow" />}
  </span>
);

const SignalGlyph: React.FC<{ online: boolean }> = ({ online }) => (
  <span className="relative inline-flex items-end gap-[2px] h-3" aria-hidden>
    {[0.35, 0.55, 0.75, 1].map((h, i) => <span key={i} className={`w-[3px] rounded-[1px] ${online ? 'bg-white' : 'bg-white/30'}`} style={{ height: `${h * 100}%` }} />)}
    {!online && <span className="absolute left-[-2px] right-[-2px] top-1/2 h-[1.5px] bg-rose-400 -rotate-[30deg]" />}
  </span>
);

export const Phone: React.FC<PhoneProps> = (p) => {
  const { api, shown, gs, setGs, lang, layout, touch } = p;
  const settings = phoneSettingsOf(gs);
  const board = getHoverboard(gs.equippedHoverboardId);
  const led = gs.customization?.customLedColor || board.ledColor || '#22d3ee';
  const custom = useCustomWallpaper(gs.currentUserAccount);
  const snap = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const lowPerf = gs.performanceMode === 'light' || gs.performanceMode === 'mobile';
  const rootRef = useRef<HTMLDivElement>(null);

  // Mounted while shown, and for the slide away
  const [mounted, setMounted] = useState(shown);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (shown) {
      setMounted(true);
      let b = 0;
      const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setEntered(true)); });
      return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
    }
    setEntered(false);
    const tm = setTimeout(() => setMounted(false), 240);
    return () => clearTimeout(tm);
  }, [shown]);
  // First person: the interface follows the 3D phone's screen each frame (no re-render), fading in as it comes out
  const heldLayout = layout === 'held';
  const heldRect = heldLayout ? fpPhoneScreen.rect : null;
  const heldH = heldRect && heldRect.w > 0 ? Math.round((HELD_W * heldRect.h) / heldRect.w) : 810;
  useEffect(() => {
    if (!heldLayout) return;
    const place = () => {
      const el = rootRef.current;
      const r = fpPhoneScreen.rect;
      if (!el || !r) return;
      el.style.transform = `translate(${r.x.toFixed(1)}px, ${r.y.toFixed(1)}px) scale(${(r.w / HELD_W).toFixed(4)})`;
      el.style.opacity = String(Math.round(r.alpha * 100) / 100);
    };
    place();
    return fpPhoneScreen.onFrame(place);
  }, [heldLayout, mounted]);
  // The keys work the phone while it is on screen; put away, they go back to the game
  useEffect(() => {
    if (shown && entered) rootRef.current?.focus({ preventScroll: true });
    if (!shown && rootRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement | null)?.blur();
  }, [shown, entered]);
  // (an app opened or closed removes the button that had the focus: the phone keeps it)
  useEffect(() => {
    const el = rootRef.current;
    if (shown && el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [api.route, api.overlay, shown]);

  // Half a second of lock screen each time it comes out (unless turned off)
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!api.open || !settings.lockScreen) {
      setLocked(false);
      return;
    }
    setLocked(true);
    const tm = setTimeout(() => setLocked(false), 720);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api.openedAt]);

  // A new notification while the phone is on screen: a banner, its sound, a light vibration (not in "do not disturb")
  const [banner, setBanner] = useState<PhoneNotif | null>(null);
  const lastNotif = useRef(p.notifs[0]?.id ?? 0);
  useEffect(() => {
    const n = p.notifs[0];
    if (!n || n.id === lastNotif.current) return;
    lastNotif.current = n.id;
    if (!shown || settings.doNotDisturb) return;
    setBanner(n);
    if (settings.notifSound !== 'none') audioEngine.playPhoneNotif(settings.notifSound, settings.phoneVolume);
    if (settings.vibrate && touch) {
      try { navigator.vibrate?.(30); } catch { /* not supported */ }
    }
    const tm = setTimeout(() => setBanner((b) => (b?.id === n.id ? null : b)), 3200);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.notifs]);

  const [toastText, setToastText] = useState<string | null>(null);
  const toast = (text: string) => {
    setToastText(text);
    setTimeout(() => setToastText((x) => (x === text ? null : x)), 2600);
  };
  const [ccTab, setCcTab] = useState<'control' | 'notifs'>('control');

  const setPhone = (patch: Partial<PhoneSettings>) => setGs((s) => ({ ...s, settings: { ...s.settings!, phone: { ...phoneSettingsOf(s), ...patch } } }));
  const ctx: PhoneCtx | null = api.route ? {
    gs, setGs, lang, route: api.route, push: api.push, go: api.setPath, back: () => { api.back(); }, home: api.home, act: p.act, open: p.open, launch: p.onLaunch, horn: p.horn, logout: p.onLogout,
    settings, setPhone, layout, touch, lowPerf, visible: shown && entered,
  } : null;

  // Touch screens: the round home button held 3 s puts the phone away (a ring fills meanwhile); a short tap = home
  const homeHold = useRef<{ timer: number; fired: boolean } | null>(null);
  const [homeHolding, setHomeHolding] = useState(false);
  const stopHomeHold = () => {
    const h = homeHold.current;
    if (h && !h.fired) {
      clearTimeout(h.timer);
      homeHold.current = null;
    }
    setHomeHolding(false);
  };
  useEffect(() => () => { if (homeHold.current) clearTimeout(homeHold.current.timer); }, []);

  // Status bar: swipe down (or a click) = the control centre
  const sb = useRef<{ y: number; id: number } | null>(null);
  const navSwipe = useRef<{ y: number; id: number } | null>(null);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isTyping(e.target)) return;
    if (e.key === 'Escape' || e.code === 'Tab' || e.code === 'Backquote') {
      e.preventDefault();
      e.stopPropagation();
      p.onClose();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      api.back();
      return;
    }
    // (the phone uses them while it has the focus: they do not drive)
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) e.stopPropagation();
  };

  const h24 = uses24h(lang, settings.clock24h);
  const clock = phoneClock(gs.timeOfDay ?? 12, h24);
  const bat = phoneStatusBattery(gs);
  // (only on a stopped board: the speed read as a yes / no, so the phone does not redraw at 20 Hz)
  const moving = useSyncExternalStore(telemetryStore.subscribe, () => telemetryStore.get().speedKmh >= DOCK_MAX_KMH, () => false);
  const dockBlock = dockPhoneBlock(gs, moving ? DOCK_MAX_KMH : 0);
  const canDock = dockBlock === null;
  // (put on the hoverboard: it charges there, the phone goes away; opening it again takes it back)
  const dock = () => {
    if (!canDockPhone(gs, telemetryStore.get().speedKmh)) return;
    setGs((g) => notify({ ...g, phoneDocked: true }, tr(g, 'n_phone_docked'), 'info'));
    p.onClose();
  };
  const online = snap.status === 'online';
  const homeWall = useMemo(() => settings.wallpaperHome, [settings.wallpaperHome]);

  if (!mounted) return null;

  // (held: right on the screen of the 3D phone in first person; its frame is the 3D one)
  const held = layout === 'held';
  const framed = layout === 'framed' || layout === 'wide';
  const frameClass = settings.frame === 'board' ? '' : FRAME[settings.frame] ?? FRAME.tenza;
  // (the side buttons: in the frame's metal)
  const sideKey = settings.frame === 'tenza' ? 'bg-gradient-to-b from-teal-300 to-teal-600' : 'bg-black/40';
  const outerStyle: React.CSSProperties = layout === 'framed'
    // (below the money and the menu buttons of the HUD, at the top right)
    ? { height: 'min(760px, calc(100dvh - 118px))', aspectRatio: '380 / 760', right: 'max(16px, env(safe-area-inset-right))', bottom: 'max(16px, env(safe-area-inset-bottom))', transformOrigin: '100% 100%' }
    : layout === 'wide'
      ? { width: 'min(900px, 94vw)', height: 'min(540px, 84dvh)', left: '50%', bottom: 'max(12px, env(safe-area-inset-bottom))', transformOrigin: '50% 100%' }
      : held
        // the size of the 3D screen's shape, 360 px wide, moved and scaled onto it each frame
        ? { left: 0, top: 0, width: HELD_W, height: heldH, transformOrigin: '0 0', transition: 'none', borderRadius: HELD_W * 0.1 }
        : { inset: 0 };
  const hidden = layout === 'framed' ? 'translate(28px, 62%) scale(0.92)' : layout === 'wide' ? 'translate(-50%, 70%)' : 'translateY(100%)';
  const visible = layout === 'wide' ? 'translate(-50%, 0)' : 'none';
  const safe: React.CSSProperties = layout === 'full'
    ? { paddingTop: 'env(safe-area-inset-top)', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)', paddingBottom: 'env(safe-area-inset-bottom)' }
    : {};

  return (
    <div ref={rootRef} tabIndex={-1} role="dialog" aria-label={t('phone', lang)} data-testid="phone" data-layout={layout} onKeyDown={onKeyDown}
      className={`fixed z-[45] tz-phone outline-none select-none ${framed ? `rounded-[46px] p-[10px] ${frameClass}` : held ? 'bg-black overflow-hidden' : 'bg-black'}`}
      style={{ ...outerStyle, ...(settings.frame === 'board' && framed ? { background: `linear-gradient(160deg, ${led}, #0f172a 55%, ${led}aa)`, boxShadow: `0 0 0 1.5px ${led}, 0 30px 70px rgba(0,0,0,0.6)` } : {}), ...(held ? {} : { transform: entered ? visible : hidden, opacity: entered ? 1 : 0 }) }}>
      {framed && layout === 'framed' && (
        <>
          <span className={`absolute -left-[3px] top-28 w-[3px] h-12 rounded-l ${sideKey}`} aria-hidden />
          <span className={`absolute -left-[3px] top-44 w-[3px] h-12 rounded-l ${sideKey}`} aria-hidden />
          <span className={`absolute -right-[3px] top-36 w-[3px] h-16 rounded-r ${sideKey}`} aria-hidden />
        </>
      )}
      <div className={`@container relative w-full h-full overflow-hidden bg-black ${framed ? 'rounded-[36px]' : ''}`} style={held ? { borderRadius: HELD_W * 0.1 } : safe}>
        <Wallpaper choice={homeWall} led={led} custom={custom} blur={settings.blur} dim={settings.dim} animate={!lowPerf} />
        <div className="relative w-full h-full flex flex-col">
          {/* Status bar */}
          <div className="relative shrink-0 h-8 px-5 flex items-center justify-between text-[12px] font-semibold text-white select-none cursor-pointer touch-none z-10"
            data-testid="phone-status"
            onPointerDown={(e) => { sb.current = { y: e.clientY, id: e.pointerId }; }}
            onPointerUp={(e) => {
              const s = sb.current;
              sb.current = null;
              if (!s || s.id !== e.pointerId) return;
              const dy = e.clientY - s.y;
              if (dy > 24 || Math.abs(dy) < 6) api.setOverlay(api.overlay === 'control' || api.overlay === 'notifs' ? 'none' : 'control');
            }}>
            <span data-testid="phone-clock">{clock}</span>
            {(layout === 'framed' || held) && (
              <span className="absolute left-1/2 -translate-x-1/2 top-1.5 h-[22px] w-[92px] rounded-full bg-black flex items-center justify-center" aria-hidden>
                <span className="text-[7px] font-black tracking-[0.35em] text-cyan-300/70 pl-1">TENZA</span>
              </span>
            )}
            <span className="flex items-center gap-1.5" title={`${online ? t('phone_online', lang) : t('phone_offline', lang)} · ${t('phone_battery', lang, { pct: bat.pct })}`}>
              <SignalGlyph online={online} />
              <span className="text-[10px] font-mono" data-testid="phone-battery">{bat.pct}%</span>
              <BatteryGlyph {...bat} />
            </span>
          </div>

          {/* Screen: home or the app */}
          <div className="relative flex-1 min-h-0">
            {!api.route && (
              <PhoneHome lang={lang} settings={settings} setPhone={setPhone} badges={p.badges} available={p.available} onLaunch={p.onLaunch}
                onSearch={() => api.setOverlay('search')} toast={toast} />
            )}
            {!api.route && bat.pct > 0 && bat.pct < 100 && (
              <button onClick={canDock ? dock : undefined} disabled={!canDock} data-testid="phone-dock"
                className={`absolute right-2 top-2 z-10 flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold backdrop-blur ${bat.low ? 'bg-rose-500/80 text-white' : 'bg-black/55 text-white/85'} disabled:opacity-70`}
                title={t(dockBlock === 'moving' ? 'phone_dock_moving' : dockBlock === 'far' ? 'phone_dock_far' : 'phone_dock', lang)}>
                <BatteryCharging className="w-3.5 h-3.5" />{t(dockBlock === 'moving' ? 'phone_dock_moving_short' : dockBlock === 'far' ? 'phone_dock_far_short' : 'phone_dock', lang)}
              </button>
            )}
            {bat.pct <= 0 && (
              <div className="absolute inset-0 z-40 bg-black flex flex-col items-center justify-center gap-3 p-6 text-center" data-testid="phone-dead">
                <BatteryWarning className="w-12 h-12 text-rose-400" />
                <div className="text-[15px] font-black text-white">{t('phone_dead_title', lang)}</div>
                <div className="text-[12px] text-white/65">{t(dockBlock === 'moving' ? 'phone_dead_moving' : dockBlock === 'far' ? 'phone_dead_far' : 'phone_dead_text', lang)}</div>
                {canDock && (
                  <button onClick={dock} className="mt-1 min-h-11 px-4 rounded-xl bg-amber-400 text-slate-950 text-[13px] font-black flex items-center gap-1.5" data-testid="phone-dock-dead">
                    <BatteryCharging className="w-4 h-4" />{t('phone_dock', lang)}
                  </button>
                )}
              </div>
            )}
            {api.route && ctx && (
              <PhoneContext.Provider value={ctx}>
                <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm" data-testid={`phone-app-${api.route.app}`}>
                  {api.route.app === 'tenza' && <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center"><img src={TENZA_LOGO} alt="" className="w-16 h-16 rounded-2xl animate-pulse" /></div>}><TenzaApp /></Suspense>}
                  {api.route.app === 'settings' && <SettingsApp />}
                  {api.route.app === 'profile' && <ProfileApp />}
                  {api.route.app === 'station' && <PitStopApp />}
                  {api.route.app === 'codes' && <CodesApp />}
                  {api.route.app === 'feedback' && <FeedbackApp />}
                  {api.route.app === 'admin' && <AdminApp />}
                  {api.route.app === 'clock' && <ClockApp />}
                  {api.route.app === 'weather' && <WeatherApp />}
                  {api.route.app === 'charging' && <VoltMapApp />}
                  {api.route.app === 'home' && <HoverHomeApp />}
                </div>
              </PhoneContext.Provider>
            )}
            {api.overlay === 'search' && <SearchPanel lang={lang} available={p.available} onLaunch={p.onLaunch} onClose={() => api.setOverlay('none')} />}
            {api.overlay === 'recents' && <RecentsPanel lang={lang} recents={api.recents} onLaunch={p.onLaunch} onClose={() => api.setOverlay('none')} />}
            {(api.overlay === 'control' || api.overlay === 'notifs') && (
              <ControlCenter gs={gs} lang={lang} settings={settings} setPhone={setPhone} act={p.act} horn={p.horn} tab={ccTab} setTab={setCcTab}
                notifs={p.notifs} clearNotifs={p.clearNotifs} onClose={() => api.setOverlay('none')} />
            )}
            {banner && !locked && (
              <button onClick={() => { setBanner(null); setCcTab('notifs'); api.setOverlay('control'); }} data-testid="phone-banner"
                className="absolute z-30 top-1 left-2 right-2 rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/15 px-3 py-2 text-left flex items-center gap-2 tz-banner shadow-lg">
                <img src={TENZA_LOGO} alt="" className="w-7 h-7 rounded-lg shrink-0" />
                <span className="text-[12px] leading-snug text-white line-clamp-2">{banner.text}</span>
              </button>
            )}
            {toastText && <div className="absolute z-30 bottom-3 left-4 right-4 rounded-xl bg-black/85 border border-white/15 px-3 py-2 text-[12px] text-white text-center tz-fade" role="status">{toastText}</div>}
          </div>

          {/* Navigation bar (a swipe down on it puts the phone away) */}
          <div className="shrink-0 h-11 px-6 flex items-center justify-around text-white/85 bg-black/35 backdrop-blur-md touch-none" data-testid="phone-nav"
            onPointerDown={(e) => { navSwipe.current = { y: e.clientY, id: e.pointerId }; }}
            onPointerUp={(e) => {
              const s = navSwipe.current;
              navSwipe.current = null;
              if (s && s.id === e.pointerId && e.clientY - s.y > 30) p.onClose();
            }}>
            <button onClick={() => api.back()} aria-label={t('phone_back', lang)} data-testid="phone-back" className="w-12 h-10 rounded-xl flex items-center justify-center"><ChevronLeft className="w-5 h-5" /></button>
            <button aria-label={t('phone_home', lang)} data-testid="phone-home-btn" className="relative w-12 h-10 rounded-xl flex items-center justify-center" style={{ WebkitTouchCallout: 'none' }}
              onPointerDown={(e) => {
                if (!touch || e.pointerType === 'mouse') return;
                stopHomeHold();
                const h = { timer: 0, fired: false };
                h.timer = window.setTimeout(() => {
                  h.fired = true;
                  setHomeHolding(false);
                  if (settings.vibrate) haptic(30);
                  p.onClose();
                }, HOME_HOLD_MS);
                homeHold.current = h;
                setHomeHolding(true);
              }}
              onPointerUp={stopHomeHold} onPointerLeave={stopHomeHold} onPointerCancel={stopHomeHold}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                // (the hold already put the phone away: no "home" after it)
                if (homeHold.current?.fired) {
                  homeHold.current = null;
                  return;
                }
                api.home();
              }}>
              <Circle className="w-4.5 h-4.5" />
              {homeHolding && (
                <svg className="absolute inset-0 m-auto w-9 h-9 -rotate-90 pointer-events-none" viewBox="0 0 36 36" aria-hidden data-testid="phone-home-hold">
                  <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15" fill="none" stroke="#67e8f9" strokeWidth="3" strokeLinecap="round" pathLength={100} strokeDasharray="100" className="tz-hold" />
                </svg>
              )}
            </button>
            <button onClick={() => api.setOverlay(api.overlay === 'recents' ? 'none' : 'recents')} aria-label={t('phone_recents', lang)} data-testid="phone-recents-btn" className="w-12 h-10 rounded-xl flex items-center justify-center"><Square className="w-4 h-4" /></button>
            {touch && (
              <button onClick={p.onClose} aria-label={t('phone_close', lang)} data-testid="phone-quit"
                className="h-9 px-3 rounded-full bg-rose-500/85 active:bg-rose-400 text-white text-[12px] font-bold flex items-center gap-1"><X className="w-4 h-4" />{t('phone_quit', lang)}</button>
            )}
          </div>
        </div>

        {/* Lock screen: the big time of the game for half a second (a tap opens at once) */}
        {locked && (
          <button className="absolute inset-0 z-40 flex flex-col items-center pt-[18%] text-white" onClick={() => setLocked(false)} data-testid="phone-lock" aria-label={t('phone_unlock', lang)}>
            <Wallpaper choice={settings.wallpaperLock} led={led} custom={custom} blur={settings.blur} dim={Math.max(settings.dim, 25)} animate={!lowPerf} />
            <span className="relative text-[11px] font-bold tracking-[0.3em] text-cyan-200/90">TENZA</span>
            <span className="relative text-6xl font-extralight tracking-tight mt-1 [text-shadow:0_2px_12px_rgba(0,0,0,0.6)]">{clock.replace(/ (AM|PM)$/, '')}</span>
            <span className="relative text-[13px] text-white/80 mt-1">{t('phone_day', lang, { n: gs.currentInGameDay || 1 })}</span>
            <span className="relative mt-auto mb-8 text-[11px] text-white/60">{t('phone_unlock', lang)}</span>
          </button>
        )}
        {/* A light reflection on the glass */}
        {framed && <span className="pointer-events-none absolute inset-0 z-50 bg-[linear-gradient(115deg,rgba(255,255,255,0.09)_0%,rgba(255,255,255,0)_32%)]" aria-hidden />}
      </div>
    </div>
  );
};
