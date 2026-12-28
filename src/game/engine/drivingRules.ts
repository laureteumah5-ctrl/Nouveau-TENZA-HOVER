// How the autopilot keeps its distance, shared with the cars of the traffic
// (TrafficSystem): they see as far ahead as it does and slow down the same way.

/** How far ahead to look at speed `v` (m/s): what it takes to stop, with some to spare (m). */
export const lookAhead = (v: number) => (v * v) / 5 + 30;

/**
 * Speed (m/s) allowed `gap` metres behind somebody riding at `lead`, wanting
 * `need` metres. Settles on their speed at the right gap, no pumping: the
 * braking profile (2.5 m/s²) eases off near it (the last metres count less:
 * free²/(free + 4)), so no jolt at the end of a queue.
 */
export function followSpeed(gap: number, lead: number, need: number): number {
  const free = gap - need;
  return free > 0 ? Math.sqrt(lead * lead + 2 * 2.5 * ((free * free) / (free + 4))) : Math.max(0, lead + 0.7 * free);
}
