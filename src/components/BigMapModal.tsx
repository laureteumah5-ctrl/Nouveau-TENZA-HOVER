// NaviCity: the map of the whole world and its destinations. The panel: a
// search (places, streets, addresses), the categories, the nearest place of
// each, the home, the favourites, the last destinations; the route on top
// once there is one (its length, its time, whether the battery is enough).
// The map: pan (drag), zoom (wheel, two fingers, buttons), a click goes to
// the place under it, or to that very point. The waypoint set here is the
// GPS's and the autopilot's.
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BatteryWarning, Expand, Layers, LocateFixed, Map as MapIcon, Route, Search, Star, X, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import type { GameState } from '../types';
import { MAP_MIN_PPM, mapCenter, drawMap, fitCityPpm, fitWorldPpm, screenToWorld } from './map/mapRenderer';
import { isInCityArea } from '../data/world';
import { telemetryStore } from '../systems/telemetry';
import { getEngine } from '../systems/engineBridge';
import { NPCS_LIST } from '../data/npcs';
import { metroStreet } from '../data/metro';
import { placesOf, PLACE_KINDS, PLACE_STYLE, homePlace, nearestPlace, placesNear, searchPlaces, streetAt, zoneOf, type Place, type PlaceKind } from '../data/places';
import { YDE } from '../data/yaounde';
import { DKR_PLATEAU } from '../data/dakar';
import { worldAt, type WorldId } from '../data/worlds';
import { homeDoorstep, ownedHome } from '../systems/HoverHome';
import { addRecent, isFav, loadNav, routeLeft, samePlace, saveNav, toggleFav, type NavMemory, type SavedPlace } from '../systems/navPlaces';
import { getEffectiveStats } from '../utils/stats';
import { mp } from '../multiplayer/service';
import { t } from '../utils/i18n';
import { isTouchDevice } from '../utils/device';
import { fmtDist, fmtMoney } from '../utils/units';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';
import { fmtDuration, fmtMeters, useLivePos } from './phone/hooks';

interface Props {
  gameState: GameState;
  onClose: () => void;
  onSetPinnedWaypoint: (wp: { x: number; z: number; name?: string } | null) => void;
  onTeleport: (pos: { x: number; z: number }) => void;
  /** Opened from the phone centred on a place (the board), closer in. */
  focus?: { x: number; z: number };
}

const MAX_PPM = 6;
const clampPpm = (p: number) => Math.max(MAP_MIN_PPM, Math.min(MAX_PPM, p));
/** The kinds whose nearest place is on the first page. */
const QUICK: PlaceKind[] = ['metro', 'charge', 'gas', 'store', 'wash', 'police', 'health'];
const LAYERS = ['orbs', 'traffic', 'npcs', 'chargers'] as const;
type Item = Omit<Place, 'kind' | 'id'> & { id?: string; kind: string };
const styleOf = (kind: string) => PLACE_STYLE[kind as keyof typeof PLACE_STYLE] ?? PLACE_STYLE.pin;

const KindIcon: React.FC<{ kind: string; size?: number }> = ({ kind, size = 36 }) => {
  const st = styleOf(kind);
  return (
    <span className="shrink-0 rounded-full flex items-center justify-center" style={{ width: size, height: size, background: st.color, fontSize: size * 0.48 }} aria-hidden>{st.icon}</span>
  );
};

export const BigMapModal: React.FC<Props> = ({ gameState, onClose, onSetPinnedWaypoint, onTeleport, focus }) => {
  const lang = gameState.language || 'fr';
  const user = gameState.currentUserAccount ?? null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // (the map is that of the world the rider is in)
  const [world] = useState<WorldId>(() => { const at = focus ?? telemetryStore.get(); return worldAt(at.x, at.z); });
  const places = useMemo(() => { const c = mapCenter(world); return placesOf(c.x, c.z); }, [world]);
  const [center, setCenter] = useState(() => (focus ? { x: focus.x, z: focus.z } : world === 'yaounde' ? { x: YDE.x, z: YDE.z } : world === 'dakar' ? { ...DKR_PLATEAU } : { x: 0, z: 0 }));
  const [ppm, setPpm] = useState(() => (focus ? 2.5 : fitWorldPpm(Math.max(300, window.innerWidth - 360), window.innerHeight * 0.9, world)));
  const [layers, setLayers] = useState({ orbs: true, traffic: false, npcs: true, chargers: true });
  const [layersOpen, setLayersOpen] = useState(false);
  const [kind, setKind] = useState<PlaceKind | null>(null);
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim());
  const [nav, setNav] = useState<NavMemory>(() => loadNav(user));
  const pos = useLivePos(1000);
  const wp = gameState.pinnedWaypoint ?? null;

  const pins = useMemo(() => (kind ? places.filter((p) => p.kind === kind && !p.post).map((p) => ({ ...(p.at ?? { x: p.x, z: p.z }), name: p.name, ...PLACE_STYLE[kind] })) : []), [kind, places]);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const view = useRef({ center, ppm, layers, pins, kind });
  view.current = { center, ppm, layers, pins, kind };

  const remember = (f: (m: NavMemory) => NavMemory) => setNav((m) => {
    const n = f(m);
    saveNav(user, n);
    return n;
  });

  // ---- The view -------------------------------------------------------------------------------
  const size = () => ({ w: wrapRef.current?.clientWidth || 600, h: wrapRef.current?.clientHeight || 400 });
  const fitCity = () => {
    const { w, h } = size();
    setCenter(world === 'yaounde' ? { x: YDE.x, z: YDE.z } : world === 'dakar' ? { ...DKR_PLATEAU } : { x: 0, z: 0 });
    setPpm(world !== 'tenza' ? Math.min(w, h) / 3200 : fitCityPpm(w, h));
  };
  const fitWorld = () => {
    const { w, h } = size();
    setCenter(mapCenter(world));
    setPpm(fitWorldPpm(w, h, world));
  };
  /** Everything of `pts` in sight, with room round it. */
  const fitPoints = (pts: { x: number; z: number }[], max = 2.2) => {
    if (!pts.length) return;
    const { w, h } = size();
    const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    setCenter({ x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
    setPpm(clampPpm(Math.min(max, (w - 110) / Math.max(1, x1 - x0), (h - 110) / Math.max(1, z1 - z0))));
  };
  useEffect(() => {
    // Opens on the route if there is one, else on the city when the rider is in it, else on the whole world
    if (focus) return;
    const at = telemetryStore.get();
    if (wp) fitPoints([at, wp, ...(gameState.autopilotRoute || []).slice(gameState.autopilotRouteIndex || 0)]);
    else if (world !== 'tenza') { setCenter({ x: at.x, z: at.z }); setPpm(0.5); }
    else if (isInCityArea(at.x, at.z)) fitCity();
    else fitWorld();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let raf = 0;
    let dyn = getEngine()?.getMapDynamics() ?? { orbs: [], vehicles: [], police: [], time: 0 };
    let lastDyn = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const c = canvasRef.current, wrap = wrapRef.current;
      if (!c || !wrap) return;
      const w = wrap.clientWidth, h = wrap.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      if (now - lastDyn > 500) {
        lastDyn = now;
        dyn = getEngine()?.getMapDynamics() ?? dyn;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tel = telemetryStore.get();
      const s = stateRef.current;
      const v = view.current;
      drawMap(ctx, w, h, v.center.x, v.center.z, v.ppm, {
        player: { x: tel.x, z: tel.z, heading: tel.heading },
        board: tel.mounted ? null : { x: tel.boardX, z: tel.boardZ },
        waypoint: s.pinnedWaypoint,
        route: s.pinnedWaypoint ? (s.autopilotRoute || []).slice(s.autopilotRouteIndex || 0) : [],
        orbs: v.layers.orbs ? dyn.orbs : [],
        vehicles: v.layers.traffic ? dyn.vehicles : [],
        police: dyn.police,
        npcs: v.layers.npcs ? NPCS_LIST.map((n) => ({ x: n.position.x, z: n.position.z, color: n.avatarColor, name: n.name })) : [],
        players: mp.remoteRides(performance.now()).map((r) => ({ ...metroStreet(r.pose.x, r.pose.z), heading: r.pose.h, color: r.color, name: r.name, friend: r.friend, stars: r.p.wl ?? 0 })),
        curbChargers: v.layers.chargers,
        pins: v.pins,
        pinKind: v.kind,
        labels: true,
        time: dyn.time + Math.min(0.6, (now - lastDyn) / 1000),
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  // ---- Going somewhere ------------------------------------------------------------------------
  const go = (p: Item, show = true) => {
    onSetPinnedWaypoint({ x: p.x, z: p.z, name: p.name });
    remember((m) => addRecent(m, { x: p.x, z: p.z, name: p.name, kind: p.kind }));
    if (show) fitPoints([telemetryStore.get(), p]);
    listRef.current?.scrollTo({ top: 0 });
  };
  /** A click: the place whose badge is under it, else that very point (named after its street). */
  const goAt = (sx: number, sy: number) => {
    const { w, h } = size();
    const p = screenToWorld(sx, sy, w, h, center.x, center.z, ppm);
    let best: Place | null = null, bd = 18 / ppm;
    for (const pl of places) {
      if (pl.post && (ppm < 0.8 || !layers.chargers)) continue;
      if (kind && pl.kind !== kind && ppm < 0.25) continue;
      const m = pl.at ?? pl, d = Math.hypot(m.x - p.x, m.z - p.z);
      if (d < bd) {
        bd = d;
        best = pl;
      }
    }
    if (best) return go(best, false);
    const x = Math.round(p.x), z = Math.round(p.z);
    go({ x, z, name: streetAt(x, z) ?? `GPS (${x}, ${z})`, kind: 'pin' }, false);
  };

  // Mouse and fingers: one drags, two zoom, a still press is a click
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; sx: number; sy: number } | null>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** Zoom by `f` with the point (sx, sy) of the map kept in place. */
  const zoomAt = (f: number, sx?: number, sy?: number) => {
    const { w, h } = size();
    const ox = (sx ?? w / 2) - w / 2, oy = (sy ?? h / 2) - h / 2;
    const v = view.current, next = clampPpm(v.ppm * f);
    const c = { x: v.center.x + ox / v.ppm - ox / next, z: v.center.z + oy / v.ppm - oy / next };
    view.current = { ...v, center: c, ppm: next };
    setCenter(c);
    setPpm(next);
  };
  const panBy = (dx: number, dy: number) => {
    const v = view.current, c = { x: v.center.x - dx / v.ppm, z: v.center.z - dy / v.ppm };
    view.current = { ...v, center: c };
    setCenter(c);
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = at(e);
    ptrs.current.set(e.pointerId, p);
    gesture.current = { moved: ptrs.current.size > 1, sx: p.x, sy: p.y };
    setLayersOpen(false);
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const old = ptrs.current.get(e.pointerId), g = gesture.current;
    if (!old || !g) return;
    const p = at(e);
    if (ptrs.current.size === 1) {
      if (!g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) < 6) return;
      g.moved = true;
      panBy(p.x - old.x, p.y - old.y);
    } else {
      const other = [...ptrs.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(old.x - other.x, old.y - other.y), d1 = Math.hypot(p.x - other.x, p.y - other.y);
      panBy((p.x - old.x) / 2, (p.y - old.y) / 2);
      if (d0 > 8 && d1 > 8) zoomAt(d1 / d0, (p.x + other.x) / 2, (p.y + other.y) / 2);
    }
    ptrs.current.set(e.pointerId, p);
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    if (!ptrs.current.delete(e.pointerId) || ptrs.current.size) return;
    gesture.current = null;
    if (g && !g.moved && e.type === 'pointerup') goAt(g.sx, g.sy);
  };

  // ---- The lists ------------------------------------------------------------------------------
  const kindWords = useMemo(() => Object.fromEntries(PLACE_KINDS.map((k) => [k, t(`nav_k_${k}`, lang)])), [lang]);
  // (sorted again every 10 m, not at every step)
  const rx = Math.round(pos.x / 10) * 10, rz = Math.round(pos.z / 10) * 10;
  const found = useMemo(() => (q ? searchPlaces(q, rx, rz, kindWords) : []), [q, rx, rz, kindWords]);
  const ofKind = useMemo(() => {
    if (!kind) return [];
    const l = placesNear(rx, rz, kind);
    // the stations, and the posts near the rider
    const posts = l.filter((p) => p.post).slice(0, 8);
    return l.filter((p) => !p.post || posts.includes(p));
  }, [kind, rx, rz]);
  const nearest = useMemo(() => QUICK.map((k) => nearestPlace(rx, rz, k)).filter((p): p is Place => Boolean(p)), [rx, rz]);
  const home = ownedHome(gameState);
  const mine: Item[] = [
    ...(home ? [{ ...homePlace(home, homeDoorstep(home).x, homeDoorstep(home).z), name: t('nav_my_home', lang), note: home.address }] : []),
    ...(pos.mounted ? [] : [{ x: pos.boardX, z: pos.boardZ, name: t('nav_my_board', lang), kind: 'store' }]),
    ...nav.favs,
  ].filter((p) => worldAt(p.x, p.z) === world);

  const left = useMemo(() => {
    if (!wp) return null;
    const r = (gameState.autopilotRoute || []).slice(gameState.autopilotRouteIndex || 0);
    return r.length ? routeLeft(r, pos.x, pos.z, getEffectiveStats(gameState).totalMaxSpeed) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wp?.x, wp?.z, gameState.autopilotRoute, gameState.autopilotRouteIndex, Math.round(pos.x / 5), Math.round(pos.z / 5)]);
  const wpPlace: SavedPlace | null = wp && {
    x: wp.x, z: wp.z, name: wp.name || 'GPS',
    kind: [...nav.recent, ...nav.favs].find((r) => samePlace(r, wp))?.kind ?? places.find((p) => samePlace(p, wp))?.kind ?? 'pin',
  };

  const star = (p: SavedPlace) => {
    const on = isFav(nav, p);
    return (
      <button onClick={() => remember((m) => toggleFav(m, p))} aria-pressed={on} aria-label={t(on ? 'nav_fav_remove' : 'nav_fav_add', lang)} title={t(on ? 'nav_fav_remove' : 'nav_fav_add', lang)}
        className={`shrink-0 w-10 h-10 rounded-xl flex items-center justify-center hover:bg-white/10 ${on ? 'text-amber-300' : 'text-white/35 hover:text-white/70'}`}>
        <Star className="w-4 h-4" fill={on ? 'currentColor' : 'none'} />
      </button>
    );
  };
  const row = (p: Item, i: number) => {
    const st = p.kind === 'street' || p.kind === 'home' ? null : streetAt(p.x, p.z);
    const sub = [p.note, p.kw ? `${p.kw} kW` : null, st, t(`nav_z_${zoneOf(p)}`, lang)].filter((v, k, l) => v && !p.name.includes(v) && l.indexOf(v) === k).join(' · ');
    const on = wp && samePlace(wp, p);
    return (
      <div key={`${p.id ?? p.name}-${i}`} className={`flex items-center rounded-2xl ${on ? 'bg-emerald-400/12' : 'hover:bg-white/[0.06]'}`}>
        <button onClick={() => go(p)} data-testid={p.id ? `nav-${p.id}` : undefined} className="flex-1 min-w-0 flex items-center gap-3 text-left px-2 py-2 min-h-13 rounded-2xl">
          <KindIcon kind={p.kind} />
          <span className="flex-1 min-w-0">
            <span className="text-[13px] leading-tight font-semibold text-white line-clamp-2">{p.name}</span>
            <span className="block text-[11.5px] text-white/55 truncate">{sub}</span>
          </span>
          <span className="shrink-0 text-[12px] text-white/70 tabular-nums">{fmtMeters(Math.hypot(p.x - pos.x, p.z - pos.z))}</span>
        </button>
        {star({ x: p.x, z: p.z, name: p.note && p.kind === 'home' ? p.note : p.name, kind: p.kind })}
      </div>
    );
  };
  const section = (title: string, list: Item[], testId?: string) => list.length > 0 && (
    <section data-testid={testId}>
      <h3 className="px-2 pb-1 text-[12px] font-semibold text-white/55">{title}</h3>
      {list.map(row)}
    </section>
  );
  const mapBtn = (label: string, icon: React.ReactNode, fn: () => void, on = false) => (
    <button key={label} onClick={fn} aria-label={label} title={label}
      className={`w-10 h-10 coarse:w-11 coarse:h-11 flex items-center justify-center hover:bg-white/10 ${on ? 'text-emerald-300' : 'text-white/85'}`}>{icon}</button>
  );
  const pickKind = (k: PlaceKind) => {
    setQuery('');
    setKind(k);
    // its places in sight: those of the rider's side of the world, else all of them
    const near = placesNear(pos.x, pos.z, k, false);
    fitPoints([pos, ...near.slice(0, Math.max(1, Math.min(4, near.length)))], 1.4);
  };
  const lowRange = left && Number.isFinite(pos.rangeKm) && pos.rangeKm > 0 && pos.rangeKm < 9000 && left.m / 1000 > pos.rangeKm;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 narrow:p-0 short:p-0" data-testid="navicity">
      <div className="w-full max-w-7xl h-[94dvh] narrow:h-dvh short:h-dvh flex flex-col-reverse md:flex-row short:flex-row bg-[#0a0f16] border border-white/12 rounded-3xl overflow-hidden narrow:rounded-none narrow:border-0 short:max-w-none short:rounded-none short:border-0">

        {/* ---- The panel ---- */}
        <div className="flex flex-col min-h-0 h-[56%] w-full md:h-full md:w-[23rem] short:h-full short:w-[19rem] shrink-0 border-t md:border-t-0 md:border-r short:border-t-0 short:border-r border-white/10">
          <div className="p-3 pb-2 space-y-2.5 short:space-y-2">
            <div className="flex items-center justify-between gap-2 narrow:hidden short:hidden">
              <h2 className="text-lg font-bold text-white flex items-center gap-2"><AppIcon id="map" size={30} />{appName('map')}</h2>
              <button onClick={onClose} aria-label={t('close', lang)} className="w-10 h-10 rounded-xl hover:bg-white/10 text-white/80 flex items-center justify-center"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-3 rounded-2xl bg-white/[0.08] border border-white/10 focus-within:border-emerald-300/70">
                <Search className="w-4 h-4 text-white/55 shrink-0" aria-hidden />
                <input
                  value={query} onChange={(e) => { setQuery(e.target.value); setKind(null); }} placeholder={t('nav_search', lang)} aria-label={t('nav_search', lang)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) { const r = searchPlaces(query, rx, rz, kindWords, 1)[0]; if (r) go(r); e.currentTarget.blur(); } }}
                  enterKeyHint="go" autoComplete="off" spellCheck={false} data-testid="nav-search" className="flex-1 min-w-0 bg-transparent outline-none text-base md:text-sm text-white placeholder:text-white/50"
                />
                {query && <button onClick={() => setQuery('')} aria-label={t('nav_search_clear', lang)} className="w-8 h-8 -mr-1.5 rounded-lg text-white/60 hover:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>}
              </label>
              <button onClick={onClose} aria-label={t('close', lang)} className="hidden narrow:flex short:flex w-11 h-11 rounded-2xl bg-white/[0.08] text-white/85 items-center justify-center shrink-0"><X className="w-5 h-5" /></button>
            </div>
          </div>

          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 pb-3 space-y-3">
            {wp && wpPlace && (
              <div className="rounded-2xl bg-emerald-400/10 border border-emerald-300/30 p-2.5 space-y-2" data-testid="nav-route">
                <div className="flex items-center gap-3">
                  <KindIcon kind={wpPlace.kind} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-bold text-white truncate">{wpPlace.name}</div>
                    <div className="text-[13px] text-emerald-200 tabular-nums">
                      {left ? `${fmtMeters(left.m)} · ${t('nav_eta', lang, { time: fmtDuration(Math.max(60, left.s)) })}` : fmtMeters(Math.hypot(wp.x - pos.x, wp.z - pos.z))}
                    </div>
                  </div>
                  {star(wpPlace)}
                </div>
                {!left && <p className="text-[12px] text-white/65">{t('nav_no_route', lang)}</p>}
                {lowRange && <p className="text-[12px] text-amber-200 flex gap-1.5"><BatteryWarning className="w-4 h-4 shrink-0" />{t('nav_low_range', lang, { range: fmtDist(pos.rangeKm) })}</p>}
                <div className="grid grid-cols-2 gap-1.5 text-[12.5px] font-semibold text-white">
                  <button onClick={() => fitPoints([pos, wp, ...(gameState.autopilotRoute || []).slice(gameState.autopilotRouteIndex || 0)])} className="min-h-10 px-2 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center gap-1.5"><Route className="w-4 h-4 shrink-0" />{t('nav_show_route', lang)}</button>
                  <button onClick={() => onSetPinnedWaypoint(null)} data-testid="nav-stop" className="min-h-10 px-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 flex items-center justify-center gap-1.5"><X className="w-4 h-4 shrink-0" />{t('nav_stop', lang)}</button>
                  <button onClick={() => onTeleport(wp)} data-testid="nav-teleport" className="col-span-2 min-h-10 px-2 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center gap-1.5"><Zap className="w-4 h-4 shrink-0 text-violet-300" />{t('teleport', lang)} · {fmtMoney(50, { cents: false })}</button>
                </div>
                <p className="text-[11.5px] text-white/55">{t('map_autopilot_hint', lang)}</p>
              </div>
            )}

            {q ? (
              found.length ? section(t('nav_results', lang), found, 'nav-results') : <p className="px-2 py-6 text-center text-[13px] text-white/60">{t('nav_none', lang, { q })}</p>
            ) : kind ? (
              <section data-testid="nav-kind">
                <button onClick={() => setKind(null)} className="mb-1 min-h-10 px-2 flex items-center gap-2 text-[14px] font-bold text-white" aria-label={t('nav_back', lang)}>
                  <ArrowLeft className="w-4 h-4" />{t(`nav_k_${kind}`, lang)}
                </button>
                {ofKind.map(row)}
              </section>
            ) : (
              <>
                {!wp && <p className="px-2 text-[12.5px] text-white/60">{t('nav_hint', lang)}</p>}
                <div className="grid grid-cols-5 gap-x-1 gap-y-2" data-testid="nav-kinds">
                  {PLACE_KINDS.filter((k) => world === 'tenza' || places.some((p) => p.kind === k)).map((k) => (
                    <button key={k} onClick={() => pickKind(k)} data-testid={`nav-kind-${k}`} className="min-w-0 flex flex-col items-center gap-1 py-1.5 rounded-xl hover:bg-white/[0.07]">
                      <KindIcon kind={k} size={38} />
                      <span className="w-full text-center text-[11px] leading-tight text-white/80 truncate">{t(`nav_k_${k}`, lang)}</span>
                    </button>
                  ))}
                </div>
                {section(t('nav_mine', lang), mine, 'nav-mine')}
                {section(t('nav_near', lang), nearest, 'nav-near')}
                {section(t('nav_recent', lang), nav.recent.filter((p) => worldAt(p.x, p.z) === world), 'nav-recent')}
              </>
            )}
          </div>
        </div>

        {/* ---- The map ---- */}
        <div ref={wrapRef} className="relative flex-1 min-h-0 min-w-0">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
            data-testid="nav-map"
            onWheel={(e) => { const p = at(e); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y); }}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          />
          <div className="absolute top-3 right-3 flex flex-col short:flex-row narrow:flex-row rounded-2xl overflow-hidden bg-[#0a0f16]/90 border border-white/12">
            {mapBtn(t('nav_zoom_in', lang), <ZoomIn className="w-4.5 h-4.5" />, () => zoomAt(1.4))}
            {mapBtn(t('nav_zoom_out', lang), <ZoomOut className="w-4.5 h-4.5" />, () => zoomAt(1 / 1.4))}
            {mapBtn(t('nav_locate', lang), <LocateFixed className="w-4.5 h-4.5" />, () => { setCenter({ x: pos.x, z: pos.z }); setPpm((p) => Math.max(p, 1.4)); })}
            {mapBtn(t('nav_view_city', lang), <MapIcon className="w-4.5 h-4.5" />, fitCity)}
            {mapBtn(t('nav_view_world', lang), <Expand className="w-4.5 h-4.5" />, fitWorld)}
            {mapBtn(t('nav_layers', lang), <Layers className="w-4.5 h-4.5" />, () => setLayersOpen((o) => !o), layersOpen)}
          </div>
          {layersOpen && (
            <div className="absolute top-3 right-16 narrow:top-17 narrow:right-3 short:top-17 short:right-3 w-64 max-h-[calc(100%-5.5rem)] overflow-y-auto rounded-2xl bg-[#0a0f16]/95 border border-white/12 p-3 space-y-2 text-[12px] text-white/75">
              {LAYERS.map((k) => (
                <label key={k} className="flex items-center justify-between min-h-9 text-[13px] text-white cursor-pointer">
                  {t(`layer_${k}`, lang)}
                  <input type="checkbox" checked={layers[k]} onChange={() => setLayers((l) => ({ ...l, [k]: !l[k] }))} className="w-4.5 h-4.5 accent-emerald-400" />
                </label>
              ))}
              <div className="pt-2 border-t border-white/10 space-y-1">
                <div>🟩 {t('legend_city_station', lang)} · 🟧 {t('legend_highway_station', lang)}</div>
                <div><span className="text-cyan-300">⚡</span> {t('legend_curb_charger', lang)}</div>
                <div><span className="text-emerald-400">●</span><span className="text-red-400">●</span> {t('legend_roads', lang)}</div>
                <div><span className="text-cyan-300">●</span> {t('layer_orbs', lang)} · <span className="text-violet-300">▢</span> {t('legend_board', lang)} · <span className="text-pink-400">▬</span> {t('legend_route', lang)}</div>
              </div>
            </div>
          )}
          <div className="absolute bottom-3 left-3 narrow:hidden short:hidden text-[12px] text-white/75 bg-[#0a0f16]/80 rounded-lg px-2.5 py-1 pointer-events-none">{t(isTouchDevice() ? 'nav_help_touch' : 'nav_help', lang)}</div>
          {/* (the Loop's buildings: open data, to be credited) */}
          <div className="absolute bottom-3 right-3 text-[10px] text-white/60 bg-[#0a0f16]/80 rounded-md px-2 py-0.5 pointer-events-none">{world !== 'tenza' ? '© OpenStreetMap · Overture Maps · Copernicus Sentinel-2' : '© OpenStreetMap · Overture Maps'}</div>
        </div>
      </div>
    </div>
  );
};
