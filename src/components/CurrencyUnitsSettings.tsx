// Pause › Settings › Currency and units: the money of the game shown in any
// currency of the world (indicative rates; the game still counts in dollars)
// and metric or imperial units.
import React, { useMemo, useState } from 'react';
import { Coins, Ruler, Search } from 'lucide-react';
import type { GameSettings } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';
import { CURRENCY_CODES, currencyName, currencySymbol, fmtMoney, type UnitSystem } from '../utils/units';

/** Shown first: the most used ones. */
const POPULAR = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'CAD', 'CHF', 'AUD', 'INR', 'BRL', 'MXN', 'XOF', 'XAF', 'MAD', 'DZD', 'TND', 'KRW', 'RUB', 'TRY', 'ZAR'];

export const CurrencyUnitsSettings: React.FC<{
  lang: SupportedLanguage;
  settings: GameSettings;
  money: number;
  setSetting: <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => void;
}> = ({ lang, settings, money, setSetting }) => {
  const [query, setQuery] = useState('');
  const current = settings.currency ?? 'USD';
  const units: UnitSystem = settings.unitSystem ?? 'metric';
  const list = useMemo(() => {
    const all = CURRENCY_CODES.map((code) => ({ code, name: currencyName(code, lang), symbol: currencySymbol(code) }));
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, lang);
    const popular = POPULAR.map((c) => all.find((x) => x.code === c)!).filter(Boolean);
    const rest = all.filter((x) => !POPULAR.includes(x.code)).sort(byName);
    return { popular, rest };
  }, [lang]);
  const q = query.trim().toLowerCase();
  const match = (x: { code: string; name: string; symbol: string }) => !q || x.code.toLowerCase().includes(q) || x.name.toLowerCase().includes(q) || x.symbol.toLowerCase() === q;
  const shown = [...list.popular, ...list.rest].filter(match);
  const label = (x: { code: string; name: string; symbol: string }) => `${x.symbol} — ${x.name.charAt(0).toUpperCase() + x.name.slice(1)} (${x.code})`;

  return (
    <section className="sp-inset p-3 space-y-3">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 flex items-center gap-1.5"><Coins className="w-4 h-4" />{t('currency_units', lang)}</h3>
      <div className="grid md:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <div className="text-xs sp-engraved">{t('currency', lang)} · {CURRENCY_CODES.length}</div>
          <label className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/30 border border-white/10">
            <Search className="w-3.5 h-3.5 text-teal-200/70" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('currency_search', lang)} aria-label={t('currency_search', lang)}
              className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-white/35" />
          </label>
          <select value={current} onChange={(e) => setSetting('currency', e.target.value)} size={7} aria-label={t('currency', lang)}
            className="w-full rounded-md bg-black/40 border border-white/10 text-xs text-white p-1 outline-none">
            {!q && <optgroup label={t('currency_popular', lang)}>{list.popular.map((x) => <option key={x.code} value={x.code}>{label(x)}</option>)}</optgroup>}
            {!q ? (
              <optgroup label={t('currency_all', lang)}>{list.rest.map((x) => <option key={x.code} value={x.code}>{label(x)}</option>)}</optgroup>
            ) : (
              shown.map((x) => <option key={x.code} value={x.code}>{label(x)}</option>)
            )}
          </select>
          <p className="text-[10px] sp-engraved opacity-80">{t('currency_now', lang)} <b className="text-teal-200 font-mono">{fmtMoney(money)}</b> · {t('currency_note', lang)}</p>
        </div>
        <div className="space-y-1.5">
          <div className="text-xs sp-engraved flex items-center gap-1"><Ruler className="w-3.5 h-3.5" />{t('units', lang)}</div>
          <div className="grid grid-cols-1 gap-2">
            {(['metric', 'imperial'] as const).map((u) => (
              <button key={u} onClick={() => setSetting('unitSystem', u)} role="radio" aria-checked={units === u} className={`sp-btn text-left p-2 ${units === u ? 'sp-primary' : ''}`}>
                <span className="sp-screen text-xs">{t(u === 'metric' ? 'units_metric' : 'units_imperial', lang)}</span>
              </button>
            ))}
          </div>
          <p className="text-[10px] sp-engraved opacity-80">{t('units_note', lang)}</p>
        </div>
      </div>
    </section>
  );
};
