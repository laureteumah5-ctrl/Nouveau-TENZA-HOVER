// « Horloge » (phone app): the game's time — the day/night cycle (set by
// hand) or the device's real time —, timers and a stopwatch (systems/clock).
import React, { useEffect, useState } from 'react';
import { Flag, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { t } from '../../utils/i18n';
import { notify } from '../../systems/GameRules';
import { phoneClock, phoneSettingsOf, uses24h } from '../../systems/Phone';
import { clock, fmtDuration, isNewYear2027Window, realHour, stopwatchMs, timerLeft, toHour, useClockData } from '../../systems/clock';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, Screen, Segmented } from './ui';

type Tab = 'time' | 'timer' | 'stopwatch';
const field = 'w-full min-h-11 px-3 rounded-xl bg-black/40 border border-white/15 text-[15px] font-mono text-white outline-none focus:border-indigo-300 text-center';

/** Re-render often while something runs. */
function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(iv);
  }, [ms]);
}

export const ClockApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [tab, setTab] = useState<Tab>('time');
  const data = useClockData();
  useTick(tab === 'stopwatch' ? 100 : 1000);
  const h24 = uses24h(lang, phoneSettingsOf(gs).clock24h);
  const live = (gs.settings?.clockMode ?? 'game') === 'live';
  const forced = isNewYear2027Window();

  // Setting the game's time by hand
  const cur = gs.timeOfDay ?? 12;
  const [hh, setHh] = useState(String(Math.floor(cur)).padStart(2, '0'));
  const [mm, setMm] = useState(String(Math.floor((cur % 1) * 60)).padStart(2, '0'));
  const setMode = (m: 'game' | 'live') => ctx.setGs((p) => ({
    ...p,
    settings: { ...p.settings!, clockMode: m },
    ...(m === 'live' ? { timeOfDay: realHour(), isDayNightAutoCycle: false } : { isDayNightAutoCycle: true }),
  }));
  const applyTime = () => {
    const h = Math.min(23, Math.max(0, Number(hh) || 0)), m = Math.min(59, Math.max(0, Number(mm) || 0));
    ctx.setGs((p) => notify({ ...p, timeOfDay: toHour(h, m) }, t('clk_time_set', lang, { time: phoneClock(toHour(h, m), h24) }), 'success'));
  };

  // A new timer
  const [tMin, setTMin] = useState('5');
  const [tSec, setTSec] = useState('00');
  const [tLabel, setTLabel] = useState('');
  const addTimer = (ms?: number) => {
    const d = ms ?? ((Number(tMin) || 0) * 60 + (Number(tSec) || 0)) * 1000;
    if (d >= 1000) clock.addTimer(d, tLabel.trim() || t('clk_timer', lang));
  };
  const sw = data.stopwatch;

  return (
    <Screen title={<AppTitle id="clock" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="clock-app">
        <Segmented value={tab} onChange={setTab} testId="clock-tabs"
          options={[{ id: 'time', label: t('clk_tab_time', lang) }, { id: 'timer', label: t('clk_tab_timer', lang) }, { id: 'stopwatch', label: t('clk_tab_stopwatch', lang) }]} />

        {tab === 'time' && (
          <>
            <Card className="text-center space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-white/50">{t(live || forced ? 'clk_live_time' : 'clk_game_time', lang)}</div>
              <div className="text-5xl font-black text-white tabular-nums tracking-tight" data-testid="clock-game-time">{phoneClock(cur, h24)}</div>
              <div className="text-[12px] text-white/55">{t('clk_day', lang, { n: gs.currentInGameDay || 1 })} · {t('clk_real', lang)} {new Date().toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}</div>
            </Card>
            {forced && <Card className="border-amber-300/50 bg-amber-400/10 text-[12px] text-amber-100">{t('clk_ny_forced', lang)}</Card>}
            <Card className="space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-white/55">{t('clk_mode', lang)}</div>
              <Segmented value={live || forced ? 'live' : 'game'} onChange={setMode} testId="clock-mode"
                options={[{ id: 'game', label: t('clk_mode_game', lang) }, { id: 'live', label: t('clk_mode_live', lang) }]} />
              <p className="text-[11px] text-white/55">{t(live || forced ? 'clk_mode_live_hint' : 'clk_mode_game_hint', lang)}</p>
            </Card>
            {!live && !forced && (
              <Card className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-white/55">{t('clk_set_time', lang)}</div>
                <div className="flex items-center gap-2">
                  <input value={hh} onChange={(e) => setHh(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" className={field} aria-label="HH" data-testid="clock-hh" />
                  <span className="text-xl font-black text-white">:</span>
                  <input value={mm} onChange={(e) => setMm(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" className={field} aria-label="MM" data-testid="clock-mm" />
                </div>
                <Btn className="w-full" onClick={applyTime} testId="clock-apply">{t('clk_apply', lang)}</Btn>
              </Card>
            )}
          </>
        )}

        {tab === 'timer' && (
          <>
            <Card className="space-y-2">
              <div className="grid grid-cols-4 gap-1.5">
                {[1, 5, 10, 30].map((m) => (
                  <button key={m} onClick={() => addTimer(m * 60000)} className="min-h-10 rounded-xl bg-white/[0.07] border border-white/10 text-[12px] font-bold text-white">{m} min</button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input value={tMin} onChange={(e) => setTMin(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" className={field} aria-label="min" />
                <span className="text-white/60 text-sm">min</span>
                <input value={tSec} onChange={(e) => setTSec(e.target.value.replace(/\D/g, '').slice(0, 2))} inputMode="numeric" className={field} aria-label="s" />
                <span className="text-white/60 text-sm">s</span>
              </div>
              <input value={tLabel} onChange={(e) => setTLabel(e.target.value)} maxLength={30} placeholder={t('clk_timer_label', lang)}
                className="w-full min-h-10 px-3 rounded-xl bg-black/40 border border-white/15 text-[13px] text-white outline-none" />
              <Btn className="w-full" onClick={() => addTimer()} testId="clock-add-timer"><Plus className="w-4 h-4" />{t('clk_timer_start', lang)}</Btn>
            </Card>
            {data.timers.map((tm) => {
              const left = timerLeft(tm);
              const paused = tm.endsAt == null;
              return (
                <Card key={tm.id} className={`flex items-center gap-2 ${tm.rung ? 'border-emerald-400/60 bg-emerald-500/10' : ''}`} testId="clock-timer">
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] text-white/55 truncate">{tm.label} · {fmtDuration(tm.durationMs)}</div>
                    <div className={`text-2xl font-black tabular-nums ${tm.rung ? 'text-emerald-300' : 'text-white'}`}>{tm.rung ? t('clk_timer_done', lang) : fmtDuration(left)}</div>
                  </div>
                  {!tm.rung && <button onClick={() => (paused ? clock.resumeTimer(tm.id) : clock.pauseTimer(tm.id))} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center" aria-label={paused ? 'play' : 'pause'}>{paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}</button>}
                  <button onClick={() => clock.restartTimer(tm.id)} className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center" aria-label="restart"><RotateCcw className="w-4 h-4" /></button>
                  <button onClick={() => clock.removeTimer(tm.id)} className="w-10 h-10 rounded-xl bg-rose-500/15 flex items-center justify-center text-rose-200" aria-label="delete"><Trash2 className="w-4 h-4" /></button>
                </Card>
              );
            })}
          </>
        )}

        {tab === 'stopwatch' && (
          <>
            <Card className="text-center">
              <div className="text-5xl font-black text-white tabular-nums tracking-tight py-3" data-testid="clock-stopwatch">{fmtDuration(stopwatchMs(sw), true)}</div>
              <div className="grid grid-cols-3 gap-2">
                <Btn variant="ghost" onClick={() => clock.resetStopwatch()} disabled={sw.startedAt != null || (!sw.accMs && !sw.laps.length)}><RotateCcw className="w-4 h-4" />{t('clk_reset', lang)}</Btn>
                <Btn variant="ghost" onClick={() => clock.lap()} disabled={sw.startedAt == null}><Flag className="w-4 h-4" />{t('clk_lap', lang)}</Btn>
                {sw.startedAt == null
                  ? <Btn onClick={() => clock.startStopwatch()} testId="clock-sw-start"><Play className="w-4 h-4" />{t('clk_start', lang)}</Btn>
                  : <Btn variant="amber" onClick={() => clock.pauseStopwatch()} testId="clock-sw-pause"><Pause className="w-4 h-4" />{t('clk_pause', lang)}</Btn>}
              </div>
            </Card>
            {sw.laps.length > 0 && (
              <Card className="divide-y divide-white/[0.06] !p-0">
                {sw.laps.map((l, i) => (
                  <div key={i} className="flex justify-between px-3 py-2 text-[13px]">
                    <span className="text-white/55">{t('clk_lap', lang)} {sw.laps.length - i}</span>
                    <span className="font-mono text-white tabular-nums">{fmtDuration(l, true)}</span>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </div>
    </Screen>
  );
};
