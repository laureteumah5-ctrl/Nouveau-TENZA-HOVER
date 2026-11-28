// TENZA E-SKATE: its X-REMOTE on screen (while the e-skate is the board).
// The remote's screen (speed, battery, mode, signal, distance, trip), its
// buttons — Power (a tap: the remote on / off; held a second: the board on,
// or off standing still), Mode (ECO / STREET / SPORT), Light (the LED strips),
// Direction (standing still), Stance (regular / goofy) — and its thumb wheel
// (rolled forwards it accelerates, backwards it brakes: the same throttle
// lever as the mouse wheel). Keys: hold E, 1 … 5.
import React, { useEffect, useRef, useState } from 'react';
import { useTelemetry } from '../systems/telemetry';
import { SKATE_MODES, TAP_MAX, POWER_HOLD } from '../data/eskate';
import { t } from '../utils/i18n';
import type { GameAction } from '../game/engine/InputManager';

interface Props {
  lang: string;
  /** Hidden by the phone open, a store's camera …: nothing drawn. */
  hidden?: boolean;
  compact?: boolean;
  act: (a: GameAction) => void;
  holdPower: () => void;
  wheel: (notches: number) => void;
}

const LINK_COLOR: Record<string, string> = { connected: '#38bdf8', low: '#f59e0b', connecting: '#a78bfa', disconnected: '#ef4444' };

export const XRemotePanel: React.FC<Props> = ({ lang, hidden, compact, act, holdPower, wheel }) => {
  const tel = useTelemetry();
  const sk = tel.skate;
  const [held, setHeld] = useState(0);
  const press = useRef<{ t0: number; fired: boolean; raf: number } | null>(null);
  const drag = useRef<{ y: number } | null>(null);
  const [roll, setRoll] = useState(0);

  useEffect(() => () => { if (press.current) cancelAnimationFrame(press.current.raf); }, []);
  // the thumb wheel springs back to the middle
  useEffect(() => {
    if (roll === 0) return;
    const id = window.setTimeout(() => setRoll((r) => (Math.abs(r) < 0.1 ? 0 : r * 0.5)), 120);
    return () => window.clearTimeout(id);
  }, [roll]);

  if (!sk || hidden) return null;
  const tr = (k: string) => t(k, lang);
  const on = sk.remoteOn;
  const mode = SKATE_MODES[sk.mode];
  const boardOn = sk.power === 'on';
  const status = sk.power === 'off' ? tr('sk_off') : sk.power === 'booting' ? tr('sk_booting') : sk.power === 'shutting' ? tr('sk_shutting') : 'BOARD READY';
  const hold = Math.max(held, sk.hold);

  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    const st = { t0: performance.now(), fired: false, raf: 0 };
    press.current = st;
    const tick = () => {
      if (press.current !== st) return;
      const k = (performance.now() - st.t0) / 1000;
      setHeld(Math.min(1, k / POWER_HOLD));
      if (!st.fired && k >= POWER_HOLD) {
        st.fired = true;
        holdPower();
      }
      if (!st.fired) st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
  };
  const up = () => {
    const st = press.current;
    press.current = null;
    setHeld(0);
    if (!st) return;
    cancelAnimationFrame(st.raf);
    // a tap: the remote on / off
    if (!st.fired && (performance.now() - st.t0) / 1000 <= Math.max(TAP_MAX, 0.6)) act('skateRemote');
  };
  const turn = (n: number) => {
    if (!on) return;
    wheel(n);
    setRoll((r) => Math.max(-1, Math.min(1, r + n * 0.35)));
  };

  const btn = 'pointer-events-auto select-none rounded-md border text-[9px] font-black uppercase tracking-wide px-1.5 py-1 transition-colors active:scale-95';
  const off = 'border-white/10 bg-white/5 text-white/40';
  return (
    <div data-testid="xremote" className={`absolute right-3 ${compact ? 'top-[34%]' : 'top-[38%]'} -translate-y-1/2 z-20 pointer-events-none`} style={{ transform: compact ? 'translateY(-50%) scale(0.82)' : undefined, transformOrigin: 'right center' }}>
      <div className="w-[168px] rounded-[22px] border border-white/15 bg-gradient-to-b from-zinc-800/95 to-zinc-950/95 shadow-[0_8px_30px_rgba(0,0,0,0.55)] p-2.5 backdrop-blur">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] font-black tracking-[0.18em] text-white/80">X-REMOTE</span>
          <span className="flex items-end gap-[2px]" data-testid="xremote-bars" aria-label={`${sk.bars}/4`}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="w-[3px] rounded-sm" style={{ height: 4 + i * 3, background: on && i < sk.bars ? LINK_COLOR[sk.link] : 'rgba(255,255,255,0.12)' }} />
            ))}
          </span>
        </div>
        {/* the screen */}
        <div className="mt-1.5 rounded-xl bg-black/85 border border-white/10 px-2 py-1.5 font-mono" data-testid="xremote-screen">
          {on ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-[26px] leading-none font-black text-white tabular-nums">{Math.round(tel.speedKmh)}</span>
                <span className="text-[9px] text-white/50">km/h</span>
                <span className="text-[10px] font-black px-1 rounded" style={{ color: sk.mode === 'eco' ? '#22c55e' : sk.mode === 'sport' ? '#f97316' : '#38bdf8' }} data-testid="xremote-mode">{mode.label}</span>
              </div>
              <div className="mt-1 flex items-center gap-1">
                <div className="flex-1 h-1.5 rounded bg-white/10 overflow-hidden">
                  <div className="h-full rounded" style={{ width: `${Math.round(tel.batteryRatio * 100)}%`, background: tel.batteryRatio < 0.2 ? '#ef4444' : '#22c55e' }} />
                </div>
                <span className="text-[9px] text-white/70 tabular-nums">{Math.round(tel.batteryRatio * 100)}%</span>
              </div>
              <div className="mt-1 text-[9px] font-black tracking-wide" style={{ color: LINK_COLOR[sk.link] }} data-testid="xremote-link">{tr(`sk_link_${sk.link}`)}</div>
              <div className="flex justify-between text-[9px] text-white/55">
                <span>{tr('sk_dist')} {sk.distance.toFixed(0)} m</span>
                <span>{tr('sk_trip')} {sk.tripKm.toFixed(1)} km</span>
              </div>
              <div className="flex justify-between text-[9px] mt-0.5">
                <span className={boardOn ? 'text-emerald-300 font-black' : 'text-amber-300'} data-testid="xremote-power">{status}</span>
                <span className="text-white/60">{sk.dir > 0 ? '▲' : '▼'} {sk.stance === 'regular' ? 'REG' : 'GOOFY'}</span>
              </div>
            </>
          ) : (
            <div className="py-4 text-center text-[10px] text-white/35">{tr('sk_remote_dark')}</div>
          )}
        </div>
        {/* thumb wheel + power */}
        <div className="mt-2 flex items-center gap-2">
          <button type="button" data-testid="xremote-power-btn" aria-label={tr('sk_power')}
            onPointerDown={down} onPointerUp={up} onPointerLeave={() => { if (press.current) up(); }}
            className="pointer-events-auto relative w-11 h-11 rounded-full border-2 border-white/20 bg-zinc-900 flex items-center justify-center select-none">
            <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
              <circle cx="22" cy="22" r="19" fill="none" stroke={boardOn ? '#1e8bff' : 'rgba(255,255,255,0.08)'} strokeWidth="3" opacity={boardOn ? 0.55 : 1} />
              {hold > 0 && <circle cx="22" cy="22" r="19" fill="none" stroke="#38bdf8" strokeWidth="3" strokeDasharray={`${hold * 119.4} 119.4`} />}
            </svg>
            <span className="text-[15px] leading-none" style={{ color: boardOn ? '#7cc4ff' : 'rgba(255,255,255,0.6)' }}>⏻</span>
          </button>
          <div data-testid="xremote-wheel" title={tr('sk_hint')}
            onWheel={(e) => { e.stopPropagation(); turn(e.deltaY < 0 ? 1 : -1); }}
            onPointerDown={(e) => { drag.current = { y: e.clientY }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
            onPointerMove={(e) => {
              if (!drag.current) return;
              const dy = drag.current.y - e.clientY;
              if (Math.abs(dy) >= 10) {
                turn(dy > 0 ? 1 : -1);
                drag.current.y = e.clientY;
              }
            }}
            onPointerUp={() => { drag.current = null; }}
            className="pointer-events-auto flex-1 h-11 rounded-full bg-zinc-900 border border-white/15 relative overflow-hidden cursor-ns-resize select-none touch-none">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="absolute left-2 right-2 h-[2px] rounded bg-white/20" style={{ top: `${((i + 0.5 + roll * 1.5) / 7) * 100}%` }} />
            ))}
            <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 flex flex-col justify-between py-0.5 text-[8px] text-white/40"><span>▲</span><span>▼</span></span>
          </div>
        </div>
        {/* buttons */}
        <div className="mt-2 grid grid-cols-4 gap-1">
          <button type="button" data-testid="xremote-mode-btn" onClick={() => act('driveMode')} disabled={!on}
            className={`${btn} ${on ? 'border-sky-400/40 bg-sky-500/15 text-sky-200' : off}`}>{tr('sk_mode')}</button>
          <button type="button" data-testid="xremote-light-btn" onClick={() => act('skateLights')} disabled={!on}
            className={`${btn} ${on && sk.ledsOn ? 'border-blue-400/50 bg-blue-500/25 text-blue-100' : off}`}>{tr('sk_light')}</button>
          <button type="button" data-testid="xremote-dir-btn" onClick={() => act('skateDirection')} disabled={!on}
            className={`${btn} ${on ? (sk.dir < 0 ? 'border-amber-400/50 bg-amber-500/20 text-amber-100' : 'border-white/20 bg-white/10 text-white/80') : off}`}>{sk.dir > 0 ? '▲' : '▼'}</button>
          <button type="button" data-testid="xremote-stance-btn" onClick={() => act('skateStance')}
            className={`${btn} border-white/20 bg-white/10 text-white/80`}>{sk.stance === 'regular' ? 'REG' : 'GFY'}</button>
        </div>
        {!compact && <div className="mt-1.5 text-[8px] leading-tight text-white/35 px-0.5">{tr('sk_hint')}</div>}
        {!boardOn && sk.power === 'off' && (
          <div className="mt-1 text-[9px] font-black text-cyan-300/90 text-center" data-testid="xremote-prompt">{tr('prompt_skate_on')}</div>
        )}
      </div>
    </div>
  );
};
