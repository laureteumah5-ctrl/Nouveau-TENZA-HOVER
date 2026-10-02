// Grid-based & Highway Ring routing planner for Cyber-Metropolis
// Spaced by BLOCK_SIZE = 60m on city grid, with the perimeter highway loop at
// R = HW_RADIUS (square ring, rounded corners).
import { CITY_FENCE, HW_CORNER_CENTER as C, HW_CORNER_RADIUS as RC, HW_INNER, HW_RADIUS as R, HW_RAMP_CITY_END, HW_RAMP_HALF_WIDTH } from '../data/world';

export interface RoutePoint {
  x: number;
  z: number;
}

export interface HighwayRamp {
  id: 'north' | 'east' | 'south' | 'west';
  name: string;
  avenue: string;
  hw: { x: number; z: number };
  city: { x: number; z: number };
  s: number; // arc-length coordinate on perimeter loop
}

/**
 * Lane used by routes / autopilot on the highway. Positive offsets are the
 * outer carriageway, which is the right-hand side when travelling in the +s
 * direction (the original used the inner, oncoming carriageway).
 */
export const HW_ROUTE_LANE = 6.6;

/** Straight part of each side of the ring. */
const SIDE = 2 * C;
const CORNER_ARC = 0.5 * Math.PI * RC;
export const HIGHWAY_LOOP_LENGTH = 4 * SIDE + 2 * Math.PI * RC; // ~9799.1m
export const HIGHWAY_QUARTER_LENGTH = SIDE + CORNER_ARC; // ~2449.8m

const CE = HW_RAMP_CITY_END;
export const HIGHWAY_RAMPS: HighwayRamp[] = [
  // North = -z (top of the map), like the city districts and station names.
  { id: 'south', name: 'Sortie Sud (Avenue du Sud)', avenue: 'Avenue du Sud', hw: { x: 0, z: R }, city: { x: 0, z: CE }, s: C },
  { id: 'east', name: 'Sortie Est (Avenue de l\'Est)', avenue: 'Avenue de l\'Est', hw: { x: R, z: 0 }, city: { x: CE, z: 0 }, s: HIGHWAY_QUARTER_LENGTH + C },
  { id: 'north', name: 'Sortie Nord (Avenue du Nord)', avenue: 'Avenue du Nord', hw: { x: 0, z: -R }, city: { x: 0, z: -CE }, s: 2 * HIGHWAY_QUARTER_LENGTH + C },
  { id: 'west', name: 'Sortie Ouest (Avenue de l\'Ouest)', avenue: 'Avenue de l\'Ouest', hw: { x: -R, z: 0 }, city: { x: -CE, z: 0 }, s: 3 * HIGHWAY_QUARTER_LENGTH + C },
];

export function isPositionOnHighway(x: number, z: number): boolean {
  return Math.abs(x) > 580 || Math.abs(z) > 580;
}

/**
 * Projects (x, z) to nearest arc-length coordinate s in [0, HIGHWAY_LOOP_LENGTH)
 * (anywhere: on the ring, on a ramp or in town, the nearest side of the ring).
 */
export function getHighwayS(x: number, z: number): number {
  const Q = HIGHWAY_QUARTER_LENGTH;
  const ax = Math.abs(x), az = Math.abs(z);
  const clampSide = (v: number) => Math.max(0, Math.min(SIDE, v));
  const arc = (angle: number) => Math.max(0, Math.min(Math.PI / 2, angle)) * RC;

  if (ax > C && az > C) {
    // Corners
    if (x > 0 && z > 0) return SIDE + arc(Math.PI / 2 - Math.atan2(z - C, x - C));
    if (x > 0) return Q + SIDE + arc(-Math.atan2(z + C, x - C));
    if (z < 0) return 2 * Q + SIDE + arc(-Math.PI / 2 - Math.atan2(z + C, x + C));
    return 3 * Q + SIDE + arc(Math.PI - Math.atan2(z - C, x + C));
  }
  if (az >= ax) {
    // +z side (s from 0) or -z side
    return z > 0 ? clampSide(x + C) : 2 * Q + clampSide(C - x);
  }
  // +x side or -x side
  return x > 0 ? Q + clampSide(C - z) : 3 * Q + clampSide(z + C);
}

/**
 * Returns the 2D point (x, z) on the highway for a given arc length s.
 * laneOffset > 0 = outer carriageway (right-hand side in the +s direction)
 */
export function getHighwayPointAtS(sNorm: number, laneOffset: number = HW_ROUTE_LANE): RoutePoint {
  const s = ((sNorm % HIGHWAY_LOOP_LENGTH) + HIGHWAY_LOOP_LENGTH) % HIGHWAY_LOOP_LENGTH;
  const Q = HIGHWAY_QUARTER_LENGTH;
  const r = RC + laneOffset;
  const corner = (cx: number, cz: number, angle: number) => ({ x: cx + r * Math.cos(angle), z: cz + r * Math.sin(angle) });

  // +z side, then its corner
  if (s <= SIDE) return { x: -C + s, z: R + laneOffset };
  if (s <= SIDE + CORNER_ARC) return corner(C, C, Math.PI / 2 - (s - SIDE) / RC);
  // +x side
  if (s <= Q + SIDE) return { x: R + laneOffset, z: C - (s - Q) };
  if (s <= Q + SIDE + CORNER_ARC) return corner(C, -C, -(s - (Q + SIDE)) / RC);
  // -z side
  if (s <= 2 * Q + SIDE) return { x: C - (s - 2 * Q), z: -R - laneOffset };
  if (s <= 2 * Q + SIDE + CORNER_ARC) return corner(-C, -C, -Math.PI / 2 - (s - (2 * Q + SIDE)) / RC);
  // -x side
  if (s <= 3 * Q + SIDE) return { x: -R - laneOffset, z: -C + (s - 3 * Q) };
  return corner(-C, C, Math.PI - (s - (3 * Q + SIDE)) / RC);
}

/**
 * Generates an array of road-following waypoints on the highway from startS to targetS (clockwise).
 */
export function generateHighwayRoutePoints(startS: number, targetS: number, laneOffset: number = HW_ROUTE_LANE): RoutePoint[] {
  const L = HIGHWAY_LOOP_LENGTH;
  const dist = ((targetS - startS) % L + L) % L;
  const points: RoutePoint[] = [];

  const STEP = 40; // 40m intervals
  const stepsCount = Math.max(1, Math.ceil(dist / STEP));

  for (let i = 0; i <= stepsCount; i++) {
    const curS = (startS + (dist * i) / stepsCount) % L;
    const pt = getHighwayPointAtS(curS, laneOffset);
    points.push({ x: Math.round(pt.x * 10) / 10, z: Math.round(pt.z * 10) / 10 });
  }

  return points;
}

/**
 * Highway route ending at (endX, endZ). When the destination lies beside the
 * carriageway (rest area / charging station), the route leaves the right lane
 * through the opening in the outer rail and stops a few metres before the
 * station so the rider can plug in.
 */
function highwayRouteTo(startS: number, destS: number, endX: number, endZ: number): RoutePoint[] {
  const L = HIGHWAY_LOOP_LENGTH;
  const med = getHighwayPointAtS(destS, 0);
  const out = getHighwayPointAtS(destS, 20);
  const dist = Math.hypot(endX - med.x, endZ - med.z);
  const outside = Math.hypot(endX - out.x, endZ - out.z) < Math.hypot(endX - getHighwayPointAtS(destS, -20).x, endZ - getHighwayPointAtS(destS, -20).z);
  if (!outside || dist < 16) return generateHighwayRoutePoints(startS, destS);
  const exitS = (destS - 36 + L) % L;
  const pts = generateHighwayRoutePoints(startS, exitS);
  const approach = [
    getHighwayPointAtS((destS - 20 + L) % L, 16),
    getHighwayPointAtS((destS - 7 + L) % L, Math.min(dist - 6, 24)),
    getHighwayPointAtS(destS, Math.max(16, dist - 4)),
  ];
  for (const p of approach) pts.push({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
  return pts;
}

/**
 * Finds the upcoming off-ramp along the clockwise loop
 */
export function getUpcomingHighwayRamp(currentX: number, currentZ: number): { ramp: HighwayRamp; distToRamp: number } {
  const curS = getHighwayS(currentX, currentZ);
  const L = HIGHWAY_LOOP_LENGTH;

  let bestRamp = HIGHWAY_RAMPS[0];
  let minForwardDist = Infinity;

  HIGHWAY_RAMPS.forEach((ramp) => {
    const forwardDist = ((ramp.s - curS) % L + L) % L;
    if (forwardDist < minForwardDist) {
      minForwardDist = forwardDist;
      bestRamp = ramp;
    }
  });

  return { ramp: bestRamp, distToRamp: Math.round(minForwardDist) };
}

/**
 * Calculates a complete road-aligned route from start to end position,
 * taking highway ring & off-ramps into account when on or near the highway.
 */
export function generateRoute(startX: number, startZ: number, endX: number, endZ: number): RoutePoint[] {
  const startOnHighway = isPositionOnHighway(startX, startZ);
  const endOnHighway = isPositionOnHighway(endX, endZ);

  // If both start and destination are on Highway -> Pure Highway loop routing
  if (startOnHighway && endOnHighway) {
    const curS = getHighwayS(startX, startZ);
    const destS = getHighwayS(endX, endZ);
    return highwayRouteTo(curS, destS, endX, endZ);
  }

  // If start is on Highway and destination is in City -> Exit via nearest forward highway off-ramp
  if (startOnHighway && !endOnHighway) {
    const curS = getHighwayS(startX, startZ);
    const L = HIGHWAY_LOOP_LENGTH;

    // Pick the ramp that minimizes travel distance to city destination
    let bestRamp = HIGHWAY_RAMPS[0];
    let minTotalScore = Infinity;

    HIGHWAY_RAMPS.forEach((ramp) => {
      const highwayTravelDist = ((ramp.s - curS) % L + L) % L;
      const cityDist = Math.hypot(endX - ramp.city.x, endZ - ramp.city.z);
      const totalScore = highwayTravelDist * 0.7 + cityDist * 1.0; // highway is faster
      if (totalScore < minTotalScore) {
        minTotalScore = totalScore;
        bestRamp = ramp;
      }
    });

    // 1. Path along highway loop to the chosen off-ramp in the right lane
    const highwayPoints = generateHighwayRoutePoints(curS, bestRamp.s);

    // 2. Off-ramp descent segment from the highway to the city avenue
    const rampDescent: RoutePoint[] = [
      { x: bestRamp.hw.x, z: bestRamp.hw.z },
      { x: (bestRamp.hw.x + bestRamp.city.x) / 2, z: (bestRamp.hw.z + bestRamp.city.z) / 2 },
      { x: bestRamp.city.x, z: bestRamp.city.z },
    ];

    // 3. City route from ramp end to destination
    const citySubRoute = generateCityRoute(bestRamp.city.x, bestRamp.city.z, endX, endZ);

    return [...highwayPoints, ...rampDescent, ...citySubRoute.slice(1)];
  }

  // If start is in City and destination is on Highway -> Enter via nearest highway on-ramp
  if (!startOnHighway && endOnHighway) {
    let bestRamp = HIGHWAY_RAMPS[0];
    let minRampDist = Infinity;
    HIGHWAY_RAMPS.forEach((ramp) => {
      const dist = Math.hypot(startX - ramp.city.x, startZ - ramp.city.z);
      if (dist < minRampDist) {
        minRampDist = dist;
        bestRamp = ramp;
      }
    });

    const citySubRoute = generateCityRoute(startX, startZ, bestRamp.city.x, bestRamp.city.z);
    const rampAscent: RoutePoint[] = [
      { x: bestRamp.city.x, z: bestRamp.city.z },
      { x: (bestRamp.city.x + bestRamp.hw.x) / 2, z: (bestRamp.city.z + bestRamp.hw.z) / 2 },
      { x: bestRamp.hw.x, z: bestRamp.hw.z },
    ];

    const destS = getHighwayS(endX, endZ);
    const highwaySubRoute = highwayRouteTo(bestRamp.s, destS, endX, endZ);

    return [...citySubRoute, ...rampAscent, ...highwaySubRoute.slice(1)];
  }

  // Standard City Grid Route
  return generateCityRoute(startX, startZ, endX, endZ);
}

export function generateCityRoute(startX: number, startZ: number, endX: number, endZ: number): RoutePoint[] {
  const BLOCK_SIZE = 60;
  const CITY_SIZE = 1200;
  const clamp = (val: number) => Math.min(Math.max(val, -CITY_SIZE / 2 + 10), CITY_SIZE / 2 - 10);

  const startGridX = clamp(Math.round(startX / BLOCK_SIZE) * BLOCK_SIZE);
  const startGridZ = clamp(Math.round(startZ / BLOCK_SIZE) * BLOCK_SIZE);
  const endGridX = clamp(Math.round(endX / BLOCK_SIZE) * BLOCK_SIZE);
  const endGridZ = clamp(Math.round(endZ / BLOCK_SIZE) * BLOCK_SIZE);

  const rawCorners: RoutePoint[] = [];

  const dxStart = Math.abs(startX - startGridX);
  const dzStart = Math.abs(startZ - startGridZ);

  const alignToVerticalFirst = dxStart <= dzStart;

  if (alignToVerticalFirst) {
    rawCorners.push({ x: startGridX, z: startZ });
    rawCorners.push({ x: startGridX, z: endGridZ });
    rawCorners.push({ x: endGridX, z: endGridZ });
    if (Math.abs(endX - endGridX) > 2) {
      rawCorners.push({ x: endX, z: endGridZ });
    }
    rawCorners.push({ x: endX, z: endZ });
  } else {
    rawCorners.push({ x: startX, z: startGridZ });
    rawCorners.push({ x: endGridX, z: startGridZ });
    rawCorners.push({ x: endGridX, z: endGridZ });
    if (Math.abs(endZ - endGridZ) > 2) {
      rawCorners.push({ x: endX, z: startGridZ });
    }
    rawCorners.push({ x: endX, z: endZ });
  }

  const fullRoute: RoutePoint[] = [];

  const addUnique = (pt: RoutePoint) => {
    const prev = fullRoute[fullRoute.length - 1];
    if (!prev || Math.hypot(prev.x - pt.x, prev.z - pt.z) > 1.5) {
      fullRoute.push({ x: Math.round(pt.x * 10) / 10, z: Math.round(pt.z * 10) / 10 });
    }
  };

  for (let i = 0; i < rawCorners.length; i++) {
    const cur = rawCorners[i];
    if (i === 0) {
      addUnique(cur);
      continue;
    }
    const prev = rawCorners[i - 1];

    if (Math.abs(prev.x - cur.x) < 0.1) {
      const dir = cur.z > prev.z ? 1 : -1;
      const startGridIdx = Math.round(prev.z / BLOCK_SIZE);
      const endGridIdx = Math.round(cur.z / BLOCK_SIZE);

      if (startGridIdx !== endGridIdx) {
        for (let idx = startGridIdx + dir; dir > 0 ? idx <= endGridIdx : idx >= endGridIdx; idx += dir) {
          addUnique({ x: prev.x, z: idx * BLOCK_SIZE });
        }
      }
      addUnique(cur);
    } else if (Math.abs(prev.z - cur.z) < 0.1) {
      const dir = cur.x > prev.x ? 1 : -1;
      const startGridIdx = Math.round(prev.x / BLOCK_SIZE);
      const endGridIdx = Math.round(cur.x / BLOCK_SIZE);

      if (startGridIdx !== endGridIdx) {
        for (let idx = startGridIdx + dir; dir > 0 ? idx <= endGridIdx : idx >= endGridIdx; idx += dir) {
          addUnique({ x: idx * BLOCK_SIZE, z: prev.z });
        }
      }
      addUnique(cur);
    } else {
      addUnique(cur);
    }
  }

  return fullRoute;
}

/** From the median to the inner rail. */
const HW_INNER_GAP = R - HW_INNER + 0.5;

/**
 * A point saved on a former ring (640 m, then 1240 m out, now countryside
 * between the city fence and the highway) moved onto the highway as it is
 * now: same side, same place along it, same carriageway. Anywhere else (town,
 * ramps, the highway itself) the point is kept.
 */
export function liftOntoRing(x: number, z: number): RoutePoint {
  const cheb = Math.max(Math.abs(x), Math.abs(z));
  const onRamp = Math.min(Math.abs(x), Math.abs(z)) <= HW_RAMP_HALF_WIDTH + 0.5;
  if (cheb <= CITY_FENCE || onRamp) return { x, z };
  const s = getHighwayS(x, z);
  const m = getHighwayPointAtS(s, 0), o = getHighwayPointAtS(s, 1);
  const offNow = (x - m.x) * (o.x - m.x) + (z - m.z) * (o.z - m.z);
  if (offNow >= -HW_INNER_GAP) return { x, z }; // on the ring (or outside it) already
  const off = Math.max(-12, Math.min(12, cheb - (cheb < 940 ? 640 : 1240)));
  return getHighwayPointAtS(s, Math.abs(off) < 1 ? 6.6 : off);
}
