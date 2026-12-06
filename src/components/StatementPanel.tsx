// Assur'Hover › Relevé: the account statement, as a bank shows it. The
// balance and the money in / out of the last 7 days, filters (all, spent,
// received) and a search, then the lines grouped by day (weekday, date, game
// day, the day's total), each with its time, kind, label, amount and the
// balance after it; a line opens its receipt (full date and time, reference).
import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft, ArrowUpRight, Award, BatteryCharging, Coins, Gift, HandCoins, Landmark, Search, ShieldCheck, ShoppingBag, Tag, Ticket, Wrench, X,
  type LucideIcon,
} from 'lucide-react';
import type { GameState, MoneyTxn, MoneyTxnKind } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';
import { fmtMoney } from '../utils/units';
import { byDay, statement, totals } from '../systems/moneyLog';

const KIND: Record<MoneyTxnKind, { icon: LucideIcon; tint: string }> = {
  purchase: { icon: ShoppingBag, tint: 'bg-sky-500/15 text-sky-300' },
  sale: { icon: Tag, tint: 'bg-emerald-500/15 text-emerald-300' },
  income: { icon: ArrowDownLeft, tint: 'bg-emerald-500/15 text-emerald-300' },
  ride: { icon: Coins, tint: 'bg-amber-500/15 text-amber-300' },
  insurance: { icon: ShieldCheck, tint: 'bg-blue-500/15 text-blue-300' },
  loan: { icon: Landmark, tint: 'bg-teal-500/15 text-teal-300' },
  gift: { icon: Gift, tint: 'bg-pink-500/15 text-pink-300' },
  code: { icon: Ticket, tint: 'bg-amber-500/15 text-amber-300' },
  admin: { icon: Award, tint: 'bg-amber-500/20 text-amber-200' },
  repair: { icon: Wrench, tint: 'bg-orange-500/15 text-orange-300' },
  charge: { icon: BatteryCharging, tint: 'bg-lime-500/15 text-lime-300' },
};
const LOCALE: Record<string, string> = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', de: 'de-DE', ja: 'ja-JP' };
const WEEK_MS = 7 * 24 * 3600 * 1000;

export const StatementPanel: React.FC<{ gameState: GameState; lang: SupportedLanguage }> = ({ gameState, lang }) => {
  const [filter, setFilter] = useState<'all' | 'out' | 'in'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<MoneyTxn | null>(null);
  const loc = LOCALE[lang] ?? 'fr-FR';
  const money = (n: number, sign = false) => `${sign && n > 0 ? '+' : sign && n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))}`;
  const labelOf = (l: MoneyTxn) => l.label || t(`stm_kind_${l.kind}`, lang);

  const all = useMemo(() => statement(gameState.moneyLog ?? [], gameState.subscriptionPaymentHistory ?? []), [gameState.moneyLog, gameState.subscriptionPaymentHistory]);
  const week = useMemo(() => totals(all.filter((l) => Date.now() - l.at < WEEK_MS)), [all]);
  const shown = useMemo(() => all.filter((l) => {
    if (filter === 'out' && l.amount >= 0) return false;
    if (filter === 'in' && l.amount <= 0) return false;
    const s = q.trim().toLowerCase();
    return !s || labelOf(l).toLowerCase().includes(s) || t(`stm_kind_${l.kind}`, lang).toLowerCase().includes(s);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [all, filter, q, lang]);
  const days = useMemo(() => byDay(shown), [shown]);

  const dayTitle = (d: Date) => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
    const full = d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const cap = full.charAt(0).toUpperCase() + full.slice(1);
    return diff === 0 ? `${t('stm_today', lang)} · ${cap}` : diff === 1 ? `${t('stm_yesterday', lang)} · ${cap}` : cap;
  };
  const time = (at: number) => new Date(at).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="space-y-4 font-sans" data-testid="statement">
      {/* Balance and the last 7 days */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-800/70 to-slate-900/70 p-4">
          <div className="text-[11px] uppercase tracking-wider text-white/50">{t('stm_balance', lang)}</div>
          <div className="mt-1 text-2xl font-bold text-white tabular-nums" data-testid="statement-balance">{fmtMoney(gameState.money)}</div>
          <div className="text-[11px] text-white/40 mt-0.5">{gameState.currentUserAccount || t('guest', lang)}</div>
        </div>
        <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.06] p-4">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-emerald-300/80"><ArrowDownLeft className="w-3.5 h-3.5" />{t('stm_in_7d', lang)}</div>
          <div className="mt-1 text-xl font-bold text-emerald-300 tabular-nums">{money(week.in, true)}</div>
        </div>
        <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[0.06] p-4">
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-rose-300/80"><ArrowUpRight className="w-3.5 h-3.5" />{t('stm_out_7d', lang)}</div>
          <div className="mt-1 text-xl font-bold text-rose-200 tabular-nums">{money(-week.out, true)}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex rounded-xl bg-white/5 border border-white/10 p-1 text-xs font-semibold" role="tablist">
          {(['all', 'out', 'in'] as const).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} data-testid={`statement-filter-${f}`}
              className={`px-3 py-1.5 rounded-lg transition-colors ${filter === f ? 'bg-white text-slate-900' : 'text-white/60 hover:text-white'}`}>
              {t(`stm_filter_${f}`, lang)}
            </button>
          ))}
        </div>
        <label className="flex-1 flex items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-3">
          <Search className="w-4 h-4 text-white/40" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('stm_search', lang)} className="flex-1 min-w-0 bg-transparent py-2 text-sm text-white outline-none placeholder:text-white/30" />
        </label>
      </div>

      {/* The lines, day by day */}
      {days.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-white/50">{t(all.length ? 'stm_none_match' : 'stm_empty', lang)}</div>
      ) : (
        <div className="rounded-2xl border border-white/10 overflow-hidden divide-y divide-white/[0.06] bg-black/20">
          {days.map((d) => (
            <section key={d.key}>
              <header className="sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-2 bg-slate-900/95 backdrop-blur text-[12px]">
                <span className="font-semibold text-white/85">{dayTitle(d.date)}</span>
                <span className="flex items-center gap-2 text-white/45 tabular-nums">
                  <span>{t('stm_game_day', lang, { n: d.lines[d.lines.length - 1].day })}</span>
                  <span className={d.total >= 0 ? 'text-emerald-300/80' : 'text-white/60'}>{money(d.total, true)}</span>
                </span>
              </header>
              {d.lines.map((l) => {
                const k = KIND[l.kind] ?? KIND.purchase;
                const Icon = k.icon;
                return (
                  <button key={l.id} onClick={() => setOpen(l)} data-testid="statement-line"
                    className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-white/[0.04] transition-colors">
                    <span className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${k.tint}`}><Icon className="w-4 h-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-white truncate">{labelOf(l)}</span>
                      <span className="block text-[11px] text-white/45">{time(l.at)} · {t(`stm_kind_${l.kind}`, lang)}</span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className={`block text-sm font-semibold tabular-nums ${l.amount > 0 ? 'text-emerald-300' : 'text-white'}`}>{money(l.amount, true)}</span>
                      {Number.isFinite(l.balance) && <span className="block text-[10.5px] text-white/35 tabular-nums">{t('stm_after', lang)} {fmtMoney(l.balance)}</span>}
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      )}
      <p className="text-[11px] text-white/35">{t('stm_note', lang, { n: 300 })}</p>

      {/* A line's receipt */}
      {open && (
        <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4" onClick={() => setOpen(null)} role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-slate-950 border border-white/15 p-5 space-y-3 font-sans" onClick={(e) => e.stopPropagation()} data-testid="statement-receipt">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-white/45">{t('stm_receipt', lang)}</div>
                <div className="text-base font-semibold text-white mt-0.5">{labelOf(open)}</div>
              </div>
              <button onClick={() => setOpen(null)} className="p-1.5 rounded-lg hover:bg-white/10 text-white/60" aria-label="OK"><X className="w-4 h-4" /></button>
            </div>
            <div className={`text-3xl font-bold tabular-nums ${open.amount > 0 ? 'text-emerald-300' : 'text-white'}`}>{money(open.amount, true)}</div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="text-white/45">{t('stm_date', lang)}</dt>
              <dd className="text-white/85 text-right">{(() => { const s = new Date(open.at).toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); return s.charAt(0).toUpperCase() + s.slice(1); })()}</dd>
              <dt className="text-white/45">{t('stm_time', lang)}</dt>
              <dd className="text-white/85 text-right tabular-nums">{new Date(open.at).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</dd>
              <dt className="text-white/45">{t('stm_game_day_label', lang)}</dt>
              <dd className="text-white/85 text-right">{open.day}</dd>
              <dt className="text-white/45">{t('stm_kind', lang)}</dt>
              <dd className="text-white/85 text-right">{t(`stm_kind_${open.kind}`, lang)}</dd>
              {Number.isFinite(open.balance) && (<><dt className="text-white/45">{t('stm_balance_after', lang)}</dt><dd className="text-white/85 text-right tabular-nums">{fmtMoney(open.balance)}</dd></>)}
              <dt className="text-white/45">{t('stm_ref', lang)}</dt>
              <dd className="text-white/50 text-right font-mono text-[11px] break-all">{open.id.toUpperCase()}</dd>
            </dl>
            <div className="flex items-center gap-1.5 text-[11px] text-white/35"><HandCoins className="w-3.5 h-3.5" />TENZA HoverBank · Assur’Hover</div>
          </div>
        </div>
      )}
    </div>
  );
};
