// Settings › Wallpaper: the player picks it. The gallery of the game's
// wallpapers (two move), "my board's colour" (follows the board and its LED
// colour), a plain colour, or an imported image (from the computer, or the
// phone's gallery / camera), framed to the phone's shape (drag, pinch or
// wheel) and kept on this device only (localStorage, at most 720 × 1480,
// JPEG). Home screen, lock screen or both; blur and darkening; a live preview
// on a small phone before it is applied.
import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Palette, Sparkles } from 'lucide-react';
import type { WallpaperChoice } from '../../../types';
import { getHoverboard } from '../../../data/hoverboards';
import { t } from '../../../utils/i18n';
import { wallpaperCrop, wallpaperStorageKey, PHONE_H, PHONE_W } from '../../../systems/Phone';
import { usePhoneCtx } from '../PhoneContext';
import { Wallpaper, WALLPAPER_EVENT, useCustomWallpaper } from '../Wallpaper';
import { WALLPAPER_PRESETS, wallpaperBackground } from '../wallpapers';
import { Btn, Screen, Section, Slider } from '../ui';

/** Largest saved image (bytes): beyond it, a lower JPEG quality, then a smaller size. */
const MAX_BYTES = 350 * 1024;

/** The framed image, as a JPEG data URL of at most MAX_BYTES (null when it cannot be read). */
function renderCrop(img: HTMLImageElement, zoom: number, cx: number, cy: number): string | null {
  const c = wallpaperCrop(img.naturalWidth, img.naturalHeight, zoom, cx, cy);
  let w = c.outW, h = c.outH;
  for (let shrink = 0; shrink < 4; shrink++) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, w, h);
    for (const q of [0.8, 0.7, 0.6, 0.5]) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length * 0.75 <= MAX_BYTES) return url;
    }
    w = Math.round(w * 0.8);
    h = Math.round(h * 0.8);
  }
  return null;
}

/** Framing an imported image: drag to move, pinch or wheel to zoom. */
const Cropper: React.FC<{ src: string; onDone: (url: string) => void; onCancel: () => void; onError: (key: string) => void }> = ({ src, onDone, onCancel, onError }) => {
  const ctx = usePhoneCtx();
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [cx, setCx] = useState(0.5);
  const [cy, setCy] = useState(0.5);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.onerror = () => onError('wp_read_error');
    i.src = src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  const VW = 168, VH = Math.round((VW * PHONE_H) / PHONE_W);
  if (!img) return <div className="p-6 text-center text-white/60 text-[12px]">…</div>;
  const c = wallpaperCrop(img.naturalWidth, img.naturalHeight, zoom, cx, cy);
  const scale = VW / c.sw;
  const move = (dx: number, dy: number) => {
    setCx((v) => Math.max(0, Math.min(1, v - dx / scale / img.naturalWidth)));
    setCy((v) => Math.max(0, Math.min(1, v - dy / scale / img.naturalHeight)));
  };
  return (
    <div className="p-3 flex flex-col items-center gap-3" data-testid="wp-cropper">
      <div className="relative overflow-hidden rounded-[22px] border-2 border-white/30 touch-none cursor-grab select-none" style={{ width: VW, height: VH }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size >= 2) {
            const [a, b] = [...pointers.current.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch.current) setZoom((z) => Math.max(1, Math.min(4, z * (d / pinch.current!))));
            pinch.current = d;
          } else move(e.clientX - prev.x, e.clientY - prev.y);
        }}
        onPointerUp={(e) => { pointers.current.delete(e.pointerId); pinch.current = null; }}
        onPointerCancel={(e) => { pointers.current.delete(e.pointerId); pinch.current = null; }}
        onWheel={(e) => setZoom((z) => Math.max(1, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))))}>
        <img src={src} alt="" draggable={false} className="absolute max-w-none pointer-events-none"
          style={{ width: img.naturalWidth * scale, height: img.naturalHeight * scale, left: -c.sx * scale, top: -c.sy * scale }} />
      </div>
      <p className="text-[11px] text-white/55 text-center">{t('wp_crop_hint', ctx.lang)}</p>
      <div className="w-full flex gap-2">
        <Btn variant="ghost" className="flex-1" onClick={onCancel}>{t('tz_cancel', ctx.lang)}</Btn>
        <Btn className="flex-1" testId="wp-crop-ok" onClick={() => {
          const url = renderCrop(img, zoom, cx, cy);
          if (url) onDone(url);
          else onError('wp_read_error');
        }}>{t('wp_apply', ctx.lang)}</Btn>
      </div>
    </div>
  );
};

export const WallpaperScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { lang, settings, gs } = ctx;
  const led = gs.customization?.customLedColor || getHoverboard(gs.equippedHoverboardId).ledColor || '#22d3ee';
  const custom = useCustomWallpaper(gs.currentUserAccount);
  const [target, setTarget] = useState<'home' | 'lock' | 'both'>('both');
  const [draft, setDraft] = useState<WallpaperChoice>(settings.wallpaperHome);
  const [blur, setBlur] = useState(settings.blur);
  const [dim, setDim] = useState(settings.dim);
  const [color, setColor] = useState(settings.wallpaperHome.kind === 'color' && settings.wallpaperHome.color ? settings.wallpaperHome.color : '#1e3a8a');
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // The image imported but not kept yet (shown in the preview until applied)
  const [pending, setPending] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const missing = (settings.wallpaperHome.kind === 'custom' || settings.wallpaperLock.kind === 'custom') && !custom;

  const apply = () => {
    if (draft.kind === 'custom' && pending) {
      try {
        localStorage.setItem(wallpaperStorageKey(gs.currentUserAccount), pending);
        window.dispatchEvent(new Event(WALLPAPER_EVENT));
      } catch {
        setMsg(t('wp_quota', lang));
        return;
      }
      setPending(null);
    }
    ctx.setPhone({
      ...(target !== 'lock' ? { wallpaperHome: draft } : {}),
      ...(target !== 'home' ? { wallpaperLock: draft } : {}),
      blur,
      dim,
    });
    setMsg(t('wp_saved', lang));
  };

  const pick = (choice: WallpaperChoice) => {
    setDraft(choice);
    setMsg(null);
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setCropSrc(typeof r.result === 'string' ? r.result : null);
    r.onerror = () => setMsg(t('wp_read_error', lang));
    r.readAsDataURL(f);
  };

  if (cropSrc) {
    return (
      <Screen title={t('wp_import', lang)} onBack={() => setCropSrc(null)} backLabel={t('phone_back', lang)}>
        <Cropper src={cropSrc} onCancel={() => setCropSrc(null)} onError={(k) => { setCropSrc(null); setMsg(t(k, lang)); }}
          onDone={(url) => { setPending(url); setDraft({ kind: 'custom' }); setCropSrc(null); setMsg(null); }} />
      </Screen>
    );
  }

  const previewImage = draft.kind === 'custom' ? pending ?? custom : custom;
  const tileBg = (choice: WallpaperChoice) => wallpaperBackground(choice, led, null).background;
  const same = (a: WallpaperChoice, b: WallpaperChoice) => a.kind === b.kind && (a.id ?? '') === (b.id ?? '') && (a.kind !== 'color' || a.color === b.color);

  return (
    <Screen title={t('set_wallpaper', lang)} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 flex gap-3 items-start" data-testid="wp-screen">
        {/* Live preview on a small phone */}
        <div className="relative shrink-0 w-[104px] h-[214px] rounded-[18px] border-[3px] border-zinc-700 overflow-hidden bg-black" data-testid="wp-preview">
          <Wallpaper choice={draft} led={led} custom={previewImage} blur={blur / 2} dim={dim} animate={!ctx.lowPerf} />
          <div className="absolute inset-x-2 top-6 grid grid-cols-4 gap-1.5">
            {Array.from({ length: 12 }, (_, i) => <span key={i} className="aspect-square rounded-[5px] bg-white/25 border border-white/20" />)}
          </div>
          <div className="absolute inset-x-2 bottom-2 h-6 rounded-lg bg-white/20" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-white/55">{t('wp_target', lang)}</div>
          {/* (stacked: three words side by side do not fit the phone's width) */}
          <div className="flex flex-col gap-1" role="radiogroup" data-testid="wp-target">
            {(['both', 'home', 'lock'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={target === k} onClick={() => setTarget(k)} data-testid={`wp-target-${k}`}
                className={`w-full min-h-9 px-2 rounded-lg text-[12px] font-bold text-left truncate ${target === k ? 'bg-cyan-400 text-slate-950' : 'bg-white/10 text-white/80'}`}>
                {t(k === 'both' ? 'wp_both' : k === 'home' ? 'wp_home' : 'wp_lock', lang)}
              </button>
            ))}
          </div>
          <Btn className="w-full" onClick={apply} testId="wp-apply"><Check className="w-4 h-4" />{t('wp_apply', lang)}</Btn>
          {msg && <p className="text-[11px] text-emerald-200" role="status">{msg}</p>}
          {missing && !msg && <p className="text-[11px] text-amber-200">{t('wp_missing', lang)}</p>}
        </div>
      </div>
      <Section>
        <div className="divide-y-0 bg-transparent">
          <Slider label={t('wp_blur', lang)} value={blur} min={0} max={20} step={1} onChange={setBlur} fmt={(v) => `${v} px`} testId="wp-blur" />
          <Slider label={t('wp_dim', lang)} value={dim} min={0} max={60} step={5} onChange={setDim} fmt={(v) => `${v} %`} testId="wp-dim" />
        </div>
      </Section>
      <Section title={t('wp_gallery', lang)}>
        <div className="p-2 grid grid-cols-3 @min-[520px]:grid-cols-5 gap-2" data-testid="wp-gallery">
          {WALLPAPER_PRESETS.map((p) => {
            const choice: WallpaperChoice = { kind: 'preset', id: p.id };
            const on = same(draft, choice);
            return (
              <button key={p.id} onClick={() => pick(choice)} data-testid={`wp-${p.id}`} aria-pressed={on}
                className={`relative aspect-[9/16] rounded-xl overflow-hidden border-2 ${on ? 'border-cyan-300' : 'border-white/10'}`}>
                <span className={`absolute inset-0 ${p.animated && !ctx.lowPerf ? p.animated : ''}`} style={{ background: tileBg(choice) }} />
                <span className="absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/55 text-[9.5px] text-white truncate">
                  {t(`wp_${p.id}`, lang)}{p.animated ? ` · ${t('wp_animated', lang)}` : ''}
                </span>
                {on && <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-cyan-400 text-slate-950 flex items-center justify-center"><Check className="w-3.5 h-3.5" /></span>}
              </button>
            );
          })}
        </div>
      </Section>
      <Section>
        <button onClick={() => pick({ kind: 'board' })} data-testid="wp-board" className="w-full min-h-14 px-3 py-2 flex items-center gap-3 text-left">
          <span className="shrink-0 w-10 h-14 rounded-lg border border-white/20" style={{ background: tileBg({ kind: 'board' }) }} />
          <span className="flex-1 min-w-0"><span className="block text-[13px] font-semibold text-white">{t('wp_board', lang)}</span><span className="block text-[11px] text-white/50">{t('wp_board_desc', lang)}</span></span>
          {draft.kind === 'board' ? <Check className="w-4 h-4 text-cyan-300" /> : <Sparkles className="w-4 h-4 text-white/40" />}
        </button>
        <label className="w-full min-h-14 px-3 py-2 flex items-center gap-3 cursor-pointer">
          <span className="relative shrink-0 w-10 h-14 rounded-lg border border-white/20 overflow-hidden" style={{ background: color }}>
            <input type="color" value={color} data-testid="wp-color" aria-label={t('wp_color', lang)}
              onChange={(e) => { setColor(e.target.value); pick({ kind: 'color', color: e.target.value }); }}
              className="absolute inset-0 opacity-0 cursor-pointer" />
          </span>
          <span className="flex-1 min-w-0 text-[13px] font-semibold text-white">{t('wp_color', lang)}</span>
          {draft.kind === 'color' ? <Check className="w-4 h-4 text-cyan-300" /> : <Palette className="w-4 h-4 text-white/40" />}
        </label>
        <button onClick={() => file.current?.click()} data-testid="wp-import" className="w-full min-h-14 px-3 py-2 flex items-center gap-3 text-left">
          <span className="shrink-0 w-10 h-14 rounded-lg border border-white/20 bg-white/10 flex items-center justify-center overflow-hidden"
            style={previewImage ? { background: `url("${previewImage}") center / cover` } : undefined}>
            {!previewImage && <ImagePlus className="w-4 h-4 text-white/70" />}
          </span>
          <span className="flex-1 min-w-0"><span className="block text-[13px] font-semibold text-white">{t('wp_import', lang)}</span><span className="block text-[11px] text-white/50">{t('wp_import_desc', lang)}</span></span>
          {draft.kind === 'custom' && <Check className="w-4 h-4 text-cyan-300" />}
        </button>
        <input ref={file} type="file" accept="image/*" className="hidden" data-testid="wp-file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </Section>
      <div className="h-4" />
    </Screen>
  );
};
