// The TENZA identity card (pure, tested by scripts/test-identity.ts): made the
// first time the game is loaded, from the player's looks at that moment. The
// photo is not a picture: it is the looks as registered, drawn again whenever
// it is shown (components/IdPhoto). A police officer who checks the papers
// compares the face in front of them with it. A new photo can be made in the
// TENZA app (Me › My identity card) for a small fee, but not while wanted.
import type { GameState } from '../types';
import { DEFAULT_LOOK, cleanLook, type CharacterLook } from '../data/character';
import { getAccessory } from '../data/accessories';

export interface IdCard {
  /** TZ-1234-5678. */
  no: string;
  /** As on the photo: the looks, and what was worn on the head. */
  look: CharacterLook;
  gear: number[];
  /** The game day the photo was made. */
  day: number;
}

/** A new photo ($). */
export const RENEW_PRICE = 25;
/** At least this many of the four things an officer looks at must differ. */
export const NOT_YOU = 2;
/** What an officer compares: skin, hair, what is on the head, the jacket (shoes, trousers and gloves are not on the photo). */
export type FaceFeature = 'skin' | 'hair' | 'headgear' | 'jacket';

const HEAD = ['helmet', 'goggles', 'visor'];
/** What is worn on the head, of these accessories (always in the same order). */
export const headgearOf = (ids: number[] | undefined): number[] => (ids ?? []).filter((id) => HEAD.includes(getAccessory(id)?.category ?? '')).sort((a, b) => a - b);
/** The hair does not show under a helmet. */
const hidesHair = (gear: number[]) => gear.some((id) => getAccessory(id)?.category === 'helmet');

/** How far apart two colours are (0 … 442). */
export function colourGap(a: string, b: string): number {
  const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16);
  return Math.hypot((p >> 16) - (q >> 16), ((p >> 8) & 255) - ((q >> 8) & 255), (p & 255) - (q & 255));
}
/** Nobody tells two colours nearer than this apart. */
export const SAME_COLOUR = 40;
export const otherColour = (a: string, b: string) => colourGap(a, b) > SAME_COLOUR;
export const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);

/** What is not as on the photo. */
export function faceDiff(card: Pick<IdCard, 'look' | 'gear'>, look: CharacterLook, accessories: number[] | undefined): FaceFeature[] {
  const gear = headgearOf(accessories), out: FaceFeature[] = [];
  if (otherColour(card.look.skin, look.skin)) out.push('skin');
  // (hair under a helmet, now or on the photo: nobody can tell)
  if (!hidesHair(gear) && !hidesHair(card.gear) && otherColour(card.look.hair, look.hair)) out.push('hair');
  if (!sameList(card.gear, gear)) out.push('headgear');
  if (otherColour(card.look.jacket, look.jacket)) out.push('jacket');
  return out;
}
/** Is it the same person: one thing may have changed (a new jacket, a visor), not two. */
export const matchesCard = (card: Pick<IdCard, 'look' | 'gear'>, look: CharacterLook, accessories: number[] | undefined): boolean =>
  faceDiff(card, look, accessories).length < NOT_YOU;

/** A card number from two draws. */
export function cardNumber(rnd: () => number): string {
  const four = () => String(1000 + Math.floor(rnd() * 9000));
  return `TZ-${four()}-${four()}`;
}
const looksOf = (s: GameState) => s.characterLook ?? DEFAULT_LOOK;
/** A card with the player as they look now (their number kept when they have one). */
export function photograph(s: GameState, rnd: () => number = Math.random): IdCard {
  return { no: s.idCard?.no ?? cardNumber(rnd), look: { ...looksOf(s) }, gear: headgearOf(s.equippedAccessoryIds), day: Math.max(1, Math.floor(s.currentInGameDay || 1)) };
}
/** The first load: the card is made (a player who has one keeps it). */
export const withIdCard = (s: GameState, rnd: () => number = Math.random): GameState => (s.idCard ? s : { ...s, idCard: photograph(s, rnd) });
/** Does the player look like their card (no card: yes). */
export const looksLikeCard = (s: GameState): boolean => !s.idCard || matchesCard(s.idCard, looksOf(s), s.equippedAccessoryIds);

/** A new photo, paid: refused while the police knows the player, or without the money. */
export function renewPhoto(s: GameState): { ok: true; state: GameState } | { ok: false; reason: 'wanted' | 'funds' } {
  if (s.wanted) return { ok: false, reason: 'wanted' };
  if (s.money < RENEW_PRICE) return { ok: false, reason: 'funds' };
  return { ok: true, state: { ...s, money: Math.round((s.money - RENEW_PRICE) * 100) / 100, idCard: photograph(s) } };
}

/** From a save (null: no card yet, or a broken one: a new one is made). */
export function sanitizeIdCard(v: unknown): IdCard | null {
  const c = v as IdCard | null | undefined;
  if (!c || typeof c !== 'object' || typeof c.no !== 'string' || !/^TZ-\d{4}-\d{4}$/.test(c.no)) return null;
  const gear = headgearOf(Array.isArray(c.gear) ? c.gear.filter((n) => Number.isInteger(n)).slice(0, 6) : []);
  return { no: c.no, look: cleanLook(c.look), gear, day: Number.isFinite(c.day) ? Math.max(1, Math.min(1e7, Math.round(c.day))) : 1 };
}
