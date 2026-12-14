// Positions along the A1 highway for the game systems (the traffic, the NPC
// riders, the driving aids, the maps): thin wrappers over data/highway.ts.
// The highway is a line, not a loop: s runs from HW_START (the north end of
// the A1 Nord, s < 0 past the tunnel) to HIGHWAY_LENGTH (the way down to Les Érables).
import { HW_LANE_OFFSETS, HW_LENGTH, hwPoint, hwProject } from '../data/highway';

export interface RoutePoint {
  x: number;
  z: number;
}

/** Length of the highway's axis (m). */
export const HIGHWAY_LENGTH = HW_LENGTH;

/** Distance along the highway of the point of its axis nearest to (x, z). */
export function getHighwayS(x: number, z: number): number {
  return hwProject(x, z, true)!.s;
}

/**
 * Point of the highway at s, `laneOffset` metres from its axis: > 0 on the
 * carriageway to Les Érables (driven +s), < 0 on the one to the city.
 */
export function getHighwayPointAtS(s: number, laneOffset: number = HW_LANE_OFFSETS[1]): RoutePoint {
  return hwPoint(s, laneOffset);
}
