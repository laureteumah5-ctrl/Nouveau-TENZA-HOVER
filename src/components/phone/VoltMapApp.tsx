// VoltMap: charging. The nearest stations, rest areas and kerbside posts with
// their distance, power, time and estimated cost (the same estimates as the
// charging terminal), "go there" (the GPS waypoint); at a terminal it opens
// the terminal; while charging the progress, the time left and a stop button.
// The batteries of every board owned and the charger equipped. The same panel
// is the TENZA app's Workshop › Charging screen.
import React from 'react';
import { BatteryCharging, MapPin, Navigation, PlugZap, Square } from 'lucide-react';
import { t } from '../../utils/i18n';
import { getHoverboard } from '../../data/hoverboards';
import { getCharger } from '../../data/chargers';
import { chargeCostEstimate, chargeEtaSeconds, notify, stopCharging, tr } from '../../systems/GameRules';
import { nearestChargers } from '../../systems/Repairs';
import { statusBattery } from '../../systems/Phone';
import { getEffectiveStats } from '../../utils/stats';
import { fmtDist, fmtMoney } from '../../utils/units';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, Screen, Section } from './ui';
import { fmtDuration, fmtMeters, useLivePos } from './hooks';

export const ChargingPanel: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const pos = useLivePos();
  const bat = statusBattery(gs);
  const list = nearestChargers(pos.x, pos.z, 6);
  const atTerminal = gs.nearbyInteraction?.kind === 'station';
  const charger = getCharger(gs.equippedChargerId);
  const go = (x: number, z: number, name: string) =>
    ctx.setGs((p) => notify({ ...p, pinnedWaypoint: { x, z, name } }, tr(p, 'pit_route_set', { name }), 'success'));
  return (
    <div className="pb-4" data-testid="voltmap">
      <div className="p-3 space-y-3">
        <Card className="flex items-center gap-3">
          <div className="relative w-16 h-16 shrink-0">
            <svg viewBox="0 0 64 64" className="w-full h-full -rotate-90" aria-hidden>
              <circle cx="32" cy="32" r="27" stroke="rgba(255,255,255,0.12)" strokeWidth="6" fill="none" />
              <circle cx="32" cy="32" r="27" stroke={bat.low ? '#f43f5e' : '#a3e635'} strokeWidth="6" fill="none" strokeLinecap="round" strokeDasharray={`${(bat.pct / 100) * 169.6} 169.6`} />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[13px] font-black text-white">{bat.pct}%</span>
          </div>
          <div className="min-w-0 text-[12px]">
            <div className="text-white font-bold">{t('volt_range', lang)}</div>
            <div className="text-lime-300 font-mono text-[15px]">{fmtDist(gs.currentBatteryKm ?? 0)}</div>
            <div className="text-white/55">{t('volt_charger', lang)} · {charger.name}</div>
          </div>
        </Card>
        {gs.isCharging && (
          <Card className="border-lime-400/40 bg-lime-500/10 space-y-2" testId="volt-charging">
            <div className="flex items-center gap-2 font-black text-lime-200"><BatteryCharging className="w-4 h-4" />{t('volt_charging_now', lang)}</div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-lime-400 transition-[width]" style={{ width: `${bat.pct}%` }} /></div>
            <div className="flex justify-between text-[12px] text-white/75"><span>{bat.pct} %</span><span>{t('volt_left', lang, { t: fmtDuration(chargeEtaSeconds(gs)) })}</span></div>
            <Btn variant="ghost" className="w-full" onClick={() => ctx.setGs((p) => stopCharging(p))} testId="volt-stop"><Square className="w-4 h-4" />{t('volt_stop', lang)}</Btn>
          </Card>
        )}
        {atTerminal && !gs.isCharging && (
          <Card className="border-cyan-400/40 bg-cyan-500/10 space-y-2">
            <div className="flex items-center gap-2 font-black text-cyan-200"><PlugZap className="w-4 h-4" />{t('volt_at_terminal', lang)}</div>
            <Btn className="w-full" onClick={() => ctx.open({ kind: 'charging' })} testId="volt-open-terminal">{t('volt_open_terminal', lang)}</Btn>
          </Card>
        )}
      </div>
      <Section title={t('volt_nearby', lang)}>
        {list.map(({ station: st, dist }) => (
          <div key={st.id} className="px-3 py-2.5 flex items-center gap-3">
            <span className="shrink-0 w-9 h-9 rounded-xl bg-lime-400/15 text-lime-200 flex items-center justify-center"><MapPin className="w-4 h-4" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] font-bold text-white truncate">{st.name}</span>
              <span className="block text-[11px] text-white/55">{t(`volt_type_${st.type}`, lang)} · {st.maxKw} kW · {fmtMeters(dist)}</span>
              <span className="block text-[11px] text-white/45">{t('volt_full_in', lang, { t: fmtDuration(chargeEtaSeconds(gs, st.maxKw)) })} · ≈ {fmtMoney(chargeCostEstimate(gs, st.maxKw))}</span>
            </span>
            <button onClick={() => go(st.x, st.z, st.name)} className="shrink-0 min-h-10 px-3 rounded-xl bg-white/10 text-[12px] font-bold text-white flex items-center gap-1" data-testid={`volt-go-${st.id}`}>
              <Navigation className="w-3.5 h-3.5" />{t('volt_go', lang)}
            </button>
          </div>
        ))}
      </Section>
      <Section title={t('volt_boards', lang)}>
        {gs.ownedHoverboardIds.map((id) => {
          const b = getHoverboard(id);
          const max = Math.max(0.001, getEffectiveStats(gs, id).totalMaxAutonomy);
          const km = id === gs.equippedHoverboardId ? gs.currentBatteryKm : gs.hoverboardBatteries?.[id] ?? max;
          const pct = b.autonomyKm >= 9999 || b.isIndestructible ? 100 : Math.max(0, Math.min(100, Math.round((km / max) * 100)));
          return (
            <div key={id} className="px-3 py-2 flex items-center gap-3 text-[12px]">
              <span className="flex-1 min-w-0 truncate text-white">{b.name}{id === gs.equippedHoverboardId ? ' ●' : ''}</span>
              <span className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden"><span className={`block h-full ${pct < 15 ? 'bg-rose-500' : 'bg-lime-400'}`} style={{ width: `${pct}%` }} /></span>
              <span className="w-10 text-right font-mono text-white/75">{pct}%</span>
            </div>
          );
        })}
      </Section>
    </div>
  );
};

export const VoltMapApp: React.FC = () => {
  const ctx = usePhoneCtx();
  return (
    <Screen title={<AppTitle id="charging" size={26} />} onBack={ctx.back} backLabel={t('phone_back', ctx.lang)}>
      <ChargingPanel />
    </Screen>
  );
};
