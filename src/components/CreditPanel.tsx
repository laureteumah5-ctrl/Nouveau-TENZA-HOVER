// Insurance office › Credit: borrow (5 000 $ up to the limit), pay back, see
// the time left and what the loan bought, the limit that grows with each loan
// paid back on time, and the past loans (see systems/Loans).
import React, { useState } from 'react';
import { Banknote, CalendarClock, CheckCircle2, Lock, ShoppingBag, TrendingUp, XCircle } from 'lucide-react';
import type { GameState } from '../types';
import { t } from '../utils/i18n';
import { audioEngine } from '../utils/audio';
import {
  GAME_DAY_SEC, LOAN_MAX, LOAN_MIN, LOAN_STEP, canBorrow, loanBanLeft, loanDue, loanFee, loanLimit, loanTimeLeft,
} from '../systems/Loans';
import { borrow, notify, payBackLoan, tr } from '../systems/GameRules';
import { fmtMoney } from '../utils/units';
import { debtValue, payDebt } from '../systems/Hospital';
import { getHoverboard } from '../data/hoverboards';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';

interface Props {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
}

const money = (v: number) => fmtMoney(v, { cents: false });

export const CreditPanel: React.FC<Props> = ({ gameState: s, setGameState }) => {
  const lang = s.language || 'fr';
  const limit = loanLimit(s);
  const [amount, setAmount] = useState(Math.min(limit, 10000));
  const chosen = Math.max(LOAN_MIN, Math.min(limit, amount));
  const loan = s.loan;
  const banLeft = loanBanLeft(s);

  /** Game time (a game day = 20 min of play) and the matching minutes of play. */
  const gameTime = (sec: number) => {
    const hours = Math.ceil(sec / (GAME_DAY_SEC / 24));
    const d = Math.floor(hours / 24);
    const h = hours % 24;
    return { time: d > 0 ? t('credit_time_dh', lang, { d, h }) : t('credit_time_h', lang, { h }), min: Math.max(1, Math.ceil(sec / 60)) };
  };

  const doBorrow = () => {
    if (!canBorrow(s, chosen).ok) return;
    audioEngine.playPurchaseSound();
    setGameState((p) => borrow(p, chosen));
  };
  const doRepay = () => {
    setGameState((p) => {
      const r = payBackLoan(p);
      if (!r.ok) {
        audioEngine.playBuzzer();
        return notify(p, tr(p, 'n_no_funds'), 'warning');
      }
      audioEngine.playPurchaseSuccess();
      return r.state;
    });
  };

  const card = 'rounded-2xl border border-white/10 bg-white/[0.03] p-4';
  const tiers: number[] = [];
  for (let v = LOAN_MIN; v <= LOAN_MAX; v += LOAN_STEP) tiers.push(v);

  return (
    <div className="space-y-4 font-mono text-xs text-zinc-300">
      <div className={`${card} flex gap-3`}>
        <AppIcon id="bank" size={40} />
        <div>
          <h3 className="text-sm font-black text-white tracking-wider">{appName('bank')} · {t('credit_title', lang)}</h3>
          <p className="mt-1 leading-relaxed text-zinc-400">{t('credit_rules', lang)}</p>
        </div>
      </div>

      {/* Hospital / repair bills put off after a fire (systems/Hospital): +12 % a game day */}
      {(s.debts?.length ?? 0) > 0 && (
        <div className={`${card} border-rose-500/40`}>
          <div className="flex items-center gap-1.5 text-white font-bold mb-2"><Banknote className="w-4 h-4 text-rose-300" />{t('debt_title', lang)}</div>
          <div className="space-y-2">
            {(s.debts ?? []).map((d) => {
              const now = s.totalPlayTimeSec ?? 0;
              const v = debtValue(d, now);
              const days = Math.max(0, Math.floor((now - d.sinceSec) / GAME_DAY_SEC));
              return (
                <div key={d.id} className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-white">{d.kind === 'hospital' ? t('debt_hospital', lang) : d.kind === 'care' ? t('debt_care', lang) : d.kind === 'fine' ? t('debt_fine', lang) : t('debt_repair', lang, { name: getHoverboard(d.boardId).name })}</div>
                    <div className="text-zinc-500">{t('debt_since', lang, { days })}</div>
                  </div>
                  <button
                    type="button"
                    disabled={s.money < v}
                    onClick={() => setGameState((p) => {
                      const next = payDebt(p, d.id);
                      if (!next) { audioEngine.playBuzzer(); return notify(p, tr(p, 'n_debt_money', { amount: money(debtValue(d, p.totalPlayTimeSec ?? 0)) }), 'danger'); }
                      audioEngine.playPurchaseSound();
                      return notify(next, tr(p, 'n_debt_paid', { amount: money(debtValue(d, p.totalPlayTimeSec ?? 0)) }), 'success');
                    })}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-100 font-bold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {t('debt_pay', lang, { amount: money(v) })}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Limit: grows with each loan paid back on time */}
      <div className={card}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="flex items-center gap-1.5 text-white font-bold"><TrendingUp className="w-4 h-4 text-cyan-300" />{t('credit_limit', lang, { limit: money(limit) })}</span>
          <span className="text-zinc-400">{limit >= LOAN_MAX ? t('credit_max', lang) : t('credit_next_limit', lang, { limit: money(limit + LOAN_STEP) })}</span>
        </div>
        <div className="flex gap-1" aria-hidden="true">
          {tiers.map((v) => <div key={v} className={`h-2 flex-1 rounded-full ${v <= limit ? 'bg-gradient-to-r from-cyan-400 to-emerald-400' : 'bg-white/10'}`} />)}
        </div>
      </div>

      {loan ? (
        (() => {
          const due = loanDue(loan);
          const left = gameTime(loanTimeLeft(s));
          const share = Math.max(0, Math.min(1, loanTimeLeft(s) / Math.max(1, loan.dueAtSec - loan.takenAtSec)));
          const missing = Math.max(0, due - s.money);
          return (
            <div className={`${card} border-amber-400/40 space-y-3`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black text-amber-200">{t('credit_active', lang)}</span>
                <span className="text-white font-bold">{money(loan.amount)} + {money(loan.fee)}</span>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-zinc-300 mb-1"><CalendarClock className="w-4 h-4 text-amber-300" />{t('credit_left', lang, left)}</div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden"><div className={`h-full ${share < 0.25 ? 'bg-rose-400' : 'bg-amber-300'}`} style={{ width: `${share * 100}%` }} /></div>
              </div>
              <div className="flex items-center gap-1.5 text-zinc-400"><ShoppingBag className="w-4 h-4" />{t('credit_bought', lang, { n: loan.purchases.length })}</div>
              <button onClick={doRepay} disabled={missing > 0} className="w-full py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:bg-white/10 disabled:text-white/40 text-black font-black text-sm">
                {t('credit_repay', lang, { due: money(due) })}
              </button>
              {missing > 0 && <p className="text-amber-200/90">{t('credit_missing', lang, { missing: money(missing) })}</p>}
            </div>
          );
        })()
      ) : banLeft > 0 ? (
        <div className={`${card} border-rose-500/40 flex gap-2 text-rose-200`}>
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{t('credit_banned', lang, gameTime(banLeft))}</p>
        </div>
      ) : (
        <div className={`${card} space-y-3`}>
          <label className="block">
            <div className="flex justify-between mb-1"><span>{t('credit_amount', lang)}</span><span className="text-white font-bold text-sm">{money(chosen)}</span></div>
            <input type="range" min={LOAN_MIN} max={Math.max(LOAN_MIN, limit)} step={1000} value={chosen} disabled={limit <= LOAN_MIN}
              onChange={(e) => setAmount(Number(e.target.value))} onKeyDown={(e) => e.stopPropagation()} className="w-full accent-emerald-400" aria-label={t('credit_amount', lang)} />
            <div className="flex justify-between text-[10px] text-zinc-500"><span>{money(LOAN_MIN)}</span><span>{money(limit)}</span></div>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-black/30 p-2"><div className="text-[10px] text-zinc-500">{t('credit_fee', lang)}</div><div className="text-white font-bold">{money(loanFee(chosen))}</div></div>
            <div className="rounded-xl bg-black/30 p-2"><div className="text-[10px] text-zinc-500">{t('credit_total', lang)}</div><div className="text-white font-bold">{money(chosen + loanFee(chosen))}</div></div>
          </div>
          <p className="text-zinc-400">{t('credit_due_in', lang)}</p>
          <button onClick={doBorrow} className="w-full py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-black font-black text-sm">{t('credit_borrow', lang, { amount: money(chosen) })}</button>
        </div>
      )}

      {(s.loanHistory?.length ?? 0) > 0 && (
        <div className={card}>
          <div className="text-white font-bold mb-2">{t('credit_history', lang)}</div>
          <ul className="space-y-1.5">
            {s.loanHistory!.slice(0, 6).map((r) => (
              <li key={`${r.at}-${r.amount}`} className="flex items-start gap-2">
                {r.outcome === 'default' ? <XCircle className="w-4 h-4 shrink-0 text-rose-400" /> : <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />}
                <span className="flex-1">
                  <b className="text-white">{money(r.amount)}</b> · {new Date(r.at).toLocaleDateString()} · {r.outcome === 'default'
                    ? t('credit_out_default', lang, { seized: money(r.seized || 0), lost: money(r.lost || 0) })
                    : t(r.outcome === 'auto' ? 'credit_out_auto' : 'credit_out_repaid', lang)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
