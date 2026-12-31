// "Monde" of the pause menu: which world to ride in (data/worlds). A card per
// world, its picture, the one the player is in marked; to go to the other one
// takes the plane, at the airport (data/airports); and the veil shown
// while Yaoundé's files come (WorldLoading).
import React from 'react';
import { Globe2, MapPin, Plane, X } from 'lucide-react';
import { fmtMoney } from '../utils/units';
import { AIRPORTS, planeFare } from '../data/airports';
import { WORLDS, type WorldId } from '../data/worlds';
import { YDE_CREDITS } from '../data/yaounde';
import { DAKAR_CREDITS } from '../data/dakar';
import { t, type SupportedLanguage } from '../utils/i18n';

export const WORLD_PICTURE: Record<WorldId, string> = {
  tenza: new URL('../assets/worlds/tenza.webp', import.meta.url).href,
  yaounde: new URL('../assets/worlds/yaounde.webp', import.meta.url).href,
  dakar: new URL('../assets/worlds/dakar.svg', import.meta.url).href,
};

interface Props {
  lang: SupportedLanguage;
  here: WorldId;
  /** The player is at the doors of an airport: the planes leave from there. */
  airport: boolean;
  /** On board, for that world. */
  onFly: (w: WorldId) => void;
  /** The way to the airport of the world one is in. */
  onRoute: () => void;
  /** Back to the starting point of the world one is in. */
  onStart: () => void;
  onClose: () => void;
}

export const WorldModal: React.FC<Props> = ({ lang, here, airport, onFly, onRoute, onStart, onClose }) => (
  <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 short:p-2" role="dialog" aria-modal="true" aria-label={t('world_title', lang)} data-testid="worlds">
    <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
    <div className="relative w-full max-w-3xl max-h-full flex flex-col rounded-2xl bg-[#0b0c14] border border-white/10 text-white overflow-hidden">
      <header className="flex items-start gap-3 px-5 py-4 short:py-2 border-b border-white/10">
        <Globe2 className="w-5 h-5 mt-0.5 text-cyan-300 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold leading-tight">{t('world_title', lang)}</h2>
          <p className="text-[13px] text-white/60 leading-snug short:hidden">{t('world_sub', lang)}</p>
        </div>
        <button onClick={onClose} aria-label={t('close', lang)} className="w-11 h-11 -mr-2 -mt-1 rounded-xl hover:bg-white/10 flex items-center justify-center shrink-0"><X className="w-5 h-5" /></button>
      </header>
      {/* (the cards keep their full height: the list scrolls instead of cutting their buttons off) */}
      <div className="min-h-0 overflow-y-auto p-4 short:p-3 grid grid-cols-1 sm:grid-cols-2 short:grid-cols-2 auto-rows-max gap-4 short:gap-3">
        {WORLDS.map((w) => {
          const on = w === here;
          return (
            <article key={w} data-testid={`world-${w}`} className={`flex flex-col rounded-2xl overflow-hidden border ${on ? 'border-cyan-300/60' : 'border-white/12'} bg-white/[0.04]`}>
              <div className="relative aspect-video short:aspect-[5/2] bg-slate-900">
                <img src={WORLD_PICTURE[w]} alt="" className="absolute inset-0 w-full h-full object-cover" />
                {on && <span className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-cyan-300 text-slate-950 text-[12px] font-bold px-2.5 py-1"><MapPin className="w-3.5 h-3.5" />{t('world_here', lang)}</span>}
              </div>
              <div className="flex-1 flex flex-col gap-1.5 p-3.5 short:p-2.5">
                <h3 className="text-base font-bold">{t(`world_${w}`, lang)}</h3>
                <p className="text-[13px] text-white/75 leading-snug short:hidden">{t(`world_${w}_desc`, lang)}</p>
                <p className="text-[12px] text-white/55">{t(`world_${w}_facts`, lang)}</p>
                <div className="mt-auto pt-2 flex flex-col gap-1.5">
                  {on ? (
                    <button onClick={onStart} data-testid={`world-start-${w}`} className="min-h-11 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold px-4">{t('world_start', lang)}</button>
                  ) : airport ? (
                    <button onClick={() => onFly(w)} data-testid={`world-go-${w}`} className="min-h-11 rounded-xl bg-cyan-300 hover:bg-cyan-200 text-slate-950 text-sm font-bold px-4 flex items-center justify-center gap-2"><Plane className="w-4 h-4" />{t('world_fly', lang, { price: fmtMoney(planeFare(here, w)) })}</button>
                  ) : (
                    <>
                      <button onClick={onRoute} data-testid={`world-route-${w}`} className="min-h-11 rounded-xl bg-cyan-300 hover:bg-cyan-200 text-slate-950 text-sm font-bold px-4 flex items-center justify-center gap-2"><Plane className="w-4 h-4" />{t('world_route', lang)}</button>
                      <p className="text-[12px] text-white/60 leading-snug">{t('world_route_note', lang, { name: AIRPORTS[here].name, price: fmtMoney(planeFare(here, w)) })}</p>
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
        <p className="sm:col-span-2 short:col-span-2 text-[11px] text-white/45 leading-snug">
          {t('world_yaounde', lang)} — {t('world_data', lang)} : {YDE_CREDITS}
          <><br />{t('world_dakar', lang)} — {t('world_data', lang)} : <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{DAKAR_CREDITS}</a></>
        </p>
      </div>
    </div>
  </div>
);

/** Over the game while a world's files come. */
export const WorldLoading: React.FC<{ lang: SupportedLanguage; world: WorldId }> = ({ lang, world }) => (
  <div className="fixed inset-0 z-[55] flex flex-col items-center justify-end text-white text-center" role="status" data-testid="world-loading">
    <img src={WORLD_PICTURE[world]} alt="" className="absolute inset-0 w-full h-full object-cover" />
    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/20" />
    <div className="relative w-full max-w-lg px-6 pb-[max(3rem,env(safe-area-inset-bottom))] space-y-2">
      <h2 className="text-2xl font-bold">{t('world_loading', lang, { name: t(`world_${world}`, lang) })}</h2>
      <p className="text-sm text-white/80">{t('world_loading_sub', lang)}</p>
      <div className="h-1 rounded-full bg-white/20 overflow-hidden"><div className="h-full w-1/3 rounded-full bg-cyan-300 world-run" /></div>
      <p className="text-[10.5px] text-white/55 leading-snug pt-1">
        {world === 'dakar'
          ? <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{DAKAR_CREDITS}</a>
          : YDE_CREDITS}
      </p>
    </div>
  </div>
);
