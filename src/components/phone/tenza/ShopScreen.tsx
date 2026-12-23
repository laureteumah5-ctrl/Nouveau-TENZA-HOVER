// TENZA app › Boutique: what the phone sells, the accessories (buy, then put
// on / take off) and the horns (hear each one, buy it for the board or put it
// back on). The boards, chargers and customisations are sold in the TENZA
// Stores (a way there). Purchases go through the shop's own functions
// (GameRules, applyShop): same prices, same discounts as in a store; a
// confirmation first, not enough money = the price greyed with what is missing.
import React, { useEffect, useState } from 'react';
import { Check, Lock, Megaphone, ShoppingBag, Sparkles, Store, Volume2 } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { ACCESSORY_MODELS, SUPPORTER_VISOR } from '../../../data/accessories';
import { SUPPORTER_PRICE_LABEL } from '../../../data/supporter';
import { isSupporter } from '../../../systems/Supporter';
import { RARITY_INFO, SUPPORTER_BOARD } from '../../../data/hoverboards';
import { DEFAULT_HORN, HORN_MODELS, hornKey } from '../../../data/horns';
import { hornPlayer } from '../../../utils/hornSound';
import { buyAccessory, buyCustomization, isCustomizationUnlocked, priceTtc, toggleAccessory, type ShopResult } from '../../../systems/GameRules';
import { applyShop } from '../../../systems/shopApply';
import { routeToNearestStore } from '../../../systems/storeRoute';
import { audioEngine } from '../../../utils/audio';
import { fmtDist, fmtMoney, fmtSpeed, localizeText } from '../../../utils/units';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';
import { Btn, ConfirmSheet } from '../ui';

type Pending = { label: string; price: number; run: () => void };

export const ShopScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [pending, setPending] = useState<Pending | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => hornPlayer.stop('preview'), []);
  const cust = gs.boardCustomizations?.[gs.equippedHoverboardId] || gs.customization;
  const horn = cust?.horn || DEFAULT_HORN;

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
  const listen = (id: string) => {
    const h = hornPlayer.preview(id);
    setPlaying(id);
    window.setTimeout(() => setPlaying((p) => (p === id ? null : p)), Math.max(0.6, (h?.end ?? 1) - (h?.start ?? 0)) * 1000);
  };
  const head = (icon: React.ReactNode, title: string) => (
    <h3 className="pt-2 text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/75 flex items-center gap-1.5">{icon}{title}</h3>
  );

  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-shop">
      <div className="p-3 space-y-2">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-amber-300" />
          <div className="text-[15px] font-black text-white">{t('tz_shop', lang)}</div>
          <span className="ml-auto text-[12px] font-mono text-amber-200">{fmtMoney(gs.money, { cents: false })}</span>
        </div>

        {/* Supporter Pack: its card is in the shop's « Supporter » tab */}
        <button onClick={() => ctx.open({ kind: 'shop', tab: 'supporter' })} data-testid="tz-supporter"
          className="w-full min-h-14 rounded-2xl border border-cyan-300/40 bg-gradient-to-r from-cyan-500/15 to-emerald-500/15 p-3 flex items-center gap-3 text-left">
          <Sparkles className="w-5 h-5 shrink-0 text-cyan-200" />
          <span className="min-w-0">
            <span className="block text-[13px] font-black text-white">{t('supporter_title', lang)}</span>
            <span className="block text-[11px] text-white/60">{isSupporter(gs) ? t('supporter_active', lang) : `${SUPPORTER_PRICE_LABEL} · ${t('supporter_power', lang, { v: fmtSpeed(SUPPORTER_BOARD.maxSpeedKmh), a: fmtDist(SUPPORTER_BOARD.autonomyKm, 0) })}`}</span>
          </span>
        </button>

        {head(<ShoppingBag className="w-3.5 h-3.5" />, t('tz_accessories', lang))}
        {ACCESSORY_MODELS.map((a) => {
          const owned = gs.ownedAccessoryIds.includes(a.id);
          const on = (gs.equippedAccessoryIds || []).includes(a.id);
          const ttc = priceTtc(gs, 'accessory', a.price);
          return (
            <div key={a.id} className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 flex items-center gap-3" data-testid={`tz-acc-${a.id}`}>
              <div className="flex-1 min-w-0"><div className="text-[13px] font-bold text-white truncate">{a.name}{a.rarity && <span className="ml-1.5 text-[10px] font-mono" style={{ color: RARITY_INFO[a.rarity].color }}>{t(RARITY_INFO[a.rarity].key, lang).toUpperCase()}</span>}</div><div className="text-[11px] text-white/55 truncate">{localizeText(a.statBonus)}</div></div>
              {owned ? (
                <Btn variant={on ? 'ghost' : 'primary'} className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => { audioEngine.playChime(); ctx.setGs((p) => toggleAccessory(p, a.id)); }} testId={`tz-acc-toggle-${a.id}`}>
                  {on ? t('tz_remove', lang) : t('tz_install', lang)}
                </Btn>
              ) : priceBtn(ttc, () => buy(a.name, ttc, (p) => buyAccessory(p, a.id)), `tz-acc-buy-${a.id}`)}
            </div>
          );
        })}
        {(() => {
          const a = SUPPORTER_VISOR;
          const owned = isSupporter(gs) && gs.ownedAccessoryIds.includes(a.id);
          const on = (gs.equippedAccessoryIds || []).includes(a.id);
          return (
            <div className="rounded-2xl bg-white/[0.06] border border-cyan-300/25 p-3 flex items-center gap-3" data-testid={`tz-acc-${a.id}`}>
              <div className="flex-1 min-w-0"><div className="text-[13px] font-bold text-white truncate">{a.name}</div><div className="text-[11px] text-white/55 truncate">{t('supporter_cosmetic', lang)}</div></div>
              {owned ? (
                <Btn variant={on ? 'ghost' : 'primary'} className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => { audioEngine.playChime(); ctx.setGs((p) => toggleAccessory(p, a.id)); }} testId={`tz-acc-toggle-${a.id}`}>
                  {on ? t('tz_remove', lang) : t('tz_install', lang)}
                </Btn>
              ) : (
                <Btn variant="ghost" className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => ctx.open({ kind: 'shop', tab: 'supporter' })} testId={`tz-acc-locked-${a.id}`}>
                  <Lock className="w-3.5 h-3.5" />{t('supporter_locked', lang)}
                </Btn>
              )}
            </div>
          );
        })()}

        {head(<Megaphone className="w-3.5 h-3.5" />, t('tz_horns', lang))}
        <p className="text-[11px] text-white/50">{t('tz_horns_hint', lang)}</p>
        {HORN_MODELS.map((h) => {
          const key = hornKey(h.id);
          const unlocked = isCustomizationUnlocked(gs, key);
          const active = horn === h.id;
          const ttc = priceTtc(gs, 'customization', h.price);
          return (
            <div key={h.id} className={`rounded-2xl border p-2.5 flex items-center gap-2 ${active ? 'bg-cyan-400/12 border-cyan-300/60' : 'bg-white/[0.06] border-white/10'}`} data-testid={`tz-horn-${h.id}`}>
              <button onClick={() => listen(h.id)} aria-label={t('horn_listen', lang)}
                className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${playing === h.id ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-white/85'}`}>
                <Volume2 className="w-4 h-4" />
              </button>
              <div className="flex-1 min-w-0 text-[13px] font-bold text-white truncate">{h.id === DEFAULT_HORN ? `${h.name} · ${t('horn_stock', lang)}` : h.name}</div>
              {active ? <span className="shrink-0 text-[11px] text-emerald-300 flex items-center gap-1"><Check className="w-4 h-4" />{t('tz_equipped', lang)}</span>
                : unlocked ? <Btn className="shrink-0 !min-h-9 !px-3 text-[12px]" onClick={() => { audioEngine.playChime(); ctx.setGs((p) => applyShop(p, buyCustomization(p, key, h.price, { horn: h.id }), undefined, false)); }} testId={`tz-horn-use-${h.id}`}>{t('tz_install', lang)}</Btn>
                  : priceBtn(ttc, () => buy(h.name, ttc, (p) => buyCustomization(p, key, h.price, { horn: h.id })), `tz-horn-buy-${h.id}`)}
            </div>
          );
        })}

        <div className="rounded-2xl bg-cyan-400/10 border border-cyan-300/35 p-3 mt-3 space-y-2">
          <p className="text-[11.5px] text-white/70">{t('tz_shop_store', lang)}</p>
          <Btn variant="ghost" className="w-full !min-h-10" onClick={() => ctx.setGs(routeToNearestStore)}><Store className="w-4 h-4" />{t('st_go', lang)}</Btn>
        </div>
      </div>
      {pending && (
        <ConfirmSheet title={t('tz_buy_for', lang, { price: fmtMoney(pending.price) })} text={pending.label} confirm={t('tz_confirm', lang)} cancel={t('tz_cancel', lang)}
          onCancel={() => setPending(null)} onConfirm={() => { pending.run(); setPending(null); }} />
      )}
    </div>
  );
};
