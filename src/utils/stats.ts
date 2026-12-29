// Effective hoverboard statistics and gameplay modifiers.
//
// Rebuild note: in the original project cosmetic patterns and thruster glows
// added flat bonuses of up to +200 km/h (a 10 km/h starter board could reach
// 360 km/h for 500 $), which broke the whole progression. They now add a
// modest percentage, and accessories apply exactly what their text says.
import type { GameState, HoverboardCustomization, PartsCondition, UpgradesOwned } from '../types';
import { getHoverboard } from '../data/hoverboards';
import { ACCESSORY_EFFECTS } from '../data/accessories';
import { getCharger } from '../data/chargers';
import { gearFx } from '../data/boardGear';

/** The workshop upgrades of a board (the one ridden by default): each board has its own. */
export function upgradesOf(s: Pick<GameState, 'boardUpgrades' | 'equippedHoverboardId'>, boardId = s.equippedHoverboardId): UpgradesOwned {
  return s.boardUpgrades?.[boardId] ?? {};
}

export interface EffectiveStats {
  baseMaxSpeed: number;
  baseAutonomy: number;
  /** km/h added by the pattern (for display). */
  decalBonusSpeed: number;
  decalBonusAutonomy: number;
  thrusterBonusSpeed: number;
  thrusterBonusAutonomy: number;
  accessoryBonusSpeed: number;
  accessoryBonusAutonomy: number;
  totalMaxSpeed: number;
  totalMaxAutonomy: number;
  batteryHealth: number; // 0 to 100 (%)
}

/** Percentage bonuses (speed %, autonomy %). */
export function getDecalBonus(decalPattern: string): { speed: number; autonomy: number } {
  switch (decalPattern) {
    case 'cyber_stripes': return { speed: 2, autonomy: 3 };
    case 'world_cup_gold': return { speed: 4, autonomy: 5 };
    case 'matrix_grid': return { speed: 5, autonomy: 7 };
    case 'tron_light': return { speed: 7, autonomy: 9 };
    case 'dragon_celestial': return { speed: 9, autonomy: 12 };
    case 'titan_diamond': return { speed: 11, autonomy: 15 };
    case 'plasma_4d': return { speed: 14, autonomy: 18 };
    default: return { speed: 0, autonomy: 0 };
  }
}

/** Percentage bonuses (speed %, autonomy %). */
export function getThrusterBonus(thrusterGlow: string): { speed: number; autonomy: number } {
  switch (thrusterGlow) {
    case 'hyper_plasma': return { speed: 3, autonomy: 4 };
    case 'overdrive_vortex': return { speed: 6, autonomy: 7 };
    case 'antimatter_gold': return { speed: 9, autonomy: 10 };
    case 'cosmic_tachyon': return { speed: 12, autonomy: 14 };
    default: return { speed: 0, autonomy: 0 };
  }
}

export const DEFAULT_PARTS: PartsCondition = { thruster: 100, levitation: 100, coupling: 100 };

export function getBoardCustomization(s: GameState, boardId = s.equippedHoverboardId): HoverboardCustomization {
  return (
    s.boardCustomizations?.[boardId] ||
    (boardId === s.equippedHoverboardId ? s.customization : undefined) || {
      customLedColor: null,
      decalPattern: 'standard',
      thrusterGlow: 'standard',
    }
  );
}

export function getBoardParts(s: GameState, boardId = s.equippedHoverboardId): PartsCondition {
  const board = getHoverboard(boardId);
  if (board.isIndestructible) return DEFAULT_PARTS;
  return s.hoverboardConditions?.[boardId] ?? (boardId === s.equippedHoverboardId ? s.partsCondition : undefined) ?? DEFAULT_PARTS;
}

export function getBoardHealth(parts: PartsCondition): number {
  return Math.round((parts.thruster + parts.levitation + parts.coupling) / 3);
}

/** Battery capacity health: -0.05% per km ridden on THIS board, floor 50%. */
export function getBatteryHealth(s: GameState, boardId = s.equippedHoverboardId): number {
  const board = getHoverboard(boardId);
  if (board.isUltimate) return 100;
  const odo = s.hoverboardOdometers?.[boardId] ?? 0;
  return Math.max(50, 100 - odo * 0.05);
}

export function getEffectiveStats(gameState: GameState, boardId = gameState.equippedHoverboardId): EffectiveStats {
  const board = getHoverboard(boardId);
  const baseMaxSpeed = board.maxSpeedKmh;
  const baseAutonomy = board.autonomyKm;

  const custom = getBoardCustomization(gameState, boardId);
  // Ultimate boards are delivered with the best pattern and thruster, for the
  // look: their top speed and range are the announced ones (310 / 320 km/h,
  // 400 / 450 km), no bonus on top.
  const decalPattern = board.isUltimate ? 'standard' : custom.decalPattern || 'standard';
  const thrusterGlow = board.isUltimate ? 'standard' : custom.thrusterGlow || 'standard';
  const decal = getDecalBonus(decalPattern);
  const thruster = getThrusterBonus(thrusterGlow);

  let accSpeedMult = 1;
  for (const id of gameState.equippedAccessoryIds || []) {
    accSpeedMult *= ACCESSORY_EFFECTS[id]?.topSpeedMult ?? 1;
  }

  const decalBonusSpeed = (baseMaxSpeed * decal.speed) / 100;
  const thrusterBonusSpeed = (baseMaxSpeed * thruster.speed) / 100;
  // (the parts screwed on it work on every board: they are real ones)
  const parts3d = gearFx(custom.gear);
  const accessoryBonusSpeed = baseMaxSpeed * (accSpeedMult - 1 + parts3d.speed);
  const decalBonusAutonomy = (baseAutonomy * decal.autonomy) / 100;
  const thrusterBonusAutonomy = (baseAutonomy * thruster.autonomy) / 100;
  const accessoryBonusAutonomy = baseAutonomy * parts3d.range;

  // Worn thrusters / levitation reduce top speed.
  const parts = getBoardParts(gameState, boardId);
  const thrusterMult = 0.6 + 0.4 * (parts.thruster / 100);
  const levitationMult = 0.8 + 0.2 * (parts.levitation / 100);

  const totalMaxSpeed = (baseMaxSpeed + decalBonusSpeed + thrusterBonusSpeed + accessoryBonusSpeed) * thrusterMult * levitationMult;
  const batteryHealth = getBatteryHealth(gameState, boardId);
  const totalMaxAutonomy = (baseAutonomy + decalBonusAutonomy + thrusterBonusAutonomy + accessoryBonusAutonomy) * (batteryHealth / 100);

  return {
    baseMaxSpeed,
    baseAutonomy,
    decalBonusSpeed,
    decalBonusAutonomy,
    thrusterBonusSpeed,
    thrusterBonusAutonomy,
    accessoryBonusSpeed,
    accessoryBonusAutonomy,
    totalMaxSpeed,
    totalMaxAutonomy,
    batteryHealth,
  };
}

export interface DriveModeProfile {
  accelMult: number;
  brakeMult: number;
  topSpeedMult: number;
  drainMult: number;
  steerMult: number;
}

/**
 * A board's announced top speed is for SPORT only: STANDARD stops at 85 % of
 * it, ECO at 70 %. (accelMult goes with the lower top speeds: the boards pull
 * as hard as before in each mode.)
 */
export const DRIVE_MODES: Record<'eco' | 'standard' | 'sport', DriveModeProfile> = {
  eco: { accelMult: 0.79, brakeMult: 0.9, topSpeedMult: 0.7, drainMult: 0.75, steerMult: 0.9 },
  standard: { accelMult: 1.18, brakeMult: 1, topSpeedMult: 0.85, drainMult: 1, steerMult: 1 },
  sport: { accelMult: 1.67, brakeMult: 1.3, topSpeedMult: 1, drainMult: 1.3, steerMult: 1.15 },
};

/** The overdrive outside SPORT: never more than this share of the board's top speed. */
export const OFF_SPORT_OVERDRIVE_CAP = 0.95;
/** Top speed under overdrive, from the speed reachable now and the board's own (same unit). */
export function overdriveTopSpeed(now: number, boardTop: number, powerMult: number, mode: GameState['drivingMode'] | undefined): number {
  const boosted = now * powerMult;
  return mode === 'sport' ? boosted : Math.min(boosted, Math.max(now, boardTop * OFF_SPORT_OVERDRIVE_CAP));
}

/**
 * Everything the physics / economy needs from accessories, upgrades,
 * customisation, parts condition and weather, in one place.
 */
export interface GameplayModifiers {
  batteryDrainMult: number;
  steeringMult: number;
  chargeRateMult: number;
  balanceTolerance: number;
  fallImmunity: boolean;
  damageMult: number;
  recoveryTimeMult: number;
  rainPenaltyMult: number;
  overdrivePowerMult: number;
  overdriveDrainRate: number; // energy % per second
  overdriveRechargeRate: number; // energy % per second
  overdriveBurstEnabled: boolean;
  maxBalanceLosses: number;
  couplingLeakMult: number;
  hoverHeightMult: number;
  thrustMult: number;
  /** Share of what the ice, and the snow lying on the road, take away that is left (1: all of it). */
  iceMult: number;
  snowMult: number;
  indestructible: boolean;
  /** Minutes for a 0 → 100% charge on a 150 kW terminal. */
  chargerMinutes: number;
}

export function getGameplayModifiers(s: GameState): GameplayModifiers {
  const board = getHoverboard(s.equippedHoverboardId);
  let batteryDrainMult = 1;
  let steeringMult = 1;
  let chargeRateMult = 1;
  let balanceTolerance = 0;
  let fallImmunity = false;
  let damageMult = 1;
  let recoveryTimeMult = 1;
  let rainPenaltyMult = 1;
  for (const id of s.equippedAccessoryIds || []) {
    const e = ACCESSORY_EFFECTS[id];
    if (!e) continue;
    batteryDrainMult *= e.batteryDrainMult ?? 1;
    steeringMult *= e.steeringMult ?? 1;
    chargeRateMult *= e.chargeRateMult ?? 1;
    balanceTolerance += e.balanceTolerance ?? 0;
    fallImmunity = fallImmunity || Boolean(e.fallImmunity);
    damageMult *= e.damageMult ?? 1;
    recoveryTimeMult *= e.recoveryTimeMult ?? 1;
    rainPenaltyMult *= e.rainPenaltyMult ?? 1;
  }
  const up = upgradesOf(s);
  if (up.reinforcedChassis) damageMult *= 0.5;
  if (up.gyroAntiFall) balanceTolerance += 0.35;

  const custom = getBoardCustomization(s);
  const fx = gearFx(custom.gear);
  steeringMult *= 1 + fx.steer;
  balanceTolerance += fx.balance;
  const glow = board.isUltimate ? 'cosmic_tachyon' : custom.thrusterGlow || 'standard';
  let overdrivePowerMult = glow === 'cosmic_tachyon' ? 1.45 : glow === 'antimatter_gold' ? 1.42 : glow === 'overdrive_vortex' ? 1.39 : 1.35;
  let overdriveDrainRate = glow === 'cosmic_tachyon' ? 14 : glow === 'antimatter_gold' ? 17 : glow === 'overdrive_vortex' ? 20 : 22;
  const overdriveRechargeRate = glow === 'cosmic_tachyon' ? 16 : glow === 'antimatter_gold' ? 14 : glow === 'overdrive_vortex' ? 12 : 10;
  if (up.overdriveBoost) {
    overdrivePowerMult += 0.1;
    overdriveDrainRate *= 0.75;
  }

  const parts = getBoardParts(s);
  const couplingLeakMult = 1 + 0.6 * (1 - parts.coupling / 100);
  const hoverHeightMult = 0.25 + 0.75 * (parts.levitation / 100);
  // Worn thrusters accelerate less; 0% = breakdown (limp mode at 15% thrust).
  const thrustMult = (parts.thruster <= 0 ? 0.15 : 0.5 + 0.5 * (parts.thruster / 100)) * (1 + fx.accel);

  return {
    batteryDrainMult,
    steeringMult,
    chargeRateMult,
    balanceTolerance,
    fallImmunity,
    damageMult,
    recoveryTimeMult,
    rainPenaltyMult,
    overdrivePowerMult,
    overdriveDrainRate,
    overdriveRechargeRate,
    overdriveBurstEnabled: Boolean(up.overdriveBoost),
    maxBalanceLosses: up.gyroAntiFall ? 25 : 15,
    couplingLeakMult,
    hoverHeightMult,
    thrustMult,
    iceMult: 1 - fx.ice,
    snowMult: 1 - fx.snow,
    indestructible: Boolean(board.isIndestructible),
    chargerMinutes: getCharger(s.equippedChargerId).chargeTimeMinutes,
  };
}

/** Condition label used by the HUD / station (100 excellent, 50 average, 10 critical, 0 failure). */
export function getConditionLevel(pct: number): 'excellent' | 'good' | 'average' | 'critical' | 'failure' {
  if (pct <= 0) return 'failure';
  if (pct <= 10) return 'critical';
  if (pct <= 50) return 'average';
  if (pct < 85) return 'good';
  return 'excellent';
}
