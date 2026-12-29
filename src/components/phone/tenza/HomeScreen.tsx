// TENZA app › Home, the dashboard: power and « Call » at the very top (the only
// place that does it), the board's name, rarity and badge, a big battery ring
// (km left, time to a full charge), round buttons (lights, horn held, cruise
// control), the three
// speed modes, the odometers, the ride in progress, the health and parts, the
// insurance, alerts at the top leading to the right screen. On the board and
// moving, a giant speedometer takes the place of the cards (an app fixed to
// the handlebar). Live values are read at the HUD's pace.
import React from 'react';
import { AlertTriangle, Gamepad2, Gauge, Lightbulb, LocateFixed, Megaphone, Navigation, PencilRuler, Power, SlidersHorizontal, ChevronRight, ShoppingBag } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { RARITY_INFO, getHoverboard, type HoverboardRarity } from '../../../data/hoverboards';
import { chargeEtaSeconds, notify, rideTopSpeedKmh, tr } from '../../../systems/GameRules';
import { dashboardAlerts, statusBattery, type DashAlert } from '../../../systems/Phone';
import { liveTrip } from '../../../systems/Trips';
import { getBoardParts } from '../../../utils/stats';
import { audioEngine } from '../../../utils/audio';
import { useTelemetry } from '../../../systems/telemetry';
import { fmtDist, fmtSpeed, speedUnit, speedValue } from '../../../utils/units';
import { INSURANCE_PLANS } from '../../../utils/subscriptions';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';
import { fmtDuration, fmtMeters, useLivePos } from '../hooks';
import { BatteryRing, PartBar, RoundButton, Tile } from './parts';
import { maxBoardsOut } from '../../../systems/BoardsOut';

const MODES = [
  { id: 'eco', on: 'bg-emerald-500 text-slate-950 border-emerald-300', off: 'border-emerald-400/50 text-emerald-200' },
  { id: 'standard', on: 'bg-cyan-400 text-slate-950 border-cyan-200', off: 'border-cyan-400/50 text-cyan-200' },
  { id: 'sport', on: 'bg-rose-500 text-white border-rose-300', off: 'border-rose-400/50 text-rose-200' },
] as const;

/** The giant speedometer while riding (20 readings a second, like the HUD). */
const BigSpeed: React.FC<{ lang: string }> = () => {
  const tel = useTelemetry();
  const pct = tel.maxKmh > 0 ? Math.min(1, tel.speedKmh / tel.maxKmh) : 0;
  return (
    <div className="flex flex-col items-center py-2" data-testid="tz-speedo">
      <div className="relative w-48 h-48">
        <svg viewBox="0 0 100 100" className="w-full h-full" aria-hidden>
          <path d="M 15 75 A 40 40 0 1 1 85 75" stroke="rgba(255,255,255,0.1)" strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 15 75 A 40 40 0 1 1 85 75" stroke="#22d3ee" strokeWidth="7" fill="none" strokeLinecap="round" pathLength={100} strokeDasharray={`${pct * 100} 100`} style={{ filter: 'drop-shadow(0 0 4px #22d3ee)' }} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-6xl font-extralight text-white tabular-nums leading-none">{Math.round(speedValue(tel.speedKmh))}</span>
          <span className="text-[12px] text-cyan-200 mt-1">{speedUnit()}</span>
        </div>
      </div>
    </div>
  );
};

export const HomeScreen: React.FC<{ wide: boolean }> = ({ wide }) => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const live = useLivePos(700);
  const board = getHoverboard(gs.equippedHoverboardId);
  const rarity = RARITY_INFO[(board.rarity || 'commun') as HoverboardRarity];
  const bat = statusBattery(gs);
  const eta = chargeEtaSeconds(gs);
  const alerts = dashboardAlerts(gs);
  const powered = gs.isBoardPowered !== false;
  const mounted = gs.isMounted && !gs.isRagdoll;
  const riding = mounted && live.speedKmh > 3;
  const parts = getBoardParts(gs);
  const boardDist = mounted ? 0 : Math.hypot(live.boardX - live.x, live.boardZ - live.z);
  const trip = liveTrip.current;
  const plan = gs.subscriptionTier ? INSURANCE_PLANS[gs.subscriptionTier] : null;
  const partName = (p: string) => t(`tz_part_${p}`, lang);
  const alertText = (a: DashAlert) => a.id === 'battery' ? t('tz_alert_battery', lang, { v: a.value ?? 0 })
    : a.id === 'part' ? t('tz_alert_part', lang, { part: partName(a.part!), v: a.value ?? 0 })
      : t(`tz_alert_${a.id}`, lang);
  const goAlert = (a: DashAlert) => {
    if (a.target === 'charge') ctx.go(['workshop', 'charge']);
    else if (a.target === 'maintenance') ctx.go(['workshop', 'maintenance']);
    else if (a.target === 'workshop') ctx.go(['workshop', 'upgrades']);
    else ctx.go(['me']);
  };
  const setMode = (m: 'eco' | 'standard' | 'sport') => {
    if (gs.drivingMode === m) return;
    audioEngine.playChime();
    ctx.setGs((p) => notify({ ...p, drivingMode: m }, tr(p, `n_mode_${m}`), 'info'));
  };

  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-home">
      <div className={`px-3 pb-4 ${wide ? 'pt-3' : 'pt-1'} space-y-3`}>
        {/* The board's two main buttons, first on every phone: switched on / off, called (nothing else in the game does it) */}
        <div className={`grid gap-2 ${mounted ? 'grid-cols-1' : 'grid-cols-2'}`} data-testid="tz-board-main">
          <button onClick={() => { phoneHaptic(ctx, 10); ctx.act('power'); }} aria-pressed={powered} data-testid="tz-power"
            className={`min-h-12 px-1 py-1 rounded-2xl border-2 flex flex-col @min-[230px]:flex-row items-center justify-center gap-0.5 @min-[230px]:gap-2 text-[10px] @min-[230px]:text-[13px] font-bold ${powered ? 'bg-cyan-400/90 border-cyan-200 text-slate-950' : 'bg-amber-400/90 border-amber-200 text-slate-950'}`}>
            <Power className="w-5 h-5 shrink-0" />{t(powered ? 'tz_lock' : 'tz_unlock', lang)}
          </button>
          {!mounted && (
            <button onClick={() => { phoneHaptic(ctx, 10); ctx.act('boardMount'); }} disabled={boardDist <= 3.5} data-testid="tz-summon"
              className="min-h-12 px-1 py-1 rounded-2xl border-2 bg-white/90 border-white text-slate-950 flex flex-col @min-[230px]:flex-row items-center justify-center gap-0.5 @min-[230px]:gap-2 text-[10px] @min-[230px]:text-[13px] font-bold disabled:opacity-35">
              <LocateFixed className="w-5 h-5 shrink-0" />{t('tz_summon', lang)}
            </button>
          )}
        </div>
        {alerts.length > 0 && (
          <div className="space-y-1.5" data-testid="tz-alerts">
            {alerts.map((a) => (
              <button key={a.id} onClick={() => goAlert(a)} data-testid={`tz-alert-${a.id}`}
                className={`w-full min-h-10 px-3 py-1.5 rounded-xl border flex items-center gap-2 text-left text-[12px] ${a.level === 'danger' ? 'bg-rose-500/15 border-rose-400/50 text-rose-100' : a.level === 'warn' ? 'bg-amber-500/15 border-amber-400/50 text-amber-100' : 'bg-cyan-500/10 border-cyan-400/40 text-cyan-100'}`}>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="flex-1 min-w-0 truncate">{alertText(a)}</span>
                <span className="shrink-0 font-bold flex items-center">{t('tz_see', lang)}<ChevronRight className="w-3.5 h-3.5" /></span>
              </button>
            ))}
          </div>
        )}
        <div className="text-center">
          <div className="text-[10px] font-black tracking-[0.45em] text-white/55">TENZA</div>
          <div className="text-[17px] font-black text-white leading-tight">{board.name}</div>
          <div className="text-[11px] font-mono" style={{ color: rarity.color }}>{t(rarity.key, lang).toUpperCase()}{board.badge ? ` · ${board.badge}` : ''}</div>
          <div className="text-[11px] text-white/55 mt-0.5" data-testid="tz-live">
            {mounted ? t('tz_on_board', lang) : t('tz_on_foot', lang)} · {powered ? t('tz_powered', lang) : t('tz_off', lang)}
            {mounted ? ` · ${fmtSpeed(live.speedKmh)}` : boardDist > 2 ? ` · ${t('tz_board_at', lang, { d: fmtMeters(boardDist) })}` : ''}
          </div>
        </div>
        <div className="flex justify-center">
          {riding ? <BigSpeed lang={lang} /> : (
            <BatteryRing pct={bat.pct} low={bat.low} charging={bat.charging}
              sub={bat.charging ? t('tz_charging', lang) : t('tz_km_left', lang, { km: fmtDist(gs.currentBatteryKm ?? 0) })} />
          )}
        </div>
        {!riding && bat.pct < 100 && <div className="text-center text-[11px] text-white/50 -mt-1">{t('tz_full_in', lang, { t: fmtDuration(eta) })}</div>}
        <div className="flex justify-around gap-1" data-testid="tz-buttons">
          <RoundButton icon={<Lightbulb className="w-6 h-6" />} label={t('tz_lights', lang)} on={Boolean(gs.isHeadlightOn)} onClick={() => ctx.act('lights')} testId="tz-lights" />
          <RoundButton icon={<Megaphone className="w-6 h-6" />} label={t('tz_horn', lang)} hold={ctx.horn} disabled={!mounted} testId="tz-horn" />
          <RoundButton icon={<Gauge className="w-6 h-6" />} label={t('tz_cruise', lang)} on={Boolean(gs.isCruiseControlOn)} onClick={() => ctx.act('cruise')} disabled={!mounted && !gs.isCruiseControlOn} testId="tz-cruise" />
        </div>
        <div className="p-1 flex gap-1 rounded-full bg-black/40 border border-white/10" role="radiogroup" data-testid="tz-modes">
          {MODES.map((m) => {
            const on = (gs.drivingMode || 'standard') === m.id;
            return (
              <button key={m.id} role="radio" aria-checked={on} onClick={() => setMode(m.id)} data-testid={`tz-mode-${m.id}`}
                className={`flex-1 min-h-11 rounded-full border text-[12px] font-bold leading-tight ${on ? m.on : `bg-transparent ${m.off}`}`}>
                <span className="block">{m.id === 'eco' ? 'Eco' : m.id === 'standard' ? 'Standard' : 'Sport'}</span>
                <span className="block text-[9.5px] font-normal opacity-80">{t('tz_mode_max', lang, { v: fmtSpeed(rideTopSpeedKmh({ ...gs, drivingMode: m.id })) })}</span>
              </button>
            );
          })}
        </div>
        {!riding && (
          <div className="grid grid-cols-2 gap-2" data-testid="tz-cards">
            <Tile label={t('tz_odometer', lang)} value={fmtDist(gs.totalOdometerKm)} sub={`${t('tz_board_odo', lang)} ${fmtDist(gs.hoverboardOdometers?.[gs.equippedHoverboardId] ?? 0)}`} />
            <Tile label={t('tz_trip_now', lang)} value={trip ? fmtDist(trip.km) : '—'}
              sub={trip && trip.sec > 0 ? `${fmtDuration(trip.sec)} · ${t('tz_avg', lang, { v: fmtSpeed(trip.km / (trip.sec / 3600)) })}` : `${t('tz_session', lang)} ${fmtDist(gs.sessionDistanceKm ?? 0)}`} />
            <Tile label={t('tz_health', lang)} value={`${Math.round(gs.boardHealth ?? 100)}%`} onClick={() => ctx.go(['workshop', 'maintenance'])} testId="tz-card-health" />
            <Tile label={t('tz_insurance', lang)} value={plan ? plan.name.replace(/^Assurance /, '') : t('tz_uninsured', lang)} onClick={() => ctx.go(['me'])} />
          </div>
        )}
        {!riding && (
          <button onClick={() => ctx.go(['workshop', 'maintenance'])} className="w-full rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-1.5 text-left" data-testid="tz-parts">
            <div className="text-[10px] uppercase tracking-[0.14em] text-white/50">{t('tz_parts', lang)}</div>
            <PartBar label={partName('thruster')} value={parts.thruster} />
            <PartBar label={partName('levitation')} value={parts.levitation} />
            <PartBar label={partName('coupling')} value={parts.coupling} />
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => ctx.go(['home', 'drive'])} data-testid="tz-link-drive" className="min-h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center gap-2 text-[13px] font-bold text-white">
            <SlidersHorizontal className="w-4 h-4 text-cyan-300" />{t('tz_drive', lang)}
          </button>
          <button onClick={() => ctx.go(['home', 'locate'])} data-testid="tz-link-locate" className="min-h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center gap-2 text-[13px] font-bold text-white">
            <Navigation className="w-4 h-4 text-cyan-300" />{t('tz_locate', lang)}
          </button>
          <button onClick={() => ctx.open({ kind: 'custom' })} data-testid="tz-link-custom" className="col-span-2 min-h-12 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center gap-2 text-[13px] font-bold text-white">
            <PencilRuler className="w-4 h-4 text-cyan-300" />{t('cz_menu', lang)}
          </button>
          <button onClick={() => ctx.go(['home', 'remote'])} data-testid="tz-link-remote" className="col-span-2 min-h-12 rounded-2xl bg-cyan-400/10 border border-cyan-300/40 flex items-center justify-center gap-2 text-[13px] font-bold text-cyan-50">
            <Gamepad2 className="w-4 h-4 text-cyan-300" />{t('tz_remote', lang)}{(gs.boardsOut?.length ?? 0) > 0 ? ` · ${t('rc_out_title', lang, { n: gs.boardsOut!.length, max: maxBoardsOut(gs) })}` : ''}
          </button>
          <button onClick={() => ctx.go(['workshop', 'shop'])} data-testid="tz-link-shop-home" className="col-span-2 min-h-12 rounded-2xl bg-amber-400/10 border border-amber-300/40 flex items-center justify-center gap-2 text-[13px] font-bold text-amber-100">
            <ShoppingBag className="w-4 h-4 text-amber-300" />{t('tz_shop', lang)} · {t('tz_shop_desc', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
