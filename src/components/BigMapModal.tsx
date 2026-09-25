import React, { useState, useRef } from 'react';
import { GameState } from '../types';
import { NPCS_LIST, NPCData } from '../data/npcs';
import { X, MapPin, Zap, Navigation, BatteryCharging, ShoppingBag, Landmark, Compass, Crosshair, Sparkles, Bot, MessageSquare, Pin, Trash2, LocateFixed } from 'lucide-react';

interface BigMapModalProps {
  gameState: GameState;
  onClose: () => void;
  onSetPinnedWaypoint?: (waypoint: { x: number; z: number; name?: string } | null) => void;
  onTeleport?: (pos: { x: number; y: number; z: number }) => void;
}

export const BigMapModal: React.FC<BigMapModalProps> = ({
  gameState,
  onClose,
  onSetPinnedWaypoint,
  onTeleport,
}) => {
  const [filter, setFilter] = useState<'all' | 'stations' | 'landmarks' | 'npcs'>('all');
  const [followPlayer, setFollowPlayer] = useState<boolean>(true);
  const [mapZoom, setMapZoom] = useState<number>(1.4);
  const [manualPanPos, setManualPanPos] = useState<{ x: number; z: number }>({ x: 50, z: 50 });
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const mapRef = useRef<HTMLDivElement>(null);
  const isMouseDownRef = useRef<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panZ: number }>({ x: 0, y: 0, panX: 50, panZ: 50 });
  const hasDraggedRef = useRef<boolean>(false);

  // Convert player position (-700 to +700) to percentage (0% to 100%)
  const MAP_WORLD_SIZE = 1400;
  const playerPercentX = Math.min(Math.max(50 + (gameState.playerPosition.x / MAP_WORLD_SIZE) * 100, 2), 98);
  const playerPercentZ = Math.min(Math.max(50 + (gameState.playerPosition.z / MAP_WORLD_SIZE) * 100, 2), 98);

  const currentMapCenter = followPlayer
    ? { x: playerPercentX, z: playerPercentZ }
    : manualPanPos;

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return; // Left click only
    isMouseDownRef.current = true;
    hasDraggedRef.current = false;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: currentMapCenter.x,
      panZ: currentMapCenter.z,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDownRef.current || !mapRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;

    if (Math.hypot(dx, dy) > 3) {
      if (!hasDraggedRef.current) {
        hasDraggedRef.current = true;
        setIsDragging(true);
        if (followPlayer) {
          setFollowPlayer(false);
        }
      }
      const rect = mapRef.current.getBoundingClientRect();
      const percentDx = (dx / rect.width) * (100 / mapZoom);
      const percentDy = (dy / rect.height) * (100 / mapZoom);

      setManualPanPos({
        x: Math.min(Math.max(dragStartRef.current.panX - percentDx, -10), 110),
        z: Math.min(Math.max(dragStartRef.current.panZ - percentDy, -10), 110),
      });
    }
  };

  const handleMouseUp = () => {
    isMouseDownRef.current = false;
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setMapZoom((prev) => Math.min(Math.max(Number((prev + delta).toFixed(1)), 1.0), 5.0));
  };

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hasDraggedRef.current) {
      hasDraggedRef.current = false;
      return;
    }
    if (!mapRef.current) return;
    const rect = mapRef.current.getBoundingClientRect();
    const clickRatioX = (e.clientX - rect.left) / rect.width;
    const clickRatioZ = (e.clientY - rect.top) / rect.height;

    const offsetX = (clickRatioX - 0.5) * (100 / mapZoom);
    const offsetZ = (clickRatioZ - 0.5) * (100 / mapZoom);

    const percentX = Math.min(Math.max(currentMapCenter.x + offsetX, 0), 100);
    const percentZ = Math.min(Math.max(currentMapCenter.z + offsetZ, 0), 100);

    const worldX = Math.round((percentX / 100 - 0.5) * MAP_WORLD_SIZE);
    const worldZ = Math.round((percentZ / 100 - 0.5) * MAP_WORLD_SIZE);

    if (onSetPinnedWaypoint) {
      onSetPinnedWaypoint({
        x: worldX,
        z: worldZ,
        name: `Repère GPS (${worldX}m, ${worldZ}m)`,
      });
    }
  };

  const handleMapDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (hasDraggedRef.current) {
      hasDraggedRef.current = false;
      return;
    }
    if (!mapRef.current) return;
    const rect = mapRef.current.getBoundingClientRect();
    const clickRatioX = (e.clientX - rect.left) / rect.width;
    const clickRatioZ = (e.clientY - rect.top) / rect.height;

    const offsetX = (clickRatioX - 0.5) * (100 / mapZoom);
    const offsetZ = (clickRatioZ - 0.5) * (100 / mapZoom);

    const percentX = Math.min(Math.max(currentMapCenter.x + offsetX, 0), 100);
    const percentZ = Math.min(Math.max(currentMapCenter.z + offsetZ, 0), 100);

    const worldX = Math.round((percentX / 100 - 0.5) * MAP_WORLD_SIZE);
    const worldZ = Math.round((percentZ / 100 - 0.5) * MAP_WORLD_SIZE);

    if (onSetPinnedWaypoint) {
      onSetPinnedWaypoint({
        x: worldX,
        z: worldZ,
        name: `Repère GPS (${worldX}m, ${worldZ}m)`,
      });
    }
    if (onTeleport) {
      onTeleport({ x: worldX, y: 0.4, z: worldZ });
      onClose();
    }
  };

  const chargingStations = [
    { x: 50 + (30 / MAP_WORLD_SIZE) * 100, z: 50 + (30 / MAP_WORLD_SIZE) * 100, worldX: 30, worldZ: 30, name: 'Station Royale Central' },
    { x: 50 + (-150 / MAP_WORLD_SIZE) * 100, z: 50 + (210 / MAP_WORLD_SIZE) * 100, worldX: -150, worldZ: 210, name: 'Station Ouest Cyber' },
    { x: 50 + (270 / MAP_WORLD_SIZE) * 100, z: 50 + (-150 / MAP_WORLD_SIZE) * 100, worldX: 270, worldZ: -150, name: 'Station Est Neo-Tokyo' },
    { x: 50 + (-270 / MAP_WORLD_SIZE) * 100, z: 50 + (-270 / MAP_WORLD_SIZE) * 100, worldX: -270, worldZ: -270, name: 'Station Nord Horizon' },
    { x: 50 + (330 / MAP_WORLD_SIZE) * 100, z: 50 + (330 / MAP_WORLD_SIZE) * 100, worldX: 330, worldZ: 330, name: 'Station Sud-Est Stadium' },
    { x: 50 + (-330 / MAP_WORLD_SIZE) * 100, z: 50 + (270 / MAP_WORLD_SIZE) * 100, worldX: -330, worldZ: 270, name: 'Station Sud-Ouest Cyberport' },
    { x: 50 + (-90 / MAP_WORLD_SIZE) * 100, z: 50 + (-330 / MAP_WORLD_SIZE) * 100, worldX: -90, worldZ: -330, name: 'Station Nord-Ouest Industrielle' },
    { x: 50 + (210 / MAP_WORLD_SIZE) * 100, z: 50 + (-330 / MAP_WORLD_SIZE) * 100, worldX: 210, worldZ: -330, name: 'Station Nord-Est Hyperion' },
    { x: 50 + (-330 / MAP_WORLD_SIZE) * 100, z: 50 + (-30 / MAP_WORLD_SIZE) * 100, worldX: -330, worldZ: -30, name: 'Station Ouest Park Expressway' },
    { x: 50 + (390 / MAP_WORLD_SIZE) * 100, z: 50 + (-210 / MAP_WORLD_SIZE) * 100, worldX: 390, worldZ: -210, name: 'Station Est Galaxy Ring' },
    { x: 50 + (-390 / MAP_WORLD_SIZE) * 100, z: 50 + (390 / MAP_WORLD_SIZE) * 100, worldX: -390, worldZ: 390, name: 'Station Sud-Ouest Megacity' },
    { x: 50 + (30 / MAP_WORLD_SIZE) * 100, z: 50 + (450 / MAP_WORLD_SIZE) * 100, worldX: 30, worldZ: 450, name: 'Station Sud Boulevard' },
    { x: 50 + (30 / MAP_WORLD_SIZE) * 100, z: 50 + (-450 / MAP_WORLD_SIZE) * 100, worldX: 30, worldZ: -450, name: 'Station Nord Skyway' },
    // Highway Tier-3 Hyper-Chargers
    { x: 50 + (14 / MAP_WORLD_SIZE) * 100, z: 50 + (400 / MAP_WORLD_SIZE) * 100, worldX: 14, worldZ: 400, name: '⚡ Autoroute HyperCharger T3 (400m)' },
    { x: 50 + (14 / MAP_WORLD_SIZE) * 100, z: 50 + (1000 / MAP_WORLD_SIZE) * 100, worldX: 14, worldZ: 1000, name: '⚡ Autoroute HyperCharger T3 (1000m)' },
    { x: 50 + (14 / MAP_WORLD_SIZE) * 100, z: 50 + (1600 / MAP_WORLD_SIZE) * 100, worldX: 14, worldZ: 1600, name: '⚡ Autoroute HyperCharger T3 (1600m)' },
  ];

  const landmarks = [
    { x: 50 + (0 / MAP_WORLD_SIZE) * 100, z: 50 + (0 / MAP_WORLD_SIZE) * 100, worldX: 0, worldZ: 0, name: 'Showroom & Custom Shop TENZA', icon: ShoppingBag, color: 'text-fuchsia-400', border: 'border-fuchsia-400' },
    { x: 50 + (240 / MAP_WORLD_SIZE) * 100, z: 50 + (240 / MAP_WORLD_SIZE) * 100, worldX: 240, worldZ: 240, name: 'Stade Vitesse & Tremplins', icon: Sparkles, color: 'text-amber-400', border: 'border-amber-400' },
    { x: 50 + (-160 / MAP_WORLD_SIZE) * 100, z: 50 + (-80 / MAP_WORLD_SIZE) * 100, worldX: -160, worldZ: -80, name: 'Tour Siège Social TENZA', icon: Landmark, color: 'text-purple-400', border: 'border-purple-400' },
  ];

  // Calculate distance to closest station
  let closestStation = chargingStations[0];
  let minDistance = 99999;
  chargingStations.forEach((st) => {
    const dx = gameState.playerPosition.x - st.worldX;
    const dz = gameState.playerPosition.z - st.worldZ;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < minDistance) {
      minDistance = dist;
      closestStation = st;
    }
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-xl flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200 select-none">
      <div className="bg-[#07090e] border border-cyan-500/30 w-full max-w-6xl h-[90vh] rounded-3xl overflow-hidden shadow-[0_0_80px_rgba(6,182,212,0.25)] flex flex-col">
        
        {/* Header */}
        <div className="p-5 border-b border-white/10 flex flex-wrap justify-between items-center bg-black/60 backdrop-blur-md gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/10 border border-cyan-400/40 flex items-center justify-center text-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.3)]">
              <Navigation className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-bold tracking-tight text-white uppercase italic">SATELLITE CYBER GPS V4.0</h2>
                <span className="px-2 py-0.5 bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 rounded text-[9px] font-mono font-bold">
                  EN DIRECT
                </span>
              </div>
              <p className="text-white/40 text-xs">Navigation open-world, bornes de recharge ultra-rapides & points d'intérêt</p>
            </div>
          </div>

          {/* Map Filters */}
          <div className="flex items-center space-x-2 bg-black/50 border border-white/10 p-1 rounded-2xl">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                filter === 'all' ? 'bg-cyan-500 text-black shadow-[0_0_10px_#06b6d4]' : 'text-white/60 hover:text-white'
              }`}
            >
              TOUT AFFICHER
            </button>
            <button
              onClick={() => setFilter('stations')}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                filter === 'stations' ? 'bg-cyan-500 text-black shadow-[0_0_10px_#06b6d4]' : 'text-white/60 hover:text-white'
              }`}
            >
              ⚡ BORNES ({chargingStations.length})
            </button>
            <button
              onClick={() => setFilter('landmarks')}
              className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                filter === 'landmarks' ? 'bg-cyan-500 text-black shadow-[0_0_10px_#06b6d4]' : 'text-white/60 hover:text-white'
              }`}
            >
              🏛️ MONUMENTS ({landmarks.length})
            </button>
            {NPCS_LIST.length > 0 && (
              <button
                onClick={() => setFilter('npcs')}
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-all ${
                  filter === 'npcs' ? 'bg-cyan-500 text-black shadow-[0_0_10px_#06b6d4]' : 'text-white/60 hover:text-white'
                }`}
              >
                🤖 PNJS IA ({NPCS_LIST.length})
              </button>
            )}
          </div>

          <button
            onClick={onClose}
            className="w-10 h-10 rounded-2xl bg-white/5 border border-white/10 hover:bg-red-500/20 hover:border-red-400 text-white/60 hover:text-white flex items-center justify-center transition-all"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Main Content Area */}
        <div className="flex-1 relative p-4 sm:p-6 bg-[#04060a] overflow-hidden flex flex-col md:flex-row gap-6 items-center justify-center">
          
          {/* Cyberpunk Interactive Map Canvas Frame */}
          <div
            ref={mapRef}
            onClick={handleMapClick}
            onDoubleClick={handleMapDoubleClick}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onWheel={handleWheel}
            className={`relative w-full max-w-2xl aspect-square border-2 border-cyan-500/30 rounded-3xl bg-[#080c14] shadow-[0_0_30px_rgba(0,0,0,0.8)] overflow-hidden flex-1 group/map select-none ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            {/* Map Top Bar Controls (Follow Character + Zoom) */}
            <div className="absolute top-3 inset-x-3 z-30 flex items-center justify-between pointer-events-none">
              <div className="bg-black/85 border border-cyan-500/40 px-3 py-1.5 rounded-xl text-[10px] font-mono text-cyan-300 flex items-center space-x-1.5 shadow-lg backdrop-blur-md">
                <Zap className="w-3.5 h-3.5 text-amber-400 animate-bounce" />
                <span>Clic: Épingler • Glisser: Déplacer • Molette: Zoom • Double-clic: Téléporter</span>
              </div>

              <div className="flex items-center space-x-2 pointer-events-auto">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const nextFollow = !followPlayer;
                    setFollowPlayer(nextFollow);
                    if (nextFollow) {
                      setManualPanPos({ x: playerPercentX, z: playerPercentZ });
                    }
                  }}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-mono font-bold flex items-center space-x-1.5 border transition-all shadow-md cursor-pointer ${
                    followPlayer
                      ? 'bg-cyan-500 text-black border-cyan-300 shadow-[0_0_12px_#06b6d4]'
                      : 'bg-black/80 text-white/70 border-white/20 hover:text-white'
                  }`}
                  title="Activer/Désactiver le suivi en direct du personnage"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>{followPlayer ? 'SUIVI JOUEUR ACTIF' : 'SUIVRE JOUEUR'}</span>
                </button>

                <div className="flex items-center bg-black/80 border border-white/20 rounded-xl p-0.5 space-x-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMapZoom((z) => Math.min(z + 0.3, 5.0));
                    }}
                    className="w-7 h-7 rounded-lg text-cyan-400 hover:bg-cyan-500 hover:text-black font-mono font-bold flex items-center justify-center transition cursor-pointer"
                    title="Zoom avant (+)"
                  >
                    +
                  </button>
                  <span className="text-[10px] font-mono font-bold text-cyan-300 px-1">{mapZoom.toFixed(1)}x</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setMapZoom((z) => Math.max(z - 0.3, 1.0));
                    }}
                    className="w-7 h-7 rounded-lg text-cyan-400 hover:bg-cyan-500 hover:text-black font-mono font-bold flex items-center justify-center transition cursor-pointer"
                    title="Zoom arrière (-)"
                  >
                    -
                  </button>
                </div>
              </div>
            </div>

            {/* Inner Transformed Map Content Layer */}
            <div
              className="absolute inset-0 w-full h-full"
              style={{
                transform: `scale(${mapZoom}) translate(${50 - currentMapCenter.x}%, ${50 - currentMapCenter.z}%)`,
                transformOrigin: '50% 50%',
                transition: isDragging ? 'none' : 'transform 0.15s ease-out',
              }}
            >

            {/* Grid Overlay */}
            <div 
              className="absolute inset-0 opacity-25 pointer-events-none" 
              style={{
                backgroundImage: 'linear-gradient(#06b6d4 1px, transparent 1px), linear-gradient(90deg, #06b6d4 1px, transparent 1px)',
                backgroundSize: '36px 36px'
              }}
            />

            {/* City Road Networks (Complete 21x21 Road Plan) & Ring Highway */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none select-none z-10" viewBox="0 0 100 100">
              {/* PERIMETER RING HIGHWAY (640m radius square loop with rounded corners) */}
              <path
                d="M 10.0 4.3 L 90.0 4.3 Q 95.7 4.3 95.7 10.0 L 95.7 90.0 Q 95.7 95.7 90.0 95.7 L 10.0 95.7 Q 4.3 95.7 4.3 90.0 L 4.3 10.0 Q 4.3 4.3 10.0 4.3 Z"
                fill="none"
                stroke="#0284c7"
                strokeWidth="2.5"
              />
              <path
                d="M 10.0 4.3 L 90.0 4.3 Q 95.7 4.3 95.7 10.0 L 95.7 90.0 Q 95.7 95.7 90.0 95.7 L 10.0 95.7 Q 4.3 95.7 4.3 90.0 L 4.3 10.0 Q 4.3 4.3 10.0 4.3 Z"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="0.6"
                strokeDasharray="1.5 1"
              />

              {/* 4 HIGHWAY CONNECTOR OFF-RAMPS */}
              <line x1="50" y1="11.4" x2="50" y2="4.3" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="1 0.8" />
              <line x1="88.6" y1="50" x2="95.7" y2="50" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="1 0.8" />
              <line x1="50" y1="88.6" x2="50" y2="95.7" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="1 0.8" />
              <line x1="11.4" y1="50" x2="4.3" y2="50" stroke="#22d3ee" strokeWidth="1.5" strokeDasharray="1 0.8" />

              {/* Grid Streets (Complete 21x21 Road Plan) */}
              <g opacity="0.25">
                {Array.from({ length: 21 }).map((_, i) => {
                  const pos = 11.4 + (i / 20) * (88.6 - 11.4);
                  const isAvenue = i === 10;
                  return (
                    <React.Fragment key={i}>
                      {/* Vertical Street */}
                      <line
                        x1={pos}
                        y1={11.4}
                        x2={pos}
                        y2={88.6}
                        stroke={isAvenue ? "#22d3ee" : "#0284c7"}
                        strokeWidth={isAvenue ? "1.2" : "0.5"}
                      />
                      {/* Horizontal Street */}
                      <line
                        x1={11.4}
                        y1={pos}
                        x2={88.6}
                        y2={pos}
                        stroke={isAvenue ? "#22d3ee" : "#0284c7"}
                        strokeWidth={isAvenue ? "1.2" : "0.5"}
                      />
                    </React.Fragment>
                  );
                })}
              </g>

              {/* Autopilot active planned route path */}
              {gameState.autopilotRoute && gameState.autopilotRoute.length > 0 && (() => {
                const pts = [
                  `${50 + (gameState.playerPosition.x / MAP_WORLD_SIZE) * 100},${50 + (gameState.playerPosition.z / MAP_WORLD_SIZE) * 100}`,
                  ...(gameState.autopilotRoute || []).slice(gameState.autopilotRouteIndex || 0).map(pt => {
                    const px = 50 + (pt.x / MAP_WORLD_SIZE) * 100;
                    const pz = 50 + (pt.z / MAP_WORLD_SIZE) * 100;
                    return `${px},${pz}`;
                  })
                ].join(' ');
                return (
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="#ec4899"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="1.5 1"
                    className="animate-pulse"
                    opacity="0.9"
                  />
                );
              })()}
            </svg>

            {/* DISTRICT ZONES */}
            <div className="absolute top-[38%] left-[38%] w-[24%] h-[24%] bg-emerald-950/30 border border-emerald-500/40 rounded-2xl flex flex-col items-center justify-center p-2 text-center pointer-events-none">
              <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase tracking-widest">PARC CENTRAL</span>
              <span className="text-[8px] text-emerald-500/60 font-mono">Zone Éco & Recharge</span>
            </div>

            <div className="absolute top-[10%] left-[10%] w-[25%] h-[22%] bg-purple-950/20 border border-purple-500/30 rounded-2xl flex flex-col items-center justify-center p-2 text-center pointer-events-none">
              <span className="text-[9px] font-mono font-bold text-purple-400 uppercase tracking-wider">QUARTIER FINANCIER</span>
            </div>

            <div className="absolute bottom-[10%] right-[10%] w-[28%] h-[25%] bg-amber-950/20 border border-amber-500/30 rounded-2xl flex flex-col items-center justify-center p-2 text-center pointer-events-none">
              <span className="text-[9px] font-mono font-bold text-amber-400 uppercase tracking-wider">STADE SPEEDWAY</span>
            </div>

            {/* Charging Station Markers */}
            {(filter === 'all' || filter === 'stations') &&
              chargingStations.map((st, idx) => (
                <div
                  key={idx}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onSetPinnedWaypoint) {
                      onSetPinnedWaypoint({ x: st.worldX, z: st.worldZ, name: st.name });
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (onSetPinnedWaypoint) {
                      onSetPinnedWaypoint({ x: st.worldX, z: st.worldZ, name: st.name });
                    }
                    if (onTeleport) {
                      onTeleport({ x: st.worldX, y: 0.4, z: st.worldZ });
                      onClose();
                    }
                  }}
                  className="absolute transform -translate-x-1/2 -translate-y-1/2 group cursor-pointer z-20"
                  style={{ left: `${st.x}%`, top: `${st.z}%` }}
                >
                  <div className="relative flex items-center justify-center">
                    <div className="absolute w-10 h-10 bg-cyan-400/30 rounded-full animate-ping" />
                    <div className="w-8 h-8 rounded-full bg-black/90 border-2 border-cyan-400 flex items-center justify-center text-cyan-300 shadow-[0_0_20px_#06b6d4] transition-transform group-hover:scale-125">
                      <Zap className="w-4.5 h-4.5 text-cyan-400 fill-cyan-400/30" />
                    </div>
                  </div>
                  <div className="absolute top-full left-1/2 transform -translate-x-1/2 mt-1 bg-black/95 border border-cyan-400/60 text-cyan-300 font-mono text-[9px] font-bold px-2 py-0.5 rounded-lg shadow-xl whitespace-nowrap opacity-90 group-hover:opacity-100 flex items-center gap-1">
                    <span>⚡ {st.name}</span>
                    <span className="text-[8px] bg-cyan-500/30 text-white px-1 rounded">ÉPINGLER / TELEPORT</span>
                  </div>
                </div>
              ))}

            {/* Landmark Markers */}
            {(filter === 'all' || filter === 'landmarks') &&
              landmarks.map((lm, idx) => {
                const IconComponent = lm.icon;
                const worldX = lm.worldX;
                const worldZ = lm.worldZ;
                return (
                  <div
                    key={idx}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onSetPinnedWaypoint) {
                        onSetPinnedWaypoint({ x: worldX, z: worldZ, name: lm.name });
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (onSetPinnedWaypoint) {
                        onSetPinnedWaypoint({ x: worldX, z: worldZ, name: lm.name });
                      }
                      if (onTeleport) {
                        onTeleport({ x: worldX, y: 0.4, z: worldZ });
                        onClose();
                      }
                    }}
                    className="absolute transform -translate-x-1/2 -translate-y-1/2 group cursor-pointer z-20"
                    style={{ left: `${lm.x}%`, top: `${lm.z}%` }}
                  >
                    <div className="relative flex items-center justify-center">
                      <div className={`w-8 h-8 rounded-full bg-black/90 border-2 ${lm.border} flex items-center justify-center shadow-lg transition-transform group-hover:scale-125`}>
                        <IconComponent className={`w-4 h-4 ${lm.color}`} />
                      </div>
                    </div>
                    <div className="absolute top-full left-1/2 transform -translate-x-1/2 mt-1 bg-black/95 border border-white/20 text-white font-mono text-[9px] font-bold px-2 py-0.5 rounded-lg shadow-xl whitespace-nowrap opacity-90 group-hover:opacity-100 flex items-center gap-1">
                      <span>{lm.name}</span>
                      <span className="text-[8px] bg-amber-500/30 text-amber-300 px-1 rounded">ÉPINGLER / TELEPORT</span>
                    </div>
                  </div>
                );
              })}

            {/* NPC Waypoint Markers */}
            {(filter === 'all' || filter === 'npcs') &&
              NPCS_LIST.map((npc) => {
                const npcX = Math.min(Math.max(50 + (npc.position.x / MAP_WORLD_SIZE) * 100, 2), 98);
                const npcZ = Math.min(Math.max(50 + (npc.position.z / MAP_WORLD_SIZE) * 100, 2), 98);

                return (
                  <div
                    key={npc.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onSetPinnedWaypoint) {
                        onSetPinnedWaypoint({ x: npc.position.x, z: npc.position.z, name: `PNJ: ${npc.name}` });
                      }
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (onTeleport) {
                        onTeleport({ x: npc.position.x, y: 0.4, z: npc.position.z });
                        onClose();
                      }
                    }}
                    className="absolute transform -translate-x-1/2 -translate-y-1/2 group cursor-pointer z-25"
                    style={{ left: `${npcX}%`, top: `${npcZ}%` }}
                    title={`Cliquer pour épingler/discuter avec ${npc.name} • Double-cliquer pour se téléporter`}
                  >
                    <div className="relative flex items-center justify-center">
                      <div 
                        className="w-9 h-9 rounded-full bg-black/90 border-2 flex items-center justify-center shadow-lg transition-transform group-hover:scale-125"
                        style={{ borderColor: npc.avatarColor }}
                      >
                        <Bot className="w-5 h-5" style={{ color: npc.avatarColor }} />
                      </div>
                    </div>
                    <div 
                      className="absolute top-full left-1/2 transform -translate-x-1/2 mt-1 bg-black/95 border text-white font-mono text-[9px] font-bold px-2 py-0.5 rounded-lg shadow-xl whitespace-nowrap opacity-90 group-hover:opacity-100 flex items-center space-x-1"
                      style={{ borderColor: npc.avatarColor }}
                    >
                      <MessageSquare className="w-3 h-3 text-cyan-400" />
                      <span>{npc.name} ({npc.badge})</span>
                    </div>
                  </div>
                );
              })}

            {/* PINNED WAYPOINT MARKER */}
            {gameState.pinnedWaypoint && (
              <div
                className="absolute transform -translate-x-1/2 -translate-y-1/2 z-40 cursor-pointer animate-bounce pointer-events-none"
                style={{
                  left: `${Math.min(Math.max(50 + (gameState.pinnedWaypoint.x / MAP_WORLD_SIZE) * 100, 2), 98)}%`,
                  top: `${Math.min(Math.max(50 + (gameState.pinnedWaypoint.z / MAP_WORLD_SIZE) * 100, 2), 98)}%`,
                }}
              >
                <div className="relative flex items-center justify-center">
                  <div className="absolute w-14 h-14 bg-amber-400/50 rounded-full animate-ping" />
                  <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-600 to-yellow-400 border-2 border-white shadow-[0_0_30px_#f59e0b] flex items-center justify-center">
                    <Pin className="w-6 h-6 text-black fill-black" />
                  </div>
                  <div className="absolute top-full left-1/2 transform -translate-x-1/2 mt-1.5 bg-amber-500 text-black font-mono text-[10px] font-black px-2.5 py-1 rounded-lg shadow-2xl whitespace-nowrap flex items-center gap-1.5 border border-amber-300">
                    <Navigation className="w-3.5 h-3.5 fill-black" />
                    <span>{gameState.pinnedWaypoint.name || 'DESTINATION GPS'}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Player Position Marker */}
            <div
              className="absolute transform -translate-x-1/2 -translate-y-1/2 z-30 transition-all duration-300 pointer-events-none"
              style={{ left: `${playerPercentX}%`, top: `${playerPercentZ}%` }}
            >
              <div className="relative flex items-center justify-center">
                <div className="absolute w-12 h-12 bg-red-500/40 rounded-full animate-ping" />
                <div className="w-6 h-6 rounded-full bg-red-600 border-2 border-white shadow-[0_0_20px_#ef4444] flex items-center justify-center">
                  <MapPin className="w-3.5 h-3.5 text-white" />
                </div>
                <div className="absolute bottom-full left-1/2 transform -translate-x-1/2 mb-1.5 bg-red-600 text-white font-mono text-[9px] font-bold px-2 py-0.5 rounded-md shadow-xl whitespace-nowrap uppercase tracking-wider">
                  VOUS ÊTES ICI
                </div>
              </div>
            </div>
            </div>

          </div>

          {/* TELEMETRY & GPS INFORMATION PANEL */}
          <div className="w-full md:w-80 flex flex-col justify-between space-y-4 bg-black/60 border border-white/10 p-5 rounded-3xl backdrop-blur-md">
            <div>
              <div className="flex items-center space-x-2 text-cyan-400 text-xs font-mono font-bold uppercase tracking-wider mb-3 pb-2 border-b border-white/10">
                <Crosshair className="w-4 h-4" />
                <span>Télémesures Joueur</span>
              </div>

              <div className="space-y-3 font-mono text-xs">
                <div className="bg-white/5 border border-white/10 p-3 rounded-2xl flex justify-between items-center">
                  <span className="text-white/50">Position X / Z</span>
                  <span className="text-white font-bold">
                    {gameState.playerPosition.x.toFixed(0)}m / {gameState.playerPosition.z.toFixed(0)}m
                  </span>
                </div>

                <div className="bg-white/5 border border-white/10 p-3 rounded-2xl flex justify-between items-center">
                  <span className="text-white/50">Vitesse Actuelle</span>
                  <span className="text-cyan-400 font-bold">{gameState.playerSpeedKmh.toFixed(1)} km/h</span>
                </div>

                <div className="bg-white/5 border border-white/10 p-3 rounded-2xl flex justify-between items-center">
                  <span className="text-white/50">Batterie Restante</span>
                  <span className="text-emerald-400 font-bold">{gameState.currentBatteryKm.toFixed(1)} km</span>
                </div>
              </div>
            </div>

            {/* PINNED WAYPOINT OR NEAREST CHARGING STATION WIDGET */}
            {gameState.pinnedWaypoint ? (
              <div className="bg-amber-500/10 border border-amber-500/50 p-4 rounded-2xl space-y-3 shadow-lg">
                <div className="text-[10px] uppercase font-mono font-bold text-amber-400 tracking-wider flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Pin className="w-3.5 h-3.5 fill-amber-400 text-amber-400" /> Destination Épinglée
                  </span>
                  <button
                    onClick={() => onSetPinnedWaypoint && onSetPinnedWaypoint(null)}
                    className="text-red-400 hover:text-red-300 p-1 rounded transition cursor-pointer"
                    title="Supprimer l'épingle"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div>
                  <div className="text-sm font-bold text-white leading-tight">
                    {gameState.pinnedWaypoint.name || 'Point Personnalisé'}
                  </div>
                  <div className="text-xs font-mono text-amber-300 mt-1 flex justify-between">
                    <span>Distance:</span>
                    <span className="font-bold text-white">
                      {Math.hypot(
                        gameState.playerPosition.x - gameState.pinnedWaypoint.x,
                        gameState.playerPosition.z - gameState.pinnedWaypoint.z
                      ).toFixed(0)}{' '}
                      mètres
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    if (onTeleport && gameState.pinnedWaypoint) {
                      onTeleport({ x: gameState.pinnedWaypoint.x, y: 0.4, z: gameState.pinnedWaypoint.z });
                      onClose();
                    }
                  }}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-black font-extrabold text-xs shadow-lg shadow-amber-900/40 flex items-center justify-center space-x-1.5 transition-all cursor-pointer"
                >
                  <LocateFixed className="w-4 h-4" />
                  <span>Se Téléporter là-bas (50 $)</span>
                </button>
              </div>
            ) : (
              <div className="bg-cyan-950/30 border border-cyan-500/40 p-4 rounded-2xl">
                <div className="text-[10px] uppercase font-mono font-bold text-cyan-300 tracking-wider mb-1 flex items-center space-x-1.5">
                  <Zap className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span>Borne la Plus Proche</span>
                </div>
                <div className="text-sm font-bold text-white mb-1">{closestStation.name}</div>
                <div className="text-xs font-mono text-cyan-300 flex justify-between items-center mb-2">
                  <span>Distance estimée:</span>
                  <span className="text-sm font-bold text-cyan-400">{minDistance.toFixed(0)} mètres</span>
                </div>
                <button
                  onClick={() => {
                    if (onSetPinnedWaypoint) {
                      onSetPinnedWaypoint({ x: closestStation.worldX, z: closestStation.worldZ, name: closestStation.name });
                    }
                  }}
                  className="w-full py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/40 border border-cyan-400/40 text-cyan-300 font-mono text-[10px] font-bold transition flex items-center justify-center space-x-1 cursor-pointer"
                >
                  <Pin className="w-3 h-3 text-amber-400 fill-amber-400" />
                  <span>Épingler cette borne</span>
                </button>
              </div>
            )}

            <div className="text-[10px] text-white/40 font-mono text-center">
              💡 Astuce : Cliquez n'importe où sur la carte pour poser un marqueur GPS personnalisé !
            </div>
          </div>

        </div>

        {/* Legend Footer */}
        <div className="p-4 border-t border-white/10 bg-black/60 backdrop-blur-md flex flex-wrap justify-center items-center gap-6 text-xs text-white/70">
          <div className="flex items-center space-x-2">
            <div className="w-3 h-3 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
            <span>Votre Position</span>
          </div>
          <div className="flex items-center space-x-2">
            <Pin className="w-4 h-4 text-amber-400 fill-amber-400" />
            <span>Destination Épinglée</span>
          </div>
          <div className="flex items-center space-x-2">
            <Zap className="w-4 h-4 text-cyan-400" />
            <span>Bornes de Recharge TENZA</span>
          </div>
          <div className="flex items-center space-x-2">
            <ShoppingBag className="w-4 h-4 text-fuchsia-400" />
            <span>Showroom & Custom Shop</span>
          </div>
          <div className="flex items-center space-x-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Stade & Tremplins Speed</span>
          </div>
          <div className="flex items-center space-x-2">
            <Landmark className="w-4 h-4 text-purple-400" />
            <span>Tour TENZA HQ</span>
          </div>
        </div>

      </div>
    </div>
  );
};

