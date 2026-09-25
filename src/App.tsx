import React, { useState, useEffect } from 'react';
import { GameState, HOVERBOARD_MODELS, CHARGER_MODELS, generateRandomChallenges } from './types';
import { Game3D } from './game/Game3D';
import { HUD } from './components/HUD';
import { ShopModal } from './components/ShopModal';
import { BigMapModal } from './components/BigMapModal';
import { ChallengesModal } from './components/ChallengesModal';
import { DevHubModal } from './components/DevHubModal';
import { TutorialModal } from './components/TutorialModal';
import { ServiceStationModal } from './components/ServiceStationModal';
import { MusicPlayerModal } from './components/MusicPlayerModal';
import { ChargingTerminalModal } from './components/ChargingTerminalModal';
import { InsuranceModal } from './components/InsuranceModal';
import { DataOptimizerModal } from './components/DataOptimizerModal';
import { PcNoticeModal } from './components/PcNoticeModal';
import { PauseModal } from './components/PauseModal';
import { LoginModal, getStoredCurrentUser, setStoredCurrentUser, saveUserAccount, getStoredAccounts } from './components/LoginModal';
import { NPCData, NPCS_LIST } from './data/npcs';
import { getEffectiveStats } from './utils/stats';
import { Sparkles, Zap, Coins, BatteryCharging } from 'lucide-react';
import { audioEngine } from './utils/audio';
import { generateRoute } from './utils/navigation';
import { INSURANCE_PLANS, processSubscriptionDayTick, processOfflineSubscriptionCheck } from './utils/subscriptions';
import { getStoredLanguage, setStoredLanguage } from './utils/i18n';

const getStorageKey = (username: string | undefined | null) => {
  return username ? `TENZA_HOVER_SAVE_V1_${username.toUpperCase()}` : 'TENZA_HOVER_SAVE_V1_GUEST';
};

const defaultGameState: GameState = {
  money: 250,
  totalOdometerKm: 142.8,
  sessionDistanceKm: 23.45,
  currentBatteryKm: 10.0,
  equippedHoverboardId: 0, // Starts with Tenza Début for morning tutorial
  equippedChargerId: 0,
  equippedAccessoryIds: [0],
  ownedHoverboardIds: [0], // Beginners start with only the starter hoverboard unlocked (Tenza Début)
  ownedChargerIds: [0],
  ownedAccessoryIds: [0, 1],
  unlockedCustomizations: ['color_null', 'pattern_standard', 'thruster_standard'],
  customization: {
    customLedColor: null,
    decalPattern: 'standard',
    thrusterGlow: 'standard',
  },
  isMounted: true,
  isBoardPowered: true,
  isHeadlightOn: false,
  isGyroEnabled: true,
  drivingMode: 'standard',
  isRagdoll: false,
  isCharging: false,
  chargingProgress: 0,
  timeOfDay: 8.0, // Morning 8:00 AM
  isDayNightAutoCycle: true,
  weather: 'clear',
  playerSpeedKmh: 0,
  playerPosition: { x: 0, y: 0.4, z: 0 },
  playerRotation: 0,
  mouseState: { leftDown: false, rightDown: false, middleDown: false, isOrbitingCamera: false, wheelDelta: 0 },
  footPressure: { left: 0, right: 0 },
  gyroTilt: { pitch: 0, roll: 0 },
  tutorialCompleted: false,
  throttlePercent: 0,
  isCruiseControlOn: false,
  cruiseSpeedKmh: 25,
  isAutopilotOn: false,
  autopilotLane: 'right',
  autopilotHighwayLaneX: -5.5,
  autopilotHighwayExitQueued: false,
  language: getStoredLanguage(),
  autopilotModules: { 11: 'pro' }, // Model 11 comes pre-equipped with Pro Autopilot
  isPreciseThrottleMode: false,
  isCinematicView: false,
  showTutorialModal: true, // Starts with morning tutorial
  tutorialStep: 0,
  collectiblesFound: 0,
  totalCollectibles: 20,
  pinnedWaypoint: null,
  autopilotRoute: [],
  autopilotRouteIndex: 0,
  autopilotQueuedTurn: null,
  isOverdriveActive: false,
  overdriveEnergy: 100,
  claimedChallengeIds: [],
  dynamicChallenges: generateRandomChallenges(),
  partsCondition: {
    thruster: 100,
    levitation: 100,
    coupling: 100,
  },
  hoverboardConditions: {
    0: { thruster: 100, levitation: 100, coupling: 100 },
    1: { thruster: 100, levitation: 100, coupling: 100 },
    2: { thruster: 100, levitation: 100, coupling: 100 },
    3: { thruster: 100, levitation: 100, coupling: 100 },
    4: { thruster: 100, levitation: 100, coupling: 100 },
    5: { thruster: 100, levitation: 100, coupling: 100 },
    6: { thruster: 100, levitation: 100, coupling: 100 },
    7: { thruster: 100, levitation: 100, coupling: 100 },
    8: { thruster: 100, levitation: 100, coupling: 100 },
    9: { thruster: 100, levitation: 100, coupling: 100 },
    10: { thruster: 100, levitation: 100, coupling: 100 },
    11: { thruster: 100, levitation: 100, coupling: 100 },
    12: { thruster: 100, levitation: 100, coupling: 100 },
  },
  balanceLossCount: 0,
  boardHealth: 100,
  hoverboardHealths: {
    0: 100, 1: 100, 2: 100, 3: 100, 4: 100, 5: 100, 6: 100, 7: 100, 8: 100, 9: 100, 10: 100, 11: 100, 12: 100
  },
  hoverboardOdometers: {
    0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0
  },
  upgrades: {
    reinforcedChassis: false,
    gyroAntiFall: false,
    expressRepairKit: false,
    overdriveBoost: false,
  },
  physicsDebug: {
    collisionBoundaryAlert: false,
    distanceToBoundary: 200,
    impactForceG: 1.0,
    fallStatus: 'STABLE',
    autoFallOnCollision: false,
    nearObstacle: false,
    emergencyAutoEject: true,
  },
};

export default function App() {
  const [gameState, setGameState] = useState<GameState>(() => {
    try {
      const storedUser = getStoredCurrentUser();
      const accounts = getStoredAccounts();
      const userAccount = storedUser ? accounts[storedUser.toLowerCase()] : null;
      const accountSaved = userAccount?.savedGameState;

      const saved = accountSaved ? JSON.stringify(accountSaved) : localStorage.getItem(getStorageKey(storedUser));
      if (saved) {
        const parsed = typeof saved === 'string' ? JSON.parse(saved) : saved;
        if (!parsed.dynamicChallenges || parsed.dynamicChallenges.length === 0) {
          parsed.dynamicChallenges = generateRandomChallenges();
        }

        let ownedBoards = parsed.ownedHoverboardIds;
        if (Array.isArray(ownedBoards) && ownedBoards.length >= 12 && (parsed.money === undefined || parsed.money <= 250)) {
          ownedBoards = [0];
        } else if (!Array.isArray(ownedBoards) || ownedBoards.length === 0) {
          ownedBoards = [0];
        }

        const equippedBoardId = ownedBoards.includes(parsed.equippedHoverboardId) ? parsed.equippedHoverboardId : 0;

        const initialLoadedState: GameState = {
          ...defaultGameState,
          ...parsed,
          ownedHoverboardIds: ownedBoards,
          equippedHoverboardId: equippedBoardId,
          currentUserAccount: storedUser || undefined,
          showLoginModal: !storedUser, // Prompt login if no user logged in
          timeOfDay: parsed.timeOfDay ?? 8.0,
          showTutorialModal: true,
          lastLoginDate: parsed.lastLoginDate,
          dailyOdometerStartKm: parsed.dailyOdometerStartKm,
          dailyCollectiblesStart: parsed.dailyCollectiblesStart,
          partsCondition: parsed.partsCondition ?? defaultGameState.partsCondition,
          hoverboardConditions: parsed.hoverboardConditions ?? defaultGameState.hoverboardConditions,
          boardHealth: parsed.boardHealth ?? defaultGameState.boardHealth,
          hoverboardHealths: parsed.hoverboardHealths ?? defaultGameState.hoverboardHealths,
          hoverboardOdometers: parsed.hoverboardOdometers ?? defaultGameState.hoverboardOdometers,
          upgrades: parsed.upgrades ?? defaultGameState.upgrades,
          unlockedCustomizations: parsed.unlockedCustomizations ?? defaultGameState.unlockedCustomizations,
          customization: parsed.customization ?? defaultGameState.customization,
          ownedAccessoryIds: parsed.ownedAccessoryIds ?? defaultGameState.ownedAccessoryIds,
          equippedAccessoryIds: parsed.equippedAccessoryIds ?? defaultGameState.equippedAccessoryIds,
          ownedChargerIds: parsed.ownedChargerIds ?? defaultGameState.ownedChargerIds,
          equippedChargerId: parsed.equippedChargerId ?? defaultGameState.equippedChargerId,
          subscriptionTier: parsed.subscriptionTier,
          subscriptionNextPaymentDay: parsed.subscriptionNextPaymentDay,
          subscriptionDeactivated: parsed.subscriptionDeactivated ?? false,
          lastActiveTimestamp: parsed.lastActiveTimestamp,
          autopilotModules: parsed.autopilotModules ?? defaultGameState.autopilotModules,
          language: parsed.language ?? getStoredLanguage(),
          mouseState: {
            leftDown: false,
            rightDown: false,
            middleDown: false,
            isOrbitingCamera: false,
            wheelDelta: 0,
            ...(parsed.mouseState || {}),
          },
        };

        return processOfflineSubscriptionCheck(initialLoadedState);
      }
      return processOfflineSubscriptionCheck({
        ...defaultGameState,
        currentUserAccount: storedUser || undefined,
        showLoginModal: !storedUser,
      });
    } catch {
      // Fallback
    }
    return processOfflineSubscriptionCheck({
      ...defaultGameState,
      showLoginModal: true,
    });
  });

  const [showShop, setShowShop] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [showChallenges, setShowChallenges] = useState(false);
  const [showDevHub, setShowDevHub] = useState(false);
  const [showServiceStation, setShowServiceStation] = useState(false);
  const [showMusicPlayer, setShowMusicPlayer] = useState(false);
  const [showChargingTerminal, setShowChargingTerminal] = useState(false);
  const [showPcNotice, setShowPcNotice] = useState<boolean>(() => {
    try {
      return localStorage.getItem('TENZA_PC_NOTICE_DISMISSED') !== 'true';
    } catch {
      return true;
    }
  });

  // Cinematic 3-second startup sequence
  const [showCinematicIntro, setShowCinematicIntro] = useState(true);
  const [cinematicFading, setCinematicFading] = useState(false);
  const [introProgress, setIntroProgress] = useState(0);

  useEffect(() => {
    try {
      audioEngine.playChime();
    } catch {
      // Audio context might be waiting for gesture
    }

    const interval = setInterval(() => {
      setIntroProgress((prev) => {
        if (prev >= 100) {
          clearInterval(interval);
          return 100;
        }
        return prev + 4;
      });
    }, 100);

    const fadeTimer = setTimeout(() => {
      setCinematicFading(true);
    }, 2500);

    const endTimer = setTimeout(() => {
      setShowCinematicIntro(false);
    }, 3000);

    return () => {
      clearInterval(interval);
      clearTimeout(fadeTimer);
      clearTimeout(endTimer);
    };
  }, []);

  // Key G shortcut for Music Player
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }
      if (e.code === 'KeyG' || e.key === 'g' || e.key === 'G') {
        setShowMusicPlayer((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const [showGameSaved, setShowGameSaved] = useState(false);
  const lastSaveNotifRef = React.useRef(0);

  // Play subtle haptic sound whenever game saved notification shows
  useEffect(() => {
    if (showGameSaved) {
      audioEngine.playSaveHaptic();
    }
  }, [showGameSaved]);

  const [showDailyReward, setShowDailyReward] = useState(false);
  const [dailyRewardDetails, setDailyRewardDetails] = useState<{ cash: number; batteryRestored: boolean } | null>(null);

  // Check for daily login reward, quests reset & daily subscription tick
  useEffect(() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    if (gameState.lastLoginDate !== todayStr) {
      const rewardCash = 200;
      
      const effectiveStats = getEffectiveStats(gameState);
      const maxAutonomy = effectiveStats.totalMaxAutonomy;

      setGameState((prev) => {
        const currentOdometer = prev.totalOdometerKm ?? 0;
        const currentCollectibles = prev.collectiblesFound ?? 0;
        const nextDay = (prev.currentInGameDay || 1) + 1;

        let updated: GameState = {
          ...prev,
          money: prev.money + rewardCash,
          currentBatteryKm: maxAutonomy, // Fully restore battery
          overdriveEnergy: 100, // Fully restore overdrive energy
          claimedChallengeIds: [], // Reset daily quests
          dynamicChallenges: generateRandomChallenges(), // Reset dynamic challenges
          dailyOdometerStartKm: currentOdometer,
          dailyCollectiblesStart: currentCollectibles,
          lastLoginDate: todayStr,
          currentInGameDay: nextDay,
        };

        // Process subscription day tick (handles 24h warning notification & automatic renewal or privilege revocation)
        updated = processSubscriptionDayTick(updated, nextDay);

        return updated;
      });

      setDailyRewardDetails({
        cash: rewardCash,
        batteryRestored: true,
      });
      // Delay slightly for visual effect once the loading/mount has finished
      const timer = setTimeout(() => {
        setShowDailyReward(true);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [gameState.lastLoginDate]);

  // Daily verification logic: Check if a subscription expires in 24 hours (1 in-game day) and trigger warning notification
  useEffect(() => {
    if (!gameState.subscriptionTier) return;

    const plan = INSURANCE_PLANS[gameState.subscriptionTier];
    if (!plan) return;

    const currentDay = gameState.currentInGameDay || 1;
    const nextPaymentDay = gameState.subscriptionNextPaymentDay || (currentDay + plan.periodDays);
    const daysRemaining = nextPaymentDay - currentDay;

    // Trigger notification if subscription expires within 24h (1 day) and player hasn't been notified for this day
    if (daysRemaining <= 1 && daysRemaining >= 0 && gameState.subscriptionNotifiedDay !== currentDay) {
      const isLowBalance = gameState.money < plan.cost;
      const toastMsg = isLowBalance
        ? `⚠️ ATTENTION ASSURANCE (24H) : Votre abonnement ${plan.name} (${plan.cost} $) expire dans 24h (Jour ${nextPaymentDay}) ! Solde insuffisant (${Math.floor(gameState.money)} $ / ${plan.cost} $). Conservez au moins ${plan.cost} $ pour éviter la perte automatique de vos privilèges et le retour à l'hoverboard de départ.`
        : `⚠️ RAPPEL ASSURANCE (24H) : Renouvellement de votre abonnement ${plan.name} (${plan.cost} $) prévu dans 24h (Jour ${nextPaymentDay}). Vos réductions de -${plan.discountPercentNonHoverboard}% restent actives.`;

      setGameState((prev) => ({
        ...prev,
        subscriptionNotifiedDay: currentDay,
        subscriptionNoticeToast: toastMsg,
      }));
    }
  }, [
    gameState.subscriptionTier,
    gameState.currentInGameDay,
    gameState.subscriptionNextPaymentDay,
    gameState.subscriptionNotifiedDay,
    gameState.money,
  ]);

  // In-Game Day Progression & Time Auto-Cycle Timer
  useEffect(() => {
    if (!gameState.isDayNightAutoCycle) return;

    const interval = setInterval(() => {
      setGameState((prev) => {
        if (!prev.isDayNightAutoCycle) return prev;
        let newTime = (prev.timeOfDay ?? 8.0) + 0.1;
        let currentDay = prev.currentInGameDay || 1;

        if (newTime >= 24.0) {
          newTime -= 24.0;
          currentDay += 1;
        }

        let updatedState: GameState = {
          ...prev,
          timeOfDay: parseFloat(newTime.toFixed(2)),
          currentInGameDay: currentDay,
        };

        if (currentDay !== (prev.currentInGameDay || 1)) {
          updatedState = processSubscriptionDayTick(updatedState, currentDay);
        }

        return updatedState;
      });
    }, 5000);

    return () => clearInterval(interval);
  }, [gameState.isDayNightAutoCycle]);

  // Auto-Save Game Progress (Debounced to prevent main thread stutters)
  const saveTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = setTimeout(() => {
      try {
        const saveData = {
          money: gameState.money,
          totalOdometerKm: gameState.totalOdometerKm,
          sessionDistanceKm: gameState.sessionDistanceKm,
          equippedHoverboardId: gameState.equippedHoverboardId,
          equippedChargerId: gameState.equippedChargerId,
          ownedHoverboardIds: gameState.ownedHoverboardIds,
          ownedChargerIds: gameState.ownedChargerIds,
          ownedAccessoryIds: gameState.ownedAccessoryIds,
          equippedAccessoryIds: gameState.equippedAccessoryIds,
          unlockedCustomizations: gameState.unlockedCustomizations,
          customization: gameState.customization,
          upgrades: gameState.upgrades,
          subscriptionTier: gameState.subscriptionTier,
          subscriptionNextPaymentDay: gameState.subscriptionNextPaymentDay,
          autopilotModules: gameState.autopilotModules,
          collectiblesFound: gameState.collectiblesFound,
          tutorialCompleted: gameState.tutorialCompleted,
          timeOfDay: gameState.timeOfDay,
          claimedChallengeIds: gameState.claimedChallengeIds || [],
          lastLoginDate: gameState.lastLoginDate,
          dailyOdometerStartKm: gameState.dailyOdometerStartKm,
          dailyCollectiblesStart: gameState.dailyCollectiblesStart,
          partsCondition: gameState.partsCondition,
          hoverboardConditions: gameState.hoverboardConditions,
          boardHealth: gameState.boardHealth,
          hoverboardHealths: gameState.hoverboardHealths,
          hoverboardOdometers: gameState.hoverboardOdometers,
          odometerHistory: gameState.odometerHistory,
        };

        localStorage.setItem(getStorageKey(gameState.currentUserAccount), JSON.stringify(saveData));

        if (gameState.currentUserAccount) {
          const accounts = getStoredAccounts();
          const existingAcc = accounts[gameState.currentUserAccount.toLowerCase()];
          saveUserAccount({
            username: gameState.currentUserAccount,
            password: existingAcc ? existingAcc.password : '',
            createdAt: existingAcc ? existingAcc.createdAt : Date.now(),
            lastLoginAt: Date.now(),
            savedGameState: saveData,
          });
        }

        const now = Date.now();
        if (now - lastSaveNotifRef.current > 15000) {
          lastSaveNotifRef.current = now;
          setShowGameSaved(true);
          const timer = setTimeout(() => {
            setShowGameSaved(false);
          }, 1800);
          return () => clearTimeout(timer);
        }
      } catch {
        // Ignore storage quota errors
      }
    }, 1500);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [
    gameState.currentUserAccount,
    gameState.money,
    gameState.totalOdometerKm,
    gameState.sessionDistanceKm,
    gameState.equippedHoverboardId,
    gameState.equippedChargerId,
    gameState.ownedHoverboardIds,
    gameState.ownedChargerIds,
    gameState.collectiblesFound,
    gameState.tutorialCompleted,
    gameState.timeOfDay,
    gameState.claimedChallengeIds,
    gameState.lastLoginDate,
    gameState.dailyOdometerStartKm,
    gameState.dailyCollectiblesStart,
    gameState.partsCondition,
    gameState.hoverboardConditions,
    gameState.boardHealth,
    gameState.hoverboardHealths,
    gameState.hoverboardOdometers,
    gameState.odometerHistory,
    gameState.ownedAccessoryIds,
    gameState.equippedAccessoryIds,
    gameState.upgrades,
    gameState.subscriptionTier,
    gameState.autopilotModules,
  ]);

  // Synchronize Autopilot Routes when Waypoints are Pinned/Cleared
  useEffect(() => {
    if (!gameState.pinnedWaypoint) {
      if (gameState.autopilotRoute && gameState.autopilotRoute.length > 0) {
        setGameState((prev) => ({
          ...prev,
          autopilotRoute: [],
          autopilotRouteIndex: 0,
        }));
      }
      return;
    }

    const route = gameState.autopilotRoute || [];
    const lastPoint = route[route.length - 1];
    if (!lastPoint || lastPoint.x !== gameState.pinnedWaypoint.x || lastPoint.z !== gameState.pinnedWaypoint.z) {
      const newRoute = generateRoute(
        gameState.playerPosition.x,
        gameState.playerPosition.z,
        gameState.pinnedWaypoint.x,
        gameState.pinnedWaypoint.z
      );
      setGameState((prev) => ({
        ...prev,
        autopilotRoute: newRoute,
        autopilotRouteIndex: 0,
      }));
    }
  }, [gameState.pinnedWaypoint]);

  // Global Keyboard Shortcuts for Game Pause [Escape / P]
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.key === 'Escape' || e.code === 'KeyP' || e.key === 'p' || e.key === 'P') {
        // If other sub-modals are open, close them first
        if (showShop) { setShowShop(false); return; }
        if (showMap) { setShowMap(false); return; }
        if (showChallenges) { setShowChallenges(false); return; }
        if (showDevHub) { setShowDevHub(false); return; }
        if (showServiceStation) { setShowServiceStation(false); return; }
        if (showMusicPlayer) { setShowMusicPlayer(false); return; }
        if (showChargingTerminal) { setShowChargingTerminal(false); return; }
        if (gameState.showInsuranceModal) { setGameState((p) => ({ ...p, showInsuranceModal: false })); return; }
        if (gameState.showDataOptimizerModal) { setGameState((p) => ({ ...p, showDataOptimizerModal: false })); return; }
        if (gameState.showTutorialModal) { setGameState((p) => ({ ...p, showTutorialModal: false })); return; }
        if (gameState.showLoginModal || showCinematicIntro) return;

        setGameState((prev) => {
          const nextPaused = !prev.isPaused;
          if (nextPaused) {
            audioEngine.playChime();
          }
          return { ...prev, isPaused: nextPaused };
        });
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    showShop,
    showMap,
    showChallenges,
    showDevHub,
    showServiceStation,
    showMusicPlayer,
    showChargingTerminal,
    gameState.showInsuranceModal,
    gameState.showDataOptimizerModal,
    gameState.showTutorialModal,
    gameState.showLoginModal,
    showCinematicIntro,
  ]);

  const isAnyMenuOpen = Boolean(
    gameState.isPaused ||
    showShop ||
    showMap ||
    showChallenges ||
    showDevHub ||
    showServiceStation ||
    showMusicPlayer ||
    showChargingTerminal ||
    showDailyReward ||
    gameState.showInsuranceModal ||
    gameState.showDataOptimizerModal ||
    gameState.showLoginModal ||
    gameState.showTutorialModal ||
    showCinematicIntro
  );

  return (
    <div className="w-screen h-screen overflow-hidden bg-black text-white relative font-sans select-none">
      
      {/* Subtle Game Saved Indicator */}
      {showGameSaved && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 bg-slate-950/95 backdrop-blur-md border-2 border-emerald-400 text-emerald-300 px-5 py-2 rounded-full text-xs font-mono font-bold tracking-wider shadow-[0_0_25px_rgba(16,185,129,0.5)] animate-in fade-in slide-in-from-top duration-300 flex items-center space-x-2.5 pointer-events-none">
          <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>JEU SAUVEGARDÉ / GAME SAVED</span>
        </div>
      )}

      {/* 3D WebGL Canvas Layer */}
      <Game3D
        gameState={gameState}
        setGameState={setGameState}
        isPaused={isAnyMenuOpen}
        onOpenShop={() => setShowShop(true)}
        onOpenMap={() => setShowMap(true)}
        onOpenChallenges={() => setShowChallenges(true)}
        onOpenDevHub={() => setShowDevHub(true)}
        onOpenMusicPlayer={() => setShowMusicPlayer((prev) => !prev)}
      />

      {/* Futuristic HUD Overlay */}
      <HUD
        gameState={gameState}
        setGameState={setGameState}
        onOpenShop={() => setShowShop(true)}
        onOpenMap={() => setShowMap(true)}
        onOpenChallenges={() => setShowChallenges(true)}
        onOpenDevHub={() => setShowDevHub(true)}
        onOpenTutorial={() => setGameState((prev) => ({ ...prev, showTutorialModal: true }))}
        onOpenServiceStation={() => setShowServiceStation(true)}
        onOpenMusicPlayer={() => setShowMusicPlayer(true)}
        onOpenChargingTerminal={() => setShowChargingTerminal(true)}
        onOpenLoginModal={() => setGameState((prev) => ({ ...prev, showLoginModal: true }))}
        onOpenDataOptimizer={() => setGameState((prev) => ({ ...prev, showDataOptimizerModal: true }))}
        onOpenPause={() => setGameState((prev) => ({ ...prev, isPaused: true }))}
      />

      {/* Pause Modal */}
      <PauseModal
        isOpen={Boolean(gameState.isPaused)}
        gameState={gameState}
        setGameState={setGameState}
        onResume={() => setGameState((prev) => ({ ...prev, isPaused: false }))}
        onOpenShop={() => setShowShop(true)}
        onOpenMap={() => setShowMap(true)}
        onOpenChallenges={() => setShowChallenges(true)}
        onOpenStation={() => setShowServiceStation(true)}
        onOpenMusic={() => setShowMusicPlayer(true)}
        onOpenDevHub={() => setShowDevHub(true)}
        onResetPosition={() => {
          setGameState((prev) => ({
            ...prev,
            playerPosition: { x: 0, y: 0.4, z: 0 },
            playerSpeedKmh: 0,
            isRagdoll: false,
            isMounted: true,
            isBoardPowered: true,
            boardHealth: Math.max(prev.boardHealth ?? 100, 80),
          }));
          audioEngine.playChime();
        }}
      />

      {/* Morning Tutorial Modal */}
      {gameState.showTutorialModal && (
        <TutorialModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setGameState((prev) => ({ ...prev, showTutorialModal: false }))}
        />
      )}

      {/* Modals */}
      {showShop && (
        <ShopModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setShowShop(false)}
        />
      )}

      {showMap && (
        <BigMapModal
          gameState={gameState}
          onClose={() => setShowMap(false)}
          onSetPinnedWaypoint={(waypoint) =>
            setGameState((prev) => ({ ...prev, pinnedWaypoint: waypoint }))
          }
          onTeleport={(pos) => {
            if (gameState.money < 50) {
              audioEngine.playBuzzer();
              setGameState((prev) => ({
                ...prev,
                autopilotStatusMsg: "⚠️ Fonds insuffisants ! La téléportation coûte 50 $.",
              }));
              return;
            }
            audioEngine.playPurchaseSound();
            setGameState((prev) => ({
              ...prev,
              money: prev.money - 50,
              playerPosition: pos,
              autopilotStatusMsg: "⚡ Téléportation réussie (-50 $) !",
            }));
          }}
        />
      )}

      {showChallenges && (
        <ChallengesModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setShowChallenges(false)}
        />
      )}

      {showDevHub && (
        <DevHubModal
          gameState={gameState}
          setGameState={setGameState}
          onResetGame={() => {
            localStorage.removeItem(getStorageKey(gameState.currentUserAccount));
            setGameState(defaultGameState);
          }}
          onClose={() => setShowDevHub(false)}
        />
      )}

      {showServiceStation && (
        <ServiceStationModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setShowServiceStation(false)}
          onOpenChargingTerminal={() => setShowChargingTerminal(true)}
        />
      )}

      {showMusicPlayer && (
        <MusicPlayerModal
          isOpen={showMusicPlayer}
          onClose={() => setShowMusicPlayer(false)}
        />
      )}

      {showChargingTerminal && (
        <ChargingTerminalModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setShowChargingTerminal(false)}
          onOpenServiceStation={() => setShowServiceStation(true)}
        />
      )}

      {/* Insurance & Subscriptions Modal */}
      {gameState.showInsuranceModal && (
        <InsuranceModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setGameState((prev) => ({ ...prev, showInsuranceModal: false }))}
        />
      )}

      {/* Data Optimization & Defragmentation System Modal */}
      {gameState.showDataOptimizerModal && (
        <DataOptimizerModal
          gameState={gameState}
          setGameState={setGameState}
          onClose={() => setGameState((prev) => ({ ...prev, showDataOptimizerModal: false }))}
        />
      )}

      {/* Daily Login Reward Modal */}
      {showDailyReward && dailyRewardDetails && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-300">
          <div className="bg-[#0b0c14] border-2 border-amber-500/30 w-full max-w-md rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(245,158,11,0.25)] flex flex-col p-8 text-center relative">
            
            {/* Glow highlight */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-48 bg-amber-500/10 blur-[60px] rounded-full pointer-events-none" />

            <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-6 animate-bounce">
              <Sparkles className="w-8 h-8" />
            </div>

            <h2 className="text-2xl font-black text-white tracking-tight uppercase italic mb-2">
              Bonus Quotidien !
            </h2>
            
            <p className="text-white/60 text-sm mb-6">
              Ravi de vous revoir aujourd'hui ! Votre hoverboard a été rechargé et vos récompenses quotidiennes sont prêtes.
            </p>

            {/* Reward Cards */}
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col items-center">
                <Coins className="w-8 h-8 text-amber-400 mb-2" />
                <span className="text-[10px] text-white/40 uppercase font-mono">Cash Tenza</span>
                <span className="text-lg font-extrabold text-amber-300">+{dailyRewardDetails.cash} $</span>
              </div>
              
              <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex flex-col items-center">
                <BatteryCharging className="w-8 h-8 text-cyan-400 mb-2" />
                <span className="text-[10px] text-white/40 uppercase font-mono">Autonomie</span>
                <span className="text-lg font-extrabold text-cyan-300">100% Recharge</span>
              </div>
            </div>

            {/* Quests reset alert */}
            <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 mb-8 text-left flex items-start space-x-3">
              <Zap className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <h4 className="text-xs font-bold text-emerald-300 uppercase">Défis Réinitialisés !</h4>
                <p className="text-[11px] text-white/50">Toutes les quêtes ont été remises à zéro. Accomplissez-les aujourd'hui pour gagner plus de Cash !</p>
              </div>
            </div>

            <button
              onClick={() => {
                audioEngine.playPurchaseSound();
                setShowDailyReward(false);
              }}
              className="w-full py-4 bg-amber-500 hover:bg-amber-400 text-black font-black uppercase tracking-widest rounded-2xl transition-all shadow-[0_4px_20px_rgba(245,158,11,0.3)] hover:shadow-[0_4px_30px_rgba(245,158,11,0.5)] active:scale-95 cursor-pointer animate-pulse"
            >
              En route !
            </button>
          </div>
        </div>
      )}

      {/* Account Login / Registration Modal / Account Management */}
      {gameState.showLoginModal && (
        <LoginModal
          isOpen={gameState.showLoginModal}
          currentUser={gameState.currentUserAccount}
          gameState={gameState}
          onLoginSuccess={(user, savedData) => {
            setStoredCurrentUser(user);
            setGameState((prev) => ({
              ...prev,
              ...(savedData || {}),
              currentUserAccount: user,
              showLoginModal: false,
            }));
          }}
          onUsernameChange={(newUsername) => {
            setStoredCurrentUser(newUsername);
            setGameState((prev) => ({
              ...prev,
              currentUserAccount: newUsername,
            }));
          }}
          onLogout={() => {
            setStoredCurrentUser(null);
            setGameState((prev) => ({
              ...prev,
              currentUserAccount: undefined,
              showLoginModal: true,
            }));
          }}
          onDeleteAccount={() => {
            setStoredCurrentUser(null);
            try {
              localStorage.removeItem(getStorageKey(gameState.currentUserAccount));
              localStorage.removeItem('TENZA_CURRENT_USER');
            } catch {
              // Ignore
            }
            setGameState({
              ...defaultGameState,
              currentUserAccount: undefined,
              showLoginModal: true,
            });
          }}
          onOpenSettings={() => {
            setGameState((prev) => ({ ...prev, showLoginModal: false }));
            setShowDevHub(true);
          }}
          onClose={() => setGameState((prev) => ({ ...prev, showLoginModal: false }))}
        />
      )}

      {/* PC Recommended & Hardware Notice Splash Screen at Launch */}
      <PcNoticeModal
        isOpen={showPcNotice}
        onClose={() => setShowPcNotice(false)}
        onAcknowledge={(dontShowAgain) => {
          if (dontShowAgain) {
            try {
              localStorage.setItem('TENZA_PC_NOTICE_DISMISSED', 'true');
            } catch {
              // Ignore
            }
          }
        }}
      />

      {/* AAA 3-Second Cinematic Startup Sequence */}
      {showCinematicIntro && (
        <div
          onClick={() => {
            setCinematicFading(true);
            setTimeout(() => setShowCinematicIntro(false), 300);
          }}
          className={`fixed inset-0 z-[99999] bg-black flex flex-col items-center justify-center cursor-pointer select-none transition-opacity duration-700 ease-in-out ${
            cinematicFading ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Ambient Radial Background Light */}
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(6,182,212,0.18)_0%,_rgba(168,85,247,0.12)_35%,_transparent_70%)] animate-pulse" />

          {/* Futuristic Grid Line Overlay */}
          <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff05_1px,transparent_1px),linear-gradient(to_bottom,#ffffff05_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_50%,#000_70%,transparent_100%)]" />

          {/* Logo & Emblem Content */}
          <div className="relative z-10 flex flex-col items-center text-center px-6">
            {/* Glowing Icon Shield */}
            <div className="w-20 h-20 mb-6 rounded-2xl bg-gradient-to-br from-cyan-500/20 via-purple-500/20 to-pink-500/20 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_50px_rgba(6,182,212,0.4)] backdrop-blur-md animate-bounce">
              <Zap className="w-10 h-10 text-cyan-400 drop-shadow-[0_0_15px_rgba(6,182,212,0.8)]" />
            </div>

            {/* AAA Game Title */}
            <h1 className="text-5xl sm:text-7xl font-black tracking-tighter uppercase mb-2 bg-gradient-to-r from-cyan-400 via-fuchsia-400 to-amber-300 bg-clip-text text-transparent drop-shadow-[0_10px_35px_rgba(168,85,247,0.6)] font-sans">
              TENZA HOVER
            </h1>

            {/* Tagline */}
            <p className="text-xs sm:text-sm font-mono tracking-[0.35em] text-cyan-300/80 uppercase mb-8">
              SIMULATEUR DE SURVOL 3D CYBERPUNK
            </p>

            {/* High Tech Progress Bar */}
            <div className="w-64 sm:w-80 h-1.5 bg-white/10 rounded-full overflow-hidden border border-white/10 mb-6 shadow-inner relative">
              <div
                className="h-full bg-gradient-to-r from-cyan-500 via-fuchsia-500 to-amber-400 transition-all duration-100 ease-out shadow-[0_0_15px_rgba(6,182,212,0.8)]"
                style={{ width: `${introProgress}%` }}
              />
            </div>

            {/* Status Text & Skip Hint */}
            <div className="flex items-center space-x-3 text-[11px] font-mono text-white/40 uppercase">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
              <span>CHARGEMENT DU MONDE CYBER... {introProgress}%</span>
            </div>

            <span className="mt-8 text-[10px] font-mono text-white/20 tracking-widest uppercase animate-pulse">
              [ CLIQUEZ POUR PASSER ]
            </span>
          </div>
        </div>
      )}

    </div>
  );
}

