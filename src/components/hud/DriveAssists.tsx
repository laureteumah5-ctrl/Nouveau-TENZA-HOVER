// Phone / tablet: three toggles for the driving aids (cruise control,
// autopilot, lane keeping) and, while the cruise control (or the autopilot)
// holds a speed, a small − speed + display to set it. Top of the screen, in
// the band the gestures leave to the HUD, so they never catch a thumb.
import React, { useEffect, useRef } from 'react';
import { Bot, ChevronLeft, ChevronRight, Gauge, Lock, Minus, MoveHorizontal, Plus } from 'lucide-react';
import type { GameState } from '../../types';
import type { GameAction } from '../../game/engine/InputManager';
import { getAutopilotModule } from '../../data/hoverboards';
import { stepCruiseSpeed } from '../../systems/GameRules';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { fmtSpeed } from '../../utils/units';

/** Held down: once at once, then again and again (400 ms, then every 90 ms). */
function useRepeat(fn: () => void) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const timers = useRef<{ start?: number; every?: number }>({});
  const stop = () => {
    window.clearTimeout(timers.current.start);
    window.clearInterval(timers.current.every);
    timers.current = {};
  };
  useEffect(() => stop, []);
  return {
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      stop();
      fnRef.current();
      timers.current.start = window.setTimeout(() => {
        timers.current.every = window.setInterval(() => fnRef.current(), 90);
      }, 400);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

export const DriveAssists: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onAction?: (a: GameAction) => void;
  lang: SupportedLanguage;
  onHighway: boolean;
  /** Size of the buttons for this screen (utils/hudScale). */
  scale?: number;
}> = ({ gameState, setGameState, onAction, lang, onHighway, scale = 1 }) => {
  const cruise = Boolean(gameState.isCruiseControlOn);
  const ap = Boolean(gameState.isAutopilotOn);
  const lk = Boolean(gameState.isLaneKeepOn) && !ap;
  const hasAp = Boolean(getAutopilotModule(gameState.autopilotModules, gameState.equippedHoverboardId, gameState.subscriptionTier));
  const minus = useRepeat(() => setGameState((p) => stepCruiseSpeed(p, -1, onHighway)));
  const plus = useRepeat(() => setGameState((p) => stepCruiseSpeed(p, 1, onHighway)));
  // the speed held: the autopilot's on the highway, the cruise control's otherwise
  const setKmh = (ap && onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh) ?? 0;

  const toggle = 'touch-target pointer-events-auto h-11 min-w-[3.25rem] px-2 rounded-2xl border-2 flex flex-col items-center justify-center text-[8px] font-black uppercase tracking-wide leading-tight backdrop-blur active:scale-95 transition-transform';
  const off = 'bg-slate-950/75 border-white/20 text-white/75';
  return (
    // (scaled with the screen; the width it may take is what is left between the minimap and the menu buttons)
    <div className="absolute top-3 short:top-1 flex flex-wrap items-start gap-1.5" data-testid="drive-assists"
      style={{
        left: `${Math.round(Math.max(96, 200 * Math.min(1, scale + 0.15)))}px`,
        maxWidth: `${Math.max(180, Math.round((window.innerWidth - Math.max(96, 200 * Math.min(1, scale + 0.15)) - 150) / scale))}px`,
        transform: `scale(${scale})`, transformOrigin: 'top left',
      }}>
      <button type="button" data-testid="btn-cruise" aria-pressed={cruise} onClick={() => onAction?.('cruise')}
        className={`${toggle} ${cruise ? 'bg-cyan-500/85 border-cyan-200 text-black' : off}`}>
        <Gauge className="w-4 h-4" />{t('assist_cruise', lang)}
      </button>
      <button type="button" data-testid="btn-autopilot" aria-pressed={ap} onClick={() => onAction?.('autopilot')}
        className={`${toggle} ${ap ? 'bg-emerald-500/85 border-emerald-200 text-black' : off} ${hasAp ? '' : 'opacity-60'}`}>
        {hasAp ? <Bot className="w-4 h-4" /> : <Lock className="w-4 h-4" />}{t('assist_autopilot', lang)}
      </button>
      <button type="button" data-testid="btn-lanekeep" aria-pressed={lk} onClick={() => onAction?.('laneKeep')}
        className={`${toggle} ${lk ? 'bg-amber-400/90 border-amber-100 text-black' : off}`}>
        <MoveHorizontal className="w-4 h-4" />{t('assist_lane', lang)}
      </button>
      {(lk || ap) && (
        // One lane to the left / right (lane keeping; the autopilot in town), or the highway lane to keep
        <div className="pointer-events-auto h-11 flex items-center gap-0.5 px-1 rounded-2xl border-2 border-amber-300/70 bg-slate-950/85 backdrop-blur text-amber-50" data-testid="lane-panel">
          <button type="button" data-testid="lane-left" aria-label={t('assist_lane_left', lang)} onClick={() => onAction?.(ap ? (onHighway ? 'autopilotLeft' : 'autopilotLaneLeft') : 'laneKeepLeft')}
            className="touch-target w-9 h-9 rounded-xl bg-white/10 active:bg-white/25 flex items-center justify-center">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="text-[8px] font-bold uppercase tracking-wider text-amber-200/90 px-0.5">{t('assist_lane_change', lang)}</div>
          <button type="button" data-testid="lane-right" aria-label={t('assist_lane_right', lang)} onClick={() => onAction?.(ap ? (onHighway ? 'autopilotRight' : 'autopilotLaneRight') : 'laneKeepRight')}
            className="touch-target w-9 h-9 rounded-xl bg-white/10 active:bg-white/25 flex items-center justify-center">
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
      {(cruise || ap) && (
        <div className="pointer-events-auto h-11 flex items-center gap-1 pl-1 pr-1 rounded-2xl border-2 border-cyan-300/70 bg-slate-950/85 backdrop-blur text-cyan-50" data-testid="cruise-panel">
          <button type="button" data-testid="cruise-minus" aria-label={t('cruise_minus', lang)} {...minus}
            className="touch-target w-9 h-9 rounded-xl bg-white/10 active:bg-white/25 flex items-center justify-center select-none">
            <Minus className="w-4 h-4" />
          </button>
          <div className="min-w-[4.25rem] text-center leading-none">
            <div className="text-[8px] font-bold uppercase tracking-wider text-cyan-200/80">{t(ap ? 'assist_ap_speed' : 'assist_cruise_speed', lang)}</div>
            <div className="text-sm font-black tabular-nums" data-testid="cruise-speed">{fmtSpeed(setKmh)}</div>
          </div>
          <button type="button" data-testid="cruise-plus" aria-label={t('cruise_plus', lang)} {...plus}
            className="touch-target w-9 h-9 rounded-xl bg-white/10 active:bg-white/25 flex items-center justify-center select-none">
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
