import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { t } from '../utils/i18n';
import { InstallButton, UpdateBanner } from './PwaControls';

/** The game's picture (also public/splash.webp: the page shows it while the code downloads). */
const SPLASH = new URL('../assets/brand/splash.webp', import.meta.url).href;

/** 3-second startup screen (skippable): the loading picture and its progress bar. */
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
      {/* the loading screen: the game's picture, the progress under it */}
      {/* install / new version (the clicks here do not skip the screen) */}
      <div className="absolute z-20 flex flex-wrap justify-end gap-2" style={{ top: 'max(0.75rem, env(safe-area-inset-top))', right: 'max(0.75rem, env(safe-area-inset-right))' }}>
        <UpdateBanner lang={l} />
        <InstallButton lang={l} />
      </div>
      <img src={SPLASH} alt="" className="absolute inset-0 w-full h-full object-contain select-none" draggable={false} data-testid="intro-splash" />
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center pb-[max(1.5rem,env(safe-area-inset-bottom))] px-6 bg-gradient-to-t from-black/80 to-transparent pt-10">
        <div className="w-64 sm:w-80 h-1.5 bg-white/10 rounded-full overflow-hidden mb-3">
          <div className="h-full bg-gradient-to-r from-amber-300 to-amber-500 transition-all duration-100" style={{ width: `${progress}%` }} />
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-amber-100/70 uppercase">
          <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-spin" />
          <span>{t('intro_loading', l)} {progress}%</span>
        </div>
        <span className="mt-3 text-[10px] font-mono text-white/30 tracking-widest uppercase">{t('intro_skip', l)}</span>
      </div>
    </div>
  );
};
