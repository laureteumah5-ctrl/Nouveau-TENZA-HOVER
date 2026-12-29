// TENZA app › Garage: every board owned (battery, health, parts, km,
// upgrades, colours), equip (on foot, as in the shop), sell (confirmed; never
// the equipped one), compare two side by side, buy a new one (the shop's
// boards tab); the customisation of the equipped board with its live preview
// on the 3D model before buying, through the shop's own purchase.
import { NOEL_ID, NOEL_MOTIFS, noelMotifsOf } from '../../../data/noel';
import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Lock, Palette, PencilRuler, ShoppingBag, Volume2, UserRound } from 'lucide-react';
import type { GameState, HoverboardCustomization } from '../../../types';
import { t } from '../../../utils/i18n';
import { RARITY_INFO, getHoverboard, type HoverboardRarity } from '../../../data/hoverboards';
import { GLOWS, HEADLIGHT_COLORS, HEADLIGHT_LEVELS, LED_COLORS, PATTERNS } from '../../../data/customizations';
import { HORN_MODELS, DEFAULT_HORN, hornKey } from '../../../data/horns';
import { hornPlayer } from '../../../utils/hornSound';
import { buyCustomization, canSellHoverboard, getSellPrice, isCustomizationUnlocked, notify, priceTtc, sellHoverboard, switchHoverboard, tr, type ShopResult } from '../../../systems/GameRules';
import { applyShop } from '../../../systems/shopApply';
import { SUPPORTER_GLOW, SUPPORTER_KEYS, SUPPORTER_PATTERN, customizationBudget } from '../../../systems/Supporter';
import { routeToNearestStore } from '../../../systems/storeRoute';
import { getBoardParts, getEffectiveStats, upgradesOf } from '../../../utils/stats';
import { audioEngine } from '../../../utils/audio';
import { centimetres, fmtDist, fmtMoney, fmtSpeed } from '../../../utils/units';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';
import { Btn, ConfirmSheet } from '../ui';
import type { ViewerControl } from './TenzaApp';
import { partText } from './parts';

/** Battery (%) of a board owned (each keeps its own). */
function boardBattery(gs: GameState, id: number): number {
  const b = getHoverboard(id);
  if (b.isIndestructible || b.autonomyKm >= 9999) return 100;
  const max = Math.max(0.001, getEffectiveStats(gs, id).totalMaxAutonomy);
  const km = id === gs.equippedHoverboardId ? gs.currentBatteryKm : gs.hoverboardBatteries?.[id] ?? max;
  return Math.max(0, Math.min(100, Math.round((km / max) * 100)));
}

export const GarageScreen: React.FC<{ viewer: ViewerControl }> = ({ viewer }) => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [selling, setSelling] = useState<number | null>(null);
  const id = viewer.shownId;
  const b = getHoverboard(id);
  const rarity = RARITY_INFO[(b.rarity || 'commun') as HoverboardRarity];
  const equipped = id === gs.equippedHoverboardId;
  const parts = getBoardParts(gs, id);
  const ups = Object.values(gs.boardUpgrades?.[id] || {}).filter(Boolean).length;
  const custom: HoverboardCustomization | undefined = gs.boardCustomizations?.[id] ?? (equipped ? gs.customization : undefined);

  const equip = () => ctx.setGs((p) => {
    const r = switchHoverboard(p, id);
    if ('reason' in r) {
      audioEngine.playBuzzer();
      return notify(p, tr(p, 'n_board_dismount_first'), 'warning');
    }
    audioEngine.playChime();
    phoneHaptic(ctx, 15);
    return r.state;
  });

  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-garage">
      <div className="p-3 space-y-3">
        <div className="text-center">
          <div className="text-[17px] font-black text-white leading-tight" data-testid="tz-garage-name">{b.name}</div>
          <div className="text-[11px] font-mono" style={{ color: rarity.color }}>{t(rarity.key, lang).toUpperCase()}{b.badge ? ` · ${b.badge}` : ''}</div>
          {gs.ownedHoverboardIds.length > 1 && <div className="text-[10.5px] text-white/45 mt-0.5">{t('tz_swipe_boards', lang)} · {gs.ownedHoverboardIds.indexOf(id) + 1}/{gs.ownedHoverboardIds.length}</div>}
        </div>
        <div className="grid grid-cols-4 gap-1.5 text-center">
          {[
            [t('tz_charge', lang), `${boardBattery(gs, id)}%`],
            [t('tz_health', lang), `${Math.round(gs.hoverboardHealths?.[id] ?? 100)}%`],
            [t('tz_parts', lang), `${Math.round(Math.min(parts.thruster, parts.levitation, parts.coupling))}%`],
            ['km', fmtDist(gs.hoverboardOdometers?.[id] ?? 0)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-white/[0.07] border border-white/10 py-1.5">
              <div className="text-[14px] text-white tabular-nums">{v}</div>
              <div className="text-[9.5px] uppercase tracking-wider text-white/45">{k}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/60">
          <span className="w-3.5 h-3.5 rounded-full border border-white/40" style={{ background: custom?.customLedColor || b.ledColor }} />
          <span>{t('tz_upgrades', lang)} · {ups}</span>
          <span>· {fmtSpeed(getEffectiveStats(gs, id).totalMaxSpeed)}</span>
        </div>
        {equipped && (
          <Btn className="w-full" onClick={() => ctx.open({ kind: 'custom' })} testId="tz-gear"><PencilRuler className="w-4 h-4" />{t('cz_menu', lang)}</Btn>
        )}
        <div className="flex gap-2">
          {equipped ? (
            <Btn className="flex-1" variant="ghost" onClick={() => ctx.push('custom')} testId="tz-customize"><Palette className="w-4 h-4" />{t('cz_look', lang)}</Btn>
          ) : (
            <Btn className="flex-1" onClick={equip} variant={gs.isMounted ? 'ghost' : 'primary'} testId="tz-equip" title={gs.isMounted ? t('tz_dismount_first', lang) : undefined}>
              {gs.isMounted ? t('tz_dismount_first', lang) : t('tz_equip', lang)}
            </Btn>
          )}
          {!equipped && canSellHoverboard(id) && <Btn variant="ghost" onClick={() => setSelling(id)} testId="tz-sell">{t('tz_sell', lang)}</Btn>}
          {gs.ownedHoverboardIds.length > 1 && <Btn variant="ghost" onClick={() => ctx.push('compare')} testId="tz-compare"><ArrowLeftRight className="w-4 h-4" /></Btn>}
        </div>
        <div className="space-y-1.5" data-testid="tz-board-list">
          {gs.ownedHoverboardIds.map((bid) => {
            const bb = getHoverboard(bid);
            const on = bid === id;
            return (
              <button key={bid} onClick={() => viewer.setShown(bid)} data-testid={`tz-board-${bid}`}
                className={`w-full min-h-12 px-3 py-2 rounded-xl border flex items-center gap-2 text-left ${on ? 'bg-cyan-400/15 border-cyan-300/60' : 'bg-white/[0.05] border-white/10'}`}>
                <span className="w-3 h-3 rounded-full shrink-0" style={{ background: gs.boardCustomizations?.[bid]?.customLedColor || bb.ledColor }} />
                <span className="flex-1 min-w-0 text-[13px] font-semibold text-white truncate">{bb.name}</span>
                {bid === gs.equippedHoverboardId && <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-cyan-400 text-slate-950 font-black">{t('tz_equipped', lang)}</span>}
                <span className="text-[11px] font-mono text-white/60">{boardBattery(gs, bid)}%</span>
              </button>
            );
          })}
        </div>
        {/* (the boards are sold in the TENZA Stores) */}
        <Btn variant="amber" className="w-full" onClick={() => ctx.setGs(routeToNearestStore)} testId="tz-go-store"><ShoppingBag className="w-4 h-4" />{t('st_go', lang)}</Btn>
        <p className="text-[10.5px] text-white/50 text-center">{t('st_shop_here', lang)}</p>
      </div>
      {selling !== null && (
        <ConfirmSheet title={t('tz_sell_confirm', lang, { name: getHoverboard(selling).name, price: fmtMoney(getSellPrice(gs, selling), { cents: false }) })}
          confirm={t('tz_sell', lang)} cancel={t('tz_cancel', lang)} danger
          onCancel={() => setSelling(null)}
          onConfirm={() => {
            const sid = selling;
            setSelling(null);
            viewer.setShown(null);
            ctx.setGs((p) => applyShop(p, sellHoverboard(p, sid), 'n_sold'));
          }} />
      )}
    </div>
  );
};

type Choice = { key: string; price: number; patch: Partial<HoverboardCustomization>; label: string };

export const CustomizeScreen: React.FC<{ viewer: ViewerControl }> = ({ viewer }) => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const cust = gs.boardCustomizations?.[gs.equippedHoverboardId] || gs.customization;
  const [sel, setSel] = useState<Choice | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => () => { hornPlayer.stop('preview'); viewer.setPreview(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (c: Choice) => {
    setSel(c);
    // (the horn is heard; the rest is seen on the model before buying)
    if (!('horn' in c.patch)) viewer.setPreview(c.patch);
    phoneHaptic(ctx, 6);
  };
  const unlocked = sel ? isCustomizationUnlocked(gs, sel.key) : false;
  const ttc = sel ? priceTtc(gs, 'customization', sel.price) : 0;
  const missing = Math.max(0, ttc - gs.money);
  const commit = () => {
    if (!sel) return;
    const c = sel;
    ctx.setGs((p) => applyShop(p, buyCustomization(p, c.key, c.price, c.patch) as ShopResult));
    phoneHaptic(ctx, 20);
    setSel(null);
    setConfirm(false);
    viewer.setPreview(null);
  };
  const tile = (c: Choice, active: boolean, content: React.ReactNode) => {
    const owned = isCustomizationUnlocked(gs, c.key);
    const chosen = sel?.key === c.key;
    return (
      <button key={c.key} onClick={() => pick(c)} data-testid={`tz-cust-${c.key}`} aria-pressed={chosen}
        className={`relative min-h-14 p-2 rounded-xl border text-left text-[11px] flex flex-col gap-1 ${chosen ? 'bg-cyan-400/20 border-cyan-300' : active ? 'bg-emerald-400/10 border-emerald-300/60' : 'bg-white/[0.05] border-white/10'}`}>
        {content}
        <span className={`text-[10px] font-mono ${owned ? 'text-emerald-300' : SUPPORTER_KEYS.includes(c.key) ? 'text-cyan-200' : customizationBudget(gs) >= priceTtc(gs, 'customization', c.price) ? 'text-amber-300' : 'text-rose-300'}`}>
          {owned ? (active ? <><Check className="inline w-3 h-3" /> {t('tz_equipped', lang)}</> : t('tz_unlocked', lang))
            : SUPPORTER_KEYS.includes(c.key) ? <><Lock className="inline w-3 h-3" /> {t('supporter_locked', lang)}</>
              : <><Lock className="inline w-3 h-3" /> {fmtMoney(priceTtc(gs, 'customization', c.price))}</>}
        </span>
      </button>
    );
  };
  const listen = (id: string) => {
    const h = hornPlayer.preview(id);
    setPlaying(id);
    window.setTimeout(() => setPlaying((p) => (p === id ? null : p)), Math.max(0.6, (h?.end ?? 1) - (h?.start ?? 0)) * 1000);
  };
  const section = (title: string, children: React.ReactNode, cols = 'grid-cols-3') => (
    <section className="space-y-1.5">
      <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/75">{title}</h3>
      <div className={`grid ${cols} gap-1.5`}>{children}</div>
    </section>
  );

  return (
    <div className="absolute inset-0 flex flex-col" data-testid="tz-custom">
      <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll p-3 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-[15px] font-black text-white">{t('tz_custom', lang)}</div>
          <span className="text-[10.5px] text-cyan-200/80">{t('tz_preview', lang)}</span>
        </div>
        {section(t('tz_led', lang), LED_COLORS.map((c) => tile({ key: c.key, price: c.price, patch: { customLedColor: c.color }, label: c.label },
          (cust?.customLedColor ?? null) === c.color,
          <span className="flex items-center gap-1.5 text-white"><span className="w-4 h-4 rounded-full border border-white/30 shrink-0" style={{ background: c.color || '#64748b' }} /><span className="truncate">{c.label.startsWith('custom_') ? t(c.label, lang) : c.label}</span></span>)))}
        {section(t('tz_pattern', lang), [...PATTERNS, SUPPORTER_PATTERN].map((p) => tile({ key: p.key, price: p.price, patch: { decalPattern: p.id }, label: p.title }, cust?.decalPattern === p.id,
          <span className="font-bold text-white truncate">{p.title}</span>)), 'grid-cols-2')}
        {gs.equippedHoverboardId === NOEL_ID && section(t('tz_noel_motifs', lang), NOEL_MOTIFS.map((m) => (
          <button key={m} onClick={() => ctx.setGs((p) => ({ ...p, noelMotifs: m }))} data-testid={`tz-noel-motifs-${m}`}
            className={`min-h-11 rounded-xl px-2 py-1.5 text-left border text-[12px] font-bold text-white ${noelMotifsOf(gs.noelMotifs) === m ? 'border-cyan-300 bg-cyan-400/15' : 'border-white/10 bg-white/5'}`}>
            {t(`tz_noel_${m}`, lang)}{noelMotifsOf(gs.noelMotifs) === m ? ' ✓' : ''}
          </button>
        )))}
        {section(t('tz_glow', lang), [...GLOWS, SUPPORTER_GLOW].map((g) => tile({ key: g.key, price: g.price, patch: { thrusterGlow: g.id }, label: g.title }, cust?.thrusterGlow === g.id,
          <span className="font-bold text-white truncate">{g.title}</span>)), 'grid-cols-2')}
        {section(t('tz_headlights', lang), HEADLIGHT_LEVELS.map((h) => tile({ key: h.key, price: h.price, patch: { headlightLevel: h.level }, label: h.name }, (cust?.headlightLevel ?? 1) === h.level,
          <span className="font-bold text-white truncate">{t('tz_hl_level', lang, { n: h.level })}</span>)))}
        {section(t('tz_hl_color', lang), HEADLIGHT_COLORS.map((c) => tile({ key: c.key, price: c.price, patch: { headlightColor: c.color }, label: c.color }, (cust?.headlightColor ?? '#ffffff') === c.color,
          <span className="w-5 h-5 rounded-full border border-white/30" style={{ background: c.color }} />)), 'grid-cols-4')}
        <section className="space-y-1.5">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/75">{t('tz_horn_pick', lang)}</h3>
          <div className="space-y-1">
            {HORN_MODELS.map((h) => {
              const key = hornKey(h.id);
              const active = (cust?.horn || DEFAULT_HORN) === h.id;
              const owned = isCustomizationUnlocked(gs, key);
              const chosen = sel?.key === key;
              return (
                <div key={h.id} className={`min-h-11 px-2 rounded-xl border flex items-center gap-2 ${chosen ? 'bg-cyan-400/20 border-cyan-300' : active ? 'bg-emerald-400/10 border-emerald-300/60' : 'bg-white/[0.05] border-white/10'}`}>
                  <button onClick={() => listen(h.id)} aria-label={t('tz_listen', lang)} className={`w-9 h-9 rounded-lg flex items-center justify-center ${playing === h.id ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-white'}`}><Volume2 className="w-4 h-4" /></button>
                  <button onClick={() => pick({ key, price: h.price, patch: { horn: h.id }, label: h.name })} className="flex-1 min-w-0 text-left">
                    <span className="block text-[12px] font-semibold text-white truncate">{h.name}</span>
                  </button>
                  <span className={`text-[10px] font-mono ${owned ? 'text-emerald-300' : 'text-amber-300'}`}>{owned ? (active ? '●' : t('tz_unlocked', lang)) : fmtMoney(priceTtc(gs, 'customization', h.price))}</span>
                </div>
              );
            })}
          </div>
        </section>
        <Btn variant="ghost" className="w-full" onClick={() => ctx.setGs(routeToNearestStore)}><UserRound className="w-4 h-4" />{t('tz_character', lang)} · {t('st_go', lang)}</Btn>
      </div>
      {sel && (
        <div className="shrink-0 p-3 border-t border-white/10 bg-slate-950/90 flex items-center gap-2" data-testid="tz-cust-bar">
          <span className="flex-1 min-w-0 text-[12px] text-white truncate">{sel.label.startsWith('custom_') ? t(sel.label, lang) : sel.label}</span>
          {unlocked ? <Btn onClick={commit} testId="tz-cust-apply">{t('tz_apply', lang)}</Btn>
            : <Btn variant="amber" disabled={missing > 0} onClick={() => setConfirm(true)} testId="tz-cust-buy">{missing > 0 ? t('tz_missing', lang, { m: fmtMoney(missing) }) : `${t('tz_buy', lang)} · ${fmtMoney(ttc)}`}</Btn>}
        </div>
      )}
      {confirm && sel && (
        <ConfirmSheet title={t('tz_buy_for', lang, { price: fmtMoney(ttc) })} text={sel.label.startsWith('custom_') ? t(sel.label, lang) : sel.label}
          confirm={t('tz_confirm', lang)} cancel={t('tz_cancel', lang)} onCancel={() => setConfirm(false)} onConfirm={commit} />
      )}
    </div>
  );
};

export const CompareScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const ids = gs.ownedHoverboardIds;
  const [a, setA] = useState(gs.equippedHoverboardId);
  const [b, setB] = useState(ids.find((x) => x !== gs.equippedHoverboardId) ?? ids[0]);
  const rows: { label: string; v: (id: number) => number; fmt: (n: number) => string }[] = [
    { label: t('tz_st_speed', lang), v: (id) => getEffectiveStats(gs, id).totalMaxSpeed, fmt: (n) => fmtSpeed(n) },
    { label: t('tz_st_range', lang), v: (id) => getEffectiveStats(gs, id).totalMaxAutonomy, fmt: (n) => (n >= 9999 ? '∞' : fmtDist(n)) },
    { label: t('tz_st_accel', lang), v: (id) => getHoverboard(id).accelerationLevel ?? 5, fmt: (n) => `${n}/10` },
    { label: t('tz_st_handling', lang), v: (id) => getHoverboard(id).handlingLevel ?? 7, fmt: (n) => `${n}/10` },
    { label: t('tz_st_height', lang), v: (id) => getHoverboard(id).floatingHeightCm ?? 10, fmt: (n) => centimetres(n) },
    { label: t('tz_st_weight', lang), v: (id) => -(getHoverboard(id).weightKg ?? 5), fmt: (n) => `${-n} kg` },
    { label: t('tz_st_jump', lang), v: (id) => getHoverboard(id).jumpHeightMultiplier ?? 1.5, fmt: (n) => `×${n.toFixed(1)}` },
  ];
  const picker = (value: number, set: (n: number) => void) => (
    <select value={value} onChange={(e) => set(Number(e.target.value))} className="w-full min-h-10 rounded-xl bg-white/10 border border-white/15 text-white text-[12px] px-2">
      {ids.map((id) => <option key={id} value={id} className="bg-slate-900">{getHoverboard(id).name}</option>)}
    </select>
  );
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-compare-screen">
      <div className="text-[15px] font-black text-white">{t('tz_compare', lang)}</div>
      <div className="grid grid-cols-2 gap-2">{picker(a, setA)}{picker(b, setB)}</div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]">
        {rows.map((r) => {
          const va = r.v(a), vb = r.v(b);
          return (
            <div key={r.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2 text-[12px]">
              <span className={`text-right font-mono ${va > vb ? 'text-emerald-300 font-bold' : 'text-white/75'}`}>{r.fmt(va)}</span>
              <span className="text-[10px] uppercase tracking-wider text-white/45 text-center">{r.label}</span>
              <span className={`font-mono ${vb > va ? 'text-emerald-300 font-bold' : 'text-white/75'}`}>{r.fmt(vb)}</span>
            </div>
          );
        })}
      </div>
      <p className={`text-[11px] ${partText(80)}`}>{getHoverboard(a).name} · {getHoverboard(b).name}</p>
    </div>
  );
};

/** (the upgrades owned by a board, for the lists) */
export const upgradesCount = (gs: GameState) => Object.values(upgradesOf(gs)).filter(Boolean).length;
