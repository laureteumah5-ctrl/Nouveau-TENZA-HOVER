import React, { useEffect } from 'react';
import { 
  Play, 
  Pause, 
  Zap, 
  Cpu, 
  Sparkles, 
  Gauge, 
  BatteryCharging, 
  ShieldCheck, 
  Radio, 
  Map, 
  ShoppingBag, 
  Wrench, 
  RotateCcw, 
  Sliders, 
  X,
  Volume2,
  VolumeX
} from 'lucide-react';
import { GameState, HOVERBOARD_MODELS } from '../types';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';

interface PauseModalProps {
  isOpen: boolean;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onResume: () => void;
  onOpenShop: () => void;
  onOpenMap: () => void;
  onOpenChallenges: () => void;
  onOpenStation: () => void;
  onOpenMusic: () => void;
  onOpenDevHub: () => void;
  onResetPosition: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  isOpen,
  gameState,
  setGameState,
  onResume,
  onOpenShop,
  onOpenMap,
  onOpenChallenges,
  onOpenStation,
  onOpenMusic,
  onOpenDevHub,
  onResetPosition,
}) => {
  const isLightMode = (gameState.performanceMode || 'light') === 'light';
  const lang = gameState.language || 'fr';
  const equippedBoard = HOVERBOARD_MODELS[gameState.equippedHoverboardId ?? 0] || HOVERBOARD_MODELS[0];

  // Listen to keyboard shortcuts: Escape, Space, Enter, or P to quickly resume
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (e.key === 'Escape' || e.code === 'KeyP' || e.key === 'p' || e.key === 'P' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        audioEngine.playChime();
        onResume();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onResume]);

  if (!isOpen) return null;

  const handleTogglePerformance = (mode: 'light' | 'standard') => {
    audioEngine.playButton();
    setGameState((prev) => ({
      ...prev,
      performanceMode: mode,
    }));
    try {
      localStorage.setItem('TENZA_PERF_MODE', mode);
    } catch {
      // Ignore
    }
  };

  const currentBatteryPercent = Math.round(
    Math.min(100, Math.max(0, (gameState.currentBatteryKm / (equippedBoard.autonomyKm || 30)) * 100))
  );

  return (
    <div className="fixed inset-0 z-[99990] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200 select-none">
      {/* Dynamic atmospheric radial backdrop */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-cyan-500/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] bg-purple-500/10 rounded-full blur-[90px] pointer-events-none" />

      <div className="relative w-full max-w-2xl bg-[#0a0e1a]/95 border-2 border-cyan-500/40 rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(6,182,212,0.25)] flex flex-col p-6 sm:p-8 text-white max-h-[90vh] overflow-y-auto custom-scrollbar">
        
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-5 mb-6">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border-2 border-cyan-400/50 flex items-center justify-center text-cyan-400 shadow-[0_0_25px_rgba(6,182,212,0.4)] shrink-0">
              <Pause className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] font-mono font-bold tracking-widest text-cyan-400 uppercase bg-cyan-500/20 px-2.5 py-0.5 rounded-full border border-cyan-400/30">
                  {t('game_paused_title', lang)}
                </span>
                <span className="text-[10px] font-mono text-white/40 uppercase">
                  SIMULATION EN SUSPENS
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase italic mt-1 bg-gradient-to-r from-cyan-300 via-white to-purple-300 bg-clip-text text-transparent">
                PAUSE
              </h2>
            </div>
          </div>

          <button
            onClick={() => {
              audioEngine.playChime();
              onResume();
            }}
            className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-white/70 hover:text-white transition-all cursor-pointer"
            title="Reprendre [Échap / P]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Telemetry Snapshot Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex flex-col items-center text-center">
            <Gauge className="w-5 h-5 text-cyan-400 mb-1" />
            <span className="text-[10px] text-white/50 uppercase font-mono font-bold">{t('speed', lang)}</span>
            <span className="text-base font-black text-cyan-300 font-mono">
              {Math.round(gameState.playerSpeedKmh || 0)} <span className="text-[10px] font-normal">km/h</span>
            </span>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex flex-col items-center text-center">
            <BatteryCharging className="w-5 h-5 text-emerald-400 mb-1" />
            <span className="text-[10px] text-white/50 uppercase font-mono font-bold">{t('battery', lang)}</span>
            <span className="text-base font-black text-emerald-300 font-mono">
              {currentBatteryPercent}%
            </span>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex flex-col items-center text-center">
            <ShieldCheck className="w-5 h-5 text-purple-400 mb-1" />
            <span className="text-[10px] text-white/50 uppercase font-mono font-bold">{t('health', lang)}</span>
            <span className="text-base font-black text-purple-300 font-mono">
              {gameState.boardHealth ?? 100}%
            </span>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-3 flex flex-col items-center text-center">
            <Zap className="w-5 h-5 text-amber-400 mb-1" />
            <span className="text-[10px] text-white/50 uppercase font-mono font-bold">{t('odometer', lang)}</span>
            <span className="text-base font-black text-amber-300 font-mono">
              {(gameState.totalOdometerKm || 0).toFixed(1)} <span className="text-[10px] font-normal">km</span>
            </span>
          </div>
        </div>

        {/* Primary Action: Resume Game */}
        <button
          onClick={() => {
            audioEngine.playChime();
            onResume();
          }}
          className="w-full py-4 bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-black uppercase tracking-widest rounded-2xl transition-all shadow-[0_0_30px_rgba(6,182,212,0.4)] hover:shadow-[0_0_40px_rgba(6,182,212,0.6)] active:scale-[0.98] cursor-pointer flex items-center justify-center space-x-3 mb-6"
        >
          <Play className="w-6 h-6 fill-black" />
          <span className="text-base font-extrabold">{t('resume_btn', lang)}</span>
          <span className="text-[11px] font-mono bg-black/20 text-black/90 px-2 py-0.5 rounded-md font-bold">
            ÉCHAP / ESPACE / P
          </span>
        </button>

        {/* Performance & Lightweight Mode Selector */}
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4 sm:p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center space-x-2">
              <Cpu className="w-5 h-5 text-cyan-400" />
              <h3 className="text-sm font-black uppercase tracking-wider text-white">
                {t('performance_title', lang)}
              </h3>
            </div>
            <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
              isLightMode 
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                : 'bg-purple-500/20 text-purple-300 border-purple-500/30'
            }`}>
              {isLightMode ? '60 FPS FLUIDE' : 'GRAPHISMES MAX'}
            </span>
          </div>

          <p className="text-xs text-white/60 mb-4 leading-relaxed">
            {t('performance_desc', lang)}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={() => handleTogglePerformance('light')}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center space-x-3 ${
                isLightMode
                  ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-[0_0_20px_rgba(6,182,212,0.3)]'
                  : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white'
              }`}
            >
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                isLightMode ? 'bg-cyan-400 text-black font-bold' : 'bg-white/10 text-white/40'
              }`}>
                ⚡
              </div>
              <div>
                <div className="text-xs font-black uppercase tracking-wide text-white">
                  Mode Léger (60 FPS)
                </div>
                <div className="text-[10px] text-white/50">
                  PC standard, portables & basse conso
                </div>
              </div>
            </button>

            <button
              onClick={() => handleTogglePerformance('standard')}
              className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center space-x-3 ${
                !isLightMode
                  ? 'bg-purple-500/20 border-purple-400 text-white shadow-[0_0_20px_rgba(168,85,247,0.3)]'
                  : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white'
              }`}
            >
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                !isLightMode ? 'bg-purple-400 text-black font-bold' : 'bg-white/10 text-white/40'
              }`}>
                ✨
              </div>
              <div>
                <div className="text-xs font-black uppercase tracking-wide text-white">
                  Haute Définition
                </div>
                <div className="text-[10px] text-white/50">
                  Ombres dynamiques & effets complets
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Quick Menu Shortcuts */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <button
            onClick={() => {
              onResume();
              onOpenMap();
            }}
            className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-cyan-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-white/80 hover:text-white"
          >
            <Map className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="text-xs font-bold truncate">{t('map_btn', lang)} [M]</span>
          </button>

          <button
            onClick={() => {
              onResume();
              onOpenShop();
            }}
            className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-amber-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-white/80 hover:text-white"
          >
            <ShoppingBag className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-bold truncate">{t('shop_btn', lang)} [B]</span>
          </button>

          <button
            onClick={() => {
              onResume();
              onOpenChallenges();
            }}
            className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-purple-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-white/80 hover:text-white"
          >
            <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
            <span className="text-xs font-bold truncate">{t('menu_challenges', lang)} [Q]</span>
          </button>

          <button
            onClick={() => {
              onResume();
              onOpenStation();
            }}
            className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-emerald-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-white/80 hover:text-white"
          >
            <Wrench className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-bold truncate">{t('station_btn', lang)}</span>
          </button>

          <button
            onClick={() => {
              onResume();
              onOpenMusic();
            }}
            className="p-3 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-pink-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-white/80 hover:text-white"
          >
            <Radio className="w-4 h-4 text-pink-400 shrink-0" />
            <span className="text-xs font-bold truncate">{t('music_btn', lang)} [G]</span>
          </button>

          <button
            onClick={() => {
              onResetPosition();
              onResume();
            }}
            className="p-3 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 hover:border-red-500/40 rounded-xl flex items-center space-x-2.5 text-left transition-all cursor-pointer text-red-300 hover:text-red-200"
          >
            <RotateCcw className="w-4 h-4 text-red-400 shrink-0" />
            <span className="text-xs font-bold truncate">Replacer Hoverboard</span>
          </button>
        </div>

        {/* Footer info */}
        <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between text-[11px] text-white/40 font-mono">
          <span>TENZA HOVER 3D • V1.8.0</span>
          <span>Appuyez sur [P] ou [ÉCHAP] pour reprendre</span>
        </div>

      </div>
    </div>
  );
};
