// "Teach the AI": the player rides by themselves for a few minutes, sees what is
// worth giving to TENZA PILOT's trainings and what is not, then gives it or
// erases it (systems/experiences.ts). The same card in the TENZA app and on the
// screen while a lesson goes on: one always knows that it is being looked at.
import React, { useEffect, useState } from 'react';
import { BrainCircuit, Check, ShieldAlert, TriangleAlert } from 'lucide-react';
import { experiences, type Lesson } from '../systems/experiences';
import { EXP_REFUSALS } from '../ai/experience';
import { t, type SupportedLanguage } from '../utils/i18n';

/** The lesson, looked at a few times a second. */
export function useLesson(): [Lesson | null, () => void] {
  const [l, set] = useState(() => experiences.lessonNow());
  const look = () => set(experiences.lessonNow());
  useEffect(() => {
    const id = setInterval(look, 400);
    return () => clearInterval(id);
  }, []);
  return [l, look];
}

const BTN = 'pointer-events-auto min-h-10 px-3 rounded-xl text-[12px] font-bold flex-1';

export const LessonCard: React.FC<{ lesson: Lesson; look: () => void; lang: SupportedLanguage }> = ({ lesson: l, look, lang }) => {
  const act = (f: () => void) => () => {
    f();
    look();
  };
  const button = (key: string, f: () => void, main = false) => (
    <button type="button" data-testid={`lesson-${key}`} onClick={act(f)} className={`${BTN} ${main ? 'bg-cyan-300 text-slate-950' : 'bg-white/10 border border-white/20 text-white'}`}>{t(`xl_${key}`, lang)}</button>
  );
  const row = (icon: React.ReactNode, key: string, n: number) => (
    <div className="flex items-center gap-2 text-[12px] text-white/90" data-testid={`lesson-n-${key}`}>{icon}<span className="flex-1">{t(`xl_${key}`, lang)}</span><b className="tabular-nums">{n}</b></div>
  );
  const why = EXP_REFUSALS.filter((k) => l.refused[k]).map((k) => `${t(k === 'close' ? 'xl_close_to' : `xl_${k}`, lang)} (${l.refused[k]})`), n = l.good + l.avoided + l.hard;
  if (l.stage === 'riding') {
    return (
      <div className="flex items-center gap-3" data-testid="lesson-riding">
        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${l.looking ? 'bg-rose-500 animate-pulse' : 'bg-white/40'}`} />
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-bold text-white"><span className="narrow:hidden">{t('xl_live', lang)} · </span>{t('xl_kept', lang, { n: l.good + l.avoided })}</div>
          <div className="text-[11px] leading-snug text-white/75">{t(l.near ? 'xl_near' : l.looking ? 'xl_look' : 'xl_wait', lang)}</div>
        </div>
        <button type="button" data-testid="lesson-end" onClick={act(() => experiences.endLesson())} className={`${BTN} !flex-none bg-white/15 border border-white/25 text-white`}>{t('xl_end', lang)}</button>
      </div>
    );
  }
  return (
    <div className="space-y-2" data-testid="lesson-done" data-stage={l.stage}>
      <div className="flex items-center gap-2 text-[13px] font-black text-white"><BrainCircuit className="w-4 h-4 text-cyan-300" />{t('xl_sum', lang)}</div>
      {l.stage === 'done' && (
        <>
          {n > 0 ? (
            <>
              {row(<Check className="w-4 h-4 text-emerald-300" />, 'good', l.good)}
              {l.avoided > 0 && row(<ShieldAlert className="w-4 h-4 text-cyan-300" />, 'avoided', l.avoided)}
              {l.hard > 0 && row(<TriangleAlert className="w-4 h-4 text-amber-300" />, 'hard', l.hard)}
            </>
          ) : <p className="text-[12px] leading-snug text-white/80">{t('xl_none', lang)}</p>}
          {why.length > 0 && <p className="text-[11px] leading-snug text-white/70" data-testid="lesson-why">{t('xl_not', lang)} : {why.join(', ')}</p>}
          <div className="flex gap-2">
            {n > 0 && button('give', () => experiences.giveLesson(), true)}
            {button(n > 0 ? 'erase' : 'close', () => experiences.dropLesson())}
          </div>
        </>
      )}
      {l.stage !== 'done' && (
        <>
          <p className="text-[12px] leading-snug text-white/85" role="status">{t(`xl_${l.stage}`, lang, { n: l.kept })}</p>
          <div className="flex">{button(l.stage === 'sending' ? 'erase' : 'close', () => experiences.dropLesson())}</div>
        </>
      )}
    </div>
  );
};

/** On the screen, only while there is a lesson. */
export const LessonHud: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const [l, look] = useLesson();
  if (!l) return null;
  return <div className="hud-glass pointer-events-auto w-[24rem] max-w-[92vw] px-3 py-2 rounded-xl" data-testid="hud-lesson"><LessonCard lesson={l} look={look} lang={lang} /></div>;
};
