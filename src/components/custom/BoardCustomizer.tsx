// The « Personnaliser » menu: the player's own board in 3D (workbench.ts), the
// real objects to screw on it (data/boardGear) and, in the second tab, the
// board's colours, patterns, lights and horn (the shop's own tab). Opened from
// the pause menu, the TENZA app and the garage. Mouse, touch and keyboard.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, Hammer, Loader2, Lock, Move, Palette, RotateCcw, RotateCw, Wrench, X } from 'lucide-react';
import type { GameState } from '../../types';
import { GEAR, GEAR_MAX, gearModel, gearOf, type GearFit, type GearFx, type GearId, type PlacedGear } from '../../data/boardGear';
import { getHoverboard } from '../../data/hoverboards';
import { hasTenzaPilot } from '../../game/engine/PilotRide';
import { gearPrice, ownsGear, screwGear, unscrewGear } from '../../systems/Gear';
import { customizationBudget } from '../../systems/Supporter';
import { applyShop } from '../../systems/shopApply';
import type { ShopResult } from '../../systems/GameRules';
import { audioEngine } from '../../utils/audio';
import { useIsTouch } from '../../utils/device';
import { t } from '../../utils/i18n';
import { fmtMoney } from '../../utils/units';
import { Workbench } from './workbench';

/** What a part changes, in words. */
const fxTexts = (fx: GearFx, lang: Parameters<typeof t>[1]) => (Object.entries(fx) as [keyof GearFx, number][]).map(([k, v]) => t(`cz_fx_${k}`, lang, { n: Math.round(v * 100) }));

const LookTab = React.lazy(() => import('../ShopModal').then((m) => ({ default: m.CustomTab })));

type Mode = 'list' | 'aim' | 'in' | 'out';

const BoardCustomizer: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
  /** The Supporter Pack's page (for the items it brings). */
  onSupporter: () => void;
}> = ({ gameState: s, setGameState, onClose, onSupporter }) => {
  const lang = s.language || 'fr';
  const touch = useIsTouch(s.settings?.touchControls);
  const host = useRef<HTMLDivElement>(null);
  const bench = useRef<Workbench | null>(null);
  const [tab, setTab] = useState<'objects' | 'look'>('objects');
  const [mode, setMode] = useState<Mode>('list');
  const [sel, setSel] = useState<GearId | null>(null);
  const [fit, setFit] = useState<GearFit>('over');
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Partial<Record<GearId, string>>>({});
  const board = s.equippedHoverboardId;
  const custom = s.boardCustomizations?.[board] ?? s.customization;
  const testing = Boolean(s.testDrive);
  const on = useMemo(() => gearOf(s), [custom?.gear, board]); // eslint-disable-line react-hooks/exhaustive-deps
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // --- The 3D view (made once; it gets what changes) --------------------------------------
  const lite = s.performanceMode === 'light' || s.performanceMode === 'mobile';
  useEffect(() => {
    if (!host.current) return;
    setReady(false);
    let b: Workbench;
    try {
      b = new Workbench(host.current, board, custom, hasTenzaPilot(s), lite, {
        onAim: (_g, f) => setFit(f),
        onReady: () => setReady(true),
        onThumb: (id, url) => setThumbs((p) => ({ ...p, [id]: url })),
        onDone: () => {
          setNote(modeRef.current === 'out' ? 'cz_done_out' : 'cz_done_in');
          setMode('list');
          setSel(null);
        },
        onLost: () => setLost(true),
      });
    } catch {
      setLost(true);
      return;
    }
    bench.current = b;
    (window as unknown as { __TENZA_WORKBENCH__?: Workbench }).__TENZA_WORKBENCH__ = b; // (tests)
    return () => {
      bench.current = null;
      delete (window as unknown as { __TENZA_WORKBENCH__?: Workbench }).__TENZA_WORKBENCH__;
      b.dispose();
    };
  }, [board, lite]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { bench.current?.setCustom(custom); }, [custom]);
  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), 2600);
    return () => window.clearTimeout(id);
  }, [note]);

  // --- What the player does ----------------------------------------------------------------
  const full = on.length >= GEAR_MAX;
  const pick = (id: GearId) => {
    if (!ready || testing || modeRef.current !== 'list') return;
    if (full && !on.some((g) => g.id === id)) {
      audioEngine.playBuzzer();
      setNote('cz_full');
      return;
    }
    audioEngine.playChime();
    setNote(null);
    setSel(id);
    setMode('aim');
    bench.current?.start(id);
  };
  const cancel = useCallback(() => {
    bench.current?.cancel();
    setMode('list');
    setSel(null);
  }, []);
  const owned = sel !== null && ownsGear(s, sel);
  const price = sel === null || owned ? 0 : gearPrice(s, sel);
  const missing = Math.max(0, price - customizationBudget(s));
  const screw = () => {
    const g = bench.current?.chosen;
    if (!g || missing > 0 || modeRef.current !== 'aim') {
      if (modeRef.current === 'aim') audioEngine.playBuzzer();
      return;
    }
    setMode('in');
    bench.current?.screw(g);
    setGameState((p) => applyShop(p, screwGear(p, g), undefined, price > 0));
  };
  const remove = (g: PlacedGear) => {
    if (!ready || testing || modeRef.current !== 'list') return;
    setNote(null);
    setSel(g.id);
    setMode('out');
    bench.current?.unscrew(g);
    setGameState((p) => unscrewGear(p, g.id));
  };

  // --- Keyboard ----------------------------------------------------------------------------
  const keys = useRef<(e: KeyboardEvent) => boolean>(() => false);
  keys.current = (e) => {
    const b = bench.current, m = modeRef.current;
    if (!b) return false;
    if (m === 'in' || m === 'out') {
      if (e.repeat || !['Enter', 'Space', 'Escape'].includes(e.code)) return false;
      b.skip();
      return true;
    }
    if (e.code === 'KeyV') { b.nextView(); return true; }
    if (m !== 'aim') return false;
    const step = e.shiftKey ? 0.005 : 0.02;
    switch (e.code) {
      case 'ArrowLeft': b.nudge(-step, 0); return true;
      case 'ArrowRight': b.nudge(step, 0); return true;
      case 'ArrowUp': b.nudge(0, step); return true;
      case 'ArrowDown': b.nudge(0, -step); return true;
      case 'KeyR': b.rotate(e.shiftKey ? -1 : 1); return true;
      case 'Escape': cancel(); return true;
      case 'Enter':
        // (on a button reached with Tab: that button)
        if (document.activeElement instanceof HTMLButtonElement) return false;
        if (!e.repeat) screw();
        return true;
      default: return false;
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keys.current(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // --- The page ----------------------------------------------------------------------------
  const ok = fit === 'ok';
  const moving = mode === 'in' || mode === 'out';
  const name = (id: GearId) => t(`gear_${id}`, lang);
  const round = 'w-11 h-11 shrink-0 rounded-xl bg-slate-900/75 border border-white/15 text-white flex items-center justify-center active:scale-95';
  const card = (id: GearId) => {
    const g = on.find((q) => q.id === id), has = ownsGear(s, id), ttc = gearPrice(s, id), can = has || customizationBudget(s) >= ttc;
    return (
      <div key={id} data-testid={`gear-${id}`} className={`relative rounded-2xl border overflow-hidden flex ${g ? 'bg-emerald-400/10 border-emerald-300/50' : 'bg-white/[0.05] border-white/10'}`}>
        <button onClick={() => pick(id)} disabled={!ready || testing} data-testid={`gear-pick-${id}`} aria-label={`${name(id)} : ${t(g ? 'cz_move' : 'cz_put', lang)}`}
          className="flex-1 min-w-0 min-h-[76px] short:min-h-[64px] flex items-center gap-2 p-1.5 text-left hover:bg-white/[0.05] disabled:opacity-60">
          <span className="w-16 h-16 short:w-13 short:h-13 shrink-0 rounded-xl bg-[radial-gradient(circle_at_50%_35%,rgba(125,211,252,0.28),rgba(15,23,42,0.5))] flex items-center justify-center">
            {thumbs[id] ? <img src={thumbs[id]} alt="" className="w-full h-full" /> : <Wrench className="w-5 h-5 text-white/25" />}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-bold text-white leading-tight">{name(id)}</span>
            <span className="block text-[11px] text-white/60 leading-snug short:hidden">{t(`gear_${id}_d`, lang)}</span>
            {gearModel(id).fx && <span className="mt-0.5 flex flex-wrap gap-1" data-testid={`gear-fx-${id}`}>{fxTexts(gearModel(id).fx!, lang).map((x) => <span key={x} className="text-[10.5px] font-bold px-1.5 py-px rounded bg-cyan-400/15 text-cyan-200">{x}</span>)}</span>}
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px]">
              <span className={`font-mono font-bold ${g || has ? 'text-emerald-300' : can ? 'text-amber-300' : 'text-rose-300'}`}>
                {g ? <><Check className="inline w-3 h-3" /> {t('cz_on', lang)}</> : has ? t('cz_owned', lang) : <><Lock className="inline w-3 h-3" /> {fmtMoney(ttc)}</>}
              </span>
              <span className="text-white/40">{t(`cz_on_${gearModel(id).on}`, lang)}</span>
            </span>
          </span>
          {g && <Move className="w-4 h-4 shrink-0 text-white/50" aria-hidden />}
        </button>
        {g && (
          <button onClick={() => remove(g)} disabled={!ready || testing} data-testid={`gear-remove-${id}`} title={t('cz_remove', lang)}
            className="w-[74px] shrink-0 border-l border-emerald-300/30 bg-black/25 flex flex-col items-center justify-center gap-1 text-[10px] font-bold text-white/85 hover:bg-black/40 disabled:opacity-60">
            <Wrench className="w-4 h-4" />{t('cz_remove', lang)}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[60] bg-[radial-gradient(ellipse_at_40%_30%,#22324a_0%,#101826_55%,#070b12_100%)] text-white flex narrow:flex-col select-none" role="dialog" aria-modal="true" aria-label={t('cz_title', lang)}
      data-testid="board-customizer" data-mode={mode} data-fit={mode === 'aim' ? fit : ''} data-ready={ready}>
      {/* the board */}
      <div className="relative flex-1 min-w-0 min-h-0">
        <div ref={host} className={`absolute inset-0 ${mode === 'aim' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`} />
        <div className="absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.6rem,env(safe-area-inset-top))] pointer-events-none max-w-[70%]">
          <div className="text-[20px] short:text-[16px] font-black leading-tight flex items-center gap-2"><Wrench className="w-5 h-5 text-cyan-300" />{t('cz_title', lang)}</div>
          <div className="text-[12px] text-white/65 truncate" data-testid="custom-board">{getHoverboard(board).name}</div>
        </div>
        {!ready && !lost && (
          <div className="absolute inset-x-0 bottom-6 flex justify-center pointer-events-none">
            <span className="px-3 py-2 rounded-xl bg-slate-950/75 text-[12px] flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-cyan-300" />{t('cz_loading', lang)}</span>
          </div>
        )}
        {lost && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-white/80">{t('cz_no3d', lang)}</div>}
        {/* what is going on, above the board */}
        <div className="absolute inset-x-0 bottom-3 px-3 flex justify-center pointer-events-none">
          {moving ? (
            <span className="px-4 py-2 rounded-xl bg-slate-950/80 border border-cyan-300/30 text-[13px] font-bold flex items-center gap-2" data-testid="custom-moving">
              <Wrench className="w-4 h-4 text-cyan-300" />{t(mode === 'in' ? 'cz_screwing' : 'cz_unscrewing', lang)} <span className="font-normal text-white/60">{t('cz_skip', lang)}</span>
            </span>
          ) : mode === 'aim' ? (
            <span className={`px-4 py-2 rounded-xl border text-[13px] font-bold flex items-center gap-2 ${ok ? 'bg-emerald-950/85 border-emerald-300/60 text-emerald-200' : 'bg-rose-950/85 border-rose-300/60 text-rose-200'}`} data-testid="custom-fit" aria-live="polite">
              {ok ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}{t(`cz_fit_${fit}`, lang)}
            </span>
          ) : note ? (
            <span className="px-4 py-2 rounded-xl bg-slate-950/85 border border-emerald-300/40 text-[13px] font-bold" data-testid="custom-note" role="status">{t(note, lang)}</span>
          ) : null}
        </div>
        <button onClick={() => bench.current?.nextView()} aria-label={t('cz_view', lang)} title={t('cz_view', lang)} data-testid="custom-view" className={`absolute right-3 top-[max(0.6rem,env(safe-area-inset-top))] narrow:right-16 ${round}`}><Eye className="w-5 h-5" /></button>
        <button onClick={onClose} aria-label={t('cz_close', lang)} className={`hidden narrow:flex absolute right-3 top-[max(0.6rem,env(safe-area-inset-top))] ${round}`}><X className="w-5 h-5" /></button>
      </div>

      {/* the panel */}
      <div className={`shrink-0 w-[380px] short:w-[308px] narrow:w-full flex flex-col bg-slate-950/80 border-l border-white/10 narrow:border-l-0 narrow:border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] ${mode === 'aim' ? 'narrow:h-auto' : 'narrow:h-[48%]'}`}>
        {mode === 'aim' && sel ? (
          <div className="flex-1 min-h-0 overflow-y-auto tz-phone-scroll flex flex-col gap-3 short:gap-2 p-4 short:p-2.5" data-testid="custom-aim">
            <div className="flex items-center gap-3">
              {thumbs[sel] && <img src={thumbs[sel]} alt="" className="w-16 h-16 short:w-12 short:h-12 narrow:w-12 narrow:h-12 rounded-xl bg-[radial-gradient(circle_at_50%_35%,rgba(125,211,252,0.28),rgba(15,23,42,0.5))]" />}
              <div className="min-w-0">
                <div className="text-[17px] short:text-[15px] font-black leading-tight">{name(sel)}</div>
                <div className="text-[12px] text-cyan-200">{t('cz_aim', lang)}</div>
              </div>
            </div>
            <p className="text-[12.5px] short:text-[11.5px] text-white/75 leading-snug">{t(touch ? 'cz_aim_touch' : 'cz_aim_mouse', lang)}</p>
            {!touch && <p className="text-[11px] text-white/50 leading-snug">{t('cz_aim_keys', lang)}</p>}
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => bench.current?.rotate(-1)} data-testid="custom-turn-left" aria-label={`${t('cz_rotate', lang)} ↺`} className="min-h-12 short:min-h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center active:scale-95"><RotateCcw className="w-5 h-5" /></button>
              <span className="flex items-center justify-center text-[12px] font-bold text-white/70 text-center">{t('cz_rotate', lang)}</span>
              <button onClick={() => bench.current?.rotate(1)} data-testid="custom-turn-right" aria-label={`${t('cz_rotate', lang)} ↻`} className="min-h-12 short:min-h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center active:scale-95"><RotateCw className="w-5 h-5" /></button>
            </div>
            <div className="mt-auto narrow:mt-0 space-y-2">
              <button onClick={screw} disabled={!ok || missing > 0} data-testid="custom-screw"
                className="w-full min-h-13 short:min-h-12 px-3 rounded-xl bg-emerald-400 text-slate-950 text-[15px] font-black flex items-center justify-center gap-2 disabled:bg-white/10 disabled:text-white/40">
                <Hammer className="w-5 h-5" />
                {missing > 0 ? t('cz_missing', lang, { v: fmtMoney(missing) }) : <>{t('cz_screw', lang)}{price > 0 ? ` · ${fmtMoney(price)}` : ''}</>}
              </button>
              <button onClick={cancel} data-testid="custom-cancel" className="w-full min-h-11 rounded-xl bg-white/10 text-[13px] font-bold">{t('cz_cancel', lang)}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="shrink-0 flex items-center gap-2 p-3 short:p-2 narrow:p-2">
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/40" role="tablist">
                {(['objects', 'look'] as const).map((k) => (
                  <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} disabled={moving} data-testid={`custom-tab-${k}`}
                    className={`min-h-11 px-1.5 rounded-lg text-[12px] leading-tight font-bold flex items-center justify-center gap-1.5 ${tab === k ? 'bg-cyan-400 text-slate-950' : 'text-white/75'}`}>
                    {k === 'objects' ? <Wrench className="w-4 h-4 shrink-0" /> : <Palette className="w-4 h-4 shrink-0" />}{t(`cz_${k}`, lang)}
                  </button>
                ))}
              </div>
              <button onClick={onClose} aria-label={t('cz_close', lang)} data-testid="custom-close" className={`narrow:hidden ${round}`}><X className="w-5 h-5" /></button>
            </div>
            <div className={`flex-1 min-h-0 overflow-y-auto tz-phone-scroll px-3 pb-3 short:px-2 ${moving ? 'pointer-events-none opacity-50' : ''}`}>
              {testing ? <p className="p-3 rounded-xl bg-amber-500/15 border border-amber-300/40 text-[12.5px] text-amber-100" data-testid="custom-testing">{t('cz_test', lang)}</p>
                : tab === 'objects' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className={`font-bold ${full ? 'text-amber-300' : 'text-cyan-200'}`} data-testid="custom-count">{t('cz_count', lang, { n: on.length, max: GEAR_MAX })}</span>
                      <span className="font-mono text-white/70">{fmtMoney(s.money)}</span>
                    </div>
                    <p className="text-[11.5px] text-white/60 leading-snug">{t('cz_hint', lang)}</p>
                    {/* (the parts that make it better, then the rest; in each, what is on the board first) */}
                    {([true, false] as const).map((better) => (
                      <React.Fragment key={String(better)}>
                        <h3 className="pt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-cyan-200/80">{t(better ? 'cz_better' : 'cz_style', lang)}</h3>
                        {GEAR.filter((m) => Boolean(m.fx) === better).sort((a, b) => Number(on.some((g) => g.id === b.id)) - Number(on.some((g) => g.id === a.id))).map((m) => card(m.id))}
                      </React.Fragment>
                    ))}
                  </div>
                ) : (
                  <React.Suspense fallback={<Loader2 className="w-5 h-5 m-4 animate-spin text-cyan-300" />}>
                    <LookTab gameState={s} apply={(fn: (p: GameState) => ShopResult, success?: string) => setGameState((p) => applyShop(p, fn(p), success))} lang={lang} onSupporter={onSupporter} narrow />
                  </React.Suspense>
                )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default BoardCustomizer;
