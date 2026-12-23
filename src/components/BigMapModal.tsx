// Big map: pan (drag), zoom (wheel / buttons), click to place a waypoint used
// by the GPS guidance and the autopilot, quick destinations, paid teleport.
import React, { useEffect, useRef, useState } from 'react';
import { X, LocateFixed, ZoomIn, ZoomOut, Trash2, Zap, MapPin, Navigation, Expand } from 'lucide-react';
import type { GameState } from '../types';
import { MAP_CENTER, MAP_MIN_PPM, drawMap, fitCityPpm, fitWorldPpm, screenToWorld } from './map/mapRenderer';
import { isInCityArea } from '../data/world';
import { telemetryStore } from '../systems/telemetry';
import { getEngine } from '../systems/engineBridge';
import { CHARGING_STATIONS } from '../data/stations';
import { CURB_CHARGERS } from '../data/curbChargers';
import { DISTRICT_CHARGERS } from '../data/districtChargers';
import { NPCS_LIST } from '../data/npcs';
import { nearestStore, storeWaypoint } from '../data/store';
import { mp } from '../multiplayer/service';
import { t } from '../utils/i18n';
import { fmtMoney, metres } from '../utils/units';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';

interface Props {
  gameState: GameState;
  onClose: () => void;
  onSetPinnedWaypoint: (wp: { x: number; z: number; name?: string } | null) => void;
  onTeleport: (pos: { x: number; z: number }) => void;
  /** Opened from the phone centred on a place (the board), closer in. */
  focus?: { x: number; z: number };
}

export const BigMapModal: React.FC<Props> = ({ gameState, onClose, onSetPinnedWaypoint, onTeleport, focus }) => {
  const lang = gameState.language || 'fr';
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  // Opens on the city when the rider is in it, else on the whole world (city, highway, Les Érables); "locate" recentres on the rider.
  const [center, setCenter] = useState(() => (focus ? { x: focus.x, z: focus.z } : { x: 0, z: 0 }));
  const [ppm, setPpm] = useState(() => (focus ? 2.5 : fitWorldPpm(Math.max(300, window.innerWidth - 360), window.innerHeight * 0.9)));
  const [layers, setLayers] = useState({ orbs: true, traffic: false, npcs: true, chargers: true });
  const drag = useRef<{ x: number; y: number; cx: number; cz: number; moved: boolean } | null>(null);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const view = useRef({ center, ppm, layers });
  view.current = { center, ppm, layers };

  const fitAll = () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const at = stateRef.current.playerPosition;
    if (at && !isInCityArea(at.x, at.z)) {
      setCenter({ ...MAP_CENTER });
      setPpm(fitWorldPpm(wrap.clientWidth, wrap.clientHeight));
    } else {
      setCenter({ x: 0, z: 0 });
      setPpm(fitCityPpm(wrap.clientWidth, wrap.clientHeight));
    }
  };
  useEffect(() => {
    fitAll();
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
        players: mp.remoteRides(performance.now()).map((r) => ({ x: r.pose.x, z: r.pose.z, heading: r.pose.h, color: r.color, name: r.name, friend: r.friend, stars: r.p.wl ?? 0 })),
        curbChargers: v.layers.chargers,
        labels: true,
        time: dyn.time + Math.min(0.6, (now - lastDyn) / 1000),
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const toWorld = (e: React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return screenToWorld(e.clientX - r.left, e.clientY - r.top, r.width, r.height, center.x, center.z, ppm);
  };

  const zoomBy = (f: number) => setPpm((p) => Math.max(MAP_MIN_PPM, Math.min(6, p * f)));
  /** Wheel zoom keeps the point under the cursor in place. */
  const zoomAt = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const r = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - r.left - r.width / 2, sy = e.clientY - r.top - r.height / 2;
    const next = Math.max(MAP_MIN_PPM, Math.min(6, ppm * f));
    setCenter((c) => ({ x: c.x + sx / ppm - sx / next, z: c.z + sy / ppm - sy / next }));
    setPpm(next);
  };

  /** How far a place is from the rider (the stations are listed nearest first). */
  const fromMe = (p: { x: number; z: number }) => {
    const tel = telemetryStore.get();
    return Math.hypot(p.x - tel.x, p.z - tel.z);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 short:p-0 short:items-stretch">
      <div className="w-full max-w-6xl h-[92dvh] flex flex-col md:flex-row bg-[#060910] border border-cyan-400/25 rounded-3xl overflow-hidden short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        <div ref={wrapRef} className="relative flex-1 min-h-[300px]">
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full cursor-crosshair"
            onWheel={zoomAt}
            onMouseDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, cx: center.x, cz: center.z, moved: false }; }}
            onMouseMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const dx = e.clientX - d.x, dy = e.clientY - d.y;
              if (Math.hypot(dx, dy) > 4) d.moved = true;
              if (d.moved) setCenter({ x: d.cx - dx / ppm, z: d.cz - dy / ppm });
            }}
            onMouseUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (d && !d.moved) {
                const p = toWorld(e);
                onSetPinnedWaypoint({ x: Math.round(p.x), z: Math.round(p.z), name: `GPS (${Math.round(p.x)}, ${Math.round(p.z)})` });
              }
            }}
            onMouseLeave={() => { drag.current = null; }}
          />
          <div className="absolute top-3 left-3 flex gap-2">
            {[
              { icon: <ZoomIn className="w-4 h-4" />, fn: () => zoomBy(1.3) },
              { icon: <ZoomOut className="w-4 h-4" />, fn: () => zoomBy(1 / 1.3) },
              { icon: <LocateFixed className="w-4 h-4" />, fn: () => { const tel = telemetryStore.get(); setCenter({ x: tel.x, z: tel.z }); setPpm((p) => Math.max(p, 1.4)); } },
              { icon: <Expand className="w-4 h-4" />, fn: fitAll },
            ].map((b, i) => (
              <button key={i} onClick={b.fn} className="w-9 h-9 rounded-xl bg-black/70 border border-white/15 text-white/80 hover:text-cyan-300 flex items-center justify-center">{b.icon}</button>
            ))}
          </div>
          <div className="absolute bottom-3 left-3 text-[10px] font-mono text-white/50 bg-black/60 rounded-lg px-2 py-1">{t('map_help', lang)}</div>
        </div>

        <div className="w-full md:w-80 border-t md:border-t-0 md:border-l border-white/10 p-4 flex flex-col gap-3 overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white flex items-center gap-2"><AppIcon id="map" size={30} />{appName('map')}</h2>
            <button onClick={onClose} className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>
          </div>

          {gameState.pinnedWaypoint ? (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-400/40 p-3 text-xs space-y-2">
              <div className="font-bold text-amber-200 flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{gameState.pinnedWaypoint.name}</div>
              <div className="text-white/50 font-mono">{t('nav_remaining', lang)} {metres(telemetryStore.get().navRemaining)}</div>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => onTeleport(gameState.pinnedWaypoint!)} className="py-2 rounded-lg bg-violet-500/20 border border-violet-400/50 text-violet-100 font-bold flex items-center justify-center gap-1">
                  <Zap className="w-3.5 h-3.5" /> {t('teleport', lang)} {fmtMoney(50, { cents: false })}
                </button>
                <button onClick={() => onSetPinnedWaypoint(null)} className="py-2 rounded-lg bg-white/5 border border-white/10 text-white/70 flex items-center justify-center gap-1">
                  <Trash2 className="w-3.5 h-3.5" /> {t('clear_waypoint', lang)}
                </button>
              </div>
              <p className="text-[10px] text-white/40">{t('map_autopilot_hint', lang)}</p>
            </div>
          ) : (
            <p className="text-xs text-white/45">{t('map_no_waypoint', lang)}</p>
          )}

          {(() => {
            // « Aller au TENZA Store »: the nearest store, before its entrance
            const tel = telemetryStore.get();
            const { store, dist } = nearestStore(tel.x, tel.z);
            const wp = storeWaypoint(store);
            return (
              <button onClick={() => { onSetPinnedWaypoint(wp); setCenter({ x: store.x, z: store.z }); setPpm((p) => Math.max(p, 1.6)); }} data-testid="map-go-store"
                className="w-full text-left p-3 rounded-2xl bg-cyan-400/10 border border-cyan-300/40 hover:bg-cyan-400/15 flex items-center gap-3">
                <AppIcon id="tenza" size={34} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[12.5px] font-bold text-cyan-100">{t('st_go', lang)}</span>
                  <span className="block text-[11px] text-white/55 truncate">{store.name} · {metres(dist)}</span>
                </span>
                <Navigation className="w-4 h-4 text-cyan-300" />
              </button>
            );
          })()}

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(['orbs', 'traffic', 'npcs', 'chargers'] as const).map((k) => (
              <button key={k} onClick={() => setLayers((l) => ({ ...l, [k]: !l[k] }))} className={`px-2.5 py-1 rounded-lg border ${layers[k] ? 'bg-cyan-400/15 border-cyan-400/60 text-cyan-100' : 'bg-white/5 border-white/10 text-white/50'}`}>
                {t(`layer_${k}`, lang)}
              </button>
            ))}
          </div>

          <div>
            <div className="text-xs font-bold text-white/60 uppercase tracking-wider mb-1.5">{t('nearest_chargers', lang)}</div>
            <div className="space-y-1">
              {(() => {
                const tel = telemetryStore.get();
                return [...CURB_CHARGERS, ...DISTRICT_CHARGERS].map((st) => ({ st, d: Math.hypot(st.x - tel.x, st.z - tel.z) }))
                  .sort((a, b) => a.d - b.d)
                  .slice(0, 4)
                  .map(({ st, d }) => (
                    <button
                      key={st.id}
                      onClick={() => { onSetPinnedWaypoint({ x: st.x, z: st.z, name: st.name }); setCenter({ x: st.x, z: st.z }); setPpm((p) => Math.max(p, 1.6)); }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/5 text-[11px] text-white/75 flex justify-between gap-2"
                    >
                      <span className="truncate"><span className={st.maxKw >= 150 ? 'text-emerald-300' : 'text-cyan-300'}>⚡</span> {st.name}</span>
                      <span className="font-mono text-white/35 shrink-0">{metres(d)} · {st.maxKw}kW</span>
                    </button>
                  ));
              })()}
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-white/60 uppercase tracking-wider mb-1.5">{t('stations', lang)}</div>
            <div className="space-y-1">
              {[...CHARGING_STATIONS].sort((a, b) => fromMe(a) - fromMe(b)).map((st) => (
                <button
                  key={st.id}
                  onClick={() => { onSetPinnedWaypoint({ x: st.x, z: st.z, name: st.name }); setCenter({ x: st.x, z: st.z }); }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/5 text-[11px] text-white/75 flex justify-between"
                >
                  <span className="truncate">{st.type === 'highway' ? '🟧' : '🟩'} {st.name}</span>
                  <span className="font-mono text-white/35">{st.maxKw}kW</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-white/60 uppercase tracking-wider mb-1.5">{t('characters', lang)}</div>
            <div className="space-y-1">
              {NPCS_LIST.map((n) => (
                <button
                  key={n.id}
                  onClick={() => { onSetPinnedWaypoint({ x: n.position.x, z: n.position.z, name: n.name }); setCenter({ x: n.position.x, z: n.position.z }); }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/5 text-[11px] text-white/75 flex items-center gap-2"
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: n.avatarColor }} /> {n.name} <span className="text-white/35">· {n.title}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="text-[10px] text-white/40 space-y-0.5 mt-auto">
            <div>🟩 {t('legend_city_station', lang)} · 🟧 {t('legend_highway_station', lang)}</div>
            <div><span className="text-cyan-300">⚡</span> {t('legend_curb_charger', lang)}</div>
            <div><span className="text-emerald-400">●</span><span className="text-red-400">●</span> {t('legend_roads', lang)}</div>
            <div><span className="text-cyan-300">●</span> {t('layer_orbs', lang)} · <span className="text-violet-300">▢</span> {t('legend_board', lang)} · <span className="text-pink-300">- -</span> {t('legend_route', lang)}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
