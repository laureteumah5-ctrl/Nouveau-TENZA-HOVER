import React, { useState } from 'react';
import { GameState } from '../types';
import { NPCS_LIST } from '../data/npcs';
import { ZoomIn, ZoomOut, Maximize2, Zap, Pin, Compass } from 'lucide-react';

interface MinimapProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onOpenMap: () => void;
}

export const Minimap: React.FC<MinimapProps> = ({ gameState, setGameState, onOpenMap }) => {
  const [zoomLevel, setZoomLevel] = useState<number>(1); // 1x, 1.5x, 2x

  const playerPos = gameState.playerPosition;
  const pinnedWp = gameState.pinnedWaypoint;

  // Map dimensions: 1400x1400 meters (-700 to +700), includes city grid and 640m Ring Highway
  const MAP_WORLD_SIZE = 1400;

  // Converts world (X, Z) into Map % coordinates (0 to 100)
  const toMapPct = (x: number, z: number) => {
    const px = 50 + (x / MAP_WORLD_SIZE) * 100;
    const pz = 50 + (z / MAP_WORLD_SIZE) * 100;
    return { x: px, z: pz };
  };

  const playerMap = toMapPct(playerPos.x, playerPos.z);
  const waypointMap = pinnedWp ? toMapPct(pinnedWp.x, pinnedWp.z) : null;

  // Generate a string of point coordinates along the actual road path for SVG polyline rendering
  const routePointsString = [
    `${playerMap.x},${playerMap.z}`,
    ...(gameState.autopilotRoute || []).slice(gameState.autopilotRouteIndex || 0).map(pt => {
      const pct = toMapPct(pt.x, pt.z);
      return `${pct.x},${pct.z}`;
    })
  ].join(' ');

  // Fixed actual charging station positions from 3D world (City + 4 Highway Ring stations)
  const chargingStations = [
    { name: 'Station Royale Central', x: 30, z: 30 },
    { name: 'Station Ouest Cyber', x: -150, z: 210 },
    { name: 'Station Est Neo-Tokyo', x: 270, z: -150 },
    { name: 'Station Nord Horizon', x: -270, z: -270 },
    { name: 'Station Sud-Est Stadium', x: 330, z: 330 },
    { name: 'Station Sud-Ouest Cyberport', x: -330, z: 270 },
    { name: 'Station Nord-Ouest Industrielle', x: -90, z: -330 },
    { name: 'Station Nord-Est Hyperion', x: 210, z: -330 },
    { name: 'Station Ouest Park Expressway', x: -330, z: -30 },
    { name: 'Station Est Galaxy Ring', x: 390, z: -210 },
    { name: 'Station Sud-Ouest Megacity', x: -390, z: 390 },
    { name: 'Station Sud Boulevard', x: 30, z: 450 },
    { name: 'Station Nord Skyway', x: 30, z: -450 },
    // 4 Highway Ring Charging Stations
    { name: 'T3 Hypercharger Nord Ring', x: 0, z: 640 },
    { name: 'T3 Hypercharger Est Ring', x: 640, z: 0 },
    { name: 'T3 Hypercharger Sud Ring', x: 0, z: -640 },
    { name: 'T3 Hypercharger Ouest Ring', x: -640, z: 0 },
  ];

  // Detect if player is on the High-Speed Perimeter Highway Ring
  const isOnHighway = Math.abs(playerPos.x) > 580 || Math.abs(playerPos.z) > 580;

  // Calculate dynamic viewBox so the minimap viewport ALWAYS centers on the character
  const viewSize = 100 / zoomLevel;
  const activeCenter = playerMap;
  const vbX = activeCenter.x - viewSize / 2;
  const vbY = activeCenter.z - viewSize / 2;

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const pctX = vbX + (clickX / rect.width) * viewSize;
    const pctY = vbY + (clickY / rect.height) * viewSize;

    const worldX = Math.round(((pctX - 50) / 100) * MAP_WORLD_SIZE);
    const worldZ = Math.round(((pctY - 50) / 100) * MAP_WORLD_SIZE);

    setGameState((prev) => ({
      ...prev,
      pinnedWaypoint: {
        x: Math.round(worldX),
        z: Math.round(worldZ),
        name: `Point GPS (${Math.round(worldX)}m, ${Math.round(worldZ)}m)`,
      },
    }));
  };

  const handleMinimapDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const pctX = vbX + (clickX / rect.width) * viewSize;
    const pctY = vbY + (clickY / rect.height) * viewSize;

    const worldX = Math.round(((pctX - 50) / 100) * MAP_WORLD_SIZE);
    const worldZ = Math.round(((pctY - 50) / 100) * MAP_WORLD_SIZE);

    setGameState((prev) => ({
      ...prev,
      playerPosition: { x: worldX, y: 0.4, z: worldZ },
      pinnedWaypoint: {
        x: worldX,
        z: worldZ,
        name: `Téléporté (${worldX}m, ${worldZ}m)`,
      },
    }));
  };

  const headingStr = (() => {
    const rad = gameState.playerRotation ?? 0;
    const x = Math.sin(rad);
    const z = Math.cos(rad);
    let angleRad = Math.atan2(x, -z);
    if (angleRad < 0) angleRad += Math.PI * 2;
    const deg = (angleRad * 180) / Math.PI;

    if (deg >= 337.5 || deg < 22.5) return 'N';
    if (deg >= 22.5 && deg < 67.5) return 'NE';
    if (deg >= 67.5 && deg < 112.5) return 'E';
    if (deg >= 112.5 && deg < 157.5) return 'SE';
    if (deg >= 157.5 && deg < 202.5) return 'S';
    if (deg >= 202.5 && deg < 247.5) return 'SO';
    if (deg >= 247.5 && deg < 292.5) return 'O';
    if (deg >= 292.5 && deg < 337.5) return 'NO';
    return 'N';
  })();

  const wpDist = pinnedWp ? Math.round(Math.hypot(pinnedWp.x - playerPos.x, pinnedWp.z - playerPos.z)) : null;

  return (
    <div className="relative group">
      {/* Outer High-Tech Circular Frame */}
      <div className="relative w-36 h-36 md:w-40 md:h-40 rounded-full border-2 border-cyan-500/50 bg-[#050812]/90 backdrop-blur-md overflow-hidden shadow-[0_0_25px_rgba(6,182,212,0.3)] transition-all hover:border-cyan-400">
        
        {/* Radar Sweep Animation Line */}
        <div className="absolute inset-0 pointer-events-none rounded-full border border-cyan-500/20 animate-spin opacity-40 origin-center duration-3000">
          <div className="w-1/2 h-1/2 bg-gradient-to-br from-cyan-500/30 to-transparent rounded-tl-full" />
        </div>

        {/* Vector SVG Map: Unified City Grid + Perimeter Highway Ring */}
        <svg
          className="w-full h-full cursor-crosshair select-none"
          viewBox={`${vbX} ${vbY} ${viewSize} ${viewSize}`}
          onClick={handleMinimapClick}
          onDoubleClick={handleMinimapDoubleClick}
        >
          {/* Dark Cyber Map Background Grid */}
          <rect x="-100" y="-100" width="300" height="300" fill="#040711" />
          
          {/* PERIMETER RING HIGHWAY (640m radius square loop with rounded corners) */}
          <path
            d="M 10.0 4.3 L 90.0 4.3 Q 95.7 4.3 95.7 10.0 L 95.7 90.0 Q 95.7 95.7 90.0 95.7 L 10.0 95.7 Q 4.3 95.7 4.3 90.0 L 4.3 10.0 Q 4.3 4.3 10.0 4.3 Z"
            fill="none"
            stroke="#0284c7"
            strokeWidth="3.2"
          />
          {/* Inner Neon Lane Divider for Ring Highway */}
          <path
            d="M 10.0 4.3 L 90.0 4.3 Q 95.7 4.3 95.7 10.0 L 95.7 90.0 Q 95.7 95.7 90.0 95.7 L 10.0 95.7 Q 4.3 95.7 4.3 90.0 L 4.3 10.0 Q 4.3 4.3 10.0 4.3 Z"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="0.8"
            strokeDasharray="2 1.5"
          />

          {/* 4 HIGHWAY CONNECTOR OFF-RAMPS (North, East, South, West) */}
          {/* North Ramp */}
          <line x1="50" y1="11.4" x2="50" y2="4.3" stroke="#22d3ee" strokeWidth="2" strokeDasharray="1 0.8" />
          {/* East Ramp */}
          <line x1="88.6" y1="50" x2="95.7" y2="50" stroke="#22d3ee" strokeWidth="2" strokeDasharray="1 0.8" />
          {/* South Ramp */}
          <line x1="50" y1="88.6" x2="50" y2="95.7" stroke="#22d3ee" strokeWidth="2" strokeDasharray="1 0.8" />
          {/* West Ramp */}
          <line x1="11.4" y1="50" x2="4.3" y2="50" stroke="#22d3ee" strokeWidth="2" strokeDasharray="1 0.8" />

          {/* City Grid Streets (Complete 21x21 Road Plan inside -540m to +540m) */}
          <g opacity="0.35">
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

          {/* Major District Zones */}
          {/* Central Plaza Ring */}
          <circle cx="50" cy="50" r="6" fill="#0284c7" fillOpacity="0.15" stroke="#38bdf8" strokeWidth="0.8" strokeDasharray="1 1" />
          
          {/* World Cup Stadium Complex */}
          <rect x="70" y="30" width="14" height="11" rx="2" fill="#f59e0b" fillOpacity="0.2" stroke="#f59e0b" strokeWidth="0.8" />
          <text x="77" y="37" textAnchor="middle" fill="#f59e0b" fontSize="2.2" fontFamily="monospace" fontWeight="bold">STADIUM</text>

          {/* Neo-Tokyo Cyber District */}
          <rect x="20" y="60" width="13" height="13" rx="2" fill="#d946ef" fillOpacity="0.15" stroke="#d946ef" strokeWidth="0.8" />
          <text x="26.5" y="68" textAnchor="middle" fill="#d946ef" fontSize="2.0" fontFamily="monospace" fontWeight="bold">NEO-TOKYO</text>

          {/* Cyber River Stream */}
          <path d="M 11.4 35 Q 35 45 60 70 T 88.6 88.6" fill="none" stroke="#06b6d4" strokeWidth="1.8" opacity="0.4" />

          {/* Trajectory Path Line from Player to Pinned Waypoint along the actual road streets */}
          {gameState.autopilotRoute && gameState.autopilotRoute.length > 0 ? (
            <polyline
              points={routePointsString}
              fill="none"
              stroke="#ec4899"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="2.5 1.5"
              className="animate-pulse"
              opacity="0.95"
            />
          ) : (
            waypointMap && (
              <line
                x1={playerMap.x}
                y1={playerMap.z}
                x2={waypointMap.x}
                y2={waypointMap.z}
                stroke="#f59e0b"
                strokeWidth="1.2"
                strokeDasharray="2 1.5"
                opacity="0.9"
              />
            )
          )}

          {/* Charging Stations Nodes */}
          {chargingStations.map((st, i) => {
            const stMap = toMapPct(st.x, st.z);
            const isHwStation = Math.abs(st.x) > 500 || Math.abs(st.z) > 500;
            return (
              <g key={i}>
                <circle cx={stMap.x} cy={stMap.z} r={isHwStation ? "2.5" : "1.8"} fill={isHwStation ? "#f59e0b" : "#06b6d4"} fillOpacity="0.8" />
                <circle cx={stMap.x} cy={stMap.z} r={isHwStation ? "4.5" : "3.0"} fill="none" stroke={isHwStation ? "#ec4899" : "#38bdf8"} strokeWidth="0.5" opacity="0.8" />
              </g>
            );
          })}

          {/* NPC Markers */}
          {NPCS_LIST.map((npc) => {
            const npcM = toMapPct(npc.position.x, npc.position.z);
            return (
              <circle
                key={npc.id}
                cx={npcM.x}
                cy={npcM.z}
                r="1.2"
                fill="#10b981"
                stroke="#047857"
                strokeWidth="0.4"
              />
            );
          })}

          {/* Waypoint Marker */}
          {waypointMap && (
            <g>
              <circle cx={waypointMap.x} cy={waypointMap.z} r="3" fill="#f59e0b" fillOpacity="0.4" className="animate-ping" />
              <polygon
                points={`${waypointMap.x},${waypointMap.z - 3} ${waypointMap.x + 2.2},${waypointMap.z + 1.5} ${waypointMap.x - 2.2},${waypointMap.z + 1.5}`}
                fill="#f59e0b"
                stroke="#ffffff"
                strokeWidth="0.5"
              />
            </g>
          )}

          {/* Player Heading Dot & Directional Pointer */}
          <g transform={`rotate(${- (gameState.playerRotation ?? 0) * (180 / Math.PI)}, ${playerMap.x}, ${playerMap.z})`}>
            {/* Sight Field Cone */}
            <path
              d={`M ${playerMap.x} ${playerMap.z} L ${playerMap.x - 5} ${playerMap.z + 10} A 11 11 0 0 0 ${playerMap.x + 5} ${playerMap.z + 10} Z`}
              fill="#ef4444"
              fillOpacity="0.35"
            />
            {/* Directional Triangle Pointer */}
            <polygon
              points={`${playerMap.x},${playerMap.z + 5} ${playerMap.x + 3},${playerMap.z - 3} ${playerMap.x - 3},${playerMap.z - 3}`}
              fill="#ef4444"
              stroke="#ffffff"
              strokeWidth="0.6"
            />
          </g>
        </svg>

        {/* Compass Cardinal Points Ring Overlay */}
        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
          <span className="absolute top-1 text-[9px] font-mono font-extrabold text-cyan-400 drop-shadow">N</span>
          <span className="absolute right-1 text-[8px] font-mono font-bold text-white/50">E</span>
          <span className="absolute bottom-1 text-[8px] font-mono font-bold text-white/50">S</span>
          <span className="absolute left-1 text-[8px] font-mono font-bold text-white/50">W</span>
        </div>

        {/* GPS Legend Bar at Bottom */}
        <div className="absolute bottom-0 inset-x-0 bg-black/85 backdrop-blur-sm py-0.5 px-1.5 text-center pointer-events-none border-t border-cyan-500/30 flex items-center justify-between text-[8px] font-mono font-bold uppercase tracking-wider text-cyan-300">
          <span className="text-amber-400">[{headingStr}]</span>
          <span>{isOnHighway ? `⚡ HW ${Math.round(playerPos.z)}m` : `${Math.round(playerPos.x)}m, ${Math.round(playerPos.z)}m`}</span>
          {wpDist !== null && (
            <span className="text-amber-300 animate-pulse">📍{wpDist}m</span>
          )}
        </div>
      </div>

      {/* Mini Controls (Zoom In, Zoom Out, Full Map) */}
      <div className="absolute -right-3 top-0 flex flex-col space-y-1 z-10">
        <button
          onClick={() => setZoomLevel((z) => Math.min(z + 0.5, 2.5))}
          className="w-6 h-6 rounded-lg bg-black/80 border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500 hover:text-black flex items-center justify-center transition-all shadow-md text-xs"
          title="Zoomer Mini-Map (+)"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setZoomLevel((z) => Math.max(z - 0.5, 1))}
          className="w-6 h-6 rounded-lg bg-black/80 border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500 hover:text-black flex items-center justify-center transition-all shadow-md text-xs"
          title="Dézoomer Mini-Map (-)"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onOpenMap}
          className="w-6 h-6 rounded-lg bg-black/80 border border-amber-500/40 text-amber-400 hover:bg-amber-500 hover:text-black flex items-center justify-center transition-all shadow-md text-xs"
          title="Ouvrir la Grande Carte (M)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
