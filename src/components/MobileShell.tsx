// Phones and tablets around the game: full screen on the first tap, a short
// tip in portrait (landscape is roomier, but the game plays upright too: a
// phone or an app that does not turn must not block it), the gestures
// tutorial (3 screens, in place of the PC notice) and, for the first two
// games, ghost hints that fade away.
import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { isTablet } from '../utils/device';

/** A tablet this wide is roomy enough upright: no tip there (CSS px). */
const PORTRAIT_MIN_WIDTH = 700;
/** The portrait tip was closed (not shown again). */
const TIP_KEY = 'TENZA_PORTRAIT_TIP_SEEN';

/**
 * Full screen, asked from a tap (browsers want a gesture). The orientation is
 * left to the player: the game plays upright and sideways.
 */
export function enterFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  try {
    if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
      const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
      if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => undefined);
    }
  } catch {
    // not allowed here (iframe): the game still runs in the page
  }
}

/** A phone (or a narrow tablet) held upright: the game plays, a tip suggests landscape. */
export function usePortrait(touch: boolean): boolean {
  const check = () => {
    if (!touch || typeof window === 'undefined') return false;
    const portrait = window.innerHeight > window.innerWidth;
    if (!portrait) return false;
    return !(isTablet() && window.innerWidth >= PORTRAIT_MIN_WIDTH);
  };
  const [blocked, setBlocked] = useState(check);
  useEffect(() => {
    const on = () => setBlocked(check());
    on();
    const mq = window.matchMedia?.('(orientation: portrait)');
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    mq?.addEventListener?.('change', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
      mq?.removeEventListener?.('change', on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch]);
  return blocked;
}

/** The first tap of a touch session goes full screen. */
export function useFullscreenOnFirstTap(touch: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!touch) return;
    const go = (e: PointerEvent) => {
      if (done.current || e.pointerType !== 'touch') return;
      done.current = true;
      enterFullscreen();
    };
    window.addEventListener('pointerup', go);
    return () => window.removeEventListener('pointerup', go);
  }, [touch]);
}

/**
 * Upright on a phone: a short tip at the top (landscape is roomier), closed
 * with its button or after 8 s, and not shown again once closed. The game
 * plays behind it.
 */
export const PortraitTip: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const seen = () => {
    try {
      return localStorage.getItem(TIP_KEY) === '1';
    } catch {
      return false;
    }
  };
  const [open, setOpen] = useState(() => !seen());
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(TIP_KEY, '1');
    } catch {
      // ignore
    }
  };
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(close, 8000);
    return () => window.clearTimeout(id);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 top-[34%] z-[60] w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl bg-slate-950/90 border border-cyan-400/50 text-white px-3 py-2.5 flex items-center gap-3 shadow-[0_0_24px_rgba(6,182,212,0.3)]" role="status" data-testid="portrait-tip">
      <RotateCcw className="w-5 h-5 text-cyan-300 shrink-0" aria-hidden />
      <p className="text-xs leading-snug flex-1">{t('portrait_tip', lang)}</p>
      <button type="button" onClick={close} aria-label={t('portrait_tip_ok', lang)} className="touch-target shrink-0 w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

// --- Gestures tutorial ------------------------------------------------------------------------

/** A landscape phone with the two halves, and fingers drawn on it. */
const Phone: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox="0 0 240 130" className="w-full max-w-sm short:max-w-[15rem] h-auto" aria-hidden>
    <rect x="4" y="4" width="232" height="122" rx="16" fill="#0b1220" stroke="#22d3ee" strokeOpacity="0.6" strokeWidth="3" />
    <line x1="120" y1="12" x2="120" y2="118" stroke="#fff" strokeOpacity="0.15" strokeDasharray="4 5" />
    {children}
  </svg>
);
const Finger: React.FC<{ x: number; y: number; ring?: boolean; dim?: boolean }> = ({ x, y, ring, dim }) => (
  <g opacity={dim ? 0.55 : 1}>
    {ring && <circle cx={x} cy={y} r="17" fill="none" stroke="#a5f3fc" strokeWidth="2" className="tz-pulse" />}
    <circle cx={x} cy={y} r="10" fill="#e0f2fe" fillOpacity="0.9" />
  </g>
);
const Arrow: React.FC<{ d: string }> = ({ d }) => (
  <path d={d} fill="none" stroke="#fbbf24" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" markerEnd="url(#tz-head)" />
);
const Defs = () => (
  <defs>
    <marker id="tz-head" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="#fbbf24" />
    </marker>
  </defs>
);

const SLIDES = [
  // 1: steer on the right half (or tilt)
  <Phone key="1"><Defs /><Finger x={180} y={80} /><Arrow d="M150 80 H128" /><Arrow d="M210 80 H232" /></Phone>,
  // 2: left half: slide up / down = throttle lever, double tap = boost, quick flick up = jump
  <Phone key="2"><Defs /><Finger x={50} y={78} ring /><Finger x={92} y={96} dim /><Arrow d="M92 82 V40" /></Phone>,
  // 3: two fingers turn the camera / pinch, three fingers switch the view
  <Phone key="3"><Defs /><Finger x={160} y={70} /><Finger x={196} y={70} /><Arrow d="M150 96 H210" /><Finger x={60} y={60} dim /><Finger x={84} y={52} dim /><Finger x={108} y={60} dim /></Phone>,
];

export const GestureTutorial: React.FC<{ lang: SupportedLanguage; onDone: () => void }> = ({ lang, onDone }) => {
  const [i, setI] = useState(0);
  const last = i === SLIDES.length - 1;
  return (
    <div className="fixed inset-0 z-[99998] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 short:p-2" role="dialog" aria-modal="true" aria-label={t('gest_title', lang)} data-testid="gesture-tutorial">
      <div className="w-full max-w-lg short:max-w-3xl rounded-3xl short:rounded-2xl bg-slate-950 border border-cyan-400/40 p-5 short:p-3 flex flex-col short:flex-row items-center gap-4 short:gap-5 text-white shadow-[0_0_40px_rgba(6,182,212,0.25)]">
        <div className="w-full short:w-1/2 flex justify-center">{SLIDES[i]}</div>
        <div className="w-full short:w-1/2 flex flex-col gap-3 short:gap-2">
          <div className="text-[11px] uppercase tracking-[0.2em] text-cyan-300/80">{t('gest_title', lang)} · {i + 1}/{SLIDES.length}</div>
          <h2 className="text-xl short:text-lg font-black">{t(`gest_${i + 1}_title`, lang)}</h2>
          <p className="text-sm short:text-xs text-white/80 leading-relaxed">{t(`gest_${i + 1}_text`, lang)}</p>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button onClick={onDone} className="touch-target px-3 py-2 rounded-xl text-sm text-white/60">{t('gest_skip', lang)}</button>
            <div className="flex gap-1.5" aria-hidden>
              {SLIDES.map((_, k) => <span key={k} className={`w-2 h-2 rounded-full ${k === i ? 'bg-cyan-300' : 'bg-white/20'}`} />)}
            </div>
            <button onClick={() => (last ? onDone() : setI(i + 1))} className="touch-target px-5 py-2 rounded-xl bg-cyan-500 text-black font-bold text-sm">
              {t(last ? 'gest_play' : 'gest_next', lang)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/** First games: two hints, one per half, that fade out after a few seconds. */
export const GhostHints: React.FC<{ lang: SupportedLanguage; leftHanded: boolean; onShown: () => void }> = ({ lang, leftHanded, onShown }) => {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>('in');
  useEffect(() => {
    onShown();
    const a = setTimeout(() => setPhase('out'), 6000);
    const b = setTimeout(() => setPhase('gone'), 7200);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'gone') return null;
  const hint = (text: string, side: 'left' | 'right') => (
    <div className={`absolute top-1/2 -translate-y-1/2 ${side === 'left' ? 'left-[8%]' : 'right-[8%]'} w-[34%] flex flex-col items-center gap-2 text-center`}>
      <div className="w-16 h-16 rounded-full border-2 border-white/50 bg-white/10 tz-pulse" />
      <div className="text-sm short:text-xs font-semibold text-white/90 bg-black/40 rounded-lg px-2 py-1">{text}</div>
    </div>
  );
  const steerSide = leftHanded ? 'left' : 'right';
  return (
    <div className={`fixed inset-0 z-[25] pointer-events-none transition-opacity duration-1000 ${phase === 'out' ? 'opacity-0' : 'opacity-70'}`} data-testid="ghost-hints">
      {hint(t('hint_steer', lang), steerSide)}
      {hint(t('hint_actions', lang), steerSide === 'right' ? 'left' : 'right')}
    </div>
  );
};
