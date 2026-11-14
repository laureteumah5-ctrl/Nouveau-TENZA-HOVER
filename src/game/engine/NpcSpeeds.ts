// How fast each NPC goes on the roads (pure): everyone has a temper of their
// own — calm, steady or in a hurry — so the cars, the cyclists and the
// hoverboarders of a street do not all move at the same speed. Never above
// what the signs allow by more than a few km/h.

export type Temper = 'calm' | 'steady' | 'hurried';
/** One in four is calm, one in five in a hurry. */
export function temperOf(r: number): Temper {
  return r < 0.25 ? 'calm' : r < 0.8 ? 'steady' : 'hurried';
}

export type CarKind = 'taxi' | 'police' | 'sedan' | 'suv' | 'van';
export type RoadKind = 'city' | 'highway' | 'erables';

/** Range of cruising speeds (m/s) of a temper on a kind of road. */
const CAR_RANGE: Record<RoadKind, Record<Temper, [number, number]>> = {
  // 50 km/h streets: 30 … 36, 37 … 45, 46 … 52 km/h
  city: { calm: [8.3, 10], steady: [10.3, 12.5], hurried: [12.8, 14.4] },
  // 110 km/h highway: 80 … 92, 94 … 106, 108 … 116 km/h
  highway: { calm: [22.2, 25.6], steady: [26.1, 29.4], hurried: [30, 32.2] },
  // 30 km/h neighbourhood: 18 … 23, 24 … 28, 28 … 31 km/h
  erables: { calm: [5, 6.4], steady: [6.6, 7.8], hurried: [7.8, 8.6] },
};

/**
 * Cruising speed (m/s) of a car: `r1` picks its driver's temper, `r2` the
 * speed within that temper's range (both 0 … 1). Vans are a little slower,
 * taxis a little brisker, the police never dawdles. `leftLane`: the fast lane
 * of the highway is not for the calm.
 */
export function carCruise(kind: CarKind, road: RoadKind, r1: number, r2: number, leftLane = false): number {
  let t = temperOf(r1);
  if (kind === 'police' && t === 'calm') t = 'steady';
  if (leftLane && t === 'calm') t = 'steady';
  const [a, b] = CAR_RANGE[road][t];
  const k = kind === 'van' ? 0.93 : kind === 'taxi' ? 1.03 : 1;
  return (a + (b - a) * r2) * k + (leftLane ? 1.2 : 0);
}

/** Cruising speed (m/s) of a cyclist: 13 to 27 km/h. */
export function cyclistCruise(r1: number, r2: number): number {
  const t = temperOf(r1);
  const [a, b] = t === 'calm' ? [3.6, 4.6] : t === 'steady' ? [4.8, 6.2] : [6.4, 7.5];
  return a + (b - a) * r2;
}

/**
 * Cruising speed (m/s) of an NPC on a hoverboard that can do `topKmh`:
 * a share of what the board can do (45 … 90 %), capped by the road (km/h).
 */
export function riderCruise(topKmh: number, capKmh: number, r1: number, r2: number): number {
  const t = temperOf(r1);
  const [a, b] = t === 'calm' ? [0.45, 0.58] : t === 'steady' ? [0.6, 0.76] : [0.78, 0.9];
  return Math.max(2.5, Math.min(topKmh * (a + (b - a) * r2), capKmh * (t === 'calm' ? 0.8 : t === 'steady' ? 0.94 : 1)) / 3.6);
}
