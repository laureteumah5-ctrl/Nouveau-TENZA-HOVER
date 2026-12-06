// The other overlays of the TENZA Stores:
// - PresentOverlay: the camera turns round a board (or the studio's
//   turntable): drag (mouse, finger, touchpad) to turn, wheel / pinch to zoom,
//   Escape or E (or the button) to come back;
// - StoreStudioSheet: the customisation studio, compact on the right so the
//   rider's board on the turntable stays in view: a choice is tried on it at
//   once, then bought / applied through the shop's own purchase;
// - TestDriveBanner: the time left of a test ride, and a way to end it.
import { NOEL_ID, NOEL_MOTIFS, noelMotifsOf } from '../../data/noel';
import React, { useEffect, useRef, useState } from 'react';
import { Check, Lock, Palette, ShoppingBag, Timer, Undo2, X } from 'lucide-react';
import type { GameState, HoverboardCustomization } from '../../types';
import { GLOWS, HEADLIGHT_COLORS, HEADLIGHT_LEVELS, LED_COLORS, PATTERNS } from '../../data/customizations';
import { getHoverboard } from '../../data/hoverboards';
import { buyCustomization, isCustomizationUnlocked, priceTtc, type ShopResult } from '../../systems/GameRules';
import { applyShop } from '../../systems/shopApply';
import { t } from '../../utils/i18n';
import { fmtMoney } from '../../utils/units';

/** Escape / E (keyboard) call `back`, before anything else. */
function useBackKeys(back: () => void, withE: boolean) {
  const ref = useRef(back);
  ref.current = back;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || (withE && e.code === 'KeyE')) {
        e.preventDefault();
        e.stopPropagation();
        ref.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [withE]);
}

export const PresentOverlay: React.FC<{ lang: string; onLook: (dx: number, dy: number) => void; onZoom: (f: number) => void; onBack: () => void }> = ({ lang, onLook, onZoom, onBack }) => {
  const l = lang as 'fr';
  useBackKeys(onBack, true);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  return (
    <div
      className="fixed inset-0 z-[44] cursor-grab active:cursor-grabbing touch-none select-none"
      data-testid="store-present"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.current.size === 2) {
          const [a, b] = [...pts.current.values()];
          pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
        }
      }}
      onPointerMove={(e) => {
        const p = pts.current.get(e.pointerId);
        if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX;
        p.y = e.clientY;
        if (pts.current.size >= 2) {
          const [a, b] = [...pts.current.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch.current > 0 && d > 0) onZoom(pinch.current / d);
          pinch.current = d;
          return;
        }
        onLook(dx, dy);
      }}
      onPointerUp={(e) => {
        pts.current.delete(e.pointerId);
        if (pts.current.size < 2) pinch.current = 0;
      }}
      onPointerCancel={(e) => pts.current.delete(e.pointerId)}
      onWheel={(e) => onZoom(e.deltaY > 0 ? 1.08 : 1 / 1.08)}
    >
      <div className="absolute left-1/2 -translate-x-1/2 bottom-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2 pointer-events-none">
        <div className="px-4 py-2 rounded-xl bg-slate-950/80 border border-cyan-300/40 text-[12px] text-white/85 text-center max-w-[92vw]">{t('st_present_hint', l)}</div>
        <button onClick={onBack} onPointerDown={(e) => e.stopPropagation()} className="pointer-events-auto min-h-11 px-5 rounded-xl bg-cyan-400 text-slate-950 font-black text-[13px] flex items-center gap-1.5" data-testid="store-present-back">
          <Undo2 className="w-4 h-4" />{t('st_present_back', l)}
        </button>
      </div>
    </div>
  );
};

type Choice = { key: string; price: number; patch: Partial<HoverboardCustomization>; label: React.ReactNode };

export const StoreStudioSheet: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  compact: boolean;
  /** A choice tried on the board on the turntable (null: as it is). */
  onPreview: (p: Partial<HoverboardCustomization> | null) => void;
  onAll: () => void;
  onClose: () => void;
}> = ({ gameState: s, setGameState, compact, onPreview, onAll, onClose }) => {
  const lang = (s.language || 'fr') as 'fr';
  const [sel, setSel] = useState<Choice | null>(null);
  useBackKeys(onClose, false);
  useEffect(() => () => onPreview(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const cust = s.boardCustomizations?.[s.equippedHoverboardId] || s.customization;
  const pick = (c: Choice) => {
    setSel(c);
    onPreview(c.patch);
  };
  const unlocked = sel ? isCustomizationUnlocked(s, sel.key) : false;
  const ttc = sel ? priceTtc(s, 'customization', sel.price) : 0;
  const commit = () => {
    if (!sel) return;
    const c = sel;
    setGameState((p) => applyShop(p, buyCustomization(p, c.key, c.price, c.patch) as ShopResult));
    setSel(null);
    onPreview(null);
  };
  const chip = (c: Choice, active: boolean) => {
    const own = isCustomizationUnlocked(s, c.key);
    return (
      <button key={c.key} onClick={() => pick(c)} aria-pressed={sel?.key === c.key} data-testid={`studio-${c.key}`}
        className={`min-h-11 px-2 py-1.5 rounded-xl border text-left text-[11px] flex flex-col gap-0.5 ${sel?.key === c.key ? 'bg-cyan-400/20 border-cyan-300' : active ? 'bg-emerald-400/10 border-emerald-300/60' : 'bg-white/[0.05] border-white/10'}`}>
        <span className="text-white truncate">{c.label}</span>
        <span className={`text-[10px] font-mono ${own ? 'text-emerald-300' : 'text-amber-300'}`}>{own ? (active ? '✓' : t('st_studio_owned', lang)) : <><Lock className="inline w-3 h-3" /> {fmtMoney(priceTtc(s, 'customization', c.price))}</>}</span>
      </button>
    );
  };
  const section = (title: string, children: React.ReactNode, cols = 'grid-cols-3') => (
    <section className="space-y-1.5">
      <h3 className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-cyan-200/75">{title}</h3>
      <div className={`grid ${cols} gap-1.5`}>{children}</div>
    </section>
  );
  return (
    <div className={`fixed z-[46] pointer-events-auto bg-slate-950/90 backdrop-blur-xl border border-cyan-300/30 text-white flex flex-col ${compact
      ? 'left-2 right-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] max-h-[45dvh] rounded-2xl'
      : 'right-4 top-24 w-[360px] max-h-[calc(100dvh-8rem)] rounded-3xl'}`} data-testid="store-studio" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <Palette className="w-5 h-5 text-cyan-300" />
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-black">{t('st_studio', lang)}</div>
          <div className="text-[11px] text-white/55 truncate">{getHoverboard(s.equippedHoverboardId).name}</div>
        </div>
        <button onClick={onClose} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center" aria-label={t('st_close', lang)} data-testid="store-studio-close"><X className="w-4 h-4" /></button>
      </div>
      <p className="px-4 text-[11px] text-white/55">{t('st_studio_hint', lang)}</p>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-3">
        {section(t('tz_led', lang), LED_COLORS.map((c) => chip({ key: c.key, price: c.price, patch: { customLedColor: c.color },
          label: <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0" style={{ background: c.color || '#64748b' }} />{c.label.startsWith('custom_') ? t(c.label, lang) : c.label}</span> },
        (cust?.customLedColor ?? null) === c.color)))}
        {section(t('tz_pattern', lang), PATTERNS.map((p) => chip({ key: p.key, price: p.price, patch: { decalPattern: p.id }, label: p.title }, cust?.decalPattern === p.id)), 'grid-cols-2')}
        {s.equippedHoverboardId === NOEL_ID && section(t('tz_noel_motifs', lang), NOEL_MOTIFS.map((m) => (
          <button key={m} onClick={() => setGameState((p) => ({ ...p, noelMotifs: m }))} data-testid={`store-noel-motifs-${m}`}
            className={`min-h-11 rounded-xl px-2 py-1.5 text-left border text-[11.5px] font-bold ${noelMotifsOf(s.noelMotifs) === m ? 'border-cyan-300 bg-cyan-400/15' : 'border-white/10 bg-white/5'}`}>
            {t(`tz_noel_${m}`, lang)}{noelMotifsOf(s.noelMotifs) === m ? ' ✓' : ''}
          </button>
        )))}
        {section(t('tz_glow', lang), GLOWS.map((g) => chip({ key: g.key, price: g.price, patch: { thrusterGlow: g.id }, label: g.title }, cust?.thrusterGlow === g.id)), 'grid-cols-2')}
        {section(t('tz_headlights', lang), HEADLIGHT_LEVELS.map((h) => chip({ key: h.key, price: h.price, patch: { headlightLevel: h.level }, label: t('tz_hl_level', lang, { n: h.level }) }, (cust?.headlightLevel ?? 1) === h.level)))}
        {section(t('tz_hl_color', lang), HEADLIGHT_COLORS.map((c) => chip({ key: c.key, price: c.price, patch: { headlightColor: c.color },
          label: <span className="inline-block w-4 h-4 rounded-full border border-white/30" style={{ background: c.color }} /> }, (cust?.headlightColor ?? '#ffffff') === c.color)), 'grid-cols-4')}
      </div>
      <div className="px-4 pb-4 pt-2 border-t border-white/10 grid grid-cols-2 gap-2">
        <button onClick={onAll} className="min-h-11 rounded-xl bg-white/10 text-[12px] font-bold">{t('st_studio_all', lang)}</button>
        <button onClick={commit} disabled={!sel || (!unlocked && s.money < ttc)} data-testid="store-studio-buy"
          className="min-h-11 rounded-xl bg-amber-400 text-slate-950 text-[12px] font-black flex items-center justify-center gap-1 disabled:opacity-45">
          {sel && unlocked ? <><Check className="w-4 h-4" />{t('st_studio_apply', lang)}</> : <><ShoppingBag className="w-4 h-4" />{sel ? t('st_studio_buy', lang, { price: fmtMoney(ttc) }) : t('st_buy', lang)}</>}
        </button>
      </div>
    </div>
  );
};

export const TestDriveBanner: React.FC<{ gameState: GameState; onEnd: () => void }> = ({ gameState: s, onEnd }) => {
  const td = s.testDrive;
  if (!td) return null;
  const lang = (s.language || 'fr') as 'fr';
  const left = Math.max(0, Math.ceil(td.endsAtSec - (s.totalPlayTimeSec || 0)));
  return (
    <div className="fixed top-[max(7.5rem,env(safe-area-inset-top))] right-3 z-[40] max-w-[min(26rem,calc(100vw-1.5rem))] pointer-events-auto flex items-center gap-3 px-3 py-2 rounded-2xl bg-slate-950/85 border border-amber-300/60 shadow-[0_0_24px_rgba(251,191,36,0.25)]" data-testid="test-drive-banner">
      <Timer className="w-5 h-5 text-amber-300" />
      <div className="leading-tight min-w-0">
        <div className="text-[12px] font-bold text-white">{t('st_test_title', lang, { name: getHoverboard(td.boardId).name })}</div>
        <div className="text-[10.5px] text-white/55">{t('st_test_rules', lang)}</div>
      </div>
      <span className={`text-[22px] font-black tabular-nums whitespace-nowrap ${left <= 10 ? 'text-rose-300 animate-pulse' : 'text-amber-300'}`} data-testid="test-drive-left">{left} s</span>
      <button onClick={onEnd} className="min-h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-[12px] font-bold" data-testid="test-drive-end">{t('st_test_end', lang)}</button>
    </div>
  );
};
