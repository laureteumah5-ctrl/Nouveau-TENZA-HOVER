// A wallpaper on the phone's screen (home or lock screen, and the previews):
// the chosen background, its blur and its darkening. The imported image is
// read from this device's storage (never from the save); when it is missing
// (another device) the default wallpaper shows, without an error.
import React, { useEffect, useState } from 'react';
import type { WallpaperChoice } from '../../types';
import { wallpaperStorageKey } from '../../systems/Phone';
import { wallpaperBackground } from './wallpapers';

/** Sent when the imported image changes (Settings › Wallpaper). */
export const WALLPAPER_EVENT = 'tenza-wallpaper';

export function readCustomWallpaper(user: string | null | undefined): string | null {
  try {
    const v = localStorage.getItem(wallpaperStorageKey(user));
    return v && v.startsWith('data:image/') ? v : null;
  } catch {
    return null;
  }
}

/** The image imported on this device for this account (null when there is none). */
export function useCustomWallpaper(user: string | null | undefined): string | null {
  const [img, setImg] = useState(() => readCustomWallpaper(user));
  useEffect(() => {
    setImg(readCustomWallpaper(user));
    const on = () => setImg(readCustomWallpaper(user));
    window.addEventListener(WALLPAPER_EVENT, on);
    window.addEventListener('storage', on);
    return () => {
      window.removeEventListener(WALLPAPER_EVENT, on);
      window.removeEventListener('storage', on);
    };
  }, [user]);
  return img;
}

export const Wallpaper: React.FC<{
  choice: WallpaperChoice;
  led: string;
  custom: string | null;
  blur: number;
  dim: number;
  animate: boolean;
  className?: string;
}> = ({ choice, led, custom, blur, dim, animate, className = '' }) => {
  const bg = wallpaperBackground(choice, led, custom);
  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`} aria-hidden>
      {/* (the blur on its own layer: the moving wallpapers animate their filter) */}
      <div className="absolute -inset-6" style={{ filter: blur > 0 ? `blur(${blur}px)` : undefined }}>
        <div className={`absolute inset-0 ${animate && bg.animated ? bg.animated : ''}`} style={{ background: bg.background }} />
      </div>
      {dim > 0 && <div className="absolute inset-0 bg-black" style={{ opacity: dim / 100 }} />}
    </div>
  );
};
