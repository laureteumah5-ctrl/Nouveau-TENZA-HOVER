// The police films over the picture (engine/PoliceFilm): the black bars that
// bring it to 16:9, what the officer says, the identity card, and the
// answers (buttons and keys) of a check on the motorway; a chase that begins
// goes away with a tap or a key.
import React, { useEffect, useRef, useState } from 'react';
import { cinemaBars, type CinemaKind } from '../game/engine/CinemaCamera';
import { REFUSE_STARS, LEAVE_STARS } from '../game/engine/IdentityCheck';
import { useTelemetry } from '../systems/telemetry';
import type { GameState } from '../types';
import { t } from '../utils/i18n';
import { fmtMoney } from '../utils/units';
import { IdCardView } from './IdPhoto';

interface Props {
  kind: CinemaKind | null;
  gs: GameState;
  /** Touch screen: no keys written on the buttons. */
  touch: boolean;
  /** Another window of the game is open (the fine): no keys taken. */
  busy: boolean;
  onAnswer: (a: 'papers' | 'leave') => void;
  onGetOff: () => void;
  onSkip: () => void;
}

const useWindowSize = () => {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
};

export const PoliceCinema: React.FC<Props> = ({ kind, gs, touch, busy, onAnswer, onGetOff, onSkip }) => {
  const { w, h } = useWindowSize(), tel = useTelemetry();
  const lang = gs.language || 'fr';
  const c = kind && tel.cinema?.kind === kind ? tel.cinema : null, phase = kind === 'check' ? c?.phase : undefined;
  const live = useRef({ phase, onAnswer, onSkip });
  live.current = { phase, onAnswer, onSkip };

  // The keys: taken by the film while the officer is there (asked to get off, the game's own keys do it)
  useEffect(() => {
    if (busy || (kind !== 'check' && kind !== 'chase')) return;
    if (kind === 'chase') {
      const skip = (e: Event) => {
        if (!(e as KeyboardEvent).repeat) live.current.onSkip();
      };
      window.addEventListener('keydown', skip, true);
      window.addEventListener('pointerdown', skip, true);
      return () => {
        window.removeEventListener('keydown', skip, true);
        window.removeEventListener('pointerdown', skip, true);
      };
    }
    const key = (e: KeyboardEvent) => {
      const { phase: at, onAnswer: say } = live.current;
      if (e.code === 'Escape' || e.code.startsWith('F') && e.code !== 'KeyF') return;
      const leave = e.code === 'KeyX' || e.code === 'Digit2';
      if (at === 'getoff' && !leave) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (leave) say('leave');
      else if (at === 'ask' && (e.code === 'Enter' || e.code === 'KeyE' || e.code === 'Digit1')) say('papers');
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [kind, busy]);

  const bars = cinemaBars(w, h), x = kind ? bars.x : 0, y = kind ? bars.y : 0;
  // (a narrow window: the words go under the picture, on the bar)
  const under = bars.y > 130;
  const said = phase === 'ok' ? (c?.photo ? 'cine_ok_photo' : 'cine_ok') : phase ? `cine_${phase}` : kind === 'arrest' ? 'cine_arrest' : null;
  const showCard = Boolean(gs.idCard) && (phase === 'card' || phase === 'face');
  const button = (id: string, label: string, keyName: string, onClick: () => void, main = false, note?: string) => (
    <button key={id} data-testid={id} onClick={onClick}
      className={`pointer-events-auto min-h-11 px-4 rounded-xl text-[13px] font-black inline-flex items-center gap-2 border ${main ? 'bg-cyan-300 text-slate-950 border-cyan-100' : 'bg-black/70 text-white border-white/35'}`}>
      {label}
      {note && <span className="text-amber-300" aria-hidden>{note}</span>}
      {!touch && <kbd className={`text-[10px] px-1.5 py-0.5 rounded border ${main ? 'border-slate-950/40' : 'border-white/35'}`}>{keyName}</kbd>}
    </button>
  );
  const stars = (n: number) => '★'.repeat(n);
  const bar = 'absolute bg-black transition-all duration-500 ease-out';
  return (
    <div className={`absolute inset-0 z-[35] overflow-hidden ${phase && phase !== 'getoff' && !busy ? 'pointer-events-auto' : 'pointer-events-none'}`} data-testid="police-cinema" data-kind={kind ?? ''} data-phase={phase ?? ''}>
      <div className={`${bar} inset-x-0 top-0`} style={{ height: y }} data-testid="cine-bar-top" />
      <div className={`${bar} inset-x-0 bottom-0`} style={{ height: y }} />
      <div className={`${bar} inset-y-0 left-0`} style={{ width: x }} data-testid="cine-bar-left" />
      <div className={`${bar} inset-y-0 right-0`} style={{ width: x }} />
      {/* The card, drawn from the start of the check so that its photo is ready */}
      {kind === 'check' && gs.idCard && (
        <div className={`absolute transition-all duration-300 ${showCard ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'}`} aria-hidden={!showCard}
          style={under ? { left: '50%', top: h - bars.y + 96, width: Math.min(320, w - 48, (bars.y - 110) * 1.586), marginLeft: -Math.min(320, w - 48, (bars.y - 110) * 1.586) / 2 }
            : { left: bars.x + (w - 2 * bars.x) * 0.045, top: bars.y + (h - 2 * bars.y) * 0.08, width: Math.min(440, (w - 2 * bars.x) * 0.4) }}>
          <IdCardView card={gs.idCard} name={gs.currentUserAccount} lang={lang} />
        </div>
      )}
      <div className="absolute flex flex-col items-center gap-2.5 px-4 text-center"
        style={under ? { left: 0, right: 0, top: h - bars.y + 14 } : { left: bars.x, right: bars.x, bottom: bars.y + Math.max(10, (h - 2 * bars.y) * 0.05) }}>
        {said && !busy && (
          <p className="max-w-[640px] rounded-lg bg-black/65 px-3 py-1.5 text-white font-semibold text-[15px] short:text-[13px] narrow:text-[14px] leading-snug" data-testid="cine-line" aria-live="polite">
            <span className="text-cyan-300 font-black">{t('cine_officer', lang)} · </span>{t(said, lang, { fine: fmtMoney(c?.fine ?? 0) })}
          </p>
        )}
        {kind === 'chase' && (
          <p className="rounded-lg bg-black/65 px-3 py-1.5 text-white font-bold text-[15px] short:text-[13px]" data-testid="cine-line">
            <span className="text-amber-300">{stars(tel.police?.stars ?? 0)}</span> {t('cine_chase', lang)}
            <span className="block text-[11px] font-normal text-white/75">{t('cine_skip', lang)}</span>
          </p>
        )}
        {phase && !busy && (phase === 'ask' || phase === 'getoff') && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {phase === 'ask' && button('cine-give', t('cine_give', lang), 'E', () => onAnswer('papers'), true)}
            {phase === 'getoff' && button('cine-getoff', t('cine_getoff_btn', lang), 'E', onGetOff, true)}
            {button('cine-leave', t('cine_leave', lang), 'X', () => onAnswer('leave'), false, stars(phase === 'getoff' ? REFUSE_STARS : LEAVE_STARS))}
            {c?.left != null && <span className="min-w-9 rounded-full bg-black/65 px-2 py-1 text-[13px] font-mono font-bold text-white" data-testid="cine-left">{Math.ceil(c.left)}</span>}
          </div>
        )}
      </div>
    </div>
  );
};
