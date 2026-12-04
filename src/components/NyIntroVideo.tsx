// TENZA NEW YEAR 2027 — its cinematic POWER ON film (rendered in Blender:
// scripts/blender/tenza_power_on.py), shown full screen with its sound the
// first time the board is switched on. "Passer" (or Escape / Enter / Space)
// skips it; when it ends the game goes on.
import React, { useEffect, useRef, useState } from 'react';

const FILM = new URL('../assets/video/tenza-ny-power-on.mp4', import.meta.url).href;

export const NyIntroVideo: React.FC<{ lang: string; onDone: () => void }> = ({ lang, onDone }) => {
  const ref = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(false);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    // with its sound (the switch-on key or tap counts as the gesture); muted if the browser refuses
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => finish());
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const skip = lang === 'en' ? 'Skip' : lang === 'es' ? 'Saltar' : lang === 'de' ? 'Überspringen' : lang === 'ja' ? 'スキップ' : 'Passer';
  return (
    <div className="fixed inset-0 z-[200] bg-black flex items-center justify-center" data-testid="ny-intro">
      <video
        ref={ref}
        src={FILM}
        playsInline
        preload="auto"
        onPlaying={() => setShown(true)}
        onEnded={finish}
        onError={finish}
        className={`w-full h-full object-contain transition-opacity duration-500 ${shown ? 'opacity-100' : 'opacity-0'}`}
      />
      <button
        type="button"
        onClick={finish}
        data-testid="ny-intro-skip"
        className="absolute bottom-5 right-5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white/85 text-[12px] font-medium tracking-wide backdrop-blur"
      >
        {skip} ›
      </button>
    </div>
  );
};
