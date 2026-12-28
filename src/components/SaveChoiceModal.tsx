// Two different games of the same account (this device's and the online one,
// both played since they were last the same): the player keeps one, the other
// one stays on this device (Profile › « Partie mise de côté »).
import React, { useState } from 'react';
import { Cloud, MonitorSmartphone, Warehouse } from 'lucide-react';
import type { SupportedLanguage } from '../utils/i18n';
import type { SaveQuestion } from '../systems/cloudSync';
import type { SaveSummary } from '../systems/saveLineage';
import { fmtDist, fmtMoney } from '../utils/units';
import { t } from '../utils/i18n';
import { fmtDuration } from './phone/hooks';

/** What a save holds, on a few lines. */
export const SaveFacts: React.FC<{ s: SaveSummary; lang: SupportedLanguage }> = ({ s, lang }) => (
  <div className="space-y-0.5">
    <div className="text-[17px] font-black text-white tabular-nums">{fmtMoney(s.money, { cents: false })}</div>
    <div className="text-[12px] text-white/75 tabular-nums">{fmtDist(s.km)} · {fmtDuration(s.playSec)}</div>
    <div className="text-[12px] text-white/75 flex items-center gap-1"><Warehouse className="w-3.5 h-3.5 shrink-0" />{t('sv_boards', lang, { n: s.boards })}{s.home ? ` · ${t('sv_home', lang)}` : ''}</div>
    {s.at > 0 && <div className="text-[11px] text-white/50">{t('sv_played', lang, { d: new Date(s.at).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}</div>}
  </div>
);

export const SaveChoiceModal: React.FC<{ q: SaveQuestion; lang: SupportedLanguage }> = ({ q, lang }) => {
  const [pick, setPick] = useState<'mine' | 'online' | null>(null);
  const card = (id: 'mine' | 'online', s: SaveSummary, icon: React.ReactNode, title: string, sub: string) => (
    <button onClick={() => setPick(id)} aria-pressed={pick === id} data-testid={`save-${id}`}
      className={`flex-1 min-w-0 rounded-2xl border p-3 text-left space-y-2 ${pick === id ? 'bg-cyan-400/15 border-cyan-300' : 'bg-white/[0.05] border-white/15 hover:border-white/35'}`}>
      <div className="flex items-center gap-2">
        <span className={pick === id ? 'text-cyan-200' : 'text-white/60'}>{icon}</span>
        <span className="min-w-0"><span className="block text-[13px] font-bold text-white leading-tight">{title}</span><span className="block text-[11px] text-white/50 truncate">{sub}</span></span>
      </div>
      <SaveFacts s={s} lang={lang} />
    </button>
  );
  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 short:p-2 bg-black/80 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t('sv_title', lang)} data-testid="save-choice">
      <div className="w-full max-w-lg max-h-full overflow-y-auto rounded-2xl bg-[#0b0c14] border border-white/10 p-4 short:p-3 space-y-3">
        <div>
          <h2 className="text-lg font-bold text-white leading-tight">{t('sv_title', lang)}</h2>
          <p className="mt-1 text-[12.5px] text-white/70 leading-snug">{t('sv_text', lang, { name: q.user })}</p>
        </div>
        <div className="flex gap-2">
          {card('mine', q.mine, <MonitorSmartphone className="w-5 h-5" />, t('sv_mine', lang), q.mine.device)}
          {card('online', q.online, <Cloud className="w-5 h-5" />, t('sv_online', lang), q.online.device || t('sv_other_device', lang))}
        </div>
        <button disabled={!pick} onClick={() => pick && q.answer(pick)} data-testid="save-choice-ok"
          className="w-full min-h-11 rounded-xl bg-cyan-400 text-slate-950 text-[14px] font-black disabled:opacity-35">{t(pick === 'online' ? 'sv_ok_online' : pick === 'mine' ? 'sv_ok_mine' : 'sv_ok', lang)}</button>
        <p className="text-[11.5px] text-white/50 leading-snug">{t('sv_kept', lang)}</p>
      </div>
    </div>
  );
};
