// "What's new": the versions of the game and what each one brought
// (data/changelog). By itself once after an update (`since`: only what is new
// for this player), or from the pause menu (everything).
import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { CHANGELOG, changeText, compareVersions, releasesSince, type ChangeKind } from '../data/changelog';
import { APP_VERSION } from '../version';
import { t } from '../utils/i18n';

const KIND: Record<ChangeKind, string> = {
  new: 'bg-cyan-400/15 text-cyan-200', better: 'bg-emerald-400/15 text-emerald-200', fix: 'bg-amber-400/15 text-amber-200',
};

export const ChangelogModal: React.FC<{ lang: string; since?: string | null; onClose: () => void }> = ({ lang, since, onClose }) => {
  const l = lang as 'fr';
  const fresh = since == null ? [] : since === '' ? releasesSince('0.0', APP_VERSION).slice(0, 1) : releasesSince(since, APP_VERSION);
  const [all, setAll] = useState(!fresh.length);
  const list = all ? CHANGELOG : fresh;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 short:p-2" role="dialog" aria-modal="true" aria-label={t('news_title', l)} data-testid="changelog">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-xl max-h-full flex flex-col rounded-2xl bg-[#0b0c14] border border-white/10 text-white overflow-hidden">
        <header className="flex items-center gap-3 px-5 py-4 short:py-2 border-b border-white/10">
          <Sparkles className="w-5 h-5 text-cyan-300 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold leading-tight">{t('news_title', l)}</h2>
            <p className="text-xs text-white/55">{t(since == null ? 'news_now' : 'news_updated', l)} · {APP_VERSION}</p>
          </div>
          <button onClick={onClose} aria-label={t('news_close', l)} className="p-2 rounded-lg hover:bg-white/10"><X className="w-5 h-5" /></button>
        </header>
        <div className="overflow-y-auto px-5 py-4 short:py-2 space-y-5" data-testid="changelog-list">
          {list.map((r) => (
            <section key={r.version} data-testid="changelog-release">
              <h3 className="flex items-baseline gap-2 mb-2">
                <span className={`font-bold ${compareVersions(r.version, APP_VERSION) === 0 ? 'text-cyan-300' : ''}`}>{r.version}</span>
                <span className="text-xs text-white/50">{day(r.date)}</span>
              </h3>
              <ul className="space-y-1.5">
                {r.changes.map((x) => (
                  <li key={x.en} className="flex items-start gap-2 text-sm leading-snug text-white/85">
                    <span className={`shrink-0 mt-px w-[4.6rem] text-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${KIND[x.kind]}`}>{t(`news_${x.kind}`, l)}</span>
                    <span>{changeText(x, lang)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 short:py-2 border-t border-white/10">
          {all ? <span /> : <button onClick={() => setAll(true)} className="text-sm text-cyan-300 hover:underline" data-testid="changelog-all">{t('news_all', l)}</button>}
          <button onClick={onClose} className="px-5 py-2 rounded-full bg-cyan-400 text-black text-sm font-bold hover:bg-cyan-300" data-testid="changelog-ok">{t(since == null ? 'news_close' : 'news_ok', l)}</button>
        </footer>
      </div>
    </div>
  );
};
