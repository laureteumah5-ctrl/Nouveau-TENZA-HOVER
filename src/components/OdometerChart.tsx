import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Activity, TrendingUp, Calendar, Zap, Compass, BarChart2 } from 'lucide-react';
import { GameState } from '../types';
import { fmtDist } from '../utils/units';

interface OdometerChartProps {
  gameState?: GameState;
}

interface DayData {
  dateKey: string;      // YYYY-MM-DD
  dayLabel: string;     // Lun 31/07 or J-6
  cumulativeKm: number; // Cumulative total odometer at end of day
  dailyKm: number;      // Distance added on that specific day
}

export const OdometerChart: React.FC<OdometerChartProps> = ({ gameState }) => {
  const [chartType, setChartType] = useState<'cumulative' | 'daily'>('cumulative');

  const currentTotalKm = gameState?.totalOdometerKm ?? 0;
  const history = gameState?.odometerHistory || {};

  // Build 7 days data series
  const data: DayData[] = useMemo(() => {
    const days: DayData[] = [];
    const now = new Date();


    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);

      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateKey = `${year}-${month}-${day}`;

      // Day name label in French
      const dayName = d.toLocaleDateString('fr-FR', { weekday: 'short' });
      const dayFormatted = `${dayName.charAt(0).toUpperCase() + dayName.slice(1)} ${day}/${month}`;
      const label = i === 0 ? 'Aujourd\'hui' : dayFormatted;

      let cumKm: number;

      if (i === 0) {
        cumKm = currentTotalKm;
      } else if (history[dateKey] !== undefined) {
        cumKm = history[dateKey];
      } else {
        // No record that day: carry the last known odometer value forward
        // (the original invented a fake progression curve here).
        const known = Object.keys(history).filter((k) => k < dateKey).sort();
        const earliest = Object.keys(history).sort()[0];
        cumKm = known.length ? history[known[known.length - 1]] : earliest ? history[earliest] : currentTotalKm;
      }

      days.push({
        dateKey,
        dayLabel: label,
        cumulativeKm: Number(cumKm.toFixed(1)),
        dailyKm: 0,
      });
    }

    // Compute daily km (delta between consecutive days)
    for (let i = 0; i < days.length; i++) {
      if (i === 0) {
        const before = Object.keys(history).filter((k) => k < days[0].dateKey).sort();
        const prevKm = before.length ? history[before[before.length - 1]] : days[0].cumulativeKm;
        days[i].dailyKm = Number(Math.max(0, days[0].cumulativeKm - prevKm).toFixed(1));
      } else {
        const delta = Math.max(0, days[i].cumulativeKm - days[i - 1].cumulativeKm);
        days[i].dailyKm = Number(delta.toFixed(1));
      }
    }

    return days;
  }, [currentTotalKm, history]);

  // Compute stats
  const total7DaysKm = useMemo(() => {
    return Number((data[6].cumulativeKm - data[0].cumulativeKm + data[0].dailyKm).toFixed(1));
  }, [data]);

  const avgDailyKm = useMemo(() => {
    const sum = data.reduce((acc, curr) => acc + curr.dailyKm, 0);
    return Number((sum / 7).toFixed(1));
  }, [data]);

  const maxDailyKm = useMemo(() => {
    return Math.max(...data.map((d) => d.dailyKm));
  }, [data]);

  const growthPercent = useMemo(() => {
    const start = data[0].cumulativeKm || 1;
    const end = data[6].cumulativeKm;
    const pct = ((end - start) / start) * 100;
    return Math.max(0, Number(pct.toFixed(1)));
  }, [data]);

  // Custom Tooltip for Recharts
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const dayObj = payload[0].payload as DayData;
      return (
        <div className="bg-[#0b0f19] border border-cyan-500/50 p-3 rounded-2xl shadow-[0_0_20px_rgba(6,182,212,0.3)] font-mono text-xs space-y-1 z-50">
          <div className="text-cyan-400 font-bold border-b border-white/10 pb-1 flex items-center justify-between space-x-3">
            <span>{label}</span>
            <span className="text-[10px] text-zinc-400">{dayObj.dateKey}</span>
          </div>
          <div className="pt-1 space-y-1">
            <div className="flex items-center justify-between space-x-4">
              <span className="text-zinc-400 text-[11px]">Odomètre Total:</span>
              <span className="text-cyan-300 font-bold">{fmtDist(dayObj.cumulativeKm)}</span>
            </div>
            <div className="flex items-center justify-between space-x-4">
              <span className="text-zinc-400 text-[11px]">Distance du Jour:</span>
              <span className="text-emerald-400 font-bold">+{fmtDist(dayObj.dailyKm)}</span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-[#08080c] border border-white/10 rounded-2xl p-5 space-y-5">
      {/* Title & Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white uppercase font-mono tracking-wider flex items-center space-x-2">
              <span>Évolution de l'Odomètre (7 Derniers Jours)</span>
            </h3>
            <p className="text-xs text-zinc-400">Suivi graphique Recharts de la distance totale et journalière</p>
          </div>
        </div>

        {/* Toggle Cumulative vs Daily */}
        <div className="flex items-center bg-black/60 p-1 rounded-xl border border-white/10 self-start sm:self-auto">
          <button
            onClick={() => setChartType('cumulative')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
              chartType === 'cumulative'
                ? 'bg-cyan-600 text-white shadow-[0_0_10px_rgba(6,182,212,0.4)]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Odomètre Cumulé</span>
          </button>
          <button
            onClick={() => setChartType('daily')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-all flex items-center space-x-1.5 cursor-pointer ${
              chartType === 'daily'
                ? 'bg-emerald-600 text-white shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>Distance / Jour</span>
          </button>
        </div>
      </div>

      {/* Recharts Main Graph Container */}
      <div className="h-64 w-full bg-black/40 rounded-xl p-2 border border-white/5 relative">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'cumulative' ? (
            <AreaChart data={data} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
              <defs>
                <linearGradient id="odometerGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.6} />
                  <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="dayLabel"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' }}
                axisLine={{ stroke: '#334155' }}
              />
              <YAxis
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                axisLine={{ stroke: '#334155' }}
                unit=" km"
                domain={['dataMin - 5', 'dataMax + 5']}
              />
              <Tooltip content={<CustomTooltip />} />
              <Area
                type="monotone"
                dataKey="cumulativeKm"
                stroke="#06b6d4"
                strokeWidth={3}
                fillOpacity={1}
                fill="url(#odometerGrad)"
                activeDot={{ r: 6, fill: '#38bdf8', stroke: '#ffffff', strokeWidth: 2 }}
              />
            </AreaChart>
          ) : (
            <BarChart data={data} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="dayLabel"
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 11, fontFamily: 'monospace' }}
                axisLine={{ stroke: '#334155' }}
              />
              <YAxis
                stroke="#64748b"
                tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'monospace' }}
                axisLine={{ stroke: '#334155' }}
                unit=" km"
              />
              <Tooltip content={<CustomTooltip />} />
              <Bar
                dataKey="dailyKm"
                fill="#10b981"
                radius={[6, 6, 0, 0]}
                maxBarSize={38}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Metrics Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
        <div className="bg-black/50 p-3 rounded-xl border border-white/5 space-y-1">
          <div className="flex items-center space-x-1.5 text-zinc-400 text-[10px] uppercase">
            <Compass className="w-3.5 h-3.5 text-cyan-400" />
            <span>Odomètre Actuel</span>
          </div>
          <p className="text-base font-bold text-cyan-300">{fmtDist(currentTotalKm)}</p>
        </div>

        <div className="bg-black/50 p-3 rounded-xl border border-white/5 space-y-1">
          <div className="flex items-center space-x-1.5 text-zinc-400 text-[10px] uppercase">
            <Calendar className="w-3.5 h-3.5 text-emerald-400" />
            <span>Moyenne / Jour</span>
          </div>
          <p className="text-base font-bold text-emerald-400">{fmtDist(Number(avgDailyKm))}/j</p>
        </div>

        <div className="bg-black/50 p-3 rounded-xl border border-white/5 space-y-1">
          <div className="flex items-center space-x-1.5 text-zinc-400 text-[10px] uppercase">
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Pic Journalier</span>
          </div>
          <p className="text-base font-bold text-amber-300">+{fmtDist(maxDailyKm)}</p>
        </div>

        <div className="bg-black/50 p-3 rounded-xl border border-white/5 space-y-1">
          <div className="flex items-center space-x-1.5 text-zinc-400 text-[10px] uppercase">
            <TrendingUp className="w-3.5 h-3.5 text-purple-400" />
            <span>Progression 7j</span>
          </div>
          <p className="text-base font-bold text-purple-300">+{growthPercent}%</p>
        </div>
      </div>
    </div>
  );
};
