import React from 'react';
import { Star } from 'lucide-react';
import type { Telemetry } from '../../systems/telemetry';
import { t } from '../../utils/i18n';
import { fmtMoney } from '../../utils/units';
import { MAX_STARS } from '../../systems/Wanted';

/** The police's stars, as in the big city games: five places, the ones earned lit; blinking once out of its sight (they go out in a while). */
export const WantedStars: React.FC<{ police: Telemetry['police']; lang: string }> = ({ police, lang }) => {
  if (!police || (!police.stars && !police.searching)) return null;
  const l = lang as 'fr', { stars, seen, fine } = police;
  return (
    <div data-testid="hud-stars" data-stars={stars} data-seen={seen} className="hud-glass px-3 py-1.5 rounded-xl flex flex-col items-end gap-0.5">
      {stars > 0 && (
        <div className={`flex gap-0.5 ${seen ? '' : 'animate-pulse'}`} aria-label={`${t('hud_wanted', l)} ${stars}/${MAX_STARS}`}>
          {Array.from({ length: MAX_STARS }, (_, i) => (
            <Star key={i} className={`w-5 h-5 ${i < stars ? (seen ? 'text-amber-300 fill-amber-300' : 'text-white fill-white/70') : 'text-white/25'}`} />
          ))}
        </div>
      )}
      <div className={`text-[10px] font-semibold ${stars && seen ? 'text-rose-200' : 'text-white/65'}`}>
        {stars === 0 ? `🚓 ${t('hud_wanted_search', l)}` : `${t(seen ? 'hud_wanted' : 'hud_wanted_unseen', l)} · ${t('hud_wanted_fine', l, { amount: fmtMoney(fine, { cents: false }) })}`}
      </div>
    </div>
  );
};
