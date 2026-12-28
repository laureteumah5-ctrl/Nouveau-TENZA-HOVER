// Phone / tablet: three toggles for the driving aids (cruise control,
// autopilot, lane keeping) and, while the cruise control (or the autopilot)
// holds a speed, a small − speed + display to set it. Top of the screen, in
// the band the gestures leave to the HUD, so they never catch a thumb.
import React, { useEffect, useRef } from 'react';
import { Bot, ChevronLeft, ChevronRight, Gauge, Lock, Minus, MoveHorizontal, Plus, ChevronsUp } from 'lucide-react';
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
  /** The "Overtake" button: 0 nothing asked, 1 looking for a gap, 2 going past. */
  passing?: 0 | 1 | 2;
}> = ({ gameState, setGameState, onAction, lang, onHighway, scale = 1, passing = 0 }) => {
  const cruise = Boolean(gameState.isCruiseControlOn);
  const ap = Boolean(gameState.isAutopilotOn);
  const lk = Boolean(gameState.isLaneKeepOn) && !ap;
  const hasAp = Boolean(getAutopilotModule(gameState.autopilotModules, gameState.equippedHoverboardId, gameState.subscriptionTier));
  const minus = useRepeat(() => setGameState((p) => stepCruiseSpeed(p, -1, onHighway)));
  const plus = useRepeat(() => setGameState((p) => stepCruiseSpeed(p, 1, onHighway)));
  // the speed held: the autopilot's on the highway, the cruise control's otherwise
  const setKmh = (ap && onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh) ?? 0;

  // (the same quiet glass as the rest of the HUD; switched on: white)
  const toggle = 'touch-target hud-glass pointer-events-auto h-11 min-w-[3.25rem] px-2 rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[8px] font-semibold uppercase tracking-wider leading-tight active:scale-95 transition-transform';
  const off = 'text-white/70';
  const on = '!bg-white/90 !text-black !border-transparent';
  return (
    // (scaled with the screen; the width it may take is what is left between the minimap and the menu buttons)
    <div className="absolute top-3 short:top-1 flex flex-wrap items-start gap-1.5" data-testid="drive-assists"
      style={{
        left: `${Math.round(Math.max(96, 200 * Math.min(1, scale + 0.15)))}px`,
        maxWidth: `${Math.max(180, Math.round((window.innerWidth - Math.max(96, 200 * Math.min(1, scale + 0.15)) - 150) / scale))}px`,
        transform: `scale(${scale})`, transformOrigin: 'top left',
      }}>
      <button type="button" data-testid="btn-cruise" aria-pressed={cruise} onClick={() => onAction?.('cruise')}
        className={`${toggle} ${cruise ? on : off}`}>
        <Gauge className="w-4 h-4" />{t('assist_cruise', lang)}
      </button>
      <button type="button" data-testid="btn-autopilot" aria-pressed={ap} onClick={() => onAction?.('autopilot')}
        className={`${toggle} ${ap ? on : off} ${hasAp ? '' : 'opacity-50'}`}>
        {hasAp ? <Bot className="w-4 h-4" /> : <Lock className="w-4 h-4" />}{t('assist_autopilot', lang)}
      </button>
      <button type="button" data-testid="btn-lanekeep" aria-pressed={lk} onClick={() => onAction?.('laneKeep')}
        className={`${toggle} ${lk ? on : off}`}>
        <MoveHorizontal className="w-4 h-4" />{t('assist_lane', lang)}
      </button>
      {(lk || ap) && (
        // One lane to the left / right (lane keeping; the autopilot in town), or the highway lane to keep
        <div className="hud-glass pointer-events-auto h-11 flex items-center gap-0.5 px-1 rounded-2xl" data-testid="lane-panel">
          <button type="button" data-testid="lane-left" aria-label={t('assist_lane_left', lang)} onClick={() => onAction?.(ap ? (onHighway ? 'autopilotLeft' : 'autopilotLaneLeft') : 'laneKeepLeft')}
            className="touch-target w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-white/15 active:bg-white/25 flex items-center justify-center">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="hud-label !text-[8px] px-0.5">{t('assist_lane_change', lang)}</div>
          <button type="button" data-testid="lane-right" aria-label={t('assist_lane_right', lang)} onClick={() => onAction?.(ap ? (onHighway ? 'autopilotRight' : 'autopilotLaneRight') : 'laneKeepRight')}
            className="touch-target w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-white/15 active:bg-white/25 flex items-center justify-center">
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
      {ap && (
        <button type="button" data-testid="btn-pass" aria-pressed={passing > 0} onClick={() => onAction?.('autopilotPass')} className={`${toggle} ${passing ? on : off}`}>
          <ChevronsUp className="w-4 h-4" />{t(passing === 1 ? 'assist_pass_wait' : 'ap_pass_btn', lang)}
        </button>
      )}
      {(cruise || ap) && (
        <div className="hud-glass pointer-events-auto h-11 flex items-center gap-1 pl-1 pr-1 rounded-2xl" data-testid="cruise-panel">
          <button type="button" data-testid="cruise-minus" aria-label={t('cruise_minus', lang)} {...minus}
            className="touch-target w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-white/15 active:bg-white/25 flex items-center justify-center select-none">
            <Minus className="w-4 h-4" />
          </button>
          <div className="min-w-[4.25rem] text-center leading-none">
            <div className="hud-label !text-[8px]">{t(ap ? 'assist_ap_speed' : 'assist_cruise_speed', lang)}</div>
            <div className="text-sm font-semibold tabular-nums mt-0.5" data-testid="cruise-speed">{fmtSpeed(setKmh)}</div>
          </div>
          <button type="button" data-testid="cruise-plus" aria-label={t('cruise_plus', lang)} {...plus}
            className="touch-target w-9 h-9 rounded-xl bg-white/[0.07] hover:bg-white/15 active:bg-white/25 flex items-center justify-center select-none">
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
