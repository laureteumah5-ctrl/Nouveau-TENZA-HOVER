// Underground (data/metro.ts), at the foot of the screen (the board’s cockpit is not there): the station, the next
// train of each platform and where it goes; in a train, the next stop.
import type { MetroAhead, MetroHud } from '../../game/engine/MetroSystem';
import { METRO_FARE } from '../../data/metro';
import { t } from '../../utils/i18n';
import { fmtMoney } from '../../utils/units';
import type { GameState } from '../../types';

type Lang = NonNullable<GameState['language']>;

export function MetroPanel({ m, lang }: { m: MetroHud; lang: Lang }) {
  const far = (list: MetroAhead[]) => list.map((a) => `${t(`metro_z_${a.zone}`, lang)} ${t('metro_min', lang, { n: String(Math.max(1, Math.round(a.seconds / 60))) })}`).join(' · ');
  return (
    <div data-testid="hud-metro" className="absolute bottom-3 short:bottom-1 left-1/2 -translate-x-1/2 narrow:bottom-56 hud-glass px-3 py-1.5 rounded-xl text-[12px] leading-snug max-w-[56%] narrow:max-w-[94%] w-max">
      <div className="font-semibold text-[13px] flex items-center gap-2">
        <span className="inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full bg-blue-700 text-white text-[12px] font-black">M</span>
        {m.aboard ? (
          <span>
            {t(m.aboard.open ? 'metro_here' : 'metro_next', lang)} : {m.aboard.next}
            <span className="ml-2 font-normal text-white/70">{m.aboard.open ? t('metro_doors', lang) : t('metro_wait', lang, { s: String(m.aboard.seconds) })}</span>
          </span>
        ) : <span>{m.station}</span>}
        <span data-testid="metro-ticket" className={`ml-auto pl-3 text-[11px] font-semibold ${m.ticket ? 'text-emerald-300' : 'text-amber-200'}`}>{m.ticket ? t('metro_ticket', lang) : t('metro_fare', lang, { price: fmtMoney(METRO_FARE, { cents: false }) })}</span>
      </div>
      {m.ways.map((w) => (
        <div key={w.track} className="tabular-nums">
          {!m.aboard && (
            <>
              <span className="text-white/60">{t(w.track > 0 ? 'metro_way1' : 'metro_way2', lang)}</span> → {w.next}{' '}
              <span className={w.wait === 0 ? 'text-emerald-300 font-semibold' : 'text-amber-200'}>{w.wait === 0 ? t('metro_now', lang) : t('metro_wait', lang, { s: String(w.wait) })}</span>{' '}
            </>
          )}
          <span className="text-[11px] text-white/55">{far(w.ahead)}</span>
        </div>
      ))}
    </div>
  );
}
