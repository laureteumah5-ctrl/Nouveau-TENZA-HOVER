import { prefsFromState, roundSpeedKmh } from './utils/units';
import { setBeforeRestart } from './pwa/registerSW';
import type { CloudGrant } from './systems/CloudAccounts';
import { isAdminName } from './systems/admins';
import { recordMoney } from './systems/moneyLog';
import { isNewYearWindow, menuPlaylist } from './data/music';
import { christmasTheme } from './components/christmas';
import { clock, isNewYear2027Window, realHour } from './systems/clock';
import { NewYearCountdown } from './components/NewYearCountdown';
import { noteGameFinished } from './pwa/install';
import { InstallToast } from './components/PwaControls';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GameState, WeatherType } from './types';
import { Game3D } from './game/Game3D';
import type { GameEngine, EngineEvent, SimTick } from './game/engine/GameEngine';
import type { GameAction } from './game/engine/InputManager';
import { hoverColorOf } from './components/HoverColorSettings';
import { HUD } from './components/HUD';
import { ChatBox } from './components/hud/ChatBox';
import { BigMapModal } from './components/BigMapModal';
import { ChallengesModal } from './components/ChallengesModal';
import { TutorialModal } from './components/TutorialModal';
import { ServiceStationModal } from './components/ServiceStationModal';
import { ChargingTerminalModal } from './components/ChargingTerminalModal';
import { PcNoticeModal } from './components/PcNoticeModal';
import { GestureTutorial, GhostHints, RotateOverlay, useFullscreenOnFirstTap, usePortraitBlock } from './components/MobileShell';
import { PadSteerGauge, RadialMenu, TouchpadHints, TouchpadPrompt, TouchpadTutorial, controlModeOf, settingsForMode } from './components/TouchpadShell';
import { haptic, hardwareHint, isPhone, isTouchDevice, useIsTouch } from './utils/device';
import { Phone } from './components/phone/Phone';
import { usePhone } from './components/phone/usePhone';
import type { PhoneLayout, PhoneTarget, ShopTab } from './components/phone/PhoneContext';
import { fpPhoneScreen } from './game/fpPhoneScreen';
import { homeTvScreen } from './game/homeTvScreen';
import { homeShare } from './game/homeShare';
import { homeTvSync } from './game/homeTvSync';
import { PHONE_APP_IDS, appBadges, phoneButtonBadge, pushNotifications, type PhoneAppId, type PhoneNotif } from './systems/Phone';
import { addTrip, finishTrip, liveTrip, startTrip, tripTick } from './systems/Trips';
import { countClaimableChallenges } from './data/challenges';
import { WorldLoading, WorldModal } from './components/WorldModal';
import { skyOver, worldAt, type WorldId } from './data/worlds';
import { touchDefaultQuality, deviceQuality } from './game/engine/quality';
import { PauseModal } from './components/PauseModal';
import { LoginModal } from './components/LoginModal';
import { NpcDialogModal } from './components/NpcDialogModal';
import { IntroScreen } from './components/IntroScreen';
import { DailyRewardModal } from './components/DailyRewardModal';
import { audioEngine } from './utils/audio';
import { hoverboardAudioPlayer } from './utils/hoverboardAudioPlayer';
import { menuMusic } from './utils/menuMusic';
import { MenuMusicBar } from './components/MenuMusicBar';
import { CITY_LANES, cityLaneAt, highwayOffset, isOnHighwayCarriageway, nextHighwayExit, planRoute } from './game/engine/RoutePlanner';
import { processOfflineSubscriptionCheck } from './utils/subscriptions';
import { setStoredLanguage, t } from './utils/i18n';
import { getAutopilotModule, getHoverboard } from './data/hoverboards';
import { NyIntroVideo } from './components/NyIntroVideo';
import { NY_ID, nyPhase } from './data/newYear';
import { ESKATE_ID, skateModeOf, skateSettingsOf } from './data/eskate';
import { getChargerById } from './data/curbChargers';
import { getEffectiveStats } from './utils/stats';
import { createDefaultGameState, deleteSave, loadGame, saveGame } from './systems/SaveSystem';
import { closeSite } from './utils/closeSite';
import { fmtDist, fmtMoney } from './utils/units';
import { WASH_PRICE } from './data/mountain';
import { METRO_FARE } from './data/metro';
import { applyShop } from './systems/shopApply';
import { cleanBoardsOut, moveBoardsOut, swapOutBoard } from './systems/BoardsOut';
import { markNewsSeen, newsSince } from './systems/whatsNew';
import { onPolice } from './systems/policeNotices';
import { burnBoard, careBill, deferBill, fallInjury, fineBill, hospitalBill, injure, payBillNow, playerHealth, repairBill } from './systems/Hospital';
import { BillModal } from './components/BillModal';
import { deleteUserAccount, getStoredCurrentUser, noteRemoved, removeDuplicateLocalAccounts, setStoredCurrentUser, takeLegacyAccountSave } from './systems/AccountSystem';
import { getLink, readLocalSave } from './systems/CloudAccounts';
import {
  applyCollect, applyDailyReset, buyNewYearAtSummit, DAILY_REWARD, applyFall, applyImpact, applySimTick, autopilotSpeedRange, chargingStep, endTestDrive, notify, rideTopSpeedKmh, startTestDrive,
  stepCruiseSpeed, switchHoverboard, testDriveWait, todayString, tr,
  deliverNewYearPreorder,
} from './systems/GameRules';
import { getStore, hasTestTrack, onTrackZone, storeFront, trackStart } from './data/store';
import { STORE_ADVISOR_ID } from './data/npcs';
import { StoreBoardModal } from './components/store/StoreBoardModal';
import { PresentOverlay, StoreStudioSheet, TestDriveBanner } from './components/store/StoreOverlays';
import { afterBlizzard, blizzardOver, gameHour, nextWeather, weatherAtDawn, weatherSlot } from './utils/weatherSchedule';
import { isOnHighwayZone } from './data/world';
import { LIMIT_CITY, LIMIT_HIGHWAY, speedLimitAt } from './data/speedLimits';
import { setEngine } from './systems/engineBridge';
import { telemetryStore } from './systems/telemetry';
import { mp } from './multiplayer/service';
import { claimGiftsOnline } from './multiplayer/giftClient';
import { receiveGift } from './systems/Gifts';
import { useCloudSync } from './systems/useCloudSync';
import { saveSync } from './systems/cloudSync';
import { useSupporterSync } from './systems/useSupporter';
import { homeRegister } from './systems/homeRegister';
import { useHomeRegister } from './systems/useHomeRegister';

// Rarely opened windows are loaded on demand (smaller start-up bundle).
import type { ShotId } from './game/cinematic';
import type { CinemaKind } from './game/engine/CinemaCamera';
import { PoliceCinema } from './components/PoliceCinema';
import { FlightOverlay, type FlightNow } from './components/FlightOverlay';
import { AIRPORTS, airportAt, planeFare } from './data/airports';
import { withIdCard } from './systems/IdentityCard';
import { XRemotePanel } from './components/XRemotePanel';
import { LinkMusicDock } from './components/LinkMusicDock';
import { HomeTvRemote } from './components/HomeTvRemote';
import { linkMusic } from './systems/linkMusic';
import { AdminTestGate, testAdminName } from './components/AdminTestGate';
/** A new weather, told as the player's world sees it (Yaoundé has its own sky: nothing to tell when it looks the same there). */
function weatherNews(s: GameState, w: WeatherType): GameState {
  const at = telemetryStore.get(), world = worldAt(at.x, at.z), next = { ...s, weather: w };
  const now = skyOver(world, w);
  return skyOver(world, s.weather) === now ? next : notify(next, tr(s, `n_weather_${now}`), 'info');
}

const ShopModal = React.lazy(() => import('./components/ShopModal').then((m) => ({ default: m.ShopModal })));
const DevHubModal = React.lazy(() => import('./components/DevHubModal').then((m) => ({ default: m.DevHubModal })));
const InsuranceModal = React.lazy(() => import('./components/InsuranceModal').then((m) => ({ default: m.InsuranceModal })));
const DataOptimizerModal = React.lazy(() => import('./components/DataOptimizerModal').then((m) => ({ default: m.DataOptimizerModal })));
const ChangelogModal = React.lazy(() => import('./components/ChangelogModal').then((m) => ({ default: m.ChangelogModal })));
const StatsModal = React.lazy(() => import('./components/StatsModal').then((m) => ({ default: m.StatsModal })));
const MusicPlayerModal = React.lazy(() => import('./components/MusicPlayerModal').then((m) => ({ default: m.MusicPlayerModal })));
const MultiplayerModal = React.lazy(() => import('./components/MultiplayerModal'));
const SaveChoiceModal = React.lazy(() => import('./components/SaveChoiceModal').then((m) => ({ default: m.SaveChoiceModal })));
const HomeTvOverlay = React.lazy(() => import('./components/HomeTvOverlay'));
const BoardCustomizer = React.lazy(() => import('./components/custom/BoardCustomizer'));
/** How long the rider lies in the flames before the hospital's bill (ms). */
const DEATH_HOLD_MS = 3500;

type ModalId =
  | 'shop' | 'map' | 'challenges' | 'devhub' | 'station' | 'music' | 'charging' | 'insurance' | 'optimizer'
  | 'npc' | 'stats' | 'tutorial' | 'login' | 'daily' | 'multiplayer' | 'tv' | 'news' | 'custom' | 'world';

function initialState(testMode = false): { state: GameState; migrated?: number } {
  // The test zone: a fresh game of its own, under the signed-in administrator's name
  if (testMode) return { state: withDeviceQuality({ ...createDefaultGameState(), currentUserAccount: testAdminName() }) };
  // Accounts made twice on this device under the same name (accents or
  // capitals aside): only one stays (logged in / online / most played)
  removeDuplicateLocalAccounts({
    linked: (name) => Boolean(getLink(name)),
    playedAt: (name) => readLocalSave(name)?.savedAt || 0,
    removeSave: (name) => deleteSave(name),
  });
  const user = getStoredCurrentUser();
  const legacy = user ? takeLegacyAccountSave(user) : undefined;
  const res = loadGame(user, legacy);
  return { state: withDeviceQuality(processOfflineSubscriptionCheck(res.state)), migrated: res.migratedFrom };
}

/**
 * Until the player picks a quality: a lighter one on a phone, and on a weak
 * device (few processors / little memory, integrated or software graphics) —
 * only from the default one, never raised back. Settled before the world is
 * built, so a weak device never has to build the heavy one.
 */
function withDeviceQuality(p: GameState): GameState {
  if (p.settings?.qualityChosen || (p.performanceMode || 'standard') !== 'standard') return p;
  const q = deviceQuality(isTouchDevice() ? touchDefaultQuality(isPhone()) : 'standard', hardwareHint());
  return q === 'standard' ? p : { ...p, performanceMode: q };
}

export default function App() {
  const testRoute = typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/test';
  return testRoute ? <AdminTestGate><GameApp testMode /></AdminTestGate> : <GameApp />;
}

function GameApp({ testMode = false }: { testMode?: boolean }) {
  const [gameState, setRawGameState] = useState<GameState>(() => initialState(testMode).state);
  // Every change of the money goes into the account statement (Assur'Hover › Relevé)
  const setGameState: React.Dispatch<React.SetStateAction<GameState>> = useCallback((u) => {
    setRawGameState((prev) => {
      const next = typeof u === 'function' ? (u as (p: GameState) => GameState)(prev) : u;
      return recordMoney(prev, next);
    });
  }, []);
  // Money and units shown as the player chose (Pause › Settings), from this render on
  prefsFromState(gameState);
  // Every button's background under the cursor (index.css, html[data-hover])
  const hoverColor = hoverColorOf(gameState.settings);
  useEffect(() => {
    document.documentElement.dataset.hover = hoverColor;
  }, [hoverColor]);
  const stateRef = useRef(gameState);
  stateRef.current = gameState;
  // (set below: a board of the garage's rack taken, from an engine event)
  const takeHomeBoardRef = useRef<(id?: number) => void>(() => undefined);
  const engineRef = useRef<GameEngine | null>(null);
  // The player's home (HoverHome): its sign, its doors, the boards in its garage
  useEffect(() => {
    engineRef.current?.setOwnedHome(gameState.ownedHome ?? null);
  }, [gameState.ownedHome]);
  // (the homes the other players have: their signs, no visit)
  useEffect(() => homeRegister.subscribe(() => engineRef.current?.setTakenHomes(homeRegister.taken)), []);
  // Online: my home (and whether it is locked), and what my TV shows, for the others
  useEffect(() => {
    const pub = () => mp.setHome(gameState.ownedHome ?? null, homeShare.locked);
    pub();
    return homeShare.subscribe(pub);
  }, [gameState.ownedHome]);
  useEffect(() => {
    const pub = () => {
      const v = homeTvScreen.video, pl = homeTvScreen.player;
      mp.setTv(!v || homeTvScreen.shared !== null ? null : { id: v.id, time: pl.time > 0 ? pl.time : v.start ?? 0, playing: pl.state !== 2 });
    };
    pub();
    const a = homeTvScreen.onVideo(pub), b = homeTvScreen.onPlayer(pub);
    return () => { a(); b(); };
  }, []);
  // At another player's home: their TV, kept in step
  useEffect(() => {
    const step = () => homeTvSync.tick(mp.remoteHomes());
    const iv = setInterval(step, 1000);
    const off = homeShare.subscribe(step);
    return () => { clearInterval(iv); off(); };
  }, []);

  // Dead in the flames: a few seconds before the hospital's bill shows (and the game waits)
  const [deathHold, setDeathHold] = useState(false);
  // --- Startup sequence --------------------------------------------------------
  const [showIntro, setShowIntro] = useState(!testMode);
  const [showPcNotice, setShowPcNotice] = useState<boolean>(() => {
    if (testMode) return false;
    // (phones and tablets get the gestures tutorial instead)
    if (isTouchDevice()) return false;
    try {
      return localStorage.getItem('TENZA_PC_NOTICE_DISMISSED') !== 'true';
    } catch {
      return true;
    }
  });
  const [modals, setModals] = useState<ModalId[]>(() => {
    const out: ModalId[] = [];
    if (!testMode && !getStoredCurrentUser() && !localStorage.getItem('TENZA_GUEST_CHOSEN')) out.push('login');
    return out;
  });
  const [npcId, setNpcId] = useState<string | null>(null);
  /** Chat line being typed (T / Enter in the game, online). */
  const [chatOpen, setChatOpen] = useState(false);
  const [dailyReward, setDailyReward] = useState<number | null>(null);
  const [webglLost, setWebglLost] = useState(false);
  /** The world being read (its veil over the game). */
  const [worldComing, setWorldComing] = useState<WorldId | null>(null);
  const [flight, setFlight] = useState<FlightNow | null>(null);
  const lastPauseToggle = useRef(0);
  const modalsRef = useRef<ModalId[]>([]);
  modalsRef.current = modals;

  const open = useCallback((m: ModalId) => {
    if (testMode && (m === 'login' || m === 'multiplayer')) return;
    setModals((l) => (l.includes(m) ? l : [...l, m]));
  }, [testMode]);
  const close = useCallback((m: ModalId) => setModals((l) => l.filter((x) => x !== m)), []);
  const toggle = useCallback((m: ModalId) => {
    if (testMode && (m === 'login' || m === 'multiplayer')) return;
    setModals((l) => (l.includes(m) ? l.filter((x) => x !== m) : [...l, m]));
  }, [testMode]);
  const isOpen = (m: ModalId) => modals.includes(m);

  // --- The phone (Tab / ², the HUD button): every menu is one of its apps -------------------------
  const phone = usePhone();
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  /** The game's notifications, kept by the phone (this session only). */
  const [phoneNotifs, setPhoneNotifs] = useState<PhoneNotif[]>([]);
  useEffect(() => setPhoneNotifs((l) => pushNotifications(l, gameState.notifications)), [gameState.notifications]);
  // Windows opened from an app on one of their tabs (back to their default once closed)
  const [shopTab, setShopTab] = useState<ShopTab | undefined>();
  const [mapFocus, setMapFocus] = useState<{ x: number; z: number } | undefined>();
  const [insuranceSection, setInsuranceSection] = useState<'plans' | 'transactions' | 'credit' | undefined>();
  const [mpSection, setMpSection] = useState<'gifts' | undefined>();
  const [pauseTab, setPauseTab] = useState<'menu' | 'settings' | 'controls' | undefined>();
  const [loginMode, setLoginMode] = useState<'login' | 'register' | undefined>();
  // TENZA Store: a board's sheet, the camera turning round it (or the studio), the studio's sheet
  const [storeSheet, setStoreSheet] = useState<number | null>(null);
  const [presenting, setPresenting] = useState<false | 'board' | 'studio'>(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const storeUi = useRef({ sheet: null as number | null, presenting: false as false | 'board' | 'studio', studio: false, closedAt: 0 });
  storeUi.current.sheet = storeSheet;
  storeUi.current.presenting = presenting;
  storeUi.current.studio = studioOpen;
  const greetedStores = useRef(new Set<string>());
  const mpSnap = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  // First person, phone out: the 3D phone's screen is in front of the eyes (its interface goes on it)
  const fpHeld = useSyncExternalStore(fpPhoneScreen.onPresent, () => fpPhoneScreen.present);
  // --- Rides (TENZA app › Trips): from getting on the board to getting off ---------------------------
  // (the same object the TENZA app reads for the ride in progress)
  const tripRef = liveTrip;

  const startupDone = !showIntro && !showPcNotice && !isOpen('login');
  // After an update: what is new, once (not over the first tutorial)
  const [newsFrom, setNewsFrom] = useState<string | null>(null);
  const newsChecked = useRef(false);
  useEffect(() => {
    if (!startupDone || newsChecked.current) return;
    newsChecked.current = true;
    const from = newsSince(Boolean(stateRef.current.tutorialCompleted));
    if (from === null) return;
    setNewsFrom(from);
    open('news');
  }, [startupDone, open]);

  // --- Phones and tablets -------------------------------------------------------------
  const touchMode = useIsTouch(gameState.settings?.touchControls);
  useFullscreenOnFirstTap(touchMode);
  // (the game is played in landscape only: upright, it waits behind a "turn your device" screen)
  const portraitBlocked = usePortraitBlock(touchMode);
  const gestureTutorialOpen = touchMode && !showIntro && !gameState.settings?.touchTutorialSeen;
  // Weak devices: plain panels instead of frosted glass (blurring the 3D picture behind them costs a lot)
  const lite = gameState.performanceMode === 'mobile' || gameState.performanceMode === 'light';
  useEffect(() => {
    document.documentElement.classList.toggle('lite', lite);
  }, [lite]);
  // Still too slow at the lowest resolution: one step lighter (or a hint, when the player picked the quality)
  const qualityHintRef = useRef(false);
  // Touch: the game pauses and goes quiet in the background; the board music picks up again after
  const boardMusicWasOn = useRef(false);
  // (paused by leaving the app, not by the player: coming back resumes the game)
  const autoPaused = useRef(false);
  useEffect(() => {
    const onVis = () => {
      const hidden = document.visibilityState === 'hidden';
      setAppHidden(hidden);
      audioEngine.setBackground(hidden);
      if (hidden) {
        boardMusicWasOn.current = hoverboardAudioPlayer.getState().isPlaying;
        if (boardMusicWasOn.current) hoverboardAudioPlayer.pause();
        if (touchModeRef.current && startupDoneRef.current) {
          setGameState((p) => {
            if (p.isPaused) return p;
            autoPaused.current = true;
            return { ...p, isPaused: true };
          });
        }
      } else {
        if (autoPaused.current) {
          autoPaused.current = false;
          setGameState((p) => (p.isPaused ? { ...p, isPaused: false } : p));
        }
        if (boardMusicWasOn.current) {
          boardMusicWasOn.current = false;
          hoverboardAudioPlayer.play();
        }
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const touchModeRef = useRef(touchMode);
  touchModeRef.current = touchMode;
  const startupDoneRef = useRef(startupDone);
  startupDoneRef.current = startupDone;
  // The installed app's « Multijoueur » shortcut (/?source=pwa&open=mp): the window, once the start is over
  useEffect(() => {
    if (!startupDone) return;
    const q = new URLSearchParams(location.search);
    if (q.get('open') !== 'mp') return;
    q.delete('open');
    history.replaceState(history.state, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`);
    open('multiplayer');
  }, [startupDone, open]);
  /** Ghost hints: once per session, for the first two games. */
  const [hintsShown, setHintsShown] = useState(false);
  // --- Laptop touchpad -------------------------------------------------------------------
  const padMode = !touchMode && Boolean(gameState.settings?.touchpadControls);
  const padTutorialOpen = padMode && startupDone && !gameState.settings?.touchpadTutorialSeen;
  const [padHintsShown, setPadHintsShown] = useState(false);
  /** Its radial menu (open while two fingers are held), and the "touchpad detected" question. */
  const [radial, setRadial] = useState<{ open: boolean; ring: 0 | 1; sel: number }>({ open: false, ring: 0, sel: -1 });
  const [padPrompt, setPadPrompt] = useState(false);
  const setSettings = useCallback((patch: Partial<NonNullable<GameState['settings']>>) => setGameState((p) => ({ ...p, settings: { ...p.settings!, ...patch } })), []);

  // Menu background music (start-up screens and pause menu) while the
  // hoverboard's own music player is not playing.
  const [boardMusicOn, setBoardMusicOn] = useState(() => hoverboardAudioPlayer.getState().isPlaying);
  useEffect(() => hoverboardAudioPlayer.subscribe(() => {
    const playing = hoverboardAudioPlayer.getState().isPlaying;
    setBoardMusicOn((prev) => (prev === playing ? prev : playing));
  }), []);
  // The music comes out of the board: switched off, it stops (and starts again
  // when the board is switched back on); it cannot be started while it is off.
  const boardPowered = gameState.isBoardPowered ?? true;
  const resumeMusicRef = useRef(false);
  // (Sonix's music links too: off with the board)
  useEffect(() => linkMusic.setHeld(!boardPowered), [boardPowered]);
  useEffect(() => {
    if (!boardPowered) {
      if (hoverboardAudioPlayer.getState().isPlaying) {
        resumeMusicRef.current = true;
        hoverboardAudioPlayer.pause();
      }
    } else if (resumeMusicRef.current) {
      resumeMusicRef.current = false;
      hoverboardAudioPlayer.play();
    }
  }, [boardPowered]);
  useEffect(() => hoverboardAudioPlayer.subscribe(() => {
    if (hoverboardAudioPlayer.getState().isPlaying && stateRef.current.isBoardPowered === false) {
      resumeMusicRef.current = true;
      hoverboardAudioPlayer.pause();
      setGameState((p) => notify(p, tr(p, 'n_music_board_off'), 'info'));
    }
  }), []);
  // The home's TV: its screen lit while a video plays on it; the board's music waits meanwhile
  const tvOpen = useSyncExternalStore(homeTvScreen.onVideo, () => homeTvScreen.on);
  const tvMusicRef = useRef(false);
  useEffect(() => {
    engineRef.current?.setHomeTv(tvOpen);
    if (tvOpen) linkMusic.stop();
    if (tvOpen && hoverboardAudioPlayer.getState().isPlaying) {
      tvMusicRef.current = true;
      hoverboardAudioPlayer.pause();
    } else if (!tvOpen && tvMusicRef.current) {
      tvMusicRef.current = false;
      hoverboardAudioPlayer.play();
    }
  }, [tvOpen]);
  // The app in the background (phone: other app, incoming call): no sound at all
  const [appHidden, setAppHidden] = useState(false);
  const menuMusicOn = (!startupDone || Boolean(gameState.isPaused)) && !boardMusicOn && !isOpen('music');
  // The game's time (phone › Horloge): the device's real time when asked, and on 31 December 2026 /
  // 1 January 2027 from the moment one connects (the countdown to midnight is then the game's too)
  const liveClock = (gameState.settings?.clockMode ?? 'game') === 'live' || (startupDone && isNewYear2027Window());
  useEffect(() => {
    if (!liveClock) return;
    const sync = () => setGameState((p) => (Math.abs((p.timeOfDay ?? 0) - realHour()) < 0.004 && !p.isDayNightAutoCycle ? p : { ...p, timeOfDay: realHour(), isDayNightAutoCycle: false }));
    sync();
    const iv = setInterval(sync, 10_000);
    return () => {
      clearInterval(iv);
      // (back to the day/night cycle when the real time is no longer wanted)
      if ((stateRef.current.settings?.clockMode ?? 'game') !== 'live') setGameState((p) => ({ ...p, isDayNightAutoCycle: true }));
    };
  }, [liveClock, setGameState]);
  // The phone's timers ring even with the phone away
  useEffect(() => {
    const iv = setInterval(() => {
      const due = clock.takeRung();
      if (!due.length) return;
      audioEngine.playChime();
      haptic([120, 80, 120]);
      setGameState((p) => due.reduce((st, tm) => notify(st, tr(st, 'clk_timer_rang', { label: tm.label }), 'success'), p));
    }, 1000);
    return () => clearInterval(iv);
  }, [setGameState]);
  // The music player in the save: a save that comes in (start, another account, the cloud) sets the player;
  // the player's changes go into the save (a few seconds later; its place every 10 s while it plays)
  const musicWritten = useRef<GameState['music']>(undefined);
  useEffect(() => {
    if (gameState.music === musicWritten.current) return;
    musicWritten.current = gameState.music;
    hoverboardAudioPlayer.applySaved(gameState.music);
  }, [gameState.music]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const write = () => {
      timer = null;
      const m = hoverboardAudioPlayer.exportState();
      const was = stateRef.current.music;
      const same = was && JSON.stringify({ ...was, time: 0 }) === JSON.stringify({ ...m, time: 0 }) && Math.abs(was.time - m.time) < 10;
      if (same) return;
      musicWritten.current = m;
      setGameState((p) => ({ ...p, music: m }));
    };
    const off = hoverboardAudioPlayer.subscribe(() => { if (!timer) timer = setTimeout(write, 2000); });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, [setGameState]);
  // The menus' playlist: the Christmas one with the Christmas theme (Velvet December on 31 December / 1 January), checked every minute
  const xmasMenu = christmasTheme(gameState.settings);
  const [nyDay, setNyDay] = useState(() => isNewYearWindow());
  useEffect(() => {
    // (a TENZA NEW YEAR 2027 ordered ahead comes on its day)
    const check = () => {
      setNyDay(isNewYearWindow());
      setGameState((p) => deliverNewYearPreorder(p));
    };
    const first = setTimeout(check, 4000), iv = setInterval(check, 60_000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [setGameState]);
  useEffect(() => {
    menuMusic.setPlaylist(menuPlaylist(xmasMenu));
  }, [xmasMenu, nyDay]);
  useEffect(() => {
    menuMusic.setVolume(0.25 * (gameState.settings?.masterVolume ?? 0.8));
    menuMusic.setActive(menuMusicOn && !appHidden);
  }, [menuMusicOn, appHidden, gameState.settings?.masterVolume]);

  // Tutorial only for new players (the original forced it on every launch).
  useEffect(() => {
    if (startupDone && !gameState.tutorialCompleted && !isOpen('tutorial')) open('tutorial');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupDone]);
  // The identity card: made the first time, as the player looks then
  useEffect(() => {
    if (startupDone && !gameState.idCard) setGameState((p) => withIdCard(p));
  }, [startupDone, gameState.idCard]);
  // (another account: what the police remembers of that one)
  useEffect(() => engineRef.current?.restoreWanted(stateRef.current.wanted), [gameState.currentUserAccount, startupDone]);

  // Daily login reward (once per real day)
  useEffect(() => {
    if (!startupDone) return;
    const today = todayString();
    if (gameState.lastLoginDate !== today) {
      const first = !gameState.lastLoginDate;
      setGameState((prev) => applyDailyReset(prev, today, first));
      if (!first) {
        setDailyReward(DAILY_REWARD);
        open('daily');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startupDone, gameState.currentUserAccount]);

  // Multiplayer: this account's profile and friends; the game goes online by
  // itself, unless the player left the multiplayer (solo until "Play online")
  useEffect(() => {
    if (!startupDone || testMode) return;
    const account = gameState.currentUserAccount || '';
    mp.useAccount(account, account || `Rider-${Math.floor(1000 + Math.random() * 9000)}`);
    if (mp.getSnapshot().autoConnect) mp.connect();
  }, [startupDone, gameState.currentUserAccount, testMode]);
  // --- Gifts from other players (Échanges): picked up from the server's mailbox
  // once online, as soon as someone sends one (ping), and every 45 s
  const claimingRef = useRef(false);
  const claimGifts = useCallback(async () => {
    if (claimingRef.current || mp.getSnapshot().status !== 'online') return;
    claimingRef.current = true;
    try {
      const r = await claimGiftsOnline(mp.giftIdentity());
      if (!r.ok || !r.value.length) return;
      audioEngine.playPurchaseSuccess();
      setGameState((p) => {
        let next = p;
        for (const g of r.value) {
          const got = receiveGift(next, g, next.language || 'fr');
          next = notify(got.state, tr(got.state, got.key, got.params), 'success');
        }
        return next;
      });
    } finally {
      claimingRef.current = false;
    }
  }, []);
  const claimGiftsRef = useRef(claimGifts);
  claimGiftsRef.current = claimGifts;
  useEffect(() => {
    let wasOnline = mp.getSnapshot().status === 'online';
    if (wasOnline) claimGifts();
    const off = mp.subscribe(() => {
      const online = mp.getSnapshot().status === 'online';
      if (online && !wasOnline) claimGifts();
      wasOnline = online;
    });
    const iv = setInterval(() => {
      if (document.visibilityState !== 'hidden') claimGifts();
    }, 45000);
    return () => {
      off();
      clearInterval(iv);
    };
  }, [claimGifts, gameState.currentUserAccount]);
  useEffect(() => mp.onEvent((e) => {
    if (e.type === 'chat') {
      // Lines show in the chat box; a soft sound for the others' lines
      if (!e.me) audioEngine.playChime();
      return;
    }
    if (e.type === 'welcome') {
      setGameState((p) => notify(p, tr(p, 'n_mp_welcome'), 'info'));
      return;
    }
    if (e.type === 'giftPing') {
      claimGiftsRef.current();
      return;
    }
    if (e.type === 'doorbell') {
      homeShare.rang(e.name);
      audioEngine.playDoorbell();
      setGameState((p) => notify(p, tr(p, 'n_doorbell', { name: e.name }), 'info'));
      return;
    }
    if (e.type === 'wanted') {
      setGameState((p) => notify(p, tr(p, 'n_mp_wanted', { name: e.name }), 'warning'));
      return;
    }
    if (e.type === 'request') audioEngine.playChime();
    const key = e.type === 'request' ? 'n_mp_request' : e.type === 'friend' ? 'n_mp_friend' : e.type === 'joined' ? 'n_mp_joined'
      : e.type === 'left' ? 'n_mp_left' : 'n_mp_friend_online';
    const tone = e.type === 'request' || e.type === 'friend' ? 'success' : 'info';
    setGameState((p) => notify(p, tr(p, key, { name: e.name }), tone));
  }), []);
  // A hidden game (other tab, minimised) cannot run the shared world for the others
  useEffect(() => {
    const onVis = () => mp.setActive(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Audio unlock on first user gesture + volumes
  useEffect(() => {
    const unlock = () => {
      audioEngine.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
  useEffect(() => {
    audioEngine.setVolumes(gameState.settings?.masterVolume ?? 0.8, gameState.settings?.sfxVolume ?? 0.9);
  }, [gameState.settings?.masterVolume, gameState.settings?.sfxVolume]);

  // --- Pause state ------------------------------------------------------------------
  // (the tutorial is played: the game runs behind its panel)
  const blockingModals = modals.filter((m) => m !== 'music' && m !== 'tutorial');
  // (the phone does not pause the game, unless the player asked for it when alone)
  // (the TENZA app's remote never pauses: the board must move while it is driven)
  const onRemote = phone.route?.app === 'tenza' && phone.route.path[0] === 'home' && phone.route.path[1] === 'remote';
  const phonePauses = phone.open && Boolean(gameState.settings?.phonePausesSolo) && mpSnap.status !== 'online' && !onRemote;
  // (two different games of the account: the player chooses one)
  useSyncExternalStore(saveSync.subscribe, saveSync.version);
  const saveQuestion = saveSync.question();
  const isAnyMenuOpen = Boolean(gameState.isPaused || phonePauses || saveQuestion || blockingModals.length > 0 || !startupDone || portraitBlocked || gestureTutorialOpen || padTutorialOpen || gameState.showInsuranceModal || (Boolean(gameState.pendingBill) && !deathHold) || gameState.showDataOptimizerModal || dailyReward !== null && isOpen('daily'));

  // (the « Personnaliser » menu hides the whole game: it is not drawn meanwhile)
  const customOpen = isOpen('custom');
  useEffect(() => { if (engineRef.current) engineRef.current.covered = customOpen; }, [customOpen]);

  // --- Autosave ---------------------------------------------------------------------
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const [policeFilm, setPoliceFilm] = useState<CinemaKind | null>(null);
  // Mode tournage: the label shown a moment when it starts or the shot changes (then a clean picture)
  const [filmLabel, setFilmLabel] = useState<{ shot: ShotId | null; at: number } | null>(null);
  useEffect(() => {
    if (!filmLabel) return;
    const id = window.setTimeout(() => setFilmLabel(null), 2600);
    return () => window.clearTimeout(id);
  }, [filmLabel]);
  const lastSaveFlash = useRef(0);
  useEffect(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (saveGame(stateRef.current)) {
        const now = Date.now();
        if (now - lastSaveFlash.current > 30000) {
          lastSaveFlash.current = now;
          setSavedFlash(true);
          audioEngine.playSaveHaptic();
          setTimeout(() => setSavedFlash(false), 1600);
        }
      }
    }, 2000);
  }, [
    gameState.money, gameState.ownedHoverboardIds, gameState.equippedHoverboardId, gameState.ownedAccessoryIds, gameState.equippedAccessoryIds,
    gameState.ownedChargerIds, gameState.equippedChargerId, gameState.boardUpgrades, gameState.boardCustomizations, gameState.claimedChallengeIds,
    gameState.collectiblesFound, gameState.subscriptionTier, gameState.settings, gameState.language, gameState.tutorialCompleted,
    gameState.autopilotModules, gameState.hoverboardConditions, gameState.performanceMode, gameState.currentUserAccount,
  ]);
  // The installed app: « Redémarrer » saves first; a game counts as finished after 5 min of play (install reminder)
  useEffect(() => {
    setBeforeRestart(() => saveGame(stateRef.current));
    let played = 0;
    const iv = setInterval(() => {
      if (played < 0 || document.visibilityState !== 'visible' || !startupDoneRef.current || stateRef.current.isPaused) return;
      played += 10;
      if (played >= 300) { played = -1; noteGameFinished(); }
    }, 10000);
    return () => { clearInterval(iv); setBeforeRestart(null); };
  }, []);
  useEffect(() => {
    const iv = setInterval(() => saveGame(stateRef.current), 15000);
    const onHide = (e: Event) => {
      // Leaving the game: the ride being made goes into the trip log first
      if (e.type === 'beforeunload' && tripRef.current) {
        const s = stateRef.current;
        const trip = finishTrip(tripRef.current, s.playerPosition.x, s.playerPosition.z);
        tripRef.current = null;
        if (trip) stateRef.current = { ...s, tripLog: addTrip(s.tripLog, trip) };
      }
      saveGame(stateRef.current);
    };
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      clearInterval(iv);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  // --- Real-time charging (single source: no more double billing) ---------------------------
  useEffect(() => {
    if (!gameState.isCharging) return;
    let last = performance.now();
    const iv = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1, (now - last) / 1000);
      last = now;
      setGameState((prev) => chargingStep(prev, dt));
    }, 250);
    return () => clearInterval(iv);
  }, [gameState.isCharging]);

  // --- Dynamic weather ------------------------------------------------------------------------
  // A new random weather every 30 min (hh:00, hh:30): the same draw for every
  // game of a shared world. Online it always changes (the whole world's sky);
  // alone, when "Météo dynamique" is on. Followers show the host's.
  useEffect(() => {
    let lastSlot = weatherSlot();
    const iv = setInterval(() => {
      const s = stateRef.current;
      const snap = mp.getSnapshot();
      const slot = weatherSlot();
      if (slot === lastSlot) return;
      if (snap.role === 'follower') {
        lastSlot = slot; // the host's weather
        return;
      }
      const online = snap.status === 'online';
      if (!online && !s.settings?.dynamicWeather) {
        lastSlot = slot;
        return;
      }
      if (!online && isAnyMenuOpenRef.current) return; // alone and in a menu: once back in the game
      lastSlot = slot;
      const w = nextWeather(slot, online ? `world:${snap.me.world}` : 'solo', s.weather, s.currentInGameDay || 1, s.timeOfDay ?? 12);
      if (w === s.weather) return; // (a blizzard goes on)
      setGameState((prev) => weatherNews(prev, w));
    }, 5000);
    return () => clearInterval(iv);
  }, []);
  const isAnyMenuOpenRef = useRef(isAnyMenuOpen);
  isAnyMenuOpenRef.current = isAnyMenuOpen;
  // A blizzard lasts a whole day: 24 hours of the game from when it began (kept in the save), then it stops
  useEffect(() => {
    const iv = setInterval(() => {
      const s = stateRef.current;
      const day = s.currentInGameDay || 1, hour = s.timeOfDay ?? 12;
      if (s.weather !== 'blizzard') {
        if (s.blizzardSince !== undefined) setGameState((prev) => (prev.weather === 'blizzard' ? prev : { ...prev, blizzardSince: undefined }));
        return;
      }
      const now = gameHour(day, hour);
      // (just begun, or the clock set back before its start: it starts now)
      if (s.blizzardSince === undefined || s.blizzardSince > now) {
        setGameState((prev) => (prev.weather === 'blizzard' ? { ...prev, blizzardSince: now } : prev));
        return;
      }
      if (mp.getSnapshot().role === 'follower') return; // the host's weather
      if (!blizzardOver(s.blizzardSince, day, hour)) return;
      const w = afterBlizzard(day);
      setGameState((prev) => (prev.weather === 'blizzard' ? weatherNews({ ...prev, blizzardSince: undefined }, w) : prev));
    }, 2000);
    return () => clearInterval(iv);
  }, []);

  // Every third day of the game it may snow from the morning; the snow stops when that day is over
  const gameDay = gameState.currentInGameDay || 1;
  const lastDayRef = useRef(gameDay);
  useEffect(() => {
    if (gameDay === lastDayRef.current) return;
    lastDayRef.current = gameDay;
    const s = stateRef.current;
    const snap = mp.getSnapshot();
    if (snap.role === 'follower') return; // the host's weather
    const online = snap.status === 'online';
    if (!online && !s.settings?.dynamicWeather && s.weather !== 'snow' && s.weather !== 'blizzard') return;
    const w = weatherAtDawn(gameDay, online ? `world:${snap.me.world}` : 'solo', s.weather);
    if (w) setGameState((prev) => weatherNews(prev, w));
  }, [gameDay]);

  // Prune old notifications
  useEffect(() => {
    const iv = setInterval(() => {
      setGameState((prev) => {
        const list = prev.notifications || [];
        const kept = list.filter((n) => Date.now() - n.createdAt < 6000);
        return kept.length === list.length ? prev : { ...prev, notifications: kept };
      });
    }, 1000);
    return () => clearInterval(iv);
  }, []);

  // --- GPS route generation ------------------------------------------------------------------------
  /** (Re)computes the GPS route from the rider's live position to the waypoint. */
  const rebuildRoute = useCallback(() => {
    const wp = stateRef.current.pinnedWaypoint;
    if (!wp) return;
    const tel = telemetryStore.get();
    const moved = Math.abs(tel.x) + Math.abs(tel.z) > 0 || tel.speedKmh > 0;
    const pose = moved ? { x: tel.x, z: tel.z, heading: tel.heading } : { x: stateRef.current.playerPosition.x, z: stateRef.current.playerPosition.z, heading: stateRef.current.playerRotation };
    const plan = planRoute(pose, wp, { highwayLane: stateRef.current.highwayLane || 'right' });
    setGameState((prev) => ({ ...prev, autopilotRoute: plan ? plan.summary : [], autopilotRouteIndex: 0 }));
  }, []);

  /** Z / X with the autopilot in town: one lane to the left / right (hover lanes included). */
  const stepCityLane = useCallback((dir: -1 | 1) => {
    setGameState((p) => {
      if (!p.isAutopilotOn) return p;
      if (getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier) === 'basic') {
        // Lane changes (and their blind-spot checks) come with Advanced and Pro
        audioEngine.playBuzzer();
        return notify(p, tr(p, 'n_ap_lane_basic'), 'info');
      }
      const i = CITY_LANES.indexOf(p.autopilotCityLane ?? 'outer');
      const lane = CITY_LANES[Math.max(0, Math.min(CITY_LANES.length - 1, i + dir))];
      if (lane === (p.autopilotCityLane ?? 'outer')) {
        audioEngine.playBuzzer();
        return notify(p, tr(p, 'n_ap_city_lane_edge', { lane: tr(p, `city_lane_${lane}`) }), 'info');
      }
      audioEngine.playChime();
      return notify({ ...p, autopilotCityLane: lane }, tr(p, 'n_ap_city_lane', { lane: tr(p, `city_lane_${lane}`) }), 'info');
    });
  }, []);

  // Manual riding with a waypoint: keep the GPS route in step with the rider
  // (progress along it, new route when the rider takes another way).
  useEffect(() => {
    const iv = setInterval(() => {
      const s = stateRef.current;
      if (!s.pinnedWaypoint || s.isAutopilotOn || !s.autopilotRoute || s.autopilotRoute.length < 2) return;
      const tel = telemetryStore.get();
      const r = s.autopilotRoute;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < r.length - 1; i++) {
        const a = r[i], b = r[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len2 = dx * dx + dz * dz || 1e-6;
        const t = Math.max(0, Math.min(1, ((tel.x - a.x) * dx + (tel.z - a.z) * dz) / len2));
        const d = Math.hypot(a.x + dx * t - tel.x, a.z + dz * t - tel.z);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (bestD > 25) rebuildRoute();
      else if (best + 1 !== (s.autopilotRouteIndex || 0)) setGameState((prev) => ({ ...prev, autopilotRouteIndex: best + 1 }));
    }, 1500);
    return () => clearInterval(iv);
  }, [rebuildRoute]);

  useEffect(() => {
    const wp = gameState.pinnedWaypoint;
    if (!wp) {
      if ((gameState.autopilotRoute || []).length) setGameState((prev) => ({ ...prev, autopilotRoute: [], autopilotRouteIndex: 0 }));
      return;
    }
    rebuildRoute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.pinnedWaypoint?.x, gameState.pinnedWaypoint?.z]);

  // The autopilot comes with the insurance: when it ends (or the board has no
  // module any more), an autopilot that was driving hands back to the rider.
  const apModule = getAutopilotModule(gameState.equippedHoverboardId, gameState.subscriptionTier);
  useEffect(() => {
    if (!gameState.isAutopilotOn || apModule) return;
    audioEngine.playAutopilotStop();
    setGameState((p) => (p.isAutopilotOn && !getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier)
      ? notify({ ...p, isAutopilotOn: false, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(p, 'n_ap_lost'), 'warning')
      : p));
  }, [gameState.isAutopilotOn, apModule]);

  // Automated-test hooks (browser console / Playwright): read and patch the game state.
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__TENZA_DEBUG_STATE__ = () => stateRef.current;
    w.__TENZA_DEBUG_PATCH_STATE__ = (patch: Partial<GameState>) => setGameState((p) => ({ ...p, ...patch }));
    return () => {
      delete w.__TENZA_DEBUG_STATE__;
      delete w.__TENZA_DEBUG_PATCH_STATE__;
    };
  }, []);

  // --- Engine callbacks ------------------------------------------------------------------------------
  const onTick = useCallback((tick: SimTick) => {
    if (tripRef.current) tripTick(tripRef.current, tick);
    setGameState((prev) => applySimTick(prev, tick));
    // A test ride ends when its time is up or when the rider leaves the track's block
    const td = stateRef.current.testDrive;
    if (td) {
      const st = getStore(td.storeId);
      const played = (stateRef.current.totalPlayTimeSec || 0) + tick.playSeconds;
      if (played >= td.endsAtSec) finishTestRide('time');
      else if (st && played > td.startedAtSec + 1.5 && !onTrackZone(st, tick.x, tick.z)) finishTestRide('left');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A ride starts on the board and ends off it (or when the game ends, see the save on leaving)
  useEffect(() => {
    const s = stateRef.current;
    if (gameState.isMounted) {
      tripRef.current ??= startTrip(s.equippedHoverboardId, s.playerPosition.x, s.playerPosition.z, Date.now());
      return;
    }
    const r = tripRef.current;
    if (!r) return;
    tripRef.current = null;
    const trip = finishTrip(r, s.playerPosition.x, s.playerPosition.z);
    if (trip) setGameState((p) => ({ ...p, tripLog: addTrip(p.tripLog, trip) }));
  }, [gameState.isMounted]);

  const lastHonkNotice = useRef(0);
  const onEvent = useCallback((e: EngineEvent) => {
    switch (e.type) {
      case 'collect':
        setGameState((prev) => applyCollect(prev, e.count));
        break;
      case 'honk': {
        // Explain why the car honks, at most once a minute.
        const now = performance.now();
        if (now - lastHonkNotice.current > 60000 || e.reason === 'hit') {
          lastHonkNotice.current = now;
          setGameState((prev) => notify(prev, tr(prev, e.reason === 'hit' ? 'n_honk_hit' : 'n_honk_blocked'), 'warning'));
        }
        break;
      }
      case 'impact':
        setGameState((prev) => applyImpact(prev, e.speedKmh, e.tag, e.damaging));
        break;
      case 'fall': {
        // (each fall hurts the rider too: 3 %, 6 % for a hard one; none left: fainted, the hospital)
        const before = stateRef.current;
        const hurt = before.testDrive || before.isDead ? 0 : fallInjury(e.reason, e.impactKmh);
        const fainted = hurt > 0 && !before.pendingBill && playerHealth(before) - hurt <= 0;
        setGameState((prev) => {
          let s = applyFall(prev, e.reason);
          if (hurt) s = injure(s, hurt);
          if (fainted) s = notify({ ...s, isDead: true, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false, isRagdoll: true, pendingBill: hospitalBill(prev.subscriptionTier, 'injury') }, tr(prev, 'n_fainted'), 'danger');
          return s;
        });
        if (fainted) {
          engineRef.current?.faint();
          audioEngine.playBuzzer();
          setDeathHold(true);
          window.setTimeout(() => setDeathHold(false), DEATH_HOLD_MS);
        }
        break;
      }
      case 'recovered':
        setGameState((prev) => ({ ...prev, isRagdoll: false }));
        break;
      case 'stationZone':
        setGameState((prev) => {
          let s: GameState = { ...prev, isNearServiceStation: Boolean(e.stationId), currentStationId: e.stationId ?? undefined };
          if (!e.stationId && prev.isCharging) s = notify({ ...s, isCharging: false }, tr(prev, 'n_charge_stopped_left'), 'warning');
          return s;
        });
        break;
      case 'interaction':
        setGameState((prev) => ({ ...prev, nearbyInteraction: e.interaction }));
        break;
      case 'homeBoard':
        takeHomeBoardRef.current(e.boardId);
        break;
      // To the other world, or back (data/worlds)
      case 'world': {
        setWorldComing(e.phase === 'loading' ? e.world : null);
        if (e.phase === 'loading') break;
        setGameState((prev) => {
          // (a way to somewhere in the world left behind leads nowhere)
          const wp = prev.pinnedWaypoint && worldAt(prev.pinnedWaypoint.x, prev.pinnedWaypoint.z) !== e.world;
          const next = wp ? { ...prev, pinnedWaypoint: null, isAutopilotOn: false } : prev;
          return e.phase === 'error' ? notify(next, tr(next, 'n_world_error'), 'warning')
            : notify(next, tr(next, 'n_world_ready', { name: tr(next, `world_${e.world}`) }), 'info');
        });
        break;
      }
      // The trip by plane (engine/Flight): off the board, then on it again out of the other airport
      case 'flight':
        setFlight(e.phase === 'done' ? null : { phase: e.phase, from: e.from, to: e.to });
        if (e.phase === 'board') setGameState((prev) => ({ ...prev, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false, isLaneKeepOn: false, pinnedWaypoint: null, autopilotRoute: [], autopilotRouteIndex: 0 }));
        else if (e.phase === 'done') setGameState((prev) => {
          const next = { ...prev, isMounted: true, isBoardPowered: true, isRagdoll: false };
          // (the plane came back: the ticket too)
          const fare = planeFare(e.from, e.to);
          return e.failed ? notify({ ...next, money: Math.round(((prev.money ?? 0) + fare) * 100) / 100 }, tr(prev, 'n_fly_refund', { price: fmtMoney(fare) }), 'warning') : next;
        });
        break;
      case 'homeVisitOver':
        setGameState((prev) => notify(prev, tr(prev, 'n_home_visit_over', { address: e.address }), 'info'));
        break;
      // boards out driven with the remote: where they stopped is saved
      case 'boardsOutMoved':
        setGameState((prev) => moveBoardsOut(prev, e.poses));
        break;
      // A worn-out board overheating (systems/Hospital): smoke, fire, burnt out
      case 'boardFire':
        setGameState((prev) => {
          const name = getHoverboard(e.boardId).name;
          if (e.stage === 'smoke') return notify({ ...prev, boardFire: { boardId: e.boardId, stage: 'smoke' } }, tr(prev, 'n_fire_smoke', { name }), 'danger');
          if (e.stage === 'fire') return notify({ ...prev, boardFire: { boardId: e.boardId, stage: 'fire' } }, tr(prev, 'n_fire_burning', { name }), 'danger');
          // burnt out: off it in time, TENZA Assistance's bill; dead, the board waits burnt (the hospital's bill is already there)
          let s: GameState = burnBoard({ ...prev, boardFire: null }, e.boardId);
          if (!e.riderDied && !prev.pendingBill) s = { ...s, pendingBill: repairBill(e.boardId) };
          return notify(s, tr(prev, e.riderDied ? 'n_fire_burnt_dead' : 'n_fire_burnt', { name }), 'warning');
        });
        break;
      // The police (engine/PoliceSystem): what it saw, found, lost; the arrest and its fine
      case 'wanted':
        setGameState((prev) => ({ ...prev, wanted: e.memory }));
        break;
      case 'police':
        onPolice(e.event, setGameState);
        break;
      // A police film (a check, a chase that begins, the arrest): the rest of the interface goes away
      case 'film':
        setPoliceFilm(e.kind);
        if (e.kind === 'check') {
          phoneRef.current.setOpen(false);
          setChatOpen(false);
        }
        break;
      // A police officer has stopped the rider: off the board, everything put away
      case 'stopped':
        phoneRef.current.setOpen(false);
        setGameState((prev) => ({ ...prev, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false, isLaneKeepOn: false }));
        break;
      // The metro's gates: a trip is paid there, once till one goes out
      case 'metroFare': {
        const price = fmtMoney(METRO_FARE);
        if ((stateRef.current.money ?? 0) < METRO_FARE) {
          audioEngine.playBuzzer();
          setGameState((prev) => notify(prev, tr(prev, 'n_metro_money', { price }), 'warning'));
          break;
        }
        engineRef.current?.metroPaid();
        audioEngine.playMetroTicket();
        setGameState((prev) => notify({ ...prev, money: Math.round(((prev.money ?? 0) - METRO_FARE) * 100) / 100 }, tr(prev, 'n_metro_paid', { price }), 'success'));
        break;
      }
      case 'riderBurned':
        audioEngine.playBuzzer();
        setGameState((prev) => ({ ...prev, isDead: true, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false, isRagdoll: true, pendingBill: hospitalBill(prev.subscriptionTier) }));
        // (a few seconds in the flames before the hospital's bill)
        setDeathHold(true);
        window.setTimeout(() => setDeathHold(false), DEATH_HOLD_MS);
        break;
      case 'storeInside':
        if (e.storeId) {
          // the advisor says hello at the first visit of the session
          const st = getStore(e.storeId);
          if (st && !greetedStores.current.has(st.id)) {
            greetedStores.current.add(st.id);
            audioEngine.playChime();
            setGameState((prev) => notify(prev, tr(prev, 'st_n_welcome', { name: st.name }), 'info'));
          }
        } else closeStoreUi();
        break;
      case 'autopilotPlan':
        setGameState((prev) => ({ ...prev, autopilotRoute: e.route, autopilotRouteIndex: 0 }));
        break;
      case 'autopilotStatus':
        setGameState((prev) => ({ ...prev, autopilotStatusMsg: e.status }));
        break;
      case 'autopilotOff':
        audioEngine.playAutopilotStop();
        setGameState((prev) => notify({ ...prev, isAutopilotOn: false, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(prev, e.reason), 'warning'));
        break;
      case 'autopilotRouteIndex':
        setGameState((prev) => ({ ...prev, autopilotRouteIndex: e.index }));
        break;
      case 'autopilotTurnDone':
        setGameState((prev) => ({ ...prev, autopilotQueuedTurn: null }));
        break;
      case 'autoQuality': {
        const chosen = Boolean(stateRef.current.settings?.qualityChosen);
        if (chosen) {
          if (qualityHintRef.current) break;
          qualityHintRef.current = true;
          setGameState((prev) => notify(prev, tr(prev, 'n_quality_slow'), 'info'));
          break;
        }
        const mode = e.mode;
        setGameState((prev) => (prev.performanceMode === mode ? prev : notify({ ...prev, performanceMode: mode }, tr(prev, 'n_quality_auto', { q: mode.toUpperCase() }), 'info')));
        break;
      }
      case 'washDone':
        audioEngine.playChime();
        setGameState((prev) => notify(prev, tr(prev, 'n_wash_done'), 'success'));
        break;
      case 'filmShot':
        // (a short label, gone before the recording needs a clean picture)
        setFilmLabel({ shot: e.shot, at: Date.now() });
        break;
      case 'skate': {
        // TENZA E-SKATE: BOARD READY, refusals, the direction, the remote's link
        const key = { ready: 'sk_ready', moving: 'sk_moving', dirMoving: 'sk_dir_moving', forward: 'sk_forward', reverse: 'sk_reverse', linkLost: 'sk_link_lost', linkBack: 'sk_link_connected' }[e.what];
        const kind = e.what === 'ready' ? 'success' : e.what === 'moving' || e.what === 'dirMoving' || e.what === 'linkLost' ? 'warning' : 'info';
        setGameState((prev) => notify(prev, tr(prev, key), kind));
        break;
      }
      case 'cold':
        // (systems/Climate: shivering, losing health, nearly dead, dead, warm again)
        if (e.stage === 'dead') {
          setGameState((prev) => notify({ ...prev, playerHealth: 0, isDead: true, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false, isRagdoll: true, pendingBill: hospitalBill(prev.subscriptionTier, 'cold') }, tr(prev, 'n_cold_dead'), 'danger'));
          audioEngine.playBuzzer();
          setDeathHold(true);
          window.setTimeout(() => setDeathHold(false), DEATH_HOLD_MS);
          break;
        }
        setGameState((prev) => notify(prev, tr(prev, `n_cold_${e.stage}`), e.stage === 'warm' ? 'success' : e.stage === 'shiver' ? 'warning' : 'danger'));
        break;
      case 'boardIce':
        if (e.what === 'stuck') audioEngine.playFanJam();
        setGameState((prev) => notify(prev, tr(prev, `n_ice_${e.what}`), e.what === 'stuck' ? 'warning' : 'info'));
        break;
      case 'boardArrived':
        setGameState((prev) => notify(prev, tr(prev, prev.equippedHoverboardId === ESKATE_ID ? 'n_skate_arrived' : 'n_board_arrived'), 'success'));
        break;
      case 'laneKeepShift':
        // Z / X with lane keeping on
        if (e.lane === 'edge' || e.lane === null) audioEngine.playBuzzer(); else audioEngine.playChime();
        setGameState((prev) => notify(prev, e.lane === 'edge' ? tr(prev, 'n_lk_edge') : e.lane === null ? tr(prev, 'n_lk_no_lane') : tr(prev, 'n_lk_lane', { lane: tr(prev, `city_lane_${e.lane}`) }), 'info'));
        break;
      case 'laneKeepTurn': {
        // A / D with lane keeping on
        const ok = e.result === 'queued' || e.result === 'cancelled';
        if (ok) audioEngine.playChime(); else audioEngine.playBuzzer();
        const msg = e.result === 'queued' ? (e.turn === 'left' ? 'n_lk_turn_left' : 'n_lk_turn_right') : `n_lk_turn_${e.result}`;
        setGameState((prev) => notify(prev, tr(prev, msg), 'info'));
        break;
      }
      case 'autopilotGiveWay':
        setGameState((prev) => notify(prev, tr(prev, 'n_give_way'), 'info'));
        break;
      case 'pilotTrip':
        setGameState((prev) => notify(prev, tr(prev, `n_tp_trip_${e.kind}`, { dist: fmtDist(e.km) }), 'info'));
        break;
      case 'autopilotEntryPlanned':
        setGameState((prev) => (prev.autopilotHighwayEntryQueued
          ? notify(prev, tr(prev, 'n_entry_queued', { ramp: tr(prev, `ramp_in_${e.k}`), dist: Math.round(e.dist) }), 'success')
          : prev));
        break;
      case 'autopilotEntryDone':
        setGameState((prev) => {
          if (!prev.autopilotHighwayEntryQueued) return prev;
          const tel = telemetryStore.get();
          const on = isOnHighwayZone(tel.x, tel.z);
          return notify({ ...prev, autopilotHighwayEntryQueued: false }, tr(prev, on ? (prev.isAutopilotOn ? 'n_entry_done' : 'n_entry_cancel') : 'n_entry_none'), on ? 'success' : 'warning');
        });
        break;
      case 'autopilotExitDone':
        setGameState((prev) => (prev.autopilotHighwayExitQueued
          ? notify({ ...prev, autopilotHighwayExitQueued: false }, tr(prev, prev.isAutopilotOn ? 'n_exit_done' : 'n_exit_cancel'), 'success')
          : prev));
        break;
      case 'arrived':
        audioEngine.playAutopilotStop();
        setGameState((prev) => notify({ ...prev, isAutopilotOn: false, isCruiseControlOn: false, pinnedWaypoint: null, autopilotRoute: [], autopilotRouteIndex: 0, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(prev, 'n_arrived'), 'success'));
        break;
      case 'batteryEmpty':
        setGameState((prev) => notify(prev, tr(prev, 'n_battery_empty'), 'danger'));
        break;
      case 'cruiseOff':
        setGameState((prev) => (prev.isCruiseControlOn ? { ...prev, isCruiseControlOn: false } : prev));
        break;
      case 'freeCamSpeed':
        setGameState((prev) => ({ ...prev, freeCamSpeed: e.mps }));
        break;
      case 'tiltUnavailable':
        // No gyroscope (or refused): back to steering with the thumb
        setGameState((prev) => notify({ ...prev, settings: { ...prev.settings!, touchSteering: 'swipe' } }, tr(prev, 'n_tilt_unavailable'), 'warning'));
        break;
      case 'tiltCalibrated':
        setGameState((prev) => notify(prev, tr(prev, 'n_tilt_calibrated'), 'info'));
        break;
      case 'radial':
        setRadial({ open: e.open, ring: e.ring, sel: e.sel });
        break;
      case 'touchpadDetected':
        // (mouse mode: asked once, never switched alone)
        if (!stateRef.current.settings?.touchpadPromptAnswered && !stateRef.current.settings?.touchpadControls) setPadPrompt(true);
        break;
      case 'webglLost':
        setWebglLost(true);
        break;
      case 'worldSky':
        // Shared world: the host's weather and day / night cycle
        setGameState((prev) => (prev.weather === e.weather && Boolean(prev.isDayNightAutoCycle) === e.auto ? prev : { ...prev, weather: e.weather, isDayNightAutoCycle: e.auto }));
        break;
      case 'autopilotBlocked':
        audioEngine.playAutopilotAlert();
        if (e.first) setGameState((prev) => notify(prev, tr(prev, 'n_ap_blocked'), 'warning'));
        break;
      case 'throttle':
        // Middle click ×1: throttle held · ×2: back to 0 %
        setGameState((prev) => notify(prev, e.held ? tr(prev, 'n_throttle_hold', { pct: e.percent }) : tr(prev, 'n_throttle_reset'), 'info'));
        break;
      case 'blindSpot':
        // The autopilot holds back: something in the blind spot on that side
        audioEngine.playBlindSpotBeep();
        setGameState((prev) => notify(prev, tr(prev, e.side === 'left' ? 'n_blind_left' : 'n_blind_right'), 'warning'));
        break;
      case 'autopilotPass':
        setGameState((prev) => notify(prev, tr(prev, `n_pass_${e.what}`), e.what === 'done' ? 'success' : 'info'));
        break;
      case 'waypointReached':
        audioEngine.playPurchaseSuccess();
        setGameState((prev) => (prev.pinnedWaypoint
          ? notify({ ...prev, pinnedWaypoint: null, autopilotRoute: [], autopilotRouteIndex: 0 }, tr(prev, 'n_arrived'), 'success')
          : prev));
        break;
      default:
        break;
    }
  }, []);

  // --- TENZA Stores ---------------------------------------------------------------------------
  // (walking away from the board or the studio closes its sheet)
  useEffect(() => {
    const it = gameState.nearbyInteraction;
    const ui = storeUi.current;
    if (ui.presenting) return;
    if (ui.sheet !== null && !(it?.kind === 'store' && it.id === `board:${ui.sheet}`)) closeStoreUi();
    else if (ui.studio && !(it?.kind === 'store' && it.id === 'custom')) closeStoreUi();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.nearbyInteraction]);

  /** Closes the store's sheets and the presentation camera (the board on display settles back). */
  const closeStoreUi = useCallback(() => {
    const e = engineRef.current;
    const ui = storeUi.current;
    if (ui.sheet === null && !ui.presenting && !ui.studio) return;
    ui.closedAt = performance.now();
    setStoreSheet(null);
    setPresenting(false);
    setStudioOpen(false);
    e?.storeSelect(null);
    e?.setPresentation(null);
    e?.setStudioPreview(null);
  }, []);

  /** E at a point of a store (inside), or in front of it on the board (park it on a rack). */
  const storeInteract = useCallback((id: string) => {
    const e = engineRef.current;
    if (id === 'park' || id === 'lot') {
      setGameState((prev) => notify({ ...prev, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false }, tr(prev, id === 'lot' ? 'st_n_lot_parked' : 'st_n_parked'), 'info'));
      audioEngine.playChime();
      return;
    }
    if (id.startsWith('board:')) {
      const n = Number(id.slice(6));
      setStoreSheet(n);
      e?.storeSelect(n);
      audioEngine.playChime();
      return;
    }
    switch (id) {
      case 'accessories': case 'chargers': case 'character':
        setShopTab(id as ShopTab);
        open('shop');
        return;
      // Yaoundé's street stores: the whole shop, from the door
      case 'boutique':
        setShopTab('hoverboards');
        open('shop');
        return;
      case 'custom':
        setStudioOpen(true);
        e?.setPresentation('studio');
        audioEngine.playChime();
        return;
      case 'workshop': open('station'); return;
      case 'charge': open('charging'); return;
      case 'advisor':
        setNpcId(STORE_ADVISOR_ID);
        open('npc');
        audioEngine.playChime();
        return;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A free 90 s ride on the store's track on a board not owned. */
  const startTestRide = useCallback((boardId: number) => {
    const s = stateRef.current;
    const e = engineRef.current;
    const storeId = e?.storeInside;
    const st = getStore(storeId);
    if (!e || !st || !hasTestTrack(st)) return;
    const r = startTestDrive(s, boardId, st.id);
    if ('reason' in r) {
      audioEngine.playBuzzer();
      const key = r.reason === 'limited' ? 'st_n_test_limited' : r.reason === 'owned' ? 'st_n_test_owned' : r.reason === 'busy' ? 'st_n_test_busy' : 'st_n_test_cooldown';
      setGameState((prev) => notify(prev, tr(prev, key, { min: Math.ceil(testDriveWait(prev, boardId) / 60) }), 'warning'));
      return;
    }
    const next = r.state;
    closeStoreUi();
    const p = trackStart(st);
    e.placeRider(p.x, p.z, p.heading);
    audioEngine.playTeleportSound();
    setGameState(() => notify(next, tr(next, 'st_n_test_start', { name: getHoverboard(boardId).name }), 'success'));
  }, [closeStoreUi]);

  /** The test ride is over: on foot before the store, the rider's own board on a rack, exactly as it was. */
  const finishTestRide = useCallback((why: 'time' | 'left' | 'ended') => {
    const s = stateRef.current;
    const td = s.testDrive;
    if (!td) return;
    const st = getStore(td.storeId);
    const e = engineRef.current;
    if (st && e) {
      const f = storeFront(st);
      e.placeRider(f.x, f.z, f.heading, e.storeRack(st.id) ?? undefined);
    }
    stateRef.current = { ...s, testDrive: null };
    audioEngine.playTeleportSound();
    setGameState((prev) => {
      if (!prev.testDrive) return prev;
      const next = endTestDrive(prev);
      return notify(next, tr(next, why === 'left' ? 'st_n_test_left' : 'st_n_test_time'), 'info');
    });
  }, []);

  // A board of one's garage's rack taken (E by it, or a click on it): it is equipped, the one ridden till now goes on the rack
  const takeHomeBoard = useCallback((id?: number) => {
    if (stateRef.current.testDrive) return;
    const got = engineRef.current?.homeTakeBoard(id);
    if (got === null || got === undefined) return;
    audioEngine.playChime();
    setGameState((p) => {
      const r = switchHoverboard(p, got);
      if ('reason' in r) return notify(p, tr(p, 'n_board_dismount_first'), 'warning');
      return notify(r.state, tr(r.state, 'n_home_board_taken', { name: getHoverboard(got).name }), 'success');
    });
  }, []);
  takeHomeBoardRef.current = takeHomeBoard;

  // A board out (TENZA app › Remote), E by it: it is equipped and ridden, the one ridden till now stays out where it was parked
  const takeOutBoard = useCallback((id: number) => {
    if (stateRef.current.testDrive || stateRef.current.isMounted) return;
    const left = engineRef.current?.takeOutBoard(id);
    if (!left) return;
    setGameState((p) => {
      const next = swapOutBoard(p, id, left);
      if (!next) return p;
      return notify(next, tr(next, 'n_out_taken', { name: getHoverboard(id).name }), 'success');
    });
    mount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // (a board sold, or equipped from the garage: no longer out; the Supporter Pack withdrawn: 3 at most again)
  useEffect(() => {
    setGameState((p) => cleanBoardsOut(p));
  }, [gameState.ownedHoverboardIds, gameState.equippedHoverboardId, gameState.supporter?.active]);

  // The bill after a fire (systems/Hospital): paid now, or a debt; the hospital's answered, the rider is back on their feet
  const answerBill = useCallback((now: boolean) => {
    const cur = stateRef.current;
    const b = cur.pendingBill;
    if (!b) return;
    // (not enough money to pay now: the button is disabled, nothing happens)
    if (now && cur.money < b.total) { audioEngine.playBuzzer(); return; }
    setGameState((p) => {
      const paid = now ? payBillNow(p) : deferBill(p);
      if (!paid) return p;
      let next: GameState = paid;
      if (b.kind === 'hospital') next = { ...next, isDead: false, isRagdoll: false, isMounted: false };
      const key = `n_bill_${b.kind}_${now ? 'paid' : 'debt'}`;
      return notify(next, tr(p, key, { amount: fmtMoney(b.total), name: getHoverboard(b.boardId).name }), now ? 'success' : 'warning');
    });
    if (b.kind === 'hospital') engineRef.current?.revive();
    // (let go by the police; from 4 stars, out of its nearest station)
    if (b.kind === 'fine') engineRef.current?.releasedByPolice(Boolean(b.station));
    if (now) audioEngine.playPurchaseSound();
    else audioEngine.playChime();
  }, []);

  const handleInteract = useCallback(() => {
    const s = stateRef.current;
    const it = s.nearbyInteraction;
    const ui = storeUi.current;
    // (E right after a store overlay closed with it: nothing more)
    if (performance.now() - ui.closedAt < 300) return;
    if (ui.presenting) return;
    if (ui.sheet !== null || ui.studio) {
      closeStoreUi();
      return;
    }
    if (it?.kind === 'store' && it.id) {
      storeInteract(it.id);
      return;
    }
    if (it?.kind === 'npc' && it.id) {
      setNpcId(it.id);
      open('npc');
      audioEngine.playChime();
      return;
    }
    if (it?.kind === 'station') {
      open('charging');
      return;
    }
    if (it?.kind === 'wash') {
      washBoard();
      return;
    }
    // (at a home on foot, its things are R's: E gets on the board)
    if (it?.kind === 'home' && s.isMounted) {
      // on the board: its garage opens or shuts; another's door stays shut
      if (it.id === 'locked') setGameState((p) => notify(p, tr(p, 'n_home_locked'), 'info'));
      else if (engineRef.current?.homeInteract()) audioEngine.playChime();
      return;
    }
    if (it?.kind === 'metro') {
      metroGo();
      return;
    }
    if (it?.kind === 'airport') {
      open('world');
      return;
    }
    if (it?.kind === 'hospital') {
      // Hôpital TENZA's desk: the injuries cared for (pay now, or later)
      setGameState((p) => {
        if (p.pendingBill) return p;
        const bill = careBill(p);
        return bill ? { ...p, pendingBill: bill } : notify(p, tr(p, 'n_care_fine'), 'success');
      });
      audioEngine.playChime();
      return;
    }
    if (it?.kind === 'police') {
      // A police station: the fine paid of one's own accord, for less
      setGameState((p) => (p.pendingBill || !p.wanted?.fine ? p : { ...p, pendingBill: fineBill(p.wanted, 0, true) }));
      audioEngine.playChime();
      return;
    }
    if (it?.kind === 'nyStand') {
      // The stand at the summit: the NEW YEAR 2027 edition for 200 000 $, once it is no longer in the stores
      setGameState((p) => {
        if (p.ownedHoverboardIds.includes(NY_ID)) return notify(p, tr(p, 'ny_stand_owned'), 'info');
        if (nyPhase() === 'retired') return notify(p, tr(p, 'holiday_retired'), 'info');
        if (nyPhase() !== 'over') return notify(p, tr(p, 'ny_stand_sale'), 'info');
        return applyShop(p, buyNewYearAtSummit(p, !p.isMounted), 'ny_bought_summit');
      });
      return;
    }
    if (it?.kind === 'board' && it.id?.startsWith('out:') && !s.isMounted) {
      takeOutBoard(Number(it.id.slice(4)));
      return;
    }
    if (it?.kind === 'ice') {
      strikeIce();
      return;
    }
    if (!s.isMounted) mountHere();
    else dismount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // R on foot at a home: its door's lock, the doorbell, the TV, the garage, the rack
  const bellAt = useRef(0);
  const handleHomeUse = useCallback(() => {
    const s = stateRef.current;
    const it = s.nearbyInteraction;
    if (s.isMounted || it?.kind !== 'home') return;
    switch (it.id) {
      case 'lock':
      case 'unlock': {
        const locked = it.id === 'lock';
        homeShare.setLocked(locked);
        audioEngine.playChime();
        setGameState((p) => notify(p, tr(p, locked ? 'n_home_locked_now' : 'n_home_unlocked_now'), 'info'));
        return;
      }
      case 'bell': {
        // (one ring each 3 s)
        const now = performance.now();
        if (now - bellAt.current < 3000) return;
        bellAt.current = now;
        audioEngine.playDoorbell();
        const here = homeShare.here;
        if (here) mp.ring(here.code, here.id);
        setGameState((p) => notify(p, here ? tr(p, 'n_bell_rang', { name: here.name }) : tr(p, 'n_bell_noone'), 'info'));
        return;
      }
      case 'guest_tv':
        homeTvSync.watch();
        homeTvSync.tick(mp.remoteHomes());
        audioEngine.playChime();
        return;
      case 'locked': setGameState((p) => notify(p, tr(p, 'n_home_locked'), 'info')); return;
      case 'visit_over': setGameState((p) => notify(p, tr(p, 'n_home_visit_locked'), 'info')); return;
      case 'tv': open('tv'); return;
      case 'board_take': takeHomeBoard(); return;
      default:
        if (engineRef.current?.homeInteract()) audioEngine.playChime();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // TENZA NEW YEAR 2027: the first time it is switched on, its cinematic POWER ON film (full screen, with its sound)
  const [nyIntro, setNyIntro] = useState(false);
  useEffect(() => {
    if (nyIntro || !startupDone || gameState.nyIntroPlayed) return;
    if (gameState.equippedHoverboardId === NY_ID && gameState.isBoardPowered !== false && gameState.ownedHoverboardIds.includes(NY_ID)) setNyIntro(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.equippedHoverboardId, gameState.isBoardPowered, gameState.nyIntroPlayed, startupDone]);

  // TENZA NEW YEAR 2027: the first time it is equipped, Golden Fireworks round the rider and its emblem lights up
  useEffect(() => {
    if (gameState.equippedHoverboardId !== NY_ID || gameState.nyCelebrated || !startupDone) return;
    const id = window.setTimeout(() => {
      if (!engineRef.current) return;
      engineRef.current.celebrate();
      setGameState((p) => notify({ ...p, nyCelebrated: true }, tr(p, 'ny_celebrate'), 'success'));
    }, 600);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.equippedHoverboardId, gameState.nyCelebrated, startupDone]);

  /** At a wash station: wash the board (5 $), unless it is clean already or money is short. */
  const washBoard = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || engine.isWashing) return;
    const g = engine.boardGrime;
    if (g.snow < 0.03 && g.dirt < 0.03) {
      setGameState((prev) => notify(prev, tr(prev, 'n_wash_clean'), 'info'));
      return;
    }
    if ((stateRef.current.money ?? 0) < WASH_PRICE) {
      audioEngine.playBuzzer();
      setGameState((prev) => notify(prev, tr(prev, 'n_wash_money', { price: fmtMoney(WASH_PRICE) }), 'warning'));
      return;
    }
    if (!engine.startWash()) return;
    audioEngine.playCashRegister();
    setGameState((prev) => notify({ ...prev, money: Math.round(((prev.money ?? 0) - WASH_PRICE) * 100) / 100 }, tr(prev, 'n_wash_start', { price: fmtMoney(WASH_PRICE) }), 'info'));
  }, []);

  /** The TENZA app's « Call »: the board comes when it is parked out of reach (else get on it). Nothing else calls it. */
  const mountOrSummon = useCallback(() => {
    const engine = engineRef.current;
    // (inside a TENZA Store the board waits on its rack outside)
    if (engine?.storeInside) {
      audioEngine.playBuzzer();
      setGameState((prev) => notify(prev, tr(prev, 'st_n_board_outside'), 'info'));
      return;
    }
    if (metroRefuses()) return;
    if (engine?.isBoardFlying()) return; // already on its way
    if (engine && engine.distanceToBoard() > 3.5) {
      if (engine.boardFrozen) {
        // (stuck in the ice, far away: it warms itself free, then comes)
        audioEngine.playFanJam();
        const s = engine.defrostAndCall();
        setGameState((prev) => notify(prev, tr(prev, 'n_ice_defrost', { s }), 'info'));
        return;
      }
      engine.summonBoard();
      // (the e-skate rolls in on its wheels: no teleport sound)
      if (engine.isSkateRolling()) audioEngine.playSkatePower('ready');
      else audioEngine.playTeleportSound();
      setGameState((prev) => notify(prev, tr(prev, prev.equippedHoverboardId === ESKATE_ID ? 'n_skate_summoned' : 'n_board_summoned'), 'info'));
      return;
    }
    mount();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The phone out, on the TENZA app: the only place that calls the board and switches it on. */
  const openTenzaApp = useCallback(() => {
    if (!startupDoneRef.current) return;
    audioEngine.playChime();
    phoneRef.current.setOpen(true);
    phoneRef.current.showApp('tenza');
  }, []);

  /** E, or the round button: get on the board within reach. Far or off, the TENZA app does it (`toApp`: opened at once, no keys on touch screens). */
  // The metro: off the board, the picture goes dark, down to the platform (or back up)
  const [metroDark, setMetroDark] = useState(false);
  const metroBusy = useRef(false);
  const metroGo = useCallback(() => {
    // (the way back up to the street stays open)
    if (metroBusy.current || (!telemetryStore.get().metro && noEscape())) return;
    metroBusy.current = true;
    audioEngine.playChime();
    setMetroDark(true);
    // (off the board first: the engine must know it before the way down)
    setGameState((p) => (p.isMounted ? { ...p, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false } : p));
    window.setTimeout(() => {
      // (one learns it on the way down)
      if (engineRef.current?.metroUse() === 'down') setGameState((p) => notify(p, tr(p, 'n_metro_board'), 'info'));
      window.setTimeout(() => {
        setMetroDark(false);
        metroBusy.current = false;
      }, 260);
    }, 320);
  }, []);

  /** No hoverboards in the metro, called, ridden or switched on: it says so. */
  const metroRefuses = useCallback(() => {
    // (nor in the hands of the police)
    if (engineRef.current?.arrested) {
      audioEngine.playBuzzer();
      setGameState((p) => notify(p, tr(p, 'n_police_held'), 'warning'));
      return true;
    }
    if (!engineRef.current?.underground) return false;
    audioEngine.playBuzzer();
    setGameState((p) => notify(p, tr(p, 'n_metro_board'), 'warning'));
    return true;
  }, []);

  /** A blow on the ice that holds the board (systems/Climate): the last one frees it. */
  const strikeIce = useCallback(() => {
    if (engineRef.current?.strikeBoardIce() === 0) setGameState((p) => notify(p, tr(p, 'n_ice_free'), 'success'));
  }, []);
  /** The board stuck in the ice does not start: its fans strain, and it says why. */
  const iceRefuses = useCallback(() => {
    if (!engineRef.current?.boardFrozen) return false;
    audioEngine.playFanJam();
    setGameState((p) => notify(p, tr(p, 'n_ice_stuck'), 'warning'));
    return true;
  }, []);

  /** Switches the board on or off (the TENZA app's button; E for the e-skate). */
  const switchPower = useCallback(() => {
    if (stateRef.current.isBoardPowered === false && iceRefuses()) return;
    setGameState((p) => {
      const on = !(p.isBoardPowered ?? true);
      const next = { ...p, isBoardPowered: on, isMounted: on ? p.isMounted : false, isAutopilotOn: false, isCruiseControlOn: false };
      // (the e-skate plays its own start-up and says BOARD READY once its LEDs are all lit)
      if (p.equippedHoverboardId === ESKATE_ID) return on ? next : notify(next, tr(p, 'n_power_off'), 'info');
      if (on) audioEngine.playPurchaseSound(); else audioEngine.playBuzzer();
      return notify(next, tr(p, on ? 'n_power_on' : 'n_power_off'), 'info');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mountHere = useCallback((toApp = false) => {
    const engine = engineRef.current;
    if (engine?.isBoardFlying()) return;
    // (in the metro the board waits at the exit)
    if (metroRefuses()) return;
    // (stuck in the ice, within reach: E and the round button break it)
    if (engine?.boardFrozen && !engine.storeInside && engine.distanceToBoard() < 3.5) {
      strikeIce();
      return;
    }
    const far = (engine?.distanceToBoard() ?? 0) > 3.5;
    if (engine?.storeInside || (!far && stateRef.current.isBoardPowered !== false)) mountOrSummon();
    // (the e-skate has its button on the deck: E switches it on, E again gets on it)
    else if (!far && stateRef.current.equippedHoverboardId === ESKATE_ID) switchPower();
    else if (toApp) openTenzaApp();
    else {
      audioEngine.playBuzzer();
      setGameState((p) => notify(p, tr(p, far ? 'n_call_in_app' : 'n_power_first'), 'info'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dismount = useCallback(() => {
    audioEngine.playChime();
    setGameState((prev) => ({ ...prev, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false }));
  }, []);

  const mount = useCallback(() => {
    if (metroRefuses() || iceRefuses()) return;
    setGameState((prev) => {
      if (prev.isDead) return prev;
      const board = getHoverboard(prev.equippedHoverboardId);
      const health = prev.boardHealth ?? 100;
      if (!board.isIndestructible && prev.equippedHoverboardId !== 0 && health <= 0) {
        audioEngine.playBuzzer();
        return notify(prev, tr(prev, 'n_board_broken'), 'danger');
      }
      if (prev.isBoardPowered === false) {
        audioEngine.playBuzzer();
        return notify(prev, tr(prev, 'n_power_first'), 'warning');
      }
      audioEngine.playPurchaseSound();
      return { ...prev, isMounted: true, isRagdoll: false };
    });
  }, []);

  const onAction = useCallback((a: GameAction) => {
    const s = stateRef.current;
    switch (a) {
      case 'pause': {
        const now = performance.now();
        if (now - lastPauseToggle.current < 250) return;
        lastPauseToggle.current = now;
        // a store's sheet or its turning camera goes away first
        if (storeUi.current.presenting) {
          setPresenting(false);
          engineRef.current?.setPresentation(storeUi.current.studio ? 'studio' : null);
          return;
        }
        if (storeUi.current.sheet !== null || storeUi.current.studio) { closeStoreUi(); return; }
        if (s.showInsuranceModal) { setGameState((p) => ({ ...p, showInsuranceModal: false })); return; }
        if (s.showDataOptimizerModal) { setGameState((p) => ({ ...p, showDataOptimizerModal: false })); return; }
        const closable = modalsRef.current.filter((m) => m !== 'login');
        if (closable.length > 0) {
          close(closable[closable.length - 1]);
          return;
        }
        // The phone goes away first, then the pause menu opens
        if (phoneRef.current.open && !s.isPaused) {
          phoneRef.current.setOpen(false);
          return;
        }
        if (!stateRef.current.isPaused) audioEngine.playChime();
        setGameState((p) => ({ ...p, isPaused: !p.isPaused }));
        return;
      }
      case 'map': toggle('map'); return;
      case 'music': toggle('music'); return;
      case 'phone':
        // (never over the start-up screens)
        if (!startupDoneRef.current) return;
        audioEngine.playChime();
        phoneRef.current.toggle();
        return;
      case 'help':
        setGameState((p) => ({ ...p, settings: { ...p.settings!, showControlsHint: !(p.settings?.showControlsHint ?? true) } }));
        return;
      case 'interact': handleInteract(); return;
      case 'homeUse': handleHomeUse(); return;
      case 'boardMount':
        if (!s.isMounted) mountOrSummon();
        return;
      case 'boardMountHere':
        // (the round button: mount now, or the TENZA app when the board is far or off)
        if (!s.isMounted) mountHere(true);
        return;
      case 'tenzaApp': openTenzaApp(); return;
      case 'powerKey':
        // (F no longer powers the board: it says where)
        setGameState((p) => notify(p, tr(p, 'n_power_in_app'), 'info'));
        return;
      case 'boardDismount':
        if (!s.isMounted) return;
        // (the button, unlike E, waits for the board to be almost stopped: a stray tap at speed throws nobody off)
        if ((telemetryStore.get().speedKmh || 0) >= 5) {
          audioEngine.playBuzzer();
          setGameState((p) => notify(p, tr(p, 'mbtn_stop_first'), 'warning'));
          return;
        }
        dismount();
        return;
      case 'power':
        switchPower();
        return;
      case 'chat':
        if (mp.getSnapshot().status === 'online') setChatOpen(true);
        else setGameState((p) => notify(p, tr(p, 'n_chat_offline'), 'info'));
        return;
      case 'cursorFree':
        setGameState((p) => notify(p, tr(p, 'n_cursor_free'), 'info'));
        return;
      case 'cursorRetry':
        setGameState((p) => notify(p, tr(p, 'n_cursor_retry'), 'info'));
        return;
      case 'toggleMouse':
        setGameState((p) => {
          const on = !(p.settings?.mouseControls ?? true);
          audioEngine.playChime();
          return notify({ ...p, settings: { ...p.settings!, mouseControls: on } }, tr(p, on ? 'n_mouse_on' : 'n_mouse_off'), 'info');
        });
        return;
      case 'lights':
        setGameState((p) => {
          const on = !(p.isHeadlightOn ?? false);
          audioEngine.playChime();
          return { ...p, isHeadlightOn: on };
        });
        return;
      case 'cruise':
        setGameState((p) => {
          if (p.isCruiseControlOn) {
            audioEngine.playBuzzer();
            return notify({ ...p, isCruiseControlOn: false, isAutopilotOn: false }, tr(p, 'n_cruise_off'), 'info');
          }
          if (!p.isMounted) return p;
          // Set to the current speed (to the km/h), up to the board's top speed as ridden
          const max = Math.round(rideTopSpeedKmh(p));
          const now = telemetryStore.get().speedKmh || 0; // 20 Hz value, not the 4 Hz state
          const cur = Math.max(3, Math.min(max, roundSpeedKmh(now >= 3 ? now : Math.min(20, max), p.settings?.unitSystem === 'imperial')));
          audioEngine.playPurchaseSound();
          return notify({ ...p, isCruiseControlOn: true, cruiseSpeedKmh: cur }, tr(p, 'n_cruise_on', { speed: cur }), 'info');
        });
        return;
      case 'cruiseUp':
      case 'cruiseDown':
        // Exactly +1 / -1 km/h per press (holding the key keeps stepping); with the
        // autopilot it sets the speed of the road being driven (town / highway)
        setGameState((p) => stepCruiseSpeed(p, a === 'cruiseUp' ? 1 : -1, isOnHighwayZone(telemetryStore.get().x, telemetryStore.get().z)));
        return;
      case 'autopilotArm':
        // First press of P: a second one right after turns the autopilot on
        setGameState((p) => (p.isAutopilotOn ? p : notify(p, tr(p, 'n_ap_press_again'), 'info')));
        return;
      case 'autopilot':
        // Engaging with a waypoint: plan the route from where the rider is now.
        if (!stateRef.current.isAutopilotOn && stateRef.current.pinnedWaypoint) rebuildRoute();
        setGameState((p) => {
          if (p.isAutopilotOn) {
            audioEngine.playAutopilotStop();
            return notify({ ...p, isAutopilotOn: false, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(p, 'n_ap_off'), 'info');
          }
          const module = getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier);
          if (!module) {
            audioEngine.playBuzzer();
            return notify(p, tr(p, 'n_ap_no_module'), 'warning');
          }
          if (!p.isMounted || p.isRagdoll) return notify(p, tr(p, 'n_ap_mount_first'), 'warning');
          audioEngine.playAutopilotStart();
          // The autopilot carries on in the town lane the rider is in (hover lanes included)
          const tel = telemetryStore.get();
          const cityLane = cityLaneAt({ x: tel.x, z: tel.z, heading: tel.heading }) ?? 'outer';
          // Same on the highway: it keeps the lane the rider is in (off it: the right one), no lane change by itself
          const highwayLane: 'left' | 'right' = isOnHighwayCarriageway(tel.x, tel.z) && Math.abs(highwayOffset(tel.x, tel.z).off) < 6.6 ? 'left' : 'right';
          // The autopilot keeps the set speeds (town: cruise control value, highway:
          // its own value), brought within what this board and module can do.
          const r = autopilotSpeedRange(p);
          const cruise = Math.max(3, Math.min(r.cityMax, Math.round(p.cruiseSpeedKmh ?? 40)));
          const hwKmh = Math.max(r.hwMin, Math.min(r.hwMax, Math.round(p.autopilotHighwayKmh ?? 110)));
          // Without a waypoint: straight on (turns only when asked), unless the
          // rider asked the Pro module for the "balade automatique"
          const msg = p.pinnedWaypoint ? 'n_ap_on' : module === 'pro' && p.autopilotRoam ? 'n_ap_on_roam' : 'n_ap_on_free';
          return notify({ ...p, isAutopilotOn: true, isLaneKeepOn: false, cruiseSpeedKmh: cruise, autopilotHighwayKmh: hwKmh, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false, autopilotHighwayEntryQueued: false, autopilotCityLane: cityLane, highwayLane }, tr(p, msg, { module: module.toUpperCase() }), 'success');
        });
        return;
      case 'regen':
        // Q: regenerative braking on / off
        setGameState((p) => {
          const on = !p.isRegenOn;
          if (on) audioEngine.playPurchaseSound(); else audioEngine.playChime();
          return notify({ ...p, isRegenOn: on }, tr(p, on ? 'n_regen_on' : 'n_regen_off'), 'info');
        });
        return;
      case 'accCloser':
      case 'accFarther':
        // ↑ / ↓: following distance of the lane keeping / adaptive cruise / autopilot
        setGameState((p) => {
          const cur = p.autopilotSafetyDistance ?? 20;
          const next = Math.max(5, Math.min(60, cur + (a === 'accCloser' ? -5 : 5)));
          if (next === cur) {
            audioEngine.playBuzzer();
            return notify(p, tr(p, a === 'accCloser' ? 'n_acc_min' : 'n_acc_max'), 'info');
          }
          audioEngine.playChime();
          const secs = Math.max(0.5, Math.min(2.5, 0.4 + next * 0.035)).toFixed(1);
          return notify({ ...p, autopilotSafetyDistance: next }, tr(p, 'n_acc_gap', { m: next, s: secs }), 'info');
        });
        return;
      case 'laneKeep':
        // J: automatic lane keeping (every board). The autopilot drives on its own, so one or the other.
        setGameState((p) => {
          if (p.isLaneKeepOn) {
            audioEngine.playAutopilotStop();
            return notify({ ...p, isLaneKeepOn: false }, tr(p, 'n_lk_off'), 'info');
          }
          if (!p.isMounted || p.isRagdoll) return notify(p, tr(p, 'n_lk_mount_first'), 'warning');
          audioEngine.playAutopilotStart();
          return notify({ ...p, isLaneKeepOn: true, isAutopilotOn: false, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(p, 'n_lk_on'), 'success');
        });
        return;
      case 'autopilotPass': {
        // Overtake (Advanced and Pro): the engine looks for a gap and tells what becomes of it
        const p = stateRef.current;
        if (!p.isAutopilotOn) return;
        if (getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier) === 'basic') setGameState((q) => notify(q, tr(q, 'n_ap_lane_basic'), 'info'));
        else {
          audioEngine.playChime();
          engineRef.current?.askPass();
        }
        return;
      }
      case 'autopilotLaneLeft':
      case 'autopilotLaneRight':
        stepCityLane(a === 'autopilotLaneLeft' ? -1 : 1);
        return;
      case 'laneKeepLeft':
      case 'laneKeepRight':
      case 'laneKeepTurnLeft':
      case 'laneKeepTurnRight':
        // (from the phone / tablet buttons: the engine keeps the lanes)
        engineRef.current?.runAction(a);
        return;
      case 'autopilotExit': {
        // X: in town with the autopilot on, lane to the right; on the highway,
        // take the next exit (engages the autopilot if needed)
        const tel = telemetryStore.get();
        if (stateRef.current.isAutopilotOn && !isOnHighwayZone(tel.x, tel.z)) {
          stepCityLane(1);
          return;
        }
        setGameState((p) => {
          if (p.autopilotHighwayExitQueued) return notify({ ...p, autopilotHighwayExitQueued: false }, tr(p, 'n_exit_cancel'), 'info');
          if (!p.isMounted || p.isRagdoll) return notify(p, tr(p, 'n_ap_mount_first'), 'warning');
          const ex = nextHighwayExit({ x: tel.x, z: tel.z, heading: tel.heading });
          if (!ex) return notify(p, tr(p, 'n_exit_not_highway'), 'warning');
          if (p.pinnedWaypoint) return notify(p, tr(p, 'n_exit_gps'), 'info');
          const module = getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier);
          if (!module) {
            audioEngine.playBuzzer();
            return notify(p, tr(p, 'n_ap_no_module'), 'warning');
          }
          let next: GameState = { ...p, autopilotHighwayExitQueued: true, autopilotQueuedTurn: null };
          if (!p.isAutopilotOn) {
            audioEngine.playAutopilotStart();
            const r = autopilotSpeedRange(p);
            next = { ...next, isAutopilotOn: true, isLaneKeepOn: false, autopilotCityLane: 'outer', autopilotHighwayKmh: Math.max(r.hwMin, Math.min(r.hwMax, Math.round(p.autopilotHighwayKmh ?? 110))) };
          } else audioEngine.playChime();
          return notify(next, tr(p, 'n_exit_queued', { exit: tr(p, `ramp_${ex.k}`), dist: Math.round(ex.dist) }), 'success');
        });
        return;
      }
      case 'autopilotEntry': {
        // U: in town, take the highway by the quickest ramp (engages the autopilot if needed)
        const tel = telemetryStore.get();
        setGameState((p) => {
          if (p.autopilotHighwayEntryQueued) return notify({ ...p, autopilotHighwayEntryQueued: false }, tr(p, 'n_entry_cancel'), 'info');
          if (!p.isMounted || p.isRagdoll) return notify(p, tr(p, 'n_ap_mount_first'), 'warning');
          if (isOnHighwayZone(tel.x, tel.z)) return notify(p, tr(p, 'n_entry_on_highway'), 'info');
          if (p.pinnedWaypoint) return notify(p, tr(p, 'n_entry_gps'), 'info');
          const module = getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier);
          if (!module) {
            audioEngine.playBuzzer();
            return notify(p, tr(p, 'n_ap_no_module'), 'warning');
          }
          let next: GameState = { ...p, autopilotHighwayEntryQueued: true, autopilotQueuedTurn: null };
          if (!p.isAutopilotOn) {
            audioEngine.playAutopilotStart();
            const r = autopilotSpeedRange(p);
            next = { ...next, isAutopilotOn: true, isLaneKeepOn: false, autopilotCityLane: 'outer', autopilotHighwayKmh: Math.max(r.hwMin, Math.min(r.hwMax, Math.round(p.autopilotHighwayKmh ?? 110))) };
          } else audioEngine.playChime();
          return next;
        });
        return;
      }
      case 'autopilotLeft':
      case 'autopilotRight': {
        audioEngine.playChime();
        const tel = telemetryStore.get();
        if (isOnHighwayZone(tel.x, tel.z)) {
          // On the highway A / D pick the lane (Advanced and Pro)
          const lane = a === 'autopilotLeft' ? 'left' : 'right';
          setGameState((p) => (getAutopilotModule(p.equippedHoverboardId, p.subscriptionTier) === 'basic'
            ? notify(p, tr(p, 'n_ap_lane_basic'), 'info')
            : notify({ ...p, highwayLane: lane }, tr(p, lane === 'left' ? 'n_ap_lane_left' : 'n_ap_lane_right'), 'info')));
        } else {
          // (a turn asked for takes over from a "take the highway" request)
          setGameState((p) => {
            const next = { ...p, autopilotQueuedTurn: a === 'autopilotLeft' ? 'left' as const : 'right' as const, autopilotHighwayEntryQueued: false };
            return p.autopilotHighwayEntryQueued ? notify(next, tr(p, 'n_entry_cancel'), 'info') : next;
          });
        }
        return;
      }
      case 'emergencyBrake':
        audioEngine.playBuzzer();
        setGameState((p) => notify({ ...p, isAutopilotOn: false, isCruiseControlOn: false, autopilotQueuedTurn: null, autopilotHighwayExitQueued: false }, tr(p, 'n_emergency_brake'), 'warning'));
        return;
      case 'view':
        // C: first person (the rider's eyes) / third person
        setGameState((p) => {
          audioEngine.playChime();
          const fp = !p.isFirstPersonView;
          return notify({ ...p, isFirstPersonView: fp }, tr(p, fp ? 'n_view_fp' : 'n_view_tp'), 'info');
        });
        return;
      case 'speedLimit': {
        // N / button: the speed of the signs, only when the rider asks for it
        const tel = telemetryStore.get();
        setGameState((p) => {
          const here = speedLimitAt(tel.x, tel.z);
          if (p.isAutopilotOn) {
            const r = autopilotSpeedRange(p);
            const city = Math.max(3, Math.min(r.cityMax, LIMIT_CITY));
            const hw = Math.max(r.hwMin, Math.min(r.hwMax, LIMIT_HIGHWAY));
            audioEngine.playPurchaseSound();
            return notify({ ...p, cruiseSpeedKmh: city, autopilotHighwayKmh: hw }, tr(p, 'n_limit_ap', { city, hw }), 'info');
          }
          if (p.isCruiseControlOn) {
            const speed = Math.max(3, Math.min(Math.round(rideTopSpeedKmh(p)), here));
            audioEngine.playPurchaseSound();
            return notify({ ...p, cruiseSpeedKmh: speed }, tr(p, 'n_limit_cruise', { speed }), 'info');
          }
          audioEngine.playChime();
          return notify(p, tr(p, 'n_limit_here', { speed: here }), 'info');
        });
        return;
      }
      case 'freeCam':
        // F8 / B: free camera in / out (the hoverboard keys do nothing meanwhile)
        setGameState((p) => {
          audioEngine.playChime();
          const on = !p.isFreeCam;
          return notify({ ...p, isFreeCam: on }, tr(p, on ? 'n_freecam_on' : 'n_freecam_off'), 'info');
        });
        return;
      case 'driveMode':
        setGameState((p) => {
          const modes = ['eco', 'standard', 'sport'] as const;
          const next = modes[(modes.indexOf(p.drivingMode || 'standard') + 1) % 3];
          audioEngine.playChime();
          // (the e-skate: its remote's Mode button, ECO / STREET / SPORT and their top speeds)
          const msg = p.equippedHoverboardId === ESKATE_ID ? tr(p, `sk_mode_${skateModeOf(next)}`) : tr(p, `n_mode_${next}`);
          return notify({ ...p, drivingMode: next }, msg, 'info');
        });
        return;
      case 'filmMode':
        // F9: mode tournage, no interface (the phone goes away)
        setGameState((p) => ({ ...p, isFilmMode: !p.isFilmMode }));
        phoneRef.current.setOpen(false);
        setFilmLabel((l) => (l && Date.now() - l.at < 300 ? l : { shot: null, at: Date.now() }));
        return;
      case 'skateRemote':
      case 'skateLights':
      case 'skateStance':
        // TENZA E-SKATE: its X-REMOTE's buttons (keys 1, 3, 5)
        setGameState((p) => {
          const k = skateSettingsOf(p.eskate);
          audioEngine.playChime();
          if (a === 'skateRemote') return notify({ ...p, eskate: { ...k, remoteOn: !k.remoteOn } }, tr(p, k.remoteOn ? 'sk_remote_off' : 'sk_remote_on'), 'info');
          if (a === 'skateLights') return notify({ ...p, eskate: { ...k, ledsOn: !k.ledsOn } }, tr(p, k.ledsOn ? 'sk_leds_off' : 'sk_leds_on'), 'info');
          const stance = k.stance === 'regular' ? 'goofy' : 'regular';
          return notify({ ...p, eskate: { ...k, stance } }, tr(p, `sk_stance_${stance}`), 'info');
        });
        return;
      case 'timeCycle':
        if (mp.getSnapshot().role === 'follower') {
          // Shared world: the hour follows the host
          setGameState((p) => notify(p, tr(p, 'n_sky_host', { name: mp.getSnapshot().hostName ?? '?' }), 'info'));
          return;
        }
        setGameState((p) => {
          audioEngine.playChime();
          if (p.isDayNightAutoCycle) return notify({ ...p, timeOfDay: 8, isDayNightAutoCycle: false }, tr(p, 'n_time_morning'), 'info');
          if (p.timeOfDay < 11) return notify({ ...p, timeOfDay: 13, isDayNightAutoCycle: false }, tr(p, 'n_time_noon'), 'info');
          if (p.timeOfDay < 19) return notify({ ...p, timeOfDay: 22, isDayNightAutoCycle: false }, tr(p, 'n_time_night'), 'info');
          return notify({ ...p, isDayNightAutoCycle: true }, tr(p, 'n_time_auto'), 'info');
        });
        return;
      default:
        return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Subscription toast → notification
  useEffect(() => {
    if (gameState.subscriptionNoticeToast) {
      setGameState((p) => notify({ ...p, subscriptionNoticeToast: null }, p.subscriptionNoticeToast || '', 'warning'));
    }
  }, [gameState.subscriptionNoticeToast]);

  // Language persistence
  useEffect(() => {
    if (gameState.language) setStoredLanguage(gameState.language);
    document.documentElement.lang = gameState.language || 'fr';
  }, [gameState.language]);

  /** The police is after the rider: says so, and the trip is off. */
  const noEscape = useCallback(() => {
    if (!engineRef.current?.chased) return false;
    audioEngine.playBuzzer();
    setGameState((p) => notify({ ...p, isPaused: false }, tr(p, 'n_chase_travel'), 'warning'));
    return true;
  }, []);
  const resetPosition = useCallback(() => {
    if (noEscape()) return;
    engineRef.current?.resetPosition();
    setGameState((p) => ({ ...p, isRagdoll: false, isMounted: true, isBoardPowered: true, isAutopilotOn: false, isPaused: false }));
    audioEngine.playTeleportSound();
  }, [noEscape]);

  // --- The worlds (components/WorldModal): by plane, from the airport ---
  const flyTo = useCallback((w: WorldId) => {
    close('world');
    const at = telemetryStore.get();
    const fare = planeFare(worldAt(at.x, at.z), w);
    const price = fmtMoney(fare);
    if ((stateRef.current.money ?? 0) < fare) {
      audioEngine.playBuzzer();
      setGameState((p) => notify({ ...p, isPaused: false }, tr(p, 'n_fly_money', { price }), 'warning'));
      return;
    }
    const r = engineRef.current?.fly(w);
    if (r === 'wanted') {
      audioEngine.playBuzzer();
      setGameState((p) => notify({ ...p, isPaused: false }, tr(p, 'n_fly_wanted'), 'warning'));
    } else if (r === 'ok') setGameState((p) => notify({ ...p, isPaused: false, money: Math.round(((p.money ?? 0) - fare) * 100) / 100 }, tr(p, 'n_fly_paid', { price }), 'success'));
  }, [close]);
  const routeToAirport = useCallback(() => {
    const at = telemetryStore.get(), a = AIRPORTS[worldAt(at.x, at.z)];
    close('world');
    setGameState((p) => notify({ ...p, isPaused: false, pinnedWaypoint: { x: a.exit.x, z: a.exit.z, name: a.name } }, tr(p, 'n_fly_route', { name: a.name }), 'info'));
  }, [close]);
  const worldStart = useCallback(() => {
    const at = telemetryStore.get();
    close('world');
    if (noEscape()) return;
    engineRef.current?.travel(worldAt(at.x, at.z));
    setGameState((p) => ({ ...p, isRagdoll: false, isMounted: true, isBoardPowered: true, isAutopilotOn: false, isLaneKeepOn: false, isPaused: false, pinnedWaypoint: null }));
    audioEngine.playTeleportSound();
  }, [close, noEscape]);

  const teleport = useCallback((pos: { x: number; z: number }) => {
    if (noEscape()) return;
    setGameState((p) => {
      const at = telemetryStore.get(), away = worldAt(pos.x, pos.z) !== worldAt(at.x, at.z);
      if (away || p.money < 50) {
        audioEngine.playBuzzer();
        return notify(p, tr(p, away ? 'n_other_world' : 'n_teleport_funds'), 'warning');
      }
      engineRef.current?.teleport(pos.x, pos.z);
      audioEngine.playTeleportSound();
      return notify({ ...p, money: p.money - 50, isAutopilotOn: false }, tr(p, 'n_teleport_ok'), 'success');
    });
  }, [noEscape]);

  const switchAccount = useCallback((username: string | null, opts: { transferGuest?: boolean; notice?: string; warn?: boolean } = {}) => {
    if (testMode) return;
    saveGame(stateRef.current);
    setStoredCurrentUser(username);
    if (!username) localStorage.setItem('TENZA_GUEST_CHOSEN', 'true');
    const legacy = username ? takeLegacyAccountSave(username) : undefined;
    const res = loadGame(username, legacy);
    let next = withDeviceQuality(processOfflineSubscriptionCheck(res.state));
    if (!res.found && opts.transferGuest && !stateRef.current.currentUserAccount) {
      // The guest progress moves to the new account (not copied, so it
      // cannot be duplicated into several accounts).
      next = { ...stateRef.current, currentUserAccount: username };
      deleteSave(null);
    }
    next = { ...next, currentUserAccount: username };
    if (opts.notice) next = notify(next, tr(next, opts.notice, { name: stateRef.current.currentUserAccount ?? '' }), opts.warn ? 'warning' : 'success');
    setGameState(next);
    engineRef.current?.teleport(next.playerPosition.x, next.playerPosition.z, next.playerRotation, next.playerPosition.y);
    close('login');
  }, [close, testMode]);

  // Account linked online: a more recent progression played elsewhere comes in
  const cloudSaid = useRef(0);
  const adoptCloudSave = useCallback(() => {
    const user = stateRef.current.currentUserAccount;
    if (!user) return;
    const next = { ...withDeviceQuality(processOfflineSubscriptionCheck(loadGame(user).state)), currentUserAccount: user };
    stateRef.current = next;
    // (a game left open on another device follows this account every minute: said once in a while)
    const said = Date.now() - cloudSaid.current < 300000;
    if (!said) cloudSaid.current = Date.now();
    setGameState(said ? next : notify(next, tr(next, 'n_cloud_newer'), 'success'));
    engineRef.current?.teleport(next.playerPosition.x, next.playerPosition.z, next.playerRotation, next.playerPosition.y);
  }, []);
  // This device was let go from the account (from another device), or the
  // account was taken out (duplicate, administrators): logged out here
  const deviceRemoved = useCallback((user: string, why: 'device' | 'deleted') => {
    if (why === 'deleted') {
      switchAccount(null, { notice: 'acc_err_deleted', warn: true });
      deleteUserAccount(user);
      deleteSave(user);
      noteRemoved([user]);
    } else switchAccount(null, { notice: 'n_device_removed', warn: true });
  }, [switchAccount]);
  // Opening the phone takes it off the hoverboard (it stops charging there)
  useEffect(() => {
    if (phone.open && stateRef.current.phoneDocked) setGameState((p) => ({ ...p, phoneDocked: false }));
  }, [phone.open]);
  // The phone's apps: « Admin » only for an administrator account (the server checks it again)
  const isAdminAccount = isAdminName(gameState.currentUserAccount);
  const phoneApps = useMemo(() => (PHONE_APP_IDS as readonly PhoneAppId[]).filter((id) => id !== 'admin' || isAdminAccount), [isAdminAccount]);
  // Money given by the administrators (/admin): added once, with a notice, and saved at once
  const grantsReceived = useCallback((grants: CloudGrant[]) => {
    setGameState((p) => {
      let next = p;
      for (const g of grants) {
        const amount = Math.max(0, Number(g.amount) || 0);
        if (!amount) continue;
        next = notify({ ...next, money: Math.round((next.money + amount) * 100) / 100, totalMoneyEarned: (next.totalMoneyEarned ?? 0) + amount },
          tr(next, 'grant_received', { amount: fmtMoney(amount, { cents: false }), note: g.note ? ` — ${g.note}` : '' }), 'success');
      }
      stateRef.current = next;
      saveGame(next);
      return next;
    });
    audioEngine.playPurchaseSuccess();
  }, []);
  // The account is only on this device (made without the server, or its password changed elsewhere): told once per session
  const localSaid = useRef('');
  const accountLocalOnly = () => {
    const user = stateRef.current.currentUserAccount;
    if (!user || localSaid.current === user) return;
    localSaid.current = user;
    setGameState((p) => notify(p, tr(p, 'n_save_local'), 'warning'));
  };
  // (the test zone never touches the account's real save, pack or homes)
  const syncedAccount = testMode ? null : gameState.currentUserAccount ?? null;
  useCloudSync(syncedAccount, {
    stateRef, adopt: adoptCloudSave, removed: deviceRemoved, granted: grantsReceived, localOnly: accountLocalOnly,
    waiting: () => setGameState((p) => notify(p, tr(p, 'n_save_waiting'), 'info')),
  });
  // (the Supporter Pack of the online account: unlocked, credit, refunds)
  useSupporterSync(syncedAccount, setGameState);
  // (HoverHome's register: the homes the other players have)
  useHomeRegister(syncedAccount, stateRef, setGameState);

  // --- The phone's apps: windows of the game (on the right tab) or screens drawn in the phone ---------
  /** A window of the game, opened from an app (the phone goes away meanwhile and comes back after). */
  const openTarget = useCallback((target: PhoneTarget) => {
    switch (target.kind) {
      case 'shop': setShopTab(target.tab); open('shop'); return;
      case 'map': setMapFocus(target.focus); open('map'); return;
      case 'insurance': setInsuranceSection(target.section); setGameState((p) => ({ ...p, showInsuranceModal: true })); return;
      case 'multiplayer': setMpSection(target.section); open('multiplayer'); return;
      case 'tv': open('tv'); return;
      case 'chat': onAction('chat'); return;
      case 'login': setLoginMode(target.mode); open('login'); return;
      case 'pause': setPauseTab(target.tab); setGameState((p) => ({ ...p, isPaused: true })); return;
      case 'optimizer': setGameState((p) => ({ ...p, showDataOptimizerModal: true })); return;
      default: open(target.kind); return;
    }
  }, [open, onAction]);
  const launchApp = useCallback((id: PhoneAppId) => {
    const ph = phoneRef.current;
    const s = stateRef.current;
    audioEngine.playChime();
    const window = (target: PhoneTarget) => {
      ph.noteRecent(id);
      openTarget(target);
    };
    switch (id) {
      case 'tenza': case 'settings': case 'profile': case 'codes': case 'feedback': case 'admin': case 'clock': case 'weather': case 'home': ph.showApp(id); return;
      // At a station the garage opens; away from one, the app shows the nearest
      case 'station': if (s.isNearServiceStation) window({ kind: 'station' }); else ph.showApp(id); return;
      // At a terminal the terminal opens; elsewhere, the chargers nearby
      case 'charging': if (s.nearbyInteraction?.kind === 'station') window({ kind: 'charging' }); else ph.showApp(id); return;
      case 'map': window({ kind: 'map' }); return;
      case 'challenges': window({ kind: 'challenges' }); return;
      case 'stats': window({ kind: 'stats' }); return;
      case 'insurance': window({ kind: 'insurance' }); return;
      case 'bank': window({ kind: 'insurance', section: 'credit' }); return;
      case 'music': window({ kind: 'music' }); return;
      case 'crew': window({ kind: 'multiplayer' }); return;
      case 'gifts': window({ kind: 'multiplayer', section: 'gifts' }); return;
      case 'messages': window({ kind: 'chat' }); return;
      case 'manual': window({ kind: 'pause', tab: 'controls' }); return;
      case 'storage': window({ kind: 'optimizer' }); return;
      case 'pause': window({ kind: 'pause' }); return;
      case 'dev': window({ kind: 'devhub' }); return;
      default: return;
    }
  }, [openTarget]);
  /** An action from the phone: the same path as its key (the engine first, then App). */
  const phoneAct = useCallback((a: GameAction) => {
    if (engineRef.current) engineRef.current.runAction(a);
    else onAction(a);
  }, [onAction]);
  const phoneHorn = useCallback((on: boolean) => engineRef.current?.setPhoneHorn(on), []);
  const claimableNow = countClaimableChallenges(gameState);
  const badgeInput = { claimable: claimableNow, mpIncoming: mpSnap.incoming.length };
  const phoneBadges = useMemo(() => appBadges(gameState, badgeInput),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gameState.subscriptionDeactivated, gameState.subscriptionPaymentHistory, gameState.loan, gameState.currentBatteryKm, gameState.partsCondition, gameState.money, claimableNow, mpSnap.incoming.length]);
  // On a phone the whole screen, on a tablet a larger sideways phone, on a computer a framed one at the bottom right;
  // in first person (tablet, computer) right on the screen of the phone held in front of the eyes
  const phoneLayout: PhoneLayout = touchMode && isPhone() ? 'full' : fpHeld ? 'held' : touchMode ? 'wide' : 'framed';
  // The phone goes away behind the game's windows and comes back once they close
  const storeUiOpen = storeSheet !== null || presenting !== false || studioOpen;
  const filming = Boolean(gameState.isFilmMode);
  const phoneHidden = filming || policeFilm !== null || flight !== null || !startupDone || portraitBlocked || gestureTutorialOpen || padTutorialOpen || Boolean(gameState.isPaused) || blockingModals.length > 0
    || isOpen('music') || chatOpen || Boolean(gameState.showInsuranceModal) || Boolean(gameState.showDataOptimizerModal) || webglLost || worldComing !== null || storeUiOpen;
  const phoneShown = phone.open && !phoneHidden;

  const lang = gameState.language || 'fr';
  const npc = npcId;
  const stationName = useMemo(() => getChargerById(gameState.currentStationId)?.name, [gameState.currentStationId]);

  return (
    <div className="fixed inset-0 w-full h-dvh overflow-hidden bg-black text-white font-sans select-none">
      <Game3D
        gameState={gameState}
        isPaused={isAnyMenuOpen}
        phoneOpen={phoneShown}
        uiOpen={storeUiOpen && !isAnyMenuOpen}
        onTick={onTick}
        onEvent={onEvent}
        onAction={onAction}
        onReady={(e) => { engineRef.current = e; setEngine(e); e?.setOwnedHome(stateRef.current.ownedHome ?? null); e?.setTakenHomes(homeRegister.taken); e?.restoreWanted(stateRef.current.wanted); }}
      />

      {/* Mode tournage: nothing over the picture but a short label when it starts or the shot changes */}
      {filming && filmLabel && !gameState.isPaused && (
        <div data-testid="film-label" className="absolute top-4 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-4 py-2 rounded-full bg-black/60 border border-white/15 text-white text-xs font-bold tracking-wide whitespace-nowrap">
          🎬 {t(filmLabel.shot ? `film_shot_${filmLabel.shot}` : 'film_free', lang)} · <span className="text-white/60 font-normal">{t('film_keys', lang)}</span>
        </div>
      )}
      {/* A board below 15 % smoking, then on fire (systems/Hospital): get off, step away */}
      {gameState.boardFire && !gameState.isPaused && !gameState.pendingBill && (
        <div data-testid="fire-banner" className={`absolute top-16 left-1/2 -translate-x-1/2 z-40 pointer-events-none px-5 py-2 rounded-full border text-sm font-black tracking-widest whitespace-nowrap animate-pulse ${gameState.boardFire.stage === 'fire' ? 'bg-red-600/85 border-orange-300/60 text-white' : 'bg-zinc-900/80 border-amber-400/60 text-amber-200'}`}>
          {gameState.boardFire.stage === 'fire' ? '🔥 ' : '💨 '}{t(gameState.boardFire.stage === 'fire' ? 'hud_fire_burning' : 'hud_fire_smoke', lang)}
        </div>
      )}
      {/* (touch screens have no F9 / F10: two faint buttons in the corner) */}
      {filming && touchMode && !gameState.isPaused && (
        <div className="absolute bottom-3 right-3 z-40 flex gap-2 opacity-35" data-testid="film-touch">
          <button type="button" onClick={() => engineRef.current?.runAction('filmShot')} className="w-10 h-10 rounded-full bg-black/50 border border-white/20 text-white text-sm">🎬</button>
          <button type="button" onClick={() => engineRef.current?.runAction('filmMode')} className="w-10 h-10 rounded-full bg-black/50 border border-white/20 text-white text-sm">✕</button>
        </div>
      )}
      <div aria-hidden className={`absolute inset-0 z-30 bg-black pointer-events-none transition-opacity duration-300 ${metroDark ? 'opacity-100' : 'opacity-0'}`} />
      {startupDone && (
        <div className={gameState.isPaused || filming || policeFilm || flight ? 'hidden' : 'contents'}>
        <HUD
          gameState={gameState}
          setGameState={setGameState}
          onOpen={(m) => {
            if (m === 'phone') onAction('phone');
            else if (m === 'pause') setGameState((p) => ({ ...p, isPaused: true }));
            else if (m === 'insurance') setGameState((p) => ({ ...p, showInsuranceModal: true }));
            else open(m as ModalId);
          }}
          stationName={stationName}
          onAction={onAction}
          phoneBadge={phoneButtonBadge(gameState, badgeInput)}
          phoneOpen={phone.open}
          hidden={Boolean(presenting)}
        />
        {/* TENZA E-SKATE: its X-REMOTE (screen, buttons, thumb wheel) */}
        {gameState.equippedHoverboardId === ESKATE_ID && (
          <XRemotePanel lang={lang} hidden={Boolean(presenting) || phone.open || gameState.isFreeCam || isAnyMenuOpen} compact={touchMode || window.innerHeight < 560}
            act={(a) => engineRef.current?.runAction(a)}
            holdPower={() => engineRef.current?.holdRemotePower()}
            wheel={(n) => engineRef.current?.turnRemoteWheel(n)} />
        )}
        </div>
      )}
      {!testMode && startupDone && !gameState.isFreeCam && !presenting && !filming && !policeFilm && !flight && <ChatBox lang={lang} open={chatOpen} onClose={() => setChatOpen(false)} />}
      {startupDone && (
        <PoliceCinema kind={gameState.isPaused ? null : policeFilm} gs={gameState} touch={touchMode} busy={isAnyMenuOpen}
          onAnswer={(a) => engineRef.current?.answerCheck(a)} onGetOff={dismount} onSkip={() => engineRef.current?.skipFilm()} />
      )}
      {/* TENZA Store: a board's sheet, the camera turning round it, the studio, a test ride */}
      {startupDone && !isAnyMenuOpen && storeSheet !== null && !presenting && (
        <StoreBoardModal boardId={storeSheet} gameState={gameState} setGameState={setGameState} compact={touchMode || window.innerHeight < 560}
          onClose={closeStoreUi}
          onTurn={() => { if (engineRef.current?.setPresentation(storeSheet)) setPresenting('board'); }}
          onTest={hasTestTrack(getStore(engineRef.current?.storeInside)) ? () => startTestRide(storeSheet) : undefined}
          onBought={(id) => { audioEngine.playCashRegister(); engineRef.current?.storeBought(id); }} />
      )}
      {startupDone && !isAnyMenuOpen && studioOpen && !presenting && (
        <StoreStudioSheet gameState={gameState} setGameState={setGameState} compact={touchMode || window.innerHeight < 560}
          onPreview={(p) => engineRef.current?.setStudioPreview(p)}
          onAll={() => { closeStoreUi(); setShopTab('custom'); open('shop'); }}
          onClose={closeStoreUi} />
      )}
      {startupDone && !isAnyMenuOpen && presenting && (
        <PresentOverlay lang={lang} onLook={(dx, dy) => engineRef.current?.presentLook(dx, dy)} onZoom={(f) => engineRef.current?.presentZoom(f)}
          onBack={() => {
            storeUi.current.closedAt = performance.now();
            setPresenting(false);
            engineRef.current?.setPresentation(studioOpen ? 'studio' : null);
          }} />
      )}
      {startupDone && !isAnyMenuOpen && !gameState.isFreeCam && !presenting && !filming && <TestDriveBanner gameState={gameState} onEnd={() => finishTestRide('ended')} />}
      {startupDone && (
        <Phone api={phone} shown={phoneShown} gs={gameState} setGs={setGameState} lang={lang} layout={phoneLayout} touch={touchMode}
          badges={phoneBadges} available={phoneApps} notifs={phoneNotifs} clearNotifs={() => setPhoneNotifs([])}
          onLaunch={launchApp} act={phoneAct} open={openTarget} horn={phoneHorn} onClose={() => phone.setOpen(false)} onLogout={() => switchAccount(null)} />
      )}

      {savedFlash && !filming && !policeFilm && !flight && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 bg-slate-950/90 border border-emerald-400/60 text-emerald-300 px-4 py-1.5 rounded-full text-[11px] font-mono tracking-wider pointer-events-none">
          ● {t('game_saved', lang)}
        </div>
      )}

      <PauseModal
        isOpen={Boolean(gameState.isPaused)}
        gameState={gameState}
        setGameState={setGameState}
        onResume={() => { setPauseTab(undefined); setGameState((p) => ({ ...p, isPaused: false })); }}
        initialTab={pauseTab}
        onQuit={() => { saveGame(stateRef.current); closeSite(); }}
        onReload={() => { saveGame(stateRef.current); window.location.reload(); }}
        onOpen={(m) => {
          if (m === 'insurance') setGameState((p) => ({ ...p, showInsuranceModal: true }));
          else if (m === 'optimizer') setGameState((p) => ({ ...p, showDataOptimizerModal: true }));
          else if (m === 'feedback') {
            // (an app of the phone: it comes out)
            phoneRef.current.setOpen(true);
            launchApp('feedback');
          }
          else if (m === 'login' && testMode) {
            // (no account in the test zone: the menu's « Profil » shows the phone's profile)
            phoneRef.current.setOpen(true);
            launchApp('profile');
          }
          else open(m as ModalId);
        }}
        onResetPosition={resetPosition}
        onGameAction={(a) => {
          // (Pause › Controls, touchpad mode: back to the game, then the action)
          setGameState((p) => ({ ...p, isPaused: false }));
          setTimeout(() => engineRef.current?.runAction(a === 'power' ? 'tenzaApp' : a), 0);
        }}
        musicBar={menuMusicOn && !showIntro ? <MenuMusicBar lang={lang} variant="brass" /> : null}
      />

      {isOpen('tutorial') && (
        <TutorialModal
          gameState={gameState}
          mode={touchMode ? 'touch' : controlModeOf(gameState.settings)}
          onClose={() => {
            close('tutorial');
            setGameState((p) => ({ ...p, tutorialCompleted: true }));
          }}
        />
      )}
      <React.Suspense fallback={null}>
      {isOpen('shop') && <ShopModal gameState={gameState} setGameState={setGameState} initialTab={shopTab} onClose={() => { close('shop'); setShopTab(undefined); }} onLogin={() => { close('shop'); setShopTab(undefined); setLoginMode('login'); open('login'); }} />}
      {isOpen('map') && (
        <BigMapModal
          gameState={gameState}
          focus={mapFocus}
          onClose={() => { close('map'); setMapFocus(undefined); }}
          onSetPinnedWaypoint={(wp) => setGameState((p) => ({ ...p, pinnedWaypoint: wp }))}
          onTeleport={teleport}
        />
      )}
      {isOpen('world') && <WorldModal lang={lang} here={worldAt(telemetryStore.get().x, telemetryStore.get().z)} airport={airportAt(telemetryStore.get().x, telemetryStore.get().z, 16) !== null} onFly={flyTo} onRoute={routeToAirport} onStart={worldStart} onClose={() => close('world')} />}
      {isOpen('challenges') && <ChallengesModal gameState={gameState} setGameState={setGameState} onClose={() => close('challenges')} />}
      {isOpen('stats') && <StatsModal gameState={gameState} onClose={() => close('stats')} />}
      {!testMode && isOpen('multiplayer') && (
        <MultiplayerModal
          lang={lang}
          gameState={gameState}
          setGameState={setGameState}
          initialSection={mpSection}
          onClose={() => { close('multiplayer'); setMpSection(undefined); }}
          onGoTo={(x, z) => {
            // Free warp next to a player of my game (a few metres away)
            const at = telemetryStore.get();
            if (worldAt(x, z) !== worldAt(at.x, at.z)) {
              audioEngine.playBuzzer();
              setGameState((p) => notify(p, tr(p, 'n_other_world'), 'warning'));
              return;
            }
            if (noEscape()) return;
            engineRef.current?.teleport(x + 3, z + 3);
            setGameState((p) => ({ ...p, isAutopilotOn: false, isLaneKeepOn: false }));
          }}
        />
      )}
      {isOpen('devhub') && (
        <DevHubModal
          gameState={gameState}
          setGameState={setGameState}
          onResetGame={() => {
            deleteSave(gameState.currentUserAccount);
            const fresh = { ...createDefaultGameState(), currentUserAccount: gameState.currentUserAccount, tutorialCompleted: true };
            setGameState(fresh);
            engineRef.current?.teleport(fresh.playerPosition.x, fresh.playerPosition.z, fresh.playerRotation, fresh.playerPosition.y);
          }}
          onClose={() => close('devhub')}
        />
      )}
      {isOpen('station') && (
        <ServiceStationModal gameState={gameState} setGameState={setGameState} onClose={() => close('station')} onOpenChargingTerminal={() => { close('station'); open('charging'); }} onCustomize={() => { close('station'); open('custom'); }} />
      )}
      {isOpen('custom') && (
        <BoardCustomizer gameState={gameState} setGameState={setGameState} onClose={() => close('custom')}
          onSupporter={() => { close('custom'); setShopTab('supporter'); open('shop'); }} />
      )}
      {isOpen('music') && <MusicPlayerModal isOpen onClose={() => close('music')} />}
      {/* Sonix: a music link playing (its platform's player) */}
      <LinkMusicDock />
      {isOpen('tv') ? <HomeTvOverlay lang={lang} onClose={() => close('tv')} /> : <HomeTvRemote lang={lang} onMenu={() => open('tv')} />}
      {isOpen('charging') && (
        <ChargingTerminalModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => close('charging')}
          // Kerbside posts have no workshop
          onOpenServiceStation={getChargerById(gameState.currentStationId)?.type === 'curb' ? undefined : () => { close('charging'); open('station'); }}
        />
      )}
      {isOpen('npc') && npc && <NpcDialogModal npcId={npc} gameState={gameState} onClose={() => close('npc')} />}
      {gameState.pendingBill && !deathHold && startupDone && <BillModal gs={gameState} lang={lang} onPay={() => answerBill(true)} onDefer={() => answerBill(false)} />}
      {gameState.showInsuranceModal && (
        <InsuranceModal gameState={gameState} setGameState={setGameState} initialSection={insuranceSection} onClose={() => { setInsuranceSection(undefined); setGameState((p) => ({ ...p, showInsuranceModal: false })); }} />
      )}
      {gameState.showDataOptimizerModal && (
        <DataOptimizerModal gameState={gameState} setGameState={setGameState} onClose={() => setGameState((p) => ({ ...p, showDataOptimizerModal: false }))} />
      )}
      </React.Suspense>
      {saveQuestion && startupDone && (
        <React.Suspense fallback={null}><SaveChoiceModal q={saveQuestion} lang={lang} /></React.Suspense>
      )}
      {isOpen('news') && startupDone && !gameState.pendingBill && (
        <React.Suspense fallback={null}>
          <ChangelogModal lang={lang} since={newsFrom} onClose={() => { markNewsSeen(); setNewsFrom(null); close('news'); }} />
        </React.Suspense>
      )}
      {isOpen('daily') && dailyReward !== null && (
        <DailyRewardModal amount={dailyReward} lang={lang} onClose={() => { audioEngine.playPurchaseSound(); setDailyReward(null); close('daily'); }} />
      )}

      {!testMode && isOpen('login') && !showIntro && !showPcNotice && (
        <LoginModal
          gameState={gameState}
          onPlayAsGuest={() => switchAccount(null)}
          onLoggedIn={(user, transfer, notice) => switchAccount(user, { transferGuest: transfer, notice })}
          onLogout={() => switchAccount(null)}
          onLanguageChange={(l) => setGameState((p) => ({ ...p, language: l }))}
          initialMode={loginMode}
          onClose={gameState.currentUserAccount || localStorage.getItem('TENZA_GUEST_CHOSEN') ? () => { close('login'); setLoginMode(undefined); } : undefined}
        />
      )}

      <PcNoticeModal
        isOpen={showPcNotice && !showIntro}
        mode={controlModeOf(gameState.settings)}
        onPickMode={(m) => setSettings(settingsForMode(m))}
        onClose={() => setShowPcNotice(false)}
        onAcknowledge={(dontShowAgain) => {
          if (dontShowAgain) {
            try {
              localStorage.setItem('TENZA_PC_NOTICE_DISMISSED', 'true');
            } catch {
              // ignore
            }
          }
        }}
      />

      {showIntro && <IntroScreen lang={lang} onDone={() => setShowIntro(false)} />}
      {!showIntro && !filming && !presenting && <NewYearCountdown lang={lang} compact={touchMode} />}
      {(showIntro || gameState.isPaused) && <InstallToast lang={lang} />}
      {nyIntro && <NyIntroVideo lang={lang} onDone={() => { setNyIntro(false); setGameState((p) => ({ ...p, nyIntroPlayed: true })); }} />}
      {gestureTutorialOpen && (
        <GestureTutorial lang={lang} onDone={() => setGameState((p) => ({ ...p, settings: { ...p.settings!, touchTutorialSeen: true } }))} />
      )}
      {(hintsShown || (touchMode && startupDone && !gestureTutorialOpen && !portraitBlocked && !gameState.isPaused && (gameState.settings?.touchHintRuns ?? 0) < 2)) && (
        <GhostHints lang={lang} leftHanded={Boolean(gameState.settings?.touchLeftHanded)}
          onShown={() => {
            setHintsShown(true);
            setGameState((p) => ({ ...p, settings: { ...p.settings!, touchHintRuns: (p.settings?.touchHintRuns ?? 0) + 1 } }));
          }} />
      )}
      {portraitBlocked && !showIntro && <RotateOverlay lang={lang} />}
      {padMode && radial.open && <RadialMenu lang={lang} ring={radial.ring} sel={radial.sel} />}
      {padMode && startupDone && !filming && <PadSteerGauge />}
      {padPrompt && (
        <TouchpadPrompt lang={lang} onAnswer={(yes) => {
          setPadPrompt(false);
          setGameState((p) => {
            const next = { ...p, settings: { ...p.settings!, touchpadPromptAnswered: true, ...(yes ? settingsForMode('touchpad') : {}) } };
            return yes ? notify(next, tr(p, 'n_pad_on'), 'info') : next;
          });
        }} />
      )}
      {padTutorialOpen && (
        <TouchpadTutorial lang={lang}
          onScrollCalibrated={(up) => setSettings({ touchpadScrollUpAccelerates: up })}
          onDone={() => setSettings({ touchpadTutorialSeen: true })} />
      )}
      {(padHintsShown || (padMode && startupDone && !padTutorialOpen && !gameState.isPaused && (gameState.settings?.touchpadHintRuns ?? 0) < 2)) && (
        <TouchpadHints lang={lang} onShown={() => {
          setPadHintsShown(true);
          setGameState((p) => ({ ...p, settings: { ...p.settings!, touchpadHintRuns: (p.settings?.touchpadHintRuns ?? 0) + 1 } }));
        }} />
      )}
      {menuMusicOn && !showIntro && !gameState.isPaused && !filming && <MenuMusicBar lang={lang} />}

      {flight && <FlightOverlay lang={lang} flight={flight} touch={touchMode} onSkip={() => engineRef.current?.skipFlight()} />}
      {worldComing && !flight && startupDone && <WorldLoading lang={lang} world={worldComing} />}
      {webglLost && (
        <div className="fixed inset-0 z-[100000] bg-black/90 flex items-center justify-center p-6 text-center short:p-0 short:items-stretch">
          <div>
            <h2 className="text-xl font-bold text-rose-400 mb-3 short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">{t('webgl_lost_title', lang)}</h2>
            <button className="px-5 py-2 rounded-xl bg-cyan-500 text-black font-bold" onClick={() => { saveGame(stateRef.current); window.location.reload(); }}>
              {t('webgl_lost_reload', lang)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
