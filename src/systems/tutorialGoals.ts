// The interactive tutorial's goals: what the player has to do at each step
// (the step ticks itself off when it is done). Pure, tested by
// scripts/test-tutorial.ts. Steps without a goal (shop, multiplayer,
// challenges) are read, then « Suivant ».
import type { GameState } from '../types';

export type TutKey = 'move' | 'accel' | 'brake' | 'regen' | 'camera' | 'boost' | 'charge' | 'assist' | 'autopilot' | 'shop' | 'multiplayer' | 'challenges';

/** What is kept of the game when a step starts, and what was seen since. */
export interface GoalMemory {
  x: number;
  z: number;
  firstPerson: boolean;
  regen: boolean;
  /** The highest speed seen during the step (km/h). */
  peak: number;
}

type S = Pick<GameState, 'playerPosition' | 'playerSpeedKmh' | 'isFirstPersonView' | 'isRegenOn' | 'isOverdriveActive' | 'isCharging' | 'isLaneKeepOn' | 'isAutopilotOn' | 'pinnedWaypoint' | 'mouseState'>;

export function goalStart(s: S): GoalMemory {
  return { x: s.playerPosition.x, z: s.playerPosition.z, firstPerson: Boolean(s.isFirstPersonView), regen: Boolean(s.isRegenOn), peak: Math.abs(s.playerSpeedKmh) };
}

/** Distance needed for « move », speed for « accel », speed to brake from for « brake ». */
export const GOAL_MOVE_M = 15;
export const GOAL_ACCEL_KMH = 15;
export const GOAL_BRAKE_FROM_KMH = 8;
export const GOAL_BRAKE_TO_KMH = 2;

/** Whether the step has a goal at all. */
export const hasGoal = (key: TutKey) => !['shop', 'multiplayer', 'challenges'].includes(key);

/** Updates the memory with the game now, and says whether the step's goal is reached. */
export function goalDone(key: TutKey, s: S, m: GoalMemory): boolean {
  const speed = Math.abs(s.playerSpeedKmh);
  m.peak = Math.max(m.peak, speed);
  switch (key) {
    case 'move': return Math.hypot(s.playerPosition.x - m.x, s.playerPosition.z - m.z) >= GOAL_MOVE_M;
    case 'accel': return speed >= GOAL_ACCEL_KMH;
    case 'brake': return m.peak >= GOAL_BRAKE_FROM_KMH && speed <= GOAL_BRAKE_TO_KMH;
    case 'regen': return Boolean(s.isRegenOn) !== m.regen;
    case 'camera': return Boolean(s.isFirstPersonView) !== m.firstPerson || Boolean(s.mouseState?.isOrbitingCamera);
    case 'boost': return Boolean(s.isOverdriveActive);
    case 'charge': return Boolean(s.isCharging);
    case 'assist': return Boolean(s.isLaneKeepOn);
    case 'autopilot': return Boolean(s.isAutopilotOn) || Boolean(s.pinnedWaypoint);
    default: return false;
  }
}

/** How far along the goal is (0..1), for the little bar. */
export function goalProgress(key: TutKey, s: S, m: GoalMemory): number {
  const speed = Math.abs(s.playerSpeedKmh);
  if (key === 'move') return Math.min(1, Math.hypot(s.playerPosition.x - m.x, s.playerPosition.z - m.z) / GOAL_MOVE_M);
  if (key === 'accel') return Math.min(1, speed / GOAL_ACCEL_KMH);
  if (key === 'brake') return m.peak < GOAL_BRAKE_FROM_KMH ? 0.5 * Math.min(1, m.peak / GOAL_BRAKE_FROM_KMH) : 0.5 + 0.5 * Math.min(1, (m.peak - speed) / Math.max(1, m.peak - GOAL_BRAKE_TO_KMH));
  return goalDone(key, s, { ...m }) ? 1 : 0;
}
