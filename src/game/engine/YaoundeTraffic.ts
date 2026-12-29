// How people drive in Yaoundé (pure): which vehicles are on which streets, how
// they use the width of the street, and the shared taxis that pull over for
// whoever waits at the roadside.
// Two in five cars are yellow shared taxis; the motorcycle taxis are few in
// the very centre (they are not let in) and everywhere in the quarters, above
// all on the earth streets; lorries and pickups on the big roads.
import type { CarType } from './CarModels';
import { YDE_PAINTS, isMoto } from './YaoundeFleet';

/** Within this of the Poste Centrale: the centre (m). */
export const YDE_CENTRE = 1300;
type Share = [CarType, number, number?];
const TAXI = 0;
/** What is met (weights; the third number: that very paint): in the centre, on the main streets, in the quarters, on their earth streets. */
const MIX: Record<'centre' | 'main' | 'quarter' | 'earth', Share[]> = {
  centre: [['corolla', 50, TAXI], ['corolla', 15], ['sedan', 9], ['suv', 12], ['minibus', 6], ['pickup', 5], ['moto', 2], ['moto2', 1]],
  main: [['corolla', 37, TAXI], ['corolla', 12], ['sedan', 5], ['suv', 8], ['minibus', 7], ['pickup', 6], ['lorry', 5], ['moto', 8], ['moto2', 8], ['moto3', 4]],
  quarter: [['corolla', 22, TAXI], ['corolla', 13], ['suv', 5], ['minibus', 3], ['pickup', 5], ['lorry', 2], ['moto', 18], ['moto2', 20], ['moto3', 12]],
  earth: [['corolla', 12, TAXI], ['corolla', 9], ['suv', 4], ['pickup', 7], ['lorry', 2], ['moto', 24], ['moto2', 25], ['moto3', 17]],
};
/** A vehicle of a street of class `k` (0 the widest), `d` metres from the centre: its type and its paint. */
export function ydeVehicle(k: number, paved: boolean, d: number, r: number, r2: number): { type: CarType; paint: number } {
  const mix = MIX[d < YDE_CENTRE ? 'centre' : k <= 3 ? 'main' : paved ? 'quarter' : 'earth'];
  let left = r * mix.reduce((s, m) => s + m[1], 0);
  for (const [type, w, own] of mix) {
    left -= w;
    if (left > 0) continue;
    const all = YDE_PAINTS[type as keyof typeof YDE_PAINTS]?.length ?? 1;
    // (a private saloon is any colour but the taxis' yellow)
    return { type, paint: own ?? (type === 'corolla' ? 1 + Math.floor(r2 * (all - 1)) : Math.floor(r2 * all)) };
  }
  return { type: 'corolla', paint: TAXI };
}
export const isTaxi = (v: { type: CarType; paint: number }): boolean => v.type === 'corolla' && v.paint === TAXI;

/** How far a vehicle may move over from its lane (m, right positive): to the street's edge, and out to pass. */
export function ydeRoom(half: number, oneway: boolean, width: number): { left: number; right: number } {
  const lane = oneway ? (half > 3.6 ? 0.9 : 0) : Math.min(2.4, half * 0.5), w = width / 2;
  return { right: Math.max(0, half - lane - w - 0.15), left: -Math.max(0, oneway ? half + lane - w - 0.15 : lane + Math.min(half * 0.55, half - w - 0.15)) };
}
/** Where on the street's width it likes to be: a motorcycle along the edge, a car in its lane. */
export const ydeHabit = (type: CarType, right: number, seed: number): number => (isMoto(type) ? Math.min(right, 0.35 + 0.9 * seed) : 0);

/** One of the others, seen from a vehicle: metres ahead (behind: negative), to the right, its speed the same way. */
export interface Seen { ahead: number; right: number; w: number; l: number; v: number }
/**
 * Something slow ahead: where to move over to get by it (m from the lane, right
 * positive), or null: stay behind. `now`: where it is on the width. A motorcycle
 * slips through any gap; a car goes round what stands at the roadside.
 */
export function ydeWayRound(me: { w: number; l: number; moto: boolean; now: number }, slow: Seen, others: Seen[], room: { left: number; right: number }): number | null {
  const gap = me.moto ? 0.35 : 0.3, need = (slow.w + me.w) / 2 + gap;
  // (left first, as one overtakes there; a motorcycle up the inside if it is narrower that way)
  const tries = [me.now + slow.right - need, ...(me.moto ? [me.now + slow.right + need] : [])];
  for (const to of tries) {
    if (to < room.left || to > room.right) continue;
    const at = to - me.now;
    const free = others.every((o) => {
      if (o === slow || Math.abs(o.right - at) > (o.w + me.w) / 2 + 0.2) return true;
      const reach = (o.l + me.l) / 2;
      // (coming the other way: far enough; the same way: beside or just ahead)
      return o.v < -0.5 ? o.ahead < -reach || o.ahead > (me.moto ? 16 : 26) - o.v * 1.4 : o.ahead < -reach - 1 || o.ahead > slow.ahead + slow.l + me.l;
    });
    if (free) return to;
  }
  return null;
}
