import React from 'react';
import { Flame, Snowflake, HeartPulse, Siren, Wrench } from 'lucide-react';
import type { GameState } from '../types';
import { t } from '../utils/i18n';
import { fmtMoney } from '../utils/units';
import { getHoverboard } from '../data/hoverboards';
import { DEBT_DAILY, totalDebt } from '../systems/Hospital';
import { OFFENCES } from '../systems/Wanted';

/**
 * A bill to answer (systems/Hospital): the hospital's after the rider burnt
 * (the game waits: back on one's feet once answered), TENZA Assistance's for
 * a burnt board, the police's fine. Pay at once, or later: a debt growing by 12 % a game day.
 */
export const BillModal: React.FC<{ gs: GameState; lang: string; onPay: () => void; onDefer: () => void }> = ({ gs, lang, onPay, onDefer }) => {
  const b = gs.pendingBill;
  if (!b) return null;
  const l = lang as 'fr';
  const hospital = b.kind === 'hospital';
  const care = b.kind === 'care';
  // (the hospital and the care: the insurance's discount)
  const insured = hospital || care;
  const fine = b.kind === 'fine';
  const title = fine ? 'bill_fine_title' : care ? 'bill_care_title' : hospital ? 'bill_hospital_title' : 'bill_repair_title';
  const desc = fine ? (b.offences?.slow ? 'bill_fine_desc_check' : b.discount ? 'bill_fine_desc_own' : b.station ? 'bill_fine_desc_station' : 'bill_fine_desc') : care ? 'bill_care_desc' : hospital ? (b.cause === 'cold' ? 'bill_hospital_desc_cold' : b.cause === 'injury' ? 'bill_hospital_desc_injury' : 'bill_hospital_desc') : 'bill_repair_desc';
  const line = fine ? 'bill_line_fine' : care ? 'bill_line_care' : hospital ? 'bill_line_hospital' : 'bill_line_repair';
  const canPay = gs.money >= b.total;
  const debt = totalDebt(gs);
  const tier = gs.subscriptionTier;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 short:p-0 short:items-stretch" data-testid="bill-modal">
      {/* dead: the screen goes dark red behind the bill */}
      <div className={`absolute inset-0 backdrop-blur-sm ${hospital ? 'bg-gradient-to-b from-red-950/90 via-black/85 to-black/90' : 'bg-black/75'}`} />
      <div className={`relative bg-[#0b0c14] border ${fine ? 'border-blue-500/40' : 'border-red-500/40'} w-full max-w-md rounded-3xl p-7 text-center shadow-[0_0_60px_rgba(239,68,68,0.25)] short:max-w-none short:h-dvh short:rounded-none short:border-0 short:overflow-y-auto`}>
        {hospital && <div className="text-red-500 font-black text-3xl uppercase italic tracking-widest mb-3" data-testid="bill-dead">{t(b.cause === 'cold' ? 'bill_frozen' : b.cause === 'injury' ? 'bill_fainted' : 'bill_dead', l)}</div>}
        <div className={`mx-auto w-14 h-14 rounded-2xl border flex items-center justify-center mb-4 ${fine ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' : 'bg-red-500/10 border-red-500/30 text-red-400'}`}>
          {fine ? <Siren className="w-7 h-7" /> : insured ? <HeartPulse className="w-7 h-7" /> : <Wrench className="w-7 h-7" />}
        </div>
        <h2 className="text-xl font-black text-white uppercase mb-1">{t(title, l)}</h2>
        <p className="text-white/60 text-sm mb-5 flex items-center justify-center gap-1.5">
          {!care && !fine && b.cause === 'cold' ? <Snowflake className="w-4 h-4 text-sky-300 shrink-0" /> : !care && !fine && b.cause !== 'injury' && <Flame className="w-4 h-4 text-orange-400 shrink-0" />}
          {t(desc, l, { name: getHoverboard(b.boardId).name, from: b.fromHealth ?? 0 })}
        </p>
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4 mb-4 text-sm space-y-1.5 text-left">
          <div className="flex justify-between text-white/70"><span>{t(line, l, { pct: 100 - (b.fromHealth ?? 100) })}</span><span>{fmtMoney(b.base)}</span></div>
          {fine && OFFENCES.filter((o) => b.offences?.[o]).map((o) => (
            <div key={o} className="text-xs text-white/50 pl-3" data-testid="bill-offence">{b.offences![o]! > 1 ? `${b.offences![o]} × ` : ''}{t(`offence_${o}`, l)}</div>
          ))}
          {fine && b.discount > 0 && (
            <div className="flex justify-between text-emerald-300"><span>{t('bill_line_own', l, { pct: Math.round(b.discount * 100) })}</span><span>−{fmtMoney(b.base - b.total)}</span></div>
          )}
          {insured && (
            <div className="flex justify-between text-emerald-300" data-testid="bill-discount">
              <span>{tier ? t('bill_line_insurance', l, { tier: t(`bill_tier_${tier}`, l), pct: Math.round(b.discount * 100) }) : t('bill_no_insurance', l)}</span>
              <span>{b.discount ? `−${fmtMoney(b.base - b.total)}` : '—'}</span>
            </div>
          )}
          {b.kind === 'repair' && b.total > b.base && (
            <div className="flex justify-between text-amber-300"><span>{t('bill_line_board', l, { pct: Math.round((b.total / b.base - 1) * 100) })}</span><span>+{fmtMoney(b.total - b.base)}</span></div>
          )}
          <div className="flex justify-between text-white font-black text-base pt-1.5 border-t border-white/10"><span>{t('bill_total', l)}</span><span data-testid="bill-total">{fmtMoney(b.total)}</span></div>
        </div>
        {insured && !tier && <p className="text-[11px] text-amber-300/80 mb-4">{t('bill_insurance_hint', l)}</p>}
        <button onClick={onPay} disabled={!canPay} data-testid="bill-pay"
          className="w-full py-3.5 mb-2 bg-red-500 hover:bg-red-400 disabled:bg-white/10 disabled:text-white/30 text-white font-black uppercase tracking-widest rounded-2xl transition-all">
          {canPay ? t('bill_pay', l, { amount: fmtMoney(b.total) }) : t('bill_pay_short', l, { money: fmtMoney(gs.money) })}
        </button>
        <button onClick={onDefer} data-testid="bill-defer" className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 font-bold rounded-2xl transition-all">
          {t('bill_defer', l, { pct: Math.round(DEBT_DAILY * 100) })}
        </button>
        {debt > 0 && <p className="text-[11px] text-white/40 mt-3">{t('bill_debt_now', l, { amount: fmtMoney(debt) })}</p>}
      </div>
    </div>
  );
};
