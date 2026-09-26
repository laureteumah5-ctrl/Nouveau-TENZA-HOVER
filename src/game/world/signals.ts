// Traffic light timing shared by the rendered signals, the traffic AI, the
// pedestrians and the autopilot (pure function of time, so every system sees
// the same colour).
//
// Fixed-time plan like an urban junction controller:
//   north-south green 20 s → amber 3 s → all red 2 s →
//   east-west green 20 s → amber 3 s → all red 2 s   (50 s cycle)
// Junctions are coordinated in a "green wave": at the traffic speed (≈ 42 km/h)
// a vehicle travelling south or east keeps meeting green lights, the other
// directions get the usual mix. Pedestrians start crossing only while the
// cross traffic still has enough red time left for them to reach the far kerb.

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
