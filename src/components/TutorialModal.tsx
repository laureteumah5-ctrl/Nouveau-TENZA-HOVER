// Tutorial: 12 short steps (riding with the mouse, acceleration, braking,
// regenerative braking, camera, boost, charging, driving aids, GPS and
// autopilot, shop and insurance, multiplayer, challenges and customisation).
// Skippable at any time.
// Voice commands ("suivant / précédent / passer") with the microphone button:
// what was heard is shown, and why the microphone cannot listen when it can't.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Mic, MicOff, X, Move, Gauge, OctagonAlert, Camera, Zap, BatteryCharging, ShoppingBag, Map as MapIcon, Trophy, Recycle, MoveHorizontal, Users } from 'lucide-react';
import type { GameState } from '../types';
import { TutorialVoiceCommander, type VoiceCommandEvent, type VoiceState } from '../utils/voiceCommander';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';

const STEPS = [
  { key: 'move', icon: Move, keys: ['🖱 molette', 'clic G / D', ';'] },
  { key: 'accel', icon: Gauge, keys: ['molette ↑', 'clic molette ×2', 'V', 'R', '+ / −'] },
  { key: 'brake', icon: OctagonAlert, keys: ['molette ↓', 'clic molette ×3', 'clic molette ×1'] },
  { key: 'regen', icon: Recycle, keys: ['Q', 'clic molette ×1 / ×2'] },
  { key: 'camera', icon: Camera, keys: ['🖱', 'I / O', 'C', 'B'] },
  { key: 'boost', icon: Zap, keys: ['MAJ', 'ESPACE'] },
  { key: 'charge', icon: BatteryCharging, keys: ['F', 'E'] },
  { key: 'assist', icon: MoveHorizontal, keys: ['J', 'Z / X', 'A / D', '↓ / ↑'] },
  { key: 'autopilot', icon: MapIcon, keys: ['M', 'P ×2', 'N', 'Z / X'] },
  { key: 'shop', icon: ShoppingBag, keys: ['🛍', '🛡'] },
  { key: 'multiplayer', icon: Users, keys: ['T / Entrée', 'Échap', '👥'] },
  { key: 'challenges', icon: Trophy, keys: ['🏆', '🎨', 'K'] },
];

export const TutorialModal: React.FC<{ gameState: GameState; onClose: () => void }> = ({ gameState, onClose }) => {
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

  const s = STEPS[step];
  const Icon = s.icon;
  return (
    <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-md flex items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-xl bg-[#070910] border border-cyan-400/30 rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(6,182,212,0.2)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
          <span className="text-[11px] font-mono text-cyan-300/80 tracking-widest">{t('tutorial', lang).toUpperCase()} · {step + 1}/{STEPS.length}</span>
          <div className="flex gap-2">
            <button onClick={toggleMic} title={t(mic ? 'tutorial_voice_disable' : 'tutorial_voice_enable', lang)} aria-label={t(mic ? 'tutorial_voice_disable' : 'tutorial_voice_enable', lang)} aria-pressed={mic}
              className={`h-8 px-2 rounded-lg flex items-center gap-1 border text-xs ${mic ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200' : 'bg-white/5 border-white/10 text-white/60 hover:text-white'}`}>
              {mic ? <Mic className="w-4 h-4 animate-pulse" /> : <MicOff className="w-4 h-4" />}
              <span className="hidden sm:inline">{t('tut_voice_btn', lang)}</span>
            </button>
            <button onClick={onClose} className="px-3 h-8 rounded-lg bg-white/5 border border-white/10 text-white/60 hover:text-white text-xs flex items-center gap-1">
              {t('skip', lang)} <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="h-1 bg-white/5">
          <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
        <div className="p-6">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 shrink-0 rounded-2xl bg-cyan-400/10 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <Icon className="w-7 h-7" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white">{t(`tut_${s.key}_title`, lang)}</h2>
              <p className="text-sm text-white/70 mt-2 leading-relaxed">{t(`tut_${s.key}_text`, lang)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-5">
            {s.keys.map((k) => (
              <kbd key={k} className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 font-mono text-sm text-white">{k}</kbd>
            ))}
          </div>
          {voice.state !== 'off' && (
            <div className={`mt-4 rounded-lg border px-3 py-2 text-xs ${mic ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200' : 'border-amber-400/50 bg-amber-500/10 text-amber-100'}`} role="status">
              <p>{mic ? t('tutorial_voice_active', lang) : t(`tut_voice_${voice.state}`, lang)}</p>
              {voice.state === 'starting' && <p className="mt-1 text-white/60">{t('tut_voice_allow', lang)}</p>}
              {mic && voice.heard && <p className="mt-1 text-white/70">{t('tut_voice_heard', lang, { text: voice.heard })}</p>}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between px-6 pb-6">
          <button onClick={prev} disabled={step === 0} className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white/70 disabled:opacity-30 flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> {t('previous', lang)}
          </button>
          <div className="flex gap-1">
            {STEPS.map((_, i) => (
              <button key={i} onClick={() => setStep(i)} className={`w-2 h-2 rounded-full ${i === step ? 'bg-cyan-400' : 'bg-white/20'}`} />
            ))}
          </div>
          <button onClick={next} className="px-5 py-2 rounded-xl bg-cyan-400 text-black text-sm font-bold flex items-center gap-1">
            {step === STEPS.length - 1 ? t('tutorial_play', lang) : t('next', lang)} <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
