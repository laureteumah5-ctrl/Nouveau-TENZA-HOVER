// The description the police has of the rider (pure, tested by
// scripts/test-identity.ts): their clothes and their board, as last seen. Changed
// where no police car sees it, the rider is harder to recognise: from less
// far, after longer, and the search is given up sooner; much harder when the
// clothes and the board are both others. Changed under their eyes, nothing is
// won: the description changes too. The old look put back on, it is theirs again.
import { decodeLook, encodeLook, type CharacterLook } from '../../data/character';
import { getAccessory } from '../../data/accessories';
import { headgearOf, otherColour, sameList } from '../../systems/IdentityCard';

/** What can be seen of the rider from a car. */
export interface Appearance {
  /** The 8 colours (character.encodeLook). */
  look: string;
  /** On the head; on the back. */
  gear: number[];
  back: number[];
  /** The board: which, its lights, its pattern. */
  board: string;
}
const BACK = ['backpack', 'stabilizer'];
export function appearanceOf(look: CharacterLook, accessories: number[] | undefined, boardId: number, custom?: { customLedColor?: string | null; decalPattern?: string } | null): Appearance {
  return {
    look: encodeLook(look), gear: headgearOf(accessories), back: (accessories ?? []).filter((id) => BACK.includes(getAccessory(id)?.category ?? '')).sort((a, b) => a - b),
    board: `${boardId}|${custom?.customLedColor ?? ''}|${custom?.decalPattern ?? 'standard'}`,
  };
}

/** How much each thing counts from afar; other clothes from OTHER_CLOTHES on (a jacket alone, or two smaller things). */
const WEIGHT = { jacket: 2, pants: 1, hair: 1, skin: 1, gear: 1, back: 1, shirt: 0.5, shoes: 0.5 };
export const OTHER_CLOTHES = 2;
export function clothesGap(a: Appearance, b: Appearance): number {
  const p = decodeLook(a.look), q = decodeLook(b.look);
  let n = 0;
  if (p && q) for (const k of ['jacket', 'pants', 'hair', 'skin', 'shirt', 'shoes'] as const) if (otherColour(p[k], q[k])) n += WEIGHT[k];
  if (!sameList(a.gear, b.gear)) n += WEIGHT.gear;
  if (!sameList(a.back, b.back)) n += WEIGHT.back;
  return n;
}
/** 0: as described; 1: other clothes or another board; 2: both. */
export type Disguise = 0 | 1 | 2;
export const disguise = (known: Appearance, now: Appearance): Disguise =>
  (((clothesGap(known, now) >= OTHER_CLOTHES ? 1 : 0) + (known.board !== now.board ? 1 : 0)) as Disguise);

/** By disguise: how far they recognise the rider, how long it takes them, how long before they give up (×). */
export const RECOGNISE: Record<Disguise, { sight: number; time: number; lose: number }> = {
  0: { sight: 1, time: 1, lose: 1 },
  1: { sight: 0.6, time: 3, lose: 0.65 },
  2: { sight: 0.35, time: 8, lose: 0.4 },
};

export class PoliceDescription {
  /** As the police knows them (null: it is not after anyone). */
  known: Appearance | null = null;
  /** How far from it the rider is now. */
  level: Disguise = 0;
  private last: Appearance | null = null;

  /** Forgotten. */
  clear() {
    this.known = null;
    this.level = 0;
  }
  /** From a save: what they were described as. */
  restore(a: Appearance | null) {
    this.known = a;
    this.last = null;
  }

  /**
   * `wanted`: the police is after them; `watched`: does a police car have them
   * in view now (asked as they change: before its eyes); `recognised`: it knows it is them.
   * Says when they become someone else ('changed'), or themselves again ('back').
   */
  update(now: Appearance | undefined, wanted: boolean, watched: () => boolean, recognised: boolean): 'changed' | 'back' | null {
    if (!wanted || !now) {
      if (this.known) this.clear();
      this.last = now ?? null;
      return null;
    }
    const other = this.last !== null && this.last !== now && (this.last.look !== now.look || this.last.board !== now.board || !sameList(this.last.gear, now.gear) || !sameList(this.last.back, now.back));
    if (!this.known || recognised || (other && watched())) {
      this.known = now;
      this.last = now;
      this.level = 0;
      return null;
    }
    if (this.last === now) return null;
    const first = this.last === null, was = this.level;
    this.last = now;
    this.level = disguise(this.known, now);
    // (a game just loaded: nothing has changed now)
    return first ? null : this.level > was ? 'changed' : this.level === 0 && was > 0 ? 'back' : null;
  }
}

/** From a save (null: none, or broken). */
export function sanitizeAppearance(v: unknown): Appearance | null {
  const a = v as Appearance | null | undefined;
  if (!a || typeof a !== 'object' || !decodeLook(a.look) || typeof a.board !== 'string' || a.board.length > 60) return null;
  const ids = (l: unknown) => (Array.isArray(l) ? l.filter((n): n is number => Number.isInteger(n)).slice(0, 6) : []);
  return { look: a.look, gear: ids(a.gear), back: ids(a.back), board: a.board };
}
