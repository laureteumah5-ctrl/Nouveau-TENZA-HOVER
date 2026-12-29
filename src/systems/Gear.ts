// The objects screwed on the boards (data/boardGear): bought once in game
// money, theirs for good, put on any of their boards, moved and taken off for
// free. Kept with each board's customisation.
import type { GameState } from '../types';
import { GEAR, GEAR_MAX, encodeGear, gearKey, gearModel, gearOf, settled, type GearId, type PlacedGear } from '../data/boardGear';
import { priceTtc, type ShopResult } from './GameRules';
import { getEffectiveStats } from '../utils/stats';
import { payCustomization } from './Supporter';

export const ownsGear = (s: GameState, id: GearId): boolean => (s.unlockedCustomizations || []).includes(gearKey(id));
/** Tax included, as the shop's other customisations. */
export const gearPrice = (s: GameState, id: GearId): number => priceTtc(s, 'customization', gearModel(id).price);

/** The board ridden, with these objects on it. */
function withGear(s: GameState, list: readonly PlacedGear[]): GameState {
  const id = s.equippedHoverboardId, now = s.boardCustomizations?.[id] || s.customization;
  const { gear: _was, ...rest } = now;
  const code = encodeGear(list), next = code ? { ...rest, gear: code } : rest;
  const done = { ...s, customization: next, boardCustomizations: { ...(s.boardCustomizations || {}), [id]: next } };
  // (without its spare battery, it holds no more than its own)
  const max = getEffectiveStats(done).totalMaxAutonomy;
  return done.currentBatteryKm > max ? { ...done, currentBatteryKm: max, hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [id]: max } } : done;
}

/** Screws an object on the board ridden (bought first if it is not theirs), or moves it there if it is on it already. */
export function screwGear(s: GameState, g: PlacedGear): ShopResult {
  const on = gearOf(s), others = on.filter((q) => q.id !== g.id);
  if (!GEAR.some((m) => m.id === g.id) || others.length >= GEAR_MAX) return { ok: false, reason: 'invalid' };
  let next = s;
  if (!ownsGear(s, g.id)) {
    // (the Supporter credit pays first, as for the other customisations)
    const paid = payCustomization(s, gearPrice(s, g.id));
    if (!paid) return { ok: false, reason: 'funds' };
    next = { ...paid.state, unlockedCustomizations: [...(s.unlockedCustomizations || []), gearKey(g.id)] };
  }
  return { ok: true, state: withGear(next, [...others, settled(g)]) };
}

/** Takes an object off the board ridden (it stays theirs). */
export function unscrewGear(s: GameState, id: GearId): GameState {
  const on = gearOf(s);
  return on.some((g) => g.id === id) ? withGear(s, on.filter((g) => g.id !== id)) : s;
}
