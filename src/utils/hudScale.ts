// How big the on-screen buttons of a phone or a tablet are drawn: they follow
// the size of the screen (a small phone in landscape, a big tablet), between
// 0.62 and 1.25 of the size designed for a 900 × 430 screen.
import { useEffect, useState } from 'react';

export function hudScaleFor(width: number, height: number): number {
  return Math.max(0.62, Math.min(1.25, Math.min(width / 900, height / 430)));
}

export function useHudScale(): number {
  const read = () => (typeof window === 'undefined' ? 1 : hudScaleFor(window.innerWidth, window.innerHeight));
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const on = () => setScale(read());
    on();
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return scale;
}
