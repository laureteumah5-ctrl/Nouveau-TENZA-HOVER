import { WORLDS, worldAt } from '../data/worlds';
import { sanitizeWanted } from './Wanted';
import { sanitizeIdCard } from './IdentityCard';
import { noelMotifsOf } from '../data/noel';
// Versioned, defensive save system.
//
// Storage key format (unchanged from the original project):
//   TENZA_HOVER_SAVE_V1_<USERNAME>   (username upper-cased)
//   TENZA_HOVER_SAVE_V1_GUEST        (guest mode)
//
// Payload v2: { version: 2, savedAt, state: { ...persisted fields } }
// Legacy payload (v1): the persisted fields directly at the root.
// Any missing / invalid field falls back to its default: a save can never
// crash the game.
import type { Challenge, GameSettings, GameState, HoverboardCustomization, PartsCondition, SubscriptionPaymentRecord, MoneyTxn, QualityMode, UpgradesOwned } from '../types';
import { skateSettingsOf, type SkateSettings } from '../data/eskate';
import { sanitizeLoanFields } from './Loans';
import { endTestDrive } from './GameRules';
import { ICE_LAYERS } from './Climate';
import { sanitizeGiftFields } from './Gifts';
import { DEFAULT_PHONE_SETTINGS, sanitizePhoneSettings } from './Phone';
import { sanitizeTripLog } from './Trips';
import { sanitizeMaintenanceLog } from './Repairs';
import { ALL_BOARDS, HOVERBOARD_MODELS, STARTER_BOARD_ID, getHoverboard } from '../data/hoverboards';
import { isInsideWorld } from '../data/world';
import { RES_HOMES } from '../data/residentialLots';
import { ACCESSORY_MODELS, SUPPORTER_VISOR_ID } from '../data/accessories';
import { removeSupporterItems, sanitizeSupporter } from './Supporter';
import { CHARGER_MODELS } from '../data/chargers';
import { generateRandomChallenges } from '../data/challenges';
import { getStoredLanguage } from '../utils/i18n';
import { HORN_MODELS } from '../data/horns';
import { cleanGear } from '../data/boardGear';
import { DEFAULT_CURRENCY, isCurrency } from '../utils/units';
import { DEFAULT_LOOK, cleanLook } from '../data/character';
import { sanitizeBill, sanitizeDebts } from './Hospital';
import { isSkyboxMode } from '../data/skybox';
import { MAX_BOARDS_OUT, sanitizeBoardsOut } from './BoardsOut';

export const SAVE_VERSION = 2;
export const SAVE_PREFIX = 'TENZA_HOVER_SAVE_V1_';
export const TEST_SAVE_PREFIX = 'TENZA_HOVER_TEST_SAVE_V1_';
export const GUEST_ID = 'GUEST';

/** Start on the right-hand hoverboard lane (blue lane by the kerb), out of the car lanes. */
export const SPAWN_POINT = { x: -10.6, y: 0, z: 36 };
export const SPAWN_ROTATION = 0;

/** The admins' test page: its own save, no account. */
export const isTestZone = (): boolean => typeof window !== 'undefined' && window.location?.pathname.replace(/\/+$/, '') === '/test';
export function getSaveKey(username: string | null | undefined, testMode = isTestZone()): string {
  return `${testMode ? TEST_SAVE_PREFIX : SAVE_PREFIX}${username ? username.toUpperCase() : GUEST_ID}`;
}

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  sfxVolume: 0.9,
  cameraSensitivity: 1,
  invertY: false,
  maxPedestrians: 30,
  showControlsHint: true,
  dynamicWeather: true,
  showFps: false,
  mouseLook: true,
  mouseControls: true,
  carHorns: true,
  carSirens: true,
  currency: DEFAULT_CURRENCY,
  unitSystem: 'metric',
  hoverColor: 'dark',
  touchControls: 'auto',
  touchSteering: 'swipe',
  touchAutoAccel: false,
  touchSensitivity: 1,
  touchLeftHanded: false,
  touchHaptics: true,
  touchTutorialSeen: false,
  touchHintRuns: 0,
  qualityChosen: false,
  touchpadControls: false,
  touchpadSensitivity: 1,
  touchpadScrollUpAccelerates: true,
  touchpadSteerReturn: true,
  touchpadTutorialSeen: false,
  touchpadHintRuns: 0,
  touchpadPromptAnswered: false,
  classicHudButtons: false,
  phonePausesSolo: false,
  phone: DEFAULT_PHONE_SETTINGS,
};

const FULL_PARTS: PartsCondition = { thruster: 100, levitation: 100, coupling: 100 };

export function createDefaultGameState(): GameState {
  const starter = HOVERBOARD_MODELS[0];
  return {
    money: 250,
    totalOdometerKm: 0,
    sessionDistanceKm: 0,
    currentBatteryKm: starter.autonomyKm,
    equippedHoverboardId: 0,
    equippedChargerId: 0,
    equippedAccessoryIds: [0],
    ownedHoverboardIds: [0],
    ownedChargerIds: [0],
    ownedAccessoryIds: [0, 1],
    unlockedCustomizations: ['color_null', 'pattern_standard', 'thruster_standard'],
    boardUnlockedCustomizations: {},
    boardCustomizationSpent: {},
    customization: { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 1, headlightColor: '#ffffff' },
    boardCustomizations: {},
    drivingMode: 'standard',
    isMounted: true,
    isBoardPowered: true,
    isHeadlightOn: false,
    isGyroEnabled: true,
    isRagdoll: false,
    isCharging: false,
    chargingKwSpeed: 150,
    chargingProgress: 1,
    timeOfDay: 9.0,
    isDayNightAutoCycle: true,
    weather: 'clear',
    playerSpeedKmh: 0,
    playerPosition: { ...SPAWN_POINT },
    playerRotation: SPAWN_ROTATION,
    mouseState: { leftDown: false, rightDown: false, middleDown: false, isOrbitingCamera: false, wheelDelta: 0 },
    footPressure: { left: 0, right: 0 },
    gyroTilt: { pitch: 0, roll: 0 },
    tutorialCompleted: false,
    throttlePercent: 0,
    isCruiseControlOn: false,
    cruiseSpeedKmh: 25,
    autopilotHighwayKmh: 110,
    isAutopilotOn: false,
    isLaneKeepOn: false,
    isRegenOn: false,
    autopilotLane: 'right',
    highwayLane: 'right',
    autopilotHighwayExitQueued: false,
    autopilotHighwayEntryQueued: false,
    autopilotModules: { [STARTER_BOARD_ID]: 'pro' }, // free Pro module on the starter board
    autopilotSafetyDistance: 20,
    language: getStoredLanguage(),
    isPreciseThrottleMode: false,
    isFreeCam: false,
    showTutorialModal: false,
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
    dynamicChallenges: generateRandomChallenges(HOVERBOARD_MODELS[0].maxSpeedKmh),
    partsCondition: { ...FULL_PARTS },
    hoverboardConditions: { 0: { ...FULL_PARTS } },
    balanceLossCount: 0,
    boardHealth: 100,
    hoverboardHealths: { 0: 100 },
    hoverboardOdometers: { 0: 0 },
    hoverboardBatteries: { 0: starter.autonomyKm },
    upgrades: { reinforcedChassis: false, gyroAntiFall: false, expressRepairKit: false, overdriveBoost: false },
    boardUpgrades: {},
    characterLook: { ...DEFAULT_LOOK },
    unlockedLooks: [],
    physicsDebug: {
      collisionBoundaryAlert: false,
      distanceToBoundary: 200,
      impactForceG: 1.0,
      fallStatus: 'STABLE',
      autoFallOnCollision: true,
      nearObstacle: false,
      emergencyAutoEject: true,
    },
    subscriptionTier: null,
    subscriptionPaymentHistory: [],
    subscriptionDeactivated: false,
    subscriptionPlayTimeMinutes: 0,
    currentInGameDay: 1,
    odometerHistory: {},
    performanceMode: 'standard',
    maxNpcTraffic: 18,
    settings: { ...DEFAULT_SETTINGS },
    dailyMaxSpeedKmh: 0,
    dailyBestNoFallKm: 0,
    distanceSinceFallKm: 0,
    dailyOverdriveCount: 0,
    totalPlayTimeSec: 0,
    maxSpeedKmhRecord: 0,
    totalChallengesCompleted: 0,
    totalFalls: 0,
    totalCollisions: 0,
    totalMoneyEarned: 0,
    notifications: [],
    nearbyInteraction: null,
    activeNpcDialogId: null,
    chargingStationId: null,
    currentUserAccount: null,
    showLoginModal: false,
    showInsuranceModal: false,
    showDataOptimizerModal: false,
    isPaused: false,
  };
}

/** The board put down by a player on foot, checked (null: on it). */
function parkedOf(v: unknown): { x: number; z: number; heading: number } | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const ok = (n: unknown, lim: number) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= lim;
  return ok(r.x, 1e5) && ok(r.z, 1e5) && ok(r.heading, 100) ? { x: r.x as number, z: r.z as number, heading: r.heading as number } : null;
}

/** Fields written to storage. Everything else is runtime-only. */
export const PERSISTED_KEYS: (keyof GameState)[] = [
  'money', 'totalOdometerKm', 'sessionDistanceKm', 'currentBatteryKm',
  'equippedHoverboardId', 'equippedChargerId', 'equippedAccessoryIds',
  'ownedHoverboardIds', 'ownedChargerIds', 'ownedAccessoryIds',
  'unlockedCustomizations', 'boardUnlockedCustomizations', 'boardCustomizationSpent',
  'customization', 'boardCustomizations', 'drivingMode',
  'isHeadlightOn', 'isGyroEnabled', 'isBoardPowered',
  'timeOfDay', 'isDayNightAutoCycle', 'weather', 'blizzardSince',
  'playerPosition', 'playerRotation', 'parkedBoard',
  'tutorialCompleted', 'cruiseSpeedKmh', 'autopilotHighwayKmh', 'isPreciseThrottleMode',
  'collectiblesFound', 'totalCollectibles', 'pinnedWaypoint',
  'overdriveEnergy', 'claimedChallengeIds', 'redeemedCodes', 'ownedHome', 'boardsOut', 'debts', 'pendingBill', 'skybox', 'playerHealth', 'wanted', 'idCard', 'phoneBattery', 'phoneDocked', 'moneyLog', 'music', 'lastLoginDate', 'dailyOdometerStartKm',
  'odometerHistory', 'dailyCollectiblesStart', 'dynamicChallenges',
  'partsCondition', 'hoverboardConditions', 'hoverboardOdometers', 'hoverboardBatteries', 'boardGrime', 'eskate', 'nyCelebrated', 'nyPreorder', 'nyIntroPlayed', 'noelMotifs',
  'balanceLossCount', 'boardHealth', 'hoverboardHealths', 'upgrades', 'boardUpgrades', 'characterLook', 'unlockedLooks', 'supporter',
  'subscriptionTier', 'subscriptionNextPaymentDay', 'subscriptionLastPaymentDay', 'subscriptionNotifiedDay',
  'subscriptionPlayTimeMinutes', 'subscriptionNextPaymentTimeMin', 'subscriptionNotifiedTimeMin',
  'subscriptionPaymentHistory', 'subscriptionDeactivated', 'lastActiveTimestamp', 'currentInGameDay',
  'subscriptionGifts', 'subscriptionAfterGift', 'giftLog',
  'autopilotModules', 'autopilotSafetyDistance', 'tenzaPilot', 'tenzaPilotAuto', 'tenzaPilotAutoBy', 'highwayLane',
  'language', 'performanceMode', 'maxNpcTraffic', 'settings',
  'physicsDebug',
  'dailyMaxSpeedKmh', 'dailyBestNoFallKm', 'distanceSinceFallKm', 'dailyOverdriveCount',
  'totalPlayTimeSec', 'maxSpeedKmhRecord', 'totalChallengesCompleted', 'totalFalls', 'totalCollisions', 'totalMoneyEarned',
  'loan', 'loanLimit', 'loanBanUntilSec', 'loanRepaidCount', 'loanHistory',
  'tripLog', 'maintenanceLog',
];

/** The music player's part of a save (unknown or broken values dropped). */
export function sanitizeMusic(v: unknown): GameState['music'] {
  if (!isObj(v)) return undefined;
  const ids = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && x.length < 80).slice(0, 200) : []);
  return {
    volume: num(v.volume, 0.5, 0, 1),
    muted: v.muted === true,
    loop: v.loop === 'none' || v.loop === 'track' ? v.loop : 'all',
    shuffle: v.shuffle === true,
    trackId: typeof v.trackId === 'string' && v.trackId.length < 80 ? v.trackId : null,
    time: num(v.time, 0, 0, 86400),
    liked: ids(v.liked),
    removed: ids(v.removed),
  };
}

export function extractPersisted(state: GameState): Partial<GameState> {
  // (during a test ride the rider's own board is what is kept)
  const s = state.testDrive ? endTestDrive(state) : state;
  const out: Partial<GameState> = {};
  for (const k of PERSISTED_KEYS) {
    const v = s[k];
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------
type Rec = Record<string, unknown>;
const isObj = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, def: number, min = -Infinity, max = Infinity): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
const bool = (v: unknown, def: boolean): boolean => (typeof v === 'boolean' ? v : def);
const str = (v: unknown, def: string): string => (typeof v === 'string' ? v : def);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], def: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : def;

const validIds = (v: unknown, validSet: Set<number>, def: number[]): number[] => {
  if (!Array.isArray(v)) return def;
  const out = Array.from(new Set(v.filter((x): x is number => typeof x === 'number' && validSet.has(x))));
  return out;
};

const numRecord = (v: unknown, min: number, max: number): Record<number, number> => {
  const out: Record<number, number> = {};
  if (!isObj(v)) return out;
  for (const [k, val] of Object.entries(v)) {
    const id = Number(k);
    if (Number.isInteger(id) && typeof val === 'number' && Number.isFinite(val)) out[id] = Math.min(max, Math.max(min, val));
  }
  return out;
};

const parts = (v: unknown): PartsCondition => {
  if (!isObj(v)) return { ...FULL_PARTS };
  return {
    thruster: num(v.thruster, 100, 0, 100),
    levitation: num(v.levitation, 100, 0, 100),
    coupling: num(v.coupling, 100, 0, 100),
  };
};

const DECALS = ['standard', 'cyber_stripes', 'world_cup_gold', 'matrix_grid', 'tron_light', 'dragon_celestial', 'titan_diamond', 'plasma_4d', 'supporter_neon'] as const;
const GLOWS = ['standard', 'hyper_plasma', 'overdrive_vortex', 'antimatter_gold', 'cosmic_tachyon', 'supporter_trail'] as const;
const HEX = /^#[0-9a-fA-F]{6}$/;

const customization = (v: unknown): HoverboardCustomization => {
  const o = isObj(v) ? v : {};
  const gear = cleanGear(o.gear);
  return {
    customLedColor: typeof o.customLedColor === 'string' && HEX.test(o.customLedColor) ? o.customLedColor : null,
    decalPattern: oneOf(o.decalPattern, DECALS, 'standard'),
    thrusterGlow: oneOf(o.thrusterGlow, GLOWS, 'standard'),
    headlightLevel: Math.round(num(o.headlightLevel, 1, 1, 5)),
    headlightColor: typeof o.headlightColor === 'string' && HEX.test(o.headlightColor) ? o.headlightColor : '#ffffff',
    ...(typeof o.horn === 'string' && HORN_MODELS.some((h) => h.id === o.horn) ? { horn: o.horn } : {}),
    ...(gear ? { gear } : {}),
  };
};

const challenges = (v: unknown): Challenge[] | null => {
  if (!Array.isArray(v)) return null;
  const out: Challenge[] = [];
  for (const c of v) {
    if (!isObj(c) || typeof c.id !== 'string') continue;
    out.push({
      id: c.id,
      title: str(c.title, 'Défi'),
      description: str(c.description, ''),
      targetValue: num(c.targetValue, 1, 0.1),
      currentValue: num(c.currentValue, 0, 0),
      unit: str(c.unit, ''),
      rewardMoney: num(c.rewardMoney, 50, 0, 100000),
      completed: bool(c.completed, false),
      claimed: bool(c.claimed, false),
    });
  }
  return out.length > 0 ? out : null;
};

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A place a rider can be: in the city, on the highway and its roads, in Les Érables. */
const inWorld = (x: unknown, z: unknown): boolean => finite(x) && finite(z) && isInsideWorld(x, z);

// (a place outside the world as it is now, e.g. on the former ring road saved by an older version, is replaced by the default)
const vec3 = (v: unknown, def: { x: number; y: number; z: number }) => {
  if (!isObj(v) || !inWorld(v.x, v.z)) return { ...def };
  // (up to the mountain's summit, ~2 km up)
  return { x: v.x as number, y: num(v.y, 0, -5, 4000), z: v.z as number };
};


const BOARD_IDS = new Set(ALL_BOARDS.map((b) => b.id));
const ACC_IDS = new Set([...ACCESSORY_MODELS.map((a) => a.id), SUPPORTER_VISOR_ID]);
const CHARGER_IDS = new Set(CHARGER_MODELS.map((c) => c.id));

/**
 * Merges a raw (possibly old, partial or corrupted) object into a fully valid GameState.
 */
export function sanitizeGameState(raw: unknown): GameState {
  const d = createDefaultGameState();
  if (!isObj(raw)) return d;
  const r = raw;

  const owned = validIds(r.ownedHoverboardIds, BOARD_IDS, d.ownedHoverboardIds);
  if (!owned.includes(0)) owned.unshift(0);
  const equippedBoard = typeof r.equippedHoverboardId === 'number' && owned.includes(r.equippedHoverboardId) ? r.equippedHoverboardId : 0;
  const ownedChargers = validIds(r.ownedChargerIds, CHARGER_IDS, d.ownedChargerIds);
  if (!ownedChargers.includes(0)) ownedChargers.unshift(0);
  const ownedAcc = validIds(r.ownedAccessoryIds, ACC_IDS, d.ownedAccessoryIds);
  const equippedAcc = validIds(r.equippedAccessoryIds, ACC_IDS, d.equippedAccessoryIds).filter((id) => ownedAcc.includes(id));

  const conditions: Record<number, PartsCondition> = {};
  if (isObj(r.hoverboardConditions)) {
    for (const [k, v] of Object.entries(r.hoverboardConditions)) {
      const id = Number(k);
      if (BOARD_IDS.has(id)) conditions[id] = parts(v);
    }
  }
  if (!conditions[equippedBoard]) conditions[equippedBoard] = parts(r.partsCondition);
  const equippedParts = getHoverboard(equippedBoard).isIndestructible ? { ...FULL_PARTS } : conditions[equippedBoard];

  const boardCustoms: Record<number, HoverboardCustomization> = {};
  if (isObj(r.boardCustomizations)) {
    for (const [k, v] of Object.entries(r.boardCustomizations)) {
      const id = Number(k);
      if (BOARD_IDS.has(id)) boardCustoms[id] = customization(v);
    }
  }
  // Upgrades: each board its own. Saves from before had them for every board:
  // the boards owned then keep them.
  const ups = (v: unknown): UpgradesOwned => {
    const o = isObj(v) ? v : {};
    const out: UpgradesOwned = {};
    for (const k of ['reinforcedChassis', 'gyroAntiFall', 'expressRepairKit', 'overdriveBoost'] as const) if (bool(o[k], false)) out[k] = true;
    return out;
  };
  const boardUps: Record<number, UpgradesOwned> = {};
  if (isObj(r.boardUpgrades)) {
    for (const [k, v] of Object.entries(r.boardUpgrades)) {
      const id = Number(k);
      if (BOARD_IDS.has(id)) boardUps[id] = ups(v);
    }
  } else {
    const legacy = ups(r.upgrades);
    if (Object.keys(legacy).length) for (const id of owned) boardUps[id] = { ...legacy };
  }
  const boardUnlocked: Record<number, string[]> = {};
  if (isObj(r.boardUnlockedCustomizations)) {
    for (const [k, v] of Object.entries(r.boardUnlockedCustomizations)) {
      const id = Number(k);
      if (BOARD_IDS.has(id) && Array.isArray(v)) boardUnlocked[id] = v.filter((x): x is string => typeof x === 'string');
    }
  }

  const odometers = numRecord(r.hoverboardOdometers, 0, 1e9);
  const batteries = numRecord(r.hoverboardBatteries, 0, 1e9);
  const legacyBattery = num(r.currentBatteryKm, getHoverboard(equippedBoard).autonomyKm, 0, 1e9);
  if (batteries[equippedBoard] === undefined) batteries[equippedBoard] = legacyBattery;

  const settingsRaw = isObj(r.settings) ? r.settings : {};
  const settings: GameSettings = {
    masterVolume: num(settingsRaw.masterVolume, DEFAULT_SETTINGS.masterVolume, 0, 1),
    sfxVolume: num(settingsRaw.sfxVolume, DEFAULT_SETTINGS.sfxVolume, 0, 1),
    cameraSensitivity: num(settingsRaw.cameraSensitivity, DEFAULT_SETTINGS.cameraSensitivity, 0.2, 3),
    invertY: bool(settingsRaw.invertY, DEFAULT_SETTINGS.invertY),
    maxPedestrians: Math.round(num(settingsRaw.maxPedestrians, DEFAULT_SETTINGS.maxPedestrians, 0, 80)),
    showControlsHint: bool(settingsRaw.showControlsHint, DEFAULT_SETTINGS.showControlsHint),
    dynamicWeather: bool(settingsRaw.dynamicWeather, DEFAULT_SETTINGS.dynamicWeather),
    showFps: bool(settingsRaw.showFps, DEFAULT_SETTINGS.showFps),
    mouseLook: bool(settingsRaw.mouseLook, DEFAULT_SETTINGS.mouseLook),
    mouseControls: bool(settingsRaw.mouseControls, DEFAULT_SETTINGS.mouseControls),
    carHorns: bool(settingsRaw.carHorns, DEFAULT_SETTINGS.carHorns),
    carSirens: bool(settingsRaw.carSirens, DEFAULT_SETTINGS.carSirens ?? true),
    ...(settingsRaw.police === false ? { police: false } : {}),
    ...(settingsRaw.policeFilms === false ? { policeFilms: false } : {}),
    ...(settingsRaw.pilotData === true ? { pilotData: true } : {}),
    ...(settingsRaw.pilotView === true ? { pilotView: true } : {}),
    ...(typeof settingsRaw.speedFx === 'boolean' ? { speedFx: settingsRaw.speedFx } : {}),
    currency: isCurrency(settingsRaw.currency) ? settingsRaw.currency : DEFAULT_CURRENCY,
    unitSystem: settingsRaw.unitSystem === 'imperial' ? 'imperial' : 'metric',
    hoverColor: settingsRaw.hoverColor === 'light' || settingsRaw.hoverColor === 'gold' ? settingsRaw.hoverColor : 'dark',
    touchControls: oneOf(settingsRaw.touchControls, ['auto', 'on', 'off'] as const, 'auto'),
    touchSteering: settingsRaw.touchSteering === 'tilt' ? 'tilt' : 'swipe',
    touchAutoAccel: bool(settingsRaw.touchAutoAccel, false),
    touchSensitivity: num(settingsRaw.touchSensitivity, 1, 0.5, 2),
    touchLeftHanded: bool(settingsRaw.touchLeftHanded, false),
    touchHaptics: bool(settingsRaw.touchHaptics, true),
    touchTutorialSeen: bool(settingsRaw.touchTutorialSeen, false),
    touchHintRuns: Math.round(num(settingsRaw.touchHintRuns, 0, 0, 99)),
    qualityChosen: bool(settingsRaw.qualityChosen, false),
    touchpadControls: bool(settingsRaw.touchpadControls, false),
    touchpadSensitivity: num(settingsRaw.touchpadSensitivity, 1, 0.5, 2),
    touchpadScrollUpAccelerates: bool(settingsRaw.touchpadScrollUpAccelerates, true),
    touchpadSteerReturn: bool(settingsRaw.touchpadSteerReturn, true),
    touchpadTutorialSeen: bool(settingsRaw.touchpadTutorialSeen, false),
    touchpadHintRuns: Math.round(num(settingsRaw.touchpadHintRuns, 0, 0, 99)),
    touchpadPromptAnswered: bool(settingsRaw.touchpadPromptAnswered, false),
    classicHudButtons: bool(settingsRaw.classicHudButtons, false),
    phonePausesSolo: bool(settingsRaw.phonePausesSolo, false),
    menuTheme: settingsRaw.menuTheme === 'noel' || settingsRaw.menuTheme === 'classic' ? settingsRaw.menuTheme : 'auto',
    clockMode: settingsRaw.clockMode === 'live' ? 'live' : 'game',
    outdoorXmas: settingsRaw.outdoorXmas === 'on' || settingsRaw.outdoorXmas === 'off' ? settingsRaw.outdoorXmas : 'auto',
    phone: sanitizePhoneSettings(settingsRaw.phone),
  };

  const tiers = ['basic', 'confort', 'elite'] as const;
  const subscriptionTier = typeof r.subscriptionTier === 'string' && (tiers as readonly string[]).includes(r.subscriptionTier)
    ? (r.subscriptionTier as 'basic' | 'confort' | 'elite')
    : null;

  const apModules: Record<number, 'basic' | 'advanced' | 'pro'> = {};
  if (isObj(r.autopilotModules)) {
    for (const [k, v] of Object.entries(r.autopilotModules)) {
      const id = Number(k);
      if (BOARD_IDS.has(id) && (v === 'basic' || v === 'advanced' || v === 'pro')) apModules[id] = v;
    }
  }
  // Ultimate boards always ship with the Pro module, and the starter board gets it for free.
  for (const id of owned) if (getHoverboard(id).isUltimate) apModules[id] = 'pro';
  apModules[STARTER_BOARD_ID] = 'pro';

  const history: SubscriptionPaymentRecord[] = Array.isArray(r.subscriptionPaymentHistory)
    ? (r.subscriptionPaymentHistory.filter((x) => isObj(x) && typeof x.id === 'string') as unknown as SubscriptionPaymentRecord[]).slice(0, 50)
    : [];

  // (a destination outside the world as it is now, e.g. on the former ring road, is dropped)
  const waypoint = isObj(r.pinnedWaypoint) && inWorld(r.pinnedWaypoint.x, r.pinnedWaypoint.z)
    ? { x: r.pinnedWaypoint.x as number, z: r.pinnedWaypoint.z as number, name: typeof r.pinnedWaypoint.name === 'string' ? r.pinnedWaypoint.name : undefined }
    : null;

  const physRaw = isObj(r.physicsDebug) ? r.physicsDebug : {};
  const quality: QualityMode = oneOf(r.performanceMode, ['mobile', 'light', 'standard', 'high', 'ultra'] as const, d.performanceMode as QualityMode);

  const odoHistory: Record<string, number> = {};
  if (isObj(r.odometerHistory)) {
    for (const [k, v] of Object.entries(r.odometerHistory)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) odoHistory[k] = v;
    }
  }

  const s: GameState = {
    ...d,
    money: num(r.money, d.money, 0, 1e12),
    totalOdometerKm: num(r.totalOdometerKm, 0, 0, 1e9),
    sessionDistanceKm: 0,
    currentBatteryKm: batteries[equippedBoard],
    equippedHoverboardId: equippedBoard,
    equippedChargerId: typeof r.equippedChargerId === 'number' && ownedChargers.includes(r.equippedChargerId) ? r.equippedChargerId : 0,
    equippedAccessoryIds: equippedAcc,
    ownedHoverboardIds: owned,
    ownedChargerIds: ownedChargers,
    ownedAccessoryIds: ownedAcc,
    unlockedCustomizations: Array.isArray(r.unlockedCustomizations)
      ? r.unlockedCustomizations.filter((x): x is string => typeof x === 'string')
      : d.unlockedCustomizations,
    boardUnlockedCustomizations: boardUnlocked,
    boardCustomizationSpent: numRecord(r.boardCustomizationSpent, 0, 1e9),
    customization: customization(boardCustoms[equippedBoard] ?? r.customization),
    boardCustomizations: boardCustoms,
    drivingMode: oneOf(r.drivingMode, ['eco', 'standard', 'sport'] as const, 'standard'),
    isHeadlightOn: bool(r.isHeadlightOn, false),
    isGyroEnabled: bool(r.isGyroEnabled, true),
    isBoardPowered: bool(r.isBoardPowered, true),
    timeOfDay: num(r.timeOfDay, d.timeOfDay, 0, 23.999),
    isDayNightAutoCycle: bool(r.isDayNightAutoCycle, true),
    weather: oneOf(r.weather, ['clear', 'rain', 'fog', 'snow', 'blizzard', 'freezing'] as const, 'clear'),
    blizzardSince: typeof r.blizzardSince === 'number' && Number.isFinite(r.blizzardSince) && r.blizzardSince >= 0 ? r.blizzardSince : undefined,
    playerPosition: vec3(r.playerPosition, SPAWN_POINT),
    playerRotation: num(r.playerRotation, SPAWN_ROTATION, -1000, 1000),
    tutorialCompleted: bool(r.tutorialCompleted, false),
    cruiseSpeedKmh: num(r.cruiseSpeedKmh, 25, 3, 600),
    autopilotHighwayKmh: Math.round(num(r.autopilotHighwayKmh, 110, 20, 600)),
    isPreciseThrottleMode: bool(r.isPreciseThrottleMode, false),
    collectiblesFound: Math.round(num(r.collectiblesFound, 0, 0, 1e9)),
    totalCollectibles: 20,
    pinnedWaypoint: waypoint,
    overdriveEnergy: num(r.overdriveEnergy, 100, 0, 100),
    claimedChallengeIds: Array.isArray(r.claimedChallengeIds) ? r.claimedChallengeIds.filter((x): x is string => typeof x === 'string') : [],
    phoneBattery: num(r.phoneBattery, 100, 0, 100),
    music: sanitizeMusic(r.music),
    moneyLog: Array.isArray(r.moneyLog) ? r.moneyLog.filter((x): x is MoneyTxn => isObj(x) && typeof x.id === 'string' && typeof x.at === 'number' && typeof x.amount === 'number' && typeof x.kind === 'string')
      .map((x) => ({ ...x, label: typeof x.label === 'string' ? x.label.slice(0, 140) : '', day: num(x.day, 1, 1, 1e6), balance: typeof x.balance === 'number' ? x.balance : Number.NaN })).slice(0, 300) : [],
    phoneDocked: bool(r.phoneDocked, false),
    redeemedCodes: Array.isArray(r.redeemedCodes) ? r.redeemedCodes.filter((x): x is string => typeof x === 'string').slice(0, 100) : [],
    debts: sanitizeDebts(r.debts),
    skybox: isSkyboxMode(r.skybox) ? r.skybox : 'auto',
    playerHealth: Number.isFinite(r.playerHealth) ? Math.max(0, Math.min(100, Number(r.playerHealth))) : 100,
    pendingBill: sanitizeBill(r.pendingBill),
    wanted: sanitizeWanted(r.wanted),
    // (none in an older save: made at the first load)
    ...(sanitizeIdCard(r.idCard) ? { idCard: sanitizeIdCard(r.idCard)! } : {}),
    // (all one's boards may be out with the Supporter Pack, 3 without)
    boardsOut: sanitizeBoardsOut(r.boardsOut, owned, equippedBoard, sanitizeSupporter(r.supporter)?.active ? Math.max(MAX_BOARDS_OUT, owned.length - 1) : MAX_BOARDS_OUT),
    parkedBoard: parkedOf(r.parkedBoard),
    ownedHome: typeof r.ownedHome === 'number' && Number.isInteger(r.ownedHome) && RES_HOMES[r.ownedHome]?.forSale ? r.ownedHome : null,
    lastLoginDate: typeof r.lastLoginDate === 'string' ? r.lastLoginDate : undefined,
    dailyOdometerStartKm: typeof r.dailyOdometerStartKm === 'number' ? r.dailyOdometerStartKm : undefined,
    dailyCollectiblesStart: typeof r.dailyCollectiblesStart === 'number' ? r.dailyCollectiblesStart : undefined,
    odometerHistory: odoHistory,
    dynamicChallenges: challenges(r.dynamicChallenges) ?? generateRandomChallenges(getHoverboard(equippedBoard).maxSpeedKmh),
    partsCondition: { ...equippedParts },
    hoverboardConditions: conditions,
    hoverboardOdometers: odometers,
    hoverboardBatteries: batteries,
    boardGrime: (() => {
      const out: Record<number, { snow: number; dirt: number; ice?: number }> = {};
      if (isObj(r.boardGrime)) for (const [k, v] of Object.entries(r.boardGrime)) {
        const id = Number(k);
        if (!BOARD_IDS.has(id) || !isObj(v)) continue;
        out[id] = { snow: num((v as Record<string, unknown>).snow, 0, 0, 1), dirt: num((v as Record<string, unknown>).dirt, 0, 0, 1) };
        const ice = num((v as Record<string, unknown>).ice, 0, 0, ICE_LAYERS);
        if (ice > 0) out[id].ice = ice;
      }
      return out;
    })(),
    nyCelebrated: r.nyCelebrated === true,
    nyPreorder: isObj(r.nyPreorder) ? { paid: num((r.nyPreorder as Record<string, unknown>).paid, 0, 0, 1e6) } : null,
    nyIntroPlayed: r.nyIntroPlayed === true,
    noelMotifs: noelMotifsOf(r.noelMotifs),
    eskate: skateSettingsOf(isObj(r.eskate) ? (r.eskate as Partial<SkateSettings>) : null),
    balanceLossCount: Math.round(num(r.balanceLossCount, 0, 0, 100)),
    boardHealth: Math.round((equippedParts.thruster + equippedParts.levitation + equippedParts.coupling) / 3),
    hoverboardHealths: numRecord(r.hoverboardHealths, 0, 100),
    upgrades: { reinforcedChassis: false, gyroAntiFall: false, expressRepairKit: false, overdriveBoost: false },
    boardUpgrades: boardUps,
    characterLook: cleanLook(r.characterLook),
    unlockedLooks: Array.isArray(r.unlockedLooks) ? [...new Set(r.unlockedLooks.filter((k): k is string => typeof k === 'string' && /^look_[a-z]+_#[0-9a-f]{6}$/.test(k)))].slice(0, 200) : [],
    supporter: sanitizeSupporter(r.supporter),
    subscriptionTier,
    subscriptionNextPaymentDay: typeof r.subscriptionNextPaymentDay === 'number' ? r.subscriptionNextPaymentDay : undefined,
    subscriptionLastPaymentDay: typeof r.subscriptionLastPaymentDay === 'number' ? r.subscriptionLastPaymentDay : undefined,
    subscriptionNotifiedDay: typeof r.subscriptionNotifiedDay === 'number' ? r.subscriptionNotifiedDay : undefined,
    subscriptionPlayTimeMinutes: num(r.subscriptionPlayTimeMinutes, 0, 0, 1e9),
    subscriptionNextPaymentTimeMin: typeof r.subscriptionNextPaymentTimeMin === 'number' ? r.subscriptionNextPaymentTimeMin : undefined,
    subscriptionNotifiedTimeMin: typeof r.subscriptionNotifiedTimeMin === 'number' ? r.subscriptionNotifiedTimeMin : undefined,
    subscriptionPaymentHistory: history,
    ...sanitizeGiftFields(r),
    tripLog: sanitizeTripLog(r.tripLog),
    maintenanceLog: sanitizeMaintenanceLog(r.maintenanceLog),
    subscriptionDeactivated: bool(r.subscriptionDeactivated, false),
    lastActiveTimestamp: typeof r.lastActiveTimestamp === 'number' ? r.lastActiveTimestamp : undefined,
    currentInGameDay: Math.round(num(r.currentInGameDay, 1, 1, 1e7)),
    autopilotModules: apModules,
    autopilotSafetyDistance: num(r.autopilotSafetyDistance, 20, 5, 60),
    tenzaPilot: bool(r.tenzaPilot, false),
    ...(r.tenzaPilotAuto === true ? { tenzaPilotAuto: true } : {}),
    ...(r.tenzaPilotAutoBy === 'trip' ? { tenzaPilotAutoBy: 'trip' as const } : {}),
    // Two lanes a way: an old 'center' (astride both) becomes the right one
    highwayLane: oneOf(r.highwayLane, ['left', 'right'] as const, 'right'),
    language: oneOf(r.language, ['fr', 'en', 'es', 'de', 'ja'] as const, d.language || 'fr'),
    performanceMode: quality,
    maxNpcTraffic: Math.round(num(r.maxNpcTraffic, 18, 0, 60)),
    settings,
    physicsDebug: {
      ...d.physicsDebug!,
      autoFallOnCollision: bool(physRaw.autoFallOnCollision, true),
      emergencyAutoEject: bool(physRaw.emergencyAutoEject, true),
    },
    dailyMaxSpeedKmh: num(r.dailyMaxSpeedKmh, 0, 0, 2000),
    dailyBestNoFallKm: num(r.dailyBestNoFallKm, 0, 0, 1e9),
    distanceSinceFallKm: num(r.distanceSinceFallKm, 0, 0, 1e9),
    dailyOverdriveCount: Math.round(num(r.dailyOverdriveCount, 0, 0, 1e9)),
    totalPlayTimeSec: num(r.totalPlayTimeSec, 0, 0, 1e12),
    ...sanitizeLoanFields(r),
    maxSpeedKmhRecord: num(r.maxSpeedKmhRecord, 0, 0, 2000),
    totalChallengesCompleted: Math.round(num(r.totalChallengesCompleted, 0, 0, 1e9)),
    totalFalls: Math.round(num(r.totalFalls, 0, 0, 1e9)),
    totalCollisions: Math.round(num(r.totalCollisions, 0, 0, 1e9)),
    totalMoneyEarned: num(r.totalMoneyEarned, 0, 0, 1e12),
  };

  // Runtime state always restarts clean (on foot again if left on foot).
  s.isMounted = !s.parkedBoard;
  s.isRagdoll = false;
  s.isCharging = false;
  s.isPaused = false;
  s.isAutopilotOn = false;
  s.isLaneKeepOn = false;
  s.isCruiseControlOn = false;
  s.isOverdriveActive = false;
  s.throttlePercent = 0;
  s.playerSpeedKmh = 0;
  const maxBattery = getHoverboard(equippedBoard).autonomyKm * 2;
  s.currentBatteryKm = Math.min(s.currentBatteryKm, maxBattery);
  s.chargingProgress = 1;
  // (the Supporter Pack items only with the pack: none in a save without it)
  return s.supporter?.active ? s : removeSupporterItems(s);
}

/** v1 (legacy, flat object) → v2 wrapper. Future migrations go here. */
export function migrateSave(raw: unknown): { version: number; state: unknown } {
  if (isObj(raw) && typeof raw.version === 'number' && 'state' in raw) {
    return { version: raw.version, state: raw.state };
  }
  // Legacy saves stored the state directly.
  return { version: 1, state: raw };
}

export interface LoadResult {
  state: GameState;
  found: boolean;
  migratedFrom?: number;
  error?: string;
}

export function loadGame(username: string | null | undefined, legacyAccountState?: unknown): LoadResult {
  try {
    const rawText = localStorage.getItem(getSaveKey(username));
    let raw: unknown = null;
    if (rawText) {
      raw = JSON.parse(rawText);
    } else if (legacyAccountState) {
      raw = legacyAccountState;
    }
    if (!raw) {
      return { state: { ...createDefaultGameState(), currentUserAccount: username ?? null }, found: false };
    }
    const { version, state } = migrateSave(raw);
    // v1 quirk kept from the original loader: an old developer default gave every
    // board to new players with 250 $; such saves are brought back to the starter board.
    if (version === 1 && isObj(state) && Array.isArray(state.ownedHoverboardIds) && state.ownedHoverboardIds.length >= 12 && num(state.money, 0) <= 250) {
      state.ownedHoverboardIds = [0];
      state.equippedHoverboardId = 0;
    }
    const sanitized = sanitizeGameState(state);
    sanitized.currentUserAccount = username ?? null;
    return { state: sanitized, found: true, migratedFrom: version < SAVE_VERSION ? version : undefined };
  } catch (e) {
    // Corrupted save: keep a backup copy and start from defaults instead of crashing.
    try {
      const rawText = localStorage.getItem(getSaveKey(username));
      if (rawText) localStorage.setItem(`${getSaveKey(username)}_CORRUPTED_BACKUP`, rawText);
    } catch {
      // ignore
    }
    return {
      state: { ...createDefaultGameState(), currentUserAccount: username ?? null },
      found: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** What is written for a game. */
export const savePayload = (s: GameState) => ({ version: SAVE_VERSION, savedAt: Date.now(), state: { ...extractPersisted(s), lastActiveTimestamp: Date.now() } });

export function saveGame(s: GameState): boolean {
  try {
    localStorage.setItem(getSaveKey(s.currentUserAccount), JSON.stringify(savePayload(s)));
    return true;
  } catch {
    return false;
  }
}

export function deleteSave(username: string | null | undefined): void {
  try {
    localStorage.removeItem(getSaveKey(username));
  } catch {
    // ignore
  }
}

export function hasSave(username: string | null | undefined): boolean {
  try {
    return localStorage.getItem(getSaveKey(username)) !== null;
  } catch {
    return false;
  }
}
