// Tutorial: 10 short steps, riding first (go, speed up, turn, brake, view,
// boost), then the helpers (lane keeping, map and autopilot), then charging
// and the rest. Each step is one sentence, the keys or gestures of the
// controls in use (mouse, keyboard, touch, touchpad) and a goal (« À toi :
// avance de 15 m ») that ticks itself off when the player does it
// (src/systems/tutorialGoals.ts). A panel over the running game: it does not
// pause it. « Passer l’étape » skips a step, « Passer » ends the tutorial.
// Voice commands ("suivant / précédent / passer") with the microphone button:
// what was heard is shown, and why the microphone cannot listen when it can't.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Mic, MicOff, X, Move, Gauge, OctagonAlert, Camera, Zap, BatteryCharging, Map as MapIcon, Trophy, MoveHorizontal, Undo2, Check, Target } from 'lucide-react';
import type { GameState } from '../types';
import { TutorialVoiceCommander, type VoiceCommandEvent, type VoiceState } from '../utils/voiceCommander';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';
import { TUT_STEPS, goalAccelKmh, goalDone, goalProgress, goalStart, hasGoal, type GoalMemory, type TutKey, type TutMode } from '../systems/tutorialGoals';
import { rideTopSpeedKmh } from '../systems/GameRules';
import { speed } from '../utils/units';

const STEPS = TUT_STEPS;
const ICONS: Record<TutKey, typeof Move> = {
  move: Move, accel: Gauge, steer: Undo2, brake: OctagonAlert, camera: Camera, boost: Zap,
  assist: MoveHorizontal, autopilot: MapIcon, charge: BatteryCharging, more: Trophy,
};

export const TutorialModal: React.FC<{ gameState: GameState; mode: TutMode; onClose: () => void }> = ({ gameState, mode, onClose }) => {
  const lang = gameState.language || 'fr';
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  stepRef.current = step;
  const [voice, setVoice] = useState<{ state: VoiceState; heard: string }>({ state: 'off', heard: '' });
  const mic = voice.state === 'listening';
  const cmdRef = useRef<TutorialVoiceCommander | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const next = () => {
    audioEngine.playChime();
    if (stepRef.current >= STEPS.length - 1) onCloseRef.current();
    else setStep((s) => s + 1);
  };
  const prev = () => setStep((s) => Math.max(0, s - 1));

  // The step's goal, checked against the running game; done = a tick, then the next step
  const mem = useRef<GoalMemory>(goalStart(gameState));
  const [done, setDone] = useState(false);
  useEffect(() => {
    mem.current = goalStart(gameState);
    setDone(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);
  const key = STEPS[step];
  const top = rideTopSpeedKmh(gameState);
  const goal = hasGoal(key);
  const progress = goal ? goalProgress(key, gameState, mem.current, top) : 0;
  useEffect(() => {
    if (!goal || done || !goalDone(key, gameState, mem.current, top)) return;
    setDone(true);
    audioEngine.playPurchaseSuccess();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState, goal, done, key]);
  // (on its own: the game's updates, several a second, must not restart the wait)
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(next, 1400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, step]);

  useEffect(() => () => cmdRef.current?.stop(), []);

  // Started right in the click: the browser then asks for the microphone
  const toggleMic = () => {
    if (mic || voice.state === 'starting') {
      cmdRef.current?.stop();
      return;
    }
    if (!cmdRef.current) {
      const c = new TutorialVoiceCommander(lang);
      c.onCommand((e: VoiceCommandEvent) => {
        audioEngine.playVoiceCommandSuccess();
        if (e.action === 'NEXT') next();
        else if (e.action === 'PREVIOUS') prev();
        else if (e.action === 'SKIP') onCloseRef.current();
      });
      c.onState((state, heard) => setVoice({ state, heard }));
      cmdRef.current = c;
    }
    cmdRef.current.setLanguage(lang);
    cmdRef.current.start();
  };

  const Icon = ICONS[key];
  const how = t(`tut_how_${key}_${mode}`, lang).split('|');
  const goalText = t(`tut_goal_${key}`, lang, { v: speed(goalAccelKmh(top)) });
  const last = step === STEPS.length - 1;
  return (
    <>
    {/* phones: a thin strip under the driving aids, the rider and the thumbs' zones stay free */}
    <div className="hidden short:block fixed z-[70] left-1/2 -translate-x-1/2 top-[3.6rem] w-[min(27rem,calc(100vw-20rem))] min-w-[20rem] pointer-events-none" role="dialog" aria-label={t('tutorial', lang)} data-testid="tutorial-strip">
      <div className={`pointer-events-auto rounded-xl border bg-[#070910]/85 px-2 py-1.5 ${done ? 'border-emerald-400/60' : 'border-cyan-400/40'}`}>
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 shrink-0 text-cyan-300" />
          <p className={`flex-1 min-w-0 text-xs font-bold leading-tight ${done ? 'text-emerald-200' : 'text-white'}`}>
            {step + 1}/{STEPS.length} · {t(`tut_${key}_title`, lang)}{goal && <span className="font-semibold text-amber-200"> — {done ? t('tut_goal_done', lang) : goalText}</span>}
          </p>
          <button onClick={next} aria-label={t(last ? 'tutorial_play' : goal && !done ? 'tut_goal_skip' : 'next', lang)}
            className={`touch-target h-8 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 ${goal && !done ? 'bg-white/10 text-white/80' : 'bg-cyan-400 text-black'}`}>
            {last ? t('tutorial_play', lang) : <ArrowRight className="w-4 h-4" />}
          </button>
          <button onClick={onClose} aria-label={t('skip', lang)} className="touch-target h-8 w-8 rounded-lg bg-white/10 text-white/70 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        {!goal && <p className="text-[11px] text-white/75 leading-snug mt-0.5">{t(`tut_${key}_text`, lang)}</p>}
        {!done && <div className="flex flex-wrap gap-1 mt-1">{how.map((k) => <kbd key={k} className="px-1.5 py-0.5 rounded bg-white/15 font-sans font-semibold text-[11px] text-white">{k}</kbd>)}</div>}
        {goal && !done && progress > 0 && <div className="mt-1 h-0.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-amber-300 transition-all" style={{ width: `${progress * 100}%` }} /></div>}
      </div>
    </div>
    {/* (no backdrop: the game runs behind and gets the clicks; only the panel takes them;
        on the left, under the minimap: the speedometer and the road stay in sight) */}
    <div className="fixed z-[70] left-3 top-[14rem] w-[min(23rem,calc(100vw-1.5rem))] pointer-events-none short:hidden"
      style={{ marginLeft: 'env(safe-area-inset-left)' }} role="dialog" aria-label={t('tutorial', lang)} data-testid="tutorial-coach">
      <div className="pointer-events-auto bg-[#070910]/92 backdrop-blur-md border border-cyan-400/30 rounded-2xl overflow-hidden shadow-[0_0_40px_rgba(6,182,212,0.2)] max-h-[calc(100dvh-15rem)] flex flex-col">
        <div className="shrink-0 flex items-center justify-between px-4 py-2 border-b border-white/10">
          <span className="text-[11px] font-mono text-cyan-300/80 tracking-widest">{t('tutorial', lang).toUpperCase()} · {step + 1}/{STEPS.length}</span>
          <div className="flex gap-2">
            <button onClick={toggleMic} title={t(mic ? 'tutorial_voice_disable' : 'tutorial_voice_enable', lang)} aria-label={t(mic ? 'tutorial_voice_disable' : 'tutorial_voice_enable', lang)} aria-pressed={mic}
              className={`h-7 px-2 rounded-lg flex items-center gap-1 border text-xs ${mic ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 text-white/60 hover:text-white'}`}>
              {mic ? <Mic className="w-4 h-4 animate-pulse" /> : <MicOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{t('tut_voice_btn', lang)}</span>
            </button>
            <button onClick={onClose} className="px-3 h-7 rounded-lg bg-white/5 border border-white/10 text-white/60 hover:text-white text-xs flex items-center gap-1">
              {t('skip', lang)} <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="shrink-0 h-1 bg-white/5">
          <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all" style={{ width: `${((step + (done ? 1 : 0)) / STEPS.length) * 100}%` }} />
        </div>
        <div className="px-4 pt-3 pb-1 flex-1 min-h-0 overflow-y-auto">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-cyan-400/10 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-white">{t(`tut_${key}_title`, lang)}</h2>
              <p className="text-xs text-white/70 mt-1 leading-relaxed">{t(`tut_${key}_text`, lang)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2" data-testid="tutorial-how">
            {how.map((k) => (
              <kbd key={k} className="px-2 py-1 rounded-md bg-white/10 border border-white/15 font-sans font-semibold text-xs text-white">{k}</kbd>
            ))}
          </div>
          {voice.state !== 'off' && (
            <div className={`mt-3 rounded-lg border px-3 py-2 text-xs ${mic ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200' : 'border-amber-400/50 bg-amber-500/10 text-amber-100'}`} role="status">
              <p>{mic ? t('tutorial_voice_active', lang) : t(`tut_voice_${voice.state}`, lang)}</p>
              {voice.state === 'starting' && <p className="mt-1 text-white/60">{t('tut_voice_allow', lang)}</p>}
              {mic && voice.heard && <p className="mt-1 text-white/70">{t('tut_voice_heard', lang, { text: voice.heard })}</p>}
            </div>
          )}
        </div>
        {goal && <div className="shrink-0 px-4 pt-2">
            <div className={`rounded-xl border px-3 py-2 ${done ? 'border-emerald-400/60 bg-emerald-500/15' : 'border-amber-300/40 bg-amber-400/10'}`} data-testid="tutorial-goal" data-done={done}>
              <div className="flex items-center gap-2 text-xs font-bold">
                {done ? <Check className="w-4 h-4 text-emerald-300" /> : <Target className="w-4 h-4 text-amber-300" />}
                <span className={done ? 'text-emerald-100' : 'text-amber-50'}>{done ? t('tut_goal_done', lang) : `${t('tut_goal_your_turn', lang)} ${goalText}`}</span>
              </div>
              {!done && progress > 0 && (
                <div className="mt-1.5 h-1 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-amber-300 transition-all" style={{ width: `${progress * 100}%` }} /></div>
              )}
            </div>
        </div>}
        <div className="shrink-0 flex items-center justify-between px-4 py-2 border-t border-white/10">
          <button onClick={prev} disabled={step === 0} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-white/70 disabled:opacity-30 flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> {t('previous', lang)}
          </button>

          <button onClick={next} className={`px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap flex items-center gap-1 ${goal && !done ? 'bg-white/10 text-white/80 border border-white/15' : 'bg-cyan-400 text-black'}`}>
            {last ? t('tutorial_play', lang) : goal && !done ? t('tut_goal_skip', lang) : t('next', lang)} <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
    </>
  );
};
