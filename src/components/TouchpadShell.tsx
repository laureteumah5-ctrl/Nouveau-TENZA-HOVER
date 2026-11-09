// Laptop touchpad mode around the game: the controls choice (mouse /
// touchpad / keyboard), its settings, the "touchpad detected" question, the
// radial menu (only while two fingers are held), the 4-step interactive
// tutorial and the ghost hints of the first games. No control button is shown
// while riding.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { padSteer } from '../game/padSteer';
import { Hand, Keyboard, Mouse, Pause, Eye, Video, Lightbulb, Bot, Gauge, Megaphone, MoreHorizontal, Power, Route, Recycle, Settings2, Clock, Signpost, Map as MapIcon, MessageCircle, HelpCircle } from 'lucide-react';
import type { GameSettings } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';
import { RADIAL_RING0, RADIAL_RING1, scrollUpAcceleratesFrom, type RadialItem } from '../game/engine/touchpadGestures';

export type ControlMode = 'mouse' | 'touchpad' | 'keyboard';

export const controlModeOf = (s?: GameSettings): ControlMode =>
  s?.touchpadControls ? 'touchpad' : s?.mouseControls === false ? 'keyboard' : 'mouse';

/** The settings for a controls mode (touchpad keeps the mouse switched "on": its capture is the touchpad's). */
export const settingsForMode = (m: ControlMode): Partial<GameSettings> =>
  m === 'touchpad' ? { touchpadControls: true, mouseControls: true } : m === 'keyboard' ? { touchpadControls: false, mouseControls: false } : { touchpadControls: false, mouseControls: true };

const MODE_ICON: Record<ControlMode, React.ReactNode> = {
  mouse: <Mouse className="w-6 h-6" />,
  touchpad: <Hand className="w-6 h-6" />,
  keyboard: <Keyboard className="w-6 h-6" />,
};

/** Three big choices: mouse, touchpad, keyboard. */
export const ControlModeChoice: React.FC<{ lang: SupportedLanguage; value: ControlMode; onPick: (m: ControlMode) => void; compact?: boolean }> = ({ lang, value, onPick, compact }) => (
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label={t('pc_choose', lang)} data-testid="control-mode-choice">
    {(['mouse', 'touchpad', 'keyboard'] as const).map((m) => (
      <button key={m} role="radio" aria-checked={value === m} onClick={() => onPick(m)}
        className={`touch-target flex ${compact ? 'flex-row items-center gap-2 p-2' : 'flex-col items-center gap-1.5 p-3'} rounded-2xl border-2 text-center transition-colors ${value === m ? 'border-cyan-300 bg-cyan-500/20 text-white' : 'border-white/15 bg-white/5 text-white/80'}`}>
        <span className={value === m ? 'text-cyan-200' : 'text-white/70'}>{MODE_ICON[m]}</span>
        <span className="font-black uppercase tracking-wider text-sm">{t(`ctl_mode_${m}`, lang)}</span>
        {!compact && <span className="text-[11px] text-white/60 leading-snug">{t(`ctl_mode_${m}_desc`, lang)}</span>}
      </button>
    ))}
  </div>
);

/** Pause › Settings › Touchpad. */
export const TouchpadSettings: React.FC<{
  lang: SupportedLanguage;
  settings: GameSettings;
  setSettings: (patch: Partial<GameSettings>) => void;
}> = ({ lang, settings, setSettings }) => {
  const sens = settings.touchpadSensitivity ?? 1;
  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <button onClick={() => onChange(!value)} className="flex items-center justify-between gap-3 w-full px-3 py-2 min-h-11 sp-inset text-xs sp-engraved text-left">
      <span>{label}</span>
      <span className="sp-switch" data-on={value}><i /></span>
    </button>
  );
  return (
    <section className="sp-inset p-3 space-y-3" data-testid="touchpad-settings">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 flex items-center gap-1.5"><Hand className="w-4 h-4" />{t('pad_title', lang)}</h3>
      <div className="space-y-1.5">
        <div className="text-xs sp-engraved">{t('pad_controls', lang)}</div>
        <ControlModeChoice lang={lang} value={controlModeOf(settings)} onPick={(m) => setSettings(settingsForMode(m))} compact />
      </div>
      <label className="block">
        <div className="flex justify-between text-xs sp-engraved mb-1"><span>{t('pad_sensitivity', lang)}</span><span className="font-mono text-teal-200">{sens.toFixed(1)}</span></div>
        <input type="range" min={0.5} max={2} step={0.1} value={sens} onChange={(e) => setSettings({ touchpadSensitivity: Number(e.target.value) })} className="w-full accent-teal-400 min-h-8" />
      </label>
      <div className="grid md:grid-cols-2 gap-2">
        {toggle(t('pad_scroll_up', lang), settings.touchpadScrollUpAccelerates !== false, (v) => setSettings({ touchpadScrollUpAccelerates: v }))}
        {toggle(t('pad_steer_return', lang), settings.touchpadSteerReturn !== false, (v) => setSettings({ touchpadSteerReturn: v }))}
        <button onClick={() => setSettings({ touchpadTutorialSeen: false })} className="sp-btn p-2 min-h-11 md:col-span-2"><span className="sp-screen text-xs">{t('pad_tutorial_again', lang)}</span></button>
      </div>
      <p className="text-[10px] sp-engraved opacity-80">{t('pad_note', lang)}</p>
    </section>
  );
};

/** "Touchpad detected: switch?" (once). */
export const TouchpadPrompt: React.FC<{ lang: SupportedLanguage; onAnswer: (yes: boolean) => void }> = ({ lang, onAnswer }) => (
  <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[95] w-[min(30rem,calc(100%-2rem))] rounded-2xl bg-slate-950/95 border border-cyan-400/50 p-3 flex items-center gap-3 text-white shadow-[0_0_30px_rgba(6,182,212,0.3)]" role="alertdialog" data-testid="touchpad-prompt">
    <Hand className="w-6 h-6 text-cyan-300 shrink-0" />
    <span className="text-sm flex-1">{t('pad_detected', lang)}</span>
    <button onClick={() => onAnswer(true)} className="touch-target px-4 py-2 rounded-xl bg-cyan-500 text-black font-bold text-sm">{t('pad_yes', lang)}</button>
    <button onClick={() => onAnswer(false)} className="touch-target px-3 py-2 rounded-xl text-white/70 text-sm">{t('pad_no', lang)}</button>
  </div>
);

// --- Radial menu ---------------------------------------------------------------------------------

const RADIAL_ICON: Record<RadialItem, React.ReactNode> = {
  pause: <Pause className="w-5 h-5" />, view: <Eye className="w-5 h-5" />, freeCam: <Video className="w-5 h-5" />, lights: <Lightbulb className="w-5 h-5" />,
  autopilot: <Bot className="w-5 h-5" />, cruise: <Gauge className="w-5 h-5" />, horn: <Megaphone className="w-5 h-5" />, more: <MoreHorizontal className="w-5 h-5" />,
  power: <Power className="w-5 h-5" />, laneKeep: <Route className="w-5 h-5" />, regen: <Recycle className="w-5 h-5" />, driveMode: <Settings2 className="w-5 h-5" />,
  timeCycle: <Clock className="w-5 h-5" />, speedLimit: <Signpost className="w-5 h-5" />, map: <MapIcon className="w-5 h-5" />, chat: <MessageCircle className="w-5 h-5" />,
  help: <HelpCircle className="w-5 h-5" />,
};

/**
 * The handlebar's gauge, above the dashboard while riding with the touchpad:
 * where the finger has put it (the marker moves each frame, no re-render),
 * so a turn can be held and dosed precisely.
 */
export const PadSteerGauge: React.FC = () => {
  const present = useSyncExternalStore(padSteer.onPresent, () => padSteer.present);
  const marker = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!present) return;
    const place = () => {
      const v = padSteer.value ?? 0;
      if (marker.current) marker.current.style.transform = `translateX(${(v * 72).toFixed(1)}px)`;
      if (fill.current) {
        fill.current.style.width = `${Math.abs(v) * 72}px`;
        fill.current.style.left = v < 0 ? `${80 - Math.abs(v) * 72}px` : '80px';
      }
    };
    place();
    return padSteer.onFrame(place);
  }, [present]);
  if (!present) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-[max(10.5rem,calc(env(safe-area-inset-bottom)+10.5rem))] short:bottom-[8.5rem] z-[24] pointer-events-none" data-testid="pad-steer-gauge" aria-hidden>
      <div className="relative w-40 h-3 rounded-full bg-slate-950/60 border border-white/15">
        <span className="absolute left-1/2 top-0.5 bottom-0.5 w-px bg-white/30" />
        <span ref={fill} className="absolute top-0.5 bottom-0.5 rounded-full bg-cyan-300/45" style={{ left: 80, width: 0 }} />
        <span ref={marker} className="absolute left-[74px] -top-1 w-3 h-5 rounded-md bg-cyan-200 shadow-[0_0_10px_rgba(103,232,249,0.8)]" />
      </div>
    </div>
  );
};

/** The round menu: shown only while two fingers are held (or the second ring is open). */
export const RadialMenu: React.FC<{ lang: SupportedLanguage; ring: 0 | 1; sel: number }> = ({ lang, ring, sel }) => {
  const items: readonly RadialItem[] = ring === 0 ? RADIAL_RING0 : RADIAL_RING1;
  const R = 118;
  return (
    <div className="fixed inset-0 z-[90] pointer-events-none flex items-center justify-center" data-testid="radial-menu" aria-live="polite">
      <div className="relative w-[300px] h-[300px] rounded-full bg-slate-950/70 border border-cyan-400/40 backdrop-blur-sm shadow-[0_0_40px_rgba(6,182,212,0.25)]">
        {items.map((it, i) => {
          const a = (i / items.length) * Math.PI * 2;
          const x = Math.sin(a) * R, y = -Math.cos(a) * R;
          const on = i === sel;
          return (
            <div key={it} className={`absolute left-1/2 top-1/2 w-[78px] -ml-[39px] -mt-[30px] flex flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-center transition-colors ${on ? 'bg-cyan-400 text-black scale-110' : 'text-white/85'}`}
              style={{ transform: `translate(${x}px, ${y}px)` }}>
              {RADIAL_ICON[it]}
              <span className="text-[10px] font-bold leading-tight">{t(`rad_${it}`, lang)}</span>
            </div>
          );
        })}
        <div className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full border flex items-center justify-center text-center text-[10px] leading-tight px-2 ${sel < 0 ? 'border-amber-300 text-amber-200' : 'border-white/20 text-white/50'}`}>
          {t('rad_cancel', lang)}
        </div>
      </div>
      <div className="absolute bottom-[18%] text-xs text-white/80 bg-black/50 rounded-lg px-3 py-1">{t(ring === 0 ? 'rad_hint' : 'rad_hint_more', lang)}</div>
    </div>
  );
};

// --- Tutorial (4 interactive steps) ---------------------------------------------------------------

/**
 * Four steps, each done by doing it: slide a finger (steer), push two fingers
 * up (accelerate: measures the scrolling direction), hold the click (boost),
 * two-finger long press (menu). Each can be skipped.
 */
export const TouchpadTutorial: React.FC<{ lang: SupportedLanguage; onScrollCalibrated: (upAccelerates: boolean) => void; onDone: () => void }> = ({ lang, onScrollCalibrated, onDone }) => {
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const acc = useRef({ x: 0, dy: 0, down: 0, right: 0 });
  useEffect(() => {
    acc.current = { x: 0, dy: 0, down: 0, right: 0 };
    setDone(false);
  }, [step]);
  useEffect(() => {
    const a = acc.current;
    const finish = () => setDone(true);
    const onMove = (e: MouseEvent) => {
      if (step === 0) {
        a.x += Math.abs(e.movementX || 0);
        if (a.x > 220) finish();
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (step !== 1 || e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      a.dy += e.deltaY;
      if (Math.abs(a.dy) > 120 && !done) {
        onScrollCalibrated(scrollUpAcceleratesFrom(a.dy));
        finish();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (step === 2 && e.button === 0) a.down = e.timeStamp;
      if (step === 3 && e.button === 2) a.right = e.timeStamp;
    };
    const onUp = (e: MouseEvent) => {
      if (step === 2 && e.button === 0 && a.down && e.timeStamp - a.down > 400) finish();
      if (step === 3 && e.button === 2 && a.right && e.timeStamp - a.right > 600) finish();
    };
    const noMenu = (e: MouseEvent) => e.preventDefault();
    window.addEventListener('mousemove', onMove);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('contextmenu', noMenu);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('contextmenu', noMenu);
    };
  }, [step, done, onScrollCalibrated]);
  const last = step === 3;
  return (
    <div className="fixed inset-0 z-[99998] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 short:p-2" role="dialog" aria-modal="true" aria-label={t('padtut_title', lang)} data-testid="touchpad-tutorial">
      <div className="w-full max-w-lg rounded-3xl bg-slate-950 border border-cyan-400/40 p-5 flex flex-col gap-3 text-white shadow-[0_0_40px_rgba(6,182,212,0.25)]">
        <div className="text-[11px] uppercase tracking-[0.2em] text-cyan-300/80">{t('padtut_title', lang)} · {step + 1}/4</div>
        <div className="flex items-center gap-3">
          <Hand className="w-10 h-10 text-cyan-300 shrink-0 tz-pulse" />
          <h2 className="text-xl font-black">{t(`padtut_${step + 1}_title`, lang)}</h2>
        </div>
        <p className="text-sm text-white/80 leading-relaxed">{t(`padtut_${step + 1}_text`, lang)}</p>
        <div className={`rounded-xl px-3 py-2 text-sm font-bold ${done ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50' : 'bg-white/5 text-white/60 border border-white/10'}`} data-testid="touchpad-tutorial-status">
          {done ? `✓ ${t('padtut_done', lang)}` : t('padtut_waiting', lang)}
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <button onClick={onDone} className="touch-target px-3 py-2 rounded-xl text-sm text-white/60">{t('padtut_skip', lang)}</button>
          <button onClick={() => (last ? onDone() : setStep(step + 1))} className="touch-target px-5 py-2 rounded-xl bg-cyan-500 text-black font-bold text-sm">
            {t(last ? 'padtut_play' : 'padtut_next', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};

/** First touchpad games: two hints that fade away. */
export const TouchpadHints: React.FC<{ lang: SupportedLanguage; onShown: () => void }> = ({ lang, onShown }) => {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>('in');
  useEffect(() => {
    onShown();
    const a = setTimeout(() => setPhase('out'), 7000);
    const b = setTimeout(() => setPhase('gone'), 8200);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'gone') return null;
  return (
    <div className={`fixed left-1/2 -translate-x-1/2 bottom-[30%] z-[25] pointer-events-none flex flex-col items-center gap-2 transition-opacity duration-1000 ${phase === 'out' ? 'opacity-0' : 'opacity-75'}`} data-testid="touchpad-hints">
      {['padhint_1', 'padhint_2'].map((k) => (
        <div key={k} className="text-sm font-semibold text-white/90 bg-black/45 rounded-lg px-3 py-1 text-center">{t(k, lang)}</div>
      ))}
    </div>
  );
};
