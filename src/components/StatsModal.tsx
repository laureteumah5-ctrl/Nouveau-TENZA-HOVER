import React from 'react';
import { BarChart3, X } from 'lucide-react';
import type { GameState } from '../types';
import { OdometerChart } from './OdometerChart';
import { boardCount } from '../data/hoverboards';
import { t } from '../utils/i18n';
import { fmtDist, fmtMoney, fmtSpeed } from '../utils/units';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';
import { showsSupporterBadge } from '../systems/Supporter';
import { SupporterBadge } from './SupporterBadge';

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

export const StatsModal: React.FC<{ gameState: GameState; onClose: () => void }> = ({ gameState, onClose }) => {
  const lang = gameState.language || 'fr';
  const s = gameState;
  const today = Math.max(0, s.totalOdometerKm - (s.dailyOdometerStartKm ?? s.totalOdometerKm));
  const cards: [string, string][] = [
    [t('stat_total_distance', lang), `${fmtDist(s.totalOdometerKm, 2)}`],
    [t('stat_session_distance', lang), `${fmtDist(s.sessionDistanceKm, 2)}`],
    [t('stat_daily_distance', lang), `${fmtDist(today, 2)}`],
    [t('stat_max_speed', lang), `${fmtSpeed(s.maxSpeedKmhRecord ?? 0)}`],
    [t('stat_collectibles', lang), `${s.collectiblesFound}`],
    [t('stat_challenges', lang), `${s.totalChallengesCompleted ?? 0}`],
    [t('stat_boards', lang), `${s.ownedHoverboardIds.length} / ${boardCount(s.ownedHoverboardIds).total}`],
    [t('stat_playtime', lang), formatDuration(s.totalPlayTimeSec ?? 0)],
    [t('stat_falls', lang), `${s.totalFalls ?? 0}`],
    [t('stat_collisions', lang), `${s.totalCollisions ?? 0}`],
    [t('stat_money_earned', lang), `${fmtMoney(s.totalMoneyEarned ?? 0, { cents: false })}`],
    [t('stat_best_no_fall', lang), `${fmtDist(s.dailyBestNoFallKm ?? 0, 2)}`],
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto bg-[#080a12] border border-cyan-400/25 rounded-3xl shadow-[0_0_40px_rgba(6,182,212,0.15)] short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <AppIcon id="stats" size={40} />
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">{appName('stats')}</h2>
              <p className="text-xs text-white/40 flex items-center gap-1.5">{s.currentUserAccount || t('guest', lang)}{showsSupporterBadge(s) && <SupporterBadge />}</p>
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 grid grid-cols-2 md:grid-cols-4 gap-3">
          {cards.map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-white/[0.03] border border-white/10 p-3">
              <div className="text-[10px] uppercase tracking-wider text-white/40">{k}</div>
              <div className="text-lg font-bold text-white font-mono">{v}</div>
            </div>
          ))}
        </div>
        <div className="p-5 pt-0">
          <OdometerChart gameState={gameState} />
        </div>
      </div>
    </div>
  );
};
