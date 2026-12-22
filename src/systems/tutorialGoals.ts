// The interactive tutorial's goals: what the player has to do at each step
// (the step ticks itself off when it is done). Pure, tested by
// scripts/test-tutorial.ts. The speeds asked for follow the board's top speed
// (the starter board does 10 km/h). Steps without a goal (charging, « and
// more ») are read, then « Suivant ».
import type { GameState } from '../types';

/** The steps, in order: riding first, then the helpers, then the rest. */
export const TUT_STEPS = ['move', 'accel', 'steer', 'brake', 'camera', 'boost', 'assist', 'autopilot', 'charge', 'more'] as const;
export type TutKey = (typeof TUT_STEPS)[number];
/** How the player drives: the step shows this one's keys or gestures. */
export type TutMode = 'mouse' | 'keyboard' | 'touch' | 'touchpad';

/** What is kept of the game when a step starts, and what was seen since. */
export interface GoalMemory {
  x: number;
  z: number;
  firstPerson: boolean;
  heading: number;
  /** The highest speed seen during the step (km/h). */
  peak: number;
}

type S = Pick<GameState, 'playerPosition' | 'playerRotation' | 'playerSpeedKmh' | 'isFirstPersonView' | 'isOverdriveActive' | 'isLaneKeepOn' | 'isAutopilotOn' | 'pinnedWaypoint' | 'mouseState'>;

export function goalStart(s: S): GoalMemory {
  return { x: s.playerPosition.x, z: s.playerPosition.z, firstPerson: Boolean(s.isFirstPersonView), heading: s.playerRotation, peak: Math.abs(s.playerSpeedKmh) };
}

export const GOAL_MOVE_M = 15;
export const GOAL_STEER_RAD = (25 * Math.PI) / 180;
export const GOAL_BRAKE_TO_KMH = 2;
/** Speed to reach for « accel »: 15 km/h, or 70 % of what a slow board does. */
export const goalAccelKmh = (topKmh: number) => Math.max(3, Math.min(15, Math.floor(topKmh * 0.7)));
/** Speed to brake from. */
export const goalBrakeFromKmh = (topKmh: number) => Math.max(2.5, Math.min(8, topKmh * 0.45));

/** Whether the step has a goal at all. */
export const hasGoal = (key: TutKey) => key !== 'charge' && key !== 'more';

const turned = (s: S, m: GoalMemory) => Math.abs(Math.atan2(Math.sin(s.playerRotation - m.heading), Math.cos(s.playerRotation - m.heading)));

/** Updates the memory with the game now, and says whether the step's goal is reached (`topKmh`: the board's top speed as ridden). */
export function goalDone(key: TutKey, s: S, m: GoalMemory, topKmh: number): boolean {
  const speed = Math.abs(s.playerSpeedKmh);
  m.peak = Math.max(m.peak, speed);
  switch (key) {
    case 'move': return Math.hypot(s.playerPosition.x - m.x, s.playerPosition.z - m.z) >= GOAL_MOVE_M;
    case 'accel': return speed >= goalAccelKmh(topKmh);
    case 'steer': return turned(s, m) >= GOAL_STEER_RAD;
    case 'brake': return m.peak >= goalBrakeFromKmh(topKmh) && speed <= GOAL_BRAKE_TO_KMH;
    case 'camera': return Boolean(s.isFirstPersonView) !== m.firstPerson;
    case 'boost': return Boolean(s.isOverdriveActive);
    case 'assist': return Boolean(s.isLaneKeepOn);
    case 'autopilot': return Boolean(s.isAutopilotOn) || Boolean(s.pinnedWaypoint);
    default: return false;
  }
}

/** How far along the goal is (0..1), for the little bar. */
export function goalProgress(key: TutKey, s: S, m: GoalMemory, topKmh: number): number {
  const speed = Math.abs(s.playerSpeedKmh), from = goalBrakeFromKmh(topKmh);
  if (key === 'move') return Math.min(1, Math.hypot(s.playerPosition.x - m.x, s.playerPosition.z - m.z) / GOAL_MOVE_M);
  if (key === 'accel') return Math.min(1, speed / goalAccelKmh(topKmh));
  if (key === 'steer') return Math.min(1, turned(s, m) / GOAL_STEER_RAD);
  if (key === 'brake') return m.peak < from ? 0.5 * Math.min(1, m.peak / from) : 0.5 + 0.5 * Math.max(0, Math.min(1, (m.peak - speed) / Math.max(0.5, m.peak - GOAL_BRAKE_TO_KMH)));
  return goalDone(key, s, { ...m }, topKmh) ? 1 : 0;
}
