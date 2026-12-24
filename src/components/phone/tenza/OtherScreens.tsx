// TENZA app: Me (the insurance and the credit at a glance, Profile and
// Settings), Riding (speed modes, the speeds of the cruise control in town
// and on the highway, the following distance, regenerative braking, lane
// keeping, lights, power: the same fields as the keys, no new physics) and
// Find my board (distance and direction, call it as E does, see it on the
// map). Nothing is paid from here: the buttons open Assur'Hover / HoverBank.
import { hasTenzaPilot } from '../../../game/engine/PilotRide';
import { pilotOn, togglePilotView, toggleTenzaPilot } from '../../../systems/tenzaPilot';
import React from 'react';
import { BrainCircuit, Compass, Landmark, Map as MapIcon, Minus, Plus, Settings, Shield, User, Store } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { INSURANCE_PLANS } from '../../../utils/subscriptions';
import { loanDue, loanTimeLeft } from '../../../systems/Loans';
import { autopilotSpeedRange, notify, rideTopSpeedKmh, stepCruiseSpeed, tr } from '../../../systems/GameRules';
import { stepSpeedKmh, fmtDist, fmtMoney, fmtSpeed } from '../../../utils/units';
import { getEngine } from '../../../systems/engineBridge';
import { audioEngine } from '../../../utils/audio';
import type { GameState } from '../../../types';
import { nearestStore } from '../../../data/store';
import { routeToNearestStore } from '../../../systems/storeRoute';
import { usePhoneCtx } from '../PhoneContext';
import { Btn, Toggle } from '../ui';
import { compassIndex, fmtDuration, fmtMeters, useLivePos } from '../hooks';
import { LinkRow } from './parts';
import { ESKATE_ID } from '../../../data/eskate';

export const MeScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const plan = gs.subscriptionTier ? INSURANCE_PLANS[gs.subscriptionTier] : null;
  const nextMin = gs.subscriptionNextPaymentTimeMin !== undefined ? Math.max(0, gs.subscriptionNextPaymentTimeMin - (gs.subscriptionPlayTimeMinutes ?? 0)) : null;
  const gifted = (gs.subscriptionGifts || []).reduce((n, g) => n + g.periods, 0);
  const loan = gs.loan;
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-me">
      {(() => {
        // the nearest TENZA Store (boards, test track, workshop) and the way there
        const p = gs.playerPosition ?? { x: 0, z: 0 };
        const { store, dist } = nearestStore(p.x, p.z);
        return (
          <div className="rounded-2xl bg-cyan-400/10 border border-cyan-300/35 p-3 space-y-2" data-testid="tz-store-card">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-cyan-300" />
              <div className="flex-1 min-w-0">
                <div className="text-[10px] uppercase tracking-[0.14em] text-cyan-200/70">{t('st_nearest', lang)}</div>
                <div className="text-[14px] font-black text-white truncate">{store.name}</div>
              </div>
              <span className="text-[12px] font-mono text-white/60">{fmtDist(dist / 1000)}</span>
            </div>
            <div className="text-[11px] text-white/55">{t('st_go_desc', lang)}</div>
            <Btn className="w-full !min-h-10" onClick={() => ctx.setGs(routeToNearestStore)} testId="tz-me-go-store">{t('st_go', lang)}</Btn>
          </div>
        );
      })()}
      <div className="text-[15px] font-black text-white">{t('tz_ins', lang)}</div>
      <div className="rounded-2xl bg-white/[0.07] border border-blue-300/25 p-3 space-y-1.5" data-testid="tz-ins-card">
        <div className="flex items-center gap-2"><Shield className="w-5 h-5 text-blue-300" />
          <span className={`text-[14px] font-black ${plan ? 'text-white' : 'text-white/60'}`}>{plan ? plan.name.replace(/^Assurance /, '') : t('tz_uninsured', lang)}</span>
          {plan && <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full border border-cyan-300/60 text-cyan-200 font-black tracking-wider">{(gs.subscriptionTier || '').toUpperCase()}</span>}
        </div>
        {plan && nextMin !== null && <div className="text-[12px] text-white/70">{t('tz_next_payment', lang)} · {t('tz_next_in', lang, { t: fmtDuration(nextMin * 60) })}</div>}
        {gifted > 0 && <div className="text-[12px] text-pink-200">{t('tz_gifted', lang, { n: gifted })}</div>}
        <Btn variant="ghost" className="w-full !min-h-10" onClick={() => ctx.open({ kind: 'insurance' })} testId="tz-open-ins">{t('tz_open_ins', lang)}</Btn>
      </div>
      <div className="rounded-2xl bg-teal-500/10 border border-teal-300/30 p-3 space-y-1.5" data-testid="tz-loan-card">
        <div className="flex items-center gap-2"><Landmark className="w-5 h-5 text-teal-300" /><span className="text-[14px] font-black text-white">{loan ? t('tz_loan', lang) : t('tz_no_loan', lang)}</span></div>
        {loan && (
          <>
            <div className="text-[26px] font-light text-amber-300 tabular-nums">{fmtMoney(loanDue(loan))}</div>
            <div className="text-[12px] text-white/70">{t('tz_loan_due', lang, { t: fmtDuration(loanTimeLeft(gs)) })}</div>
          </>
        )}
        <Btn variant="ghost" className="w-full !min-h-10" onClick={() => ctx.open({ kind: 'insurance', section: 'credit' })} testId="tz-open-bank">{t('tz_open_bank', lang)}</Btn>
      </div>
      <LinkRow icon={<BrainCircuit className="w-5 h-5" />} label={t('xl_title', lang)} desc={t('xl_desc', lang)} onClick={() => ctx.go(['me', 'lesson'])} testId="tz-link-lesson" />
      <LinkRow icon={<User className="w-5 h-5" />} label="Profil" desc={gs.currentUserAccount || t('guest', lang)} onClick={() => ctx.launch('profile')} testId="tz-link-profile" />
      <LinkRow icon={<Settings className="w-5 h-5" />} label="Paramètres" onClick={() => ctx.launch('settings')} testId="tz-link-settings" />
    </div>
  );
};

/** The speed of the cruise control (town) or of the autopilot on the highway, one step: the keys' own rules when one of them is on, the same bounds otherwise. */
function stepSpeed(p: GameState, delta: number, highway: boolean): GameState {
  if (p.isCruiseControlOn || p.isAutopilotOn) return stepCruiseSpeed(p, delta, highway);
  const imperial = p.settings?.unitSystem === 'imperial';
  const r = autopilotSpeedRange(p);
  if (highway) {
    const v = Math.max(r.hwMin, Math.min(r.hwMax, stepSpeedKmh(p.autopilotHighwayKmh ?? 110, delta, imperial)));
    return v === p.autopilotHighwayKmh ? p : { ...p, autopilotHighwayKmh: v };
  }
  const v = Math.max(3, Math.min(Math.max(3, Math.round(rideTopSpeedKmh(p))), stepSpeedKmh(p.cruiseSpeedKmh ?? 25, delta, imperial)));
  return v === p.cruiseSpeedKmh ? p : { ...p, cruiseSpeedKmh: v };
}

export const DriveScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const setMode = (m: 'eco' | 'standard' | 'sport') => {
    if (gs.drivingMode === m) return;
    audioEngine.playChime();
    ctx.setGs((p) => notify({ ...p, drivingMode: m }, tr(p, `n_mode_${m}`), 'info'));
  };
  const stepper = (label: string, value: number, highway: boolean, testId: string) => (
    <div className="flex items-center gap-2 px-3 py-2" data-testid={testId}>
      <span className="flex-1 text-[13px] text-white">{label}</span>
      <button onClick={() => ctx.setGs((p) => stepSpeed(p, -1, highway))} aria-label="-1" className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center"><Minus className="w-4 h-4" /></button>
      <span className="w-20 text-center font-mono text-[14px] text-cyan-200">{fmtSpeed(value)}</span>
      <button onClick={() => ctx.setGs((p) => stepSpeed(p, 1, highway))} aria-label="+1" className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center"><Plus className="w-4 h-4" /></button>
    </div>
  );
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-drive">
      <div className="text-[15px] font-black text-white">{t('tz_drive', lang)}</div>
      <div className="space-y-1.5">
        {(['eco', 'standard', 'sport'] as const).map((m) => {
          const on = (gs.drivingMode || 'standard') === m;
          return (
            <button key={m} onClick={() => setMode(m)} aria-pressed={on} data-testid={`tz-drive-${m}`}
              className={`w-full min-h-14 px-3 py-2 rounded-2xl border text-left ${on ? (m === 'eco' ? 'bg-emerald-500/20 border-emerald-300' : m === 'sport' ? 'bg-rose-500/20 border-rose-300' : 'bg-cyan-400/20 border-cyan-300') : 'bg-white/[0.05] border-white/10'}`}>
              <span className="flex justify-between text-[13px] font-black text-white"><span>{m === 'eco' ? 'Eco' : m === 'standard' ? 'Standard' : 'Sport'}</span><span className="font-mono text-white/70">{fmtSpeed(rideTopSpeedKmh({ ...gs, drivingMode: m }))}</span></span>
              <span className="block text-[11px] text-white/60">{t(`tz_mode_${m}`, lang)}</span>
            </button>
          );
        })}
      </div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]">
        {stepper(t('tz_cruise_city', lang), gs.cruiseSpeedKmh ?? 25, false, 'tz-cruise-city')}
        {stepper(t('tz_cruise_hw', lang), gs.autopilotHighwayKmh ?? 110, true, 'tz-cruise-hw')}
        <div className="flex items-center gap-2 px-3 py-2" data-testid="tz-gap">
          <span className="flex-1 text-[13px] text-white">{t('tz_gap', lang)}</span>
          <button onClick={() => ctx.act('accCloser')} aria-label="-5 m" className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center"><Minus className="w-4 h-4" /></button>
          <span className="w-20 text-center font-mono text-[14px] text-cyan-200">{fmtMeters(gs.autopilotSafetyDistance ?? 20)}</span>
          <button onClick={() => ctx.act('accFarther')} aria-label="+5 m" className="w-10 h-10 rounded-xl bg-white/10 text-white flex items-center justify-center"><Plus className="w-4 h-4" /></button>
        </div>
      </div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]">
        <Toggle label={hasTenzaPilot(gs) ? t('tp_name', lang) : `${t('tp_name', lang)} 🔒 ${t('tp_locked', lang)}`} value={hasTenzaPilot(gs) && Boolean(gs.tenzaPilot)} onChange={() => ctx.setGs(toggleTenzaPilot)} testId="tz-tenza-pilot" />
        {pilotOn(gs) && <Toggle label={t('tp_view', lang)} value={Boolean(gs.settings?.pilotView)} onChange={() => ctx.setGs(togglePilotView)} testId="tz-pilot-view" />}
        <Toggle label={t('tz_regen', lang)} value={Boolean(gs.isRegenOn)} onChange={() => ctx.act('regen')} testId="tz-regen" />
        <Toggle label={t('tz_lane_keep', lang)} value={Boolean(gs.isLaneKeepOn)} onChange={() => ctx.act('laneKeep')} testId="tz-lanekeep" />
        <Toggle label={t('tz_lights', lang)} value={Boolean(gs.isHeadlightOn)} onChange={() => ctx.act('lights')} />
        <Toggle label={t('tz_power', lang)} value={gs.isBoardPowered !== false} onChange={() => ctx.act('power')} testId="tz-power-toggle" />
      </div>
    </div>
  );
};

export const LocateScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const pos = useLivePos(500);
  const mounted = gs.isMounted && !gs.isRagdoll;
  const dist = Math.hypot(pos.boardX - pos.x, pos.boardZ - pos.z);
  const dir = compassIndex(pos.x, pos.z, pos.boardX, pos.boardZ);
  const flying = Boolean(getEngine()?.isBoardFlying());
  const isSkate = gs.equippedHoverboardId === ESKATE_ID;
  const near = dist <= 3.5;
  const heading = Math.atan2(pos.boardX - pos.x, -(pos.boardZ - pos.z)) - (Math.PI - pos.heading);
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-locate">
      <div className="text-[15px] font-black text-white">{t('tz_locate', lang)}</div>
      <div className="rounded-2xl bg-white/[0.07] border border-cyan-300/25 p-4 flex flex-col items-center gap-3">
        <div className="relative w-36 h-36 rounded-full border-2 border-cyan-300/40 flex items-center justify-center bg-[radial-gradient(circle,rgba(34,211,238,0.18),transparent_65%)]">
          <Compass className="absolute w-6 h-6 text-white/25 top-2" />
          {!mounted && <span className="absolute w-1.5 h-14 rounded-full bg-gradient-to-t from-transparent to-cyan-300 origin-bottom bottom-1/2" style={{ transform: `rotate(${heading}rad)` }} />}
          <span className="w-4 h-4 rounded-full bg-white shadow-[0_0_12px_#22d3ee]" />
        </div>
        <div className="text-[14px] text-white text-center" data-testid="tz-locate-text">
          {mounted ? t('tz_on_it', lang) : t('tz_board_here', lang, { d: fmtMeters(dist), dir: t(`tz_dir_${dir}`, lang) })}
        </div>
        {!mounted && (
          <Btn className="w-full" disabled={flying} onClick={() => ctx.act('boardMount')} testId="tz-call">
            {flying ? t(isSkate ? 'tz_on_way_skate' : 'tz_on_way', lang) : near ? t('tz_mount', lang) : t(isSkate ? 'tz_call_skate' : 'tz_call', lang)}
          </Btn>
        )}
        <Btn variant="ghost" className="w-full" onClick={() => ctx.open({ kind: 'map', focus: { x: mounted ? pos.x : pos.boardX, z: mounted ? pos.z : pos.boardZ } })} testId="tz-see-map">
          <MapIcon className="w-4 h-4" />{t('tz_see_map', lang)}
        </Btn>
      </div>
    </div>
  );
};
