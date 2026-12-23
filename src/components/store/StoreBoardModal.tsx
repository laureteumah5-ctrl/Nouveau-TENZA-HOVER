// The sheet of a board on display in a TENZA Store: compact, on the right
// of the screen (a bottom sheet on a phone held sideways, at most 45 % high)
// so the board stays in view. Name, rarity, badge, price with tax (the
// player's own: same as everywhere), every characteristic compared with the
// equipped board, and: buy (and equip), equip if already owned, turn round it
// (presentation camera), a free 90 s test ride. Purchases go through the
// game's rules (GameRules, applyShop): the store is never cheaper nor dearer.
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, RotateCw, ShoppingBag, Timer, X } from 'lucide-react';
import type { GameState } from '../../types';
import { RARITY_INFO, getHoverboard, type HoverboardRarity } from '../../data/hoverboards';
import { buyHoverboard, canTestDrive, cancelNewYearPreorder, preorderNewYear, priceTtc, notify, switchHoverboard, testDriveWait, tr } from '../../systems/GameRules';
import { applyShop } from '../../systems/shopApply';
import { HOLIDAY_COLLECTOR_VALUE, NY_ID, NY_SUMMIT_PRICE, nyPhase } from '../../data/newYear';
import { NOEL_ID, NOEL_LATE_PRICE, noelPhase } from '../../data/noel';
import { getEffectiveStats } from '../../utils/stats';
import { audioEngine } from '../../utils/audio';
import { t } from '../../utils/i18n';
import { centimetres, fmtDist, fmtMoney, fmtSpeed } from '../../utils/units';

/** « Précommander » the NEW YEAR 2027 before its day (paid now, delivered on the 31st), or call the order off. */
export const NyPreorder: React.FC<{ s: GameState; setGameState: React.Dispatch<React.SetStateAction<GameState>>; price: number; missing: number }> = ({ s, setGameState, price, missing }) => {
  const lang = s.language || 'fr';
  const cls = 'w-full min-h-11 px-3 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-45';
  if (s.nyPreorder) {
    return (
      <button className={`${cls} bg-white/10 text-white/80`} data-testid="ny-preorder-cancel"
        onClick={() => setGameState((p) => (p.nyPreorder ? notify(cancelNewYearPreorder(p), tr(p, 'ny_order_cancelled'), 'info') : p))}>
        <X className="w-4 h-4" />{t('ny_order_cancel', lang, { price: fmtMoney(s.nyPreorder.paid, { cents: false }) })}
      </button>
    );
  }
  return (
    <button className={`${cls} bg-amber-400 text-slate-950`} disabled={missing > 0} data-testid="ny-preorder"
      onClick={() => setGameState((p) => applyShop(p, preorderNewYear(p), 'ny_ordered'))}>
      <ShoppingBag className="w-4 h-4" />{missing > 0 ? t('st_missing', lang, { v: fmtMoney(missing, { cents: false }) }) : t('ny_order', lang, { price: fmtMoney(price, { cents: false }) })}
    </button>
  );
};

export const StoreBoardModal: React.FC<{
  boardId: number;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  /** Phone or short screen: a bottom sheet. */
  compact: boolean;
  onClose: () => void;
  onTurn: () => void;
  /** Test ride on the store's track (none at the small neighbourhood store: no button). */
  onTest?: () => void;
  /** A purchase went through (the till rings, the board goes down from its table). */
  onBought: (id: number) => void;
}> = ({ boardId, gameState: s, setGameState, compact, onClose, onTurn, onTest, onBought }) => {
  const lang = s.language || 'fr';
  const b = getHoverboard(boardId);
  const mine = getHoverboard(s.equippedHoverboardId);
  const rarity = RARITY_INFO[(b.rarity || 'commun') as HoverboardRarity];
  const owned = s.ownedHoverboardIds.includes(boardId);
  const equipped = s.equippedHoverboardId === boardId;
  // (TENZA NEW YEAR 2027: once the New Year is over, no longer in the stores: at the summit only)
  // (TENZA NEW YEAR 2027: not yet before the 31st, 2 027 $ on the 31st, free on 1 January, then at the summit only)
  const ny = boardId === NY_ID ? nyPhase() : null;
  // (TENZA NOËL 2026: from the week of Christmas at its price, from 1 January at 200 000 $; both off sale after the holidays)
  const noel = boardId === NOEL_ID ? noelPhase() : null;
  const retired = ny === 'retired' || noel === 'retired';
  const nyOver = ny === 'over' || retired;
  const nySoon = ny === 'soon' || noel === 'soon';
  const price = ny === 'over' ? NY_SUMMIT_PRICE : ny === 'free' ? 0 : noel === 'late' ? NOEL_LATE_PRICE : priceTtc(s, 'hoverboard', b.price, boardId);
  const missing = Math.max(0, price - s.money);
  const wait = testDriveWait(s, boardId);
  // (the holiday limited editions: no test ride)
  const testable = canTestDrive(boardId);
  const [confirm, setConfirm] = useState<null | 'buy' | 'equip'>(null);
  useEffect(() => setConfirm(null), [boardId]);

  // Escape closes (before the pause menu)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (confirm) setConfirm(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [confirm, onClose]);

  const mineStats = getEffectiveStats(s);
  const its = getEffectiveStats({ ...s, equippedHoverboardId: boardId });
  const rows: { label: string; a: number; b: number; fmt: (n: number) => string; inverse?: boolean }[] = [
    { label: t('tz_st_speed', lang), a: its.totalMaxSpeed, b: mineStats.totalMaxSpeed, fmt: (n) => fmtSpeed(n) },
    { label: t('tz_st_range', lang), a: its.totalMaxAutonomy, b: mineStats.totalMaxAutonomy, fmt: (n) => (n >= 9999 ? '∞' : fmtDist(n)) },
    { label: t('tz_st_accel', lang), a: b.accelerationLevel ?? 5, b: mine.accelerationLevel ?? 5, fmt: (n) => `${n}/10` },
    { label: t('tz_st_handling', lang), a: b.handlingLevel ?? 7, b: mine.handlingLevel ?? 7, fmt: (n) => `${n}/10` },
    { label: t('tz_st_height', lang), a: b.floatingHeightCm ?? 10, b: mine.floatingHeightCm ?? 10, fmt: (n) => centimetres(n) },
    { label: t('tz_st_weight', lang), a: b.weightKg ?? 5, b: mine.weightKg ?? 5, fmt: (n) => `${n} kg`, inverse: true },
    { label: t('tz_st_jump', lang), a: b.jumpHeightMultiplier ?? 1.5, b: mine.jumpHeightMultiplier ?? 1.5, fmt: (n) => `×${n.toFixed(1)}` },
  ];

  const buy = (equip: boolean) => {
    const r = buyHoverboard(s, boardId, equip);
    setGameState((p) => applyShop(p, buyHoverboard(p, boardId, equip), 'st_n_bought'));
    setConfirm(null);
    if (r.ok) onBought(boardId);
  };
  const equipIt = () => {
    setGameState((p) => applyShop(p, switchHoverboard(p, boardId), undefined, false));
    audioEngine.playChime();
  };

  const btn = 'min-h-11 px-3 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-45 active:scale-[0.98] transition-transform';
  return (
    <div
      className={`fixed z-[46] pointer-events-auto bg-slate-950/90 backdrop-blur-xl border border-white/15 shadow-[0_20px_60px_rgba(0,0,0,0.55)] text-white flex flex-col ${compact
        ? 'left-2 right-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-h-[45dvh] rounded-2xl'
        : 'right-4 top-24 w-[350px] max-h-[calc(100dvh-8rem)] rounded-3xl'}`}
      style={{ borderColor: `${rarity.color}66` }}
      data-testid="store-board-sheet"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="h-1.5 rounded-t-3xl" style={{ background: rarity.color }} />
      <div className="flex items-start gap-3 px-4 pt-3">
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-wider" style={{ color: rarity.color }}>
            {t(rarity.key, lang)} · {b.category === 'x' ? t('st_line_x', lang) : t('st_line_classic', lang)}
          </div>
          <h2 className="text-[19px] font-black leading-tight truncate" data-testid="store-board-name">{b.name}</h2>
          {b.badge && <div className="text-[10.5px] text-white/55 font-mono">{b.badge}</div>}
        </div>
        <button onClick={onClose} className="w-10 h-10 shrink-0 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center" aria-label={t('st_close', lang)} data-testid="store-board-close">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="px-4 pt-2 flex items-baseline gap-2">
        <span className="text-[26px] font-black text-amber-300 tabular-nums" data-testid="store-board-price">{fmtMoney(price, { cents: false })}</span>
        <span className="text-[11px] text-white/45">{t('st_price', lang)}</span>
        {owned && <span className="ml-auto text-[11px] px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 font-bold">✓ {equipped ? t('st_equipped', lang) : t('owned', lang)}</span>}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2">
        <div className="text-[10px] uppercase tracking-[0.14em] text-white/40 mb-1">{t('st_vs', lang, { name: mine.name })}</div>
        <div className={`grid ${compact ? 'grid-cols-2 gap-x-4' : 'grid-cols-1'} gap-y-0.5`}>
          {rows.map((r) => {
            const better = r.inverse ? r.a < r.b : r.a > r.b;
            const worse = r.inverse ? r.a > r.b : r.a < r.b;
            return (
              <div key={r.label} className="flex items-center justify-between gap-2 py-1 border-b border-white/[0.06] text-[12px]">
                <span className="text-white/60">{r.label}</span>
                <span className={`font-mono flex items-center gap-1 ${better ? 'text-emerald-300' : worse ? 'text-rose-300' : 'text-white/80'}`}>
                  {r.fmt(r.a)}
                  {better && <ArrowUp className="w-3 h-3" />}
                  {worse && <ArrowDown className="w-3 h-3" />}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="px-4 pb-4 pt-2 space-y-2 border-t border-white/10">
        {confirm === 'buy' ? (
          <div className="space-y-2" data-testid="store-board-confirm">
            <p className="text-[13px] text-white/85">{t('st_confirm', lang, { name: b.name, price: fmtMoney(price, { cents: false }) })}</p>
            <div className="grid grid-cols-2 gap-2">
              <button className={`${btn} bg-white/10`} onClick={() => setConfirm(null)}>{t('st_cancel', lang)}</button>
              <button className={`${btn} bg-amber-400 text-slate-950`} onClick={() => buy(!s.isMounted)} data-testid="store-board-confirm-ok">{t('st_confirm_ok', lang)}</button>
            </div>
          </div>
        ) : (
          <>
            {retired && (
              <div className="w-full rounded-xl border border-fuchsia-300/40 bg-fuchsia-400/10 px-3 py-2 text-[12.5px] text-fuchsia-100" data-testid="store-board-retired">
                💎 {t(owned ? 'holiday_retired_owned' : 'holiday_retired', lang, { v: fmtMoney(HOLIDAY_COLLECTOR_VALUE, { cents: false }) })}
              </div>
            )}
            {!owned && ny === 'over' && (
              <div className="w-full rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-[12.5px] text-amber-100" data-testid="store-board-ny-over">
                🏔️ {t('ny_over', lang)}
              </div>
            )}
            {!owned && nySoon && (
              <div className="w-full rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-[12.5px] text-amber-100" data-testid="store-board-ny-soon">
                {noel ? '🎄' : '🎆'} {t(noel ? 'noel_soon' : s.nyPreorder ? 'ny_ordered' : 'ny_soon', lang)}
              </div>
            )}
            {!owned && ny === 'soon' && <NyPreorder s={s} setGameState={setGameState} price={price} missing={missing} />}
            {!owned && (noel === 'sale' || noel === 'late') && (
              <div className="w-full rounded-xl border border-emerald-300/40 bg-emerald-400/10 px-3 py-2 text-[12.5px] text-emerald-100" data-testid={`store-board-noel-${noel}`}>
                🎄 {t(noel === 'sale' ? 'noel_sale' : 'noel_late', lang, { v: fmtMoney(NOEL_LATE_PRICE, { cents: false }) })}
              </div>
            )}
            {!owned && ny === 'free' && (
              <div className="w-full rounded-xl border border-emerald-300/40 bg-emerald-400/10 px-3 py-2 text-[12.5px] text-emerald-100" data-testid="store-board-ny-free">
                🎁 {t('ny_free_today', lang)}
              </div>
            )}
            {!owned && !nyOver && !nySoon && (
              <button className={`${btn} w-full bg-amber-400 text-slate-950`} disabled={missing > 0} onClick={() => setConfirm('buy')} data-testid="store-board-buy">
                <ShoppingBag className="w-4 h-4" />
                {missing > 0 ? t('st_missing', lang, { v: fmtMoney(missing, { cents: false }) }) : t('st_buy_equip', lang)}
              </button>
            )}
            {owned && (
              <button className={`${btn} w-full ${equipped ? 'bg-emerald-500/25 text-emerald-100' : 'bg-cyan-400 text-slate-950'}`} disabled={equipped} onClick={equipIt} data-testid="store-board-equip">
                <Check className="w-4 h-4" />{equipped ? t('st_equipped', lang) : t('st_equip', lang)}
              </button>
            )}
            <div className={`grid ${onTest ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
              <button className={`${btn} bg-white/10 hover:bg-white/15`} onClick={onTurn} data-testid="store-board-turn"><RotateCw className="w-4 h-4" />{t('st_turn', lang)}</button>
              {onTest && <button className={`${btn} bg-white/10 hover:bg-white/15`} disabled={!testable || owned || wait > 0 || Boolean(s.testDrive)} onClick={onTest} data-testid="store-board-test"
                title={t(testable ? 'st_test_rules' : 'st_n_test_limited', lang)}>
                <Timer className="w-4 h-4" />{!testable ? t('st_test_limited', lang) : wait > 0 && !owned ? t('st_test_wait', lang, { min: Math.ceil(wait / 60) }) : t('st_test', lang)}
              </button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
