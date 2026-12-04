// Main in-game HUD. Layout: minimap + time/weather (top-left), notifications
// (top-centre), money + menus (top-right), GPS guidance, autopilot panel
// (right), cockpit (bottom-centre), trip info (bottom-left), controls help
// (bottom-right). Fast values come from the telemetry store.
import React, { useSyncExternalStore, useEffect, useState } from 'react';
import {
  Map as MapIcon, Trophy, Wrench, Music, Menu, BarChart3, Shield, User, Users, Sun, Moon, Sunrise, CloudRain, Snowflake, CloudFog,
  Navigation, X, ArrowLeft, ArrowRight, ArrowUp, Flag, Bot, Square, Activity, Pause, Play, Shuffle, Gauge, AlertTriangle,
  ArrowUpFromLine, ArrowDownToLine, Smartphone,
} from 'lucide-react';
import type { GameState } from '../types';
import { Minimap } from './hud/Minimap';
import { Cockpit } from './hud/Cockpit';
import { DriveAssists } from './hud/DriveAssists';
import { SensorRadar } from './hud/SensorRadar';
import { NY_SUMMIT_PRICE } from '../data/newYear';
import { useTelemetry } from '../systems/telemetry';
import { countClaimableChallenges } from '../data/challenges';
import { getAutopilotModule, getHoverboard } from '../data/hoverboards';
import { getChargerById } from '../data/curbChargers';
import { nextHighwayExit } from '../game/engine/RoutePlanner';
import { getBoardParts, getConditionLevel } from '../utils/stats';
import { hoverboardAudioPlayer } from '../utils/hoverboardAudioPlayer';
import { t } from '../utils/i18n';
import { mp } from '../multiplayer/service';
import { speedLimitAt } from '../data/speedLimits';
import { WASH_PRICE } from '../data/mountain';
import type { GameAction } from '../game/engine/InputManager';
import { upgradesOf } from '../utils/stats';
import { fmtDist, fmtMoney, fmtSpeed, metres, speedValue, toCurrency } from '../utils/units';
import { FREE_SPEED_DEFAULT } from '../game/engine/CameraController';
import { useHasTouch, useIsTouch } from '../utils/device';
import { appName } from './phone/apps';
import { useHudScale } from '../utils/hudScale';

type OpenTarget = 'shop' | 'map' | 'challenges' | 'station' | 'music' | 'stats' | 'pause' | 'insurance' | 'login' | 'charging' | 'multiplayer' | 'phone';

interface HUDProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onOpen: (m: OpenTarget) => void;
  stationName?: string;
  /** Same actions as the keys (e.g. the speed limit button = N). */
  onAction?: (a: GameAction) => void;
  /** The phone button: its badge (challenges to claim + multiplayer requests, a dot when the insurance or the credit ask for something), and whether it is out. */
  phoneBadge?: { count: number; dot: boolean };
  phoneOpen?: boolean;
  /** The camera turns round a hoverboard (TENZA Store): no HUD, its own keys on screen. */
  hidden?: boolean;
}

const toneClass: Record<string, string> = {
  info: 'border-cyan-400/50 text-cyan-100',
  success: 'border-emerald-400/60 text-emerald-100',
  warning: 'border-amber-400/60 text-amber-100',
  danger: 'border-rose-500/70 text-rose-100',
};

function formatDist(m: number) {
  return m >= 1000 ? fmtDist(m / 1000) : metres(m);
}

const PartBar: React.FC<{ label: string; value: number }> = ({ label, value }) => {
  const level = getConditionLevel(value);
  const color = level === 'excellent' ? 'bg-emerald-400' : level === 'good' ? 'bg-cyan-400' : level === 'average' ? 'bg-amber-400' : 'bg-rose-500';
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-14 text-white/45">{label}</span>
      <div className="w-16 h-1 bg-white/10 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.max(0, value)}%` }} />
      </div>
      <span className={level === 'critical' || level === 'failure' ? 'text-rose-300' : 'text-white/60'}>{Math.round(value)}%</span>
    </div>
  );
};

/** The HUD stays clear of notches and rounded screen corners. */
const SAFE_AREA: React.CSSProperties = {
  top: 'env(safe-area-inset-top)',
  right: 'env(safe-area-inset-right)',
  bottom: 'env(safe-area-inset-bottom)',
  left: 'env(safe-area-inset-left)',
};

export const HUD: React.FC<HUDProps> = ({ gameState, setGameState, onOpen, stationName, onAction, phoneBadge, phoneOpen, hidden }) => {
  const lang = gameState.language || 'fr';
  const scale = useHudScale();
  const tel = useTelemetry();
  const [music, setMusic] = useState(hoverboardAudioPlayer.getState());
  useEffect(() => hoverboardAudioPlayer.subscribe(() => setMusic(hoverboardAudioPlayer.getState())), []);

  const board = getHoverboard(gameState.equippedHoverboardId);
  const parts = getBoardParts(gameState);
  const claimable = countClaimableChallenges(gameState);
  const hour = gameState.timeOfDay ?? 12;
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  const isNight = hour >= 20 || hour < 6;
  const WeatherIcon = gameState.weather === 'rain' ? CloudRain : gameState.weather === 'snow' ? Snowflake : gameState.weather === 'fog' ? CloudFog : isNight ? Moon : hour < 10 ? Sunrise : Sun;
  const dailyKm = Math.max(0, gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? gameState.totalOdometerKm));
  // (touch mode: the keys mean nothing there; the gestures are in the tutorial and Pause › Controls)
  const touchMode = useIsTouch(gameState.settings?.touchControls);
  // (the board buttons: on every touch screen unless touch controls are switched off)
  const hasTouch = useHasTouch();
  const boardButtons = touchMode || (hasTouch && gameState.settings?.touchControls !== 'off');
  const showHint = (gameState.settings?.showControlsHint ?? true) && !touchMode;
  const interaction = gameState.nearbyInteraction;
  const ap = gameState.isAutopilotOn;
  const apModule = getAutopilotModule(gameState.autopilotModules, gameState.equippedHoverboardId, gameState.subscriptionTier);
  const nextExit = ap && tel.onHighway ? nextHighwayExit({ x: tel.x, z: tel.z, heading: tel.heading }) : null;
  const hasModule = Boolean(apModule);
  const mpState = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const mpHere = mpState.players.filter((pl) => pl.sameWorld).length;

  const cycleWeather = () => {
    const order = ['clear', 'rain', 'fog', 'snow'] as const;
    setGameState((p) => ({ ...p, weather: order[(order.indexOf(p.weather) + 1) % order.length] }));
  };

  const iconBtn = (key: string, icon: React.ReactNode, label: string, onClick: () => void, badge?: number, disabled = false, extra = '') => (
    <button
      key={key}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`touch-target relative w-9 h-9 rounded-xl border flex items-center justify-center transition-all ${extra} ${disabled ? 'bg-black/30 border-white/5 text-white/20 cursor-not-allowed' : 'bg-slate-950/70 border-white/10 text-white/80 hover:text-cyan-300 hover:border-cyan-400/60 hover:shadow-[0_0_14px_rgba(6,182,212,0.35)]'}`}
    >
      {icon}
      {badge ? <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center justify-center">{badge}</span> : null}
    </button>
  );

  // Looking at a hoverboard: nothing of the HUD
  if (hidden) return null;
  // Free camera: no HUD either, only the keys of the free mode (and, on a touch screen, a way out)
  if (gameState.isFreeCam) {
    return (
      <div className="absolute inset-0 pointer-events-none z-20 select-none" style={SAFE_AREA}>
        <div data-testid="freecam-banner" className="absolute top-3 left-1/2 -translate-x-1/2 w-max max-w-[min(40rem,calc(100%-2rem))] px-3 py-2 rounded-xl bg-slate-950/80 border border-cyan-400/50 text-center">
          <div className="text-xs font-black tracking-widest text-cyan-200">
            🎥 {t('freecam_title', lang)} · {t('freecam_speed', lang, { speed: fmtSpeed((gameState.freeCamSpeed ?? FREE_SPEED_DEFAULT) * 3.6) })} · <span className="text-amber-200">{t('freecam_locked', lang)}</span>
          </div>
          {!touchMode && <div className="text-[11px] text-white/75 mt-0.5">{t('freecam_help', lang)}</div>}
          {boardButtons && (
            <button type="button" data-testid="freecam-exit" onClick={() => onAction?.('freeCam')} className="touch-target pointer-events-auto mt-1.5 px-3 py-1 rounded-lg bg-cyan-500/85 text-black text-[11px] font-black uppercase tracking-wide">
              {t('freecam_exit', lang)}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    // (inside the notches and rounded corners of phones: env(safe-area-inset-*))
    <div className="absolute inset-0 pointer-events-none z-20 select-none" style={SAFE_AREA}>
      {/* Weather / speed overlays */}
      {gameState.weather === 'rain' && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(30,58,138,0.25)_100%)]" />}
      {gameState.weather === 'snow' && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(226,240,255,0.16)_100%)] pointer-events-none" />}
      {gameState.weather === 'fog' && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(148,163,184,0.18)_100%)]" />}
      {tel.overdriveActive && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(217,70,239,0.18)_100%)] animate-pulse" />}

      {/* TOP LEFT: minimap + clock */}
      <div className="absolute top-3 left-3 flex flex-col gap-2 short:top-1 short:left-1 short:scale-[0.7] short:origin-top-left narrow:top-1 narrow:left-1 narrow:scale-[0.62] narrow:origin-top-left">
        <Minimap
          gameState={gameState}
          onOpenMap={() => onOpen('map')}
          onSetWaypoint={(wp) => setGameState((p) => ({ ...p, pinnedWaypoint: wp }))}
        />
        <div className="pointer-events-auto flex items-center gap-1.5 text-[11px] font-mono">
          <span className="px-2 py-1 rounded-lg bg-slate-950/70 border border-white/10 text-white/80">{String(hh).padStart(2, '0')}:{String(mm).padStart(2, '0')} · {t('day_short', lang)}{gameState.currentInGameDay || 1}</span>
          <button onClick={cycleWeather} title={t('weather_toggle', lang)} className="px-2 py-1 rounded-lg bg-slate-950/70 border border-white/10 text-white/80 hover:text-cyan-300 flex items-center gap-1">
            <WeatherIcon className="w-3.5 h-3.5" /> {t(`weather_${String(gameState.weather).toLowerCase()}`, lang)}
          </button>
          <button
            onClick={() => setGameState((p) => ({ ...p, isDayNightAutoCycle: !p.isDayNightAutoCycle }))}
            title={t('time_auto_toggle', lang)}
            className={`px-2 py-1 rounded-lg border ${gameState.isDayNightAutoCycle ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200' : 'bg-slate-950/70 border-white/10 text-white/50'}`}
          >
            {gameState.isDayNightAutoCycle ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
        {(() => {
          // the ground's grip and the snow / mud on the board (shown when it matters)
          const g = gameState.boardGrime?.[gameState.equippedHoverboardId];
          const grip = gameState.groundGrip ?? 1;
          const snow = g?.snow ?? 0, mud = g?.dirt ?? 0;
          if (grip > 0.93 && snow < 0.05 && mud < 0.05) return null;
          return (
            <div className="pointer-events-auto flex items-center gap-1.5 text-[11px] font-mono" title={t('hud_grime_hint', lang)} data-testid="hud-grime">
              {grip <= 0.93 && <span className={`px-2 py-1 rounded-lg border ${grip < 0.7 ? 'bg-sky-500/20 border-sky-300/50 text-sky-100' : 'bg-slate-950/70 border-white/10 text-white/80'}`}>🛞 {t('hud_grip', lang)} {Math.round(grip * 100)}%</span>}
              {snow >= 0.05 && <span className="px-2 py-1 rounded-lg bg-slate-950/70 border border-white/10 text-white/85">❄ {t('hud_snow', lang)} {Math.round(snow * 100)}%</span>}
              {mud >= 0.05 && <span className="px-2 py-1 rounded-lg bg-amber-900/40 border border-amber-500/40 text-amber-100">🟤 {t('hud_mud', lang)} {Math.round(mud * 100)}%</span>}
            </div>
          );
        })()}
        {gameState.settings?.showFps && (
          <div className="pointer-events-none text-[10px] font-mono text-white/60 bg-black/50 rounded-lg px-2 py-1 leading-tight">
            <div>{tel.fps} FPS · {tel.drawCalls} draws</div>
            <div>{(tel.triangles / 1000).toFixed(0)}k tris · {tel.vehicles} 🚗 · {tel.pedestrians} 🚶</div>
            <div>G {tel.impactG.toFixed(1)} · lat {tel.lateralG.toFixed(2)}g · {tel.surface}</div>
            <div>x {tel.x.toFixed(0)} z {tel.z.toFixed(0)} · ↕{tel.heightAboveGround.toFixed(2)}m</div>
          </div>
        )}
      </div>

      {/* TOP CENTRE: notifications + GPS */}
      <div className="absolute top-28 xl:top-3 short:top-12 short:scale-90 short:origin-top left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[min(560px,calc(100vw-420px))] xl:w-[min(560px,calc(100vw-760px))] narrow:top-[11rem] narrow:w-[calc(100vw-1rem)]">
        {(gameState.notifications || []).map((n) => (
          <div key={n.id} className={`w-full text-center text-xs font-semibold px-4 py-2 rounded-xl bg-slate-950/85 backdrop-blur border ${toneClass[n.tone]} shadow-lg animate-[fadeIn_0.25s_ease-out]`}>
            {n.text}
          </div>
        ))}
        {gameState.pinnedWaypoint && (
          <div className="pointer-events-auto flex items-center gap-3 px-3 py-1.5 rounded-xl bg-slate-950/85 border border-amber-400/50 text-amber-100 text-xs">
            {tel.navNextTurn === 'left' ? <ArrowLeft className="w-5 h-5 text-amber-300" /> : tel.navNextTurn === 'right' ? <ArrowRight className="w-5 h-5 text-amber-300" /> : tel.navNextTurn === 'arrive' ? <Flag className="w-5 h-5 text-amber-300" /> : <ArrowUp className="w-5 h-5 text-amber-300" />}
            <div className="leading-tight">
              <div className="font-bold">{tel.navNextTurn ? t(`nav_${tel.navNextTurn}`, lang, { dist: formatDist(tel.navDistToTurn) }) : t('nav_computing', lang)}</div>
              <div className="text-[10px] text-amber-200/60 font-mono">{gameState.pinnedWaypoint.name || 'GPS'} · {t('nav_remaining', lang)} {formatDist(tel.navRemaining)}</div>
            </div>
            <button onClick={() => setGameState((p) => ({ ...p, pinnedWaypoint: null }))} className="ml-1 w-6 h-6 rounded-md bg-white/5 hover:bg-rose-500/30 flex items-center justify-center" title={t('clear_waypoint', lang)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* TOP RIGHT: money + menus */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2 short:top-1 short:right-1 short:scale-[0.8] short:origin-top-right narrow:top-1 narrow:right-1 narrow:scale-[0.85] narrow:origin-top-right">
        <div className="pointer-events-auto flex items-center gap-2">
          <button onClick={() => onOpen('login')} className="h-9 px-3 rounded-xl bg-slate-950/70 border border-white/10 text-white/80 hover:border-cyan-400/60 flex items-center gap-1.5 text-xs">
            <User className="w-3.5 h-3.5" /> {gameState.currentUserAccount || t('guest', lang)}
          </button>
          <div className="h-9 px-3 rounded-xl bg-slate-950/80 border border-amber-400/40 text-amber-300 font-mono font-bold flex items-center text-sm shadow-[0_0_16px_rgba(245,158,11,0.18)]">
            {fmtMoney(gameState.money, { cents: toCurrency(gameState.money) < 1000 })}
          </div>
        </div>
        <div className="pointer-events-auto flex gap-1.5">
          {gameState.settings?.classicHudButtons ? (
            <>
              {/* (Pause › Settings › Interface: the former row of menus, named as the phone's apps) */}
              {iconBtn('map', <MapIcon className="w-4 h-4" />, `${appName('map')} [M]`, () => onOpen('map'))}
              {iconBtn('challenges', <Trophy className="w-4 h-4" />, appName('challenges'), () => onOpen('challenges'), claimable, false, 'narrow:hidden')}
              {iconBtn('station', <Wrench className="w-4 h-4" />, stationName ? `${appName('station')} — ${stationName}` : `${appName('station')} · ${t('station_far', lang)}`, () => onOpen('station'), undefined, !gameState.isNearServiceStation, 'narrow:hidden')}
              {iconBtn('stats', <BarChart3 className="w-4 h-4" />, appName('stats'), () => onOpen('stats'), undefined, false, 'narrow:hidden')}
              {iconBtn('insurance', <Shield className="w-4 h-4" />, appName('insurance'), () => onOpen('insurance'), undefined, false, 'narrow:hidden')}
              {iconBtn('music', <Music className="w-4 h-4" />, `${appName('music')} [G]`, () => onOpen('music'), undefined, false, 'narrow:hidden')}
              {iconBtn('multiplayer', <Users className={`w-4 h-4 ${mpState.status === 'online' ? 'text-emerald-300' : ''}`} />,
                mpState.status === 'online' ? `${appName('crew')} · ${t('mp_hud', lang, { n: mpHere + 1 })}` : appName('crew'),
                () => onOpen('multiplayer'), mpState.incoming.length || (mpState.status === 'online' ? mpHere : 0), false, 'narrow:hidden')}
            </>
          ) : (
            // The phone: every menu is one of its apps (Tab / ²)
            <button onClick={() => onOpen('phone')} title={`${t('phone', lang)} [Tab / ²]`} aria-label={t('phone', lang)} aria-pressed={Boolean(phoneOpen)} data-testid="hud-phone"
              className={`touch-target relative h-9 px-2.5 rounded-xl border flex items-center gap-1.5 text-xs font-bold transition-all ${phoneOpen ? 'bg-cyan-400 text-slate-950 border-cyan-200' : 'bg-slate-950/70 border-cyan-400/40 text-cyan-100 hover:border-cyan-300 hover:shadow-[0_0_14px_rgba(6,182,212,0.35)]'}`}>
              <Smartphone className="w-4 h-4" />
              <span className="short:hidden narrow:hidden">{t('phone', lang)}</span>
              {phoneBadge?.count ? <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center justify-center">{phoneBadge.count}</span>
                : phoneBadge?.dot ? <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-slate-950" /> : null}
            </button>
          )}
          {iconBtn('pause', <Menu className="w-4 h-4" />, `${t('menu', lang)} [${t('key_esc', lang)}]`, () => onOpen('pause'))}
        </div>
        {music.isPlaying && music.currentTrack && (
          <button onClick={() => onOpen('music')} className="pointer-events-auto text-[10px] font-mono text-fuchsia-200/80 bg-black/50 border border-fuchsia-400/20 rounded-lg px-2 py-1 max-w-56 truncate">
            ♪ {music.currentTrack.title}
          </button>
        )}
      </div>

      {/* RIGHT: autopilot panel */}
      {ap && (
        <div className={`pointer-events-auto absolute right-3 top-1/2 -translate-y-1/2 w-60 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-2xl ${touchMode ? 'short:hidden narrow:hidden' : ''} bg-slate-950/85 backdrop-blur border border-emerald-400/40 p-3 text-xs shadow-[0_0_24px_rgba(16,185,129,0.2)]`}>
          <div className="flex items-center justify-between mb-1">
            <span className="flex items-center gap-1.5 font-bold text-emerald-300"><Bot className="w-4 h-4" /> {t('autopilot', lang).toUpperCase()} · {t('active', lang).toUpperCase()}</span>
            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200">{(apModule || '').toUpperCase()}</span>
          </div>
          <div className={`text-[11px] mb-1 ${tel.autopilotBlocked ? 'text-rose-200 font-bold' : 'text-white/70'}`}>{t(gameState.autopilotStatusMsg || 'ap_status_city', lang)}</div>
          {/* What this module does (Basic < Advanced < Pro) */}
          <div className="text-[9px] leading-snug text-emerald-100/55 mb-2">{t(`ap_mod_${apModule || 'basic'}_short`, lang)}</div>
          <SensorRadar gaps={tel.apSensors} people={tel.apSensorPeople} blind={tel.blindSpots} lang={lang} />
          <div className="flex items-center justify-between font-mono text-[10px] text-white/50 mb-2">
            <span>{t('target', lang)} {fmtSpeed(tel.autopilotTargetKmh)}</span>
            <span>{t(tel.onHighway ? 'cruise_hw' : 'cruise_city', lang)} {fmtSpeed(tel.onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh)} (−1 / +1)</span>
          </div>
          {/* Speed of the signs (town / highway), only when asked */}
          <button onClick={() => onAction?.('speedLimit')}
            className="w-full mb-2 py-1.5 px-2 rounded-lg border text-[10px] font-bold flex items-center justify-between gap-1 bg-white/5 border-white/10 text-white/80 hover:border-rose-300/60">
            <span className="flex items-center gap-1"><Gauge className="w-3 h-3" />{t('ap_limit_btn', lang)} [N]</span>
            <span className="w-6 h-6 rounded-full bg-white border-[3px] border-rose-600 text-black text-[9px] font-black flex items-center justify-center tabular-nums">{Math.round(speedValue(speedLimitAt(tel.x, tel.z)))}</span>
          </button>
          {!tel.onHighway && !gameState.pinnedWaypoint && (
            <div className="grid grid-cols-3 gap-1 mb-2">
              {(['left', null, 'right'] as const).map((d) => (
                <button
                  key={String(d)}
                  onClick={() => setGameState((p) => ({ ...p, autopilotQueuedTurn: d }))}
                  className={`py-1.5 rounded-lg border text-[10px] font-bold flex items-center justify-center gap-1 ${gameState.autopilotQueuedTurn === d ? 'bg-emerald-500/30 border-emerald-400 text-emerald-100' : 'bg-white/5 border-white/10 text-white/70'}`}
                >
                  {d === 'left' ? <><ArrowLeft className="w-3 h-3" />A</> : d === 'right' ? <>D<ArrowRight className="w-3 h-3" /></> : <ArrowUp className="w-3 h-3" />}
                </button>
              ))}
            </div>
          )}
          {!tel.onHighway && !gameState.pinnedWaypoint && (
            // U: take the highway by the quickest ramp, then on along it
            <button
              onClick={() => setGameState((p) => ({ ...p, autopilotHighwayEntryQueued: !p.autopilotHighwayEntryQueued, autopilotQueuedTurn: null }))}
              className={`w-full mb-2 py-1.5 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${gameState.autopilotHighwayEntryQueued ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-white/5 border-white/10 text-white/75'}`}
            >
              <ArrowUp className="w-3 h-3 rotate-45" />{t(gameState.autopilotHighwayEntryQueued ? 'ap_entry_queued' : 'ap_entry_btn', lang)} [U]
            </button>
          )}
          {apModule === 'pro' && !gameState.pinnedWaypoint && (
            // Balade automatique: the autopilot picks its own turns, only when asked
            <button onClick={() => setGameState((p) => ({ ...p, autopilotRoam: !p.autopilotRoam, autopilotQueuedTurn: null }))}
              className={`w-full mb-2 py-1.5 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 ${gameState.autopilotRoam ? 'bg-violet-500/25 border-violet-400 text-violet-100' : 'bg-white/5 border-white/10 text-white/70'}`}>
              <Shuffle className="w-3 h-3" />{t(gameState.autopilotRoam ? 'ap_roam_on' : 'ap_roam_off', lang)}
            </button>
          )}
          {!tel.onHighway && apModule !== 'basic' && (
            // Town lane (Z / X): hover lanes (two-way) and car lanes
            <div className="mb-2">
              <div className="flex justify-between text-[9px] text-white/40 mb-0.5"><span>[Z] ←</span><span>→ [X]</span></div>
              <div className="grid grid-cols-4 gap-1">
                {(['hoverLeft', 'inner', 'outer', 'hover'] as const).map((l) => (
                  <button
                    key={l}
                    title={t(`city_lane_${l}`, lang)}
                    onClick={() => setGameState((p) => ({ ...p, autopilotCityLane: l }))}
                    className={`py-1 rounded-lg border text-[9px] font-bold ${(gameState.autopilotCityLane ?? 'outer') === l ? (l.startsWith('hover') ? 'bg-sky-500/30 border-sky-400 text-sky-100' : 'bg-emerald-500/30 border-emerald-400 text-emerald-100') : l.startsWith('hover') ? 'bg-sky-500/5 border-sky-400/20 text-sky-200/70' : 'bg-white/5 border-white/10 text-white/60'}`}
                  >
                    {t(`lane_c_${l}`, lang)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {tel.onHighway && apModule !== 'basic' && (
            // Two lanes a way (never astride both): the autopilot stays in the one picked
            <div className="grid grid-cols-2 gap-1 mb-2">
              {(['left', 'right'] as const).map((l) => (
                <button key={l} onClick={() => setGameState((p) => ({ ...p, highwayLane: l }))} className={`py-1 rounded-lg border text-[10px] ${(gameState.highwayLane === 'left' ? 'left' : 'right') === l ? 'bg-emerald-500/30 border-emerald-400 text-emerald-100' : 'bg-white/5 border-white/10 text-white/60'}`}>
                  {t(`lane_${l}`, lang)}
                </button>
              ))}
            </div>
          )}
          {nextExit && !gameState.pinnedWaypoint && (
            <button
              onClick={() => setGameState((p) => ({ ...p, autopilotHighwayExitQueued: !p.autopilotHighwayExitQueued }))}
              className={`w-full mb-2 py-1.5 px-2 rounded-lg border text-[10px] font-bold flex items-center justify-between gap-1 ${gameState.autopilotHighwayExitQueued ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-white/5 border-white/10 text-white/75'}`}
            >
              <span className="flex items-center gap-1"><ArrowRight className="w-3 h-3 rotate-45" />{t(gameState.autopilotHighwayExitQueued ? 'ap_exit_queued' : 'ap_exit_btn', lang)} [X]</span>
              <span className="font-mono">{t(`ramp_${nextExit.k}`, lang)} · {metres(nextExit.dist)}</span>
            </button>
          )}
          <label className="block text-[10px] text-white/50 mb-1">{t('safety_distance', lang)} : {metres(gameState.autopilotSafetyDistance ?? 20)}</label>
          <input
            type="range" min={5} max={60} step={5} value={gameState.autopilotSafetyDistance ?? 20}
            onChange={(e) => setGameState((p) => ({ ...p, autopilotSafetyDistance: Number(e.target.value) }))}
            className="w-full accent-emerald-400 mb-2"
          />
          <button onClick={() => setGameState((p) => ({ ...p, isAutopilotOn: false, autopilotQueuedTurn: null }))} className="w-full py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 font-bold flex items-center justify-center gap-1">
            <Square className="w-3 h-3" /> {t('ap_stop', lang)} [P]
          </button>
        </div>
      )}

      {/* CENTRE: interaction prompt & status */}
      <div className="absolute bottom-40 short:bottom-28 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        {tel.ragdoll && (
          <div className="px-4 py-2 rounded-xl bg-rose-600/25 border border-rose-400/60 text-rose-100 text-sm font-bold animate-pulse">{t('pilot_ragdoll', lang)}</div>
        )}
        {ap && tel.autopilotBlocked && !tel.ragdoll && (
          <div role="alert" className="px-4 py-2 rounded-xl bg-rose-600/35 border-2 border-rose-400 text-rose-50 text-sm font-black animate-pulse flex items-center gap-2 shadow-[0_0_24px_rgba(244,63,94,0.45)]">
            <AlertTriangle className="w-4 h-4" />{t('ap_blocked_banner', lang)}
          </div>
        )}
        {gameState.isCharging && (
          <div className="px-4 py-2 rounded-xl bg-emerald-600/20 border border-emerald-400/60 text-emerald-100 text-xs font-bold">
            ⚡ {t('charging', lang)} {Math.round((gameState.chargingProgress ?? 0) * 100)}%
          </div>
        )}
        {interaction && !tel.ragdoll && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-950/85 border border-cyan-400/50 text-sm text-white shadow-[0_0_18px_rgba(6,182,212,0.3)]">
            {interaction.label !== 'arriving' && !touchMode && <kbd className="px-2 py-0.5 rounded-md bg-cyan-400 text-black font-black text-xs">E</kbd>}
            <span>
              {interaction.kind === 'npc' && t('prompt_talk', lang, { name: interaction.label })}
              {interaction.kind === 'station' && t(getChargerById(interaction.id)?.type === 'curb' ? 'prompt_curb' : 'prompt_station', lang, { name: interaction.label })}
              {interaction.kind === 'board' && t(interaction.label === 'mount' ? 'prompt_mount' : interaction.label === 'arriving' ? 'prompt_arriving' : 'prompt_summon', lang)}
              {interaction.kind === 'nyStand' && t('ny_stand_prompt', lang, { price: fmtMoney(NY_SUMMIT_PRICE, { cents: false }) })}
              {interaction.kind === 'wash' && (interaction.label === 'washing' ? t('prompt_washing', lang) : t('prompt_wash', lang, { name: interaction.label, price: fmtMoney(WASH_PRICE) }))}
              {interaction.kind === 'store' && (interaction.id?.startsWith('board:')
                ? t('st_prompt_board', lang, { name: getHoverboard(Number(interaction.id.slice(6))).name })
                : t(`st_prompt_${interaction.id}`, lang))}
            </span>
          </div>
        )}
        {!interaction && gameState.isMounted && !tel.ragdoll && tel.speedKmh < 1 && showHint && (
          <div className="text-[10px] font-mono text-white/40">{t('prompt_dismount', lang)}</div>
        )}
      </div>

      {/* TOP (phone / tablet): cruise control, autopilot, lane keeping, and the set speed */}
      {boardButtons && gameState.isMounted && !gameState.isFreeCam && !tel.ragdoll && (
        <DriveAssists gameState={gameState} setGameState={setGameState} onAction={onAction} lang={lang} onHighway={tel.onHighway} scale={scale} />
      )}

      {/* LEFT EDGE (phone / tablet, any touch screen): a big round get on / off button (power: in the phone) */}
      {boardButtons && !gameState.isFreeCam && !tel.ragdoll && (() => {
        const arriving = interaction?.kind === 'board' && interaction.label === 'arriving';
        const round = 'touch-target pointer-events-auto rounded-full border-2 flex flex-col items-center justify-center gap-0.5 font-black uppercase tracking-wide backdrop-blur active:scale-95 transition-transform shadow-[0_0_18px_rgba(0,0,0,0.45)]';
        return (
          <div style={{ transform: `translateY(-50%) scale(${scale})`, transformOrigin: gameState.settings?.touchLeftHanded ? 'right center' : 'left center' }} className={`absolute ${gameState.settings?.touchLeftHanded ? 'right-3' : 'left-3'} top-[60%] tiny:top-[69%] -translate-y-1/2 flex flex-col items-center gap-3 short:gap-2 tiny:gap-1.5`} data-testid="board-buttons">
            {gameState.isMounted ? (
              <button type="button" data-testid="btn-dismount" onClick={() => onAction?.('boardDismount')}
                className={`${round} w-20 h-20 short:w-[4.5rem] short:h-[4.5rem] text-[10px] bg-cyan-950/80 border-cyan-300/80 text-cyan-50`}>
                <ArrowDownToLine className="w-7 h-7" />{t('mbtn_dismount', lang)}
              </button>
            ) : (
              <button type="button" data-testid="btn-mount" disabled={arriving} onClick={() => onAction?.('boardMountHere')}
                className={`${round} w-20 h-20 short:w-[4.5rem] short:h-[4.5rem] text-[10px] bg-cyan-500/85 border-cyan-200 text-black disabled:opacity-40`}>
                <ArrowUpFromLine className="w-7 h-7" />{t('mbtn_mount', lang)}
              </button>
            )}
          </div>
        );
      })()}

      {/* BOTTOM CENTRE: cockpit */}
      {/* (on foot there is no dashboard) */}
      {gameState.isMounted && (
        <div className={boardButtons ? 'absolute bottom-1 left-1/2' : 'absolute bottom-3 left-1/2 -translate-x-1/2 short:bottom-0 short:scale-[0.72] short:origin-bottom narrow:bottom-1 narrow:scale-[0.74] narrow:origin-bottom'}
          style={boardButtons ? { transform: `translateX(-50%) scale(${Math.min(1, scale)})`, transformOrigin: 'bottom center' } : undefined}>
          <Cockpit gameState={gameState} setGameState={setGameState} />
        </div>
      )}

      {/* BOTTOM LEFT: trip + board */}
      {gameState.isMounted && (
      <div className="absolute bottom-3 left-3 pointer-events-none hidden lg:block [@media(max-height:600px)]:hidden">
        <div className="bg-slate-950/70 backdrop-blur border border-white/10 rounded-2xl px-3 py-2 text-[10px] font-mono text-white/70 space-y-1 w-60">
          <div className="flex items-center justify-between">
            <span className="text-cyan-200 font-bold truncate">{board.name}</span>
            <span className="text-white/40">{board.badge}</span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-center">
            <div><div className="text-white/40">{t('session', lang)}</div><div className="text-white">{fmtDist(gameState.sessionDistanceKm, 2)}</div></div>
            <div><div className="text-white/40">{t('today', lang)}</div><div className="text-white">{fmtDist(dailyKm, 2)}</div></div>
            <div><div className="text-white/40">{t('total', lang)}</div><div className="text-white">{fmtDist(gameState.totalOdometerKm)}</div></div>
          </div>
          {!board.isIndestructible && (
            <div className="pt-1 border-t border-white/10 space-y-0.5">
              <PartBar label={t('part_thruster', lang)} value={parts.thruster} />
              <PartBar label={t('part_levitation', lang)} value={parts.levitation} />
              <PartBar label={t('part_coupling', lang)} value={parts.coupling} />
            </div>
          )}
          {gameState.balanceLossCount ? (
            <div className="text-amber-300/80 flex items-center gap-1"><Activity className="w-3 h-3" /> {t('falls_count', lang, { n: gameState.balanceLossCount, max: upgradesOf(gameState).gyroAntiFall ? 25 : 15 })}</div>
          ) : null}
        </div>
      </div>
      )}

      {/* BOTTOM RIGHT: controls */}
      {showHint && (
        <div className="absolute bottom-3 right-3 pointer-events-none hidden xl:block [@media(max-height:680px)]:hidden bg-slate-950/65 backdrop-blur border border-white/10 rounded-2xl px-3 py-2 text-[10px] text-white/60 font-mono leading-relaxed w-60">
          <div className="text-cyan-200/80 font-bold mb-0.5">{t('controls', lang)} <span className="text-white/30">[H]</span></div>
          {gameState.isMounted ? (
            <>
              <div><b className="text-white/80">{t('ctl_wheel', lang)}</b> {t(gameState.isRegenOn ? 'ctl_pedal' : 'ctl_lever', lang)} · <b className="text-white/80">{t('ctl_click_lr', lang)}</b> {t('ctl_steer', lang)}</div>
              <div><b className="text-white/80">{t('key_shift', lang)}</b> Overdrive · <b className="text-white/80">{t('key_space', lang)}</b> {t('ctl_jump', lang)} · <b className="text-white/80">E</b> {t('ctl_interact', lang)}</div>
              <div><b className="text-white/80">{t('ctl_wheel_click', lang)}</b> {t('ctl_lever_click', lang)}</div>
              <div><b className="text-white/80">R</b> {t('cruise', lang)} · <b className="text-white/80">P P</b> {t('autopilot', lang)}{hasModule ? '' : ' 🔒'} · <b className="text-white/80">X</b> {t('ap_exit_btn', lang)} · <b className="text-white/80">V</b> {t('ctl_mode', lang)}</div>
              <div><b className="text-white/80">L</b> {t('ctl_lights', lang)} · <b className="text-white/80">M</b> {t('map', lang)} · <b className="text-white/80">C</b> {t('ctl_view', lang)} · <b className="text-white/80">N</b> {t('ctl_speed_limit_short', lang)}</div>
              <div><b className="text-white/80">;</b> {t('ctl_mouse_toggle', lang)}</div>
            </>
          ) : (
            <>
              <div><b className="text-white/80">ZQSD/WASD</b> {t('ctl_walk', lang)} · <b className="text-white/80">{t('key_shift', lang)}</b> {t('ctl_run', lang)}</div>
              <div><b className="text-white/80">E</b> {t('ctl_mount', lang)} · <b className="text-white/80">F</b> {t('ctl_power', lang)}</div>
              <div><b className="text-white/80">;</b> {t('ctl_mouse_toggle', lang)}</div>
            </>
          )}
          {ap && <div className="text-emerald-300/80"><Navigation className="inline w-3 h-3" /> A/D {t('ctl_ap_turns', lang)} · S {t('ctl_ap_brake', lang)}</div>}
        </div>
      )}
    </div>
  );
};
