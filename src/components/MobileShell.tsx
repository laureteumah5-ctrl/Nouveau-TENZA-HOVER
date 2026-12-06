// Phones and tablets around the game: full screen and landscape on the first
// tap, a "turn your device" screen in portrait (the game is played in
// landscape only and pauses meanwhile), the gestures tutorial (3 screens, in
// place of the PC notice) and, for the first two games, ghost hints that fade
// away.
import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { isIOS, isStandalone } from '../utils/device';

/** Full screen and landscape lock, asked from a tap (browsers want a gesture). */
export function enterFullscreenLandscape() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  const lock = () => {
    try {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      o?.lock?.('landscape')?.catch?.(() => undefined);
    } catch {
      // iOS: no lock (the "turn your device" screen covers it)
    }
  };
  try {
    // (the installed app already runs full screen: only the landscape lock is asked)
    if (!document.fullscreenElement && !doc.webkitFullscreenElement && !isStandalone()) {
      const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
      if (p && typeof (p as Promise<void>).then === 'function') (p as Promise<void>).then(lock, () => undefined);
      else lock();
    } else lock();
  } catch {
    // not allowed here (iframe): the game still runs in the page
  }
}

/** A phone or a tablet held upright: the game waits for landscape. */
export function usePortraitBlock(touch: boolean): boolean {
  const check = () => touch && typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  const [blocked, setBlocked] = useState(check);
  useEffect(() => {
    const on = () => setBlocked(check());
    on();
    const mq = window.matchMedia?.('(orientation: portrait)');
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    // back from another app: the size is often only settled now (iOS)
    document.addEventListener('visibilitychange', on);
    window.addEventListener('pageshow', on);
    mq?.addEventListener?.('change', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
      document.removeEventListener('visibilitychange', on);
      window.removeEventListener('pageshow', on);
      mq?.removeEventListener?.('change', on);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch]);
  return blocked;
}

/** The first tap of a touch session goes full screen in landscape. */
export function useFullscreenOnFirstTap(touch: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!touch) return;
    const go = (e: PointerEvent) => {
      if (done.current || e.pointerType !== 'touch') return;
      done.current = true;
      enterFullscreenLandscape();
    };
    window.addEventListener('pointerup', go);
    return () => window.removeEventListener('pointerup', go);
  }, [touch]);
}

/** Portrait: the whole screen asks to turn the device (the game is paused behind). */
export const RotateOverlay: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => (
  <div className="fixed inset-0 z-[100000] bg-black flex flex-col items-center justify-center gap-5 p-6 text-center text-white" role="alertdialog" aria-label={t('rotate_title', lang)} data-testid="rotate-overlay"
    // (a tap here may still go full screen and lock landscape where the browser allows it)
    onClick={enterFullscreenLandscape}>
    <svg viewBox="0 0 120 120" className="w-32 h-32 text-cyan-300" aria-hidden>
      <g className="tz-rotate" style={{ transformOrigin: '60px 60px' }}>
        <rect x="38" y="16" width="44" height="88" rx="8" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle cx="60" cy="94" r="3" fill="currentColor" />
      </g>
    </svg>
    <RotateCcw className="w-6 h-6 text-cyan-200/70 -mt-3" aria-hidden />
    <h2 className="text-2xl font-black tracking-wide">{t('rotate_title', lang)}</h2>
    <p className="text-sm text-white/70 max-w-xs">{t('rotate_text', lang)}</p>
    {isIOS() && <p className="text-xs text-cyan-100/80 max-w-xs" data-testid="rotate-ios">{t((navigator as { standalone?: boolean }).standalone ? 'rotate_ios_app' : 'rotate_ios', lang)}</p>}
  </div>
);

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
  // 1: right half: low = steer (or tilt), high = camera, double tap = jump
  <Phone key="1"><Defs />
    <line x1="124" y1="58" x2="232" y2="58" stroke="#fff" strokeOpacity="0.15" strokeDasharray="3 4" />
    <Finger x={180} y={96} ring /><Arrow d="M156 96 H134" /><Arrow d="M204 96 H226" />
    <Finger x={180} y={34} dim /><Arrow d="M152 40 Q180 14 208 40" />
  </Phone>,
  // 2: left half: slide up / down = throttle lever (speed), double tap (held) = boost
  <Phone key="2"><Defs /><Finger x={56} y={78} /><Arrow d="M56 62 V26" /><Arrow d="M56 94 V118" /><Finger x={94} y={92} ring dim /></Phone>,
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
