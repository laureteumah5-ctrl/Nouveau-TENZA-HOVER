// The TENZA app: the companion app of the board, like the app that comes
// with a connected electric scooter (the board big in 3D, the battery in large,
// round command buttons, speed modes, rides) in TENZA's own design. A
// one-second "connecting to your board…" screen, then five tabs at the bottom:
// Home (dashboard, riding, find the board) · Garage (my boards,
// customisation) · Trips (rides, statistics) · Workshop (upgrades,
// maintenance, charging) · Me (insurance, credit, profile, settings).
// Everything goes through the game's rules (GameRules, the shop's purchase):
// the app is never a cheaper or easier way to get something.
// It lays itself out from its size: the model on the left half when wide
// (phone sideways, tablet), on top (≈ 45 %) when upright; the tabs on the
// right side when the screen is short; a swipe sideways changes tab.
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Home, Route, User, Warehouse, Wrench } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { getHoverboard } from '../../../data/hoverboards';
import { usePhoneCtx } from '../PhoneContext';
import { TenzaGlyph } from '../AppIcon';
import { useBoxSize } from './parts';
import { HomeScreen } from './HomeScreen';
import { GarageScreen, CustomizeScreen, CompareScreen } from './GarageScreens';
import { TripsScreen, BoardStatsScreen } from './TripsScreens';
import { WorkshopScreen, UpgradesScreen, MaintenanceScreen, ChargeScreen } from './WorkshopScreens';
import { ShopScreen } from './ShopScreen';
import { MeScreen, DriveScreen, LocateScreen } from './OtherScreens';
import { RemoteScreen } from './RemoteScreen';
import { LessonScreen } from './LessonScreen';
import { IdCardScreen } from './IdCardScreen';

const BoardViewer = React.lazy(() => import('./BoardViewer'));

export type TenzaTab = 'home' | 'garage' | 'trips' | 'workshop' | 'me';
const TABS: { id: TenzaTab; icon: React.ReactNode; key: string }[] = [
  { id: 'home', icon: <Home className="w-5 h-5" />, key: 'tz_tab_home' },
  { id: 'garage', icon: <Warehouse className="w-5 h-5" />, key: 'tz_tab_garage' },
  { id: 'trips', icon: <Route className="w-5 h-5" />, key: 'tz_tab_trips' },
  { id: 'workshop', icon: <Wrench className="w-5 h-5" />, key: 'tz_tab_workshop' },
  { id: 'me', icon: <User className="w-5 h-5" />, key: 'tz_tab_me' },
];

/** Shared by the screens: the board shown in 3D (the garage carousel, the customisation preview). */
export interface ViewerControl {
  /** The board shown (the garage's carousel), the customisation tried on (preview before buying). */
  setShown: (id: number | null) => void;
  setPreview: (patch: Partial<NonNullable<import('../../../types').HoverboardCustomization>> | null) => void;
  shownId: number;
}

const TenzaApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang, route } = ctx;
  const rootRef = useRef<HTMLDivElement>(null);
  const box = useBoxSize(rootRef);
  const wide = box.w >= 560;
  const sideTabs = wide && box.h < 420;
  const tab = (route.path[0] as TenzaTab) || 'home';
  const sub = route.path[1];

  // A second of "connecting to your board…", then "connected" (only the look of it)
  const [splash, setSplash] = useState<'connecting' | 'connected' | null>('connecting');
  useEffect(() => {
    const a = setTimeout(() => setSplash('connected'), 900);
    const b = setTimeout(() => setSplash(null), 1300);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);

  // The 3D model: the equipped board, or the one picked in the garage; a customisation tried on
  const [shown, setShown] = useState<number | null>(null);
  const [preview, setPreview] = useState<Partial<NonNullable<typeof gs.customization>> | null>(null);
  const shownId = shown !== null && gs.ownedHoverboardIds.includes(shown) ? shown : gs.equippedHoverboardId;
  const baseCustom = gs.boardCustomizations?.[shownId] ?? (shownId === gs.equippedHoverboardId ? gs.customization : null);
  const custom = preview && shownId === gs.equippedHoverboardId ? { ...(baseCustom || gs.customization), ...preview } : baseCustom;
  useEffect(() => {
    if (tab !== 'garage') setShown(null);
    if (!(tab === 'garage' && sub === 'custom')) setPreview(null);
  }, [tab, sub]);
  const viewer: ViewerControl = { setShown, setPreview, shownId };

  // The model is shown on the dashboard and in the garage
  const modelOn = (tab === 'home' && !sub) || (tab === 'garage' && (!sub || sub === 'custom'));
  const led = custom?.customLedColor || getHoverboard(shownId).ledColor || '#22d3ee';

  // A swipe sideways on the content: the next / previous tab (touch)
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const goTab = (dir: -1 | 1) => {
    const i = TABS.findIndex((x) => x.id === tab);
    const next = TABS[Math.max(0, Math.min(TABS.length - 1, i + dir))];
    if (next.id !== tab) ctx.go([next.id]);
  };

  const screen = (() => {
    if (tab === 'home') return sub === 'drive' ? <DriveScreen /> : sub === 'locate' ? <LocateScreen /> : sub === 'remote' ? <RemoteScreen /> : <HomeScreen wide={wide} />;
    if (tab === 'garage') return sub === 'custom' ? <CustomizeScreen viewer={viewer} /> : sub === 'compare' ? <CompareScreen /> : <GarageScreen viewer={viewer} />;
    if (tab === 'trips') return sub === 'stats' ? <BoardStatsScreen /> : <TripsScreen />;
    if (tab === 'workshop') return sub === 'shop' ? <ShopScreen /> : sub === 'upgrades' ? <UpgradesScreen /> : sub === 'maintenance' ? <MaintenanceScreen /> : sub === 'charge' ? <ChargeScreen /> : <WorkshopScreen />;
    return sub === 'lesson' ? <LessonScreen /> : sub === 'card' ? <IdCardScreen /> : <MeScreen />;
  })();

  const tabBar = (
    <nav className={`shrink-0 flex ${sideTabs ? 'flex-col w-16 border-l' : 'h-14 border-t'} border-white/10 bg-slate-950/85 backdrop-blur-xl`} role="tablist" data-testid="tz-tabs">
      {TABS.map((x) => (
        <button key={x.id} role="tab" aria-selected={tab === x.id} data-testid={`tz-tab-${x.id}`} onClick={() => ctx.go([x.id])}
          className={`relative flex-1 min-h-11 flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-semibold ${tab === x.id ? 'text-cyan-300' : 'text-white/50'}`}>
          {tab === x.id && <span className={`absolute ${sideTabs ? 'left-0 top-2 bottom-2 w-0.5' : 'top-0 left-3 right-3 h-0.5'} bg-cyan-300 rounded-full shadow-[0_0_8px_#22d3ee]`} />}
          {x.icon}
          <span className="truncate max-w-full px-0.5">{t(x.key, lang)}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <div ref={rootRef} className="absolute inset-0 overflow-hidden bg-gradient-to-b from-slate-900 via-slate-950 to-black flex" data-testid="tenza-app">
      {/* Halo of the board's colour behind the model */}
      <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: `radial-gradient(ellipse 70% 40% at ${wide ? '25% 50%' : '50% 22%'}, ${led}40, transparent 70%)` }} aria-hidden />
      <div className={`relative flex-1 min-w-0 flex ${sideTabs ? 'flex-row' : 'flex-col'}`}>
        <div className={`relative flex-1 min-h-0 min-w-0 flex ${wide ? 'flex-row' : 'flex-col'}`}
          onPointerDown={(e) => { if (e.pointerType === 'touch') swipe.current = { x: e.clientX, y: e.clientY, t: performance.now() }; }}
          onPointerUp={(e) => {
            const s = swipe.current;
            swipe.current = null;
            if (!s) return;
            const dx = e.clientX - s.x, dy = e.clientY - s.y;
            if (Math.abs(dx) > 70 && Math.abs(dy) < 40 && performance.now() - s.t < 600 && !(e.target as HTMLElement).closest('[data-testid=board-viewer]')) goTab(dx < 0 ? 1 : -1);
          }}>
          {/* The board in 3D (kept while the app is open; hidden on the screens without it) */}
          <div className={`relative shrink-0 ${modelOn ? '' : 'hidden'} ${wide ? 'w-1/2 h-full' : tab === 'garage' ? 'h-[36%]' : 'h-[42%]'}`} data-testid="tz-model">
            <Suspense fallback={null}>
              <BoardViewer boardId={shownId} custom={custom} powered={gs.isBoardPowered !== false || shownId !== gs.equippedHoverboardId} headlights={Boolean(gs.isHeadlightOn) && shownId === gs.equippedHoverboardId}
                active={ctx.visible && modelOn && !splash} lowPerf={ctx.lowPerf || ctx.touch}
                onSwipe={tab === 'garage' && !sub && gs.ownedHoverboardIds.length > 1 ? (dir) => {
                  const ids = gs.ownedHoverboardIds;
                  const i = Math.max(0, ids.indexOf(shownId));
                  setShown(ids[(i + dir + ids.length) % ids.length]);
                } : undefined}
                className="absolute inset-0" />
            </Suspense>
          </div>
          <div className="relative flex-1 min-h-0 min-w-0">{screen}</div>
        </div>
        {tabBar}
      </div>
      {splash && (
        <div className="absolute inset-0 z-30 bg-slate-950 flex flex-col items-center justify-center gap-4 tz-fade" data-testid="tz-splash">
          <span className="w-20 h-20 rounded-[22px] overflow-hidden shadow-[0_0_30px_rgba(34,211,238,0.45)]"><TenzaGlyph className="w-full h-full" /></span>
          <span className="text-[13px] font-black tracking-[0.35em] text-cyan-100">TENZA</span>
          <span className={`text-[12px] ${splash === 'connected' ? 'text-emerald-300' : 'text-white/60 animate-pulse'}`}>
            {splash === 'connected' ? `● ${t('tz_connected', lang)}` : t('tz_connecting', lang)}
          </span>
        </div>
      )}
    </div>
  );
};

export default TenzaApp;
