import React from 'react';
import { Bot, Gauge, Lightbulb, ShieldCheck, ShieldOff, Zap, BatteryCharging, AlertTriangle, MouseOff, MoveHorizontal, Recycle, Ruler } from 'lucide-react';
import type { GameState } from '../../types';
import { useTelemetry } from '../../systems/telemetry';
import { getEffectiveStats } from '../../utils/stats';
import { getHoverboard } from '../../data/hoverboards';
import { t } from '../../utils/i18n';
import { stepCruiseSpeed } from '../../systems/GameRules';
import { speedLimitAt } from '../../data/speedLimits';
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

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1.5 select-none">
      {/* Status chips */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-mono whitespace-nowrap">
        {!touch && <span className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${ap ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200' : 'bg-black/50 border-white/10 text-white/50'}`}>
          <Bot className="w-3 h-3" /> {t('autopilot', lang).toUpperCase()} · {ap ? t('active', lang).toUpperCase() : t('inactive', lang).toUpperCase()}
        </span>}
        {!touch && <span className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${gameState.isCruiseControlOn ? 'bg-sky-500/20 border-sky-400/60 text-sky-200' : 'bg-black/50 border-white/10 text-white/50'}`}>
          <Gauge className="w-3 h-3" /> {t('cruise', lang).toUpperCase()}
          {gameState.isCruiseControlOn || ap ? (
            <>
              <button onClick={() => setGameState((p) => stepCruiseSpeed(p, -1, tel.onHighway))} title={t('cruise_minus', lang)} className="px-1 rounded bg-white/10 hover:bg-white/20 leading-none">−1</button>
              <b className="tabular-nums">{fmtSpeed((ap && tel.onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh) ?? 0)}</b>
              <button onClick={() => setGameState((p) => stepCruiseSpeed(p, 1, tel.onHighway))} title={t('cruise_plus', lang)} className="px-1 rounded bg-white/10 hover:bg-white/20 leading-none">+1</button>
            </>
          ) : ' OFF'}
        </span>}
        <button
          onClick={() => setGameState((p) => ({ ...p, isHeadlightOn: !p.isHeadlightOn }))}
          className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${gameState.isHeadlightOn ? 'bg-amber-400/20 border-amber-300/60 text-amber-200' : 'bg-black/50 border-white/10 text-white/50'}`}
        >
          <Lightbulb className="w-3 h-3" /> L
        </button>
        <button
          onClick={() => setGameState((p) => ({ ...p, isGyroEnabled: !(p.isGyroEnabled ?? true) }))}
          title={t('gyro_hint', lang)}
          className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${gameState.isGyroEnabled !== false ? 'bg-violet-500/20 border-violet-400/60 text-violet-200' : 'bg-rose-500/20 border-rose-400/60 text-rose-200'}`}
        >
          {gameState.isGyroEnabled !== false ? <ShieldCheck className="w-3 h-3" /> : <ShieldOff className="w-3 h-3" />} GYRO
        </button>
        {lk && (
          <button
            onClick={() => setGameState((p) => ({ ...p, isLaneKeepOn: false }))}
            title={t('ctl_lane_keep', lang)}
            className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${lkTone}`}
          >
            <MoveHorizontal className="w-3 h-3" /> {t('lk_chip', lang)}{key('J')}{lkDetail ? ` · ${lkDetail}` : ''}
          </button>
        )}
        {/* Regenerative braking [Q]: green while giving energy back */}
        {!board.isIndestructible && (
          <button
            onClick={() => setGameState((p) => ({ ...p, isRegenOn: !p.isRegenOn }))}
            title={t('regen_hint', lang)}
            aria-pressed={regen}
            className={`px-2 py-0.5 rounded-md border flex items-center gap-1 ${!regen ? 'bg-black/50 border-white/10 text-white/50' : tel.regenActive ? 'bg-lime-400/30 border-lime-300 text-lime-100 shadow-[0_0_10px_rgba(163,230,53,0.6)]' : 'bg-lime-500/15 border-lime-400/50 text-lime-200'}`}
          >
            <Recycle className={`w-3 h-3 ${regen && tel.regenActive ? 'animate-spin' : ''}`} /> {t('regen_chip', lang)}{key('Q')} · {regen ? `ON${tel.regenPct > 0.005 ? ` · +${tel.regenPct.toFixed(2)} %` : ''}` : 'OFF'}
          </button>
        )}
        {accShown && (
          <span title={t('acc_gap_hint', lang)} className="px-2 py-0.5 rounded-md border flex items-center gap-1 bg-black/50 border-white/15 text-white/80">
            <Ruler className="w-3 h-3" /> {t('acc_gap_chip', lang)} {metres(gameState.autopilotSafetyDistance ?? 20)}{key('↑↓')}
          </span>
        )}
        {!touch && gameState.settings?.mouseControls === false && (
          <button
            onClick={() => setGameState((p) => ({ ...p, settings: { ...p.settings!, mouseControls: true } }))}
            title={t('mouse_off_hint', lang)}
            className="px-2 py-0.5 rounded-md border flex items-center gap-1 bg-amber-500/20 border-amber-400/60 text-amber-100"
          >
            <MouseOff className="w-3 h-3" /> {t('mouse_off_chip', lang)} [;]
          </button>
        )}
      </div>

      <div className="flex items-stretch gap-2 bg-slate-950/75 backdrop-blur-md border border-cyan-400/25 rounded-2xl px-3 py-2 shadow-[0_0_30px_rgba(6,182,212,0.15)]">
        {/* Overdrive */}
        <div className="w-40 flex flex-col justify-center">
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className={`flex items-center gap-1 ${tel.overdriveActive ? 'text-fuchsia-300' : 'text-cyan-200/80'}`}><Zap className="w-3 h-3" />OVERDRIVE</span>
            <span className="text-white/60">{Math.round(tel.overdriveEnergy)}%</span>
          </div>
          <div className={`font-mono text-[15px] leading-none tracking-tight ${tel.overdriveActive ? 'text-fuchsia-400 animate-pulse' : od < 0.2 ? 'text-rose-400' : 'text-cyan-300'}`}>{blockBar(od)}</div>
          {!touch && <div className="text-[9px] text-white/40 font-mono mt-0.5">[{t('key_shift', lang)}] {t('boost', lang)}{upgradesOf(gameState).overdriveBoost ? ` · 2×${t('key_shift', lang)}` : ''}</div>}
        </div>

        {/* Speed */}
        <div className="w-32 flex flex-col items-center justify-center border-x border-white/10 px-2 relative">
          {/* Limit of the road here (the round sign), red when going over it */}
          <div title={t('speed_limit_here', lang)}
            className={`absolute -top-1 -right-1 w-7 h-7 rounded-full bg-white border-[3px] border-rose-600 text-black text-[10px] font-black flex items-center justify-center tabular-nums ${speed > limit + 3 ? 'ring-2 ring-rose-400 animate-pulse' : ''}`}>{Math.round(speedValue(limit))}</div>
          {/* Blind spots, like the lights in a car's mirrors (amber: a vehicle there; red: the autopilot waits for it) */}
          {[0, 1].map((k) => (tel.blindSpots?.[k] ?? 0) > 0 && (
            <div key={k} title={t('ap_blind', lang)} aria-label={`${t('ap_blind', lang)} ${t(k === 0 ? 'ap_sensor_left' : 'ap_sensor_right', lang)}`}
              className={`absolute top-9 ${k === 0 ? '-left-3' : '-right-3'} w-0 h-0 border-y-[7px] border-y-transparent ${k === 0 ? 'border-r-[11px]' : 'border-l-[11px]'} ${tel.blindSpots[k] === 2 ? (k === 0 ? 'border-r-rose-500' : 'border-l-rose-500') + ' animate-pulse' : k === 0 ? 'border-r-amber-400' : 'border-l-amber-400'}`} />
          ))}
          <div className={`text-4xl font-black tabular-nums leading-none ${tel.overdriveActive ? 'text-fuchsia-300' : speed > limit + 3 ? 'text-rose-300' : 'text-white'}`}>{Math.round(speedValue(tel.speedKmh))}</div>
          <div className="text-[10px] font-mono text-cyan-200/70">{speedUnit()} · max {Math.round(speedValue(tel.maxKmh))}</div>
          <div className="flex gap-0.5 mt-1">
            {(['eco', 'standard', 'sport'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${mode === m ? (m === 'eco' ? 'bg-emerald-500 text-black' : m === 'sport' ? 'bg-fuchsia-500 text-black' : 'bg-cyan-400 text-black') : 'bg-white/5 text-white/50 hover:text-white'}`}
              >
                {m === 'standard' ? 'STD' : m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Battery */}
        <div className="w-44 flex flex-col justify-center">
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className={`flex items-center gap-1 ${low ? 'text-rose-300' : 'text-emerald-200/90'}`}>
              <BatteryCharging className="w-3 h-3" /> {t('battery', lang).toUpperCase()}
            </span>
            <span className={low ? 'text-rose-300 font-bold' : regen && tel.regenActive ? 'text-lime-200 font-bold' : 'text-white/70'}>{board.isIndestructible ? '∞' : `${regen && tel.regenActive ? '▲ ' : ''}${batteryPct1}%`}</span>
          </div>
          <div className="h-2.5 rounded-full bg-white/10 overflow-hidden border border-white/10">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${low ? 'bg-gradient-to-r from-rose-600 to-orange-400 animate-pulse' : regen && tel.regenActive ? 'bg-gradient-to-r from-lime-400 to-emerald-300 animate-pulse' : 'bg-gradient-to-r from-emerald-500 to-cyan-400'}`}
              style={{ width: `${batteryPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[9px] font-mono text-white/50 mt-0.5">
            <span>{t('range_left', lang)} {range}</span>
            <span>{board.isIndestructible ? '' : `${distValue(gameState.currentBatteryKm).toFixed(1)}/${fmtDist(stats.totalMaxAutonomy, 0)}`}</span>
          </div>
        </div>
      </div>

      {/* Balance + throttle */}
      <div className="flex items-center gap-3 text-[9px] font-mono text-white/50">
        <div className="flex items-center gap-1.5">
          <span>{t('balance', lang)}</span>
          <div className="relative w-28 h-1.5 bg-white/10 rounded-full">
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/40" />
            <div
              className={`absolute -top-0.5 w-2.5 h-2.5 rounded-full -translate-x-1/2 ${Math.abs(balance) > 0.7 ? 'bg-rose-400' : Math.abs(balance) > 0.4 ? 'bg-amber-300' : 'bg-cyan-300'}`}
              style={{ left: `${50 + balance * 50}%` }}
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span>{t('throttle', lang)}</span>
          <div className="relative w-20 h-1.5 bg-white/10 rounded-full overflow-hidden">
            {/* -100 % (reverse) … 0 (middle) … 100 % */}
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-white/40" />
            <div className={`absolute top-0 bottom-0 ${tel.throttle >= 0 ? 'left-1/2 bg-cyan-400' : 'right-1/2 bg-rose-400'}`} style={{ width: `${Math.min(1, Math.abs(tel.throttle)) * 50}%` }} />
          </div>
          <span>{Math.round((gameState.throttlePercent ?? 0))}%{gameState.throttleHeld ? ' 🔒' : ''}</span>
        </div>
        {tel.limpMode && (
          <span className="text-rose-300 flex items-center gap-1 animate-pulse"><AlertTriangle className="w-3 h-3" />{t('limp_mode', lang)}</span>
        )}
      </div>
    </div>
  );
};
