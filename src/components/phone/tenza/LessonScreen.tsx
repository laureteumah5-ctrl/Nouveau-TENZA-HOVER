// TENZA app › Me › "Teach the AI": what a lesson is, start one, give it or erase it.
import React, { useEffect, useState } from 'react';
import { EXP_PER_DAY, experiences, type ExperiencesState } from '../../../systems/experiences';
import { t } from '../../../utils/i18n';
import { LessonCard, useLesson } from '../../PilotLesson';
import { usePhoneCtx } from '../PhoneContext';
import { Btn } from '../ui';

export const LessonScreen: React.FC = () => {
  const { lang } = usePhoneCtx(), [l, look] = useLesson();
  // (is there somewhere to give it to? asked once, before anything is ridden)
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    let here = true;
    void experiences.ask().then((ok) => here && setOpen(ok));
    return () => {
      here = false;
    };
  }, []);
  const room: ExperiencesState = open === false ? 'closed' : experiences.room();
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-lesson" data-room={room}>
      <div className="text-[15px] font-black text-white">{t('xl_title', lang)}</div>
      <p className="text-[12.5px] leading-snug text-white/80">{t('xl_how', lang)}</p>
      {l && <div className="rounded-2xl bg-cyan-400/10 border border-cyan-300/35 p-3"><LessonCard lesson={l} look={look} lang={lang} /></div>}
      {(!l || l.stage === 'thanks') && (room === 'on'
        ? <Btn className="w-full" disabled={open === null} testId="lesson-start" onClick={() => { experiences.startLesson(); look(); }}>{t(l ? 'xl_again' : 'xl_start', lang)}</Btn>
        : <p className="text-[12px] leading-snug text-amber-200" data-testid="lesson-no-room">{t(`xp_${room}`, lang, { max: EXP_PER_DAY })}</p>)}
      <p className="text-[11px] leading-snug text-white/60">{t('xl_private', lang)}</p>
    </div>
  );
};
