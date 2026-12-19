// TENZA app › Home › Remote: drives a board from the phone (held arrows: forward,
// back, left, right; walking pace, 80 m range) — the equipped one parked, or
// one of the boards out — with a top-view radar around the rider. Below, the
// boards out (systems/BoardsOut): bring out up to 3 more beside the rider,
// drive or put away the ones out. The game does not pause on this screen.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Gamepad2, Home, Sparkles } from 'lucide-react';
import { t } from '../../../utils/i18n';
import { getHoverboard } from '../../../data/hoverboards';
import { notify, tr } from '../../../systems/GameRules';
import { boardsOutOf, maxBoardsOut, spawnBlock, spawnBoard, spawnableBoards, storeBoard, type BoardOut } from '../../../systems/BoardsOut';
import { isSupporter } from '../../../systems/Supporter';
import { getEngine } from '../../../systems/engineBridge';
import { audioEngine } from '../../../utils/audio';
import { REMOTE_RANGE } from '../../../game/engine/OutBoards';
import type { GameState } from '../../../types';
import { phoneHaptic, usePhoneCtx } from '../PhoneContext';
import { Btn } from '../ui';
import { fmtMeters, useLivePos } from '../hooks';
import { metres } from '../../../utils/units';

type Live = { id: number; x: number; z: number; heading: number; d: number; moving: boolean };
type Dir = 'up' | 'down' | 'left' | 'right';

/** Near boards to the metre (the phone's lists round to 10 m). */
const dist = (m: number) => (m < 100 ? metres(Math.round(m)) : fmtMeters(m));

function batteryPct(s: GameState, id: number): number {
  const km = id === s.equippedHoverboardId ? s.currentBatteryKm ?? 0 : s.hoverboardBatteries?.[id] ?? getHoverboard(id).autonomyKm;
  return Math.max(0, Math.min(100, Math.round((100 * km) / Math.max(1, getHoverboard(id).autonomyKm))));
}

/** The arrow pad round the radar: a button held drives, let go stops. */
const Pad: React.FC<{ disabled: boolean; onChange: (held: Set<Dir>) => void; lang: string; children: React.ReactNode }> = ({ disabled, onChange, lang, children }) => {
  const held = useRef(new Set<Dir>());
  const [, setTick] = useState(0);
  const set = (d: Dir, on: boolean) => {
    if (on === held.current.has(d)) return;
    if (on) held.current.add(d);
    else held.current.delete(d);
    setTick((n) => n + 1);
    onChange(new Set(held.current));
  };
  useEffect(() => {
    if (disabled && held.current.size) {
      held.current.clear();
      setTick((n) => n + 1);
      onChange(new Set());
    }
  }, [disabled, onChange]);
  const btn = (d: Dir, icon: React.ReactNode, label: string, cls: string) => (
    <button key={d} aria-label={label} title={label} disabled={disabled} data-testid={`rc-${d}`}
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); set(d, true); }}
      onPointerUp={() => set(d, false)} onPointerCancel={() => set(d, false)} onLostPointerCapture={() => set(d, false)}
      onContextMenu={(e) => e.preventDefault()}
      className={`${cls} w-14 h-14 rounded-2xl border flex flex-col items-center justify-center select-none touch-none disabled:opacity-35 ${held.current.has(d) ? 'bg-cyan-400 text-slate-950 border-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.6)]' : 'bg-white/[0.07] text-white border-white/15'}`}>
      {icon}
      <span className="text-[9.5px] font-bold leading-none mt-0.5">{label}</span>
    </button>
  );
  return (
    <div className="grid grid-cols-[auto_auto_auto] gap-1.5 justify-center justify-items-center items-center" data-testid="rc-pad">
      {btn('up', <ChevronUp className="w-6 h-6" />, t('rc_fwd', lang), 'col-start-2 row-start-1')}
      {btn('left', <ChevronLeft className="w-6 h-6" />, t('rc_left', lang), 'col-start-1 row-start-2')}
      <div className="col-start-2 row-start-2">{children}</div>
      {btn('right', <ChevronRight className="w-6 h-6" />, t('rc_right', lang), 'col-start-3 row-start-2')}
      {btn('down', <ChevronDown className="w-6 h-6" />, t('rc_back', lang), 'col-start-2 row-start-3')}
    </div>
  );
};

export const RemoteScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const pos = useLivePos(200);
  const [live, setLive] = useState<Live[]>([]);
  const [target, setTarget] = useState(-1);
  const [status, setStatus] = useState<string>('ok');
  const out = boardsOutOf(gs);
  const mounted = gs.isMounted && !gs.isRagdoll;

  // the boards' places and the remote's state, five times a second
  useEffect(() => {
    const tick = () => {
      const e = getEngine();
      setLive(e ? e.boardsLive() : []);
      setStatus(e ? e.remoteStatus(target) : 'gone');
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [target]);
  // (the board driven put away, or ridden: back to the equipped one)
  useEffect(() => {
    if (target !== -1 && !out.some((b) => b.id === target)) setTarget(-1);
  }, [out, target]);
  // let go when leaving the screen or changing boards
  useEffect(() => () => getEngine()?.setRemote(null), [target]);

  const onPad = React.useCallback((held: Set<Dir>) => {
    const throttle = (held.has('up') ? 1 : 0) - (held.has('down') ? 1 : 0);
    const steer = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    if (held.size) phoneHaptic(ctx, 6);
    getEngine()?.setRemote(held.size ? target : null, throttle, steer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const spawn = (id: number) => {
    const block = spawnBlock(gs, id);
    if (block === 'testDrive') { ctx.setGs((p) => notify(p, tr(p, 'n_out_test'), 'info')); return; }
    if (block) return;
    if (gs.isMounted) { audioEngine.playBuzzer(); ctx.setGs((p) => notify(p, tr(p, 'n_out_on_foot'), 'warning')); return; }
    const spot = getEngine()?.boardOutSpot();
    if (!spot) { audioEngine.playBuzzer(); ctx.setGs((p) => notify(p, tr(p, 'n_out_no_room'), 'warning')); return; }
    audioEngine.playTeleportSound();
    phoneHaptic(ctx, 14);
    ctx.setGs((p) => {
      const next = spawnBoard(p, id, spot);
      return next === p ? p : notify(next, tr(next, 'n_out_spawned', { name: getHoverboard(id).name }), 'success');
    });
  };
  // Supporter Pack: every board not out yet, set down side by side at once (as many as there is room for)
  const spawnAll = () => {
    if (gs.isMounted || gs.testDrive) return;
    const engine = getEngine();
    if (!engine) return;
    const spots: BoardOut[] = [];
    for (const id of spawnableBoards(gs)) {
      if (spawnBlock({ ...gs, boardsOut: [...out, ...spots] }, id)) break;
      const spot = engine.boardOutSpot(spots);
      if (!spot) break;
      spots.push({ id, ...spot });
    }
    if (!spots.length) { audioEngine.playBuzzer(); ctx.setGs((p) => notify(p, tr(p, 'n_out_no_room'), 'warning')); return; }
    audioEngine.playTeleportSound();
    phoneHaptic(ctx, 20);
    const left = spawnableBoards(gs).length - spots.length;
    ctx.setGs((p) => {
      const next = spots.reduce((g, b) => spawnBoard(g, b.id, b), p);
      return next === p ? p : notify(next, tr(next, left > 0 ? 'n_out_some_room' : 'n_out_spawned_all', { n: spots.length }), left > 0 ? 'warning' : 'success');
    });
  };
  const putAway = (id: number) => {
    audioEngine.playChime();
    if (target === id) getEngine()?.setRemote(null);
    ctx.setGs((p) => notify(storeBoard(p, id), tr(p, 'n_out_stored', { name: getHoverboard(id).name }), 'info'));
  };

  const me = live.find((b) => b.id === target) ?? null;
  const name = (id: number) => getHoverboard(id === -1 ? gs.equippedHoverboardId : id).name;
  const statusText = status === 'ok' ? (me?.moving ? t('rc_moving', lang) : t('rc_ok', lang)) : t(`rc_${status}`, lang, { r: fmtMeters(REMOTE_RANGE) });
  // radar: the rider in the middle facing up; scale to the farthest board shown (10 … 80 m)
  const fx = Math.sin(pos.heading), fz = Math.cos(pos.heading), rx = -fz, rz = fx;
  const scale = Math.max(5, Math.min(REMOTE_RANGE, Math.max(0, ...live.map((b) => b.d)) * 1.15));
  const spare = spawnableBoards(gs);
  const max = maxBoardsOut(gs);
  const supporter = isSupporter(gs);

  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-2.5" data-testid="tz-remote">
      <div className="text-[15px] font-black text-white">{t('rc_title', lang)}</div>
      <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="radiogroup" aria-label={t('rc_pick', lang)} data-testid="rc-pick">
        {[-1, ...out.map((b) => b.id)].map((id) => {
          const on = id === target;
          const l = live.find((b) => b.id === id);
          return (
            <button key={id} role="radio" aria-checked={on} onClick={() => setTarget(id)} data-testid={`rc-pick-${id}`}
              className={`shrink-0 min-h-11 px-3 rounded-xl border text-left ${on ? 'bg-cyan-400/20 border-cyan-300 text-white' : 'bg-white/[0.06] border-white/10 text-white/80'}`}>
              <div className="text-[12px] font-bold leading-tight">{name(id)}</div>
              <div className="text-[10px] text-white/55 leading-tight">{id === -1 ? t('rc_equipped', lang) : t('rc_battery', lang, { p: batteryPct(gs, id) })}{l ? ` · ${t('rc_dist', lang, { d: dist(l.d) })}` : ''}</div>
            </button>
          );
        })}
      </div>
      <div className="rounded-2xl bg-white/[0.07] border border-cyan-300/25 p-2.5 flex flex-col items-center gap-2">
        <div className="text-[12.5px] text-white text-center leading-snug" data-testid="rc-status" data-status={status}>
          <span className="font-bold">{name(target)}</span>{me ? ` · ${dist(me.d)}` : ''} — {statusText}
        </div>
        <Pad disabled={status !== 'ok'} onChange={onPad} lang={lang}>
          <div className="relative w-28 h-28 rounded-full border-2 border-cyan-300/35 bg-[radial-gradient(circle,rgba(34,211,238,0.16),transparent_68%)] overflow-hidden" data-testid="rc-radar" title={t('rc_radar', lang)}>
            <span className="absolute inset-[25%] rounded-full border border-cyan-300/15" aria-hidden />
            {live.map((b) => {
              const dx = b.x - pos.x, dz = b.z - pos.z;
              const sx = (dx * rx + dz * rz) / scale, sy = -(dx * fx + dz * fz) / scale;
              const k = Math.min(1, 1 / Math.max(1e-6, Math.hypot(sx, sy)));
              const sel = b.id === target;
              return (
                <span key={b.id} className="absolute w-0 h-0" style={{ left: `${50 + sx * k * 44}%`, top: `${50 + sy * k * 44}%` }}>
                  <span className={`absolute -left-1.5 -top-2 w-3 h-4 ${sel ? 'text-cyan-300' : 'text-white/55'}`} style={{ transform: `rotate(${pos.heading - b.heading}rad)` }}>
                    <svg viewBox="0 0 16 20" className="w-full h-full" aria-hidden><path d="M8 0 L15 18 L8 14 L1 18 Z" fill="currentColor" /></svg>
                  </span>
                </span>
              );
            })}
            <span className="absolute left-1/2 top-1/2 -ml-1.5 -mt-1.5 w-3 h-3 rounded-full bg-white shadow-[0_0_10px_#22d3ee]" aria-hidden />
          </div>
        </Pad>
      </div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3 space-y-2" data-testid="rc-out">
        <div className="flex items-center gap-2">
          <div className="flex-1 text-[10px] uppercase tracking-[0.14em] text-white/50">{t('rc_out_title', lang, { n: out.length, max })}</div>
          {supporter && <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-gradient-to-r from-fuchsia-500/30 to-cyan-400/30 border border-fuchsia-300/40 text-[9.5px] font-black tracking-wider text-fuchsia-100" data-testid="rc-supporter">SUPPORTER</span>}
        </div>
        <div className="text-[11px] text-white/60">{t('rc_intro', lang)} {supporter ? t('rc_out_hint_sup', lang) : t('rc_out_hint', lang, { max })}</div>
        {out.map((b) => {
          const l = live.find((x) => x.id === b.id);
          return (
            <div key={b.id} className="rounded-xl bg-black/25 border border-white/10 p-2 space-y-1.5" data-testid={`rc-out-${b.id}`}>
              <div className="flex items-baseline gap-2">
                <div className="flex-1 min-w-0 text-[12.5px] font-bold text-white truncate">{getHoverboard(b.id).name}</div>
                <div className="shrink-0 text-[10.5px] text-white/55">{t('rc_battery', lang, { p: batteryPct(gs, b.id) })}{l ? ` · ${dist(l.d)}` : ''}</div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Btn variant="ghost" className="!min-h-9 !px-2 !text-[12px]" onClick={() => setTarget(b.id)} disabled={target === b.id} testId={`rc-drive-${b.id}`}><Gamepad2 className="w-4 h-4" />{t('rc_drive', lang)}</Btn>
                <Btn variant="ghost" className="!min-h-9 !px-2 !text-[12px]" onClick={() => putAway(b.id)} testId={`rc-store-${b.id}`}><Home className="w-4 h-4" />{t('rc_store', lang)}</Btn>
              </div>
            </div>
          );
        })}
        {gs.ownedHoverboardIds.length <= 1 ? (
          <div className="text-[11.5px] text-amber-200/90">{t('rc_none_owned', lang)}</div>
        ) : spare.length === 0 ? (
          <div className="text-[11.5px] text-white/55">{t('rc_all_out', lang)}</div>
        ) : (
          <>
            {out.length >= max && <div className="text-[11.5px] text-amber-200/90">{t('rc_max', lang, { max })}</div>}
            {supporter && spare.length > 1 && (
              <Btn className="w-full" onClick={spawnAll} disabled={mounted || Boolean(gs.testDrive)} testId="rc-spawn-all">
                <Sparkles className="w-4 h-4" />{t('rc_spawn_all', lang, { n: spare.length })}
              </Btn>
            )}
            {spare.map((id) => (
              <div key={id} className="flex items-center gap-2" data-testid={`rc-spare-${id}`}>
                <div className="flex-1 min-w-0 text-[12.5px] text-white/85 leading-tight line-clamp-2">{getHoverboard(id).name}</div>
                <Btn className="!min-h-9 !px-2.5 !text-[12px] shrink-0" onClick={() => spawn(id)} disabled={out.length >= max || mounted || Boolean(gs.testDrive)} testId={`rc-spawn-${id}`}>
                  <Sparkles className="w-4 h-4" />{t('rc_spawn', lang)}
                </Btn>
              </div>
            ))}
            {mounted && <div className="text-[11px] text-white/50">{t('n_out_on_foot', lang)}</div>}
          </>
        )}
      </div>
    </div>
  );
};
