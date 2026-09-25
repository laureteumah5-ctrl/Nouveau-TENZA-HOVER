import React, { useState, useEffect } from 'react';
import { GameState, HOVERBOARD_MODELS, INITIAL_CHALLENGES } from '../types';
import { NPCS_LIST, NPCData } from '../data/npcs';
import { ShoppingBag, Map, Sparkles, Sun, Moon, Sunrise, CloudRain, CloudFog, Code2, GraduationCap, Compass, AlertTriangle, Navigation, Zap, Keyboard, Eye, EyeOff, Bot, MessageSquare, Pin, Trash2, LocateFixed, Trophy, Flame, Calendar, Wrench, Power, Footprints, Menu, ChevronDown, Grid, Activity, ShieldAlert, ShieldCheck, RefreshCw, Cpu, Music, Disc, Radio, Pause, Play, Camera, User, Edit3, Globe, ArrowRight, CornerUpRight, Check, Database } from 'lucide-react';
import { Minimap } from './Minimap';
import { getEffectiveStats } from '../utils/stats';
import { hoverboardAudioPlayer } from '../utils/hoverboardAudioPlayer';
import { audioEngine } from '../utils/audio';
import { INSURANCE_PLANS } from '../utils/subscriptions';
import { t, SUPPORTED_LANGUAGES, SupportedLanguage, setStoredLanguage } from '../utils/i18n';

interface HUDProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onOpenShop: () => void;
  onOpenMap: () => void;
  onOpenChallenges: () => void;
  onOpenDevHub: () => void;
  onOpenTutorial: () => void;
  onOpenServiceStation: () => void;
  onOpenMusicPlayer: () => void;
  onOpenChargingTerminal?: () => void;
  onOpenLoginModal?: () => void;
  onOpenInsurance?: () => void;
  onOpenDataOptimizer?: () => void;
  onOpenPause?: () => void;
}

export const HUD: React.FC<HUDProps> = ({
  gameState,
  setGameState,
  onOpenShop,
  onOpenMap,
  onOpenChallenges,
  onOpenDevHub,
  onOpenTutorial,
  onOpenServiceStation,
  onOpenMusicPlayer,
  onOpenChargingTerminal,
  onOpenLoginModal,
  onOpenInsurance,
  onOpenDataOptimizer,
  onOpenPause,
}) => {
  const [showControls, setShowControls] = useState<boolean>(true);
  const [showQuickMenu, setShowQuickMenu] = useState<boolean>(false);
  const [showLanguageMenu, setShowLanguageMenu] = useState<boolean>(false);
  const [showPhysicsModal, setShowPhysicsModal] = useState<boolean>(false);
  const [musicState, setMusicState] = useState(hoverboardAudioPlayer.getState());

  useEffect(() => {
    const unsubscribe = hoverboardAudioPlayer.subscribe(() => {
      setMusicState(hoverboardAudioPlayer.getState());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const phys = gameState.physicsDebug ?? {
    collisionBoundaryAlert: false,
    distanceToBoundary: 200,
    impactForceG: 1.0,
    fallStatus: 'STABLE',
    autoFallOnCollision: true,
    nearObstacle: false,
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setShowControls((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const lang = gameState.language || 'fr';
  const currentBoard = HOVERBOARD_MODELS[gameState.equippedHoverboardId] || HOVERBOARD_MODELS[0];
  const effectiveStats = getEffectiveStats(gameState);
  const batteryRatio = Math.min(Math.max(gameState.currentBatteryKm / effectiveStats.totalMaxAutonomy, 0), 1);
  const overdriveEnergyRatio = (gameState.overdriveEnergy ?? 100) / 100;

  const parts = gameState.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 };
  const isAnyPartDying = parts.thruster < 30 || parts.levitation < 30 || parts.coupling < 30;

  const pendingQuestsCount = [...INITIAL_CHALLENGES, ...(gameState.dynamicChallenges || [])].filter((ch) => {
    let currentVal = 0;
    if (ch.id === 'speed_40') currentVal = gameState.playerSpeedKmh;
    if (ch.id === 'speed_100') currentVal = gameState.playerSpeedKmh;
    if (ch.id === 'distance_5') currentVal = gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? 0);
    if (ch.id === 'no_fall_2') currentVal = gameState.sessionDistanceKm;
    if (ch.id === 'collect_5') currentVal = gameState.collectiblesFound - (gameState.dailyCollectiblesStart ?? 0);
    if (ch.id === 'overdrive_boost') currentVal = gameState.isOverdriveActive ? 1 : (gameState.claimedChallengeIds?.includes('overdrive_boost') ? 1 : 0);
    
    if (ch.id.startsWith('dyn_speed_')) currentVal = gameState.playerSpeedKmh;
    if (ch.id.startsWith('dyn_distance_')) currentVal = gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? 0);
    if (ch.id.startsWith('dyn_collect_')) currentVal = gameState.collectiblesFound - (gameState.dailyCollectiblesStart ?? 0);

    return currentVal >= ch.targetValue && !gameState.claimedChallengeIds?.includes(ch.id);
  }).length;

  const toggleWeather = () => {
    const weathers: ('clear' | 'rain' | 'fog')[] = ['clear', 'rain', 'fog'];
    const nextIdx = (weathers.indexOf(gameState.weather) + 1) % weathers.length;
    setGameState((prev) => ({ ...prev, weather: weathers[nextIdx] }));
  };

  const setTimePreset = (hour: number) => {
    setGameState((prev) => ({ ...prev, timeOfDay: hour, isDayNightAutoCycle: false }));
  };

  const toggleAutoCycle = () => {
    setGameState((prev) => ({ ...prev, isDayNightAutoCycle: !prev.isDayNightAutoCycle }));
  };

  // Time label
  const hoursInt = Math.floor(gameState.timeOfDay);
  const minutesInt = Math.floor((gameState.timeOfDay - hoursInt) * 60);
  const formattedTime = `${hoursInt.toString().padStart(2, '0')}:${minutesInt.toString().padStart(2, '0')}`;
  
  const isNight = gameState.timeOfDay >= 20 || gameState.timeOfDay < 6;
  const isMorning = gameState.timeOfDay >= 6 && gameState.timeOfDay < 12;

  // Range Estimator calculations (Up-to-date with effective stats, battery health, accessories and weather)
  let weatherEfficiency = 1.0;
  if (gameState.weather === 'rain') weatherEfficiency = 0.90;
  else if (gameState.weather === 'storm') weatherEfficiency = 0.80;
  else if (gameState.weather === 'snow') weatherEfficiency = 0.85;

  const hasHelmet = (gameState.equippedAccessoryIds || []).includes(0);
  const accessoryEfficiency = hasHelmet ? 1.15 : 1.0;
  const estimatedRangeKm = Math.min(gameState.currentBatteryKm, effectiveStats.totalMaxAutonomy) * accessoryEfficiency * weatherEfficiency;

  // Estimated remaining time at current speed
  const currentSpeed = gameState.playerSpeedKmh;
  let estimatedTimeMin: string = '--';
  if (currentSpeed > 1) {
    const hours = estimatedRangeKm / currentSpeed;
    const mins = Math.round(hours * 60);
    if (mins < 60) {
      estimatedTimeMin = `${mins} min`;
    } else {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      estimatedTimeMin = `${h}h${m > 0 ? `${m}m` : ''}`;
    }
  } else {
    estimatedTimeMin = 'Stationnaire';
  }

  return (
    <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-3 md:p-4 z-20 select-none">
      
      {/* IMMERSIVE WEATHER HUD OVERLAY */}
      <WeatherHUDOverlay weather={gameState.weather} speedKmh={gameState.playerSpeedKmh} timeOfDay={gameState.timeOfDay} />

      {/* Cinematic Drone View Banner */}
      {gameState.isCinematicView && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 pointer-events-auto bg-black/85 backdrop-blur-md border border-cyan-400 text-cyan-300 px-6 py-2.5 rounded-2xl flex items-center space-x-3 shadow-[0_0_30px_rgba(6,182,212,0.5)] animate-in fade-in slide-in-from-top duration-300">
          <span className="w-3 h-3 rounded-full bg-cyan-400 animate-ping" />
          <div className="flex flex-col">
            <span className="font-bold text-xs uppercase tracking-wider text-white">🎬 VUE CINÉMATIQUE / DRONE MODE ACTIF</span>
            <span className="text-[10px] text-cyan-300/80 font-mono">Appuyez sur [C] pour quitter • Parfait pour vos captures d'écran</span>
          </div>
          <button
            onClick={() => {
              setGameState((prev) => ({ ...prev, isCinematicView: false }));
            }}
            className="ml-4 px-3 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/40 border border-cyan-400/50 rounded-xl text-xs font-bold text-white transition-all cursor-pointer"
          >
            Quitter [C]
          </button>
        </div>
      )}

      {/* GPS PINNED WAYPOINT GUIDANCE BANNER */}
      {gameState.pinnedWaypoint && (
        <div className="absolute top-6 left-1/2 transform -translate-x-1/2 z-30 pointer-events-auto bg-black/85 border-2 border-amber-500/80 px-5 py-2.5 rounded-2xl shadow-[0_0_30px_rgba(245,158,11,0.4)] flex items-center space-x-4 backdrop-blur-xl animate-in slide-in-from-top-4 duration-300">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400 flex items-center justify-center text-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.5)] animate-pulse">
            <Pin className="w-5 h-5 fill-amber-400 text-amber-400" />
          </div>

          <div>
            <div className="flex items-center space-x-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                NAVIGATION GPS ACTIVE
              </span>
              <span className="text-white/40">•</span>
              <span className="text-[11px] font-mono font-bold text-white">
                {Math.hypot(
                  gameState.playerPosition.x - gameState.pinnedWaypoint.x,
                  gameState.playerPosition.z - gameState.pinnedWaypoint.z
                ).toFixed(0)}{' '}
                mètres
              </span>
            </div>
            <div className="text-sm font-bold text-white max-w-xs truncate">
              {gameState.pinnedWaypoint.name || 'Destination Épinglée'}
            </div>
          </div>

          <div className="flex items-center space-x-2 pl-2 border-l border-white/20">
            <button
              onClick={() => {
                if (gameState.pinnedWaypoint) {
                  setGameState((prev) => ({
                    ...prev,
                    playerPosition: {
                      x: prev.pinnedWaypoint!.x,
                      y: 0.4,
                      z: prev.pinnedWaypoint!.z,
                    },
                  }));
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-black font-extrabold text-xs flex items-center space-x-1 shadow-md transition-all cursor-pointer"
              title="Se téléporter instantanément à destination"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span>Téléport</span>
            </button>

            <button
              onClick={() => setGameState((prev) => ({ ...prev, pinnedWaypoint: null }))}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-red-500/30 text-white/70 hover:text-red-400 border border-white/10 transition-all cursor-pointer"
              title="Effacer le repère GPS"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* TOP BAR */}
      <div className="flex justify-between items-start pointer-events-auto">
        
        {/* MINIMAP & BUTTONS */}
        <div className="flex flex-col items-start space-y-2.5">
          {/* Interactive Real Vector Minimap */}
          <Minimap gameState={gameState} setGameState={setGameState} onOpenMap={onOpenMap} />

          {/* Gyroscope Toggle Button (ONLY rendered when hoverboard is Powered ON AND Mounted) */}
          {gameState.isBoardPowered && gameState.isMounted && (
            <button
              onClick={() => {
                setGameState((prev) => {
                  const willBeEnabled = !(prev.isGyroEnabled ?? true);
                  return {
                    ...prev,
                    isGyroEnabled: willBeEnabled,
                    gyroDisabledTimestamp: willBeEnabled ? prev.gyroDisabledTimestamp : performance.now(),
                  };
                });
              }}
              className={`px-3.5 py-2 rounded-xl bg-black/80 border font-mono font-bold text-xs uppercase transition-all backdrop-blur-md flex items-center space-x-2 cursor-pointer ${
                gameState.isGyroEnabled ?? true
                  ? 'border-emerald-500/80 hover:border-emerald-300 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                  : 'border-amber-500 hover:border-amber-300 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.5)] animate-pulse'
              }`}
              title={
                gameState.isGyroEnabled ?? true
                  ? 'Gyroscope Activé (Auto-Stabilisation).'
                  : 'Gyroscope Désactivé (Pilotage Direct à la Souris).'
              }
            >
              <Compass className={`w-4 h-4 ${gameState.isGyroEnabled ?? true ? 'text-emerald-400' : 'text-amber-400 animate-spin'}`} />
              <span>Gyro: {(gameState.isGyroEnabled ?? true) ? 'ON ✅' : 'OFF 🖱️'}</span>
              {!(gameState.isGyroEnabled ?? true) && (
                <span className="hidden md:inline text-[10px] text-amber-300 border-l border-amber-500/40 pl-1.5 font-normal">
                  Contrôle Souris
                </span>
              )}
            </button>
          )}
          {/* Interactive Driving Mode HUD Indicator */}
          {gameState.isBoardPowered && gameState.isMounted && (
            <button
              onClick={() => {
                setGameState((prev) => {
                  const modes: ('eco' | 'standard' | 'sport')[] = ['eco', 'standard', 'sport'];
                  const nextMode = modes[(modes.indexOf(prev.drivingMode || 'standard') + 1) % modes.length];
                  return { ...prev, drivingMode: nextMode };
                });
              }}
              className={`px-3.5 py-2 rounded-xl border font-mono font-bold text-xs uppercase transition-all backdrop-blur-md flex items-center space-x-2 cursor-pointer shadow-lg hover:scale-105 ${
                (gameState.drivingMode || 'standard') === 'eco'
                  ? 'bg-blue-950/80 border-sky-400 text-sky-200 shadow-[0_0_15px_rgba(56,189,248,0.3)]'
                  : (gameState.drivingMode || 'standard') === 'sport'
                  ? 'bg-blue-900/90 border-white text-white shadow-[0_0_20px_rgba(255,255,255,0.4)] animate-pulse'
                  : 'bg-slate-900/85 border-blue-500 text-blue-200 shadow-[0_0_15px_rgba(59,130,246,0.3)]'
              }`}
              title="Changer le Mode de Conduite (Touche V)"
            >
              <Zap className={`w-4 h-4 ${
                (gameState.drivingMode || 'standard') === 'sport' ? 'text-white' : 'text-sky-400'
              }`} />
              <span>MODE: {String(gameState.drivingMode || 'standard').toUpperCase()} [V]</span>
              <span className="text-[9px] opacity-75 hidden sm:inline border-l border-white/20 pl-1.5 font-normal">
                {(gameState.drivingMode || 'standard') === 'eco' ? '🌱 Éco Auto' :
                 (gameState.drivingMode || 'standard') === 'sport' ? '⚡ Sport Max' : '⚖️ Standard'}
              </span>
            </button>
          )}

          {/* Physics Telemetry Badge Button */}
          <button
            onClick={() => setShowPhysicsModal((prev) => !prev)}
            className={`px-3.5 py-2 rounded-xl bg-slate-950/90 border font-mono font-bold text-xs uppercase transition-all backdrop-blur-md flex items-center space-x-2.5 cursor-pointer shadow-[0_0_20px_rgba(59,130,246,0.3)] hover:scale-105 ${
              phys.fallStatus === 'RAGDOLL_IMPACT'
                ? 'border-red-500 text-red-300 shadow-[0_0_25px_rgba(239,68,68,0.9)] animate-bounce'
                : phys.collisionBoundaryAlert
                ? 'border-sky-400 text-sky-200 shadow-[0_0_20px_rgba(56,189,248,0.7)] animate-pulse'
                : 'border-blue-500/80 hover:border-blue-300 text-blue-200'
            }`}
            title="Moniteur Physique 3D, Suspensions & G-Force (Clic pour ouvrir)"
          >
            <Activity className="w-4 h-4 text-sky-400 animate-pulse shrink-0" />
            <span className="hidden sm:inline text-[11px] font-bold tracking-wider text-blue-100">Physique:</span>
            <span className={
              phys.fallStatus === 'RAGDOLL_IMPACT' ? 'text-red-400 font-extrabold' :
              phys.fallStatus === 'BOUNDARY_HIT' ? 'text-sky-300 font-bold' :
              phys.fallStatus === 'BALANCING' ? 'text-sky-200' : 'text-white font-bold'
            }>
              {phys.fallStatus === 'RAGDOLL_IMPACT' ? '⚠️ CHUTE' :
               phys.fallStatus === 'BOUNDARY_HIT' ? '🚧 BORDURE' :
               phys.fallStatus === 'BALANCING' ? '⚖️ INCLINÉ' : '⚡ STABLE'}
            </span>
            <span className="text-[10px] text-sky-300/80 border-l border-blue-500/40 pl-1.5 font-mono">
              {phys.impactForceG.toFixed(1)}G
            </span>
          </button>

          {/* Top Bar Action Section: Pause, Perf Mode, Menu, Language */}
          <div className="flex items-center space-x-2">
            {/* Pause Button */}
            <button
              onClick={() => {
                if (onOpenPause) onOpenPause();
                else setGameState((prev) => ({ ...prev, isPaused: !prev.isPaused }));
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-950/85 border border-cyan-400/80 hover:border-cyan-300 text-cyan-300 hover:text-white font-mono font-bold text-[11px] uppercase transition-all backdrop-blur-md shadow-[0_0_15px_rgba(6,182,212,0.35)] flex items-center space-x-1.5 cursor-pointer hover:scale-105 active:scale-95"
              title="Mettre en Pause [Échap / P]"
            >
              <Pause className="w-3.5 h-3.5 text-cyan-400" />
              <span>Pause [P]</span>
            </button>

            {/* Performance Mode Switcher Pill */}
            <button
              onClick={() => {
                const nextMode = (gameState.performanceMode || 'light') === 'light' ? 'standard' : 'light';
                setGameState((prev) => ({ ...prev, performanceMode: nextMode }));
                try {
                  localStorage.setItem('TENZA_PERF_MODE', nextMode);
                } catch {
                  // Ignore
                }
              }}
              className={`px-2.5 py-1.5 rounded-xl border font-mono font-bold text-[10px] uppercase transition-all backdrop-blur-md flex items-center space-x-1 cursor-pointer hover:scale-105 active:scale-95 ${
                (gameState.performanceMode || 'light') === 'light'
                  ? 'bg-emerald-950/80 border-emerald-500/70 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                  : 'bg-purple-950/80 border-purple-500/70 text-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.3)]'
              }`}
              title="Mode Performance 3D (Mode Léger 60 FPS vs HD Graphismes)"
            >
              <Cpu className="w-3 h-3 text-cyan-400" />
              <span>{(gameState.performanceMode || 'light') === 'light' ? '60 FPS ⚡' : 'HD ✨'}</span>
            </button>

            {/* Compact Action Menu Launcher */}
            <div className="relative">
              <button
                onClick={() => setShowQuickMenu((prev) => !prev)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-blue-400/60 hover:border-white text-white font-mono font-bold text-[11px] uppercase transition-all backdrop-blur-md shadow-[0_0_15px_rgba(59,130,246,0.3)] flex items-center space-x-1.5 cursor-pointer"
              >
                <Menu className="w-3.5 h-3.5 text-sky-400" />
                <span>Menu</span>
                <ChevronDown className={`w-3 h-3 text-sky-300 transition-transform ${showQuickMenu ? 'rotate-180' : ''}`} />
                {(pendingQuestsCount > 0 || isAnyPartDying) && (
                  <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping ml-0.5" />
                )}
              </button>

              {/* Direct Language Switcher Quick Button */}
              <button
                onClick={() => setShowLanguageMenu(true)}
                className="ml-2 px-2.5 py-1.5 rounded-xl bg-black/80 border border-cyan-500/50 hover:border-cyan-300 text-cyan-300 hover:text-white font-mono font-bold text-[11px] uppercase transition-all backdrop-blur-md shadow-[0_0_15px_rgba(6,182,212,0.25)] flex items-center space-x-1.5 cursor-pointer"
                title={t('select_language_title', lang)}
              >
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                <span>{SUPPORTED_LANGUAGES.find(l => l.code === lang)?.flag || '🇫🇷'} {lang.toUpperCase()}</span>
              </button>

              {showQuickMenu && (
                <div className="absolute top-12 left-0 bg-black/95 border border-cyan-500/50 rounded-2xl p-3 shadow-[0_0_30px_rgba(0,0,0,0.9)] backdrop-blur-xl w-72 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="text-[10px] font-mono font-bold text-cyan-300 uppercase tracking-wider mb-2 flex justify-between items-center px-1">
                    <span>Menu d'Actions Rapides</span>
                    <button onClick={() => setShowQuickMenu(false)} className="text-white/40 hover:text-white">✕</button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 font-mono text-xs">
                    {/* Pause item in Quick Menu */}
                    <button
                      onClick={() => {
                        setShowQuickMenu(false);
                        if (onOpenPause) onOpenPause();
                        else setGameState((prev) => ({ ...prev, isPaused: true }));
                      }}
                      className="col-span-2 p-2 rounded-xl border border-cyan-500/60 bg-cyan-500/20 text-cyan-200 flex items-center space-x-2 text-left transition-all hover:bg-cyan-500/30 font-bold"
                    >
                      <Pause className="w-4 h-4 text-cyan-400 shrink-0" />
                      <span className="truncate">{t('menu_pause', lang)}</span>
                    </button>

                    <button
                      onClick={() => {
                        setGameState((prev) => {
                          const nextPower = !(prev.isBoardPowered ?? true);
                          return { ...prev, isBoardPowered: nextPower, isMounted: nextPower ? prev.isMounted : false };
                        });
                        setShowQuickMenu(false);
                      }}
                      className={`p-2 rounded-xl border flex items-center space-x-2 text-left transition-all ${
                        gameState.isBoardPowered ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300' : 'bg-red-500/10 border-red-500/40 text-red-300'
                      }`}
                    >
                      <Power className="w-4 h-4 shrink-0" />
                      <span className="truncate">{gameState.isBoardPowered ? `${t('power_off', lang)} [F]` : `${t('power_on', lang)} [F]`}</span>
                    </button>

                  <button
                    onClick={() => { onOpenShop(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-white/10 hover:border-red-500/50 bg-white/5 hover:bg-red-500/20 text-white flex items-center space-x-2 text-left transition-all"
                  >
                    <ShoppingBag className="w-4 h-4 text-red-400 shrink-0" />
                    <span className="truncate">{t('shop', lang)}</span>
                  </button>

                  <button
                    onClick={() => { onOpenServiceStation(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 flex items-center space-x-2 text-left transition-all relative"
                  >
                    <Wrench className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="truncate">{t('service_station', lang)}</span>
                    {isAnyPartDying && <span className="w-2 h-2 rounded-full bg-red-500 animate-ping absolute top-1 right-1" />}
                  </button>

                  <button
                    onClick={() => { onOpenMap(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-white/10 hover:border-cyan-500/50 bg-white/5 hover:bg-cyan-500/20 text-white flex items-center space-x-2 text-left transition-all"
                  >
                    <Map className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="truncate">{t('map', lang)} (M)</span>
                  </button>

                  <button
                    onClick={() => { onOpenMusicPlayer(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-pink-500/40 bg-pink-500/10 text-pink-300 flex items-center space-x-2 text-left transition-all hover:bg-pink-500/20"
                  >
                    <Music className="w-4 h-4 text-pink-400 shrink-0 animate-bounce" />
                    <span className="truncate">{t('music', lang)} (G)</span>
                  </button>

                  <button
                    onClick={() => { onOpenTutorial(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-white/10 hover:border-amber-400/50 bg-white/5 hover:bg-amber-500/20 text-white flex items-center space-x-2 text-left transition-all"
                  >
                    <GraduationCap className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{t('tutorial', lang)}</span>
                  </button>

                  {/* Gyroscope toggle option (only if powered & mounted) */}
                  {gameState.isBoardPowered && gameState.isMounted && (
                    <button
                      onClick={() => {
                        setGameState((prev) => {
                          const willBeEnabled = !(prev.isGyroEnabled ?? true);
                          return {
                            ...prev,
                            isGyroEnabled: willBeEnabled,
                            gyroDisabledTimestamp: willBeEnabled ? prev.gyroDisabledTimestamp : performance.now(),
                          };
                        });
                        setShowQuickMenu(false);
                      }}
                      className={`col-span-2 p-2 rounded-xl border flex items-center justify-between text-left transition-all ${
                        gameState.isGyroEnabled ?? true
                          ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300 hover:bg-emerald-900/50'
                          : 'bg-amber-950/40 border-amber-500/70 text-amber-300 hover:bg-amber-900/50'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <Compass className="w-4 h-4 text-amber-400" />
                        <span>{t('gyroscope', lang)}</span>
                      </div>
                      <span className="font-bold text-[10px] uppercase px-2 py-0.5 rounded bg-black/60 border border-white/10">
                        {(gameState.isGyroEnabled ?? true) ? t('enabled', lang) : t('disabled', lang)}
                      </span>
                    </button>
                  )}

                  <button
                    onClick={() => { onOpenChallenges(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 flex items-center space-x-2 text-left transition-all relative"
                  >
                    <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{t('challenges', lang)}</span>
                    {pendingQuestsCount > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-black text-[9px] font-black absolute top-1 right-1">
                        {pendingQuestsCount}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => { onOpenDevHub(); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-white/10 hover:border-emerald-500/50 bg-white/5 hover:bg-emerald-500/20 text-white flex items-center space-x-2 text-left transition-all"
                  >
                    <Code2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="truncate">{t('dev_hub', lang)}</span>
                  </button>

                  <button
                    onClick={() => {
                      if (onOpenDataOptimizer) {
                        onOpenDataOptimizer();
                      } else {
                        setGameState((prev) => ({ ...prev, showDataOptimizerModal: true }));
                      }
                      setShowQuickMenu(false);
                    }}
                    className="p-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 flex items-center space-x-2 text-left transition-all cursor-pointer shadow-[0_0_10px_rgba(6,182,212,0.2)]"
                  >
                    <Database className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="truncate">{t('data_optimizer_btn', lang)}</span>
                  </button>

                  <button
                    onClick={() => {
                      if (onOpenLoginModal) {
                        onOpenLoginModal();
                      } else {
                        setGameState((prev) => ({ ...prev, showLoginModal: true }));
                      }
                      setShowQuickMenu(false);
                    }}
                    className="p-2 rounded-xl border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 flex items-center space-x-2 text-left transition-all cursor-pointer"
                  >
                    <User className="w-4 h-4 text-purple-400 shrink-0" />
                    <span className="truncate">{t('pilot', lang)} & {t('username', lang)}</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowLanguageMenu((p) => !p);
                      setShowQuickMenu(false);
                    }}
                    className="p-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 flex items-center space-x-2 text-left transition-all cursor-pointer"
                  >
                    <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="truncate">{t('language', lang)} ({SUPPORTED_LANGUAGES.find(l => l.code === (gameState.language || 'fr'))?.flag || '🇫🇷'})</span>
                  </button>

                  <button
                    onClick={() => { setShowControls((prev) => !prev); setShowQuickMenu(false); }}
                    className="p-2 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300 flex items-center space-x-2 text-left transition-all"
                  >
                    <Keyboard className="w-4 h-4 text-fuchsia-300 shrink-0" />
                    <span className="truncate">{t('controls', lang)} (H)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

        {/* TIME OF DAY & BATTERY GAUGE (ULTRA COMPACT NYC EDITION) */}
        <div className="flex flex-col items-center bg-slate-950/85 backdrop-blur-md border border-blue-500/30 px-3.5 py-1.5 rounded-2xl space-y-1 shadow-lg max-w-sm">
          
          {/* Top Row: Mini Time Selector Pill */}
          <div className="flex items-center space-x-1 bg-white/5 border border-blue-500/20 px-2 py-0.5 rounded-full text-[9px] font-mono font-bold">
            <button
              onClick={() => setTimePreset(8.0)}
              className={`px-1.5 py-0.2 rounded-full flex items-center space-x-1 transition-all cursor-pointer ${
                isMorning ? 'bg-sky-400 text-slate-950 font-black shadow-[0_0_8px_rgba(56,189,248,0.8)]' : 'text-white/60 hover:text-white'
              }`}
              title="Matin 08:00"
            >
              <Sunrise className="w-2.5 h-2.5" />
              <span>08:00</span>
            </button>

            <button
              onClick={() => setTimePreset(13.0)}
              className={`px-1.5 py-0.2 rounded-full flex items-center space-x-1 transition-all cursor-pointer ${
                gameState.timeOfDay >= 12 && gameState.timeOfDay < 18 ? 'bg-white text-slate-950 font-black shadow-[0_0_8px_rgba(255,255,255,0.8)]' : 'text-white/60 hover:text-white'
              }`}
              title="Midi 13:00"
            >
              <Sun className="w-2.5 h-2.5" />
              <span>13:00</span>
            </button>

            <button
              onClick={() => setTimePreset(22.0)}
              className={`px-1.5 py-0.2 rounded-full flex items-center space-x-1 transition-all cursor-pointer ${
                isNight ? 'bg-blue-600 text-white font-black shadow-[0_0_8px_rgba(37,99,235,0.8)]' : 'text-white/60 hover:text-white'
              }`}
              title="Nuit 22:00"
            >
              <Moon className="w-2.5 h-2.5" />
              <span>22:00</span>
            </button>

            <span className="text-white/20">|</span>

            <button
              onClick={toggleAutoCycle}
              className={`px-1.5 py-0.2 rounded-full uppercase transition-all cursor-pointer text-[8px] ${
                gameState.isDayNightAutoCycle ? 'bg-blue-500/30 border border-sky-400 text-sky-200' : 'text-white/40 hover:text-white'
              }`}
              title="Cycle Automatique Jour/Nuit (Touche K)"
            >
              {gameState.isDayNightAutoCycle ? 'AUTO [K]' : 'FIXE [K]'}
            </button>
          </div>

          {/* Center Row: Model Name & Slim Battery Gauge with Range */}
          <div className="flex items-center space-x-2.5 w-full justify-between font-mono text-[10px]">
            <div className="flex items-center space-x-1 font-bold text-white truncate max-w-[110px]">
              <span className="truncate">{currentBoard.name}</span>
            </div>

            {/* Slim Battery Bar */}
            <div className="flex items-center space-x-1.5">
              <div className={`w-28 sm:w-36 h-2 bg-slate-900 rounded-full overflow-hidden border relative ${
                gameState.isCharging
                  ? 'border-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.8)]'
                  : batteryRatio < 0.10
                  ? 'border-red-500 shadow-[0_0_10px_rgba(239,68,68,0.9)]'
                  : 'border-blue-500/30'
              }`}>
                <div 
                  className={`h-full transition-all duration-300 ${
                    gameState.isCharging
                      ? 'bg-gradient-to-r from-blue-500 via-sky-400 to-white animate-pulse'
                      : batteryRatio < 0.15
                      ? 'bg-red-500 animate-pulse'
                      : 'bg-gradient-to-r from-blue-600 to-sky-400'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, batteryRatio * 100))}%` }}
                />
              </div>

              <span className={`font-black text-[10px] min-w-[28px] text-right ${
                gameState.isCharging ? 'text-sky-300 animate-pulse' : batteryRatio < 0.15 ? 'text-red-400 font-black' : 'text-white'
              }`}>
                {Math.round(batteryRatio * 100)}%
              </span>
            </div>

            <div className="text-[9px] text-sky-300/80 font-bold shrink-0">
              {estimatedRangeKm.toFixed(0)}/{effectiveStats.totalMaxAutonomy.toFixed(0)} KM
            </div>
          </div>

          {/* Bottom Row: Compact Health & Parts Condition Strip */}
          <div className="flex items-center space-x-2 text-[8px] font-mono text-white/60 bg-black/40 border border-blue-500/10 px-2 py-0.5 rounded-full">
            <span className="font-bold text-blue-200">
              ♥ Santé: <strong className={(gameState.boardHealth ?? 100) < 30 ? 'text-red-400' : 'text-sky-300'}>{gameState.boardHealth ?? 100}%</strong>
            </span>
            <span className="text-white/20">•</span>
            <span>Pouss: <strong className="text-white">{Math.round(parts.thruster)}%</strong></span>
            <span className="text-white/20">•</span>
            <span>Lév: <strong className="text-white">{Math.round(parts.levitation)}%</strong></span>
            <span className="text-white/20">•</span>
            <span>Cpl: <strong className="text-white">{Math.round(parts.coupling)}%</strong></span>
          </div>

        </div>

        {/* CAPITAL, QUESTS & WEATHER */}
        <div className="flex items-center space-x-3">
          {/* Quêtes & Défis Quick Button */}
          <button
            onClick={onOpenChallenges}
            className="bg-black/60 hover:bg-amber-950/40 backdrop-blur-md border border-amber-500/40 hover:border-amber-400 rounded-2xl px-3.5 py-2 flex items-center space-x-2.5 transition-all shadow-[0_0_15px_rgba(245,158,11,0.2)] relative cursor-pointer"
            title={t('challenges', lang)}
          >
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Trophy className="w-4 h-4" />
            </div>
            <div className="text-left hidden sm:block">
              <div className="text-[9px] uppercase tracking-wider text-amber-300 font-bold flex items-center space-x-1">
                <span>{t('challenges', lang)}</span>
              </div>
              <div className="text-xs font-mono font-bold text-white">
                {pendingQuestsCount > 0 ? (
                  <span className="text-amber-300 font-extrabold animate-pulse">{pendingQuestsCount} !</span>
                ) : (
                  <span className="text-white/60">{t('active_log', lang)}</span>
                )}
              </div>
            </div>
            {pendingQuestsCount > 0 && (
              <span className="w-3 h-3 bg-amber-400 rounded-full animate-ping shadow-[0_0_8px_#f59e0b]" />
            )}
          </button>

          {/* Weather Toggle */}
          <button
            onClick={toggleWeather}
            className="bg-black/50 backdrop-blur-md border border-white/10 hover:border-white/30 px-3.5 py-3 rounded-2xl flex items-center space-x-2 transition-all cursor-pointer"
            title={t('weather', lang)}
          >
            {gameState.weather === 'clear' && <Sun className="w-5 h-5 text-amber-400" />}
            {gameState.weather === 'rain' && <CloudRain className="w-5 h-5 text-blue-400" />}
            {gameState.weather === 'fog' && <CloudFog className="w-5 h-5 text-slate-400" />}
            <span className="text-xs font-mono capitalize text-white/80">{gameState.weather}</span>
          </button>

          {/* Insurance Subscription Button */}
          <button
            onClick={() => onOpenInsurance ? onOpenInsurance() : setGameState((p) => ({ ...p, showInsuranceModal: true }))}
            className={`px-3 py-1.5 rounded-2xl border flex items-center space-x-2 transition-all cursor-pointer backdrop-blur-md shadow-md ${
              gameState.subscriptionTier
                ? 'bg-gradient-to-r from-emerald-950/80 to-cyan-950/80 border-emerald-500/50 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                : 'bg-black/50 border-white/10 hover:border-white/30 text-white/80'
            }`}
            title={t('insurance', lang)}
          >
            <ShieldCheck className={`w-5 h-5 ${gameState.subscriptionTier ? 'text-emerald-400 animate-pulse' : 'text-zinc-400'}`} />
            <div className="text-left hidden sm:block">
              <div className="text-[8px] uppercase tracking-wider text-white/50">{t('insurance', lang)}</div>
              <div className="text-xs font-mono font-bold">
                {gameState.subscriptionTier && INSURANCE_PLANS[gameState.subscriptionTier]
                  ? INSURANCE_PLANS[gameState.subscriptionTier].badge
                  : t('activate', lang)}
              </div>
            </div>
          </button>

          {/* Language Selector Button & Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowLanguageMenu((prev) => !prev)}
              className="bg-black/60 backdrop-blur-md border border-cyan-500/40 hover:border-cyan-300 px-2.5 py-1.5 rounded-2xl flex items-center space-x-1.5 transition-all cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.25)] hover:scale-105"
              title={`${t('language', lang)} (${(gameState.language || 'fr').toUpperCase()})`}
            >
              <span className="text-base leading-none">
                {SUPPORTED_LANGUAGES.find((l) => l.code === (gameState.language || 'fr'))?.flag || '🇫🇷'}
              </span>
              <span className="text-xs font-mono font-bold text-cyan-300 uppercase hidden sm:inline">
                {gameState.language || 'fr'}
              </span>
              <ChevronDown className="w-3 h-3 text-cyan-400" />
            </button>

            {showLanguageMenu && (
              <div className="absolute right-0 top-full mt-2 w-48 bg-slate-950/95 border border-cyan-500/40 rounded-2xl shadow-[0_0_30px_rgba(0,0,0,0.8)] backdrop-blur-xl p-2 z-50 animate-in fade-in zoom-in-95 duration-150 pointer-events-auto">
                <div className="text-[10px] font-mono font-bold text-cyan-400/80 px-2 py-1 uppercase tracking-wider border-b border-white/10 mb-1 flex items-center space-x-1">
                  <Globe className="w-3 h-3" />
                  <span>{t('language', lang)}</span>
                </div>
                <div className="space-y-1">
                  {SUPPORTED_LANGUAGES.map((item) => (
                    <button
                      key={item.code}
                      onClick={() => {
                        setStoredLanguage(item.code);
                        setGameState((p) => ({ ...p, language: item.code }));
                        setShowLanguageMenu(false);
                        audioEngine.playChime();
                      }}
                      className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-mono font-semibold flex items-center justify-between transition-all cursor-pointer ${
                        (gameState.language || 'fr') === item.code
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                          : 'text-white/70 hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center space-x-2">
                        <span>{item.flag}</span>
                        <span>{item.nativeName}</span>
                      </span>
                      {(gameState.language || 'fr') === item.code && <Check className="w-3.5 h-3.5 text-cyan-400" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Pilot Account & Username Change Button */}
          <button
            onClick={() => {
              if (onOpenLoginModal) {
                onOpenLoginModal();
              } else {
                setGameState((prev) => ({ ...prev, showLoginModal: true }));
              }
            }}
            className="bg-black/60 backdrop-blur-md border border-purple-500/40 hover:border-purple-300 px-3 py-1.5 rounded-2xl flex items-center space-x-2 transition-all cursor-pointer shadow-[0_0_15px_rgba(168,85,247,0.25)] hover:scale-105"
            title={t('pilot_profile', lang)}
          >
            <div className="w-6 h-6 rounded-lg bg-purple-600/40 border border-purple-400/60 flex items-center justify-center text-purple-300">
              <User className="w-3.5 h-3.5" />
            </div>
            <div className="text-left hidden sm:block">
              <div className="text-[8px] uppercase tracking-wider text-purple-300/80 font-mono">{t('pilot', lang)}</div>
              <div className="text-xs font-mono font-bold text-white truncate max-w-[90px]">
                {gameState.currentUserAccount || t('guest', lang)}
              </div>
            </div>
            <Edit3 className="w-3 h-3 text-purple-400 hover:text-cyan-300 ml-0.5" />
          </button>

          {/* Money Display */}
          <div className="bg-black/60 backdrop-blur-md border border-white/20 rounded-xl px-3 py-1.5 flex items-center space-x-2 shadow-md">
            <div className="text-right">
              <div className="text-[8px] uppercase tracking-wider text-white/40">{t('capital', lang)}</div>
              <div className="text-sm font-mono text-white font-bold">{Number(gameState.money).toFixed(2)} $</div>
            </div>
            <div className="w-6 h-6 bg-red-600/30 border border-red-500/50 rounded-md flex items-center justify-center text-red-400 font-bold text-xs">
              $
            </div>
          </div>
        </div>

      </div>

      {/* INSURANCE SUBSCRIPTION NOTIFICATION TOAST */}
      {gameState.subscriptionNoticeToast && (
        <div className="self-center bg-cyan-950/95 text-cyan-200 font-mono font-bold px-6 py-3 rounded-2xl border border-cyan-400 shadow-[0_0_30px_rgba(6,182,212,0.8)] animate-fade-in pointer-events-auto flex items-center space-x-3 max-w-2xl text-xs md:text-sm">
          <ShieldCheck className="w-6 h-6 text-cyan-400 shrink-0 animate-pulse" />
          <span className="flex-1">{gameState.subscriptionNoticeToast}</span>
          <div className="flex items-center space-x-2 shrink-0">
            {gameState.subscriptionTier && (
              <button
                onClick={() => setGameState((prev) => ({ ...prev, showInsuranceModal: true, subscriptionNoticeToast: null }))}
                className="px-2.5 py-1 bg-cyan-500/30 hover:bg-cyan-500/50 text-cyan-200 rounded-lg text-xs cursor-pointer border border-cyan-400/50 font-bold"
              >
                Gérer / Annuler
              </button>
            )}
            <button
              onClick={() => setGameState((prev) => ({ ...prev, subscriptionNoticeToast: null }))}
              className="px-2.5 py-1 bg-cyan-900/60 hover:bg-cyan-800 text-cyan-300 rounded-lg text-xs cursor-pointer border border-cyan-400/30"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* RAGDOLL / CHARGING / LOW BATTERY STATUS TOASTS */}
      {gameState.isRagdoll && (
        <div className="self-center bg-red-600/90 text-white font-mono font-bold px-6 py-2.5 rounded-full border border-red-400 shadow-[0_0_25px_rgba(239,68,68,0.8)] animate-bounce uppercase tracking-wider text-sm pointer-events-auto">
          ⚠️ PERTE D'ÉQUILIBRE ! CHUTE EN RAGDOLL...
        </div>
      )}

      {gameState.isCharging && (
        <button
          onClick={() => onOpenChargingTerminal?.()}
          className="self-center bg-gradient-to-r from-cyan-600 via-emerald-600 to-cyan-600 hover:scale-105 text-white font-mono font-bold px-6 py-2.5 rounded-full border-2 border-cyan-300 shadow-[0_0_30px_rgba(6,182,212,0.8)] animate-pulse uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-3 cursor-pointer transition-transform"
          title="Ouvrir la borne de recharge EV"
        >
          <span>⚡ RECHARGE EN COURS ({Math.round(gameState.chargingProgress * 100)}%)</span>
          <span className="bg-black/40 px-3 py-1 rounded-full text-xs text-cyan-200 border border-cyan-300/30 font-semibold hidden sm:inline">
            {Math.max(0, currentBoard.autonomyKm - gameState.currentBatteryKm).toFixed(1)} KM RESTANTS (OUVRIR LA BORNE)
          </span>
        </button>
      )}

      {!gameState.isCharging && !gameState.isRagdoll && gameState.currentBatteryKm <= 0 && gameState.isMounted && (
        <div className="self-center bg-red-900/90 text-white font-mono font-bold px-6 py-2.5 rounded-full border border-red-500 shadow-[0_0_30px_rgba(239,68,68,0.9)] animate-bounce uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-2">
          <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0" />
          <span>⚠️ BATTERIE ÉPUISÉE (0 KM) ! VOTRE HOVERBOARD EST À SEC. APPUYEZ SUR [E] POUR MARCHER.</span>
        </div>
      )}

      {!gameState.isCharging && !gameState.isRagdoll && batteryRatio < 0.10 && gameState.currentBatteryKm > 0 && (
        <div className="self-center bg-amber-600/90 text-white font-mono font-bold px-6 py-2.5 rounded-full border border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.8)] animate-pulse uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-2">
          <AlertTriangle className="w-5 h-5 text-amber-200 flex-shrink-0" />
          <span>⚡ ALERTE BATTERIE FAIBLE (&lt; 10%) ! DIRIGEZ-VOUS VERS UNE BORNE DE RECHARGE.</span>
        </div>
      )}

      {/* AUTOPILOT HUD BANNER (EXCLUSIVEMENT EN VILLE) */}
      {gameState.isAutopilotOn && (() => {
        const apModule = String(gameState.autopilotModules?.[gameState.equippedHoverboardId] || 'basic').toUpperCase();
        const isTurnLeft = gameState.autopilotQueuedTurn === 'left' || gameState.autopilotLane === 'left';
        const isTurnRight = gameState.autopilotQueuedTurn === 'right' || gameState.autopilotLane === 'right';

        return (
          <div className="self-center bg-slate-950/95 text-white font-mono border-2 border-cyan-400 px-5 py-3 rounded-2xl shadow-[0_0_35px_rgba(6,182,212,0.7)] backdrop-blur-xl pointer-events-auto flex flex-col md:flex-row items-center space-y-2 md:space-y-0 md:space-x-3.5 animate-in fade-in duration-200 max-w-4xl">
            
            {/* City Header & Speed Regulation */}
            <div className="flex items-center space-x-2.5 shrink-0">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-300 shadow-[0_0_12px_rgba(6,182,212,0.5)]">
                <Compass className="w-4 h-4 text-cyan-300 animate-spin" />
              </div>
              <div className="flex flex-col text-left">
                <div className="flex items-center space-x-1.5">
                  <span className="font-black text-xs uppercase tracking-wider text-cyan-200">
                    {t('city_autopilot_title', lang)}
                  </span>
                  <span className="px-1.5 py-0.2 rounded bg-cyan-500/30 text-cyan-200 border border-cyan-400/40 text-[9px] font-bold">
                    {apModule}
                  </span>
                </div>
                <span className="text-[10px] text-emerald-300 font-mono font-bold">
                  {t('city_speed_limit', lang)}
                </span>
              </div>
            </div>

            {/* City Turn & Intersection Direction Controls */}
            <div className="flex items-center space-x-1.5 bg-black/60 border border-cyan-500/40 rounded-xl p-1 shadow-inner">
              {/* Left Turn [C] */}
              <button
                onClick={() => {
                  setGameState((prev) => ({
                    ...prev,
                    autopilotLane: 'left',
                    autopilotQueuedTurn: 'left',
                    autopilotStatusMsg: t('turn_signal_left', lang),
                  }));
                  audioEngine.playChime();
                }}
                className={`px-3 py-1 rounded-lg font-bold text-[11px] uppercase transition-all flex items-center space-x-1 cursor-pointer ${
                  isTurnLeft
                    ? 'bg-cyan-500 text-black shadow-[0_0_12px_rgba(6,182,212,0.9)]'
                    : 'text-white/60 hover:text-white hover:bg-white/10'
                }`}
                title="Virage / Voie Gauche [C]"
              >
                <span>{t('city_turn_left', lang)}</span>
              </button>

              {/* Straight Ahead */}
              <button
                onClick={() => {
                  setGameState((prev) => ({
                    ...prev,
                    autopilotLane: 'right',
                    autopilotQueuedTurn: null,
                    autopilotStatusMsg: "🤖 Autopilot Ville: Tout Droit (Maintien Voie Droite)",
                  }));
                  audioEngine.playChime();
                }}
                className="px-2.5 py-1 rounded-lg font-bold text-[10px] uppercase bg-white/5 hover:bg-white/15 text-white/70 hover:text-white transition-all cursor-pointer"
                title="Continuer tout droit"
              >
                <span>{t('city_go_straight', lang)}</span>
              </button>

              {/* Right Turn [Z] */}
              <button
                onClick={() => {
                  setGameState((prev) => ({
                    ...prev,
                    autopilotLane: 'right',
                    autopilotQueuedTurn: 'right',
                    autopilotStatusMsg: t('turn_signal_right', lang),
                  }));
                  audioEngine.playChime();
                }}
                className={`px-3 py-1 rounded-lg font-bold text-[11px] uppercase transition-all flex items-center space-x-1 cursor-pointer ${
                  isTurnRight
                    ? 'bg-cyan-500 text-black shadow-[0_0_12px_rgba(6,182,212,0.9)]'
                    : 'text-white/60 hover:text-white hover:bg-white/10'
                }`}
                title="Virage / Voie Droite [Z]"
              >
                <span>{t('city_turn_right', lang)}</span>
              </button>
            </div>

            {/* City GPS / Destination Waypoint Step */}
            {gameState.pinnedWaypoint && (
              <div className="flex items-center space-x-1.5 bg-black/60 border border-amber-500/40 rounded-xl px-3 py-1">
                <Pin className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-[10px] font-bold text-amber-300 max-w-[120px] truncate">
                  {gameState.pinnedWaypoint.name || 'GPS Cible'}
                </span>
              </div>
            )}

            {/* Safety Distance (ACC) */}
            <div className="flex items-center space-x-1 text-xs bg-black/60 px-2 py-1.5 rounded-xl border border-cyan-500/30 hidden sm:flex">
              <span className="text-cyan-300 font-bold text-[10px]">ACC:</span>
              {[15, 25, 40].map((dist) => (
                <button
                  key={dist}
                  onClick={() => setGameState(prev => ({ ...prev, autopilotSafetyDistance: dist }))}
                  className={`px-1.5 py-0.5 rounded font-bold text-[10px] transition cursor-pointer ${
                    (gameState.autopilotSafetyDistance ?? 25) === dist
                      ? 'bg-cyan-600 text-white shadow-[0_0_8px_rgba(6,182,212,0.8)]'
                      : 'bg-black/55 text-white/70 hover:bg-white/10'
                  }`}
                >
                  {dist}m
                </button>
              ))}
            </div>

            {/* Status Message */}
            <div className="text-[11px] text-cyan-200 font-bold bg-black/60 px-3 py-1 rounded-lg border border-cyan-500/30 max-w-xs truncate">
              {gameState.autopilotStatusMsg || t('city_navigation_active', lang)}
            </div>

            {/* Stop Button */}
            <button
              onClick={() => {
                audioEngine.playAutopilotStop();
                setGameState((prev) => ({
                  ...prev,
                  isAutopilotOn: false,
                  isCruiseControlOn: false,
                  throttlePercent: 0,
                  autopilotStatusMsg: "🛑 Autopilot Désactivé — Arrêt du hoverboard (2s)",
                }));
              }}
              className="px-3 py-1.5 bg-red-600/80 hover:bg-red-600 text-white font-bold text-xs uppercase rounded-xl border border-red-400 transition-all cursor-pointer shadow-md shrink-0"
              title="Désactiver l'Autopilot (Touche S ou P)"
            >
              Arrêter [S]
            </button>
          </div>
        );
      })()}

      {/* SERVICE STATION AND PARTS WARNINGS */}
      {!gameState.isCharging && !gameState.isRagdoll && gameState.isNearServiceStation && (
        <button
          onClick={() => onOpenChargingTerminal?.()}
          className="self-center bg-gradient-to-r from-cyan-600 via-emerald-600 to-cyan-600 text-white font-mono font-bold px-6 py-2.5 rounded-full border-2 border-emerald-300 shadow-[0_0_30px_rgba(52,211,153,0.8)] animate-bounce uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-2.5 cursor-pointer hover:scale-105 transition-transform"
        >
          <Zap className="w-5 h-5 text-yellow-300 animate-pulse shrink-0" />
          <span>⚡ BORNE DE RECHARGE EV À PROXIMITÉ ! CLIQUEZ POUR BRANCHER ET RECHARGER (800V)</span>
        </button>
      )}

      {!gameState.isCharging && !gameState.isRagdoll && isAnyPartDying && (
        <div className="self-center bg-red-600/95 text-white font-mono font-bold px-6 py-2.5 rounded-full border border-red-400 shadow-[0_0_25px_rgba(239,68,68,0.8)] animate-pulse uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-2">
          <AlertTriangle className="w-5 h-5 text-yellow-300 shrink-0" />
          <span>⚠️ ALERTE COMPOSANT TRÈS USÉ (&lt; 30%) ! RENDRE VISITE À UNE STATION DE RECHARGE (CLÉ CYAN).</span>
        </div>
      )}

      {!gameState.isCharging && !gameState.isRagdoll && !isAnyPartDying && (gameState.boardHealth ?? 100) < 60 && (
        <div className="self-center bg-amber-600/95 text-white font-mono font-bold px-6 py-2.5 rounded-full border border-amber-400 shadow-[0_0_25px_rgba(245,158,11,0.8)] animate-pulse uppercase tracking-wider text-xs md:text-sm pointer-events-auto flex items-center space-x-2">
          <Wrench className="w-5 h-5 text-amber-200 shrink-0" />
          <span>🔧 CHÂSSIS ENDOMMAGÉ ({gameState.boardHealth}%) ! ROULEZ JUSQU'À L'ATELIER DE LA STATION-SERVICE POUR RÉPARER VOS COMPOSANTS.</span>
        </div>
      )}

      {/* BOTTOM BAR */}
      <div className="flex justify-between items-end pointer-events-auto">
        
        {/* SESSION DISTANCE & RANGE ESTIMATOR */}
        <div className="flex items-center space-x-3">
          {/* SESSION DISTANCE */}
          <div className="bg-black/50 backdrop-blur-md border border-white/10 px-4 py-2.5 rounded-2xl">
            <div className="text-[10px] uppercase tracking-[0.2em] text-white/40 font-semibold mb-0.5">Distance Session</div>
            <div className="text-2xl font-mono font-bold text-white">
              {gameState.sessionDistanceKm.toFixed(2)} <span className="text-xs text-white/40 font-normal">km</span>
            </div>
          </div>

          {/* RANGE ESTIMATOR WIDGET */}
          <div className="bg-black/60 backdrop-blur-md border border-cyan-500/30 px-4 py-2.5 rounded-2xl flex items-center space-x-3 shadow-[0_0_15px_rgba(6,182,212,0.15)]">
            <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-cyan-400">
              <Navigation className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <div className="text-[9px] uppercase tracking-[0.2em] text-cyan-300 font-bold flex items-center space-x-1.5">
                <span>ESTIMATEUR PORTÉE</span>
                {hasHelmet && (
                  <span className="px-1.5 py-0.2 bg-amber-500/20 text-amber-300 rounded text-[8px] border border-amber-400/40 font-mono">
                    Éco +15%
                  </span>
                )}
              </div>
              <div className="text-lg font-mono font-bold text-white flex items-baseline space-x-2">
                <span>{estimatedRangeKm.toFixed(1)} <span className="text-xs text-cyan-300 font-normal">KM MAX</span></span>
                <span className="text-xs font-mono text-white/50 border-l border-white/10 pl-2">
                  ⏱️ {estimatedTimeMin}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="absolute bottom-3 left-1/2 transform -translate-x-1/2 flex flex-col items-center space-y-2 pointer-events-auto">
          {/* SPEEDOMETER & OVERDRIVE DISCHARGE GAUGE & COCKPIT CONSOLE - ALWAYS VISIBLE */}
          <div className="flex flex-col items-center pointer-events-auto">
            {/* COMPACT INTEGRATED COCKPIT CONSOLE */}
            <div className="flex flex-col items-center space-y-1.5 bg-black/85 border border-cyan-500/40 px-4 py-2 rounded-2xl backdrop-blur-md shadow-2xl">
              
              {/* Top Status & Mount Bar */}
              {!gameState.isMounted ? (
                <div className="flex items-center space-x-2 text-xs font-mono font-bold text-cyan-300">
                  <Footprints className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                  <span>MODE MARCHE (À PIED)</span>
                  <span className="text-white/20">|</span>
                  <button
                    onClick={() => {
                      setGameState((prev) => {
                        const nextPower = !(prev.isBoardPowered ?? true);
                        return { ...prev, isBoardPowered: nextPower };
                      });
                    }}
                    className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold uppercase transition-all flex items-center space-x-1 ${
                      gameState.isBoardPowered
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-amber-500/20 border-amber-400 text-amber-300 animate-pulse hover:bg-amber-500/30'
                    }`}
                  >
                    <Power className="w-3 h-3" />
                    <span>{gameState.isBoardPowered ? 'Allumé [F]' : 'Éteint [F]'}</span>
                  </button>
                  
                  <button
                    onClick={() => {
                      setGameState((prev) => {
                        if (prev.currentBatteryKm <= 0) return prev;
                        return { ...prev, isMounted: true, isBoardPowered: true };
                      });
                    }}
                    className="px-2.5 py-0.5 rounded-lg border border-cyan-400 bg-cyan-500/30 text-cyan-300 hover:bg-cyan-400 hover:text-black font-mono font-bold text-[10px] uppercase transition-all shadow-[0_0_12px_rgba(6,182,212,0.5)] animate-pulse flex items-center space-x-1"
                  >
                    <Footprints className="w-3 h-3" />
                    <span>Remonter [E]</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center space-x-2 text-[10px] font-mono font-bold text-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span>HOVERBOARD ACTIF</span>
                  <span className="text-white/30">|</span>
                  <button
                    onClick={() => {
                      setGameState((prev) => ({ ...prev, isMounted: false }));
                    }}
                    className="text-cyan-300 hover:text-white underline cursor-pointer"
                  >
                    Descendre à pied [E]
                  </button>
                  <span className="text-white/30">|</span>
                  <button
                    onClick={() => {
                      setGameState((prev) => ({ ...prev, isBoardPowered: false, isMounted: false }));
                    }}
                    className="text-red-400 hover:text-red-300 underline cursor-pointer"
                  >
                    Éteindre [F]
                  </button>
                </div>
              )}

              {/* Main Cockpit Row: Overdrive (Left) | Speedometer (Center) | Throttle (Right) */}
              <div className="flex items-center space-x-3.5 pt-0.5">
                
                {/* Left: Compact Overdrive Gauge (Blue / White Glow) */}
                <button
                  onClick={() => setGameState((prev) => ({ ...prev, isOverdriveActive: !prev.isOverdriveActive }))}
                  className={`px-2.5 py-1 rounded-xl border transition-all duration-200 flex flex-col items-center space-y-0.5 shadow-md cursor-pointer ${
                    gameState.isOverdriveActive
                      ? 'bg-blue-600/30 border-white shadow-[0_0_20px_rgba(59,130,246,0.8)] animate-pulse'
                      : 'bg-black/50 border-blue-500/20 hover:border-sky-400/50 hover:bg-blue-500/10'
                  }`}
                  title="Cliquer ou Maintenir [MAJ / SHIFT] pour le Boost Overdrive"
                >
                  <div className="flex items-center space-x-1 text-[9px] font-mono font-bold tracking-wider">
                    <Flame className={`w-3 h-3 ${gameState.isOverdriveActive ? 'text-white animate-bounce' : 'text-sky-400'}`} />
                    <span className={gameState.isOverdriveActive ? 'text-white font-extrabold' : 'text-blue-200'}>
                      {gameState.isOverdriveActive ? 'OVERDRIVE' : 'BOOST [MAJ]'}
                    </span>
                    <span className="text-sky-300 font-mono text-[9px]">
                      {Math.round(overdriveEnergyRatio * 100)}%
                    </span>
                  </div>
                  <div className="w-32 h-2 bg-slate-900 rounded-full overflow-hidden border border-blue-500/40 relative shadow-inner">
                    <div
                      className={`h-full transition-all duration-100 ${
                        gameState.isOverdriveActive
                          ? 'bg-gradient-to-r from-blue-600 via-sky-400 to-white shadow-[0_0_12px_#38bdf8]'
                          : overdriveEnergyRatio < 0.25
                          ? 'bg-blue-400'
                          : 'bg-gradient-to-r from-blue-600 to-sky-400'
                      }`}
                      style={{ width: `${overdriveEnergyRatio * 100}%` }}
                    />
                  </div>
                </button>

                {/* Center: Compact Speedometer & Odometer (Blue / White) - Always Readable */}
                <div className="flex flex-col items-center px-3 border-x border-blue-500/30">
                  <div className="flex items-baseline space-x-1 -my-0.5">
                    <span className={`text-4xl font-mono font-black italic tracking-tighter transition-all ${
                      gameState.isOverdriveActive ? 'text-white drop-shadow-[0_0_18px_#38bdf8]' : 'text-white drop-shadow-[0_0_12px_rgba(59,130,246,0.7)]'
                    }`}>
                      {Math.round(gameState.playerSpeedKmh)}
                    </span>
                    <span className="text-xs font-bold text-sky-400 tracking-wider">KM/H</span>
                  </div>
                  <div className="text-[9px] font-mono text-blue-100 flex items-center space-x-1.5 font-semibold">
                    <span className="text-sky-300">{formattedTime}</span>
                    <span className="text-blue-400">•</span>
                    <span>{gameState.totalOdometerKm.toFixed(2)} KM</span>
                  </div>
                </div>

                {/* Right: Compact Throttle Gauge (Blue & White) */}
                <div className="bg-slate-950/80 border border-blue-500/40 hover:border-sky-300 px-3 py-1.5 rounded-xl flex flex-col items-center space-y-1 shadow-md transition-all">
                  <div className="flex items-center justify-between w-full space-x-2 text-[9px] font-mono font-bold tracking-wider">
                    <div className="flex items-center space-x-1.5">
                      <span className="text-sky-300">GAZ</span>
                      {gameState.isCruiseControlOn && (
                        <span className="bg-blue-500/20 text-white border border-blue-400/60 px-1 py-0.2 rounded text-[8px] animate-pulse">
                          [R] CRUISE
                        </span>
                      )}
                      {currentBoard.accTier && currentBoard.accTier !== 'none' && (
                        <span className="bg-blue-600/20 text-sky-200 border border-blue-400/40 px-1 py-0.2 rounded text-[8px]" title="ACC (Régulateur Adaptatif) Actif - Freinage automatique anti-collision à 15m/30m">
                          🛡️ ACC {currentBoard.accTier === 'advanced' ? '30m' : '15m'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setGameState((prev) => {
                            if (prev.isCruiseControlOn) {
                              return { ...prev, throttlePercent: 0, cruiseSpeedKmh: Math.max(5, (prev.cruiseSpeedKmh ?? 25) - 5) };
                            }
                            return { ...prev, throttlePercent: Math.max(-50, (prev.throttlePercent ?? 0) - 10) };
                          });
                        }}
                        className={`w-5 h-5 rounded flex items-center justify-center font-bold text-xs transition-colors cursor-pointer ${
                          gameState.isCruiseControlOn 
                            ? 'bg-blue-600/30 hover:bg-blue-600/50 text-white border border-blue-400/60' 
                            : 'bg-white/10 hover:bg-white/20 text-sky-300 border border-white/10'
                        }`}
                        title={gameState.isCruiseControlOn ? "Diminuer la vitesse de croisière de -5 km/h (Touche -)" : "Diminuer les gaz de -10% (Touche -)"}
                      >
                        -
                      </button>
                      <span className={`font-mono text-[10px] font-black min-w-[42px] text-center ${
                        gameState.isCruiseControlOn 
                          ? 'text-white' 
                          : (gameState.throttlePercent ?? 0) < 0 ? 'text-sky-300' : 'text-white'
                      }`}>
                        {gameState.isCruiseControlOn ? `${Math.round(gameState.cruiseSpeedKmh ?? 25)} KM` : ((gameState.throttlePercent ?? 0) > 0 ? `+${Math.round(gameState.throttlePercent ?? 0)}` : Math.round(gameState.throttlePercent ?? 0)) + '%'}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setGameState((prev) => {
                            if (prev.isCruiseControlOn) {
                              const modeMult = prev.drivingMode === 'sport' ? 1.25 : prev.drivingMode === 'eco' ? 0.85 : 1.0;
                              const cruiseCap = Math.min(550, Math.max(25, Math.round(effectiveStats.totalMaxSpeed * modeMult * 1.6)));
                              return { ...prev, throttlePercent: 0, cruiseSpeedKmh: Math.min(cruiseCap, (prev.cruiseSpeedKmh ?? 25) + 5) };
                            }
                            return { ...prev, throttlePercent: Math.min(100, (prev.throttlePercent ?? 0) + 10) };
                          });
                        }}
                        className={`w-5 h-5 rounded flex items-center justify-center font-bold text-xs transition-colors cursor-pointer ${
                          gameState.isCruiseControlOn 
                            ? 'bg-emerald-500/20 hover:bg-emerald-500/40 text-emerald-300 border border-emerald-500/50' 
                            : 'bg-white/10 hover:bg-white/20 text-cyan-300 border border-white/10'
                        }`}
                        title={gameState.isCruiseControlOn ? "Augmenter la vitesse de croisière de +5 km/h (jusqu'à 550 km/h selon le véhicule)" : "Augmenter les gaz de +10% (Touche +)"}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div 
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const clickX = e.clientX - rect.left;
                      const ratio = Math.max(0, Math.min(1, clickX / rect.width));
                      const newThrottle = Math.round(ratio * 150 - 50);
                      setGameState((prev) => ({
                        ...prev,
                        throttlePercent: newThrottle,
                        isCruiseControlOn: false,
                      }));
                    }}
                    className="w-32 h-3 bg-white/10 rounded-full border border-cyan-500/30 relative overflow-hidden shadow-inner cursor-pointer flex items-center"
                    title="Ajustez la manette des gaz (-50% à +100%). Molette de la souris, clic direct ou touches + / -"
                  >
                    <div className="absolute left-[33.3%] top-0 bottom-0 w-0.5 bg-white/30 z-10" />
                    <div 
                      className={`h-full transition-all duration-150 ease-out relative ${
                        (gameState.throttlePercent ?? 0) < 0 
                          ? 'bg-gradient-to-r from-amber-600 to-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.8)]' 
                          : 'bg-gradient-to-r from-cyan-500 to-emerald-300 shadow-[0_0_10px_rgba(52,211,153,0.7)]'
                      }`}
                      style={{ width: `${Math.max(0, Math.min(100, (((gameState.throttlePercent ?? 0) + 50) / 150) * 100))}%` }}
                    >
                      <div className="absolute right-0 top-0 bottom-0 w-1.5 bg-white rounded-full opacity-90 shadow-[0_0_5px_#fff]" />
                    </div>
                  </div>
                </div>

              </div>

            </div>
          </div>

          {/* Active Orbit Camera Banner */}
          {gameState.mouseState?.isOrbitingCamera && (
            <div className="bg-cyan-950/90 border-2 border-cyan-400 text-cyan-200 px-3 py-1.5 rounded-xl backdrop-blur-md flex items-center space-x-2 shadow-[0_0_15px_rgba(6,182,212,0.5)] animate-pulse">
              <Camera className="w-4 h-4 text-cyan-300" />
              <span className="text-xs font-mono font-black uppercase tracking-wider">CAMÉRA ORBITALE 360°</span>
            </div>
          )}

          {/* TOGGLEABLE KEYBOARD & MOUSE CONTROLS OVERLAY */}
          {showControls ? (
            <>
              {/* MOUSE BALANCE CONTROL INDICATORS */}
              <div className="bg-black/70 border border-white/10 px-2.5 py-1.5 rounded-xl backdrop-blur-md flex items-center space-x-2.5">
                {/* Left Click Sensor */}
                <div className="flex flex-col items-center space-y-0.5">
                  <div className={`w-5 h-7 border-2 rounded transition-all flex items-start justify-center p-0.5 ${
                    gameState.mouseState?.leftDown 
                      ? 'border-red-500 bg-red-500/30 shadow-[0_0_8px_#ef4444]' 
                      : 'border-white/40 bg-white/10'
                  }`}>
                    <div className={`w-full h-1/2 rounded-xs ${gameState.mouseState?.leftDown ? 'bg-red-500' : 'bg-white/40'}`} />
                  </div>
                  <span className="text-[8px] font-bold text-white/60">CLIC G.</span>
                </div>

                {/* Middle Click / Wheel Sensor */}
                <div className="flex flex-col items-center space-y-0.5">
                  <div className={`w-5 h-7 border-2 rounded transition-all flex items-center justify-center p-0.5 ${
                    gameState.mouseState?.middleDown 
                      ? 'border-cyan-400 bg-cyan-500/30 shadow-[0_0_8px_#22d3ee]' 
                      : 'border-white/40 bg-white/10'
                  }`}>
                    <div className={`w-1.5 h-3 rounded-full ${gameState.mouseState?.middleDown ? 'bg-cyan-300' : 'bg-white/40'}`} />
                  </div>
                  <span className="text-[8px] font-bold text-white/60">MOLETTE</span>
                </div>

                {/* Right Click Sensor */}
                <div className="flex flex-col items-center space-y-0.5">
                  <div className={`w-5 h-7 border-2 rounded transition-all flex items-start justify-center p-0.5 ${
                    gameState.mouseState?.rightDown 
                      ? 'border-red-500 bg-red-500/30 shadow-[0_0_8px_#ef4444]' 
                      : 'border-white/40 bg-white/10'
                  }`}>
                    <div className={`w-full h-1/2 rounded-xs ${gameState.mouseState?.rightDown ? 'bg-red-500' : 'bg-white/40'}`} />
                  </div>
                  <span className="text-[8px] font-bold text-white/60">CLIC D.</span>
                </div>
              </div>

              {/* CONTROLS GUIDE OVERLAY */}
              <div className="flex items-center justify-center gap-2 bg-slate-950/90 border border-white/15 px-3.5 py-1.5 rounded-full backdrop-blur-md pointer-events-auto shadow-xl transition-all animate-in fade-in duration-200 text-[11px] max-w-[95vw] overflow-x-auto">
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 rounded font-mono font-bold text-[10px]">CLICS & MOLETTE</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_wasd', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 rounded font-mono font-bold text-[10px]">CTRL + CLIC D.</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_mouse_cam', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 rounded font-mono font-bold text-[10px]">I / O</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_zoom', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-amber-500/20 border border-amber-400/40 text-amber-300 rounded font-mono font-bold text-[10px]">SHIFT</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_boost', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 rounded font-mono font-bold text-[10px]">E</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_mount', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 rounded font-mono font-bold text-[10px]">R</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_cruise', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-purple-500/20 border border-purple-400/40 text-purple-300 rounded font-mono font-bold text-[10px]">Z / C / V</span>
                  <span className="text-[10px] text-purple-300 font-semibold">{t('controls_toggle_lane', lang)}</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-blue-500/20 border border-blue-400/40 text-blue-300 rounded font-mono font-bold text-[10px]">K</span>
                  <span className="text-[10px] text-zinc-300">Heure / Cycle</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-yellow-500/20 border border-yellow-400/40 text-yellow-300 rounded font-mono font-bold text-[10px]">L</span>
                  <span className="text-[10px] text-zinc-300">Phares</span>
                </div>
                <span className="text-zinc-600 text-[10px]">•</span>
                <div className="flex items-center space-x-1.5 text-white/90">
                  <span className="px-1.5 py-0.5 bg-purple-500/20 border border-purple-400/40 text-purple-300 rounded font-mono font-bold text-[10px]">M</span>
                  <span className="text-[10px] text-zinc-300">{t('controls_map', lang)}</span>
                </div>
                <div className="h-3.5 w-px bg-white/20 mx-1" />
                <button
                  onClick={() => setShowControls(false)}
                  className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-red-500/30 text-white/70 hover:text-white border border-white/10 transition-all text-[10px] font-mono cursor-pointer"
                  title={`${t('controls_hide', lang)} [H]`}
                >
                  <EyeOff className="w-3 h-3 text-red-400" />
                  <span>[H]</span>
                </button>
              </div>
            </>
          ) : (
            <button
              onClick={() => setShowControls(true)}
              className="flex items-center space-x-1.5 bg-black/60 hover:bg-black/90 border border-white/20 hover:border-cyan-400 px-3.5 py-1 rounded-full backdrop-blur-md pointer-events-auto text-xs font-mono text-white/70 hover:text-white transition-all shadow-md group cursor-pointer"
              title={`${t('controls_show', lang)} [H]`}
            >
              <Keyboard className="w-3.5 h-3.5 text-cyan-400 group-hover:scale-110 transition-transform" />
              <span>{t('controls_show', lang)} [H]</span>
            </button>
          )}
        </div>

      </div>

      {/* PHYSICS & FALL DEBUGGER MODAL */}
      {showPhysicsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md pointer-events-auto animate-fade-in">
          <div className="relative w-full max-w-2xl bg-zinc-950 border-2 border-purple-500/60 rounded-3xl p-6 shadow-[0_0_50px_rgba(168,85,247,0.3)] flex flex-col space-y-5 font-mono text-white">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-purple-500/30 pb-4">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/20 border border-purple-400 flex items-center justify-center text-purple-300">
                  <Activity className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <div className="text-[10px] text-purple-400 font-bold uppercase tracking-widest">Diagnostic & Télémétrie 3D</div>
                  <h3 className="text-lg font-extrabold text-white">Moniteur de Physique, Collisions & Chutes</h3>
                </div>
              </div>
              <button
                onClick={() => setShowPhysicsModal(false)}
                className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Physics Profile Selector Bar */}
            <div className="p-3 rounded-xl bg-purple-900/30 border border-purple-500/40 flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="text-xs font-bold text-purple-200 uppercase tracking-wider flex items-center space-x-2">
                <span>⚙️ Profil Physique:</span>
              </div>
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={() => setGameState(prev => ({ ...prev, physicsMode: 'realistic', isGyroEnabled: true }))}
                  className={`px-3 py-1.5 rounded-lg font-mono font-bold text-xs uppercase transition cursor-pointer ${
                    (gameState.physicsMode ?? 'realistic') === 'realistic'
                      ? 'bg-purple-600 text-white border border-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.8)]'
                      : 'bg-black/50 text-white/70 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  Réaliste
                </button>
                <button
                  onClick={() => setGameState(prev => ({ ...prev, physicsMode: 'highway_sport', isGyroEnabled: true }))}
                  className={`px-3 py-1.5 rounded-lg font-mono font-bold text-xs uppercase transition cursor-pointer ${
                    gameState.physicsMode === 'highway_sport'
                      ? 'bg-purple-600 text-white border border-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.8)]'
                      : 'bg-black/50 text-white/70 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  Highway Sport (Stable)
                </button>
                <button
                  onClick={() => setGameState(prev => ({ ...prev, physicsMode: 'invincible', isGyroEnabled: true, isRagdoll: false }))}
                  className={`px-3 py-1.5 rounded-lg font-mono font-bold text-xs uppercase transition cursor-pointer ${
                    gameState.physicsMode === 'invincible'
                      ? 'bg-purple-600 text-white border border-purple-300 shadow-[0_0_12px_rgba(168,85,247,0.8)]'
                      : 'bg-black/50 text-white/70 border border-white/10 hover:bg-white/10'
                  }`}
                >
                  🛡️ Invincible / Arcade
                </button>
              </div>
            </div>

            {/* Physics Status Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              
              {/* Card 1: Balance / Fall Status */}
              <div className="p-4 rounded-2xl bg-black/60 border border-white/10 space-y-2">
                <div className="text-[10px] text-white/50 uppercase tracking-wider font-bold">État d'Équilibre Actuel</div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">Statut Physique:</span>
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase flex items-center space-x-1 ${
                    phys.fallStatus === 'RAGDOLL_IMPACT'
                      ? 'bg-red-500/30 text-red-300 border border-red-500 animate-bounce'
                      : phys.fallStatus === 'BOUNDARY_HIT'
                      ? 'bg-amber-500/30 text-amber-300 border border-amber-500 animate-pulse'
                      : phys.fallStatus === 'BALANCING'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400'
                      : phys.fallStatus === 'DISMOUNTED'
                      ? 'bg-zinc-800 text-zinc-300 border border-zinc-600'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500'
                  }`}>
                    {phys.fallStatus === 'RAGDOLL_IMPACT' && <span>⚠️ CHUTE (RAGDOLL)</span>}
                    {phys.fallStatus === 'BOUNDARY_HIT' && <span>🚧 IMPAC BORDURE</span>}
                    {phys.fallStatus === 'BALANCING' && <span>⚖️ AJUSTEMENT GYRO</span>}
                    {phys.fallStatus === 'DISMOUNTED' && <span>👟 MODE MARCHE</span>}
                    {phys.fallStatus === 'STABLE' && <span>✅ STABLE & ÉQUILIBRÉ</span>}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  {phys.fallStatus === 'RAGDOLL_IMPACT' && 'Le personnage bascule et glisse au sol suite à un choc ou un test de chute.'}
                  {phys.fallStatus === 'STABLE' && 'Auto-stabilisation gyroscopique active. Reste debout tant qu’il n’y a pas d’impact direct.'}
                  {phys.fallStatus === 'BOUNDARY_HIT' && 'Collision avec la limite périmétrique de la ville !'}
                  {phys.fallStatus === 'DISMOUNTED' && 'Le pilote est à pied. Montez sur l’hoverboard avec [E].'}
                  {phys.fallStatus === 'BALANCING' && 'Virage ou accélération forte en cours.'}
                </p>
              </div>

              {/* Card 2: Impact Force & G-Meter */}
              <div className="p-4 rounded-2xl bg-black/60 border border-white/10 space-y-2">
                <div className="text-[10px] text-white/50 uppercase tracking-wider font-bold">Forces Cinétiques & G-Force</div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-bold">Charge d'Impact:</span>
                  <span className="text-xl font-extrabold text-purple-300">{phys.impactForceG.toFixed(1)} G</span>
                </div>
                <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden border border-white/10">
                  <div 
                    className={`h-full transition-all duration-300 ${
                      phys.impactForceG > 3.0 ? 'bg-red-500 animate-pulse' : 'bg-purple-400'
                    }`}
                    style={{ width: `${Math.min((phys.impactForceG / 5.0) * 100, 100)}%` }}
                  />
                </div>
                <div className="text-[10px] text-zinc-400 flex justify-between">
                  <span>1.0G (Normal)</span>
                  <span>5.0G (Collision)</span>
                </div>
              </div>

              {/* Card 3: Boundary & City Limit */}
              <div className="p-4 rounded-2xl bg-black/60 border border-white/10 space-y-2">
                <div className="text-[10px] text-white/50 uppercase tracking-wider font-bold">Périmètre de Collision Ville</div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold">Distance Limite:</span>
                  <span className={`text-sm font-bold ${phys.collisionBoundaryAlert ? 'text-amber-400 animate-pulse' : 'text-cyan-300'}`}>
                    {phys.distanceToBoundary} mètres
                  </span>
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden border border-white/10">
                  <div 
                    className={`h-full transition-all duration-300 ${
                      phys.distanceToBoundary < 25 ? 'bg-amber-400 animate-pulse' : 'bg-cyan-500'
                    }`}
                    style={{ width: `${Math.min((phys.distanceToBoundary / 200) * 100, 100)}%` }}
                  />
                </div>
                <div className="text-[10px] text-zinc-400">
                  {phys.collisionBoundaryAlert ? '⚠️ ALERTE: Proche des murs de la carte (chute sur choc si vitesse > 14 km/h)' : 'Distance de sécurité optimale par rapport au périmètre.'}
                </div>
              </div>

              {/* Card 4: Coordinates & Velocity Vector */}
              <div className="p-4 rounded-2xl bg-black/60 border border-white/10 space-y-1.5">
                <div className="text-[10px] text-white/50 uppercase tracking-wider font-bold">Vecteur Cinématique 3D</div>
                <div className="text-xs space-y-1">
                  <div className="flex justify-between text-zinc-300">
                    <span>Position X / Y / Z:</span>
                    <span className="font-bold text-white">
                      {gameState.playerPosition.x.toFixed(1)}m, {gameState.playerPosition.y.toFixed(1)}m, {gameState.playerPosition.z.toFixed(1)}m
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-300">
                    <span>Vitesse Instantanée:</span>
                    <span className="font-bold text-cyan-300">
                      {Math.round(gameState.playerSpeedKmh)} km/h ({(gameState.playerSpeedKmh / 3.6).toFixed(1)} m/s)
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-300">
                    <span>Chute Auto sur Choc Murs:</span>
                    <span className={`font-bold ${phys.autoFallOnCollision ? 'text-emerald-400' : 'text-zinc-500'}`}>
                      {phys.autoFallOnCollision ? 'ACTIVÉE' : 'DÉSACTIVÉE'}
                    </span>
                  </div>
                </div>
              </div>

            </div>

            {/* Interactive Fall Debugging Actions */}
            <div className="border-t border-purple-500/30 pt-4 space-y-3">
              <div className="text-xs font-bold uppercase text-purple-300 tracking-wider">Actions de Test & Debug de Chute</div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                
                {/* Test Ragdoll Trigger */}
                <button
                  onClick={() => {
                    setGameState((prev) => ({ ...prev, isRagdoll: true }));
                  }}
                  className="px-4 py-2.5 rounded-xl bg-red-600/30 border border-red-500 hover:bg-red-500 hover:text-white text-red-300 font-bold text-xs uppercase transition-all shadow-[0_0_15px_rgba(239,68,68,0.3)] flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                  <span>⚡ Test Chute Ragdoll (Forcer)</span>
                </button>

                {/* Reset Balance */}
                <button
                  onClick={() => {
                    setGameState((prev) => ({ ...prev, isRagdoll: false }));
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600/30 border border-emerald-500 hover:bg-emerald-500 hover:text-white text-emerald-300 font-bold text-xs uppercase transition-all shadow-[0_0_15px_rgba(16,185,129,0.3)] flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>🔄 Rétablir Équilibre Instantané</span>
                </button>

                {/* Toggle Auto Fall on Wall Collision */}
                <button
                  onClick={() => {
                    setGameState((prev) => ({
                      ...prev,
                      physicsDebug: {
                        ...phys,
                        autoFallOnCollision: !phys.autoFallOnCollision,
                      },
                    }));
                  }}
                  className={`px-4 py-2.5 rounded-xl border font-bold text-xs uppercase transition-all flex items-center justify-center space-x-2 cursor-pointer ${
                    phys.autoFallOnCollision
                      ? 'bg-purple-600/30 border-purple-500 text-purple-300 hover:bg-purple-500/40'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-700'
                  }`}
                >
                  <Activity className="w-4 h-4 text-purple-400 shrink-0" />
                  <span>Chute Auto Choc: {phys.autoFallOnCollision ? 'OUI (ACTIVÉE)' : 'NON (DÉSACTIVÉE)'}</span>
                </button>

                {/* Teleport Center */}
                <button
                  onClick={() => {
                    setGameState((prev) => ({
                      ...prev,
                      playerPosition: { x: 0, y: 0.4, z: 0 },
                      isRagdoll: false,
                    }));
                  }}
                  className="px-4 py-2.5 rounded-xl bg-cyan-600/30 border border-cyan-500 hover:bg-cyan-500 hover:text-white text-cyan-300 font-bold text-xs uppercase transition-all flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <LocateFixed className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>📍 Téléporter au Centre (0,0)</span>
                </button>

              </div>
            </div>

          </div>
        </div>
      )}

      {/* LANGUAGE SELECTOR MODAL DIALOG */}
      {showLanguageMenu && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 pointer-events-auto animate-in fade-in duration-200">
          <div className="bg-slate-950/95 border-2 border-cyan-500 rounded-3xl p-6 max-w-md w-full shadow-[0_0_50px_rgba(6,182,212,0.4)] font-mono text-white animate-in zoom-in-95 duration-150">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-cyan-500/30 mb-5">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.4)]">
                  <Globe className="w-5 h-5 animate-spin" />
                </div>
                <div>
                  <h2 className="text-base font-black tracking-wider uppercase text-cyan-200">
                    {t('select_language_title', lang)}
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {t('language_selector_desc', lang)}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowLanguageMenu(false)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-400 hover:text-white flex items-center justify-center transition-all cursor-pointer font-bold"
              >
                ✕
              </button>
            </div>

            {/* Language Selection Grid */}
            <div className="grid grid-cols-1 gap-2.5 mb-5">
              {SUPPORTED_LANGUAGES.map((item) => {
                const isActive = lang === item.code;
                return (
                  <button
                    key={item.code}
                    onClick={() => {
                      setGameState((prev) => ({ ...prev, language: item.code }));
                      setStoredLanguage(item.code);
                      audioEngine.playChime();
                      setShowLanguageMenu(false);
                    }}
                    className={`px-4 py-3 rounded-2xl border flex items-center justify-between transition-all duration-200 cursor-pointer ${
                      isActive
                        ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-[0_0_20px_rgba(6,182,212,0.4)] scale-[1.02]'
                        : 'bg-black/40 border-white/10 text-zinc-300 hover:bg-white/10 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center space-x-3.5">
                      <span className="text-2xl">{item.flag}</span>
                      <div className="text-left">
                        <div className="font-bold text-sm">{item.name}</div>
                        <div className="text-[10px] text-zinc-400 uppercase tracking-wider">{item.nativeName} ({item.code.toUpperCase()})</div>
                      </div>
                    </div>
                    {isActive ? (
                      <div className="flex items-center space-x-1 px-2.5 py-1 rounded-full bg-cyan-500 text-black font-bold text-[11px]">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                        <span>Actif</span>
                      </div>
                    ) : (
                      <span className="text-xs text-zinc-500">Choisir →</span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer info */}
            <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-[11px] text-cyan-300/80 text-center">
              🌐 Traduction instantanée en temps réel pour l'HUD, les menus et les dialogues.
            </div>

          </div>
        </div>
      )}

      {/* Floating MP3 Music Player Ticker */}
      {musicState.currentTrack && (
        <div
          onClick={onOpenMusicPlayer}
          className="fixed bottom-20 left-6 z-40 bg-slate-950/90 border border-cyan-500/50 hover:border-cyan-400 rounded-2xl px-4 py-2.5 shadow-[0_0_25px_rgba(6,182,212,0.25)] backdrop-blur-md flex items-center space-x-3 text-white transition-all cursor-pointer animate-in fade-in slide-in-from-bottom duration-300 hover:scale-105 pointer-events-auto"
          title="Ouvrir le Lecteur MP3 (Touche G)"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-500 via-pink-500 to-purple-600 flex items-center justify-center text-slate-950 font-bold shrink-0 shadow-inner">
            <Disc className={`w-5 h-5 text-slate-950 ${musicState.isPlaying ? 'animate-spin' : ''}`} />
          </div>
          <div className="max-w-[150px] sm:max-w-[200px] overflow-hidden">
            <div className="flex items-center space-x-1.5 text-[10px] font-mono text-cyan-300 font-bold uppercase tracking-wider">
              <Radio className="w-3 h-3 text-pink-400 animate-pulse" />
              <span className="truncate">BOOMBOX HOVERBOARD</span>
            </div>
            <p className="text-xs font-bold font-mono text-white truncate">
              {musicState.currentTrack.title}
            </p>
          </div>
          <button
            onClick={(e) => {
              e.stopPropagation();
              hoverboardAudioPlayer.togglePlay();
            }}
            className="p-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/40 text-cyan-300 border border-cyan-500/40 transition-all cursor-pointer"
            title={musicState.isPlaying ? 'Pause' : 'Lecture'}
          >
            {musicState.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
          </button>
        </div>
      )}

    </div>
  );
};

// --- IMMERSIVE WEATHER HUD OVERLAY COMPONENT ---
interface WeatherHUDOverlayProps {
  weather: 'clear' | 'rain' | 'fog';
  speedKmh: number;
  timeOfDay?: number;
}

const WeatherHUDOverlay: React.FC<WeatherHUDOverlayProps> = ({ weather, speedKmh, timeOfDay = 12 }) => {
  const isHotNoon = timeOfDay >= 10 && timeOfDay <= 16;

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-0 select-none">
      {/* GLOBAL KEYFRAME ANIMATIONS INLINE */}
      <style>{`
        @keyframes rainTrickle {
          0% { transform: translateY(-20px) scale(0.9); opacity: 0; }
          15% { transform: translateY(0px) scale(1); opacity: 0.85; }
          70% { transform: translateY(90px) scale(0.95); opacity: 0.75; }
          100% { transform: translateY(190px) scale(0.6); opacity: 0; }
        }
        @keyframes heatShimmerRise {
          0% { transform: translateY(0) scaleX(1) scaleY(1); opacity: 0.2; }
          50% { transform: translateY(-60px) scaleX(1.3) scaleY(1.2); opacity: 0.7; }
          100% { transform: translateY(-140px) scaleX(1.6) scaleY(0.8); opacity: 0; }
        }
        @keyframes heatWiggle {
          0%, 100% { transform: translateX(0px); }
          25% { transform: translateX(7px); }
          50% { transform: translateX(-6px); }
          75% { transform: translateX(5px); }
        }
        @keyframes fogLayerDrift {
          0% { transform: translateX(-10%); }
          50% { transform: translateX(10%); }
          100% { transform: translateX(-10%); }
        }
        @keyframes rainSlide {
          0% { transform: translateY(-120px); }
          100% { transform: translateY(120px); }
        }
        .animate-rain-slide {
          animation: rainSlide ${Math.max(0.18, 0.5 - speedKmh * 0.004)}s linear infinite;
        }
        .animate-heat-rise {
          animation: heatShimmerRise 3.4s ease-out infinite;
        }
        .animate-heat-wiggle {
          animation: heatWiggle 2.6s ease-in-out infinite;
        }
        .animate-fog-drift {
          animation: fogLayerDrift 16s ease-in-out infinite;
        }
      `}</style>

      {/* 1. CLEAR WEATHER - HEAT SHIMMER & THERMAL DISSIPATION PARTICLES */}
      {weather === 'clear' && (
        <>
          {/* Bottom Asphalt Heat Shimmer Waves */}
          <div className="absolute bottom-0 inset-x-0 h-48 overflow-hidden pointer-events-none opacity-85">
            {[
              { left: '8%', width: 'w-48', delay: '0s', dur: '3.2s', color: 'from-amber-400/20 via-orange-500/10' },
              { left: '28%', width: 'w-64', delay: '0.8s', dur: '2.8s', color: 'from-orange-400/25 via-amber-300/10' },
              { left: '52%', width: 'w-56', delay: '1.5s', dur: '3.6s', color: 'from-yellow-400/20 via-orange-400/10' },
              { left: '76%', width: 'w-48', delay: '0.4s', dur: '3.0s', color: 'from-amber-300/20 via-amber-500/10' },
              { left: '40%', width: 'w-72', delay: '2.1s', dur: '2.5s', color: 'from-orange-500/15 via-yellow-400/10' },
            ].map((wave, i) => (
              <div
                key={i}
                className={`absolute bottom-0 ${wave.width} h-32 bg-gradient-to-t ${wave.color} to-transparent blur-md rounded-full transform-gpu animate-heat-rise animate-heat-wiggle`}
                style={{
                  left: wave.left,
                  animationDelay: wave.delay,
                  animationDuration: wave.dur,
                }}
              />
            ))}
          </div>

          {/* Floating Heat Shimmer Micro Particles */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            {[...Array(16)].map((_, i) => {
              const top = 55 + ((i * 7) % 40);
              const left = (i * 7.5 + 3) % 94;
              const size = 3 + (i % 3) * 2;
              const delay = (i * 0.3) % 2.5;
              const dur = 2.2 + (i % 4) * 0.6;
              return (
                <div
                  key={i}
                  className="absolute rounded-full bg-amber-300/35 border border-amber-200/50 shadow-[0_0_10px_rgba(251,191,36,0.7)] blur-[0.5px] animate-heat-rise"
                  style={{
                    top: `${top}%`,
                    left: `${left}%`,
                    width: `${size}px`,
                    height: `${size}px`,
                    animationDelay: `${delay}s`,
                    animationDuration: `${dur}s`,
                  }}
                />
              );
            })}
          </div>

          {/* Solar Flares / High Speed Haze Banner */}
          {(isHotNoon || speedKmh > 40) && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-950/95 border-2 border-amber-400 text-[11px] font-mono font-extrabold text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.5)] flex items-center space-x-2 backdrop-blur-md z-10 animate-pulse">
              <Sun className="w-4 h-4 text-amber-400" />
              <span>CAPTEUR SOLAIRE • ONDES DE CHALEUR & SHIMMER THERMIQUE ACTIFS</span>
            </div>
          )}
        </>
      )}

      {/* 2. RAIN WEATHER OVERLAY */}
      {weather === 'rain' && (
        <>
          {/* Subtle Rain Vignette Frame */}
          <div className="absolute inset-0 bg-gradient-to-b from-slate-900/50 via-transparent to-slate-950/60 backdrop-blur-[0.5px]" />
          
          {/* Helmet Visor Trickling Rain Droplets */}
          <div className="absolute inset-0 opacity-85">
            {[
              { top: '10%', left: '16%', size: 'w-3 h-4', delay: '0s', dur: '3.2s' },
              { top: '18%', left: '84%', size: 'w-2.5 h-3.5', delay: '0.4s', dur: '2.8s' },
              { top: '38%', left: '8%', size: 'w-3.5 h-5', delay: '1.2s', dur: '4.0s' },
              { top: '58%', left: '92%', size: 'w-3 h-3.5', delay: '0.8s', dur: '3.5s' },
              { top: '14%', left: '46%', size: 'w-2 h-2.5', delay: '1.5s', dur: '2.5s' },
              { top: '72%', left: '22%', size: 'w-3.5 h-4', delay: '0.3s', dur: '3.8s' },
              { top: '32%', left: '76%', size: 'w-2.5 h-3.5', delay: '1.0s', dur: '3.0s' },
              { top: '80%', left: '60%', size: 'w-4 h-4.5', delay: '0.6s', dur: '3.4s' },
              { top: '6%', left: '88%', size: 'w-2 h-3', delay: '1.8s', dur: '2.6s' },
              { top: '48%', left: '14%', size: 'w-2.5 h-3', delay: '0.2s', dur: '3.1s' },
              { top: '26%', left: '34%', size: 'w-3 h-4', delay: '0.9s', dur: '2.9s' },
              { top: '66%', left: '42%', size: 'w-2 h-2.5', delay: '1.4s', dur: '3.3s' },
              { top: '22%', left: '62%', size: 'w-3.5 h-4.5', delay: '2.1s', dur: '3.7s' },
              { top: '82%', left: '78%', size: 'w-3 h-3.5', delay: '0.5s', dur: '2.7s' },
            ].map((drop, i) => (
              <div
                key={i}
                className={`absolute ${drop.size} rounded-full bg-cyan-200/25 border border-cyan-300/50 shadow-[0_0_10px_rgba(6,182,212,0.6)] backdrop-blur-md`}
                style={{
                  top: drop.top,
                  left: drop.left,
                  animation: `rainTrickle ${drop.dur} ease-in-out infinite`,
                  animationDelay: drop.delay,
                  transform: 'rotate(-12deg)',
                }}
              />
            ))}
          </div>

          {/* Animated Rain streak lines overlay */}
          <svg className="absolute inset-0 w-full h-full opacity-35">
            <defs>
              <pattern id="rain-pattern" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(15)">
                <line x1="0" y1="0" x2="0" y2="45" stroke="#38bdf8" strokeWidth="1.2" strokeDasharray="10 20" />
                <line x1="35" y1="20" x2="35" y2="65" stroke="#0284c7" strokeWidth="1" strokeDasharray="8 15" />
                <line x1="70" y1="10" x2="70" y2="55" stroke="#7dd3fc" strokeWidth="1.5" strokeDasharray="12 18" />
                <line x1="100" y1="35" x2="100" y2="80" stroke="#38bdf8" strokeWidth="0.8" strokeDasharray="6 22" />
              </pattern>
            </defs>
            <rect width="100%" height="200%" fill="url(#rain-pattern)" className="animate-rain-slide" />
          </svg>

          {/* Helmet Visor Water Condensation Indicator */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-950/95 border-2 border-cyan-400 text-[11px] font-mono font-extrabold text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.5)] flex items-center space-x-2 backdrop-blur-md z-10">
            <CloudRain className="w-4 h-4 text-cyan-400 animate-bounce" />
            <span>VISIÈRE CYBER • MODE PLUIE (GOUTTELETTES & DÉBIT: {(35 + speedKmh * 0.4).toFixed(0)} L/H)</span>
          </div>
        </>
      )}

      {/* 3. FOG IMMERSION OVERLAY */}
      {weather === 'fog' && (
        <>
          {/* Dense Atmospheric Mist Radial Gradient */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_20%,rgba(15,23,42,0.70)_85%)] backdrop-blur-[1px]" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-800/25 to-slate-950/70 animate-fog-drift" />

          {/* Floating Atmospheric Dust & Spore Particles */}
          <div className="absolute inset-0 overflow-hidden">
            {[...Array(18)].map((_, i) => {
              const top = (i * 5.8 + (i * 11) % 22) % 95;
              const left = (i * 7.8 + (i * 19) % 28) % 95;
              const duration = 3.5 + (i % 5) * 1.5;
              const delay = (i * 0.3) % 3;
              return (
                <div
                  key={i}
                  className="absolute w-2 h-2 rounded-full bg-indigo-200/40 shadow-[0_0_10px_rgba(199,210,254,0.7)] animate-pulse"
                  style={{
                    top: `${top}%`,
                    left: `${left}%`,
                    animationDuration: `${duration}s`,
                    animationDelay: `${delay}s`,
                  }}
                />
              );
            })}
          </div>

          {/* Low Visibility Visor Alert */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-slate-950/95 border-2 border-indigo-400 text-[11px] font-mono font-extrabold text-indigo-200 shadow-[0_0_20px_rgba(99,102,241,0.5)] flex items-center space-x-2 backdrop-blur-md z-10">
            <CloudFog className="w-4 h-4 text-indigo-300 animate-pulse" />
            <span>ALERTE BROUILLARD • RADAR THERMIQUE CYBER ACTIVÉ</span>
          </div>
        </>
      )}

      {/* 4. HIGH SPEED WIND LINES OVERLAY */}
      {speedKmh > 35 && (
        <div className="absolute inset-0 opacity-40 pointer-events-none">
          <div className="absolute top-0 inset-x-0 h-24 bg-gradient-to-b from-cyan-400/20 via-cyan-400/5 to-transparent blur-sm" />
          <div className="absolute bottom-0 inset-x-0 h-24 bg-gradient-to-t from-cyan-400/20 via-cyan-400/5 to-transparent blur-sm" />
          <div className="absolute left-0 inset-y-0 w-20 bg-gradient-to-r from-cyan-400/15 to-transparent blur-sm" />
          <div className="absolute right-0 inset-y-0 w-20 bg-gradient-to-l from-cyan-400/15 to-transparent blur-sm" />
        </div>
      )}
    </div>
  );
};

