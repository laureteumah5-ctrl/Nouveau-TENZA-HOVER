// « Météo » (phone app): the weather in progress — sky, temperature, what it
// feels like, wind, roads, ponds, how cold one is —, then the coming hours and
// days (utils/weatherSchedule forecast: the same draws the sky will follow).
import React, { useMemo, useSyncExternalStore } from 'react';
import { CloudFog, CloudHail, CloudRain, HeartPulse, Moon, Route, Snowflake, Sun, Waves, Wind, type LucideIcon } from 'lucide-react';
import { t } from '../../utils/i18n';
import { getHoverboard } from '../../data/hoverboards';
import { mp } from '../../multiplayer/service';
import { hoverExposure } from '../../systems/Grime';
import { useTelemetry } from '../../systems/telemetry';
import { HURT_FROM, SHIVER_FROM, TEMP_MAX, TEMP_MIN, naturalTemp, skyTemp } from '../../systems/Climate';
import { forecast, gameHour, type HourAhead } from '../../utils/weatherSchedule';
import { DKR_TEMP_MAX, DKR_TEMP_MIN, YDE_TEMP_MAX, YDE_TEMP_MIN, dakarTemp, skyOver, yaoundeTemp } from '../../data/worlds';
import { phoneClock, phoneSettingsOf, uses24h } from '../../systems/Phone';
import { fmtSpeed, fmtTemp } from '../../utils/units';
import type { WeatherType } from '../../types';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Card, Row, Screen, Section } from './ui';

const nightAt = (hour: number) => hour >= 20 || hour < 6;
export function weatherIcon(w: WeatherType, hour: number): LucideIcon {
  return w === 'rain' ? CloudRain : w === 'freezing' ? CloudHail : w === 'snow' ? Snowflake : w === 'blizzard' ? Wind : w === 'fog' ? CloudFog : nightAt(hour) ? Moon : Sun;
}
/** The sky behind the weather in progress, and the icon's colour. */
const SKY: Record<WeatherType, [string, string]> = {
  clear: ['from-sky-500/70 via-sky-600/45 to-indigo-900/40', 'text-amber-300'],
  rain: ['from-slate-600/80 via-blue-900/60 to-slate-900/50', 'text-sky-300'],
  freezing: ['from-cyan-700/75 via-slate-700/60 to-slate-900/50', 'text-cyan-200'],
  fog: ['from-slate-500/70 via-slate-600/55 to-slate-800/45', 'text-slate-200'],
  snow: ['from-slate-400/70 via-sky-800/50 to-slate-900/45', 'text-white'],
  blizzard: ['from-slate-300/65 via-slate-600/60 to-slate-900/50', 'text-white'],
};
const NIGHT = 'from-indigo-900/80 via-slate-900/60 to-slate-950/50';

export const WeatherApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const tel = useTelemetry();
  const net = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const online = net.status === 'online';
  const c = tel.climate;
  const hour = gs.timeOfDay ?? 12, day = c?.day ?? gs.currentInGameDay ?? 1;
  const seed = online ? `world:${net.me.world}` : 'solo';
  // (Yaoundé and Dakar share a clear sky, rain or fog; Dakar stays 20 … 30 °C)
  const world = c?.world ?? 'tenza', yde = world === 'yaounde', dkr = world === 'dakar', warmCity = yde || dkr;
  const weather = skyOver(world, (gs.weather ?? 'clear') as WeatherType);
  const h24 = uses24h(lang, phoneSettingsOf(gs).clock24h);
  const auto = online || Boolean(gs.settings?.dynamicWeather);
  const h = Math.floor(hour);
  // (worked out once an hour of the game)
  const raw = (gs.weather ?? 'clear') as WeatherType;
  const ahead = useMemo(() => {
    const list = forecast({ day, hour, weather: raw, since: gs.blizzardSince ?? gameHour(day, hour), seed, hours: 72, auto });
    if (!warmCity) return list;
    return list.map((a) => {
      const w = skyOver(world, a.weather, a.slot);
      return { ...a, weather: w, temp: dkr ? dakarTemp(a.day, a.hour, w) : yaoundeTemp(a.day, a.hour, w) };
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, h, raw, seed, auto, gs.blizzardSince, warmCity, world, dkr]);
  const temp = c?.temp ?? (dkr ? dakarTemp(day, hour, weather) : yde ? yaoundeTemp(day, hour, weather) : skyTemp(naturalTemp(day, hour, seed), weather));
  const next = ahead.find((a) => a.weather !== weather);
  const days = useMemo(() => {
    const by = new Map<number, HourAhead[]>();
    for (const a of ahead) by.set(a.day, [...(by.get(a.day) ?? []), a]);
    return [...by].filter(([, list]) => list.length >= 6).slice(0, 3).map(([n, list]) => {
      const count = new Map<WeatherType, number>();
      for (const a of list) count.set(a.weather, (count.get(a.weather) ?? 0) + 1);
      const most = [...count].sort((a, b) => b[1] - a[1])[0][0];
      return { day: n, weather: most, min: Math.min(...list.map((a) => a.temp)), max: Math.max(...list.map((a) => a.temp)) };
    });
  }, [ahead]);

  const Icon = weatherIcon(weather, hour);
  const [sky, ink] = SKY[weather];
  const name = t(`weather_${weather}`, lang);
  const cold = c?.cold ?? 0, felt = c?.felt ?? temp, ice = c?.boardIce ?? 0;
  // (its fans do not touch the ground: neither ice nor snow nor water makes it slide)
  const board = getHoverboard(gs.equippedHoverboardId);
  const clear = !board.wheelInches && hoverExposure(board.floatingHeightCm) === 0;
  const tips = [...new Set([
    weather === 'freezing' ? 'freezing' : weather === 'blizzard' ? 'blizzard' : null,
    c?.road === 'ice' ? 'ice' : null,
    felt < -12 ? 'cold' : null,
    weather === 'snow' || weather === 'fog' ? weather : weather === 'rain' && c?.road !== 'ice' ? 'rain' : null,
  ].filter((k): k is string => k !== null).map((k) => (clear && (k === 'ice' || k === 'snow' || k === 'rain') ? 'high' : k)))];
  const clockAt = (at: number) => phoneClock(at, h24);

  return (
    <Screen title={<AppTitle id="weather" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="pb-4" data-testid="weather-app">
        <div className="p-3 pb-0">
          <div className={`rounded-2xl border border-white/15 bg-gradient-to-b ${weather === 'clear' && nightAt(hour) ? NIGHT : sky} px-4 py-4`}>
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/70">{t('wx_now', lang)}</div>
            {/* (sizes from the card's width: the phone is narrow on a small screen) */}
            <div className="mt-1" style={{ containerType: 'inline-size' }}><div className="flex items-center gap-2">
              <Icon style={{ width: 'min(56px, 34cqw)', height: 'min(56px, 34cqw)' }} className={`shrink-0 ${weather === 'clear' && nightAt(hour) ? 'text-indigo-200' : ink}`} strokeWidth={1.6} />
              <div className="min-w-0 flex-1 text-right">
                <div className="leading-none font-black text-white tabular-nums tracking-tight" style={{ fontSize: 'min(44px, 24cqw)' }} data-testid="weather-temp">{fmtTemp(temp)}</div>
                <div className="mt-1 text-[12px] text-white/75 tabular-nums">{t('wx_felt', lang, { t: fmtTemp(felt) })}</div>
              </div>
            </div></div>
            <div className="mt-2 text-[20px] leading-tight font-black text-white" data-testid="weather-now">{name}</div>
            <div className="text-[12px] text-white/70">{t('clk_day', lang, { n: day })} · {clockAt(hour)}</div>
            <div className="mt-2 text-[12px] font-semibold text-white/85" data-testid="weather-next">
              {next ? t('wx_next', lang, { w: t(`weather_${next.weather}`, lang), h: clockAt(next.hour) + (next.day !== day ? ` (${t('clk_day', lang, { n: next.day })})` : '') }) : t('wx_steady', lang)}
            </div>
          </div>
        </div>

        {(tips.length ? tips : ['clear']).slice(0, 2).map((k) => (
          <div key={k} className="px-3 pt-2"><Card className="text-[12px] leading-snug text-white/85">{t(`wx_tip_${k}`, lang)}</Card></div>
        ))}

        <Section>
          <Row icon={<Wind className="w-4 h-4" />} label={t('wx_wind', lang)} value={fmtSpeed(c?.wind ?? 0)} />
          <Row icon={<Route className="w-4 h-4" />} label={t('wx_road', lang)} value={t(`wx_road_${c?.road ?? 'dry'}`, lang)} testId="weather-road" />
          <Row icon={<Waves className="w-4 h-4" />} label={t('wx_pond', lang)} desc={t(c?.pondIce ? 'wx_pond_ice' : 'wx_pond_water', lang)} />
          <Row icon={<HeartPulse className="w-4 h-4" />} label={t('wx_you', lang)} desc={t(cold > HURT_FROM ? 'wx_you_hurt' : cold > SHIVER_FROM ? 'wx_you_shiver' : 'wx_you_ok', lang)} />
          {ice > 0.12 && <Row icon={<Snowflake className="w-4 h-4" />} label={t('wx_board', lang)} desc={ice >= 0.5 && !gs.isMounted ? t('wx_board_stuck', lang) : t('wx_board_icy', lang, { p: Math.round(ice * 100) })} />}
        </Section>

        <h3 className="px-4 pt-4 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/70">{t('wx_hours', lang)}</h3>
        <div className="px-3 flex gap-1.5 overflow-x-auto tz-phone-scroll pb-1" data-testid="weather-hours">
          {[{ day, hour: h, weather, temp }, ...ahead.slice(0, 14)].map((a, i) => {
            const I = weatherIcon(a.weather, a.hour);
            return (
              <div key={i} className={`shrink-0 w-[54px] rounded-xl border px-1 py-2 flex flex-col items-center gap-1 ${i ? 'bg-white/[0.06] border-white/10' : 'bg-cyan-400/15 border-cyan-300/40'}`} title={t(`weather_${a.weather}`, lang)}>
                <span className="text-[10px] text-white/65 tabular-nums whitespace-nowrap">{i ? clockAt(a.hour) : t('wx_nowish', lang)}</span>
                <I className={`w-5 h-5 ${a.weather === 'clear' && nightAt(a.hour) ? 'text-indigo-200' : SKY[a.weather][1]}`} />
                <span className="text-[12px] font-bold text-white tabular-nums">{fmtTemp(a.temp)}</span>
              </div>
            );
          })}
        </div>

        <Section title={t('wx_days', lang)} note={`${t('wx_note', lang, { min: fmtTemp(dkr ? DKR_TEMP_MIN : yde ? YDE_TEMP_MIN : TEMP_MIN), max: fmtTemp(dkr ? DKR_TEMP_MAX : yde ? YDE_TEMP_MAX : TEMP_MAX) })}${auto ? '' : ` ${t('wx_manual', lang)}`}`}>
          {days.map((d) => {
            const I = weatherIcon(d.weather, 12);
            return (
              <Row key={d.day} icon={<I className={`w-4 h-4 ${SKY[d.weather][1]}`} />} label={d.day === day ? t('wx_today', lang) : t('wx_day', lang, { n: d.day })} desc={t(`weather_${d.weather}`, lang)}
                value={<span className="tabular-nums"><span className="text-sky-300">{fmtTemp(d.min)}</span> / <span className="text-amber-200">{fmtTemp(d.max)}</span></span>} />
            );
          })}
        </Section>
      </div>
    </Screen>
  );
};
