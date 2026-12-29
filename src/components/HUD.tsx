// Main in-game HUD. Layout: minimap + time/weather (top-left), notifications
// (top-centre), money + menus (top-right), GPS guidance, autopilot panel
// (right), cockpit (bottom-centre), trip info (bottom-left), controls help
// (bottom-right). Fast values come from the telemetry store.
import { homeShare } from '../game/homeShare';
import { homeTvScreen } from '../game/homeTvScreen';
import { phoneStatusBattery } from '../systems/phoneBattery';
import React, { useSyncExternalStore, useEffect, useState } from 'react';
import { OfflineBadge } from './PwaControls';
import {
  Map as MapIcon, Trophy, Wrench, Music, Menu, BarChart3, Shield, User, Users, Sun, Moon, Sunrise, CloudRain, CloudHail, Snowflake, CloudFog, Wind,
  Navigation, X, ArrowLeft, ArrowRight, ArrowUp, Flag, Bot, Square, Activity, Pause, Play, Shuffle, Gauge, AlertTriangle,
  ArrowUpFromLine, ArrowDownToLine, Smartphone, Heart, BadgeCheck, ScanEye, ChevronsUp, Hammer, Power, ThermometerSnowflake } from 'lucide-react';
import type { GameState } from '../types';
import { Minimap } from './hud/Minimap';
import { Cockpit } from './hud/Cockpit';
import { MetroPanel } from './hud/MetroPanel';
import { SpeedBanner } from './hud/SpeedBanner';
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
import { pilotOn, togglePilotView } from '../systems/tenzaPilot';
import { t } from '../utils/i18n';
import { mp } from '../multiplayer/service';
import { speedLimitAt } from '../data/speedLimits';
import { WASH_PRICE } from '../data/mountain';
import { METRO_FARE } from '../data/metro';
import { careBill } from '../systems/Hospital';
import { HURT_FROM, iceLayers, SHIVER_FROM } from '../systems/Climate';
import { YDE_WEATHERS, skyOver } from '../data/worlds';
import { WantedStars } from './hud/WantedStars';
import { LessonHud } from './PilotLesson';
import { PilotModes } from './hud/PilotModes';
import { PilotVision } from './hud/PilotVision';
import { showsSupporterBadge } from '../systems/Supporter';
import type { GameAction } from '../game/engine/InputManager';
import { upgradesOf } from '../utils/stats';
import { fmtDist, fmtMoney, fmtSpeed, fmtTemp, metres, speedValue, toCurrency } from '../utils/units';
import { FREE_SPEED_DEFAULT } from '../game/engine/CameraController';
import { useHasTouch, useIsTouch } from '../utils/device';
import { appName } from './phone/apps';
import { useHudScale } from '../utils/hudScale';
import { ESKATE_ID } from '../data/eskate';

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

/** Notifications: the same glass for all, their tone as a thin coloured edge on the left. */
const toneClass: Record<string, string> = {
  info: 'border-l-cyan-300/80',
  success: 'border-l-emerald-300/80',
  warning: 'border-l-amber-300/90 text-amber-50',
  danger: 'border-l-rose-400 text-rose-50',
};

function formatDist(m: number) {
  return m >= 1000 ? fmtDist(m / 1000) : metres(m);
}

const PartBar: React.FC<{ label: string; value: number }> = ({ label, value }) => {
  const level = getConditionLevel(value);
  const color = level === 'excellent' || level === 'good' ? 'bg-white/75' : level === 'average' ? 'bg-amber-300' : 'bg-rose-400';
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-16 text-white/45">{label}</span>
      <div className="flex-1 h-[3px] bg-white/10 rounded-full overflow-hidden">
        <div className={`h-full ${color}`} style={{ width: `${Math.max(0, value)}%` }} />
      </div>
      <span className={`w-8 text-right tabular-nums ${level === 'critical' || level === 'failure' ? 'text-rose-300' : 'text-white/55'}`}>{Math.round(value)}%</span>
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

/** Frost at the edges of the picture. */
const FROST = 'radial-gradient(ellipse at center, transparent 42%, rgba(186,226,250,0.26) 66%, rgba(232,246,255,0.85) 100%)';

export const HUD: React.FC<HUDProps> = ({ gameState, setGameState, onOpen, stationName, onAction, phoneBadge, phoneOpen, hidden }) => {
  const lang = gameState.language || 'fr';
  const phoneBat = phoneStatusBattery(gameState);
  const scale = useHudScale();
  const tel = useTelemetry();
  const [music, setMusic] = useState(hoverboardAudioPlayer.getState());
  useEffect(() => hoverboardAudioPlayer.subscribe(() => setMusic(hoverboardAudioPlayer.getState())), []);

  const board = getHoverboard(gameState.equippedHoverboardId);
  const isSkate = board.id === ESKATE_ID;
  const parts = getBoardParts(gameState);
  const climate = tel.climate, cold = climate?.cold ?? 0;
  const claimable = countClaimableChallenges(gameState);
  const hour = gameState.timeOfDay ?? 12;
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60);
  const isNight = hour >= 20 || hour < 6;
  // (Yaoundé has its own sky: a clear sky, rain or fog)
  const ydeSky = climate?.world === 'yaounde', sky = skyOver(climate?.world ?? 'tenza', gameState.weather);
  const WeatherIcon = sky === 'rain' ? CloudRain : sky === 'freezing' ? CloudHail : sky === 'blizzard' ? Wind : sky === 'snow' ? Snowflake : sky === 'fog' ? CloudFog : isNight ? Moon : hour < 10 ? Sunrise : Sun;
  const dailyKm = Math.max(0, gameState.totalOdometerKm - (gameState.dailyOdometerStartKm ?? gameState.totalOdometerKm));
  // (touch mode: the keys mean nothing there; the gestures are in the tutorial and Pause › Controls)
  const touchMode = useIsTouch(gameState.settings?.touchControls);
  // (the board buttons: on every touch screen unless touch controls are switched off)
  const hasTouch = useHasTouch();
  const boardButtons = touchMode || (hasTouch && gameState.settings?.touchControls !== 'off');
  const showHint = (gameState.settings?.showControlsHint ?? true) && !touchMode;
  const interaction = gameState.nearbyInteraction;
  /** On foot, what only the phone's TENZA app does: call the board (far), switch it on (off). */
  const boardInApp = interaction?.kind !== 'board' || interaction.id?.startsWith('out:') || interaction.label === 'arriving' ? null
    : interaction.label === 'summon' ? 'far' : gameState.isBoardPowered === false && !isSkate ? 'off' : null;
  /** The e-skate within reach, off: E (or the round button) switches it on. */
  const skateOff = isSkate && interaction?.kind === 'board' && interaction.label === 'mount' && !interaction.id?.startsWith('out:') && gameState.isBoardPowered === false;
  const ap = gameState.isAutopilotOn;
  const apModule = getAutopilotModule(gameState.equippedHoverboardId, gameState.subscriptionTier);
  const nextExit = ap && tel.onHighway ? nextHighwayExit({ x: tel.x, z: tel.z, heading: tel.heading }) : null;
  const hasModule = Boolean(apModule);
  const mpState = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const mpHere = mpState.players.filter((pl) => pl.sameWorld).length;

  // What the AI sees (its cameras and sensors), when the player opened it
  const visionOpen = Boolean(ap && pilotOn(gameState) && gameState.settings?.pilotView), visionIn = visionOpen && !touchMode && window.innerWidth <= 520;
  const vision = (className: string) => <PilotVision status={tel.tenzaPilot} lang={lang} onClose={() => setGameState(togglePilotView)} className={className} />;

  const cycleWeather = () => {
    const order = ydeSky ? YDE_WEATHERS : ['clear', 'rain', 'fog', 'snow', 'blizzard', 'freezing'] as const;
    setGameState((p) => ({ ...p, weather: order[(order.indexOf(ydeSky ? sky : p.weather) + 1) % order.length] }));
  };

  const iconBtn = (key: string, icon: React.ReactNode, label: string, onClick: () => void, badge?: number, disabled = false, extra = '') => (
    <button
      key={key}
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`touch-target hud-btn relative !px-0 w-9 ${extra}`}
    >
      {icon}
      {badge ? <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-white text-black text-[9px] font-bold flex items-center justify-center">{badge}</span> : null}
    </button>
  );

  // Looking at a hoverboard: nothing of the HUD
  if (hidden) return null;
  // Free camera: no HUD either, only the keys of the free mode (and, on a touch screen, a way out)
  if (gameState.isFreeCam) {
    return (
      <div className="absolute inset-0 pointer-events-none z-20 select-none" style={SAFE_AREA}>
        <div data-testid="freecam-banner" className="hud-glass absolute top-3 left-1/2 -translate-x-1/2 w-max max-w-[min(40rem,calc(100%-2rem))] px-3 py-2 rounded-xl text-center font-sans">
          <div className="text-xs font-semibold tracking-wide text-white">
            🎥 {t('freecam_title', lang)} · {t('freecam_speed', lang, { speed: fmtSpeed((gameState.freeCamSpeed ?? FREE_SPEED_DEFAULT) * 3.6) })} · <span className="text-amber-200">{t('freecam_locked', lang)}</span>
          </div>
          {!touchMode && <div className="text-[11px] text-white/75 mt-0.5">{t('freecam_help', lang)}</div>}
          {boardButtons && (
            <button type="button" data-testid="freecam-exit" onClick={() => onAction?.('freeCam')} className="touch-target pointer-events-auto mt-1.5 px-3 py-1 rounded-lg bg-white/90 text-black text-[11px] font-semibold uppercase tracking-wide">
              {t('freecam_exit', lang)}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    // (inside the notches and rounded corners of phones: env(safe-area-inset-*))
    <div className="absolute inset-0 pointer-events-none z-20 select-none font-sans" style={SAFE_AREA}>
      {/* Weather / speed overlays */}
      {sky === 'rain' && !tel.metro && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(30,58,138,0.25)_100%)]" />}
      {sky === 'freezing' && !tel.metro && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_52%,rgba(125,190,220,0.24)_100%)]" />}
      {/* (cold: frost creeps in from the edges) */}
      {cold > 0.2 && <div className="absolute inset-0 transition-opacity duration-700" data-testid="hud-frost" style={{ opacity: Math.min(1, (cold - 0.2) * 1.25), background: FROST }} />}
      {sky === 'blizzard' && !tel.metro && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,rgba(236,244,255,0.32)_100%)] pointer-events-none" />}
      {sky === 'snow' && !tel.metro && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(226,240,255,0.16)_100%)] pointer-events-none" />}
      {sky === 'fog' && !tel.metro && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(148,163,184,0.18)_100%)]" />}
      {tel.overdriveActive && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(217,70,239,0.18)_100%)] animate-pulse" />}

      <SpeedBanner lang={lang} />
      {tel.metro && <MetroPanel m={tel.metro} lang={lang} />}

      {/* TOP LEFT: minimap + clock */}
      <div className="absolute top-3 left-3 flex flex-col gap-2 short:top-1 short:left-1 short:scale-[0.7] short:origin-top-left narrow:top-1 narrow:left-1 narrow:scale-[0.62] narrow:origin-top-left">
        <Minimap
          gameState={gameState}
          onOpenMap={() => onOpen('map')}
          onSetWaypoint={(wp) => setGameState((p) => ({ ...p, pinnedWaypoint: wp }))}
        />
        <div className="pointer-events-auto flex items-center gap-1.5">
          <span className="hud-chip !text-white/85 tabular-nums">{String(hh).padStart(2, '0')}:{String(mm).padStart(2, '0')}<span className="text-white/35">{t('day_short', lang)}{gameState.currentInGameDay || 1}</span></span>
          <button onClick={cycleWeather} title={t('weather_toggle', lang)} className="hud-chip">
            <WeatherIcon className="w-3.5 h-3.5" /> {t(`weather_${String(sky).toLowerCase()}`, lang)}
            {climate && <span className="tabular-nums text-white" data-testid="hud-temp" style={climate.temp <= -10 ? { color: '#7dd3fc' } : undefined}>{fmtTemp(climate.temp)}</span>}
          </button>
          <button
            onClick={() => setGameState((p) => ({ ...p, isDayNightAutoCycle: !p.isDayNightAutoCycle }))}
            title={t('time_auto_toggle', lang)}
            data-on={Boolean(gameState.isDayNightAutoCycle)}
            className="hud-chip !px-2"
          >
            {gameState.isDayNightAutoCycle ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
        {/* The rider's health (systems/Hospital): falls hurt, Hôpital TENZA cares */}
        {(() => {
          const hp = Math.round(Math.max(0, Math.min(100, gameState.playerHealth ?? 100)));
          const col = hp > 60 ? '#4ade80' : hp > 30 ? '#facc15' : '#f87171';
          return (
            <div className="pointer-events-auto flex items-center gap-1.5" title={t('hud_health_hint', lang)} data-testid="hud-health">
              <span className="hud-chip tabular-nums" data-tone={hp <= 30 ? 'warn' : undefined}>
                <Heart className="w-3.5 h-3.5" style={{ color: col }} fill={col} />
                <span className="relative w-16 h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <span className="absolute inset-y-0 left-0 rounded-full transition-all duration-500" style={{ width: `${hp}%`, background: col }} />
                </span>
                {hp}%
              </span>
              {cold > SHIVER_FROM && <span className="hud-chip" data-tone={cold > HURT_FROM ? 'warn' : undefined} data-testid="hud-cold"><ThermometerSnowflake className="w-3.5 h-3.5 text-sky-300" />{t('hud_cold', lang)}</span>}
            </div>
          );
        })()}
        {(() => {
          // the ground's grip and the snow / mud on the board (shown when it matters)
          const g = gameState.boardGrime?.[gameState.equippedHoverboardId];
          const grip = gameState.groundGrip ?? 1;
          const snow = g?.snow ?? 0, mud = g?.dirt ?? 0, iced = g?.ice ?? 0;
          if (grip > 0.93 && snow < 0.05 && mud < 0.05 && iced < 0.05) return null;
          return (
            <div className="pointer-events-auto flex items-center gap-1.5" title={t('hud_grime_hint', lang)} data-testid="hud-grime">
              {grip <= 0.93 && <span className="hud-chip tabular-nums" data-tone={grip < 0.7 ? 'warn' : undefined}><span className="hud-dot" style={{ ['--dot' as string]: '#7dd3fc' } as React.CSSProperties} />{t('hud_grip', lang)} {Math.round(grip * 100)}%{gameState.groundSlick ? ` · ${t(gameState.groundSlick === 'slush' ? 'hud_slush' : gameState.groundSlick === 'ice' ? 'hud_ice' : 'hud_flooded', lang)}` : ''}</span>}
              {iced >= 0.05 && <span className="hud-chip tabular-nums"><span className="hud-dot" style={{ ['--dot' as string]: '#a5f3fc' } as React.CSSProperties} />{t('hud_iced', lang)} {iced > 1 ? `×${iceLayers(iced)}` : `${Math.round(iced * 100)}%`}</span>}
              {snow >= 0.05 && <span className="hud-chip tabular-nums"><span className="hud-dot" style={{ ['--dot' as string]: '#e2e8f0' } as React.CSSProperties} />{t('hud_snow', lang)} {Math.round(snow * 100)}%</span>}
              {mud >= 0.05 && <span className="hud-chip tabular-nums"><span className="hud-dot" style={{ ['--dot' as string]: '#b45309' } as React.CSSProperties} />{t('hud_mud', lang)} {Math.round(mud * 100)}%</span>}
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
      <div className="absolute z-10 top-28 xl:top-3 short:top-12 short:scale-90 short:origin-top left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 w-[min(560px,calc(100vw-420px))] xl:w-[min(560px,calc(100vw-760px))] narrow:top-[11rem] narrow:w-[calc(100vw-1rem)]">
        {(gameState.notifications || []).map((n) => (
          <div key={n.id} className={`hud-glass w-full text-center text-[12px] font-medium px-4 py-2 rounded-xl border-l-2 ${toneClass[n.tone]} animate-[fadeIn_0.25s_ease-out]`}>
            {n.text}
          </div>
        ))}
        {gameState.pinnedWaypoint && (
          <div className="hud-glass pointer-events-auto flex items-center gap-3 pl-3 pr-1.5 py-1.5 rounded-xl text-xs">
            {tel.navNextTurn === 'left' ? <ArrowLeft className="w-5 h-5 text-amber-300" /> : tel.navNextTurn === 'right' ? <ArrowRight className="w-5 h-5 text-amber-300" /> : tel.navNextTurn === 'arrive' ? <Flag className="w-5 h-5 text-amber-300" /> : <ArrowUp className="w-5 h-5 text-amber-300" />}
            <div className="leading-tight">
              <div className="font-semibold text-white">{tel.navNextTurn ? t(`nav_${tel.navNextTurn}`, lang, { dist: formatDist(tel.navDistToTurn) }) : t('nav_computing', lang)}</div>
              <div className="text-[10px] text-white/45 tabular-nums">{gameState.pinnedWaypoint.name || 'GPS'} · {t('nav_remaining', lang)} {formatDist(tel.navRemaining)}</div>
            </div>
            <button onClick={() => setGameState((p) => ({ ...p, pinnedWaypoint: null }))} className="ml-1 w-6 h-6 rounded-md text-white/50 hover:text-white hover:bg-white/10 flex items-center justify-center" title={t('clear_waypoint', lang)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <LessonHud lang={lang} />
      </div>

      {/* TOP RIGHT: money + menus */}
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2 short:top-1 short:right-1 short:scale-[0.8] short:origin-top-right narrow:top-1 narrow:right-1 narrow:scale-[0.85] narrow:origin-top-right">
        <div className="pointer-events-auto flex items-center gap-2">
          <OfflineBadge lang={lang} />
          <button onClick={() => onOpen('login')} className="hud-btn !text-[12px]">
            <User className="w-3.5 h-3.5" /> {gameState.currentUserAccount || t('guest', lang)}
            {showsSupporterBadge(gameState) && <BadgeCheck className="w-3.5 h-3.5 text-cyan-300" aria-label="Supporter" data-testid="hud-supporter-badge" />}
          </button>
          <div className="hud-btn !text-[13px] !font-semibold !text-white tabular-nums tracking-tight">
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
              data-on={Boolean(phoneOpen)} className="touch-target hud-btn relative">
              <Smartphone className="w-4 h-4" />
              <span className="short:hidden narrow:hidden">{t('phone', lang)}</span>
              {/* the phone's own battery: shown when not full, a bolt while it charges on the board */}
              {(phoneBat.pct < 100 || gameState.phoneDocked) && (
                <span className={`text-[10px] font-mono tabular-nums ${phoneBat.pct < 15 ? 'text-rose-300' : phoneBat.charging ? 'text-emerald-300' : 'text-white/60'}`} data-testid="hud-phone-battery">
                  {gameState.phoneDocked ? '⚡' : ''}{phoneBat.pct}%
                </span>
              )}
              {phoneBadge?.count ? <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-white text-black text-[9px] font-bold flex items-center justify-center shadow">{phoneBadge.count}</span>
                : phoneBadge?.dot ? <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 border border-slate-950" /> : null}
            </button>
          )}
          {iconBtn('pause', <Menu className="w-4 h-4" />, `${t('menu', lang)} [${t('key_esc', lang)}]`, () => onOpen('pause'))}
        </div>
        <WantedStars police={tel.police} lang={lang} />
        {music.isPlaying && music.currentTrack && (
          <button onClick={() => onOpen('music')} className="hud-chip pointer-events-auto max-w-56 truncate">
            ♪ {music.currentTrack.title}
          </button>
        )}
      </div>

      {/* RIGHT: autopilot panel */}
      {ap && (
        <div className={`hud-glass pointer-events-auto absolute right-3 top-24 ${visionIn ? 'bottom-40 max-h-[calc(100dvh-16rem)]' : 'bottom-3 max-h-[calc(100dvh-6.75rem)]'} my-auto h-fit w-56 overflow-y-auto rounded-2xl ${touchMode ? 'short:hidden narrow:hidden' : ''} p-3 text-xs`}>
          <div className="flex items-center justify-between mb-1.5">
            <span className="flex items-center gap-2 font-semibold text-white"><span className="hud-dot" style={{ ['--dot' as string]: '#34d399' } as React.CSSProperties} />{t('autopilot', lang)}</span>
            {/* (what this module does: in its tooltip) */}
            <span title={t(`ap_mod_${apModule || 'basic'}_short`, lang)} className="hud-label !text-[8.5px] px-1.5 py-0.5 rounded-md bg-white/[0.06]">{apModule || ''}</span>
          </div>
          <div className={`text-[11px] mb-2.5 ${tel.autopilotBlocked ? 'text-rose-200 font-semibold' : 'text-white/60'}`}>{t(gameState.autopilotStatusMsg || 'ap_status_city', lang)}</div>
          {/* TENZA PILOT: the trained model at the controls (Elite Ultra insurance only) */}
          <PilotModes gs={gameState} setGs={setGameState} lang={lang} />
          {apModule !== 'basic' && (
            // F: go past whoever is in front, then back in this lane
            <button onClick={() => onAction?.('autopilotPass')} data-testid="ap-pass" data-on={tel.passing > 0} className="hud-opt w-full mb-2 py-1.5 px-2 flex items-center gap-1">
              <ChevronsUp className="w-3 h-3" />{t(tel.passing === 2 ? 'ap_pass_on' : tel.passing ? 'ap_pass_wait' : 'ap_pass_btn', lang)} [F]
            </button>
          )}
          {pilotOn(gameState) && (
            <button data-testid="ap-pilot-view" onClick={() => setGameState(togglePilotView)} aria-pressed={Boolean(gameState.settings?.pilotView)} data-on={Boolean(gameState.settings?.pilotView)}
              className="hud-opt w-full mb-2 py-1.5 px-2 coarse:min-h-10 flex items-center gap-1">
              <ScanEye className="w-3 h-3" />{t('tp_view', lang)}
            </button>
          )}
          {/* (a narrow window: no room beside this panel; inside it, which then stops above the speed and scrolls) */}
          {visionIn && <div className="mb-2">{vision('')}</div>}
          <SensorRadar gaps={tel.apSensors} people={tel.apSensorPeople} blind={tel.blindSpots} lang={lang} />
          <div className="flex items-center justify-between text-[10px] text-white/45 tabular-nums mb-2">
            <span>{t('target', lang)} {fmtSpeed(tel.autopilotTargetKmh)}</span>
            <span>{t(tel.onHighway ? 'cruise_hw' : 'cruise_city', lang)} {fmtSpeed(tel.onHighway ? gameState.autopilotHighwayKmh ?? 110 : gameState.cruiseSpeedKmh)} (−1 / +1)</span>
          </div>
          {/* Speed of the signs (town / highway), only when asked */}
          <button onClick={() => onAction?.('speedLimit')}
            className="hud-opt w-full mb-2 py-1.5 px-2 flex items-center justify-between gap-1">
            <span className="flex items-center gap-1"><Gauge className="w-3 h-3" />{t('ap_limit_btn', lang)} [N]</span>
            <span className="w-6 h-6 rounded-full bg-white border-[3px] border-rose-600 text-black text-[9px] font-black flex items-center justify-center tabular-nums">{Math.round(speedValue(speedLimitAt(tel.x, tel.z)))}</span>
          </button>
          {!tel.onHighway && !gameState.pinnedWaypoint && (
            <div className="grid grid-cols-3 gap-1 mb-2">
              {(['left', null, 'right'] as const).map((d) => (
                <button
                  key={String(d)}
                  onClick={() => setGameState((p) => ({ ...p, autopilotQueuedTurn: d }))}
                  data-on={gameState.autopilotQueuedTurn === d} className="hud-opt py-1.5 flex items-center justify-center gap-1"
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
              data-on={Boolean(gameState.autopilotHighwayEntryQueued)} className="hud-opt w-full mb-2 py-1.5 px-2 flex items-center gap-1"
            >
              <ArrowUp className="w-3 h-3 rotate-45" />{t(gameState.autopilotHighwayEntryQueued ? 'ap_entry_queued' : 'ap_entry_btn', lang)} [U]
            </button>
          )}
          {apModule === 'pro' && !gameState.pinnedWaypoint && (
            // Balade automatique: the autopilot picks its own turns, only when asked
            <button onClick={() => setGameState((p) => ({ ...p, autopilotRoam: !p.autopilotRoam, autopilotQueuedTurn: null }))}
              data-on={Boolean(gameState.autopilotRoam)} className="hud-opt w-full mb-2 py-1.5 px-2 flex items-center gap-1">
              <Shuffle className="w-3 h-3" />{t(gameState.autopilotRoam ? 'ap_roam_on' : 'ap_roam_off', lang)}
            </button>
          )}
          {!tel.onHighway && apModule !== 'basic' && (
            // Town lane (Z / X): hover lanes (two-way) and car lanes
            <div className="mb-2">
              <div className="flex justify-between text-[9px] text-white/35 mb-1"><span>Z ←</span><span>→ X</span></div>
              <div className="grid grid-cols-4 gap-1">
                {(['hoverLeft', 'inner', 'outer', 'hover'] as const).map((l) => (
                  <button
                    key={l}
                    title={t(`city_lane_${l}`, lang)}
                    onClick={() => setGameState((p) => ({ ...p, autopilotCityLane: l }))}
                    data-on={(gameState.autopilotCityLane ?? 'outer') === l} className="hud-opt py-1 !text-[9px]"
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
                <button key={l} onClick={() => setGameState((p) => ({ ...p, highwayLane: l }))} data-on={(gameState.highwayLane === 'left' ? 'left' : 'right') === l} className="hud-opt py-1">
                  {t(`lane_${l}`, lang)}
                </button>
              ))}
            </div>
          )}
          {nextExit && !gameState.pinnedWaypoint && (
            <button
              onClick={() => setGameState((p) => ({ ...p, autopilotHighwayExitQueued: !p.autopilotHighwayExitQueued }))}
              data-on={Boolean(gameState.autopilotHighwayExitQueued)} className="hud-opt w-full mb-2 py-1.5 px-2 flex items-center justify-between gap-1"
            >
              <span className="flex items-center gap-1"><ArrowRight className="w-3 h-3 rotate-45" />{t(gameState.autopilotHighwayExitQueued ? 'ap_exit_queued' : 'ap_exit_btn', lang)} [X]</span>
              <span className="tabular-nums text-white/50">{t(`ramp_${nextExit.k}`, lang)} · {metres(nextExit.dist)}</span>
            </button>
          )}
          <label className="block text-[10px] text-white/45 mb-1">{t('safety_distance', lang)} : {metres(gameState.autopilotSafetyDistance ?? 20)}</label>
          <input
            type="range" min={5} max={60} step={5} value={gameState.autopilotSafetyDistance ?? 20}
            onChange={(e) => setGameState((p) => ({ ...p, autopilotSafetyDistance: Number(e.target.value) }))}
            className="w-full accent-white mb-2.5"
          />
          <button onClick={() => setGameState((p) => ({ ...p, isAutopilotOn: false, autopilotQueuedTurn: null }))} className="hud-opt w-full py-1.5 !text-[11px] !text-rose-200 hover:!bg-rose-500/20 flex items-center justify-center gap-1.5">
            <Square className="w-3 h-3" /> {t('ap_stop', lang)} [P]
          </button>
        </div>
      )}

      {/* What the AI sees (its cameras and sensors): beside the autopilot's panel, or alone where that one is hidden */}
      {visionOpen && !visionIn && vision(`hud-glass rounded-2xl p-2 w-[12.75rem] short:w-[11rem] absolute top-40 xl:top-24 short:top-[4.5rem] right-[15.25rem] ${touchMode ? 'short:right-2 narrow:right-2' : ''}`)}

      {/* CENTRE: interaction prompt & status */}
      <div className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 ${(tel.police?.arrest ?? 0) >= 1 ? 'bottom-6 short:bottom-3' : 'bottom-40 short:bottom-28'}`}>
        {tel.ragdoll && (
          <div className="hud-glass px-4 py-2 rounded-xl border-l-2 !border-l-rose-400 text-rose-50 text-[13px] font-semibold">{t('pilot_ragdoll', lang)}</div>
        )}
        {/* A red light ahead: a warning only (the rider keeps the controls) */}
        {tel.redLight && !tel.ragdoll && (
          <div role="alert" data-testid="hud-red-light" className="hud-glass px-4 py-2 rounded-xl border-l-2 !border-l-rose-500 text-[13px] font-semibold tracking-wide flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)] animate-pulse" />{t('red_light_warning', lang)}
          </div>
        )}
        {ap && tel.autopilotBlocked && !tel.ragdoll && (
          <div role="alert" className="hud-glass px-4 py-2 rounded-xl border-l-2 !border-l-rose-400 text-rose-50 text-[13px] font-semibold animate-pulse flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />{t('ap_blocked_banner', lang)}
          </div>
        )}
        {/* The police: a radar ahead (red when too fast for it), the arrest going on */}
        {tel.police?.radar && !(tel.police.arrest > 0) && gameState.isMounted && (
          <div data-testid="hud-radar" className={`hud-glass px-3 py-1.5 rounded-xl border-l-2 text-[12px] font-semibold tabular-nums flex items-center gap-2 ${tel.speedKmh > tel.police.radar.limit + 10 ? '!border-l-rose-400 text-rose-100 animate-pulse' : '!border-l-amber-300'}`}>
            📷 {t('hud_radar', lang, { dist: formatDist(tel.police.radar.dist) })}
            <span className="w-6 h-6 rounded-full bg-white border-[3px] border-rose-600 text-black text-[9px] font-black flex items-center justify-center">{Math.round(speedValue(tel.police.radar.limit))}</span>
          </div>
        )}
        {tel.police && tel.police.arrest > 0.05 && (
          <div role="alert" data-testid="hud-arrest" className="hud-glass px-4 py-2 rounded-xl border-l-2 !border-l-blue-400 text-[13px] font-semibold w-72">
            👮 {t(tel.police.arrest >= 1 ? 'hud_arrested' : 'hud_arrest', lang)}
            <div className="text-[11px] font-normal text-white/60">{t(tel.police.arrest >= 1 ? 'hud_arrested_hint' : 'hud_arrest_hint', lang)}</div>
            <div className="mt-1.5 h-1.5 rounded-full bg-white/15 overflow-hidden"><div className="h-full bg-blue-400" style={{ width: `${Math.round(tel.police.arrest * 100)}%` }} /></div>
          </div>
        )}
        {/* Visiting a home for sale: the time left (2:30 from the first step inside) */}
        {tel.homeVisitLeft != null && (
          <div data-testid="hud-visit" title={t('hud_visit_hint', lang)} className={`hud-glass px-4 py-2 rounded-xl border-l-2 text-[13px] font-semibold tabular-nums flex items-center gap-2 ${tel.homeVisitLeft < 30 ? '!border-l-amber-400 text-amber-100 animate-pulse' : '!border-l-sky-300'}`}>
            ⏱️ {t('hud_visit', lang)} {Math.floor(Math.ceil(tel.homeVisitLeft) / 60)}:{String(Math.ceil(tel.homeVisitLeft) % 60).padStart(2, '0')}
          </div>
        )}
        {gameState.isCharging && (
          <div className="hud-glass px-4 py-2 rounded-xl border-l-2 !border-l-emerald-300 text-[12px] font-medium tabular-nums">
            ⚡ {t('charging', lang)} {Math.round((gameState.chargingProgress ?? 0) * 100)}%
          </div>
        )}
        {interaction && !tel.ragdoll && (
          <div className="hud-glass pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px]">
            {interaction.label !== 'arriving' && !touchMode && <kbd className="hud-kbd">{boardInApp ? 'Tab' : interaction.kind === 'home' && !gameState.isMounted ? 'R' : 'E'}</kbd>}
            <span>
              {interaction.kind === 'npc' && t('prompt_talk', lang, { name: interaction.label })}
              {interaction.kind === 'station' && t(getChargerById(interaction.id)?.type === 'curb' ? 'prompt_curb' : 'prompt_station', lang, { name: interaction.label })}
              {interaction.kind === 'board' && interaction.id?.startsWith('out:') && t('prompt_take_out', lang, { name: interaction.label })}
              {interaction.kind === 'board' && !interaction.id?.startsWith('out:') && t((boardInApp === 'off' || skateOff ? 'prompt_power' : interaction.label === 'mount' ? 'prompt_mount' : interaction.label === 'arriving' ? 'prompt_arriving' : 'prompt_summon') + (isSkate ? '_skate' : ''), lang)}
              {interaction.kind === 'home' && t(`home_${interaction.id === 'tv' && homeTvScreen.on ? 'tv_remote' : interaction.id === 'guest_tv' && homeTvScreen.shared !== null ? 'guest_tv_on' : interaction.id}`, lang, { name: interaction.id === 'guest_tv' || interaction.id === 'bell' ? homeShare.here?.name ?? interaction.label : interaction.label })}
              {interaction.kind === 'hospital' && ((gameState.playerHealth ?? 100) >= 100 ? t('prompt_hospital_fine', lang) : t('prompt_hospital', lang, { price: fmtMoney(careBill(gameState)?.total ?? 0) }))}
              {interaction.kind === 'metro' && t(`metro_${interaction.id}`, lang, { name: interaction.label, price: fmtMoney(METRO_FARE, { cents: false }) })}
              {interaction.kind === 'police' && t('prompt_police', lang)}
              {interaction.kind === 'airport' && `✈ ${t('prompt_airport', lang)}`}
              {interaction.kind === 'ice' && t('prompt_ice', lang, { n: interaction.label })}
              {interaction.kind === 'nyStand' && t('ny_stand_prompt', lang, { price: fmtMoney(NY_SUMMIT_PRICE, { cents: false }) })}
              {interaction.kind === 'wash' && (interaction.label === 'washing' ? t('prompt_washing', lang) : t('prompt_wash', lang, { name: interaction.label, price: fmtMoney(WASH_PRICE) }))}
              {interaction.kind === 'store' && (interaction.id?.startsWith('board:')
                ? t('st_prompt_board', lang, { name: getHoverboard(Number(interaction.id.slice(6))).name })
                : t(`st_prompt_${interaction.id}`, lang))}
            </span>
          </div>
        )}
        {!interaction && gameState.isMounted && !tel.ragdoll && tel.speedKmh < 1 && showHint && (
          <div className="text-[10px] text-white/35">{t('prompt_dismount', lang)}</div>
        )}
      </div>

      {/* TOP (phone / tablet): cruise control, autopilot, lane keeping, and the set speed */}
      {boardButtons && gameState.isMounted && !gameState.isFreeCam && !tel.ragdoll && (
        <DriveAssists gameState={gameState} setGameState={setGameState} onAction={onAction} lang={lang} onHighway={tel.onHighway} scale={scale} passing={tel.passing} />
      )}

      {/* LEFT EDGE (phone / tablet, any touch screen): a big round get on / off button (power: in the phone) */}
      {boardButtons && !gameState.isFreeCam && !tel.ragdoll && !tel.metro && (() => {
        const arriving = interaction?.kind === 'board' && interaction.label === 'arriving';
        const round = 'touch-target hud-glass pointer-events-auto rounded-full flex flex-col items-center justify-center gap-0.5 font-semibold uppercase tracking-wider active:scale-95 transition-transform';
        return (
          <div style={{ transform: `translateY(-50%) scale(${scale})`, transformOrigin: gameState.settings?.touchLeftHanded ? 'right center' : 'left center' }} className={`absolute ${gameState.settings?.touchLeftHanded ? 'right-3' : 'left-3'} top-[60%] tiny:top-[69%] -translate-y-1/2 flex flex-col items-center gap-3 short:gap-2 tiny:gap-1.5`} data-testid="board-buttons">
            {gameState.isMounted ? (
              <button type="button" data-testid="btn-dismount" onClick={() => onAction?.('boardDismount')}
                className={`${round} w-20 h-20 short:w-[4.5rem] short:h-[4.5rem] text-[9px]`}>
                <ArrowDownToLine className="w-7 h-7" />{t('mbtn_dismount', lang)}
              </button>
            ) : (
              <button type="button" data-testid="btn-mount" disabled={arriving} onClick={() => onAction?.('boardMountHere')}
                className={`${round} w-20 h-20 short:w-[4.5rem] short:h-[4.5rem] text-[9px] !bg-white/90 !text-black disabled:opacity-40`}>
                {interaction?.kind === 'ice' ? <Hammer className="w-7 h-7" /> : boardInApp ? <Smartphone className="w-7 h-7" /> : skateOff ? <Power className="w-7 h-7" /> : <ArrowUpFromLine className="w-7 h-7" />}{t(interaction?.kind === 'ice' ? 'mbtn_ice' : boardInApp === 'far' ? 'tz_summon' : boardInApp || skateOff ? 'tz_unlock' : 'mbtn_mount', lang)}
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
        <div className="hud-glass rounded-2xl px-3 py-2.5 text-[10px] text-white/70 space-y-2 w-56">
          <div className="leading-tight">
            <div className="text-[12px] font-semibold text-white truncate">{board.name}</div>
            {board.badge && <div className="text-[9px] text-white/40 truncate">{board.badge}</div>}
          </div>
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div className="min-w-0"><div className="text-[9px] text-white/40 truncate">{t('session', lang)}</div><div className="text-white/90">{fmtDist(gameState.sessionDistanceKm, 2)}</div></div>
            <div className="min-w-0"><div className="text-[9px] text-white/40 truncate">{t('today', lang)}</div><div className="text-white/90">{fmtDist(dailyKm, 2)}</div></div>
            <div className="min-w-0"><div className="text-[9px] text-white/40 truncate">{t('total', lang)}</div><div className="text-white/90">{fmtDist(gameState.totalOdometerKm)}</div></div>
          </div>
          {!board.isIndestructible && (
            <div className="pt-2 border-t border-white/[0.07] space-y-1">
              <PartBar label={t('part_thruster', lang)} value={parts.thruster} />
              <PartBar label={t('part_levitation', lang)} value={parts.levitation} />
              <PartBar label={t('part_coupling', lang)} value={parts.coupling} />
            </div>
          )}
          {gameState.balanceLossCount ? (
            <div className="text-amber-200/80 flex items-center gap-1"><Activity className="w-3 h-3" /> {t('falls_count', lang, { n: gameState.balanceLossCount, max: upgradesOf(gameState).gyroAntiFall ? 25 : 15 })}</div>
          ) : null}
        </div>
      </div>
      )}

      {/* BOTTOM RIGHT: controls */}
      {showHint && (
        <div className="hud-glass absolute bottom-3 right-3 pointer-events-none hidden xl:block [@media(max-height:680px)]:hidden rounded-2xl px-3 py-2.5 text-[10px] !text-white/50 leading-relaxed w-60">
          <div className="hud-label mb-1">{t('controls', lang)} · H</div>
          {gameState.isMounted ? (
            <>
              <div><b className="text-white/85 font-medium">{t('ctl_wheel', lang)}</b> {t(gameState.isRegenOn ? 'ctl_pedal' : 'ctl_lever', lang)} · <b className="text-white/85 font-medium">{t('ctl_click_lr', lang)}</b> {t('ctl_steer', lang)}</div>
              <div><b className="text-white/85 font-medium">{t('key_shift', lang)}</b> Overdrive · <b className="text-white/85 font-medium">{t('key_space', lang)}</b> {t('ctl_jump', lang)} · <b className="text-white/85 font-medium">E</b> {t('ctl_interact', lang)}</div>
              <div><b className="text-white/85 font-medium">{t('ctl_wheel_click', lang)}</b> {t('ctl_lever_click', lang)}</div>
              <div><b className="text-white/85 font-medium">R</b> {t('cruise', lang)} · <b className="text-white/85 font-medium">P P</b> {t('autopilot', lang)}{apModule !== 'basic' && ap ? <> · <b className="text-white/85 font-medium">F</b> {t('ctl_pass', lang)}</> : null}{hasModule ? '' : ' 🔒'} · <b className="text-white/85 font-medium">X</b> {t('ap_exit_btn', lang)} · <b className="text-white/85 font-medium">V</b> {t('ctl_mode', lang)}</div>
              <div><b className="text-white/85 font-medium">L</b> {t('ctl_lights', lang)} · <b className="text-white/85 font-medium">M</b> {t('map', lang)} · <b className="text-white/85 font-medium">C</b> {t('ctl_view', lang)} · <b className="text-white/85 font-medium">N</b> {t('ctl_speed_limit_short', lang)}</div>
              <div><b className="text-white/85 font-medium">;</b> {t('ctl_mouse_toggle', lang)}</div>
            </>
          ) : (
            <>
              <div><b className="text-white/85 font-medium">ZQSD/WASD</b> {t('ctl_walk', lang)} · <b className="text-white/85 font-medium">{t('key_shift', lang)}</b> {t('ctl_run', lang)}</div>
              <div><b className="text-white/85 font-medium">E</b> {t(isSkate ? 'ctl_mount_skate' : 'ctl_mount', lang)}</div>
              <div><b className="text-white/85 font-medium">Tab</b> {t('ctl_tenza_board', lang)}</div>
              {gameState.ownedHome != null && <div><b className="text-white/85 font-medium">R</b> {t('ctl_home', lang)}</div>}
              <div><b className="text-white/85 font-medium">;</b> {t('ctl_mouse_toggle', lang)}</div>
            </>
          )}
          {ap && <div className="text-white/60"><Navigation className="inline w-3 h-3" /> A/D {t('ctl_ap_turns', lang)} · S {t('ctl_ap_brake', lang)}</div>}
        </div>
      )}
    </div>
  );
};
