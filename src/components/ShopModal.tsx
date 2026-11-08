// Shop: hoverboards, chargers, accessories, upgrades, customisation.
// Every purchase goes through systems/GameRules (single source of rules).
import React, { useState } from 'react';
import { X, ShoppingBag, Check, Lock, Zap, BatteryCharging, Shield, Glasses, Backpack, Cpu, Wrench, Palette, Bot, Coins, Atom, Volume2, Megaphone, UserRound, RotateCcw } from 'lucide-react';
import type { GameState, UpgradesOwned } from '../types';
import { HOVERBOARD_MODELS, KWH_PER_KM, RARITY_INFO, HoverboardRarity, STARTER_BOARD_ID, INSURANCE_AUTOPILOT, getAutopilotModule, getHoverboard } from '../data/hoverboards';
import { ACCESSORY_MODELS, ACCESSORY_EFFECTS } from '../data/accessories';
import { CHARGER_MODELS } from '../data/chargers';
import { UPGRADE_MODELS } from '../data/upgrades';
import { HoverboardVisualCard } from './HoverboardVisualCard';
import {
  buyAccessory, buyCharger, buyCustomization, buyHoverboard, buyLook, buyUpgrade, getSellPrice, isLookUnlocked, isCustomizationUnlocked, priceTtc, switchHoverboard,
  sellHoverboard, shopPurchase, toggleAccessory, notify, tr, ShopResult,
} from '../systems/GameRules';
import { getDecalBonus, getThrusterBonus, getEffectiveStats, upgradesOf } from '../utils/stats';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';
import { INSURANCE_PLANS } from '../utils/subscriptions';
import { HORN_MODELS, DEFAULT_HORN, hornKey } from '../data/horns';
import { hornPlayer } from '../utils/hornSound';
import { DEFAULT_LOOK, LOOK_OPTIONS } from '../data/character';
import { CharacterPreview } from './CharacterPreview';
import { centimetres, fmtDist, fmtMoney, fmtSpeed, localizeText, metres } from '../utils/units';

type Tab = 'hoverboards' | 'hoverboards_x' | 'chargers' | 'accessories' | 'upgrades' | 'custom' | 'character';

const StatBar: React.FC<{ label: string; ratio: number; value: string; color?: string }> = ({ label, ratio, value, color = 'bg-cyan-400' }) => (
  <div className="grid grid-cols-[88px_1fr_70px] items-center gap-2 text-[10px]">
    <span className="text-white/45 uppercase tracking-wide">{label}</span>
    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${Math.max(3, Math.min(100, ratio * 100))}%` }} /></div>
    <span className="text-right font-mono text-white/75">{value}</span>
  </div>
);

/** Autopilot modules, each included with one insurance (no longer sold apart). */
const AP_TIERS = (['basic', 'confort', 'elite'] as const).map((plan) => ({ tier: INSURANCE_AUTOPILOT[plan], plan: INSURANCE_PLANS[plan].name.replace(/^Assurance /, '') }));

export const ShopModal: React.FC<{ gameState: GameState; setGameState: React.Dispatch<React.SetStateAction<GameState>>; onClose: () => void; initialTab?: Tab }> = ({ gameState, setGameState, onClose, initialTab }) => {
  const lang = gameState.language || 'fr';
  const [tab, setTab] = useState<Tab>(initialTab ?? 'hoverboards');
  const s = gameState;

  const apply = (fn: (p: GameState) => ShopResult, success?: string) => {
    setGameState((p) => {
      const r = shopPurchase(p, fn(p));
      if ('reason' in r) {
        audioEngine.playBuzzer();
        return notify(p, tr(p, r.reason === 'funds' ? 'n_no_funds' : r.reason === 'equipped' ? 'n_sell_equipped' : r.reason === 'mounted' ? 'n_board_dismount_first' : 'n_unavailable'), 'warning');
      }
      audioEngine.playPurchaseSound();
      const next = (r as { state: GameState }).state;
      return success ? notify(next, tr(next, success), 'success') : next;
    });
  };

  const tabs: { id: Tab; icon: React.ReactNode }[] = [
    { id: 'hoverboards', icon: <Zap className="w-4 h-4" /> },
    { id: 'hoverboards_x', icon: <Atom className="w-4 h-4" /> },
    { id: 'chargers', icon: <BatteryCharging className="w-4 h-4" /> },
    { id: 'accessories', icon: <Shield className="w-4 h-4" /> },
    { id: 'upgrades', icon: <Wrench className="w-4 h-4" /> },
    { id: 'custom', icon: <Palette className="w-4 h-4" /> },
    { id: 'character', icon: <UserRound className="w-4 h-4" /> },
  ];

  const priceTag = (base: number, ttc: number) => (
    <span className="font-mono">
      {ttc === 0 ? t('free', lang) : fmtMoney(ttc)}
      {base > 0 && ttc < base * 1.1856 - 0.01 && <span className="line-through text-white/30 ml-1 text-[10px]">{fmtMoney(base * 1.1856, { cents: false })}</span>}
    </span>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 short:p-0 short:items-stretch">
      <div className="w-full max-w-6xl h-[92dvh] flex flex-col bg-[#070910] border border-cyan-400/25 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(6,182,212,0.15)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        <div className="flex items-center justify-between p-4 border-b border-white/10 gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300"><ShoppingBag className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg font-bold text-white uppercase">{t('shop', lang)} TENZA</h2>
              <p className="text-[11px] text-white/40">{t('shop_tax_note', lang)}{s.subscriptionTier ? ` · ${t('insurance', lang)} ${s.subscriptionTier.toUpperCase()} -${INSURANCE_PLANS[s.subscriptionTier].discountPercentNonHoverboard}%` : ''}</p>
            </div>
          </div>
          <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10">
            {tabs.map((tb) => (
              <button key={tb.id} onClick={() => setTab(tb.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 ${tab === tb.id ? 'bg-cyan-400 text-black' : 'text-white/60 hover:text-white'}`}>
                {tb.icon} <span className="hidden sm:inline">{t(`shop_tab_${tb.id}`, lang)}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <div className="px-3 h-9 rounded-xl bg-amber-500/10 border border-amber-400/40 text-amber-300 font-mono font-bold flex items-center gap-1.5"><Coins className="w-4 h-4" />{fmtMoney(s.money, { cents: false })}</div>
            <button onClick={onClose} className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {(tab === 'hoverboards' || tab === 'hoverboards_x') && s.isMounted && (
            <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">🛹 {t('shop_dismount_note', lang)}</div>
          )}
          {tab === 'hoverboards_x' && (
            <div className="mb-3 rounded-xl border border-blue-400/40 bg-blue-500/10 px-3 py-2 text-xs text-blue-100 flex items-center gap-2"><Atom className="w-4 h-4 shrink-0 text-cyan-300" />{t('shop_x_intro', lang)}</div>
          )}
          {(tab === 'hoverboards' || tab === 'hoverboards_x') && (
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
              {/* Classic TENZA boards, or the Hoverboard-X line */}
              {HOVERBOARD_MODELS.filter((b) => (b.category === 'x') === (tab === 'hoverboards_x')).map((b) => {
                const owned = s.ownedHoverboardIds.includes(b.id);
                const equipped = s.equippedHoverboardId === b.id;
                const price = priceTtc(s, 'hoverboard', b.price, b.id);
                const rarity = RARITY_INFO[(b.rarity || 'commun') as HoverboardRarity];
                const module = getAutopilotModule(s.autopilotModules, b.id, s.subscriptionTier);
                const fromInsurance = !!module && b.id !== STARTER_BOARD_ID && !!s.subscriptionTier && INSURANCE_AUTOPILOT[s.subscriptionTier] === module;
                const eff = owned ? getEffectiveStats(s, b.id) : null;
                return (
                  <div key={b.id} className={`rounded-2xl border p-3 flex flex-col gap-2 ${equipped ? 'bg-cyan-400/10 border-cyan-400/70' : owned ? 'bg-white/[0.04] border-emerald-400/30' : 'bg-white/[0.02] border-white/10'}`}>
                    <HoverboardVisualCard modelId={b.id} className="w-full !p-3" />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-black text-white leading-tight">{b.name}</div>
                        <div className="text-[10px] font-mono" style={{ color: rarity.color }}>{t(rarity.key, lang).toUpperCase()} · {b.badge}</div>
                      </div>
                      {equipped ? <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-400 text-black font-black">{t('equipped', lang)}</span>
                        : owned ? <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-bold">{t('owned', lang)}</span> : null}
                    </div>
                    <p className="text-[11px] text-white/55 leading-snug">{localizeText(b.description)}</p>
                    <div className="space-y-1">
                      <StatBar label={t('stat_speed', lang)} ratio={b.maxSpeedKmh / 500} value={`${fmtSpeed(b.maxSpeedKmh)}`} />
                      <StatBar label={t('stat_accel', lang)} ratio={(b.accelerationLevel ?? 5) / 10} value={`${b.accelerationLevel ?? 5}/10`} color="bg-fuchsia-400" />
                      <StatBar label={t('stat_autonomy', lang)} ratio={Math.log10(b.autonomyKm) / 5} value={b.autonomyKm >= 9999 ? '∞' : `${fmtDist(b.autonomyKm)}`} color="bg-emerald-400" />
                      <StatBar label={t('stat_handling', lang)} ratio={(b.handlingLevel ?? 5) / 10} value={`${b.handlingLevel ?? 5}/10`} color="bg-violet-400" />
                      {b.wheelInches ? (
                        <StatBar label={t('stat_wheels', lang)} ratio={b.wheelInches / 12} value={`${String(b.wheelInches).replace('.', ',')}″`} color="bg-sky-400" />
                      ) : (
                        <StatBar label={t('stat_levitation', lang)} ratio={(b.floatingHeightCm ?? 10) / 90} value={centimetres(b.floatingHeightCm ?? 10)} color="bg-sky-400" />
                      )}
                      <StatBar label={t('stat_headlights', lang)} ratio={(b.headlightRangeM ?? 10) / 150} value={metres(b.headlightRangeM ?? 10)} color="bg-amber-300" />
                      <StatBar label={t('stat_battery', lang)} ratio={Math.log10(b.autonomyKm * KWH_PER_KM + 1) / 4.2} value={`${(b.autonomyKm * KWH_PER_KM).toFixed(b.autonomyKm < 100 ? 1 : 0)} kWh`} color="bg-lime-400" />
                    </div>
                    <div className="text-[10px] text-white/45"><Cpu className="inline w-3 h-3 mr-1" />{localizeText(b.technologySpec ?? '')} · {b.weightKg} kg{b.isIndestructible ? ` · ${t('indestructible', lang)}` : ''}{b.noInsuranceRequired ? ` · ${t('no_insurance', lang)}` : ''}</div>
                    {eff && <div className="text-[10px] font-mono text-cyan-200/70">{t('effective', lang)} : {fmtSpeed(eff.totalMaxSpeed)} · {fmtDist(eff.totalMaxAutonomy)} · {t('battery_health', lang)} {Math.round(eff.batteryHealth)}%</div>}
                    <div className="mt-auto flex gap-2 pt-1">
                      {!owned && (
                        // Bought while riding: it waits in the garage until the rider steps off
                        <button onClick={() => apply((p) => buyHoverboard(p, b.id, !p.isMounted), s.isMounted ? 'n_bought_dismount' : 'n_bought')} disabled={s.money < price} className="flex-1 py-2 rounded-xl bg-cyan-400 disabled:bg-white/10 disabled:text-white/30 text-black text-xs font-black">
                          {t('buy', lang)} · {priceTag(b.price, price)}
                        </button>
                      )}
                      {owned && !equipped && (
                        <button
                          onClick={() => setGameState((p) => {
                            const r = switchHoverboard(p, b.id);
                            if ('reason' in r) {
                              audioEngine.playBuzzer();
                              return notify(p, tr(p, 'n_board_dismount_first'), 'warning');
                            }
                            audioEngine.playChime();
                            return r.state;
                          })}
                          title={s.isMounted ? t('n_board_dismount_first', lang) : undefined}
                          className={`flex-1 py-2 rounded-xl text-xs font-black ${s.isMounted ? 'bg-white/10 text-white/60 border border-white/15' : 'bg-emerald-400 text-black'}`}
                        >
                          {t(s.isMounted ? 'equip_dismount' : 'equip', lang)}
                        </button>
                      )}
                      {owned && !equipped && b.id !== 0 && (
                        <button onClick={() => apply((p) => sellHoverboard(p, b.id), 'n_sold')} className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white/70 text-xs">{t('sell', lang)} {fmtMoney(getSellPrice(s, b.id), { cents: false })}</button>
                      )}
                    </div>
                    {owned && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Bot className="w-3.5 h-3.5 text-emerald-300" />
                        {module ? (
                          <span className="text-[10px] text-emerald-200 font-bold">{t('autopilot', lang)} {module.toUpperCase()}</span>
                        ) : (
                          <span className="text-[10px] text-white/55">{t('ap_need_insurance', lang)}</span>
                        )}
                        {b.id === STARTER_BOARD_ID && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-bold uppercase">{t('free', lang)}</span>
                        )}
                        {fromInsurance && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200 font-bold">{t('ap_included_with', lang, { plan: AP_TIERS.find((a) => a.tier === module)!.plan })}</span>
                        )}
                      </div>
                    )}
                    {owned && (
                      // What each autopilot module does (Basic < Advanced < Pro)
                      <details className="text-[10px] text-white/55">
                        <summary className="cursor-pointer text-emerald-200/80">{t('ap_mod_compare', lang)}</summary>
                        <ul className="mt-1 space-y-1">
                          {AP_TIERS.map((a) => (
                            <li key={a.tier} className={module === a.tier ? 'text-emerald-100' : ''}><b>{a.tier.toUpperCase()}</b> <span className="text-cyan-200/80">({t('ap_included_with', lang, { plan: a.plan })})</span> — {t(`ap_mod_${a.tier}_short`, lang)}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'chargers' && (
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
              {CHARGER_MODELS.map((c) => {
                const owned = s.ownedChargerIds.includes(c.id);
                const equipped = s.equippedChargerId === c.id;
                const price = priceTtc(s, 'charger', c.price);
                return (
                  <div key={c.id} className={`rounded-2xl border p-4 flex flex-col gap-2 ${equipped ? 'bg-emerald-400/10 border-emerald-400/60' : 'bg-white/[0.03] border-white/10'}`}>
                    <div className="flex justify-between"><span className="font-bold text-white">{c.name}</span>{equipped && <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-400 text-black font-black h-fit">{t('equipped', lang)}</span>}</div>
                    <p className="text-[11px] text-white/55">{localizeText(c.description)}</p>
                    <StatBar label={t('charge_time', lang)} ratio={1 - c.chargeTimeMinutes / 5.5} value={c.chargeTimeMinutes >= 1 ? `${c.chargeTimeMinutes} min` : `${Math.round(c.chargeTimeMinutes * 60)} s`} color="bg-emerald-400" />
                    <div className="mt-auto">
                      {!owned ? (
                        <button disabled={s.money < price} onClick={() => apply((p) => buyCharger(p, c.id), 'n_bought')} className="w-full py-2 rounded-xl bg-cyan-400 disabled:bg-white/10 disabled:text-white/30 text-black text-xs font-black">{t('buy', lang)} · {priceTag(c.price, price)}</button>
                      ) : !equipped ? (
                        <button onClick={() => setGameState((p) => ({ ...p, equippedChargerId: c.id }))} className="w-full py-2 rounded-xl bg-emerald-400 text-black text-xs font-black">{t('equip', lang)}</button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'accessories' && (
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
              {ACCESSORY_MODELS.map((a) => {
                const owned = s.ownedAccessoryIds.includes(a.id);
                const equipped = (s.equippedAccessoryIds || []).includes(a.id);
                const price = priceTtc(s, 'accessory', a.price);
                const Icon = a.category === 'helmet' ? Shield : a.category === 'goggles' ? Glasses : a.category === 'backpack' ? Backpack : Cpu;
                const e = ACCESSORY_EFFECTS[a.id] || {};
                const effects = [
                  e.batteryDrainMult && `${t('fx_drain', lang)} ${Math.round((e.batteryDrainMult - 1) * 100)}%`,
                  e.steeringMult && `${t('fx_steer', lang)} +${Math.round((e.steeringMult - 1) * 100)}%`,
                  e.chargeRateMult && `${t('fx_charge', lang)} +${Math.round((e.chargeRateMult - 1) * 100)}%`,
                  e.balanceTolerance && `${t('fx_balance', lang)} +${Math.round(e.balanceTolerance * 100)}%`,
                  e.topSpeedMult && `${t('fx_speed', lang)} +${Math.round((e.topSpeedMult - 1) * 100)}%`,
                  e.fallImmunity && t('fx_fall_immune', lang),
                  e.damageMult && `${t('fx_damage', lang)} ${Math.round((e.damageMult - 1) * 100)}%`,
                  e.recoveryTimeMult && `${t('fx_recovery', lang)} ${Math.round((e.recoveryTimeMult - 1) * 100)}%`,
                ].filter(Boolean) as string[];
                return (
                  <div key={a.id} className={`rounded-2xl border p-4 flex flex-col gap-2 ${equipped ? 'bg-violet-400/10 border-violet-400/60' : 'bg-white/[0.03] border-white/10'}`}>
                    <div className="flex items-center gap-2">
                      <Icon className="w-5 h-5 text-violet-300" />
                      <span className="font-bold text-white flex-1">{a.name}</span>
                      <span className="text-[9px] font-mono text-white/40 uppercase">{t(`cat_${a.category}`, lang)}</span>
                    </div>
                    <p className="text-[11px] text-white/55">{localizeText(a.description)}</p>
                    <div className="flex flex-wrap gap-1">
                      {effects.map((x) => <span key={x} className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-100">{x}</span>)}
                    </div>
                    <div className="mt-auto">
                      {!owned ? (
                        <button disabled={s.money < price} onClick={() => apply((p) => buyAccessory(p, a.id), 'n_bought')} className="w-full py-2 rounded-xl bg-cyan-400 disabled:bg-white/10 disabled:text-white/30 text-black text-xs font-black">{t('buy', lang)} · {priceTag(a.price, price)}</button>
                      ) : (
                        <button onClick={() => { audioEngine.playChime(); setGameState((p) => toggleAccessory(p, a.id)); }} className={`w-full py-2 rounded-xl text-xs font-black ${equipped ? 'bg-white/10 text-white' : 'bg-violet-400 text-black'}`}>
                          {equipped ? t('unequip', lang) : t('equip', lang)}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <p className="text-[11px] text-white/40 md:col-span-2 xl:col-span-3">{t('accessory_category_rule', lang)}</p>
            </div>
          )}

          {tab === 'upgrades' && (
            <div className="grid md:grid-cols-2 gap-3">
              <p className="md:col-span-2 text-xs text-white/50">{t('upgrades_per_board', lang, { board: getHoverboard(s.equippedHoverboardId).name })}</p>
              {UPGRADE_MODELS.map((u) => {
                const owned = Boolean(upgradesOf(s)[u.id as keyof UpgradesOwned]);
                const price = priceTtc(s, 'upgrade', u.price);
                return (
                  <div key={u.id} className={`rounded-2xl border p-4 flex flex-col gap-2 ${owned ? 'bg-emerald-400/10 border-emerald-400/50' : 'bg-white/[0.03] border-white/10'}`}>
                    <div className="flex justify-between"><span className="font-bold text-white">{u.name}</span>{owned && <Check className="w-5 h-5 text-emerald-300" />}</div>
                    <p className="text-[11px] text-white/60">{localizeText(u.description)}</p>
                    {!owned && (
                      <button
                        disabled={s.money < price}
                        onClick={() => apply((p) => buyUpgrade(p, u.id as keyof UpgradesOwned, u.price), 'n_bought')}
                        className="mt-auto w-full py-2 rounded-xl bg-cyan-400 disabled:bg-white/10 disabled:text-white/30 text-black text-xs font-black"
                      >
                        {t('buy', lang)} · {priceTag(u.price, price)}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'custom' && <CustomTab gameState={s} apply={apply} lang={lang} />}
          {tab === 'character' && <CharacterTab gameState={s} apply={apply} lang={lang} />}
        </div>
      </div>
    </div>
  );
};

const COLORS = [
  { key: 'color_null', color: null, label: 'custom_default', price: 0 },
  { key: 'color_#06b6d4', color: '#06b6d4', label: 'Cyan Cyber', price: 15 },
  { key: 'color_#ec4899', color: '#ec4899', label: 'Pink Plasma', price: 15 },
  { key: 'color_#10b981', color: '#10b981', label: 'Émeraude', price: 15 },
  { key: 'color_#f59e0b', color: '#f59e0b', label: 'Or World Cup', price: 25 },
  { key: 'color_#8b5cf6', color: '#8b5cf6', label: 'Violet Hyper', price: 20 },
  { key: 'color_#ef4444', color: '#ef4444', label: 'Rouge Laser', price: 20 },
  { key: 'color_#ffffff', color: '#ffffff', label: 'Blanc Xénon', price: 30 },
  { key: 'color_#eab308', color: '#eab308', label: 'Or Pur 24K', price: 150 },
  { key: 'color_#18181b', color: '#18181b', label: 'Trou Noir', price: 250 },
  { key: 'color_#a855f7', color: '#a855f7', label: 'Iridescent 8K', price: 400 },
];
const PATTERNS = [
  { key: 'pattern_standard', id: 'standard', title: 'Carbon Matrix', price: 0 },
  { key: 'pattern_cyber_stripes', id: 'cyber_stripes', title: 'Cyber Racing', price: 35 },
  { key: 'pattern_world_cup_gold', id: 'world_cup_gold', title: 'World Cup 2026', price: 50 },
  { key: 'pattern_matrix_grid', id: 'matrix_grid', title: 'Grille Hologramme', price: 45 },
  { key: 'pattern_tron_light', id: 'tron_light', title: 'Sillons Tron', price: 60 },
  { key: 'pattern_dragon_celestial', id: 'dragon_celestial', title: 'Dragon Céleste', price: 150 },
  { key: 'pattern_titan_diamond', id: 'titan_diamond', title: 'Titan Diamant', price: 300 },
  { key: 'pattern_plasma_4d', id: 'plasma_4d', title: 'Plasma Mouvant 4D', price: 500 },
] as const;
const GLOWS = [
  { key: 'thruster_standard', id: 'standard', title: 'Standard', price: 0 },
  { key: 'thruster_hyper_plasma', id: 'hyper_plasma', title: 'Plasma Hyper-Réactif', price: 75 },
  { key: 'thruster_overdrive_vortex', id: 'overdrive_vortex', title: 'Vortex Overdrive', price: 120 },
  { key: 'thruster_antimatter_gold', id: 'antimatter_gold', title: 'Antimatière Dorée', price: 250 },
  { key: 'thruster_cosmic_tachyon', id: 'cosmic_tachyon', title: 'Tachyons Cosmiques', price: 600 },
] as const;
const HEADLIGHT_LEVELS = [
  { level: 1, key: 'headlight_lvl_1', name: 'Phare Standard', price: 0 },
  { level: 2, key: 'headlight_lvl_2', name: 'Phare Xénon Pro', price: 75 },
  { level: 3, key: 'headlight_lvl_3', name: 'Phare Laser Quantum', price: 150 },
  { level: 4, key: 'headlight_lvl_4', name: 'Phare Hyperion Ion', price: 250 },
  { level: 5, key: 'headlight_lvl_5', name: 'Phare Militaire Apex 4D', price: 450 },
];
const HEADLIGHT_COLORS = [
  { key: 'hl_color_#ffffff', color: '#ffffff', price: 0 },
  { key: 'hl_color_#06b6d4', color: '#06b6d4', price: 20 },
  { key: 'hl_color_#facc15', color: '#facc15', price: 20 },
  { key: 'hl_color_#ec4899', color: '#ec4899', price: 25 },
  { key: 'hl_color_#a855f7', color: '#a855f7', price: 25 },
  { key: 'hl_color_#10b981', color: '#10b981', price: 30 },
  { key: 'hl_color_#ef4444', color: '#ef4444', price: 30 },
];

const CustomTab: React.FC<{ gameState: GameState; apply: (fn: (p: GameState) => ShopResult, success?: string) => void; lang: string }> = ({ gameState: s, apply, lang }) => {
  const l = lang as 'fr';
  const cust = s.boardCustomizations?.[s.equippedHoverboardId] || s.customization;
  const item = (key: string, price: number, active: boolean, onBuy: () => void, content: React.ReactNode, extra?: string) => {
    const unlocked = isCustomizationUnlocked(s, key);
    const ttc = priceTtc(s, 'customization', price);
    return (
      <button key={key} onClick={onBuy} className={`p-2.5 rounded-xl border text-left text-xs flex flex-col gap-1 ${active ? 'bg-cyan-400/15 border-cyan-400' : 'bg-white/[0.03] border-white/10 hover:border-white/30'}`}>
        {content}
        {extra && <span className="text-[10px] text-emerald-300/80">{extra}</span>}
        <span className={`text-[10px] font-mono ${unlocked ? 'text-emerald-300' : s.money >= ttc ? 'text-amber-300' : 'text-rose-300'}`}>
          {unlocked ? (active ? t('equipped', l) : t('owned', l)) : <><Lock className="inline w-3 h-3" /> {fmtMoney(ttc)}</>}
        </span>
      </button>
    );
  };
  return (
    <div className="space-y-6">
      <p className="text-xs text-white/50">{t('custom_per_board', l)} <b className="text-white">{s.ownedHoverboardIds.includes(s.equippedHoverboardId) ? '' : ''}</b></p>
      <section>
        <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">{t('custom_led', l)}</h3>
        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-11 gap-2">
          {COLORS.map((c) =>
            item(c.key, c.price, (cust?.customLedColor ?? null) === c.color, () => apply((p) => buyCustomization(p, c.key, c.price, { customLedColor: c.color })),
              <span className="flex items-center gap-1.5"><span className="w-4 h-4 rounded-full border border-white/30" style={{ background: c.color || '#64748b' }} />{c.label.startsWith('custom_') ? t(c.label, l) : c.label}</span>),
          )}
        </div>
      </section>
      <section>
        <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">{t('custom_pattern', l)}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {PATTERNS.map((p) => {
            const b = getDecalBonus(p.id);
            return item(p.key, p.price, cust?.decalPattern === p.id, () => apply((st) => buyCustomization(st, p.key, p.price, { decalPattern: p.id })), <span className="font-bold text-white">{p.title}</span>, b.speed ? `+${b.speed}% ${t('stat_speed', l).toLowerCase()} · +${b.autonomy}% ${t('stat_autonomy', l).toLowerCase()}` : undefined);
          })}
        </div>
      </section>
      <section>
        <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">{t('custom_thruster', l)}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {GLOWS.map((g) => {
            const b = getThrusterBonus(g.id);
            return item(g.key, g.price, cust?.thrusterGlow === g.id, () => apply((st) => buyCustomization(st, g.key, g.price, { thrusterGlow: g.id })), <span className="font-bold text-white">{g.title}</span>, b.speed ? `+${b.speed}% ${t('stat_speed', l).toLowerCase()} · ${t('overdrive_better', l)}` : undefined);
          })}
        </div>
      </section>
      <section>
        <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">{t('custom_headlights', l)}</h3>
        <div className="grid grid-cols-5 gap-2 mb-2">
          {HEADLIGHT_LEVELS.map((h) => item(h.key, h.price, (cust?.headlightLevel ?? 1) === h.level, () => apply((st) => buyCustomization(st, h.key, h.price, { headlightLevel: h.level })), <span className="font-bold text-white text-[11px]">{h.name}</span>))}
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {HEADLIGHT_COLORS.map((c) => item(c.key, c.price, (cust?.headlightColor ?? '#ffffff') === c.color, () => apply((st) => buyCustomization(st, c.key, c.price, { headlightColor: c.color })), <span className="w-5 h-5 rounded-full border border-white/30" style={{ background: c.color }} />))}
        </div>
      </section>
      <HornSection gameState={s} apply={apply} lang={l} />
    </div>
  );
};

/** Horns (K): hear each one, then buy it for this board or put it back on. */
const HornSection: React.FC<{ gameState: GameState; apply: (fn: (p: GameState) => ShopResult, success?: string) => void; lang: string }> = ({ gameState: s, apply, lang }) => {
  const l = lang as 'fr';
  const cust = s.boardCustomizations?.[s.equippedHoverboardId] || s.customization;
  const current = cust?.horn || DEFAULT_HORN;
  const [playing, setPlaying] = useState<string | null>(null);
  React.useEffect(() => () => hornPlayer.stop('preview'), []);
  const listen = (id: string) => {
    const h = hornPlayer.preview(id);
    setPlaying(id);
    window.setTimeout(() => setPlaying((p) => (p === id ? null : p)), Math.max(0.6, (h?.end ?? 1) - (h?.start ?? 0)) * 1000);
  };
  return (
    <section>
      <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-1 flex items-center gap-1.5"><Megaphone className="w-3.5 h-3.5" />{t('custom_horn', l)}</h3>
      <p className="text-[11px] text-white/45 mb-2">{t('horn_hint', l)}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {HORN_MODELS.map((h) => {
          const key = hornKey(h.id);
          const unlocked = isCustomizationUnlocked(s, key);
          const active = current === h.id;
          const ttc = priceTtc(s, 'customization', h.price);
          return (
            <div key={h.id} className={`p-2.5 rounded-xl border text-xs flex flex-col gap-1.5 ${active ? 'bg-cyan-400/15 border-cyan-400' : 'bg-white/[0.03] border-white/10'}`}>
              <span className="font-bold text-white truncate" title={h.name}>{h.id === DEFAULT_HORN ? `${h.name} · ${t('horn_stock', l)}` : h.name}</span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => listen(h.id)}
                  className={`px-2 py-1 rounded-lg border flex items-center gap-1 text-[10px] font-bold ${playing === h.id ? 'bg-amber-400 text-black border-amber-300' : 'bg-white/5 border-white/15 text-white/80 hover:bg-white/10'}`}
                >
                  <Volume2 className="w-3 h-3" />{t('horn_listen', l)}
                </button>
                <button
                  onClick={() => apply((st) => buyCustomization(st, key, h.price, { horn: h.id }))}
                  disabled={active}
                  className={`flex-1 px-2 py-1 rounded-lg text-[10px] font-mono font-bold ${active ? 'text-emerald-300' : unlocked ? 'bg-white/10 text-emerald-300 hover:bg-white/15' : s.money >= ttc ? 'bg-cyan-400 text-black' : 'bg-white/5 text-rose-300'}`}
                >
                  {active ? t('equipped', l) : unlocked ? t('owned', l) : <><Lock className="inline w-3 h-3" /> {fmtMoney(ttc)}</>}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/** The rider: colours part by part (free or bought once), seen turning on the stand. */
const CharacterTab: React.FC<{ gameState: GameState; apply: (fn: (p: GameState) => ShopResult, success?: string) => void; lang: string }> = ({ gameState: s, apply, lang }) => {
  const l = lang as 'fr';
  const look = s.characterLook || DEFAULT_LOOK;
  return (
    <div className="grid md:grid-cols-[minmax(220px,300px)_1fr] gap-4">
      <div className="flex flex-col gap-2 md:sticky md:top-0 md:self-start">
        <div className="h-80 md:h-[420px] rounded-2xl border border-cyan-400/20 bg-[radial-gradient(circle_at_50%_35%,rgba(34,211,238,0.14),transparent_65%)] overflow-hidden">
          <CharacterPreview look={look} />
        </div>
        <p className="text-[11px] text-white/45">{t('look_hint', l)}</p>
        <button
          onClick={() => apply((p) => ({ ok: true, state: { ...p, characterLook: { ...DEFAULT_LOOK } } }))}
          className="self-start px-3 py-1.5 rounded-lg bg-white/5 border border-white/15 text-xs text-white/80 hover:bg-white/10 flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" />{t('look_reset', l)}
        </button>
      </div>
      <div className="space-y-4">
        {LOOK_OPTIONS.map(({ part, options }) => (
          <section key={part}>
            <h3 className="text-xs font-bold text-cyan-300 uppercase tracking-wider mb-2">{t(`look_part_${part}`, l)}</h3>
            <div className="flex flex-wrap gap-2">
              {options.map(({ color, price }) => {
                const active = look[part].toLowerCase() === color;
                const mine = isLookUnlocked(s, part, color);
                const ttc = priceTtc(s, 'customization', price);
                return (
                  <button
                    key={color}
                    onClick={() => apply((p) => buyLook(p, part, color), mine ? undefined : 'n_bought')}
                    title={mine ? t(active ? 'equipped' : 'owned', l) : `${fmtMoney(ttc)}`}
                    className={`w-[74px] p-1.5 rounded-xl border flex flex-col items-center gap-1 ${active ? 'bg-cyan-400/15 border-cyan-400' : 'bg-white/[0.03] border-white/10 hover:border-white/30'}`}
                  >
                    <span className="w-8 h-8 rounded-full border border-white/30 shadow-inner" style={{ background: color, boxShadow: part === 'glow' ? `0 0 10px ${color}` : undefined }} />
                    <span className={`text-[10px] font-mono ${active ? 'text-cyan-200' : mine ? 'text-emerald-300' : s.money >= ttc ? 'text-amber-300' : 'text-rose-300'}`}>
                      {active ? <Check className="inline w-3 h-3" /> : mine ? t('owned', l) : <><Lock className="inline w-2.5 h-2.5" /> {fmtMoney(ttc, { cents: false })}</>}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

