// TENZA app › Trips: the week (km per day, distance, riding time, rides) and
// the month, then every ride (date, board, distance, time, average and top
// speed, energy, money earned) with its trace drawn on the game's map. Its
// second screen: the board's statistics (km per board, speed record, falls,
// collisions, play time, money earned) and a way to the Compteur app (its
// odometer chart is too wide for the phone).
import React, { useEffect, useMemo, useRef } from 'react';
import { BarChart3, ChevronRight } from 'lucide-react';
import type { Trip } from '../../../types';
import { t, type SupportedLanguage } from '../../../utils/i18n';
import { getHoverboard } from '../../../data/hoverboards';
import { dailyKm, dayStart, tripTotals } from '../../../systems/Trips';
import { drawMap } from '../../map/mapRenderer';
import { distValue, distUnit, fmtDist, fmtMoney, fmtSpeed } from '../../../utils/units';
import { usePhoneCtx } from '../PhoneContext';
import { Btn } from '../ui';
import { fmtDuration } from '../hooks';
import { LinkRow } from './parts';

/** A ride's trace on the game's map (drawn once). */
const TripMap: React.FC<{ trip: Trip }> = ({ trip }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || trip.path.length < 2) return;
    const w = c.clientWidth || 280, h = c.clientHeight || 110;
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (!g) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of trip.path) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ppm = Math.max(0.08, Math.min(2.4, Math.min((w - 24) / Math.max(20, x1 - x0), (h - 24) / Math.max(20, z1 - z0))));
    const end = trip.path[trip.path.length - 1];
    try {
      drawMap(g, w, h, cx, cz, ppm, { player: { x: end[0], z: end[1], heading: 0 }, stations: false, curbChargers: false });
    } catch {
      g.fillStyle = '#0b1220';
      g.fillRect(0, 0, w, h);
    }
    const sx = (x: number) => w / 2 + (x - cx) * ppm, sy = (z: number) => h / 2 + (z - cz) * ppm;
    g.lineJoin = g.lineCap = 'round';
    g.shadowColor = '#22d3ee';
    g.shadowBlur = 6;
    g.strokeStyle = '#22d3ee';
    g.lineWidth = 3;
    g.beginPath();
    trip.path.forEach(([x, z], i) => (i ? g.lineTo(sx(x), sy(z)) : g.moveTo(sx(x), sy(z))));
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#22c55e';
    g.beginPath();
    g.arc(sx(trip.path[0][0]), sy(trip.path[0][1]), 4, 0, Math.PI * 2);
    g.fill();
  }, [trip]);
  return <canvas ref={ref} className="w-full h-28 rounded-xl block" aria-hidden />;
};

function weekdayInitials(lang: SupportedLanguage, now: number): string[] {
  const out: string[] = [];
  for (let i = 6; i >= 0; i--) out.push(new Date(dayStart(now) - i * 86400000).toLocaleDateString(lang, { weekday: 'narrow' }));
  return out;
}

export const TripsScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const log = gs.tripLog || [];
  const now = Date.now();
  const days = useMemo(() => dailyKm(log, now, 7), [log, now]);
  const week = tripTotals(log, dayStart(now) - 6 * 86400000);
  const month = tripTotals(log, new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime());
  const max = Math.max(0.1, ...days);
  const initials = weekdayInitials(lang, now);
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll" data-testid="tz-trips">
      <div className="p-3 space-y-3">
        <div className="rounded-2xl bg-white/[0.07] border border-cyan-300/25 p-3 shadow-[0_0_20px_rgba(34,211,238,0.12)]" data-testid="tz-week">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.14em] text-white/55">{t('tz_week', lang)}</div>
              <div className="mt-2 h-20 flex items-end gap-1.5">
                {days.map((km, i) => (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full rounded-t bg-gradient-to-t from-cyan-600 to-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.5)]" style={{ height: `${Math.max(3, (km / max) * 64)}px`, opacity: km > 0 ? 1 : 0.25 }} />
                    <span className="text-[9px] text-white/45">{initials[i]}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-[22px] font-light text-white leading-none tabular-nums">{distValue(week.km).toFixed(1)} <span className="text-[12px]">{distUnit()}</span></div>
              <div className="text-[10px] text-cyan-200/80">{t('tz_total_dist', lang)}</div>
              <div className="text-[18px] font-light text-white mt-2 tabular-nums">{fmtDuration(week.sec)}</div>
              <div className="text-[10px] text-cyan-200/80">{t('tz_total_time', lang)}</div>
              <div className="text-[10px] text-white/50 mt-1">{t('tz_rides', lang, { n: week.count })}</div>
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-white/10 flex justify-between text-[11px] text-white/60">
            <span>{t('tz_month', lang)}</span><span>{fmtDist(month.km)} · {fmtDuration(month.sec)} · {t('tz_rides', lang, { n: month.count })}</span>
          </div>
        </div>
        <LinkRow icon={<BarChart3 className="w-5 h-5" />} label={t('tz_stats', lang)} onClick={() => ctx.push('stats')} testId="tz-link-stats" />
        {log.length === 0 && <p className="text-center text-[12px] text-white/50 py-6" data-testid="tz-no-trips">{t('tz_no_trips', lang)}</p>}
        {log.map((trip) => (
          <div key={trip.at} className="rounded-2xl bg-white/[0.07] border border-white/10 p-2.5 space-y-2" data-testid="tz-trip">
            <div className="flex items-baseline justify-between gap-2 px-0.5">
              <span className="text-[14px] text-white"><b className="text-[18px] font-light">{new Date(trip.at).getDate()}</b> {new Date(trip.at).toLocaleDateString(lang, { month: 'short' })} · <span className="text-[11px] text-white/55">{new Date(trip.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</span></span>
              <span className="text-[14px] text-white tabular-nums">{fmtDist(trip.distanceKm)}</span>
              <span className="text-[13px] text-amber-300 tabular-nums">{fmtDuration(trip.durationSec)}</span>
            </div>
            {trip.path.length >= 2 && <TripMap trip={trip} />}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-white/65 px-0.5">
              <span>{getHoverboard(trip.boardId).name}</span>
              <span>{t('tz_avg', lang, { v: fmtSpeed(trip.avgKmh) })}</span>
              <span>{t('tz_max', lang, { v: fmtSpeed(trip.maxKmh) })}</span>
              <span>{t('tz_energy', lang, { v: fmtDist(trip.energyKm) })}</span>
              {trip.earned > 0 && <span className="text-amber-300">{t('tz_trip_earned', lang, { v: fmtMoney(trip.earned) })}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const BoardStatsScreen: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const stat = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-2 px-3 py-2 text-[12px]"><span className="text-white/65">{label}</span><span className="text-white font-mono">{value}</span></div>
  );
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-board-stats">
      <div className="text-[15px] font-black text-white">{t('tz_stats', lang)}</div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]">
        <div className="px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-white/50">{t('tz_km_board', lang)}</div>
        {gs.ownedHoverboardIds.map((id) => stat(getHoverboard(id).name, fmtDist(gs.hoverboardOdometers?.[id] ?? 0)))}
      </div>
      <div className="rounded-2xl bg-white/[0.06] border border-white/10 divide-y divide-white/[0.07]">
        {stat(t('tz_record', lang), fmtSpeed(gs.maxSpeedKmhRecord ?? 0))}
        {stat(t('tz_falls', lang), gs.totalFalls ?? 0)}
        {stat(t('tz_collisions', lang), gs.totalCollisions ?? 0)}
        {stat(t('tz_playtime', lang), fmtDuration(gs.totalPlayTimeSec ?? 0))}
        {stat(t('tz_earned', lang), fmtMoney(gs.totalMoneyEarned ?? 0))}
      </div>
      <Btn variant="ghost" className="w-full" onClick={() => ctx.open({ kind: 'stats' })} testId="tz-all-stats">{t('tz_all_stats', lang)}<ChevronRight className="w-4 h-4" /></Btn>
    </div>
  );
};
