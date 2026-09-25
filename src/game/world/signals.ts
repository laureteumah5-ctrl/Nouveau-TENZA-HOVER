// Traffic light timing shared by the rendered signals and the traffic AI.
import { hash2 } from '../../data/world';

export const SIGNAL_CYCLE = 26; // seconds
const NS_GREEN_END = 11;
const NS_YELLOW_END = 13;
const EW_GREEN_END = 24;

export type SignalColor = 'green' | 'yellow' | 'red';

/** Colour seen by traffic moving along the given axis at intersection (ix, iz). */
export function getSignal(ix: number, iz: number, axis: 'ns' | 'ew', time: number): SignalColor {
  const offset = hash2(ix, iz, 3) * SIGNAL_CYCLE;
  const t = (((time + offset) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  if (axis === 'ns') {
    if (t < NS_GREEN_END) return 'green';
    if (t < NS_YELLOW_END) return 'yellow';
    return 'red';
  }
  if (t < NS_YELLOW_END) return 'red';
  if (t < EW_GREEN_END) return 'green';
  return 'yellow';
}
