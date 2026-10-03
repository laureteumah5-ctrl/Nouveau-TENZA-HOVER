// Traffic light timing shared by the rendered signals, the traffic AI, the
// pedestrians and the autopilot (pure function of time, so every system sees
// the same colour), and the STOP signs of the junctions without lights.
//
// Fixed-time plan like an urban junction controller:
//   north-south green 20 s → amber 3 s → all red 2 s →
//   east-west green 20 s → amber 3 s → all red 2 s   (50 s cycle)
// Junctions are coordinated in a "green wave": at the traffic speed (≈ 42 km/h)
// a vehicle travelling south or east keeps meeting green lights, the other
// directions get the usual mix. Pedestrians start crossing only while the
// cross traffic still has enough red time left for them to reach the far kerb.
//
// Junctions without lights are on the ring road round the city (|x| or |z| =
// 600). The ring road has priority: the streets that meet it, and the highway
// ramps that carry on from the four avenues, have a STOP sign. Its corners
// are bends (nobody stops).
import { CITY_HALF } from '../../data/world';

export const SIGNAL_GREEN = 20; // s
export const SIGNAL_AMBER = 3; // s
export const SIGNAL_ALL_RED = 2; // s
const PHASE = SIGNAL_GREEN + SIGNAL_AMBER + SIGNAL_ALL_RED; // one direction
export const SIGNAL_CYCLE = PHASE * 2; // seconds
/** Speed of the green wave (m/s). */
export const SIGNAL_WAVE_SPEED = 11.7;

export type SignalColor = 'green' | 'yellow' | 'red';

/** Position of intersection (ix, iz) in its cycle at `time` (0 … SIGNAL_CYCLE). */
function cycleTime(ix: number, iz: number, time: number): number {
  const offset = -(ix + iz) / SIGNAL_WAVE_SPEED;
  return (((time + offset) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
}

/** Colour seen by traffic moving along the given axis at intersection (ix, iz). */
export function getSignal(ix: number, iz: number, axis: 'ns' | 'ew', time: number): SignalColor {
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE; // east-west runs half a cycle later
  if (local < SIGNAL_GREEN) return 'green';
  if (local < SIGNAL_GREEN + SIGNAL_AMBER) return 'yellow';
  return 'red';
}

/** Seconds before the colour seen along `axis` changes. */
export function signalTimeLeft(ix: number, iz: number, axis: 'ns' | 'ew', time: number): number {
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE;
  if (local < SIGNAL_GREEN) return SIGNAL_GREEN - local;
  if (local < SIGNAL_GREEN + SIGNAL_AMBER) return SIGNAL_GREEN + SIGNAL_AMBER - local;
  return SIGNAL_CYCLE - local;
}

/** Seconds before traffic along `axis` gets the green light (0 while it is green). */
export function timeToGreen(ix: number, iz: number, axis: 'ns' | 'ew', time: number): number {
  const t = cycleTime(ix, iz, time);
  const local = axis === 'ns' ? t : (t + PHASE) % SIGNAL_CYCLE;
  return local < SIGNAL_GREEN ? 0 : SIGNAL_CYCLE - local;
}

/** Junction (ix, iz) controlled by traffic lights (every junction inside the ring road). */
export function hasSignal(ix: number, iz: number): boolean {
  return Math.abs(ix) < CITY_HALF - 0.5 && Math.abs(iz) < CITY_HALF - 0.5;
}

/** STOP sign for traffic moving along `axis` ('ns' = along z) at junction (ix, iz). */
export function hasStopSign(ix: number, iz: number, axis: 'ns' | 'ew'): boolean {
  const ex = Math.abs(ix) >= CITY_HALF - 0.5, ez = Math.abs(iz) >= CITY_HALF - 0.5;
  if (ex === ez) return false; // lights inside, bends at the corners
  return ez ? axis === 'ns' : axis === 'ew';
}

export interface StopApproach {
  ix: number;
  iz: number;
  /** Heading of the traffic that stops (forward = (sin h, cos h)). */
  heading: number;
  /** Coming off a highway ramp (outside the city) rather than from a street. */
  ramp: boolean;
}

/** Every approach with a STOP sign: 76 streets meeting the ring road + the 4 ramps. */
export function stopApproaches(): StopApproach[] {
  const out: StopApproach[] = [];
  const H = CITY_HALF;
  for (let k = -H + 60; k <= H - 60; k += 60) {
    for (const sg of [1, -1]) {
      // Junction on the south (+z) / north (-z) side: the street runs along z
      out.push({ ix: k, iz: sg * H, heading: sg > 0 ? 0 : Math.PI, ramp: false });
      if (k === 0) out.push({ ix: 0, iz: sg * H, heading: sg > 0 ? Math.PI : 0, ramp: true });
      // East (+x) / west (-x) side: the street runs along x
      out.push({ ix: sg * H, iz: k, heading: sg > 0 ? Math.PI / 2 : -Math.PI / 2, ramp: false });
      if (k === 0) out.push({ ix: sg * H, iz: 0, heading: sg > 0 ? -Math.PI / 2 : Math.PI / 2, ramp: true });
    }
  }
  return out;
}
