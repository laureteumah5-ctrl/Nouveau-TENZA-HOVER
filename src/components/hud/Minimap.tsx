import { metroStreet } from '../../data/metro';
import React, { useEffect, useRef, useState } from 'react';
import { Compass, Maximize2, ZoomIn, ZoomOut, RotateCw } from 'lucide-react';
import type { GameState } from '../../types';
import { telemetryStore } from '../../systems/telemetry';
import { getEngine } from '../../systems/engineBridge';
import { drawMap, screenToWorld } from '../map/mapRenderer';
import { NPCS_LIST } from '../../data/npcs';
import { mp } from '../../multiplayer/service';
import { t } from '../../utils/i18n';

interface Props {
  gameState: GameState;
  onSetWaypoint: (wp: { x: number; z: number; name?: string }) => void;
  onOpenMap: () => void;
}

const SIZE = 176;

export const Minimap: React.FC<Props> = ({ gameState, onSetWaypoint, onOpenMap }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(0.9);
  const [rotate, setRotate] = useState(false);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  const viewRef = useRef({ zoom, rotate });
  viewRef.current = { zoom, rotate };
  const lang = gameState.language || 'fr';

  useEffect(() => {
    let raf = 0;
    let last = 0;
    let dyn: ReturnType<NonNullable<ReturnType<typeof getEngine>>['getMapDynamics']> = { orbs: [], vehicles: [], police: [], time: 0 };
    let lastDyn = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 66) return; // ~15 fps is plenty for a minimap
      last = now;
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      if (now - lastDyn > 400) {
        lastDyn = now;
        dyn = getEngine()?.getMapDynamics() ?? dyn;
      }
      const tel = telemetryStore.get();
      const s = stateRef.current;
      const dpr = window.devicePixelRatio || 1;
      if (c.width !== SIZE * dpr) {
        c.width = SIZE * dpr;
        c.height = SIZE * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { zoom: z, rotate: r } = viewRef.current;
      const rot = r ? Math.PI + tel.heading : 0;
      drawMap(ctx, SIZE, SIZE, tel.x, tel.z, z, {
        player: { x: tel.x, z: tel.z, heading: tel.heading },
        board: tel.mounted ? null : { x: tel.boardX, z: tel.boardZ },
        waypoint: s.pinnedWaypoint,
        route: s.pinnedWaypoint ? (s.autopilotRoute || []).slice(Math.max(0, (s.autopilotRouteIndex || 0))) : [],
        orbs: dyn.orbs,
        vehicles: dyn.vehicles,
        police: dyn.police,
        npcs: NPCS_LIST.map((n) => ({ x: n.position.x, z: n.position.z, color: n.avatarColor, name: n.name })),
        players: mp.remoteRides(now).map((r) => ({ ...metroStreet(r.pose.x, r.pose.z), heading: r.pose.h, color: r.color, name: r.name, friend: r.friend, stars: r.p.wl ?? 0 })),
        // Game time between two polls (traffic lights)
        time: dyn.time + Math.min(0.6, (now - lastDyn) / 1000),
      }, rot);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const tel = telemetryStore.get();
    const rot = rotate ? Math.PI + tel.heading : 0;
    const p = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, tel.x, tel.z, zoom, rot);
    onSetWaypoint({ x: Math.round(p.x), z: Math.round(p.z), name: `GPS (${Math.round(p.x)}, ${Math.round(p.z)})` });
  };

  return (
    <div className="pointer-events-auto relative select-none" style={{ width: SIZE, height: SIZE }}>
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        title={t('minimap_click_hint', lang)}
        className="w-full h-full rounded-2xl border border-white/10 shadow-[0_8px_28px_rgba(0,0,0,0.3)] cursor-crosshair bg-slate-950"
        style={{ width: SIZE, height: SIZE }}
      />
      <div className="absolute top-1.5 left-1.5 flex items-center gap-1 text-[9px] font-medium text-white/70 bg-black/45 backdrop-blur rounded-md px-1.5 py-0.5">
        <Compass className="w-3 h-3" /> {rotate ? t('minimap_heading_up', lang) : 'N ↑'}
      </div>
      <div className="absolute bottom-1.5 right-1.5 flex gap-1">
        {[
          { icon: <ZoomIn className="w-3 h-3" />, fn: () => setZoom((z) => Math.min(3, z * 1.35)), label: '+' },
          { icon: <ZoomOut className="w-3 h-3" />, fn: () => setZoom((z) => Math.max(0.25, z / 1.35)), label: '-' },
          { icon: <RotateCw className="w-3 h-3" />, fn: () => setRotate((r) => !r), label: 'rot' },
          { icon: <Maximize2 className="w-3 h-3" />, fn: onOpenMap, label: 'map' },
        ].map((b) => (
          <button key={b.label} onClick={b.fn} className="w-6 h-6 rounded-md bg-black/45 backdrop-blur border border-white/10 text-white/70 hover:text-white hover:border-white/30 flex items-center justify-center">
            {b.icon}
          </button>
        ))}
      </div>
    </div>
  );
};
