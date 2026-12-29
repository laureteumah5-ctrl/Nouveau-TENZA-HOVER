// The safety distance behind whoever is in front (TENZA PILOT AI): the metres
// the player asks for (5 … 60, the game's setting), what they become at low
// speed, and what there really is. The same rule for the model's senses, its
// reward in the lab and its exam.
import type { PilotSense } from './observation';

export const DISTANCE = { min: 5, max: 60, usual: 20, npc: 10 } as const;
/** Farther than this nobody is "in front" (m). */
export const LEAD_RANGE = 90;
/** From this speed on (m/s: 20 km/h), all the metres asked for, no more and no less; under it fewer, down to a stop close behind. */
const FULL_AT = 20 / 3.6;

/** Metres to leave at speed `v` when `asked` for that many. */
export function wantedGap(asked: number, v: number): number {
  const d = Math.max(DISTANCE.min, Math.min(DISTANCE.max, asked));
  // (stopped behind someone: as the game's cruise control, LaneKeeper.followGapFor)
  const still = Math.max(2.25, Math.min(5, 2 + d * 0.05));
  return still + (d - still) * Math.min(1, Math.max(0, v) / FULL_AT);
}

/** Easing off as it comes up to somebody (m/s²); how hard they may brake all of a sudden. */
const EASE = 2.5, THEIRS = 6;
/** The last metres: this share of what is left each second. */
const LAST = 0.5;
/**
 * Speed (m/s) to ride at `gap` metres behind somebody going at `lead`, to keep
 * `want` metres: comes up to them easing off, settles at just that distance;
 * too close, it drops back without a jolt. Never faster than a board that
 * brakes at `brake` (m/s²) could stop from, were they to brake hard.
 */
export function gapSpeed(gap: number, lead: number, want: number, brake: number): number {
  const free = gap - want;
  const keep = free >= 0 ? lead + (free < EASE / LAST ** 2 ? LAST * free : Math.sqrt(2 * EASE * (free - EASE / (2 * LAST ** 2)))) : lead - Math.min(-0.6 * free, Math.max(2, lead * 0.1));
  return Math.max(0, Math.min(keep, Math.sqrt(brake * (2 * gap + (lead * lead) / THEIRS))));
}

export interface Lead { /** metres free between the two */ gap: number; /** its speed along the road (m/s) */ speed: number }

/** Whoever rides in front of us in our lane, our way: the nearest, or null. */
export function leadOf(o: Pick<PilotSense, 'body' | 'track' | 's' | 'lat' | 'movers'>): Lead | null {
  const { body: b, track: t } = o;
  let lead: Lead | null = null;
  for (const m of o.movers) {
    const straight = Math.hypot(m.x - b.x, m.z - b.z);
    if (straight > LEAD_RANGE || (lead && straight - m.hl > lead.gap + 6)) continue;
    const pos = t.project(m.x, m.z, o.s + 25, 25, LEAD_RANGE - 25), ds = pos.s - o.s;
    if (ds <= 0 || Math.abs(pos.lat - o.lat) > m.hw + 0.8) continue;
    const h = t.at(pos.s), along = Math.sin(m.heading) * h.hx + Math.cos(m.heading) * h.hz;
    // (someone crossing, or coming the other way: not a lead)
    if (along < 0.7) continue;
    const gap = Math.max(0, Math.min(ds, straight) - m.hl - 0.55);
    if (!lead || gap < lead.gap) lead = { gap, speed: m.speed * along };
  }
  return lead;
}

/** How well the distance is kept: 1 at what is asked and a bit more, 0 at 15 % too close, -1 at 30 %, down to -2 against
 *  them (every metre further back is worth something: that is what teaches to drop back); fades to 0 far behind (1.6 ×). */
export function keeping(gap: number, wanted: number): number {
  const r = gap / wanted;
  return r < 1 ? Math.max(1 - (1 - r) / 0.15, -1 - (0.7 - r) / 0.7) : Math.max(0, Math.min(1, (1.6 - r) / 0.3));
}
/** Is it following (near enough for the distance to matter)? */
export const following = (gap: number, wanted: number) => gap < 1.6 * wanted;
