// Grid-based & Highway Ring routing planner for Cyber-Metropolis
// Spaced by BLOCK_SIZE = 60m on city grid, with perimeter highway loop at R = 640m.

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

export const HIGHWAY_LOOP_LENGTH = 4480 + 2 * Math.PI * 80; // ~4982.65m
export const HIGHWAY_QUARTER_LENGTH = 1120 + 0.5 * Math.PI * 80; // ~1245.66m

export const HIGHWAY_RAMPS: HighwayRamp[] = [
  // North = -z (top of the map), like the city districts and station names.
  { id: 'south', name: 'Sortie Sud (Avenue du Sud)', avenue: 'Avenue du Sud', hw: { x: 0, z: 640 }, city: { x: 0, z: 540 }, s: 560 },
  { id: 'east', name: 'Sortie Est (Avenue de l\'Est)', avenue: 'Avenue de l\'Est', hw: { x: 640, z: 0 }, city: { x: 540, z: 0 }, s: HIGHWAY_QUARTER_LENGTH + 560 },
  { id: 'north', name: 'Sortie Nord (Avenue du Nord)', avenue: 'Avenue du Nord', hw: { x: 0, z: -640 }, city: { x: 0, z: -540 }, s: 2 * HIGHWAY_QUARTER_LENGTH + 560 },
  { id: 'west', name: 'Sortie Ouest (Avenue de l\'Ouest)', avenue: 'Avenue de l\'Ouest', hw: { x: -640, z: 0 }, city: { x: -540, z: 0 }, s: 3 * HIGHWAY_QUARTER_LENGTH + 560 },
];

export function isPositionOnHighway(x: number, z: number): boolean {
  return Math.abs(x) > 580 || Math.abs(z) > 580;
}

/**
 * Projects (x, z) to nearest arc-length coordinate s in [0, HIGHWAY_LOOP_LENGTH)
 */
export function getHighwayS(x: number, z: number): number {
  const Q = HIGHWAY_QUARTER_LENGTH;
  const cornerArc = 0.5 * Math.PI * 80; // ~125.66m

  // North straight leg: Z >= 560, X between -560 and 560
  if (z >= 560 && x >= -560 && x <= 560) {
    return Math.max(0, Math.min(1120, x + 560));
  }
  // NE Corner: X > 560, Z > 560
  if (x > 560 && z > 560) {
    const angle = Math.atan2(z - 560, x - 560); // from 0 (East) to PI/2 (North)
    const angleProgress = Math.max(0, Math.min(Math.PI / 2, Math.PI / 2 - angle));
    return 1120 + angleProgress * 80;
  }
  // East straight leg: X >= 560, Z between -560 and 560
  if (x >= 560 && z <= 560 && z >= -560) {
    return Q + Math.max(0, Math.min(1120, 560 - z));
  }
  // SE Corner: X > 560, Z < -560
  if (x > 560 && z < -560) {
    const angle = Math.atan2(z - -560, x - 560); // from -PI/2 (South) to 0 (East)
    const angleProgress = Math.max(0, Math.min(Math.PI / 2, -angle));
    return Q + 1120 + angleProgress * 80;
  }
  // South straight leg: Z <= -560, X between -560 and 560
  if (z <= -560 && x <= 560 && x >= -560) {
    return 2 * Q + Math.max(0, Math.min(1120, 560 - x));
  }
  // SW Corner: X < -560, Z < -560
  if (x < -560 && z < -560) {
    const angle = Math.atan2(z - -560, x - -560); // from -PI (West) to -PI/2 (South)
    const angleProgress = Math.max(0, Math.min(Math.PI / 2, -Math.PI / 2 - angle));
    return 2 * Q + 1120 + angleProgress * 80;
  }
  // West straight leg: X <= -560, Z between -560 and 560
  if (x <= -560 && z >= -560 && z <= 560) {
    return 3 * Q + Math.max(0, Math.min(1120, z + 560));
  }
  // NW Corner: X < -560, Z > 560
  if (x < -560 && z > 560) {
    const angle = Math.atan2(z - 560, x - -560); // from PI/2 (North) to PI (West)
    const angleProgress = Math.max(0, Math.min(Math.PI / 2, Math.PI - angle));
    return 3 * Q + 1120 + angleProgress * 80;
  }

  return 0;
}

/**
 * Returns the 2D point (x, z) on the highway for a given arc length s.
 * laneOffset > 0 = outer carriageway (right-hand side in the +s direction)
 */
export function getHighwayPointAtS(sNorm: number, laneOffset: number = HW_ROUTE_LANE): RoutePoint {
  let s = ((sNorm % HIGHWAY_LOOP_LENGTH) + HIGHWAY_LOOP_LENGTH) % HIGHWAY_LOOP_LENGTH;
  const Q = HIGHWAY_QUARTER_LENGTH;
  const cornerArc = 0.5 * Math.PI * 80;

  // Leg 0: North
  if (s <= 1120) {
    return { x: -560 + s, z: 640 + laneOffset };
  }
  // Corner 0: NE
  if (s <= 1120 + cornerArc) {
    const frac = (s - 1120) / 80;
    const angle = Math.PI / 2 - frac;
    return {
      x: 560 + (80 + laneOffset) * Math.cos(angle),
      z: 560 + (80 + laneOffset) * Math.sin(angle),
    };
  }
  // Leg 1: East
  if (s <= Q + 1120) {
    const ds = s - Q;
    return { x: 640 + laneOffset, z: 560 - ds };
  }
  // Corner 1: SE
  if (s <= Q + 1120 + cornerArc) {
    const frac = (s - (Q + 1120)) / 80;
    const angle = 0 - frac;
    return {
      x: 560 + (80 + laneOffset) * Math.cos(angle),
      z: -560 + (80 + laneOffset) * Math.sin(angle),
    };
  }
  // Leg 2: South
  if (s <= 2 * Q + 1120) {
    const ds = s - 2 * Q;
    return { x: 560 - ds, z: -640 - laneOffset };
  }
  // Corner 2: SW
  if (s <= 2 * Q + 1120 + cornerArc) {
    const frac = (s - (2 * Q + 1120)) / 80;
    const angle = -Math.PI / 2 - frac;
    return {
      x: -560 + (80 + laneOffset) * Math.cos(angle),
      z: -560 + (80 + laneOffset) * Math.sin(angle),
    };
  }
  // Leg 3: West
  if (s <= 3 * Q + 1120) {
    const ds = s - 3 * Q;
    return { x: -640 - laneOffset, z: -560 + ds };
  }
  // Corner 3: NW
  const frac = (s - (3 * Q + 1120)) / 80;
  const angle = Math.PI - frac;
  return {
    x: -560 + (80 + laneOffset) * Math.cos(angle),
    z: 560 + (80 + laneOffset) * Math.sin(angle),
  };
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

    // 2. Off-ramp descent segment from highway R=640 to city avenue R=540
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
