import { GameState, HOVERBOARD_MODELS, ACCESSORY_MODELS } from '../types';

export interface EffectiveStats {
  baseMaxSpeed: number;
  baseAutonomy: number;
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

export function getDecalBonus(decalPattern: string): { speed: number; autonomy: number } {
  switch (decalPattern) {
    case 'cyber_stripes':
      return { speed: 12, autonomy: 15 };
    case 'world_cup_gold':
      return { speed: 25, autonomy: 30 };
    case 'matrix_grid':
      return { speed: 45, autonomy: 50 };
    case 'tron_light':
      return { speed: 70, autonomy: 75 };
    case 'dragon_celestial':
      return { speed: 100, autonomy: 110 };
    case 'titan_diamond':
      return { speed: 140, autonomy: 150 };
    case 'plasma_4d':
      return { speed: 200, autonomy: 220 };
    default:
      return { speed: 0, autonomy: 0 };
  }
}

export function getThrusterBonus(thrusterGlow: string): { speed: number; autonomy: number } {
  switch (thrusterGlow) {
    case 'hyper_plasma':
      return { speed: 20, autonomy: 25 };
    case 'overdrive_vortex':
      return { speed: 50, autonomy: 55 };
    case 'antimatter_gold':
      return { speed: 90, autonomy: 100 };
    case 'cosmic_tachyon':
      return { speed: 150, autonomy: 180 };
    default:
      return { speed: 0, autonomy: 0 };
  }
}

export function getAccessoryBonus(equippedAccessoryIds: number[]): { speed: number; autonomy: number } {
  let speed = 0;
  let autonomy = 0;

  equippedAccessoryIds.forEach((id) => {
    switch (id) {
      case 0: // Casque Cyberpunk
        autonomy += 35;
        break;
      case 1: // Hydro-Goggles
        speed += 20;
        break;
      case 2: // Sac à Dos
        autonomy += 50;
        break;
      case 3: // Ailerons Quantum
        speed += 35;
        autonomy += 30;
        break;
      case 4: // Wing-Suit Pro
        speed += 60;
        break;
      case 5: // Casque Apex 8K
        autonomy += 90;
        break;
      case 6: // Bouclier Quantique
        speed += 50;
        autonomy += 60;
        break;
    }
  });

  return { speed, autonomy };
}

export function getEffectiveStats(gameState: GameState): EffectiveStats {
  const currentBoard = HOVERBOARD_MODELS[gameState.equippedHoverboardId] || HOVERBOARD_MODELS[0];
  const baseMaxSpeed = currentBoard.maxSpeedKmh;
  const baseAutonomy = currentBoard.autonomyKm;

  const custom = gameState.boardCustomizations?.[gameState.equippedHoverboardId] || gameState.customization || { decalPattern: 'standard', thrusterGlow: 'standard' };
  
  // Ultimate hoverboard is delivered with the best decal and thruster automatically
  const decalPattern = currentBoard.isUltimate ? 'plasma_4d' : (custom.decalPattern || 'standard');
  const thrusterGlow = currentBoard.isUltimate ? 'cosmic_tachyon' : (custom.thrusterGlow || 'standard');

  const decal = getDecalBonus(decalPattern);
  const thruster = getThrusterBonus(thrusterGlow);
  const accessory = getAccessoryBonus(gameState.equippedAccessoryIds || []);

  const decalBonusSpeed = decal.speed;
  const decalBonusAutonomy = decal.autonomy;

  const thrusterBonusSpeed = thruster.speed;
  const thrusterBonusAutonomy = thruster.autonomy;

  const accessoryBonusSpeed = accessory.speed;
  const accessoryBonusAutonomy = accessory.autonomy;

  // Apply temporary parts degradation penalties to max speed (0 if ultimate/indestructible)
  const parts = currentBoard.isUltimate 
    ? { thruster: 100, levitation: 100, coupling: 100 }
    : (gameState.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 });
    
  const thrusterMult = 0.6 + 0.4 * (parts.thruster / 100);
  const levitationMult = 0.8 + 0.2 * (parts.levitation / 100);
  const partsSpeedMultiplier = thrusterMult * levitationMult;

  const totalMaxSpeed = (baseMaxSpeed + decalBonusSpeed + thrusterBonusSpeed + accessoryBonusSpeed) * partsSpeedMultiplier;
  
  // Permanent battery degradation: 1% capacity drop per 10 km (0.1% per km), capped at 40% minimum health (60% degradation) (0% if ultimate/indestructible)
  const totalKm = gameState.totalOdometerKm || 0;
  const batteryHealth = currentBoard.isUltimate ? 100 : Math.max(40, 100 - totalKm * 0.1);
  const healthMultiplier = batteryHealth / 100;

  const totalMaxAutonomy = (baseAutonomy + decalBonusAutonomy + thrusterBonusAutonomy + accessoryBonusAutonomy) * healthMultiplier;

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
