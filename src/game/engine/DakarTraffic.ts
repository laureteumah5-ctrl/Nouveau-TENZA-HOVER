// What drives in Dakar (pure): the yellow-and-black taxis everywhere, the cars
// rapides and Ndiaga Ndiaye on the main streets, motorcycle taxis, and horse
// carts in the quarters, never in the centre of the Plateau nor on the highway.
import type { CarType } from './CarModels';
import { YDE_PAINTS } from './YaoundeFleet';

/** Within this of the Place de l'Indépendance: the Plateau (m). */
export const DKR_CENTRE = 1500;
type Share = [CarType, number];
const MIX: Record<'centre' | 'main' | 'quarter' | 'sand', Share[]> = {
  centre: [['dktaxi', 38], ['sedan', 16], ['suv', 18], ['corolla', 8], ['pickup', 6], ['carrapide', 4], ['ndiaga', 3], ['moto2', 7]],
  main: [['dktaxi', 26], ['corolla', 10], ['suv', 10], ['sedan', 6], ['carrapide', 12], ['ndiaga', 12], ['lorry', 6], ['pickup', 6], ['moto', 6], ['moto2', 5], ['charrette', 1]],
  quarter: [['dktaxi', 22], ['corolla', 12], ['sedan', 6], ['suv', 5], ['carrapide', 8], ['ndiaga', 5], ['pickup', 8], ['moto', 13], ['moto2', 13], ['charrette', 8]],
  sand: [['dktaxi', 10], ['corolla', 8], ['pickup', 14], ['lorry', 4], ['moto', 20], ['moto2', 20], ['charrette', 24]],
};
/** A vehicle of a street of class `k` (0 the widest), `d` metres from the Plateau's centre: its type and its paint. */
export function dakarVehicle(k: number, paved: boolean, d: number, r: number, r2: number): { type: CarType; paint: number } {
  const mix = MIX[!paved ? 'sand' : d < DKR_CENTRE ? 'centre' : k <= 3 ? 'main' : 'quarter'];
  let left = r * mix.reduce((s, m) => s + m[1], 0), type: CarType = 'dktaxi';
  for (const [t, w] of mix) {
    left -= w;
    if (left > 0) continue;
    type = t;
    break;
  }
  const all = YDE_PAINTS[type as keyof typeof YDE_PAINTS]?.length ?? 1;
  // (a private saloon is any colour but the taxis' yellow)
  return { type, paint: type === 'corolla' ? 1 + Math.floor(r2 * (all - 1)) : Math.floor(r2 * all) };
}
