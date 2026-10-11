// Charging terminal. Shows the current battery, the power of each terminal
// mode, the estimated time and cost, and runs a single charge session (the
// charging itself is done in App via chargingStep, so it continues when this
// window is closed and is billed only once).
import React, { useRef } from 'react';
import { BatteryCharging, Plug, Power, Wrench, X, Zap, Clock, Coins } from 'lucide-react';
import type { GameState } from '../types';
import { TERMINAL_MODES, getCharger } from '../data/chargers';
import { getChargerById } from '../data/curbChargers';
import { getHoverboard } from '../data/hoverboards';
import { getEffectiveStats, getGameplayModifiers } from '../utils/stats';
import { chargeCostEstimate, chargeEtaSeconds, notify, startCharging, stopCharging, tr } from '../systems/GameRules';
import { getDiscountedItemPrice, getTotalPriceWithTax } from '../utils/subscriptions';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';
import { distValue, fmtDist, fmtMoney } from '../utils/units';

function fmtTime(sec: number) {
  if (!Number.isFinite(sec)) return '--';
  const m = Math.floor(sec / 60), s = Math.round(sec % 60);
  return m > 0 ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

export const ChargingTerminalModal: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
  onOpenServiceStation?: () => void;
}> = ({ gameState, setGameState, onClose, onOpenServiceStation }) => {
  const lang = gameState.language || 'fr';
  const station = getChargerById(gameState.currentStationId);
  const board = getHoverboard(gameState.equippedHoverboardId);
  const stats = getEffectiveStats(gameState);
  const mods = getGameplayModifiers(gameState);
  const max = stats.totalMaxAutonomy;
  const ratio = board.isIndestructible ? 1 : Math.min(1, gameState.currentBatteryKm / Math.max(0.01, max));
  const charger = getCharger(gameState.equippedChargerId);
  const modes = TERMINAL_MODES.filter((m) => m.kw <= (station?.maxKw ?? 150) && (!m.highwayOnly || station?.type === 'highway'));
  const [selected, setSelected] = React.useState(() => (gameState.isCharging ? gameState.chargingKwSpeed ?? 150 : modes[Math.min(1, modes.length - 1)]?.kw ?? 150));
  const session = useRef({ startBattery: gameState.currentBatteryKm, startMoney: gameState.money });
  if (!gameState.isCharging) session.current = { startBattery: gameState.currentBatteryKm, startMoney: gameState.money };
  const addedKm = Math.max(0, gameState.currentBatteryKm - session.current.startBattery);
  const billed = Math.max(0, session.current.startMoney - gameState.money);

  const eta = chargeEtaSeconds(gameState, selected);
  // Estimated cost of the whole session up to 100 %: what is left to charge,
  // plus what has already been billed once charging (the amount billed at the
  // end is exactly this).
  const remaining = chargeCostEstimate(gameState, selected);
  const cost = (gameState.isCharging ? billed : 0) + remaining;
  const powered = gameState.isBoardPowered ?? true;
  const shortOfFunds = !gameState.isCharging && remaining > gameState.money && remaining > 0;
  const affordablePct = remaining > 0 ? Math.max(0, Math.min(100, Math.floor(ratio * 100 + (1 - ratio) * 100 * (gameState.money / remaining)))) : 100;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-2xl bg-[#060910] border border-emerald-400/30 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(16,185,129,0.18)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300"><BatteryCharging className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-white uppercase">{t('charging_terminal', lang)}</h2>
              <p className="text-xs text-white/45">{station ? station.name : t('station_far', lang)} · {station ? `${station.maxKw} kW max` : ''}</p>
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 grid md:grid-cols-2 gap-5">
          <div className="space-y-3">
            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-4">
              <div className="flex justify-between text-xs text-white/50 mb-1"><span>{board.name}</span><span>{t('battery', lang)}</span></div>
              <div className="text-4xl font-black text-white tabular-nums">{board.isIndestructible ? '∞' : `${Math.round(ratio * 100)}%`}</div>
              <div className="h-3 rounded-full bg-white/10 overflow-hidden mt-2">
                <div className={`h-full ${gameState.isCharging ? 'bg-gradient-to-r from-emerald-500 to-cyan-400 animate-pulse' : 'bg-emerald-500'}`} style={{ width: `${ratio * 100}%` }} />
              </div>
              <div className="text-[11px] font-mono text-white/50 mt-1">{distValue(gameState.currentBatteryKm).toFixed(2)} / {fmtDist(max)} · {t('battery_health', lang)} {Math.round(stats.batteryHealth)}%</div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <div className="text-white/40 flex items-center gap-1"><Clock className="w-3 h-3" />{t('charge_eta', lang)}</div>
                <div className="font-mono text-white text-sm">{board.isIndestructible ? '—' : fmtTime(eta)}</div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <div className="text-white/40 flex items-center gap-1"><Coins className="w-3 h-3" />{t('charge_cost_total', lang)}</div>
                <div className="font-mono text-white text-sm">{fmtMoney(cost)}</div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 col-span-2">
                <div className="text-white/40">{t('equipped_charger', lang)}</div>
                <div className="text-white text-sm">{charger.name} · {charger.chargeTimeMinutes} min{mods.chargeRateMult > 1 ? ` · +${Math.round((mods.chargeRateMult - 1) * 100)}%` : ''}</div>
              </div>
            </div>
            {gameState.isCharging && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3 text-xs text-emerald-100 font-mono">
                ⚡ {t('charge_session', lang)} : +{fmtDist(addedKm, 2)} · {fmtMoney(billed)}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-white/60 uppercase tracking-wider">{t('charge_power', lang)}</div>
            {modes.map((m) => {
              const unit = getDiscountedItemPrice('ev_charging', m.pricePerKwh, gameState.subscriptionTier);
              const ttc = unit === 0 ? 0 : getTotalPriceWithTax(unit);
              return (
                <button
                  key={m.kw}
                  disabled={gameState.isCharging}
                  onClick={() => { setSelected(m.kw); audioEngine.playChime(); }}
                  className={`w-full text-left p-3 rounded-2xl border flex items-center justify-between ${selected === m.kw ? 'bg-emerald-400/15 border-emerald-400 text-white' : 'bg-white/[0.03] border-white/10 text-white/70'} disabled:opacity-60`}
                >
                  <span className="flex items-center gap-2"><Zap className="w-4 h-4 text-emerald-300" /><span className="font-bold text-sm">{m.name}</span></span>
                  <span className="text-[11px] font-mono text-white/60">×{m.speedMult} · {fmtMoney(ttc)}/kWh</span>
                </button>
              );
            })}
            <p className="text-[10px] text-white/35">{t('charge_tax_note', lang)}</p>
            {!gameState.isNearServiceStation && <p className="text-xs text-amber-300">{t('n_charge_no_station', lang)}</p>}
            {shortOfFunds && <p className="text-xs text-amber-300">{t('charge_funds_short', lang, { pct: affordablePct, money: gameState.money.toFixed(2) })}</p>}
            {powered && !gameState.isCharging && (
              // The board has to be switched off before plugging in
              <button
                onClick={() => {
                  audioEngine.playBuzzer();
                  setGameState((p) => notify({ ...p, isBoardPowered: false, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false }, tr(p, 'n_power_off'), 'info'));
                }}
                className="w-full py-2.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 bg-amber-500/20 border border-amber-400/60 text-amber-100"
              >
                <Power className="w-4 h-4" /> {t('charge_power_off_btn', lang)}
              </button>
            )}
            <button
              disabled={!gameState.isNearServiceStation || board.isIndestructible || (powered && !gameState.isCharging)}
              title={powered && !gameState.isCharging ? t('charge_power_needed', lang) : undefined}
              onClick={() => {
                audioEngine.playPurchaseSound();
                setGameState((p) => (p.isCharging ? stopCharging(p) : startCharging(p, selected)));
              }}
              className={`w-full py-3.5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 ${gameState.isCharging ? 'bg-rose-500 text-white' : 'bg-emerald-400 text-black hover:bg-emerald-300'}`}
            >
              {gameState.isCharging ? <Power className="w-4 h-4" /> : <Plug className="w-4 h-4" />}
              {gameState.isCharging ? t('charge_stop', lang) : t('charge_start', lang)}
            </button>
            <p className="text-[10px] text-white/35">{t('charge_power_off_note', lang)}</p>
            {onOpenServiceStation && (
              <button onClick={onOpenServiceStation} className="w-full py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white/80 flex items-center justify-center gap-2">
                <Wrench className="w-4 h-4" /> {t('open_workshop', lang)}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
