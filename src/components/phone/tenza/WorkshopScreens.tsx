// TENZA app › Workshop: the board's upgrades (what each changes), its
// autopilot module (which insurance brings it), the accessories and chargers;
// the maintenance (remote diagnosis, the repair quote with its discounts,
// repairs at a station only, the route to the nearest one, the history); the
// charging (VoltMap's panel). Purchases go through the shop's own function,
// with a confirmation; not enough money = the button greyed with what is
// missing.
import React, { useState } from 'react';
import { BatteryCharging, Bot, Check, Cpu, HeartPulse, Navigation, ShoppingBag, Wrench } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { getAutopilotModule, getHoverboard, INSURANCE_AUTOPILOT } from '../../../data/hoverboards';
import { UPGRADE_MODELS } from '../../../data/upgrades';
import { ACCESSORY_MODELS } from '../../../data/accessories';
import { CHARGER_MODELS } from '../../../data/chargers';
import type { UpgradesOwned } from '../../../types';
import { buyAccessory, buyCharger, buyUpgrade, notify, priceTtc, toggleAccessory, tr, type ShopResult } from '../../../systems/GameRules';
import { applyShop } from '../../../systems/shopApply';
import { nearestServiceStation, repairQuote } from '../../../systems/Repairs';
import { INSURANCE_PLANS } from '../../../utils/subscriptions';
import { upgradesOf } from '../../../utils/stats';
import { audioEngine } from '../../../utils/audio';
import { fmtMoney, localizeText } from '../../../utils/units';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';
import { Btn, ConfirmSheet } from '../ui';
import { ChargingPanel } from '../VoltMapApp';
import { fmtDuration, fmtMeters, useLivePos } from '../hooks';
import { LinkRow, PartBar } from './parts';

export const WorkshopScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const q = repairQuote(gs);
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-2" data-testid="tz-workshop">
      <div className="text-[15px] font-black text-white pb-1">{t('tz_tab_workshop', lang)}</div>
      <LinkRow icon={<Cpu className="w-5 h-5" />} label={t('tz_upgrades', lang)} desc={`${t('tz_autopilot', lang)} · ${t('tz_accessories', lang)} · ${t('tz_chargers', lang)}`} onClick={() => ctx.push('upgrades')} testId="tz-link-upgrades" />
      <LinkRow icon={<HeartPulse className="w-5 h-5" />} label={t('tz_maint', lang)} desc={`${t('tz_health', lang)} ${Math.round(q.health)} %`} onClick={() => ctx.push('maintenance')} testId="tz-link-maintenance"
        badge={q.needsRepair ? <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> : undefined} />
      <LinkRow icon={<BatteryCharging className="w-5 h-5" />} label={t('tz_charge', lang)} onClick={() => ctx.push('charge')} testId="tz-link-charge" />
    </div>
  );
};

type Pending = { label: string; price: number; run: () => void };

export const UpgradesScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [pending, setPending] = useState<Pending | null>(null);
  const ups = upgradesOf(gs);
  const module = getAutopilotModule(gs.autopilotModules, gs.equippedHoverboardId, gs.subscriptionTier);
  // (the purchase is worked out from the state at the time it is confirmed)
  const buy = (label: string, ttc: number, make: (p: typeof gs) => ShopResult) => setPending({
    label, price: ttc, run: () => { ctx.setGs((p) => applyShop(p, make(p), 'n_bought')); phoneHaptic(ctx, 20); },
  });
  const priceBtn = (ttc: number, onClick: () => void, testId?: string) => {
    const missing = Math.max(0, ttc - gs.money);
    return (
      <Btn variant="amber" disabled={missing > 0} onClick={onClick} className="shrink-0 !min-h-9 !px-3 text-[12px]" testId={testId}>
        {missing > 0 ? t('tz_missing', lang, { m: fmtMoney(missing) }) : ttc === 0 ? t('tz_free', lang) : fmtMoney(ttc)}
      </Btn>
    );
  };
  // (a link only where another app has more: the insurance; the shop is in the TENZA Stores)
  const head = (title: string, target: Parameters<typeof ctx.open>[0] | null) => (
    <div className="flex items-center justify-between pt-2">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/75">{title}</h3>
      {target && <button onClick={() => ctx.open(target)} className="text-[11px] text-cyan-300 flex items-center gap-0.5"><ShoppingBag className="w-3.5 h-3.5" />{t('tz_in_shop', lang)}</button>}
    </div>
  );
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-upgrades">
      <div className="p-3 space-y-2">
        <div className="text-[15px] font-black text-white">{t('tz_upgrades', lang)}</div>
        {head(t('tz_upgrades', lang), null)}
        {UPGRADE_MODELS.map((u) => {
          const owned = Boolean(ups[u.id as keyof UpgradesOwned]);
          const ttc = priceTtc(gs, 'upgrade', u.price);
          return (
            <div key={u.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-start gap-3" data-testid={`tz-upg-${u.id}`}>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-bold text-white">{u.name}</div>
                <div className="text-[11px] text-white/60 leading-snug">{localizeText(u.description)}</div>
              </div>
              {owned ? <span className="shrink-0 text-[11px] text-emerald-300 flex items-center gap-1"><Check className="w-4 h-4" />{t('tz_owned', lang)}</span>
                : priceBtn(ttc, () => buy(u.name, ttc, (p) => buyUpgrade(p, u.id as keyof UpgradesOwned, u.price)), `tz-buy-upg-${u.id}`)}
            </div>
          );
        })}
        {head(t('tz_autopilot', lang), { kind: 'insurance' })}
        <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-1.5" data-testid="tz-ap">
          <div className="flex items-center gap-2 text-[13px] text-white font-bold"><Bot className="w-4 h-4 text-emerald-300" />{module ? module.toUpperCase() : t('tz_ap_none', lang)}</div>
          {(['basic', 'confort', 'elite'] as const).map((plan) => (
            <div key={plan} className={`text-[11px] flex justify-between ${module === INSURANCE_AUTOPILOT[plan] ? 'text-emerald-200' : 'text-white/55'}`}>
              <span>{INSURANCE_AUTOPILOT[plan].toUpperCase()}</span><span>{t('tz_ap_plan', lang, { plan: INSURANCE_PLANS[plan].name.replace(/^Assurance /, '') })}</span>
            </div>
          ))}
          <Btn variant="ghost" className="w-full !min-h-9" onClick={() => ctx.open({ kind: 'insurance' })}>{t('tz_open_ins', lang)}</Btn>
        </div>
        {head(t('tz_accessories', lang), null)}
        {ACCESSORY_MODELS.map((a) => {
          const owned = gs.ownedAccessoryIds.includes(a.id);
          const on = (gs.equippedAccessoryIds || []).includes(a.id);
          const ttc = priceTtc(gs, 'accessory', a.price);
          return (
            <div key={a.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-center gap-3">
              <div className="flex-1 min-w-0"><div className="text-[13px] font-bold text-white truncate">{a.name}</div><div className="text-[11px] text-white/55 truncate">{localizeText(a.statBonus)}</div></div>
              {owned ? (
                <Btn variant={on ? 'ghost' : 'primary'} className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => { audioEngine.playChime(); ctx.setGs((p) => toggleAccessory(p, a.id)); }}>
                  {on ? t('tz_remove', lang) : t('tz_install', lang)}
                </Btn>
              ) : priceBtn(ttc, () => buy(a.name, ttc, (p) => buyAccessory(p, a.id)))}
            </div>
          );
        })}
        {head(t('tz_chargers', lang), null)}
        {CHARGER_MODELS.map((c) => {
          const owned = gs.ownedChargerIds.includes(c.id);
          const on = gs.equippedChargerId === c.id;
          const ttc = priceTtc(gs, 'charger', c.price);
          return (
            <div key={c.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-center gap-3">
              <div className="flex-1 min-w-0"><div className="text-[13px] font-bold text-white truncate">{c.name}</div><div className="text-[11px] text-white/55">{t('tz_charge_full', lang, { t: fmtDuration(c.chargeTimeMinutes * 60) })}</div></div>
              {on ? <span className="shrink-0 text-[11px] text-emerald-300 flex items-center gap-1"><Check className="w-4 h-4" />{t('tz_equipped', lang)}</span>
                : owned ? <Btn className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => { audioEngine.playChime(); ctx.setGs((p) => ({ ...p, equippedChargerId: c.id })); }}>{t('tz_install', lang)}</Btn>
                  : priceBtn(ttc, () => buy(c.name, ttc, (p) => buyCharger(p, c.id)))}
            </div>
          );
        })}
      </div>
      {pending && (
        <ConfirmSheet title={t('tz_buy_for', lang, { price: fmtMoney(pending.price) })} text={pending.label} confirm={t('tz_confirm', lang)} cancel={t('tz_cancel', lang)}
          onCancel={() => setPending(null)} onConfirm={() => { pending.run(); setPending(null); }} />
      )}
    </div>
  );
};

export const MaintenanceScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const pos = useLivePos();
  const q = repairQuote(gs);
  const near = nearestServiceStation(pos.x, pos.z);
  const part = (k: 'thruster' | 'levitation' | 'coupling') => t(`tz_part_${k}`, lang);
  const price = (v: number) => (v > 0 ? fmtMoney(v) : t('tz_free', lang));
  const route = () => ctx.setGs((p) => notify({ ...p, pinnedWaypoint: { x: near.station.x, z: near.station.z, name: near.station.name } }, tr(p, 'pit_route_set', { name: near.station.name }), 'success'));
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-maintenance">
      <div className="text-[15px] font-black text-white">{t('tz_maint', lang)}</div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-2">
        <div className="text-[10px] uppercase tracking-[0.14em] text-white/50">{t('tz_diag', lang)} · {t('tz_health', lang)} {Math.round(q.health)} %</div>
        <PartBar label={part('thruster')} value={q.parts.thruster} />
        <PartBar label={part('levitation')} value={q.parts.levitation} />
        <PartBar label={part('coupling')} value={q.parts.coupling} />
      </div>
      <div className="rounded-2xl bg-white/[0.06] border border-amber-300/25 p-3 space-y-1.5" data-testid="tz-quote">
        <div className="text-[10px] uppercase tracking-[0.14em] text-white/50">{t('tz_quote', lang)}</div>
        {!q.needsRepair && <div className="text-[13px] text-emerald-300">{t('tz_good', lang)}</div>}
        {q.needsRepair && (
          <>
            {(['thruster', 'levitation', 'coupling'] as const).map((k) => (
              <div key={k} className="flex justify-between text-[12px]"><span className="text-white/70">{part(k)}</span><span className="font-mono text-amber-200">{price(q[k])}</span></div>
            ))}
            <div className="flex justify-between text-[13px] pt-1 border-t border-white/10"><span className="text-white font-bold">{t('tz_quote_all', lang)}</span><span className="font-mono text-amber-300 font-bold" data-testid="tz-quote-total">{price(q.total)}</span></div>
            <div className="flex justify-between text-[11px]"><span className="text-white/55">{t('tz_quote_full', lang)}</span><span className="font-mono text-white/70">{price(q.full)}</span></div>
          </>
        )}
        {q.expressKit && <div className="text-[11px] text-emerald-300">{t('tz_kit', lang)}</div>}
        {gs.subscriptionTier && <div className="text-[11px] text-cyan-200/80">{INSURANCE_PLANS[gs.subscriptionTier].name}</div>}
      </div>
      {gs.isNearServiceStation ? (
        <Btn className="w-full" onClick={() => ctx.open({ kind: 'station' })} testId="tz-repair-at"><Wrench className="w-4 h-4" />{t('tz_repair_at', lang)}</Btn>
      ) : (
        <div className="space-y-2">
          <p className="text-[12px] text-white/65">{t('tz_repair_far', lang)}</p>
          <Btn className="w-full" onClick={route} testId="tz-route-station"><Navigation className="w-4 h-4" />{t('tz_route_station', lang)}</Btn>
          <p className="text-[11px] text-white/50 text-center">{near.station.name} · {t('dist_crow', lang, { d: fmtMeters(near.dist) })}</p>
        </div>
      )}
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]" data-testid="tz-history">
        <div className="px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-white/50">{t('tz_history', lang)}</div>
        {(gs.maintenanceLog || []).length === 0 && <div className="px-3 py-3 text-[12px] text-white/45">{t('tz_history_empty', lang)}</div>}
        {(gs.maintenanceLog || []).map((m) => (
          <div key={`${m.at}-${m.what}`} className="px-3 py-2 flex items-center gap-2 text-[12px]">
            <span className="text-white/50 w-14 shrink-0">{new Date(m.at).toLocaleDateString(lang, { day: '2-digit', month: '2-digit' })}</span>
            <span className="flex-1 min-w-0 truncate text-white">{m.what === 'all' ? t('tz_quote_all', lang) : m.what === 'full' ? t('tz_quote_full', lang) : part(m.what)} · {getHoverboard(m.boardId).name}</span>
            <span className="font-mono text-amber-200">{price(m.cost)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ChargeScreen: React.FC = () => (
  <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-charge"><ChargingPanel /></div>
);
