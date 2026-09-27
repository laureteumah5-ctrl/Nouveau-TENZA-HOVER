import React, { useEffect, useState } from 'react';
import { Sparkles, Zap } from 'lucide-react';
import { t } from '../utils/i18n';

/** 3-second cinematic startup screen (skippable), kept from the original. */
export const IntroScreen: React.FC<{ lang: string; onDone: () => void }> = ({ lang, onDone }) => {
  const [progress, setProgress] = useState(0);
  const [fading, setFading] = useState(false);
  const l = lang as 'fr';

  useEffect(() => {
    const iv = setInterval(() => setProgress((p) => Math.min(100, p + 4)), 100);
    const fade = setTimeout(() => setFading(true), 2500);
    const end = setTimeout(onDone, 3000);
    return () => {
      clearInterval(iv);
      clearTimeout(fade);
      clearTimeout(end);
    };
  }, [onDone]);

  return (
    <div
      onClick={() => {
        setFading(true);
        setTimeout(onDone, 300);
      }}
      className={`fixed inset-0 z-[99999] bg-black flex flex-col items-center justify-center cursor-pointer transition-opacity duration-500 ${fading ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(6,182,212,0.18)_0%,_rgba(139,92,246,0.12)_35%,_transparent_70%)]" />
      <div className="relative z-10 flex flex-col items-center text-center px-6">
        <div className="w-20 h-20 mb-6 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_50px_rgba(6,182,212,0.4)]">
          <Zap className="w-10 h-10 text-cyan-300" />
        </div>
        <h1 className="text-5xl sm:text-7xl font-black tracking-tighter uppercase mb-2 bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 bg-clip-text text-transparent">TENZA HOVER</h1>
        <p className="text-xs sm:text-sm font-mono tracking-[0.35em] text-cyan-200/80 uppercase mb-8">{t('intro_tagline', l)}</p>
        <div className="w-64 sm:w-80 h-1.5 bg-white/10 rounded-full overflow-hidden mb-5">
          <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all duration-100" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-white/40 uppercase">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
          <span>{t('intro_loading', l)} {progress}%</span>
        </div>
        <span className="mt-8 text-[10px] font-mono text-white/25 tracking-widest uppercase">{t('intro_skip', l)}</span>
      </div>
    </div>
  );
};
