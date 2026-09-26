// Menu music bar (start-up screens and pause menu): track title, timeline,
// previous / mute / next, over a kaleidoscope background that changes like a
// slideshow (a new pattern every few seconds, cross-faded).
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { Music, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { menuMusic } from '../utils/menuMusic';
import { t } from '../utils/i18n';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Random neon tile mirrored into a kaleidoscope. */
function makeTile(seed: number): HTMLCanvasElement {
  let x = seed * 9301 + 49297;
  const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const hue = rnd() * 360;
  const bg = g.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, `hsl(${hue}, 70%, 10%)`);
  bg.addColorStop(1, `hsl(${(hue + 60) % 360}, 80%, 18%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) {
    const h = (hue + rnd() * 140 - 20 + 360) % 360;
    g.fillStyle = `hsla(${h}, 95%, ${45 + rnd() * 25}%, ${0.25 + rnd() * 0.45})`;
    g.strokeStyle = `hsla(${(h + 180) % 360}, 95%, 65%, 0.5)`;
    g.lineWidth = 1 + rnd() * 3;
    const px = rnd() * 256, py = rnd() * 256, r = 8 + rnd() * 46;
    g.beginPath();
    const kind = Math.floor(rnd() * 3);
    if (kind === 0) g.arc(px, py, r, 0, Math.PI * 2);
    else {
      const n = kind === 1 ? 3 : 6;
      const a0 = rnd() * Math.PI;
      for (let k = 0; k <= n; k++) {
        const a = a0 + (k / n) * Math.PI * 2;
        const vx = px + Math.cos(a) * r, vy = py + Math.sin(a) * r;
        if (k === 0) g.moveTo(vx, vy);
        else g.lineTo(vx, vy);
      }
    }
    g.fill();
    if (rnd() < 0.5) g.stroke();
  }
  return c;
}

const KaleidoscopeBackground: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const SEG = 12, SLIDE = 7, FADE = 1.6;
    let seed = Math.floor(Math.random() * 1000);
    let prev = makeTile(seed), cur = makeTile(++seed);
    let slideStart = performance.now() / 1000;
    let raf = 0;
    const draw = (tile: HTMLCanvasElement, alpha: number, time: number, w: number, h: number) => {
      const R = Math.hypot(w, h) / 2 + 2;
      const wedge = (Math.PI * 2) / SEG;
      ctx.globalAlpha = alpha;
      for (let i = 0; i < SEG; i++) {
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(i * wedge + time * 0.12);
        if (i % 2) ctx.scale(1, -1);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, 0, wedge + 0.01);
        ctx.closePath();
        ctx.clip();
        const ox = -64 + Math.sin(time * 0.35) * 48, oy = -96 + Math.cos(time * 0.27) * 48;
        ctx.drawImage(tile, ox, oy, R * 1.4, R * 1.4);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };
    const frame = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const now = performance.now() / 1000;
      const time = reduced ? 0 : now;
      let k = now - slideStart;
      if (k > SLIDE) {
        prev = cur;
        cur = makeTile(++seed);
        slideStart = now;
        k = 0;
      }
      const f = Math.min(1, k / FADE);
      draw(prev, 1, time, w, h);
      if (f > 0) draw(cur, f, time, w, h);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full" aria-hidden />;
};

/** `brass`: the pause menu's version, a brass cylinder shown under the panel. */
export const MenuMusicBar: React.FC<{ lang: string; variant?: 'neon' | 'brass' }> = ({ lang, variant = 'neon' }) => {
  const st = useSyncExternalStore((fn) => menuMusic.subscribe(fn), () => menuMusic.getState());
  const progress = st.duration > 0 ? Math.min(1, st.current / st.duration) : 0;
  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    menuMusic.seek((e.clientX - r.left) / r.width);
  };
  if (variant === 'brass') {
    return (
      <div className="sp-cylinder w-[min(560px,calc(100vw-72px))] select-none text-[#f1dfb8]">
        <div className="flex items-center gap-3">
          <Music className="w-6 h-6 text-teal-300 shrink-0 drop-shadow-[0_0_6px_rgba(94,234,212,0.8)]" />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-[0.2em] opacity-80">{t('menu_music', lang)} · {st.index + 1}/{st.count}</div>
            <div className="font-bold truncate text-white">{st.title}</div>
          </div>
          <button onClick={() => menuMusic.previous()} className="sp-round" title={t('menu_music_prev', lang)} aria-label={t('menu_music_prev', lang)}><SkipBack className="w-4 h-4" /></button>
          <button onClick={() => menuMusic.toggleMute()} className="sp-round" title={t(st.muted ? 'menu_music_unmute' : 'menu_music_mute', lang)} aria-label={t(st.muted ? 'menu_music_unmute' : 'menu_music_mute', lang)}>
            {st.muted ? <VolumeX className="w-4 h-4 text-rose-900" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button onClick={() => menuMusic.next()} className="sp-round" title={t('menu_music_next', lang)} aria-label={t('menu_music_next', lang)}><SkipForward className="w-4 h-4" /></button>
        </div>
        <div className="sp-meter mt-2" onClick={seek}><div style={{ width: `${progress * 100}%` }} /></div>
        <div className="flex justify-between text-[10px] font-mono mt-1 opacity-85">
          <span>{fmt(st.current)}</span>
          <span>{st.muted ? t('menu_music_muted', lang) : ''}</span>
          <span>{fmt(st.duration)}</span>
        </div>
      </div>
    );
  }
  const btn = 'w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 border border-white/20 flex items-center justify-center text-white transition';
  return (
    <div className="fixed left-4 bottom-4 z-[100001] w-[min(340px,calc(100vw-32px))] rounded-2xl overflow-hidden border border-white/15 shadow-[0_8px_40px_rgba(0,0,0,0.55)] select-none">
      <KaleidoscopeBackground />
      <div className="relative bg-gradient-to-r from-black/60 via-black/25 to-black/60 p-3 text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 mb-2">
          <Music className="w-4 h-4 text-cyan-300 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[9px] uppercase tracking-[0.2em] text-white/60">{t('menu_music', lang)} · {st.index + 1}/{st.count}</div>
            <div className="text-sm font-bold truncate">{st.title}</div>
          </div>
          <button onClick={() => menuMusic.previous()} className={btn} title={t('menu_music_prev', lang)} aria-label={t('menu_music_prev', lang)}><SkipBack className="w-4 h-4" /></button>
          <button onClick={() => menuMusic.toggleMute()} className={btn} title={t(st.muted ? 'menu_music_unmute' : 'menu_music_mute', lang)} aria-label={t(st.muted ? 'menu_music_unmute' : 'menu_music_mute', lang)}>
            {st.muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button onClick={() => menuMusic.next()} className={btn} title={t('menu_music_next', lang)} aria-label={t('menu_music_next', lang)}><SkipForward className="w-4 h-4" /></button>
        </div>
        <div className="h-1.5 rounded-full bg-white/20 cursor-pointer" onClick={seek}>
          <div className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-fuchsia-400" style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="flex justify-between text-[10px] font-mono text-white/70 mt-1">
          <span>{fmt(st.current)}</span>
          <span>{st.muted ? t('menu_music_muted', lang) : ''}</span>
          <span>{fmt(st.duration)}</span>
        </div>
      </div>
    </div>
  );
};
