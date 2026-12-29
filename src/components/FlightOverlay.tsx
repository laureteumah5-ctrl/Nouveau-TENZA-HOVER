// The trip by plane over the picture (engine/Flight): the black bars, where
// one goes, a breath of white at each step of the camera, the map of the trip
// while the other world comes. A key or a tap goes on.
import React, { useEffect, useRef } from 'react';
import { Plane as PlaneIcon } from 'lucide-react';
import { AIRPORTS } from '../data/airports';
import { YDE_CREDITS } from '../data/yaounde';
import type { WorldId } from '../data/worlds';
import type { FlightPhase } from '../game/engine/Flight';
import { t, type SupportedLanguage } from '../utils/i18n';
import { WORLD_PICTURE } from './WorldModal';

export interface FlightNow { phase: FlightPhase; from: WorldId; to: WorldId }
interface Props { lang: SupportedLanguage; flight: FlightNow; touch: boolean; onSkip: () => void }

export const FlightOverlay: React.FC<Props> = ({ lang, flight, touch, onSkip }) => {
  const { phase, from, to } = flight, skip = useRef(onSkip);
  skip.current = onSkip;
  useEffect(() => {
    // (every key is the film's; one of them goes on)
    const key = (e: KeyboardEvent) => {
      if (/^F\d/.test(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) skip.current();
    };
    const tap = (e: Event) => {
      e.stopPropagation();
      skip.current();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', tap, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', tap, true);
    };
  }, []);
  const A = AIRPORTS[from], B = AIRPORTS[to], away = phase === 'away', step = /^(up|down)\d/.test(phase);
  const there = phase.startsWith('down') || phase === 'land';
  return (
    <div className="fixed inset-0 z-[58] text-white select-none" role="status" data-testid="flight" data-phase={phase}>
      <div className="absolute inset-x-0 top-0 h-[9vh] bg-black" />
      <div className="absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
      {step && <div key={phase} className="absolute inset-0 bg-white flight-step pointer-events-none" />}
      {!away && (
        <div className="absolute left-[max(1.25rem,env(safe-area-inset-left))] bottom-[calc(9vh+1rem)] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">
          <p className="text-[13px] font-semibold text-white/85">{t(phase === 'board' ? 'flight_board' : there ? 'flight_landing' : 'flight_leaving', lang)}</p>
          <p className="text-2xl short:text-xl font-bold leading-tight">{t(`world_${there ? to : from}`, lang)}</p>
          <p className="text-[13px] text-white/75">{there ? B.name : A.name}</p>
        </div>
      )}
      {away && (
        <div className="absolute inset-0 bg-[#071225] flex flex-col items-center justify-center gap-6 short:gap-3 px-6">
          <h2 className="text-2xl short:text-lg font-bold text-center">{t('flight_to', lang, { name: t(`world_${to}`, lang) })}</h2>
          <div className="relative w-full max-w-2xl flex items-end justify-between gap-4">
            {[from, to].map((w) => (
              <figure key={w} className="w-[30%] max-w-[190px] z-10">
                <img src={WORLD_PICTURE[w]} alt="" className="w-full aspect-video object-cover rounded-xl border border-white/20" />
                <figcaption className="mt-2 text-center"><b className="block text-lg leading-none tracking-wide">{AIRPORTS[w].code}</b><span className="text-[12px] text-white/70">{t(`world_${w}`, lang)}</span></figcaption>
              </figure>
            ))}
            <span className="absolute left-[24%] w-[52%] bottom-[46%] aspect-[400/120] flight-map"><PlaneIcon className="w-7 h-7 fill-cyan-300 text-cyan-300 flight-plane" /></span>
            <svg viewBox="0 0 400 120" className="absolute left-[24%] w-[52%] bottom-[46%] overflow-visible" aria-hidden="true">
              <path d="M10 110 Q200 -40 390 110" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5" strokeDasharray="3 9" strokeLinecap="round" />
            </svg>
          </div>
          <div className="w-full max-w-md space-y-2 text-center">
            <div className="h-1 rounded-full bg-white/15 overflow-hidden"><div className="h-full w-1/3 rounded-full bg-cyan-300 world-run" /></div>
            <p className="text-[13px] text-white/70">{t('world_loading_sub', lang)}</p>
            {(from === 'yaounde' || to === 'yaounde') && <p className="text-[10.5px] text-white/45 leading-snug short:hidden">{YDE_CREDITS}</p>}
          </div>
        </div>
      )}
      {!away && phase !== 'done' && <p className="absolute right-[max(1.25rem,env(safe-area-inset-right))] bottom-[calc(4.5vh-0.6rem)] text-[12.5px] text-white/75">{t(touch ? 'flight_skip_touch' : 'flight_skip', lang)}</p>}
    </div>
  );
};
