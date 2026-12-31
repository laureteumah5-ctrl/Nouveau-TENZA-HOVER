// How fast each NPC goes on the roads (pure): everyone has a temper of their
// own — calm, steady or in a hurry — so the cars, the cyclists and the
// hoverboarders of a street do not all move at the same speed. Any speed
// within the range of the road: 60 … 200 km/h on the highway (the calm and
// the steady in its right lane, up to 110; those in a hurry in its left lane,
// 115 … 200), 20 … 50 in town, 10 … 30 in Les Érables.

export type Temper = 'calm' | 'steady' | 'hurried';
/** One in four is calm, one in five in a hurry. */
export function temperOf(r: number): Temper {
  return r < 0.25 ? 'calm' : r < 0.8 ? 'steady' : 'hurried';
}

export type CarKind = 'taxi' | 'police' | 'sedan' | 'suv' | 'van' | 'corolla' | 'minibus' | 'pickup' | 'lorry' | 'moto' | 'moto2' | 'moto3' | 'dktaxi' | 'carrapide' | 'ndiaga' | 'charrette';
export type RoadKind = 'city' | 'highway' | 'erables' | 'mountain';

/** Range of cruising speeds (m/s) of a temper on a kind of road. */
const CAR_RANGE: Record<RoadKind, Record<Temper, [number, number]>> = {
  // the streets: 20 … 30, 30 … 41, 41 … 50 km/h
  city: { calm: [5.56, 8.3], steady: [8.3, 11.4], hurried: [11.4, 13.89] },
  // the highway: 60 … 85, 85 … 108 (the right lane, 6 … 110), 115 … 200 km/h (the left lane, 110 … 220)
  highway: { calm: [16.67, 23.6], steady: [23.6, 30], hurried: [31.94, 55.56] },
  // the neighbourhood: 10 … 17, 17 … 24, 24 … 30 km/h
  erables: { calm: [2.78, 4.7], steady: [4.7, 6.7], hurried: [6.7, 8.33] },
  // the mountain road: 40 … 52, 52 … 63, 63 … 70 km/h (slower in the hairpins and on the snow)
  mountain: { calm: [11.1, 14.4], steady: [14.4, 17.5], hurried: [17.5, 19.44] },
};
/** Slowest and fastest an NPC drives on each kind of road (km/h). */
export const NPC_SPEED_KMH: Record<RoadKind, [number, number]> = { city: [20, 50], highway: [60, 200], erables: [10, 30], mountain: [40, 70] };

/**
 * Cruising speed (m/s) of a car: `r1` picks its driver's temper, `r2` the
 * speed within that temper's range (both 0 … 1). Vans are a little slower,
 * taxis a little brisker, the police never dawdles. `fastLane`: the fast lane
 * is not for the calm (the highway's left lane: from 112 km/h, see laneForCruise).
 */
export function carCruise(kind: CarKind, road: RoadKind, r1: number, r2: number, fastLane = false): number {
  const leftLane = fastLane;
  let t = temperOf(r1);
  if (kind === 'police' && t === 'calm') t = 'steady';
  if (leftLane && t === 'calm') t = 'steady';
  // (the highway's left lane: 110 km/h and more, only those in a hurry)
  if (leftLane && road === 'highway') t = 'hurried';
  const [a, b] = CAR_RANGE[road][t];
  const k = kind === 'van' ? 0.93 : kind === 'taxi' ? 1.03 : 1;
  const [lo, hi] = NPC_SPEED_KMH[road];
  const v = Math.max(lo / 3.6, Math.min(hi / 3.6, (a + (b - a) * r2) * k + (leftLane ? 1.2 : 0)));
  // (the highway: never between the two lanes' speeds — up to 108 in the right lane, from 112 in the left one)
  if (road === 'highway') return t === 'hurried' ? Math.max(112 / 3.6, v) : Math.min(108 / 3.6, v);
  return v;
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

/**
 * Which lane of a two-lane carriageway a car keeps to, from its cruising
 * speed (m/s). The highway: the right lane from 6 to 110 km/h, the left lane
 * from 110 to 220. In town (the game's rule): the slow ones on the left, the
 * fast ones on the right (slow: under 35 km/h).
 */
export function laneForCruise(cruise: number, road: RoadKind): 'left' | 'right' {
  // (the highway: the right lane up to 110 km/h, the left lane from 110)
  if (road === 'highway') return cruise * 3.6 >= 110 ? 'left' : 'right';
  const [lo, hi] = NPC_SPEED_KMH[road];
  return cruise * 3.6 < (lo + hi) / 2 ? 'left' : 'right';
}

/**
 * Highest speed (m/s) through a bend of radius r (m) on a road whose grip is
 * `grip` (1 dry … ~0.5 packed snow): what a calm driver accepts sideways
 * (2.6 m/s² dry), never under 4 m/s.
 */
export function bendSpeed(r: number, grip = 1): number {
  return Math.max(4, Math.sqrt(2.6 * grip * Math.max(1, r)));
}
