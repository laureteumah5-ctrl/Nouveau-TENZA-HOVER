// HoverHome (the phone's app): the homes for sale in the Quartier des Cèdres,
// bought with the player's money, sold back at 80 % of their price, one home
// at a time, each home to one player only (the server's register: homeRegister.ts). Pure (no React, no three.js), tested by scripts/test-hoverhome.ts.
import type { GameState } from '../types';
import { RES_HOMES, RES_HOMES_FOR_SALE, homeToLocal, type ResHome } from '../data/residentialLots';
import { resWorld } from '../data/residential';
import { planOf } from '../data/homePlan';

/** Sold back at this share of the price. */
export const HOME_SELL_BACK = 0.8;

/** The previews of the model, shown by every listing (public/homes). */
export const HOME_PREVIEWS = [
  { id: 'facade', src: 'homes/facade.webp' },
  { id: 'trois_quarts', src: 'homes/trois-quarts.webp' },
  { id: 'coupe', src: 'homes/coupe.webp' },
  { id: 'sejour', src: 'homes/sejour.webp' },
  { id: 'garage', src: 'homes/garage.webp' },
  { id: 'plan_rdc', src: 'homes/plan-rdc.webp' },
  { id: 'plan_etage', src: 'homes/plan-etage.webp' },
] as const;

export const homeById = (id: number | null | undefined): ResHome | null => (id === null || id === undefined ? null : RES_HOMES[id] ?? null);
/** The player's home, or null. */
export const ownedHome = (s: GameState): ResHome | null => homeById(s.ownedHome);
/** The homes one can buy: those for sale, the cheapest first (the player's own and the other players' left out). */
export const homesForSale = (s: GameState, taken?: ReadonlySet<number>): ResHome[] => RES_HOMES_FOR_SALE.filter((h) => h.id !== s.ownedHome && !taken?.has(h.id)).sort((a, b) => a.price - b.price || a.id - b.id);
/** What a home is sold back for. */
export const sellBackPrice = (h: ResHome) => Math.round(h.price * HOME_SELL_BACK);

/** In front of its door, on the path (world): where « Go there » leads. */
export function homeDoorstep(h: ResHome): { x: number; z: number } {
  const p = planOf(h), l = homeToLocal(h, p.pathX, h.d / 2 + 3);
  return resWorld(l.x, l.z);
}

export type BuyRefusal = 'not_for_sale' | 'money' | 'own_one';
export function buyHome(s: GameState, id: number): { state: GameState; home: ResHome } | { reason: BuyRefusal } {
  const h = homeById(id);
  if (!h || !h.forSale || s.ownedHome === id) return { reason: 'not_for_sale' };
  if (ownedHome(s)) return { reason: 'own_one' };
  if (s.money < h.price) return { reason: 'money' };
  return { state: { ...s, money: s.money - h.price, ownedHome: id }, home: h };
}

export function sellHome(s: GameState): { state: GameState; home: ResHome; amount: number } | null {
  const h = ownedHome(s);
  if (!h) return null;
  const amount = sellBackPrice(h);
  return { state: { ...s, money: s.money + amount, ownedHome: null }, home: h, amount };
}

/** Another player had it first (bought on both sides before the register): taken back, paid back in full. */
export function loseHome(s: GameState): { state: GameState; home: ResHome; amount: number } | null {
  const h = ownedHome(s);
  return h ? { state: { ...s, money: s.money + h.price, ownedHome: null }, home: h, amount: h.price } : null;
}
