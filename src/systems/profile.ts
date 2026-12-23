// The player's profile, as pure functions (tested by scripts/test-profile.ts):
// a level from what was done (km ridden, challenges, boards, play time), its
// title and progress, and the achievements unlocked.
import type { GameState } from '../types';
import { HOVERBOARD_MODELS, SUPPORTER_BOARD_ID } from '../data/hoverboards';

type S = Pick<GameState, 'totalOdometerKm' | 'totalChallengesCompleted' | 'ownedHoverboardIds' | 'totalPlayTimeSec' | 'maxSpeedKmhRecord'
  | 'collectiblesFound' | 'totalCollectibles' | 'totalFalls' | 'distanceSinceFallKm' | 'totalMoneyEarned' | 'redeemedCodes' | 'dailyBestNoFallKm'>;

/** Experience: 10 per km, 50 per challenge, 100 per board beyond the first, 1 per minute played. */
export function playerXp(s: S): number {
  return Math.floor((s.totalOdometerKm || 0) * 10 + (s.totalChallengesCompleted || 0) * 50
    + Math.max(0, (s.ownedHoverboardIds?.length || 1) - 1) * 100 + (s.totalPlayTimeSec || 0) / 60);
}
/** XP needed to reach a level (level 1 = 0). */
export const xpForLevel = (level: number) => 100 * (level - 1) * (level - 1);

export const RANKS = ['rookie', 'rider', 'pilot', 'expert', 'master', 'legend'] as const;
export type Rank = (typeof RANKS)[number];
/** The rank of a level: 1–2, 3–5, 6–9, 10–14, 15–19, 20 and more. */
export function rankOf(level: number): Rank {
  return level >= 20 ? 'legend' : level >= 15 ? 'master' : level >= 10 ? 'expert' : level >= 6 ? 'pilot' : level >= 3 ? 'rider' : 'rookie';
}

export function playerLevel(s: S): { level: number; xp: number; rank: Rank; progress: number; toNext: number } {
  const xp = playerXp(s);
  let level = 1;
  while (xpForLevel(level + 1) <= xp && level < 99) level++;
  const from = xpForLevel(level), to = xpForLevel(level + 1);
  return { level, xp, rank: rankOf(level), progress: Math.min(1, (xp - from) / Math.max(1, to - from)), toNext: Math.max(0, to - xp) };
}

export interface Achievement { id: string; done: boolean; value: number; goal: number }
/** The achievements: each with its progress (value / goal). */
export function achievements(s: S): Achievement[] {
  const a = (id: string, value: number, goal: number): Achievement => ({ id, value: Math.min(value, goal), goal, done: value >= goal });
  return [
    a('km1', s.totalOdometerKm || 0, 1),
    a('km100', s.totalOdometerKm || 0, 100),
    a('km1000', s.totalOdometerKm || 0, 1000),
    a('speed100', s.maxSpeedKmhRecord || 0, 100),
    a('speed300', s.maxSpeedKmhRecord || 0, 300),
    a('boards5', s.ownedHoverboardIds?.length || 0, 5),
    a('boardsAll', s.ownedHoverboardIds?.filter((id) => id !== SUPPORTER_BOARD_ID).length || 0, HOVERBOARD_MODELS.length),
    a('challenges10', s.totalChallengesCompleted || 0, 10),
    a('collector', s.collectiblesFound || 0, s.totalCollectibles || 20),
    a('nofall10', Math.max(s.dailyBestNoFallKm || 0, s.distanceSinceFallKm || 0), 10),
    a('rich', s.totalMoneyEarned || 0, 100_000),
    a('codes', s.redeemedCodes?.length || 0, 1),
  ];
}
