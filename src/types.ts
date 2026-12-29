export interface AccessoryModel {
  id: number;
  name: string;
  price: number;
  category: 'helmet' | 'goggles' | 'backpack' | 'stabilizer' | 'phone' | 'visor' | 'gloves';
  description: string;
  statBonus: string;
  /** Shown as a badge in the shop (the visors come in three). */
  rarity?: 'commun' | 'rare' | 'legendaire';
}

export interface HoverboardModel {
  id: number;
  name: string;
  price: number;
  maxSpeedKmh: number; // 10, 15, 20, 45, 65, 85
  autonomyKm: number;  // 10, 20, 30, 50, 65, 85
  ledColor: string;    // hex or css color
  description: string;
  floatingHeightCm?: number;
  weightKg?: number;
  badge?: string;
  animatedLed?: boolean;
  imageTagline?: string;
  accTier?: 'none' | 'basic' | 'advanced';
  headlightRangeM?: number;
  technologySpec?: string;
  isIndestructible?: boolean;
  isUltimate?: boolean;
  noInsuranceRequired?: boolean;
  jumpHeightMultiplier?: number;
  rarity?: 'commun' | 'peu_commun' | 'rare' | 'epique' | 'legendaire' | 'mythique' | 'ultime';
  /** 1-10, used by the physics for thrust. */
  accelerationLevel?: number;
  /** 1-10, used by the physics for steering / grip. */
  handlingLevel?: number;
  /** Shop line: 'x' = Hoverboard-X (its own tab), otherwise the classic TENZA boards. */
  category?: 'x';
  /** On wheels (self-balancing, the RIDE-X): it rides on the ground (no levitation), wheel size in inches. */
  wheelInches?: number;
}

export interface ChargerModel {
  id: number;
  name: string;
  price: number;
  chargeTimeMinutes: number; // 5, 4, 3, 2, 1
  description: string;
}

export interface Challenge {
  id: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  rewardMoney: number;
  completed: boolean;
  claimed: boolean;
}

/** 'freezing': freezing rain, that turns to ice on whatever it touches (systems/Climate.ts). */
export type WeatherType = 'clear' | 'rain' | 'fog' | 'snow' | 'blizzard' | 'freezing';

export type QualityMode = 'mobile' | 'light' | 'standard' | 'high' | 'ultra';

export interface GameSettings {
  masterVolume: number; // 0..1
  sfxVolume: number; // 0..1
  cameraSensitivity: number; // 0.2..3
  invertY: boolean;
  maxPedestrians: number;
  showControlsHint: boolean;
  dynamicWeather: boolean;
  showFps: boolean;
  /** Click on the 3D view captures the mouse for free camera look. */
  mouseLook: boolean;
  /** Mouse drives the game (camera, foot clicks, wheel throttle). Off = the
   *  cursor only operates the interface. Toggled with the ; key. */
  mouseControls: boolean;
  /** Traffic horns (cars honk when a stopped rider blocks their lane). */
  carHorns: boolean;
  /** The police siren of the cars driving near the rider (on unless turned off). */
  carSirens?: boolean;
  /** The police and the speed radars (unset: on). */
  police?: boolean;
  /** The short film when a big chase begins (unset: on). */
  policeFilms?: boolean;
  /** The player agreed to send anonymous seconds of riding for TENZA PILOT's trainings (unset: no). */
  pilotData?: boolean;
  /** The panel "what the AI sees" of TENZA PILOT, open (unset: closed). */
  pilotView?: boolean;
  /** The anime speed effect: lines, steps, sounds (unset: on, unless the system asks for less motion). */
  speedFx?: boolean;
  /** Currency the money is shown in (ISO 4217, utils/units: the game counts in US dollars). */
  currency?: string;
  /** Units shown: metric (km/h, km, m) or imperial (mph, mi, ft). */
  unitSystem?: 'metric' | 'imperial';
  /** Background of a button under the cursor. */
  hoverColor?: HoverColor;
  /** Touch controls: on a touch device (auto), always, or never. */
  touchControls?: 'auto' | 'on' | 'off';
  /** Steering by touch: drag the left half, or tilt the device. */
  touchSteering?: 'swipe' | 'tilt';
  /** Touch: the throttle opens by itself while riding (like Asphalt). */
  touchAutoAccel?: boolean;
  /** Touch steering / look sensitivity (0.5 … 2). */
  touchSensitivity?: number;
  /** Touch zones swapped (actions on the left). */
  touchLeftHanded?: boolean;
  /** Light vibrations (boost, jump, impacts). */
  touchHaptics?: boolean;
  /** The gestures tutorial was seen; games started with the ghost hints. */
  touchTutorialSeen?: boolean;
  touchHintRuns?: number;
  /** The player picked the graphics quality themselves (no automatic mobile choice). */
  qualityChosen?: boolean;
  /** Laptop touchpad controls (no mouse, no keyboard): gestures of the touchpad. */
  touchpadControls?: boolean;
  /** Touchpad sensitivity (0.5 … 2). */
  touchpadSensitivity?: number;
  /** Two fingers pushed up give deltaY < 0 on this system (calibrated by the tutorial). */
  touchpadScrollUpAccelerates?: boolean;
  /** The virtual handlebar comes back to the centre when the finger rests. */
  touchpadSteerReturn?: boolean;
  /** Touchpad tutorial seen; games started with its ghost hints; the "touchpad detected" question answered. */
  touchpadTutorialSeen?: boolean;
  touchpadHintRuns?: number;
  touchpadPromptAnswered?: boolean;
  /** The former row of menu icons in the HUD instead of the single phone button. */
  classicHudButtons?: boolean;
  /** Alone (not online): the game pauses while the phone is open. */
  phonePausesSolo?: boolean;
  /** Look of the menus: the Christmas theme (snow, garland, tree), the classic one, or Christmas in season (auto: 20 Nov → 6 Jan). */
  menuTheme?: 'auto' | 'noel' | 'classic';
  /** The game's time (phone › Horloge): the day/night cycle, or the device's real time. */
  clockMode?: 'game' | 'live';
  /** Christmas decorations outside (lights, trees, snowmen): in season (auto), always or never. */
  outdoorXmas?: 'auto' | 'on' | 'off';
  /** The in-game phone: wallpapers, display, sounds, dock (see systems/Phone). */
  phone?: PhoneSettings;
}

/** Phone wallpaper: a preset, the colours of the equipped board, a plain colour, or an image kept on this device. */
export interface WallpaperChoice {
  kind: 'preset' | 'board' | 'color' | 'custom';
  /** Preset id (kind preset). */
  id?: string;
  /** #rrggbb (kind color). */
  color?: string;
}

export interface PhoneSettings {
  wallpaperHome: WallpaperChoice;
  wallpaperLock: WallpaperChoice;
  /** Wallpaper blur (px, 0 … 20) and darkening (%, 0 … 60) so the icons stay readable. */
  blur: number;
  dim: number;
  iconSize: 'small' | 'normal' | 'large';
  showNames: boolean;
  /** Half a second of lock screen when the phone comes out. */
  lockScreen: boolean;
  /** 24 h clock (null: as the language does it). */
  clock24h: boolean | null;
  /** Phone frame: TENZA turquoise aluminium (default), black, white, titanium, or the board's LED colour. */
  frame: 'tenza' | 'black' | 'white' | 'titanium' | 'board';
  notifSound: 'chime' | 'ping' | 'pop' | 'bell' | 'none';
  phoneVolume: number;
  vibrate: boolean;
  doNotDisturb: boolean;
  /** Favourite apps in the dock (4 at most), apps hidden from the home screen. */
  dock: string[];
  hiddenApps: string[];
  /** The rider holds the phone in the 3D world; in first person the head goes down to it. */
  showInHand: boolean;
  fpHeadDown: boolean;
}

export type HoverColor = 'dark' | 'light' | 'gold';

export interface HoverboardCustomization {
  customLedColor: string | null; // e.g. '#06b6d4', '#ec4899', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444' or null (default)
  /** ('supporter_neon': Supporter Pack skin, cosmetic only) */
  decalPattern: 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d' | 'supporter_neon';
  /** ('supporter_trail': Supporter Pack light trail, cosmetic only) */
  thrusterGlow: 'standard' | 'hyper_plasma' | 'overdrive_vortex' | 'antimatter_gold' | 'cosmic_tachyon' | 'supporter_trail';
  headlightLevel?: number; // 1 to 5 (increases headlight range & intensity)
  headlightColor?: string; // e.g. '#ffffff', '#06b6d4', '#facc15', '#ec4899', '#a855f7', '#10b981', '#ef4444'
  /** Horn of the board (data/horns id; the classic TENZA horn when unset). */
  horn?: string;
  /** The objects screwed on the board (data/boardGear: their code; none when unset). */
  gear?: string;
}

export interface SupporterState {
  active: boolean;
  /** When the pack was activated (ms), 0 if unknown. */
  since: number;
  /** Customisation credit left ($, usable only for customisation). */
  credit: number;
  /** The player chose to hide the SUPPORTER badge (shown by default). */
  hideBadge?: boolean;
}

export interface UpgradesOwned {
  reinforcedChassis?: boolean; // -50% fall damage
  gyroAntiFall?: boolean;       // balance tolerance +35%, loss limit 25 instead of 15
  expressRepairKit?: boolean;   // repair cost -50%
  overdriveBoost?: boolean;     // double click wheel / double shift = 3s overdrive burst
}

export interface UpgradeModel {
  id: keyof UpgradesOwned;
  name: string;
  price: number;
  description: string;
  iconName: string;
}



export interface PartsCondition {
  thruster: number;    // 0 to 100 (%)
  levitation: number;  // 0 to 100 (%)
  coupling: number;    // 0 to 100 (%)
}

export interface SubscriptionPaymentRecord {
  id: string;
  day: number;
  dateStr: string;
  planName: string;
  amount: number;
  /** gift: a period paid by another player (see systems/Gifts). */
  status: 'renewed' | 'initial' | 'failed' | 'cancelled' | 'gift';
  details?: string;
  accountName?: string;
  baseAmount?: number;
  taxAmount?: number;
  periodHours?: number;
}

/** One line of the account statement (systems/moneyLog). */
export type MoneyTxnKind = 'purchase' | 'sale' | 'income' | 'ride' | 'insurance' | 'loan' | 'gift' | 'code' | 'admin' | 'repair' | 'charge';
export interface MoneyTxn {
  id: string;
  /** Real date and time (ms). */
  at: number;
  /** The game's day number. */
  day: number;
  /** + received, − paid ($). */
  amount: number;
  /** The balance right after (NaN for an old insurance record). */
  balance: number;
  kind: MoneyTxnKind;
  label: string;
}

export interface InsuranceGift {
  tier: 'basic' | 'confort' | 'elite';
  /** Periods of 30 min of play still paid for. */
  periods: number;
  /** Who gave it (pseudo). */
  from: string;
}

export interface GiftLogEntry {
  at: number;
  /** in: received, out: given. */
  dir: 'in' | 'out';
  /** The other player (pseudo). */
  who: string;
  /** What (already worded). */
  what: string;
}

export interface GameState {
  money: number;
  totalOdometerKm: number;
  sessionDistanceKm: number;
  currentBatteryKm: number;
  equippedHoverboardId: number;
  equippedChargerId: number;
  equippedAccessoryIds: number[];
  ownedHoverboardIds: number[];
  ownedChargerIds: number[];
  ownedAccessoryIds: number[];
  unlockedCustomizations?: string[];
  boardUnlockedCustomizations?: Record<number, string[]>;
  boardCustomizationSpent?: Record<number, number>;
  customization: HoverboardCustomization;
  boardCustomizations?: Record<number, HoverboardCustomization>;
  drivingMode: 'eco' | 'standard' | 'sport';
  isMounted: boolean;
  isBoardPowered: boolean;
  isHeadlightOn?: boolean;
  isRagdoll: boolean;
  isCharging: boolean;
  chargingKwSpeed?: number; // 22, 150, or 350 kW
  chargingProgress: number; // 0 to 1
  timeOfDay: number; // 0.0 to 24.0 hours (starts at 8.0 = 8:00 AM)
  isDayNightAutoCycle: boolean;
  weather: WeatherType;
  /** Game hour ((day − 1) × 24 + hour) the blizzard began: it lasts a whole day (24 game hours). */
  blizzardSince?: number;
  playerSpeedKmh: number;
  playerPosition: { x: number; y: number; z: number };
  playerRotation: number; // in radians
  mouseState: {
    leftDown: boolean;
    rightDown: boolean;
    middleDown?: boolean;
    isOrbitingCamera?: boolean;
    wheelDelta: number;
  };
  footPressure: {
    left: number;  // 0 - 100%
    right: number; // 0 - 100%
  };
  gyroTilt: {
    pitch: number; // forward / back lean angle in degrees
    roll: number;  // left / right tilt angle in degrees
  };
  tutorialCompleted: boolean;
  throttlePercent: number; // 0 to 100 throttle lever mode
  /** Throttle held by a middle click (not saved). */
  throttleHeld?: boolean;
  isCruiseControlOn?: boolean;
  cruiseSpeedKmh?: number; // cruise control, and the autopilot's speed in town
  autopilotHighwayKmh?: number; // the autopilot's speed on the highway
  isPreciseThrottleMode?: boolean;
  /** Free camera (F8 / B): flies on its own, the hoverboard keys do nothing (not saved). */
  isFreeCam?: boolean;
  /** Mode tournage (F9): no interface at all, the cinematic camera's shots (F10). Not saved. */
  isFilmMode?: boolean;
  /** Free camera speed in m/s (wheel). */
  freeCamSpeed?: number;
  /** Camera at the rider's eyes (C); third person otherwise. */
  isFirstPersonView?: boolean;
  showTutorialModal: boolean;
  tutorialStep: number; // 0 to 4
  collectiblesFound: number;
  totalCollectibles: number;
  pinnedWaypoint?: { x: number; z: number; name?: string } | null;
  isOverdriveActive?: boolean;
  overdriveEnergy?: number; // 0 to 100 (%)
  claimedChallengeIds?: string[];
  /** The phone's own battery (%): 2 game days of use, charged only on the hoverboard. */
  phoneBattery?: number;
  /** The phone is put on the hoverboard (it charges there; taking it out = opening it). */
  phoneDocked?: boolean;
  /** The music player's settings and place (utils/hoverboardAudioPlayer › MusicSave). */
  music?: import('./utils/hoverboardAudioPlayer').MusicSave;
  /** The account statement: every money move, newest first (systems/moneyLog). */
  moneyLog?: MoneyTxn[];
  /** Reward codes already used (the phone's « Codes » app). */
  redeemedCodes?: string[];
  /** On foot: where the board was put down (kept: the game resumes so); null / absent: on it. */
  parkedBoard?: { x: number; z: number; heading: number } | null;
  /** The player's home in the Quartier des Cèdres (data/residentialLots id; the HoverHome app), or null. */
  ownedHome?: number | null;
  /** Boards set down in the world besides the equipped one (systems/BoardsOut; TENZA app › Remote). */
  boardsOut?: import('./systems/BoardsOut').BoardOut[];
  /** Bills put off (systems/Hospital): each grows by 12 % a game day until paid back. */
  debts?: import('./systems/Hospital').Debt[];
  /** The painted sky (data/skybox): automatic by the hour, one of the three, or the classic gradient. */
  skybox?: import('./data/skybox').SkyboxMode;
  /** The rider's health (%, systems/Hospital): falls hurt, the hospital cares. */
  playerHealth?: number;
  /** What the police remembers of the rider (systems/Wanted), or null. */
  wanted?: import('./systems/Wanted').WantedMemory | null;
  /** The TENZA identity card (systems/IdentityCard), made at the first load. */
  idCard?: import('./systems/IdentityCard').IdCard;
  /** A bill waiting for the player's answer: the hospital's (after a death), TENZA Assistance's (a burnt board). */
  pendingBill?: import('./systems/Hospital').PendingBill | null;
  /** The equipped board overheating (not saved): smoking, then on fire. */
  boardFire?: { boardId: number; stage: 'smoke' | 'fire' } | null;
  /** The rider died (not saved): down until the hospital's bill is answered. */
  isDead?: boolean;
  lastLoginDate?: string; // YYYY-MM-DD
  dailyOdometerStartKm?: number;
  odometerHistory?: Record<string, number>; // YYYY-MM-DD -> cumulative totalOdometerKm
  dailyCollectiblesStart?: number;
  dynamicChallenges?: Challenge[];
  physicsDebug?: {
    collisionBoundaryAlert: boolean;
    distanceToBoundary: number;
    impactForceG: number;
    fallStatus: 'STABLE' | 'RAGDOLL_IMPACT' | 'DISMOUNTED' | 'BOUNDARY_HIT' | 'BALANCING';
    autoFallOnCollision: boolean;
    nearObstacle: boolean;
    emergencyAutoEject?: boolean;
  };
  partsCondition?: PartsCondition;
  hoverboardConditions?: Record<number, PartsCondition>;
  hoverboardOdometers?: Record<number, number>;
  /** Snow and dirt on each board (0 … 1; systems/Grime.ts): it shows on the board, a wash takes it off. `ice`: of the freezing rain (systems/Climate.ts). */
  boardGrime?: Record<number, { snow: number; dirt: number; ice?: number }>;
  /** TENZA E-SKATE: stance, LED strips, remote switched on (data/eskate.ts). */
  eskate?: { stance: 'regular' | 'goofy'; ledsOn: boolean; remoteOn: boolean };
  /** TENZA NEW YEAR 2027: its Golden Fireworks already played (the first time it was equipped). */
  nyCelebrated?: boolean;
  /** TENZA NEW YEAR 2027 ordered ahead: what was paid (given back if cancelled); it comes on 31 December. */
  nyPreorder?: { paid: number } | null;
  /** TENZA NEW YEAR 2027: its cinematic POWER ON film already shown (the first time it was switched on). */
  nyIntroPlayed?: boolean;
  /** TENZA NOËL 2026: its Christmas motifs (Complets / Légers / Sans motifs). */
  noelMotifs?: 'full' | 'light' | 'none';
  /** How well the board holds the ground right now (1 dry … ~0.5 packed snow; not saved). */
  groundGrip?: number;
  /** Why the road is slippery: slush, or the water of hard rain (not saved). */
  groundSlick?: 'slush' | 'water' | 'ice' | null;
  isNearServiceStation?: boolean;
  currentStationId?: string;
  isGyroEnabled?: boolean;
  gyroDisabledTimestamp?: number;
  lastBoundaryHitTimestamp?: number;
  balanceLossCount?: number;
  boardHealth?: number; // 0 to 100 (%)
  hoverboardHealths?: Record<number, number>;
  /** Former upgrades shared by every board (old saves: moved to boardUpgrades). */
  upgrades?: UpgradesOwned;
  /** Workshop upgrades, bought for one board and kept by it. */
  boardUpgrades?: Record<number, UpgradesOwned>;
  /** The rider's looks (shop › Character) and the colours bought for it. */
  characterLook?: import('./data/character').CharacterLook;
  unlockedLooks?: string[];
  /** Supporter Pack (cosmetic only): confirmed by the server for the online account. */
  supporter?: SupporterState;
  isAutopilotOn?: boolean;
  /** Automatic lane keeping (J): the board steers itself to stay in its lane, the rider sets the speed. */
  isLaneKeepOn?: boolean;
  /** Regenerative braking (Q): braking and lifting off give energy back to the battery. */
  isRegenOn?: boolean;
  // Hoverboard Insurance Subscriptions
  subscriptionTier?: 'basic' | 'confort' | 'elite' | null;
  subscriptionNextPaymentDay?: number;
  subscriptionLastPaymentDay?: number;
  subscriptionNotifiedDay?: number;
  subscriptionPlayTimeMinutes?: number;
  subscriptionNextPaymentTimeMin?: number;
  subscriptionNotifiedTimeMin?: number;
  subscriptionPaymentHistory?: SubscriptionPaymentRecord[];
  /** Insurance given by other players, used before the rider pays anything: periods of 30 min of play (the first gift runs). */
  subscriptionGifts?: InsuranceGift[];
  /** The rider's own insurance to go back to once the gifted time is over (null: none, the insurance then ends). */
  subscriptionAfterGift?: 'basic' | 'confort' | 'elite' | null;
  /** Latest exchanges with other players, newest first. */
  giftLog?: GiftLogEntry[];
  /** Credit (see systems/Loans): the running loan, the limit, no borrowing until, history. */
  loan?: import('./systems/Loans').Loan | null;
  loanLimit?: number;
  loanBanUntilSec?: number;
  loanRepaidCount?: number;
  loanHistory?: import('./systems/Loans').LoanRecord[];
  subscriptionDeactivated?: boolean;
  lastActiveTimestamp?: number;
  currentInGameDay?: number;
  showInsuranceModal?: boolean;
  subscriptionNoticeToast?: string | null;
  autopilotLane?: 'left' | 'right';
  highwayLane?: 'left' | 'center' | 'right';
  /** Town lane driven by the autopilot (Z / X): hover lane on the left (two-way), car lanes, hover lane on the right. */
  autopilotCityLane?: 'hoverLeft' | 'inner' | 'outer' | 'hover';
  physicsMode?: 'realistic' | 'highway_sport' | 'invincible';
  autopilotModules?: Record<number, 'basic' | 'advanced' | 'pro'>;
  autopilotWarningSec?: number;
  autopilotStatusMsg?: string;
  autopilotRoute?: Array<{ x: number; z: number }>;
  autopilotRouteIndex?: number;
  autopilotQueuedTurn?: 'left' | 'right' | null;
  /** "Balade automatique" asked for (Pro, no waypoint): the autopilot picks its own turns. Off: straight on, turns only on request. */
  autopilotRoam?: boolean;
  autopilotHighwayLaneX?: number;
  autopilotHighwayExitQueued?: boolean;
  /** "Take the highway" asked in town (U): the autopilot goes by the quickest ramp. */
  autopilotHighwayEntryQueued?: boolean;
  autopilotNextRampInfo?: { name: string; dist: number; rampIndex: number } | null;
  autopilotSafetyDistance?: number;
  /** TENZA PILOT (the trained model) at the controls of the autopilot: asked for; works with the Elite Ultra insurance only. */
  tenzaPilot?: boolean;
  /** … and only at times ("Auto" mode): the usual autopilot drives the rest. */
  tenzaPilotAuto?: boolean;
  /** "Auto" mode by the length of the trip (the AI under 20 km); by the road when absent (the AI on the highway). */
  tenzaPilotAutoBy?: 'trip';
  language?: 'fr' | 'en' | 'es' | 'de' | 'ja';
  currentUserAccount?: string | null;
  showLoginModal?: boolean;
  showDataOptimizerModal?: boolean;
  isPaused?: boolean;
  performanceMode?: QualityMode;
  maxNpcTraffic?: number;
  lastWorldPosition?: { x: number; y: number; z: number };
  isTeleporting?: boolean;

  // --- Added by the rebuild ---
  /** Battery (km) stored per board, so switching boards is not a free recharge. */
  hoverboardBatteries?: Record<number, number>;
  settings?: GameSettings;
  /** Id of the station the charge session is running at. */
  chargingStationId?: string | null;
  // Daily counters (challenges)
  dailyMaxSpeedKmh?: number;
  dailyBestNoFallKm?: number;
  distanceSinceFallKm?: number;
  dailyOverdriveCount?: number;
  // Lifetime statistics
  totalPlayTimeSec?: number;
  maxSpeedKmhRecord?: number;
  totalChallengesCompleted?: number;
  totalFalls?: number;
  totalCollisions?: number;
  totalMoneyEarned?: number;
  /** Live balance (-1..1), runtime only. */
  balance?: number;
  /** Rider is walking next to the board (dismounted) or riding. Runtime only. */
  nearbyInteraction?: { kind: 'station' | 'npc' | 'board' | 'store' | 'wash' | 'nyStand' | 'home' | 'hospital' | 'police' | 'metro' | 'ice' | 'airport'; id?: string; label: string } | null;
  /** A test ride on a TENZA Store's track (never saved). */
  testDrive?: TestDrive | null;
  /** Play time (s) from which each board can be tried again (never saved). */
  testDriveCooldowns?: Record<number, number>;
  activeNpcDialogId?: string | null;
  /** Transient notification queue for the HUD. */
  notifications?: GameNotification[];
  /** Latest rides (30 at most, newest first) and repairs (20 at most, newest first). */
  tripLog?: Trip[];
  maintenanceLog?: MaintenanceEntry[];
}

/** A ride, from getting on the board to getting off (TENZA app › Trips). */
export interface Trip {
  /** Start (ms since 1970) and length (s). */
  at: number;
  durationSec: number;
  boardId: number;
  distanceKm: number;
  avgKmh: number;
  maxKmh: number;
  /** Battery used (km of range) and money earned during the ride. */
  energyKm: number;
  earned: number;
  /** Simplified trace (≤ 60 points, metres, rounded). */
  path: [number, number][];
}

/** A repair at a service station (TENZA app › Workshop › Maintenance). */
export interface MaintenanceEntry {
  at: number;
  boardId: number;
  what: 'thruster' | 'levitation' | 'coupling' | 'all' | 'full';
  cost: number;
}

export interface GameNotification {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'danger';
  createdAt: number;
}

export interface UserSession {
  id: string;
  device: string;
  browser: string;
  ip: string;
  lastActive: string;
  isCurrent?: boolean;
}

export interface SecurityLog {
  id: string;
  action: string;
  timestamp: string;
  ip: string;
}

export interface UserAccount {
  username: string;
  email?: string;
  password?: string;
  passwordHash?: string;
  createdAt?: string | number;
  lastLoginAt?: string | number;
  rememberMe?: boolean;
  avatarUrl?: string;
  country?: string;
  birthDate?: string;
  language?: string;
  timezone?: string;
  twoFactorEnabled?: boolean;
  sessions?: UserSession[];
  securityLogs?: SecurityLog[];
  gameState?: Partial<GameState>;
  savedGameState?: Partial<GameState>;
}

// Data catalogues live in src/data/*; re-exported here so existing imports keep working.
export { HOVERBOARD_MODELS } from './data/hoverboards';
export { ACCESSORY_MODELS } from './data/accessories';
export { CHARGER_MODELS } from './data/chargers';
export { UPGRADE_MODELS } from './data/upgrades';
export { INITIAL_CHALLENGES, generateRandomChallenges } from './data/challenges';

/** What a test ride gives back when it ends: the rider's own board as it was. */
export interface TestDriveSnapshot {
  equippedHoverboardId: number;
  currentBatteryKm: number;
  chargingProgress?: number;
  boardHealth?: number;
  partsCondition?: PartsCondition;
  customization?: HoverboardCustomization;
  isBoardPowered?: boolean;
}

/** A test ride on a TENZA Store's track: the board tried, the store, when it ends (play time, s). */
export interface TestDrive {
  boardId: number;
  storeId: string;
  startedAtSec: number;
  endsAtSec: number;
  saved: TestDriveSnapshot;
}
