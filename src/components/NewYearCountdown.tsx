// The new year's countdown (31 December): a small chip « 2027 dans 02:14:09 »
// at the top of the screen, the last 10 seconds in big numbers, then
// « Bonne année 2027 ! » at midnight (big for 12 s, then a chip on 1 January).
import React, { useEffect, useState } from 'react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { fmtDuration, newYearCountdown } from '../systems/clock';

export const NewYearCountdown: React.FC<{ lang: SupportedLanguage; compact?: boolean }> = ({ lang, compact }) => {
  const [now, setNow] = useState(() => new Date());
  const cd = newYearCountdown(now);
  const fast = cd.phase === 'before' && cd.msLeft < 11_000;
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), fast ? 100 : 1000);
    return () => clearInterval(iv);
  }, [fast]);
  if (cd.phase === 'none') return null;
  const chip = 'fixed left-1/2 -translate-x-1/2 z-[55] pointer-events-none rounded-full px-3 py-1 text-[12px] font-bold tabular-nums shadow-lg backdrop-blur';
  const top = { top: compact ? 'max(0.4rem, env(safe-area-inset-top))' : 'max(0.75rem, env(safe-area-inset-top))' };
  if (cd.phase === 'before') {
    return (
      <>
        <div className={`${chip} bg-black/60 border border-amber-300/50 text-amber-100`} style={top} data-testid="ny-countdown">
          🎆 {t('ny_cd_in', lang, { year: cd.year, time: fmtDuration(cd.msLeft) })}
        </div>
        {cd.msLeft <= 10_000 && (
          <div className="fixed inset-0 z-[55] pointer-events-none flex items-center justify-center" data-testid="ny-countdown-big">
            <div key={Math.ceil(cd.msLeft / 1000)} className="text-[22vmin] font-black text-white tz-ny-pop" style={{ textShadow: '0 0 40px rgba(251,191,36,0.9)' }}>
              {Math.max(1, Math.ceil(cd.msLeft / 1000))}
            </div>
          </div>
        )}
      </>
    );
  }
  return cd.msSince < 12_000 ? (
    <div className="fixed inset-0 z-[55] pointer-events-none flex flex-col items-center justify-center gap-2" data-testid="ny-happy">
      <div className="text-[11vmin] font-black text-white text-center leading-none tz-ny-pop" style={{ textShadow: '0 0 40px rgba(251,191,36,0.9)' }}>{t('ny_cd_happy', lang, { year: cd.year })}</div>
      <div className="text-2xl">🎆 🎇 🎆</div>
    </div>
  ) : (
    <div className={`${chip} bg-black/60 border border-amber-300/50 text-amber-100`} style={top} data-testid="ny-happy-chip">🎉 {t('ny_cd_happy', lang, { year: cd.year })}</div>
  );
};
