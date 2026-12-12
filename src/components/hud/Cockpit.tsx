import React from 'react';
import { Bot, Gauge, Lightbulb, ShieldCheck, ShieldOff, Zap, BatteryCharging, AlertTriangle, MouseOff, MoveHorizontal, Recycle, Ruler } from 'lucide-react';
import type { GameState } from '../../types';
import { useTelemetry } from '../../systems/telemetry';
import { getEffectiveStats } from '../../utils/stats';
import { getHoverboard } from '../../data/hoverboards';
import { t } from '../../utils/i18n';
import { stepCruiseSpeed } from '../../systems/GameRules';
import { minSpeedAt, speedLimitAt } from '../../data/speedLimits';
import { upgradesOf } from '../../utils/stats';
import { distValue, fmtDist, fmtSpeed, metres, speedUnit, speedValue } from '../../utils/units';
import { useHasTouch, useIsTouch } from '../../utils/device';

interface Props {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
}

/** "████████░░" style bar used for OVERDRIVE. */
export function blockBar(ratio: number, n = 10): string {
  const full = Math.max(0, Math.min(n, Math.round(ratio * n)));
  return '█'.repeat(full) + '░'.repeat(n - full);
}

export const Cockpit: React.FC<Props> = ({ gameState, setGameState }) => {
  const tel = useTelemetry();
  const lang = gameState.language || 'fr';
  const board = getHoverboard(gameState.equippedHoverboardId);
  const stats = getEffectiveStats(gameState);
  const batteryRatio = board.isIndestructible ? 1 : Math.max(0, Math.min(1, gameState.currentBatteryKm / Math.max(0.01, stats.totalMaxAutonomy)));
  const batteryPct = Math.round(batteryRatio * 100);
  // One decimal: regenerative braking gains show up
  const batteryPct1 = (Math.floor(batteryRatio * 1000) / 10).toFixed(1);
  const regen = Boolean(gameState.isRegenOn);
  const accShown = Boolean(gameState.isLaneKeepOn) || Boolean(gameState.isAutopilotOn) || (Boolean(gameState.isCruiseControlOn) && (board.accTier ?? 'none') !== 'none');
  const od = tel.overdriveEnergy / 100;
  const speed = Math.round(tel.speedKmh);
  const limit = speedLimitAt(tel.x, tel.z);
  // (the highway's left lane: 110 km/h at least, a blue minimum sign; too slow there, it pulses)
  const minimum = minSpeedAt(tel.x, tel.z);
  const under = minimum >= 100 && speed < minimum - 3;
  const low = batteryRatio < 0.2 && !board.isIndestructible;
  const mode = gameState.drivingMode || 'standard';
  const balance = tel.balance;
  const range = board.isIndestructible ? '∞' : Number.isFinite(tel.rangeKm) ? fmtDist(tel.rangeKm, tel.rangeKm < 10 ? 1 : 0) : '--';
  const ap = Boolean(gameState.isAutopilotOn);
  const lk = Boolean(gameState.isLaneKeepOn) && !ap;
  // Lane keeping chip: lane held (green), waiting for a gap (amber), rider steering / no lane (grey)
  const lkLane = tel.laneKeepLane ? t(`city_lane_${tel.laneKeepLane}`, lang) : '';
  const lkTurn = tel.laneKeepTurn ? t(`lk_turn_${tel.laneKeepTurn}`, lang) : '';
  const lkDetail = !lk ? '' : tel.laneKeepStatus === 'lk_wait' ? `${t('lk_wait', lang)} ${lkLane}`
    : tel.laneKeepStatus === 'lk_manual' || tel.laneKeepStatus === 'lk_none' ? t(tel.laneKeepStatus, lang)
    : tel.laneKeepStatus === 'lk_turn' ? `${t('lk_turn', lang)} ${lkTurn}`
    : tel.laneKeepStatus === 'lk_exit' ? `↘ ${t('lk_exit', lang)}`
    : [tel.laneKeepStatus === 'lk_follow' ? t('lk_follow', lang) : '', lkLane, lkTurn].filter(Boolean).join(' · ');
  const lkTone = tel.laneKeepStatus === 'lk_wait' || tel.laneKeepStatus === 'lk_follow' ? 'bg-amber-500/20 border-amber-400/60 text-amber-100'
    : tel.laneKeepStatus === 'lk_city' || tel.laneKeepStatus === 'lk_highway' || tel.laneKeepStatus === 'lk_turn' || tel.laneKeepStatus === 'lk_exit' ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
    : 'bg-slate-500/20 border-slate-300/40 text-slate-200';

  const setMode = (m: 'eco' | 'standard' | 'sport') => setGameState((p) => ({ ...p, drivingMode: m }));
  // Phones and tablets: no keyboard keys in the chips, and no autopilot / cruise
  // chips (the buttons at the top of the screen show and set them)
  const touchMode = useIsTouch(gameState.settings?.touchControls);
  const hasTouch = useHasTouch();
  const touch = touchMode || (hasTouch && gameState.settings?.touchControls !== 'off');
  const key = (k: string) => (touch ? '' : ` [${k}]`);

  // a status chip: quiet when off (its icon only), white with a small coloured dot when on
  const chip = (on: boolean, dot: string, icon: React.ReactNode, label: React.ReactNode, extra: Partial<React.ButtonHTMLAttributes<HTMLButtonElement>> = {}) => (
    <button type="button" data-on={on} className="hud-chip" style={{ ['--dot' as string]: dot } as React.CSSProperties} {...extra}>
      {on ? <span className="hud-dot" /> : icon}
      {(on || touch) && label}
    </button>
  );
  const lkDot = tel.laneKeepStatus === 'lk_wait' || tel.laneKeepStatus === 'lk_follow' ? '#fbbf24'
    : tel.laneKeepStatus === 'lk_city' || tel.laneKeepStatus === 'lk_highway' || tel.laneKeepStatus === 'lk_turn' || tel.laneKeepStatus === 'lk_exit' ? '#34d399' : '#94a3b8';
  void lkTone;
  const over = speed > limit + 3;

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-2 select-none font-sans">
      {/* Status chips */}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {!touch && chip(ap, '#34d399', <Bot className="w-3 h-3" />, <>{t('autopilot', lang)}</>, { onClick: undefined, title: t('autopilot', lang) })}
        {!touch && (gameState.isCruiseControlOn || ap ? (
          <span data-on="true" className="hud-chip" style={{ ['--dot' as string]: '#67e8f9' } as React.CSSProperties}>
            <span className="hud-dot" />{t('cruise', lang)}
            <button onClick={() => setGameState((p) => stepCruiseSpeed(p, -1, tel.onHighway))} title={t('cruise_minus', lang)} className="w-5 h-5 rounded-full text-white/70 hover:text-white hover:bg-white/10 leading-none">−</button>
            <b className="tabular-nums font-semibold">{fmtSpeed((ap && tel.onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh) ?? 0)}</b>
            <button onClick={() => setGameState((p) => stepCruiseSpeed(p, 1, tel.onHighway))} title={t('cruise_plus', lang)} className="w-5 h-5 rounded-full text-white/70 hover:text-white hover:bg-white/10 leading-none">+</button>
          </span>
        ) : chip(false, '#67e8f9', <Gauge className="w-3 h-3" />, t('cruise', lang), { title: `${t('cruise', lang)}${key('R')}` }))}
        {chip(Boolean(gameState.isHeadlightOn), '#fcd34d', <Lightbulb className="w-3 h-3" />, t('ctl_lights', lang), {
          onClick: () => setGameState((p) => ({ ...p, isHeadlightOn: !p.isHeadlightOn })), title: `${t('ctl_lights', lang)}${key('L')}`,
        })}
        {gameState.isGyroEnabled === false && (
          <button type="button" data-tone="alert" className="hud-chip" title={t('gyro_hint', lang)} onClick={() => setGameState((p) => ({ ...p, isGyroEnabled: true }))}>
            <ShieldOff className="w-3 h-3" /> GYRO OFF
          </button>
        )}
        {gameState.isGyroEnabled !== false && !touch && (
          <button type="button" className="hud-chip" title={t('gyro_hint', lang)} onClick={() => setGameState((p) => ({ ...p, isGyroEnabled: false }))}>
            <ShieldCheck className="w-3 h-3" />
          </button>
        )}
        {lk && (
          <button type="button" data-on="true" className="hud-chip" title={t('ctl_lane_keep', lang)} style={{ ['--dot' as string]: lkDot } as React.CSSProperties}
            onClick={() => setGameState((p) => ({ ...p, isLaneKeepOn: false }))}>
            <span className="hud-dot" /><MoveHorizontal className="w-3 h-3 opacity-70" />{lkDetail || t('lk_chip', lang)}
          </button>
        )}
        {/* Regenerative braking [Q]: a green dot while giving energy back */}
        {!board.isIndestructible && chip(regen, tel.regenActive ? '#a3e635' : '#4ade80', <Recycle className="w-3 h-3" />,
          <>{t('regen_chip', lang)}{regen && tel.regenPct > 0.005 ? <span className="tabular-nums text-lime-200"> +{tel.regenPct.toFixed(2)}%</span> : null}</>,
          { onClick: () => setGameState((p) => ({ ...p, isRegenOn: !p.isRegenOn })), title: `${t('regen_hint', lang)}${key('Q')}`, 'aria-pressed': regen })}
        {accShown && (
          <span title={`${t('acc_gap_hint', lang)}${key('↑↓')}`} className="hud-chip">
            <Ruler className="w-3 h-3" /> <span className="tabular-nums">{metres(gameState.autopilotSafetyDistance ?? 20)}</span>
          </span>
        )}
        {!touch && gameState.settings?.mouseControls === false && (
          <button type="button" data-tone="warn" className="hud-chip" title={t('mouse_off_hint', lang)}
            onClick={() => setGameState((p) => ({ ...p, settings: { ...p.settings!, mouseControls: true } }))}>
            <MouseOff className="w-3 h-3" /> {t('mouse_off_chip', lang)} <span className="opacity-60">;</span>
          </button>
        )}
      </div>

      <div className="hud-glass flex items-stretch rounded-2xl px-4 py-2.5 gap-4">
        {/* Overdrive */}
        <div className="w-36 flex flex-col justify-center gap-1.5">
          <div className="flex items-center justify-between">
            <span className={`hud-label flex items-center gap-1 ${tel.overdriveActive ? '!text-fuchsia-300' : ''}`}><Zap className="w-3 h-3" />Overdrive</span>
            <span className="text-[11px] tabular-nums text-white/70">{Math.round(tel.overdriveEnergy)}%</span>
          </div>
          <div className="hud-bar"><i style={{ width: `${Math.round(od * 100)}%`, background: tel.overdriveActive ? '#e879f9' : od < 0.2 ? '#fb7185' : undefined }} /></div>
          {!touch && <div className="text-[9.5px] text-white/35">{t('key_shift', lang)} · {t('boost', lang)}{upgradesOf(gameState).overdriveBoost ? ` · 2×${t('key_shift', lang)}` : ''}</div>}
        </div>

        {/* Speed */}
        <div className="w-32 flex flex-col items-center justify-center relative">
          {/* Limit of the road here (the round sign), pulsing when going over it */}
          <div title={t('speed_limit_here', lang)}
            className={`absolute -top-1 -right-2 w-6 h-6 rounded-full bg-white border-[2.5px] border-rose-600 text-black text-[9px] font-black flex items-center justify-center tabular-nums ${over ? 'animate-pulse' : ''}`}>{Math.round(speedValue(limit))}</div>
          {minimum >= 100 && (
            <div title={t('speed_min_here', lang)} data-testid="speed-min"
              className={`absolute top-6 -right-2 w-6 h-6 rounded-full bg-blue-600 border-[2px] border-white text-white text-[9px] font-black flex items-center justify-center tabular-nums ${under ? 'animate-pulse' : ''}`}>{Math.round(speedValue(minimum))}</div>
          )}
          {/* Blind spots, like the lights in a car's mirrors (amber: a vehicle there; red: the autopilot waits for it) */}
          {[0, 1].map((k) => (tel.blindSpots?.[k] ?? 0) > 0 && (
            <div key={k} title={t('ap_blind', lang)} aria-label={`${t('ap_blind', lang)} ${t(k === 0 ? 'ap_sensor_left' : 'ap_sensor_right', lang)}`}
              className={`absolute top-6 ${k === 0 ? '-left-3' : '-right-3'} w-0 h-0 border-y-[6px] border-y-transparent ${k === 0 ? 'border-r-[9px]' : 'border-l-[9px]'} ${tel.blindSpots[k] === 2 ? (k === 0 ? 'border-r-rose-500' : 'border-l-rose-500') + ' animate-pulse' : k === 0 ? 'border-r-amber-400' : 'border-l-amber-400'}`} />
          ))}
          <div className={`text-[2.6rem] font-semibold tracking-tight tabular-nums leading-none ${tel.overdriveActive ? 'text-fuchsia-200' : over ? 'text-rose-300' : 'text-white'}`}>{Math.round(speedValue(tel.speedKmh))}</div>
          <div className="text-[10px] text-white/45 mt-0.5 tabular-nums">{speedUnit()} · max {Math.round(speedValue(tel.maxKmh))}</div>
          <div className="flex gap-0.5 mt-1.5 p-0.5 rounded-lg bg-white/[0.05]">
            {(['eco', 'standard', 'sport'] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} data-on={mode === m}
                className={`text-[9px] font-semibold tracking-wide px-2 py-0.5 rounded-md transition-colors ${mode === m ? 'bg-white text-black' : 'text-white/45 hover:text-white'}`}>
                {m === 'standard' ? 'STD' : m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Battery */}
        <div className="w-40 flex flex-col justify-center gap-1.5">
          <div className="flex items-center justify-between">
            <span className={`hud-label flex items-center gap-1 ${low ? '!text-rose-300' : ''}`}><BatteryCharging className="w-3 h-3" />{t('battery', lang)}</span>
            <span className={`text-[11px] tabular-nums ${low ? 'text-rose-300 font-semibold' : regen && tel.regenActive ? 'text-lime-200' : 'text-white/70'}`}>{board.isIndestructible ? '∞' : `${regen && tel.regenActive ? '▲ ' : ''}${batteryPct1}%`}</span>
          </div>
          <div className="hud-bar"><i className={low ? 'animate-pulse' : ''} style={{ width: `${batteryPct}%`, background: low ? '#fb7185' : regen && tel.regenActive ? '#a3e635' : '#5eead4' }} /></div>
          <div className="flex justify-between text-[9.5px] text-white/40 tabular-nums">
            <span>{t('range_left', lang)} {range}</span>
            <span>{board.isIndestructible ? '' : `${distValue(gameState.currentBatteryKm).toFixed(1)} / ${fmtDist(stats.totalMaxAutonomy, 0)}`}</span>
          </div>
        </div>
      </div>

      {/* Balance + throttle */}
      <div className="flex items-center gap-4 text-[9.5px] text-white/40">
        <div className="flex items-center gap-1.5">
          <span>{t('balance', lang)}</span>
          <div className="relative w-24 h-[3px] bg-white/10 rounded-full">
            <div className="absolute -top-0.5 bottom-[-2px] left-1/2 w-px bg-white/30" />
            <div className={`absolute -top-[3px] w-[9px] h-[9px] rounded-full -translate-x-1/2 ${Math.abs(balance) > 0.7 ? 'bg-rose-400' : Math.abs(balance) > 0.4 ? 'bg-amber-300' : 'bg-white'}`}
              style={{ left: `${50 + balance * 50}%` }} />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span>{t('throttle', lang)}</span>
          <div className="relative w-20 h-[3px] bg-white/10 rounded-full overflow-hidden">
            {/* -100 % (reverse) … 0 (middle) … 100 % */}
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/30" />
            <div className={`absolute top-0 bottom-0 ${tel.throttle >= 0 ? 'left-1/2 bg-white/85' : 'right-1/2 bg-rose-400'}`} style={{ width: `${Math.min(1, Math.abs(tel.throttle)) * 50}%` }} />
          </div>
          <span className="tabular-nums">{Math.round((gameState.throttlePercent ?? 0))}%{gameState.throttleHeld ? ' 🔒' : ''}</span>
        </div>
        {tel.limpMode && (
          <span className="text-rose-300 flex items-center gap-1 animate-pulse"><AlertTriangle className="w-3 h-3" />{t('limp_mode', lang)}</span>
        )}
      </div>
    </div>
  );
};
