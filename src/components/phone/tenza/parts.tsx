// Pieces of the TENZA app: round command buttons, the battery ring, part
// gauges, small stat tiles, the size of the app (it lays itself out from it).
import React, { useEffect, useState } from 'react';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';

/** The app's size (CSS px), measured: two columns when wide, tabs on the side when short. */
export function useBoxSize(ref: React.RefObject<HTMLElement | null>): { w: number; h: number } {
  const [box, setBox] = useState({ w: 360, h: 640 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return box;
}

/** A round command button (≥ 56 px), its label under it; `hold` = pressed / released (the horn). */
export const RoundButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  on?: boolean;
  tone?: 'cyan' | 'amber' | 'rose' | 'emerald';
  onClick?: () => void;
  hold?: (down: boolean) => void;
  disabled?: boolean;
  testId?: string;
}> = ({ icon, label, on, tone = 'cyan', onClick, hold, disabled, testId }) => {
  const ctx = usePhoneCtx();
  const ring = on
    ? tone === 'amber' ? 'bg-amber-400/90 border-amber-200 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.55)]'
      : tone === 'rose' ? 'bg-rose-500/90 border-rose-200 text-white shadow-[0_0_18px_rgba(244,63,94,0.5)]'
        : tone === 'emerald' ? 'bg-emerald-400/90 border-emerald-200 text-slate-950 shadow-[0_0_18px_rgba(52,211,153,0.5)]'
          : 'bg-cyan-400/90 border-cyan-200 text-slate-950 shadow-[0_0_18px_rgba(34,211,238,0.55)]'
    : 'bg-white/[0.07] border-cyan-300/30 text-cyan-100 shadow-[inset_0_0_12px_rgba(34,211,238,0.15)]';
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <button aria-label={label} title={label} disabled={disabled} data-testid={testId} aria-pressed={on}
        onClick={() => { phoneHaptic(ctx, 10); onClick?.(); }}
        onPointerDown={hold ? (e) => { e.currentTarget.setPointerCapture?.(e.pointerId); phoneHaptic(ctx, 10); hold(true); } : undefined}
        onPointerUp={hold ? () => hold(false) : undefined}
        onPointerCancel={hold ? () => hold(false) : undefined}
        onPointerLeave={hold ? () => hold(false) : undefined}
        onContextMenu={hold ? (e) => e.preventDefault() : undefined}
        className={`w-14 h-14 rounded-full border-2 flex items-center justify-center transition-all duration-200 disabled:opacity-35 select-none touch-none ${ring}`}>
        {icon}
      </button>
      <span className="text-[10px] text-white/70 truncate max-w-[4.5rem]">{label}</span>
    </div>
  );
};

/** The big battery ring: percentage and km left in the middle. */
export const BatteryRing: React.FC<{ pct: number; sub: string; low: boolean; charging: boolean; size?: number }> = ({ pct, sub, low, charging, size = 150 }) => {
  const r = 44, c = 2 * Math.PI * r;
  const color = low ? '#f43f5e' : charging ? '#a3e635' : '#22d3ee';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} data-testid="tz-battery-ring">
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} stroke="rgba(255,255,255,0.08)" strokeWidth="7" fill="rgba(15,23,42,0.55)" />
        <circle cx="50" cy="50" r={r} stroke={color} strokeWidth="7" fill="none" strokeLinecap="round" strokeDasharray={`${(Math.max(0, Math.min(100, pct)) / 100) * c} ${c}`}
          style={{ filter: `drop-shadow(0 0 4px ${color})`, transition: 'stroke-dasharray 400ms ease' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[34px] leading-none font-extralight text-white tabular-nums">{pct}%</span>
        <span className="text-[12px] text-cyan-200/90 mt-1">{sub}</span>
      </div>
    </div>
  );
};

/** A part's condition: green above 70 %, orange 40–70 %, red under 40 %. */
export const partColor = (v: number) => (v > 70 ? 'bg-emerald-400' : v >= 40 ? 'bg-amber-400' : 'bg-rose-500');
export const partText = (v: number) => (v > 70 ? 'text-emerald-300' : v >= 40 ? 'text-amber-300' : 'text-rose-300');

export const PartBar: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="flex items-center gap-2 text-[12px]">
    <span className="w-24 shrink-0 text-white/65 truncate">{label}</span>
    <span className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden"><span className={`block h-full ${partColor(value)}`} style={{ width: `${Math.max(2, value)}%` }} /></span>
    <span className={`w-10 text-right font-mono ${partText(value)}`}>{Math.round(value)}%</span>
  </div>
);

export const Tile: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode; onClick?: () => void; testId?: string }> = ({ label, value, sub, onClick, testId }) => {
  const body = (
    <>
      <span className="block text-[20px] leading-tight font-light text-white tabular-nums truncate">{value}</span>
      <span className="block text-[10px] uppercase tracking-[0.12em] text-white/50 mt-0.5">{label}</span>
      {sub && <span className="block text-[11px] text-cyan-200/80 mt-0.5 truncate">{sub}</span>}
    </>
  );
  return onClick ? (
    <button onClick={onClick} data-testid={testId} className="min-w-0 rounded-2xl bg-white/[0.07] border border-white/10 px-3 py-2.5 text-center backdrop-blur-md">{body}</button>
  ) : (
    <div data-testid={testId} className="min-w-0 rounded-2xl bg-white/[0.07] border border-white/10 px-3 py-2.5 text-center backdrop-blur-md">{body}</div>
  );
};

/** A row of a list leading to another screen of the app. */
export const LinkRow: React.FC<{ icon: React.ReactNode; label: string; desc?: string; onClick: () => void; testId?: string; badge?: React.ReactNode }> = ({ icon, label, desc, onClick, testId, badge }) => (
  <button onClick={onClick} data-testid={testId} className="w-full min-h-14 px-3 py-2 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center gap-3 text-left">
    <span className="shrink-0 w-10 h-10 rounded-xl bg-cyan-400/15 text-cyan-200 flex items-center justify-center">{icon}</span>
    <span className="flex-1 min-w-0"><span className="block text-[13px] font-bold text-white truncate">{label}</span>{desc && <span className="block text-[11px] text-white/50 truncate">{desc}</span>}</span>
    {badge}
    <span className="text-white/35 text-lg">›</span>
  </button>
);
