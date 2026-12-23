// Pause › Settings › Interface: the player's agreement to send anonymous
// seconds of riding for TENZA PILOT's trainings (systems/experiences.ts). Off
// until they turn it on; what is sent and what is not is said before.
import React, { useEffect, useState } from 'react';
import { BrainCircuit } from 'lucide-react';
import { EXP_PER_DAY, experiences } from '../systems/experiences';
import type { GameSettings } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';

export const ExperienceSettings: React.FC<{
  lang: SupportedLanguage;
  settings: GameSettings;
  setSetting: <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => void;
}> = ({ lang, settings, setSetting }) => {
  const on = settings.pilotData === true;
  const [status, setStatus] = useState(() => experiences.status());
  // (at once, the game being paused behind the menu)
  useEffect(() => {
    experiences.recorder(on);
    setStatus(experiences.status());
    const id = setInterval(() => setStatus(experiences.status()), 2000);
    return () => clearInterval(id);
  }, [on]);
  return (
    <section className="sp-inset p-3 space-y-2" data-testid="settings-pilot-data">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 flex items-center gap-1.5"><BrainCircuit className="w-4 h-4" />{t('xp_title', lang)}</h3>
      <p className="text-[11px] leading-snug text-white/75">{t('xp_what', lang)}</p>
      <p className="text-[11px] leading-snug text-white/75">{t('xp_never', lang)}</p>
      <button type="button" role="switch" aria-checked={on} data-testid="pilot-data-toggle" onClick={() => setSetting('pilotData', !on)}
        className="flex items-center justify-between gap-2 w-full px-2.5 py-1.5 sp-inset text-[11px] sp-engraved text-left">
        <span>{t('xp_agree', lang)}</span>
        <span className="sp-switch" data-on={on}><i /></span>
      </button>
      <p className="text-[11px] leading-snug text-teal-200/80" data-testid="pilot-data-state" data-state={status.state}>
        {t(`xp_${status.state}`, lang, { n: status.today, max: EXP_PER_DAY })}
      </p>
      <p className="text-[10.5px] leading-snug text-white/60">{t('xp_rights', lang)}</p>
    </section>
  );
};
