// The boards the pilots learn on: the game's own (data sheet, drive mode, wear,
// ground), through the same formula as the game (src/game/engine/boardParams).
import { HOVERBOARD_MODELS } from '../../src/data/hoverboards';
import { ESKATE_ID, SKATE_MODES, SKATE_REVERSE_KMH, type SkateMode } from '../../src/data/eskate';
import { NY_HEIGHT, NY_ID } from '../../src/data/newYear';
import { boardParams } from '../../src/game/engine/boardParams';
import { ESKATE_HEIGHT } from '../../src/game/engine/ESkateModel';
import type { BoardParams } from '../../src/game/engine/HoverboardPhysics';
import { RIDE_X_HEIGHT } from '../../src/game/engine/RideXModel';
import { groundGrip, wetGrip } from '../../src/systems/Grime';
import { createDefaultGameState } from '../../src/systems/SaveSystem';
import { DRIVE_MODES, getEffectiveStats, getGameplayModifiers } from '../../src/utils/stats';

export interface Ground {
  /** 0 … 1 each: snow on the road, deep snow, water on the road, wetness of the air, fog. */
  snow: number; deep: number; water: number; wet: number; fog: boolean;
}
export const DRY: Ground = { snow: 0, deep: 0, water: 0, wet: 0, fog: false };

export interface LabBoard { id: number; mode: 'eco' | 'standard' | 'sport'; gyro: boolean; accessories: number[] }

export const BOARD_IDS = HOVERBOARD_MODELS.map((b) => b.id);

/** A new board's parameters as the game works them out, at the speed it goes. */
export function boardOf(o: LabBoard, ground: Ground): (speed: number) => BoardParams {
  const s = { ...createDefaultGameState(), equippedHoverboardId: o.id, equippedAccessoryIds: o.accessories };
  const board = HOVERBOARD_MODELS.find((b) => b.id === o.id)!;
  const mode = DRIVE_MODES[o.mode], mods = getGameplayModifiers(s), stats = getEffectiveStats(s);
  const isSkate = o.id === ESKATE_ID;
  const sk = SKATE_MODES[(o.mode === 'standard' ? 'street' : o.mode) as SkateMode];
  const wheeled = Boolean(board.wheelInches);
  const maxSpeed = isSkate ? sk.kmh / 3.6 : (stats.totalMaxSpeed / 3.6) * mode.topSpeedMult;
  const hoverCm = (board.floatingHeightCm ?? 10) * mods.hoverHeightMult;
  const ratedHover = Math.max(0.03, hoverCm / 100);
  return (speed) => boardParams({
    board, mode, mods, maxSpeed, overdrive: false,
    mu: groundGrip({ snowCover: ground.snow, deep: ground.deep, roadSnow: 0, mud: 0, gravel: false, wet: 0, boardSnow: 0, wheeled, hoverCm, water: ground.water * mods.rainPenaltyMult, slush: 0, speedKmh: speed * 3.6 }),
    rainGrip: wetGrip(ground.wet, mods.rainPenaltyMult, wheeled, hoverCm), fogGrip: ground.fog ? 0.95 : 1,
    skate: isSkate ? { accel: sk.accel, reverse: SKATE_REVERSE_KMH / 3.6 } : null,
    fixedHeight: isSkate ? ESKATE_HEIGHT : o.id === NY_ID ? NY_HEIGHT : wheeled ? RIDE_X_HEIGHT : null,
    ratedHover, speed, extraKg: 0, gyro: o.gyro, antiFall: false, health: 100, levitation: 100,
  });
}
