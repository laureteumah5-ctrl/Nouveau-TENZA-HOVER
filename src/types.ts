export interface AccessoryModel {
  id: number;
  name: string;
  price: number;
  category: 'helmet' | 'goggles' | 'backpack' | 'stabilizer';
  description: string;
  statBonus: string;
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

export type WeatherType = 'clear' | 'rain' | 'fog';

export interface HoverboardCustomization {
  customLedColor: string | null; // e.g. '#06b6d4', '#ec4899', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444' or null (default)
  decalPattern: 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d';
  thrusterGlow: 'standard' | 'hyper_plasma' | 'overdrive_vortex' | 'antimatter_gold' | 'cosmic_tachyon';
  headlightLevel?: number; // 1 to 5 (increases headlight range & intensity)
  headlightColor?: string; // e.g. '#ffffff', '#06b6d4', '#facc15', '#ec4899', '#a855f7', '#10b981', '#ef4444'
}

export interface UpgradesOwned {
  reinforcedChassis?: boolean; // -50% fall damage
  gyroAntiFall?: boolean;       // balance loss limit 25 instead of 15
  expressRepairKit?: boolean;   // repair cost $500 instead of $1000
  overdriveBoost?: boolean;     // double click wheel overdrive boost
}

export interface UpgradeModel {
  id: keyof UpgradesOwned;
  name: string;
  price: number;
  description: string;
  iconName: string;
}

export const UPGRADE_MODELS: UpgradeModel[] = [
  {
    id: 'reinforcedChassis',
    name: 'Châssis Renforcé Titanium',
    price: 300,
    description: 'Structure renforcée réduisant la perte de vie de l\'hoverboard de 50% lors des chutes et impacts.',
    iconName: 'Shield',
  },
  {
    id: 'gyroAntiFall',
    name: 'Stabilisateur Gyro Anti-Décrochage',
    price: 450,
    description: 'Augmente la tolérance d\'équilibre à 25 pertes d\'équilibre (au lieu de 15) avant le démontage automatique.',
    iconName: 'Cpu',
  },
  {
    id: 'expressRepairKit',
    name: 'Nano-Kit Réparation Atelier',
    price: 500,
    description: 'Réduit définitivement le coût de réparation globale de 1000$ à 500$ à la station-service.',
    iconName: 'Wrench',
  },
  {
    id: 'overdriveBoost',
    name: 'Suralimentation Double-Molette',
    price: 350,
    description: 'Le double clic sur la molette déclenche une suralimentation instantanée de la vitesse maximale.',
    iconName: 'Zap',
  },
];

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
  status: 'renewed' | 'initial' | 'failed' | 'cancelled';
  details?: string;
  accountName?: string;
  baseAmount?: number;
  taxAmount?: number;
  periodHours?: number;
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
  isCruiseControlOn?: boolean;
  cruiseSpeedKmh?: number;
  isPreciseThrottleMode?: boolean;
  isCinematicView?: boolean;
  showTutorialModal: boolean;
  tutorialStep: number; // 0 to 4
  collectiblesFound: number;
  totalCollectibles: number;
  pinnedWaypoint?: { x: number; z: number; name?: string } | null;
  isOverdriveActive?: boolean;
  overdriveEnergy?: number; // 0 to 100 (%)
  claimedChallengeIds?: string[];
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
  isNearServiceStation?: boolean;
  currentStationId?: string;
  isGyroEnabled?: boolean;
  gyroDisabledTimestamp?: number;
  lastBoundaryHitTimestamp?: number;
  balanceLossCount?: number;
  boardHealth?: number; // 0 to 100 (%)
  hoverboardHealths?: Record<number, number>;
  upgrades?: UpgradesOwned;
  isAutopilotOn?: boolean;
  // Hoverboard Insurance Subscriptions
  subscriptionTier?: 'basic' | 'confort' | 'elite' | null;
  subscriptionNextPaymentDay?: number;
  subscriptionLastPaymentDay?: number;
  subscriptionNotifiedDay?: number;
  subscriptionPlayTimeMinutes?: number;
  subscriptionNextPaymentTimeMin?: number;
  subscriptionNotifiedTimeMin?: number;
  subscriptionPaymentHistory?: SubscriptionPaymentRecord[];
  subscriptionDeactivated?: boolean;
  lastActiveTimestamp?: number;
  currentInGameDay?: number;
  showInsuranceModal?: boolean;
  subscriptionNoticeToast?: string | null;
  autopilotLane?: 'left' | 'right';
  highwayLane?: 'left' | 'center' | 'right';
  physicsMode?: 'realistic' | 'highway_sport' | 'invincible';
  autopilotModules?: Record<number, 'basic' | 'advanced' | 'pro'>;
  autopilotWarningSec?: number;
  autopilotStatusMsg?: string;
  autopilotRoute?: Array<{ x: number; z: number }>;
  autopilotRouteIndex?: number;
  autopilotQueuedTurn?: 'left' | 'right' | null;
  autopilotHighwayLaneX?: number;
  autopilotHighwayExitQueued?: boolean;
  autopilotNextRampInfo?: { name: string; dist: number; rampIndex: number } | null;
  autopilotSafetyDistance?: number;
  language?: 'fr' | 'en' | 'es' | 'de' | 'ja';
  currentUserAccount?: string | null;
  showLoginModal?: boolean;
  showDataOptimizerModal?: boolean;
  isPaused?: boolean;
  performanceMode?: 'light' | 'standard';
  maxNpcTraffic?: number;
  lastWorldPosition?: { x: number; y: number; z: number };
  isTeleporting?: boolean;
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

export function generateRandomChallenges(): Challenge[] {
  const templates = [
    { idPrefix: 'dyn_speed_', title: 'Pic de Vitesse', desc: 'Atteindre {val} km/h', unit: 'km/h', getVal: () => 60 + Math.floor(Math.random() * 80) },
    { idPrefix: 'dyn_distance_', title: 'Explorateur', desc: 'Parcourir {val} km aujourd\'hui', unit: 'km', getVal: () => 1 + Math.floor(Math.random() * 8) },
    { idPrefix: 'dyn_collect_', title: 'Chasseur de Trésors', desc: 'Collecter {val} orbes', unit: 'orbes', getVal: () => 2 + Math.floor(Math.random() * 8) },
  ];

  const challenges: Challenge[] = [];
  for (let i = 0; i < 5; i++) {
    const t = templates[Math.floor(Math.random() * templates.length)];
    const val = t.getVal();
    challenges.push({
      id: `${t.idPrefix}${Date.now()}_${i}`,
      title: t.title,
      description: t.desc.replace('{val}', val.toString()),
      targetValue: val,
      currentValue: 0,
      unit: t.unit,
      rewardMoney: 50 + val * (t.idPrefix === 'dyn_distance_' ? 20 : t.idPrefix === 'dyn_collect_' ? 30 : 1),
      completed: false,
      claimed: false
    });
  }
  return challenges;
}

export const HOVERBOARD_MODELS: HoverboardModel[] = [
  {
    id: 0,
    name: "Tenza Début",
    price: 0,
    maxSpeedKmh: 10,
    autonomyKm: 30,
    ledColor: "#ffffff",
    floatingHeightCm: 5,
    weightKg: 10,
    badge: "DEBUTANT",
    imageTagline: "Hoverboard de Base avec Bandeau LED Blanc Intégral",
    description: "Modèle de départ fiable et équilibré avec bandeau LED blanc 360°, plateau carbone anti-dérapant et stabilisateur gyroscopique.",
    accTier: "none",
    headlightRangeM: 10,
    technologySpec: "Lévitation Magnétique Mono-Phase v1.0"
  },
  {
    id: 1,
    name: "Tenza Rolars",
    price: 100,
    maxSpeedKmh: 15,
    autonomyKm: 45,
    ledColor: "#3b82f6",
    floatingHeightCm: 8,
    weightKg: 8.5,
    badge: "PREMIUM V1",
    imageTagline: "Néons Bleus Cyberpunk & Roues Lumineuses Tron",
    description: "Conception urbaine haut de gamme avec double anneau lumineux bleu sur roues et châssis noir mat à affichage digital TENZA.",
    accTier: "none",
    headlightRangeM: 15,
    technologySpec: "Lévitation Tron Neon Cybernetic"
  },
  {
    id: 2,
    name: "Tenza Roulons 2",
    price: 200,
    maxSpeedKmh: 20,
    autonomyKm: 48,
    ledColor: "#a855f7",
    floatingHeightCm: 10,
    weightKg: 7.0,
    badge: "HOVER THRUSTER",
    imageTagline: "Lévitation Pur Violet avec Double Tuyère Énergétique",
    description: "Suspension magnétique lévitante à 10cm du sol, tuyères violettes réactives à la pluie et châssis ultra-léger de 7 kg.",
    accTier: "basic",
    headlightRangeM: 20,
    technologySpec: "Propulsion Dual Thruster & Suspension Ionique"
  },
  {
    id: 3,
    name: "Tenza Roulis 5",
    price: 300,
    maxSpeedKmh: 45,
    autonomyKm: 202,
    ledColor: "#06b6d4",
    floatingHeightCm: 15,
    weightKg: 5.5,
    animatedLed: true,
    badge: "BOLIDE ULTIME",
    imageTagline: "Double Tuyères Toriques Cyan & Écran HUD Télémétrie",
    description: "Le chef-d'œuvre TENZA. Anneaux propulseurs cyan haute puissance, écran HUD de télémétrie en temps réel et accélération foudroyante de 45 km/h.",
    accTier: "basic",
    headlightRangeM: 25,
    technologySpec: "Tuyères Toriques Cyan & Radar Laser Ultrason"
  },
  {
    id: 4,
    name: "Tenza Apex World Cup",
    price: 500,
    maxSpeedKmh: 65,
    autonomyKm: 292,
    ledColor: "#f59e0b",
    floatingHeightCm: 18,
    weightKg: 4.8,
    animatedLed: true,
    badge: "WORLD CUP 2026",
    imageTagline: "Édition Championnat du Monde 2026 - Propulsion Dorée & Châssis Or",
    description: "Édition spéciale Coupe du Monde 2026. Lévitation dorée hyper-stable à 18cm, réacteurs ambrés et vitesse de pointe phénoménale de 65 km/h.",
    accTier: "basic",
    headlightRangeM: 30,
    technologySpec: "Aéro-Stabilisation Or & Radar Optique ACC"
  },
  {
    id: 5,
    name: "Tenza Quantum Zero",
    price: 750,
    maxSpeedKmh: 85,
    autonomyKm: 382,
    ledColor: "#ec4899",
    floatingHeightCm: 25,
    weightKg: 3.5,
    animatedLed: true,
    badge: "HYPERION PLASMA",
    imageTagline: "Châssis à Matière Noire & Plasma Réactif Multicolore",
    description: "Prototype expérimental à propulsion plasma rose-magenta. Flottement suprême de 25cm au-dessus du sol et pointe vertigineuse à 85 km/h !",
    accTier: "basic",
    headlightRangeM: 35,
    technologySpec: "Noyau Plasma Rose-Magenta & Anti-Collision Laser"
  },
  {
    id: 6,
    name: "Tenza Chronos Superluminal",
    price: 1250,
    maxSpeedKmh: 110,
    autonomyKm: 495,
    ledColor: "#10b981",
    floatingHeightCm: 30,
    weightKg: 2.8,
    animatedLed: true,
    badge: "CHRONO HYPERCAR",
    imageTagline: "Réacteurs Chronos & Anti-Gravité Supraconductrice 110 km/h",
    description: "Un monstre d'ingénierie lévitant à 30cm du sol. Réacteurs à supraconducteurs stabilisés permettant de franchir les 110 km/h en un clin d'œil !",
    accTier: "advanced",
    headlightRangeM: 40,
    technologySpec: "Supraconducteur Chronos & Radar LiDAR Haute Fréquence"
  },
  {
    id: 7,
    name: "Tenza Celestial Apex Overlord",
    price: 2500,
    maxSpeedKmh: 140,
    autonomyKm: 630,
    ledColor: "#eab308",
    floatingHeightCm: 35,
    weightKg: 2.0,
    animatedLed: true,
    badge: "LÉGENDE SUPRÊME",
    imageTagline: "Coque Titane-Vibranium & Double Réacteur Antimatière Doré",
    description: "Le sommet absolu du luxe et de la puissance. Double tuyère à confinement magnétique, coque dorée luminescente et autonomie colossale de 160 km à 140 km/h !",
    accTier: "advanced",
    headlightRangeM: 45,
    technologySpec: "Confinement Antimatière Doré & Dual Radar Predictive"
  },
  {
    id: 8,
    name: "Tenza Nebula Singularity X",
    price: 5000,
    maxSpeedKmh: 180,
    autonomyKm: 810,
    ledColor: "#8b5cf6",
    floatingHeightCm: 40,
    weightKg: 1.5,
    animatedLed: true,
    badge: "MYTHIQUE GOD-TIER",
    imageTagline: "Moteur à Trous de Ver Millimétriques & Lévitation Cosmique 180 km/h",
    description: "L'Hoverboard ultime de classe Singularité. Lévite à 40cm dans un silence cosmique absolu, pulvérisant tous les records à 180 km/h !",
    accTier: "advanced",
    headlightRangeM: 50,
    technologySpec: "Moteur Gravitationnel Singularité & ACC Photonique"
  },
  {
    id: 9,
    name: "Tenza Cyber Phantom 4D",
    price: 7500,
    maxSpeedKmh: 210,
    autonomyKm: 945,
    ledColor: "#00f0ff",
    floatingHeightCm: 45,
    weightKg: 1.2,
    animatedLed: true,
    badge: "STEALTH 4D",
    imageTagline: "Lévitation Holographique Cyan Néon & Camouflage Optique",
    description: "Hoverboard de reconnaissance fantôme à lévitation 45cm. Tuyères à distorsion holographique propulsant à 210 km/h en furtivité totale !",
    accTier: "advanced",
    headlightRangeM: 55,
    technologySpec: "Distorsion Holographique 4D & Scan Topographique 360°"
  },
  {
    id: 10,
    name: "Tenza Solar Flare Ultra",
    price: 10000,
    maxSpeedKmh: 240,
    autonomyKm: 1080,
    ledColor: "#ff4500",
    floatingHeightCm: 50,
    weightKg: 1.0,
    animatedLed: true,
    badge: "SOLAR PLASMA",
    imageTagline: "Noyau Solaire Miniature & Réacteurs à Fusion Plasma Flamboyant",
    description: "Génère un champ de fusion solaire ultra-stable. Accélération prodigieuse atteignant 240 km/h avec trainée de feu d'artifice plasma !",
    accTier: "advanced",
    headlightRangeM: 60,
    technologySpec: "Fusion Solaire Plasma & ACC Sub-Quantique Pro"
  },
  {
    id: 11,
    name: "Tenza Titan Godmode Genesis",
    price: 15000,
    maxSpeedKmh: 280,
    autonomyKm: 1260,
    ledColor: "#ffffff",
    floatingHeightCm: 55,
    weightKg: 0.5,
    animatedLed: true,
    badge: "GODMODE GENESIS",
    imageTagline: "Coque Diamant Crystal Pur & Propulsion Antimatière Infinie",
    description: "La perfection suprême de l'ingénierie lévitante. Vitesse supersonique de 280 km/h, lévitation spectaculaire à 55cm du sol et autonomie quasi-illimitée !",
    accTier: "advanced",
    headlightRangeM: 70,
    technologySpec: "Propulsion Divinement Antimatière & Autopilot IA Omnisciente"
  },
  {
    id: 12,
    name: "Tenza Ultimate Godmode Infinity",
    price: 50000,
    maxSpeedKmh: 350,
    autonomyKm: 9999,
    ledColor: "#00ffff",
    floatingHeightCm: 80,
    weightKg: 0.1,
    animatedLed: true,
    badge: "HOVERBOARD ULTIME",
    imageTagline: "L'Hoverboard Ultime Indestructible • Autopilot Pro • Vitesse Supersonique 350 km/h",
    description: "L'hoverboard suprême et ultime du futur. Totalement indestructible, équipé d'origine de l'Autopilot Pro et des meilleures améliorations. Vol majestueux à 80 cm, vitesse vertigineuse de 350 km/h et taxe de revente nulle (remboursement intégral des améliorations plus bonus de distance).",
    accTier: "advanced",
    headlightRangeM: 100,
    technologySpec: "Singularité Quantique, Anti-Gravité Divine & Autopilot Omniscient",
    isIndestructible: true,
    isUltimate: true,
    jumpHeightMultiplier: 3.5
  },
  {
    id: 13,
    name: "Tenza Apex Hyperion 100K",
    price: 100000,
    maxSpeedKmh: 500,
    autonomyKm: 100000,
    ledColor: "#ff00ff",
    floatingHeightCm: 90,
    weightKg: 0.05,
    animatedLed: true,
    badge: "100K SURPUISSANT",
    imageTagline: "Vitesse Hyper-Sonnique 500 KM/H • Autonomie 100.000 KM • Sans Assurance • Indestructible",
    description: "Le bolide surpuissant ultime à 100.000$. Vitesse supersonique de 500 km/h de série sans aucune amélioration requise, autonomie colossale de 100.000 km, 100% indestructible et exempté de toute assurance avec l'Autopilot Pro Surpuissant intégré.",
    accTier: "advanced",
    headlightRangeM: 150,
    technologySpec: "Moteur Hyperion Tachyon 500, Anti-Gravité Apex & Autopilot Pro Surpuissant",
    isIndestructible: true,
    isUltimate: true,
    noInsuranceRequired: true,
    jumpHeightMultiplier: 4.5
  }
];

export const ACCESSORY_MODELS: AccessoryModel[] = [
  {
    id: 0,
    name: "Casque Cyberpunk TENZA",
    price: 120,
    category: "helmet",
    description: "Casque reinforced en fibre de carbone avec visière HUD interactive.",
    statBonus: "Améliore l'efficience batterie de +15%"
  },
  {
    id: 1,
    name: "Lunettes Hydro-Goggles",
    price: 180,
    category: "goggles",
    description: "Verres polarisés haute fréquence. Réduit la réfraction sous la pluie.",
    statBonus: "Virages gyroscopiques +25% plus réactifs"
  },
  {
    id: 2,
    name: "Sac à Dos World Cup 2026",
    price: 220,
    category: "backpack",
    description: "Sac à dos à batterie additionnelle intégré aux couleurs du tournoi.",
    statBonus: "Accélère la vitesse de recharge en station de +30%"
  },
  {
    id: 3,
    name: "Ailerons Stabilisateurs Quantum",
    price: 350,
    category: "stabilizer",
    description: "Micro-ailerons à champ magnétique latéral prévenant la perte d'équilibre.",
    statBonus: "Champ anti-chute prévenant les déséquilibres"
  },
  {
    id: 4,
    name: "Combinaison Wing-Suit Pro",
    price: 600,
    category: "stabilizer",
    description: "Micro-propulseurs dorsaux stabilisateurs. Vitesse de pointe augmentée de +15%.",
    statBonus: "Vitesse de pointe boostée de +15%"
  },
  {
    id: 5,
    name: "Casque Holographique Apex 8K",
    price: 950,
    category: "helmet",
    description: "Interface cérébrale directe & bouclier anti-choc ionique. Réduit la consommation de batterie de 35%.",
    statBonus: "Consommation batterie réduite de -35%"
  },
  {
    id: 6,
    name: "Générateur de Bouclier Quantique",
    price: 1800,
    category: "goggles",
    description: "Champ de force d'inviolabilité totale. Prévent 100% des chutes et déséquilibres à haute vitesse !",
    statBonus: "Inviolabilité totale aux chutes"
  }
];

export const CHARGER_MODELS: ChargerModel[] = [
  {
    id: 0,
    name: "Chargeur Standard",
    price: 0,
    chargeTimeMinutes: 5,
    description: "Borne de recharge basique. Temps de charge : 5 minutes."
  },
  {
    id: 1,
    name: "Petit Chargeur",
    price: 80,
    chargeTimeMinutes: 4,
    description: "Améliore la vitesse de charge à 4 minutes."
  },
  {
    id: 2,
    name: "Chargeur Rapide",
    price: 150,
    chargeTimeMinutes: 3,
    description: "Recharge votre hoverboard en seulement 3 minutes."
  },
  {
    id: 3,
    name: "Chargeur Ultra",
    price: 250,
    chargeTimeMinutes: 2,
    description: "Technologie haute pression. Recharge en 2 minutes."
  },
  {
    id: 4,
    name: "Chargeur Tenza Pro",
    price: 400,
    chargeTimeMinutes: 1,
    description: "Borne suprême TENZA. Recharge intégrale en 1 minute !"
  },
  {
    id: 5,
    name: "Super-Chargeur Quantique Flash",
    price: 800,
    chargeTimeMinutes: 0.5,
    description: "Système de transfert ionique direct. Recharge intégrale en seulement 30 secondes !"
  },
  {
    id: 6,
    name: "Borne Instantanée Antimatière",
    price: 1500,
    chargeTimeMinutes: 0.15,
    description: "Technologie d'injection instantanée. Recharge à 100% en à peine 9 secondes !"
  }
];

export const INITIAL_CHALLENGES: Challenge[] = [
  {
    id: 'speed_40',
    title: 'Pointeur de Vitesse',
    description: 'Atteindre une vitesse instantanée de 20 km/h',
    targetValue: 20,
    currentValue: 0,
    unit: 'km/h',
    rewardMoney: 100,
    completed: false,
    claimed: false
  },
  {
    id: 'distance_5',
    title: 'Pilote Assidu',
    description: 'Parcourir 5.0 km au total dans la ville',
    targetValue: 5,
    currentValue: 0,
    unit: 'km',
    rewardMoney: 150,
    completed: false,
    claimed: false
  },
  {
    id: 'no_fall_2',
    title: 'Équilibre Parfait',
    description: 'Parcourir 2.0 km d\'affilée sans aucune chute',
    targetValue: 2,
    currentValue: 0,
    unit: 'km',
    rewardMoney: 200,
    completed: false,
    claimed: false
  },
  {
    id: 'collect_5',
    title: 'Chasseur de Batteries',
    description: 'Trouver 5 batteries énergétiques cachées dans la ville',
    targetValue: 5,
    currentValue: 0,
    unit: 'batteries',
    rewardMoney: 250,
    completed: false,
    claimed: false
  },
  {
    id: 'overdrive_boost',
    title: 'Postcombustion Overdrive',
    description: 'Activer le mode Overdrive [MAJ / SHIFT] pour franchir les limites de vitesse',
    targetValue: 1,
    currentValue: 0,
    unit: 'activation',
    rewardMoney: 300,
    completed: false,
    claimed: false
  },
  {
    id: 'speed_100',
    title: 'Mur du Son Street',
    description: 'Atteindre une vitesse phénoménale de 80 km/h',
    targetValue: 80,
    currentValue: 0,
    unit: 'km/h',
    rewardMoney: 500,
    completed: false,
    claimed: false
  }
];


