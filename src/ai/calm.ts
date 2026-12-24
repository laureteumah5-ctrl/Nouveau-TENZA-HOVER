// Nobody to go round (TENZA PILOT AI): then the steering has only the line to
// follow. The same rule for the player's pilot (CoPilot), its reward and its
// lessons in the lab: the first versions swayed about their line for nothing.
import { standing } from './guard';
import type { PilotSense } from './observation';

/** Nobody near its way that the steering is for: standing, stepping in right in front, or coming the other way. */
export function alone(o: Pick<PilotSense, 'body' | 'track' | 's' | 'movers'>): boolean {
  const b = o.body, v = Math.hypot(b.vx, b.vz), far = 7 + 1.7 * v;
  return !o.movers.some((m) => {
    if (Math.hypot(m.x - b.x, m.z - b.z) > far) return false;
    const p = o.track.project(m.x, m.z, o.s, 10, far), q = o.track.at(p.s);
    if (p.s < o.s - 2 || Math.abs(p.lat) > 3 + m.hw) return false;
    // (someone walking across is waited for, not dodged; a vehicle ahead going our way is a matter of speed only)
    if (m.hw < 0.6) return standing(m) || Math.hypot(m.x - b.x, m.z - b.z) < 3 + 0.5 * v;
    return m.speed < 1 || Math.sin(m.heading) * q.hx + Math.cos(m.heading) * q.hz < 0.7;
  });
}
