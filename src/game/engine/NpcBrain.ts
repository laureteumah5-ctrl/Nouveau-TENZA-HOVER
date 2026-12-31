// The city's people as individuals: what makes each ambient NPC someone of
// their own (pure functions, no three.js; tested in scripts/test-npc.ts).
//
// - Outfit: skin, clothes, hair, shoes, bag, headband, helmet, bike, from the
//   NPC's id (the same in every game of a shared world): continuous colours,
//   so no two people in the street are dressed the same.
// - Persona: a first name and a temper: pace, patience at the red lights, a
//   taste for detours, curiosity, where they like to go (home, work, the
//   TENZA Store, their car, the park), when a hoverboarder goes to charge.
// - Goal: where they are going now (a door of a house or a building, a TENZA
//   Store, their car in a TENZA car park, a park, a block further on; riders:
//   a junction across town or a kerbside charging post).
// - Way there: walkers plan block by block (which corner, which street to
//   cross), wait for the light as long as their patience lasts and otherwise
//   cross the other way or take a detour; riders choose the turn at each
//   junction that brings them nearer, with their own habits. Two people going
//   to the same place rarely take the same way.
import { CITY_WASH_DRIVES, type WashDrive } from '../../data/washDrive';
import type { HairStyle } from './PeopleModels';
import { BLOCK_COORDS, BLOCK_SIZE, CITY_HALF, getDistrict, isParkBlock } from '../../data/world';
import { doorsOf, type Door } from '../../data/cityLots';
import { TENZA_STORES, toWorld, type TenzaStoreDef } from '../../data/store';
import { LOT_GATE, TENZA_LOTS, lotToWorld, parkedCars, type TenzaLotDef } from '../../data/parking';
import { CURB_CHARGERS, CURB_POST_ALONG, CURB_POST_OFFSET } from '../../data/curbChargers';
import type { ChargingStationDef } from '../../data/stations';

export type NpcKind = 'walker' | 'jogger' | 'cyclist' | 'hoverboarder';

// ---------------------------------------------------------------------------------------------
// Hash, colours
// ---------------------------------------------------------------------------------------------
/** Deterministic hash of (id, k) in [0, 1). */
export function hash01(id: number, k: number): number {
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** HSL (h 0 … 1, s, l) → 0xRRGGBB (sRGB). */
export function hsl(h: number, s: number, l: number): number {
  h = ((h % 1) + 1) % 1;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** Mix of two 0xRRGGBB colours (t = 0: a, 1: b). */
export function mixHex(a: number, b: number, t: number): number {
  const c = (sh: number) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t);
  return (c(16) << 16) | (c(8) << 8) | c(0);
}

/** A colour a little lighter (k > 0) or darker (k < 0). */
function shade(hex: number, k: number): number {
  return k >= 0 ? mixHex(hex, 0xffffff, k) : mixHex(hex, 0x000000, -k);
}

/** One of `list` by weight, with r in [0, 1). */
function weighted<T>(list: readonly [T, number][], r: number): T {
  let total = 0;
  for (const [, w] of list) total += w;
  let x = r * total;
  for (const [v, w] of list) {
    x -= w;
    if (x < 0) return v;
  }
  return list[list.length - 1][0];
}

// ---------------------------------------------------------------------------------------------
// Outfit
// ---------------------------------------------------------------------------------------------
export interface Outfit {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
  sole: number;
  style: HairStyle;
  sleeves: 'long' | 'short';
  /** Colours of what they wear or ride (null: none). */
  pack: number | null;
  headband: number | null;
  helmet: number | null;
  bike: number | null;
  /** Woman's / man's body: the one of their name. */
  body: 'f' | 'm';
  /** Second colour of the clothes, and what the shader paints (styleCode); height against the model's. */
  accent: number;
  code: number;
  size: number;
  /** A long skirt (its cloth's colour); a load carried on the head (its basin's colour). */
  skirt?: number;
  load?: number;
  /** Senegal: a boubou, a headwrap, a kufi (their colours). */
  robe?: number;
  wrap?: number;
  kufi?: number;
}

/** What the shader paints: clothes 0 plain, 1 open jacket, 2 stripes, 3 print, 4 shirt, 5 two colours, 6 quilted jacket; eyes 0-3; shoes 0-3. */
export function styleCode(o: { clothes: number; woman: boolean; beard: boolean; eyes: number; shoes: number; seed: number }): number {
  return o.clothes + (o.woman ? 8 : 0) + (o.beard ? 16 : 0) + o.eyes * 32 + o.shoes * 128 + Math.min(0.95, Math.max(0, o.seed));
}

/** Skin tones, light to dark: a person's is somewhere between two neighbours. */
const SKIN_TONES = [0xffe0c4, 0xf3c9a0, 0xe8b384, 0xd29a6c, 0xb87a4b, 0x8d5524, 0x6b3e1f, 0x4a2a16];
/** Plain colours of clothes (white, beige, greys, black, navy, olive, burgundy, camel…). */
const NEUTRALS = [0xf5f5f4, 0xe7e2d6, 0xd6c7a8, 0xb8bcc4, 0x7b818c, 0x4b5563, 0x262b33, 0x121417, 0x1e3a5f, 0x4a5a2f, 0x6b1f2a, 0x9a6a3e];
const HAIR_NATURAL: [number, number][] = [
  [0x120b08, 20], [0x1b120c, 18], [0x2b1b12, 16], [0x4a2c19, 12], [0x6b4423, 9], [0x8a5a2b, 6], [0x8d3b1f, 3], [0xb5541c, 2],
  [0xa67b40, 4], [0xd2b06c, 4], [0xe8dcc0, 1.5], [0x9ca3af, 3], [0xd9dce1, 2],
];
const HAIR_DYED = [0xf472b6, 0x3b82f6, 0x8b5cf6, 0x14b8a6, 0xdc2626, 0x22c55e, 0xf59e0b];
/** Hair styles, by body (hoverboarders and walkers alike: a rider who parks walks on as the same person). */
const HAIR_OF: Record<'f' | 'm', Record<NpcKind, HairStyle[]>> = {
  f: {
    walker: ['long', 'bun', 'long', 'afro', 'long', 'bun'],
    jogger: ['bun', 'long', 'bun', 'afro'],
    cyclist: ['long'],
    hoverboarder: ['long', 'bun', 'long', 'afro', 'long', 'bun'],
  },
  m: {
    walker: ['short', 'short', 'cap', 'short', 'afro', 'short'],
    jogger: ['short', 'afro', 'short', 'short'],
    cyclist: ['short'],
    hoverboarder: ['short', 'short', 'cap', 'short', 'afro', 'short'],
  },
};

/** Skin, light to dark, of the people of Yaoundé; the colours of the wax cloths; of the football shirts (shirt, stripes). */
const YDE_SKIN = [0x86542f, 0x6f4326, 0x5c361e, 0x4b2a17, 0x3a2012, 0x2c180e];
const WAX = [0xd9641e, 0x1f6fa8, 0xc7a01c, 0xb02a4c, 0x2f7d4f, 0x5b2f86, 0xe0b23a, 0x16838f, 0xa83a1e, 0x24417f];
const SHIRTS_YDE: [number, number][] = [[0x0b7a3e, 0xd8231f], [0x0b7a3e, 0xf2c419], [0xb3122a, 0x1d3f8f], [0xf4f4f0, 0x1d2430], [0xc8102e, 0xf4f4f0], [0x2f6fc4, 0xf4f4f0]];
/**
 * What someone of Yaoundé wears: wax cloths for many women (a blouse and a long
 * skirt of the same cloth), shirts, T-shirts, the national team's, the light
 * blue and khaki of the schools in the daytime; some carry a basin on their head.
 */
export function outfitYde(id: number, kind: NpcKind): Outfit {
  const o = outfitOf(id, kind), r = (k: number) => hash01(id, k), f = o.body === 'f';
  const st = r(0) * (YDE_SKIN.length - 1), si = Math.floor(st), seed = r(99) * 0.95;
  o.skin = mixHex(YDE_SKIN[si], YDE_SKIN[Math.min(YDE_SKIN.length - 1, si + 1)], st - si);
  o.hair = f && r(30) < 0.16 ? shade(0x4a1f14, r(31) * 0.3) : shade(0x120d0a, r(33) * 0.12);
  o.style = f ? (['bun', 'long', 'afro', 'short', 'bun', 'long'] as const)[Math.floor(r(3) * 6)] : (['short', 'short', 'short', 'cap', 'short'] as const)[Math.floor(r(3) * 5)];
  o.pack = kind !== 'jogger' && r(5) < 0.14 ? o.pack ?? 0x262b33 : null;
  const wear = (clothes: number, shoes: number) => { o.code = styleCode({ clothes, woman: f, beard: !f && r(96) < 0.22, eyes: 0, shoes, seed }); };
  // (warm all the year: short sleeves for nearly everyone)
  o.sleeves = kind !== 'cyclist' && r(4) < 0.78 ? 'short' : 'long';
  if (kind === 'walker' && r(7) < 0.13) {
    // from school, smaller
    const boys = r(8) < 0.5;
    [o.shirt, o.pants] = boys ? [0x9fc0de, 0x1f2f55] : [0xc9b27c, 0xb09a63];
    if (f) o.skirt = o.pants;
    o.sleeves = 'short';
    o.pack = [0x1c2a4a, 0x8a1f2b, 0x23262c, 0x2f6b3c][Math.floor(r(9) * 4)];
    o.size = 0.74 + r(100) * 0.17;
    wear(4, 0);
  } else if (f && kind === 'walker' && r(6) < 0.62) {
    const cloth = WAX[Math.floor(r(14) * WAX.length)];
    o.shirt = cloth;
    o.pants = o.skin;
    o.skirt = r(15) < 0.75 ? cloth : WAX[Math.floor(r(16) * WAX.length)];
    o.accent = [0xf4e6bc, 0x1c1a24, 0xf2c419][Math.floor(r(17) * 3)];
    o.pack = null;
    if (r(18) < 0.3) o.load = [0x3b7fc4, 0xc8372d, 0x9aa3a8, 0x3f8f4a, 0xe0b23a][Math.floor(r(19) * 5)];
    wear([2, 3, 5, 0][Math.floor(r(90) * 4)], 2);
  } else if (!f && r(6) < 0.2) {
    [o.shirt, o.accent] = SHIRTS_YDE[Math.floor(r(14) * SHIRTS_YDE.length)];
    wear(r(15) < 0.5 ? 2 : 5, 1);
  } else {
    if (!f && r(6) > 0.9) o.shirt = o.pants = WAX[Math.floor(r(14) * WAX.length)]; // a man's wax suit
    wear(o.sleeves === 'long' ? 4 : [0, 4, 3, 2, 0][Math.floor(r(90) * 5)], Math.floor(r(98) * 3));
  }
  return o;
}

/** Bazin and cotton of the boubous; the national team's shirts (shirt, stripes). */
const BAZIN = [0xf2efe6, 0x8fb7dd, 0x23458c, 0x6b2a6e, 0x1f7a6a, 0xc9a23a, 0x8c2f39, 0xd8c7a3, 0x2e2f36];
const SHIRTS_DKR: [number, number][] = [[0xf4f4f0, 0x0b7a3e], [0x0b7a3e, 0xf2c419], [0xf4f4f0, 0xc8102e], [0x0b7a3e, 0xc8102e]];
/**
 * What someone of Dakar wears: boubous (with a headwrap for most women, a kufi
 * for many men), wax skirts, the national team's shirt, everyday clothes;
 * pupils in the daytime. Riders and joggers as in Yaoundé.
 */
export function outfitDkr(id: number, kind: NpcKind): Outfit {
  const o = outfitYde(id, kind), r = (k: number) => hash01(id, k), f = o.body === 'f';
  if (kind !== 'walker' || (o.size < 0.91 && o.pack !== null)) return o;
  delete o.skirt;
  delete o.load;
  const pick = <T,>(list: readonly T[], k: number): T => list[Math.floor(r(k) * list.length)];
  const seed = r(99) * 0.95, wear = (clothes: number, shoes: number) => { o.code = styleCode({ clothes, woman: f, beard: !f && r(96) < 0.3, eyes: 0, shoes, seed }); };
  o.pants = f ? o.skin : o.pants;
  if (r(110) < (f ? 0.6 : 0.42)) {
    const cloth = pick(BAZIN, 111);
    o.robe = o.shirt = cloth;
    o.accent = pick([0xf4e6bc, 0xd9b44a, 0xf2efe6], 112);
    o.sleeves = 'long';
    o.pack = null;
    if (f) {
      o.skirt = cloth;
      if (r(113) < 0.75) o.wrap = r(114) < 0.6 ? cloth : pick(WAX, 115);
    } else {
      o.pants = cloth;
      if (r(113) < 0.6) o.kufi = r(114) < 0.6 ? 0xf2efe6 : cloth;
    }
    wear(0, 2);
  } else if (f) {
    const cloth = pick(WAX, 116);
    o.shirt = r(117) < 0.5 ? cloth : o.shirt;
    o.skirt = cloth;
    o.sleeves = 'short';
    if (r(113) < 0.35) o.wrap = pick(WAX, 115);
    wear(3, 2);
  } else if (r(118) < 0.3) {
    [o.shirt, o.accent] = pick(SHIRTS_DKR, 119);
    o.sleeves = 'short';
    wear(5, 1);
  } else wear(o.sleeves === 'long' ? 4 : 0, Math.floor(r(98) * 3));
  return o;
}

/** What NPC `id` wears (the same in every game: drawn from the id). */
export function outfitOf(id: number, kind: NpcKind): Outfit {
  const r = (k: number) => hash01(id, k);
  // Skin: anywhere between two neighbouring tones
  const st = r(0) * (SKIN_TONES.length - 1);
  const si = Math.floor(st);
  const skin = mixHex(SKIN_TONES[si], SKIN_TONES[Math.min(SKIN_TONES.length - 1, si + 1)], st - si);
  // Shirt: hues spread round the colour wheel from one id to the next (golden
  // ratio), any saturation / lightness; a quarter wear something plain
  const hue = (id * 0.618033988749 + r(10) * 0.2) % 1;
  let shirt: number;
  if (kind === 'jogger') shirt = hsl(hue, 0.65 + r(11) * 0.3, 0.45 + r(12) * 0.15);
  else if (r(13) < 0.25) shirt = shade(NEUTRALS[Math.floor(r(14) * NEUTRALS.length)], (r(15) - 0.5) * 0.18);
  else shirt = hsl(hue, 0.3 + r(11) * 0.55, 0.3 + r(12) * 0.38);
  // Trousers: jeans (light to dark), black, sand, grey, olive / brown, now and then a bold colour
  const pk = weighted<string>([['jeans', 36], ['black', 18], ['sand', 14], ['grey', 12], ['earth', 10], ['bold', 6], ['white', 4]], r(20));
  const pr = r(21), pr2 = r(22);
  const pants = pk === 'jeans' ? hsl(0.59 + pr * 0.04, 0.3 + pr2 * 0.3, 0.16 + pr * 0.3)
    : pk === 'black' ? hsl(0.6, 0.08 * pr2, 0.07 + pr * 0.1)
      : pk === 'sand' ? hsl(0.09 + pr * 0.04, 0.25 + pr2 * 0.2, 0.48 + pr * 0.18)
        : pk === 'grey' ? hsl(0.6, 0.05, 0.3 + pr * 0.32)
          : pk === 'earth' ? hsl(0.07 + pr * 0.17, 0.25 + pr2 * 0.15, 0.2 + pr * 0.14)
            : pk === 'bold' ? hsl(pr, 0.55 + pr2 * 0.2, 0.32 + pr2 * 0.16)
              : hsl(0.1, 0.1, 0.86 + pr * 0.08);
  // Hair: natural (a little lighter or darker), one in fourteen dyed
  const hair = r(30) < 0.07 ? HAIR_DYED[Math.floor(r(31) * HAIR_DYED.length)] : shade(weighted(HAIR_NATURAL, r(32)), (r(33) - 0.5) * 0.16);
  // Soles: white, black, gum or a colour (joggers: something bright)
  const sole = kind === 'jogger'
    ? (r(40) < 0.5 ? shirt : hsl(r(41), 0.85, 0.55))
    : weighted<number>([[0xf8fafc, 50], [0x1f2329, 18], [0xb07a45, 10], [hsl(r(41), 0.75, 0.55), 22]], r(40));
  const body = bodyOf(id);
  const styles = HAIR_OF[body][kind];
  const style = styles[Math.floor(r(3) * styles.length)];
  const sleeves: 'long' | 'short' = kind === 'jogger' || ((kind === 'walker' || kind === 'hoverboarder') && r(4) < 0.32) ? 'short' : 'long';
  const pack = kind !== 'jogger' && r(5) < (kind === 'cyclist' ? 0.15 : 0.32)
    ? (r(50) < 0.45 ? shade(NEUTRALS[Math.floor(r(51) * NEUTRALS.length)], -0.1) : hsl(r(52), 0.45 + r(53) * 0.35, 0.28 + r(54) * 0.22))
    : null;
  const headband = kind === 'jogger' && r(6) < 0.7 ? hsl(r(60), 0.85, 0.55) : null;
  const helmet = kind === 'cyclist' ? (r(70) < 0.3 ? weighted<number>([[0xf8fafc, 1], [0x111827, 1]], r(71)) : hsl(r(72), 0.75, 0.5)) : null;
  const bike = kind === 'cyclist' ? (r(80) < 0.25 ? weighted<number>([[0x111827, 1], [0xe5e7eb, 1], [0x9ca3af, 1]], r(81)) : hsl(r(82), 0.6 + r(83) * 0.3, 0.35 + r(84) * 0.2)) : null;
  // Clothes: a jacket only with long sleeves; the second colour stands out from the first
  const clothes = kind === 'jogger' ? weighted([[0, 3], [3, 3], [5, 4]], r(90))
    : sleeves === 'long' ? weighted([[0, 14], [1, 30], [2, 10], [3, 12], [4, 14], [5, 8], [6, 12]], r(90))
      : weighted([[0, 30], [2, 18], [3, 30], [4, 10], [5, 12]], r(90));
  const accent = clothes === 1 || r(91) < 0.45 ? weighted<number>([[0xf1f3f5, 5], [0x1b1e24, 3], [0xb9c0c9, 2], [hsl(r(92), 0.55, 0.5), 3]], r(93)) : hsl((hue + 0.35 + r(92) * 0.3) % 1, 0.5 + r(94) * 0.35, 0.4 + r(95) * 0.25);
  const code = styleCode({
    clothes, woman: body === 'f', beard: body === 'm' && r(96) < 0.38, eyes: weighted([[0, 45], [1, 25], [2, 14], [3, 16]], r(97)),
    shoes: weighted([[0, 40], [1, 32], [2, 14], [3, 14]], r(98)), seed: r(99) * 0.95,
  });
  // (on a bike the hands and feet must reach: everyone the same size)
  const size = kind === 'cyclist' ? 1 : (body === 'f' ? 0.93 : 0.985) + (r(100) - 0.5) * 0.07;
  return { body, skin, shirt, pants, hair, sole, style, sleeves, pack, headband, helmet, bike, accent, code, size };
}

// ---------------------------------------------------------------------------------------------
// Persona
// ---------------------------------------------------------------------------------------------
export const NPC_NAMES = [
  'Inès', 'Noah', 'Léa', 'Adam', 'Jade', 'Lucas', 'Chloé', 'Mohamed', 'Emma', 'Hugo', 'Aïcha', 'Nathan', 'Sofia', 'Yanis', 'Camille', 'Malik',
  'Zoé', 'Ethan', 'Lina', 'Gabriel', 'Manon', 'Rayan', 'Sarah', 'Louis', 'Yasmine', 'Théo', 'Mila', 'Sami', 'Clara', 'Ibrahim', 'Nora', 'Jules',
  'Fatou', 'Arthur', 'Maya', 'Bilal', 'Alice', 'Kenji', 'Amira', 'Raphaël', 'Elena', 'Moussa', 'Louise', 'Diego', 'Leïla', 'Tom', 'Anaïs', 'Karim',
  'Juliette', 'Omar', 'Romane', 'Lucie', 'Aya', 'Victor', 'Salomé', 'Ismaël', 'Eva', 'Mathis', 'Nadia', 'Paul', 'Hana', 'Elias', 'Margaux', 'Youssef',
  'Lou', 'Martin', 'Rose', 'Kofi', 'Céline', 'Antoine', 'Mei', 'Lamine', 'Agathe', 'Sacha', 'Imane', 'Bastien', 'Priya', 'Enzo', 'Olga', 'Tariq',
];

/** The girls' and women's names of the list (the others: boys and men). */
export const FEMALE_NAMES = new Set([
  'Inès', 'Léa', 'Jade', 'Chloé', 'Emma', 'Aïcha', 'Sofia', 'Camille', 'Zoé', 'Lina', 'Manon', 'Sarah', 'Yasmine', 'Mila', 'Clara', 'Nora',
  'Fatou', 'Maya', 'Alice', 'Amira', 'Elena', 'Louise', 'Leïla', 'Anaïs', 'Juliette', 'Romane', 'Lucie', 'Aya', 'Salomé', 'Eva', 'Nadia', 'Hana',
  'Margaux', 'Lou', 'Rose', 'Céline', 'Mei', 'Agathe', 'Imane', 'Priya', 'Olga',
]);
/** (one name after another as the ids go: people met together have different names) */
export const nameOf = (id: number): string => NPC_NAMES[(id * 37) % NPC_NAMES.length];
export type BodyKind = 'f' | 'm';
/** The body that goes with their name: Emma is a girl, Hugo a boy. */
export const bodyOf = (id: number): BodyKind => (FEMALE_NAMES.has(nameOf(id)) ? 'f' : 'm');

export interface Persona {
  name: string;
  /** × their walking / jogging speed. */
  pace: number;
  /** Seconds they wait at a red light before going another way. */
  patience: number;
  /** 0 … 1: they cross along x (west ↔ east) rather than z first. */
  axisBias: number;
  /** 0 … 1: detours, other ways, looking around. */
  wander: number;
  /** 0 … 1: time spent looking at the boards in a store, at a charging post… */
  curiosity: number;
  /** Where they like to go (weights). */
  likes: { home: number; work: number; store: number; car: number; park: number; stroll: number };
  /** Hoverboarders: battery (0 … 1) when they appear, and the level at which they go and charge. */
  battery: number;
  chargeAt: number;
  /** Walking a little left or right of the middle of the pavement (m). */
  keep: number;
}

/** Who NPC `id` is (the same in every game). */
export function personaOf(id: number): Persona {
  const r = (k: number) => hash01(id, 100 + k);
  return {
    name: nameOf(id),
    pace: 0.82 + r(1) * 0.4,
    patience: 3 + Math.pow(r(2), 1.4) * 24,
    axisBias: r(3),
    wander: Math.pow(r(4), 1.5),
    curiosity: r(5),
    likes: {
      home: 0.6 + r(10) * 1.6,
      work: 0.3 + r(11) * 1.3,
      store: 0.25 + r(12) * 1.4,
      car: 0.2 + r(13) * 1.1,
      park: 0.2 + r(14) * 1.0,
      stroll: 0.3 + r(15) * 0.9,
    },
    battery: 0.08 + r(20) * 0.92,
    chargeAt: 0.15 + r(21) * 0.3,
    keep: (r(30) - 0.4) * 0.9,
  };
}

// ---------------------------------------------------------------------------------------------
// The pavement ring round a block (walkers' path)
// ---------------------------------------------------------------------------------------------
/** Distance of the walkers' path from the block centre, its length round the block. */
export const RING = 15.4;
export const PERIM = RING * 8;
/** Ring parameter of each corner and its signs (x, z) from the block centre. */
export const CORNER_U = [0, RING * 2, RING * 4, RING * 6];
export const CORNER_SIGNS: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];

export const wrapU = (u: number) => ((u % PERIM) + PERIM) % PERIM;

/** Point and heading (direction of growing u) on the ring of block (bx, bz). */
export function ringPos(bx: number, bz: number, u: number): { x: number; z: number; heading: number } {
  const L = RING * 2;
  let t = wrapU(u);
  // Sides: +z edge (x: -R→R), +x edge (z: R→-R), -z edge (x: R→-R), -x edge (z: -R→R)
  if (t < L) return { x: bx - RING + t, z: bz + RING, heading: Math.PI / 2 };
  t -= L;
  if (t < L) return { x: bx + RING, z: bz + RING - t, heading: Math.PI };
  t -= L;
  if (t < L) return { x: bx + RING - t, z: bz - RING, heading: -Math.PI / 2 };
  t -= L;
  return { x: bx - RING, z: bz - RING + t, heading: 0 };
}

/** Ring parameter of the point of the ring nearest to (x, z) (projected on the nearest side). */
export function ringU(bx: number, bz: number, x: number, z: number): number {
  const L = RING * 2;
  const cl = (v: number) => Math.max(-RING, Math.min(RING, v));
  const dx = x - bx, dz = z - bz;
  const sides = [
    { d: Math.abs(dz - RING), u: cl(dx) + RING },
    { d: Math.abs(dx - RING), u: L + RING - cl(dz) },
    { d: Math.abs(dz + RING), u: 2 * L + RING - cl(dx) },
    { d: Math.abs(dx + RING), u: 3 * L + cl(dz) + RING },
  ];
  let best = sides[0];
  for (const s of sides) if (s.d < best.d) best = s;
  return wrapU(best.u);
}

/** Ring parameter facing a door (on the side of the block its facade looks at). */
export function ringUFacing(d: Door): number {
  const L = RING * 2;
  if (d.nz > 0) return wrapU(d.x - (d.bx - RING));
  if (d.nx > 0) return wrapU(L + (d.bz + RING - d.z));
  if (d.nz < 0) return wrapU(2 * L + (d.bx + RING - d.x));
  return wrapU(3 * L + (d.z - (d.bz - RING)));
}

/** Distance along the ring from u0 to u1 going in direction dir. */
export function ringGap(u0: number, u1: number, dir: 1 | -1): number {
  return wrapU((u1 - u0) * dir);
}

/** Shortest way round from u0 to u1 (`lean` breaks near-ties: > 0 prefers +u). */
export function ringDirTo(u0: number, u1: number, lean = 0): { dir: 1 | -1; dist: number } {
  const a = ringGap(u0, u1, 1), b = ringGap(u0, u1, -1);
  if (Math.abs(a - b) < 2) return lean >= 0 ? { dir: 1, dist: a } : { dir: -1, dist: b };
  return a < b ? { dir: 1, dist: a } : { dir: -1, dist: b };
}

/** Corner reached by crossing from block corner `c` along x or z: the new block and its corner. */
export function crossTo(bx: number, bz: number, c: number, along: 'x' | 'z'): { bx: number; bz: number; corner: number } {
  const [sx, sz] = CORNER_SIGNS[c];
  const nbx = along === 'x' ? bx + sx * BLOCK_SIZE : bx;
  const nbz = along === 'z' ? bz + sz * BLOCK_SIZE : bz;
  const ns: [number, number] = along === 'x' ? [-sx, sz] : [sx, -sz];
  return { bx: nbx, bz: nbz, corner: CORNER_SIGNS.findIndex(([x, z]) => x === ns[0] && z === ns[1]) };
}

/** The junction a crossing from corner `c` along x / z goes over, and the traffic it stops (lights axis). */
export function crossJunction(bx: number, bz: number, c: number, along: 'x' | 'z'): { ix: number; iz: number; traffic: 'ns' | 'ew' } {
  const [sx, sz] = CORNER_SIGNS[c];
  // crossing along x goes over the north-south street at the block's x edge (its cars run along z)
  return { ix: bx + sx * (BLOCK_SIZE / 2), iz: bz + sz * (BLOCK_SIZE / 2), traffic: along === 'x' ? 'ns' : 'ew' };
}

const insideCity = (bx: number, bz: number) => Math.abs(bx) < CITY_HALF && Math.abs(bz) < CITY_HALF;

/**
 * Next street to cross on the way to block (tx, tz): from which corner of
 * block (bx, bz), along which axis (null: already there). When both ways
 * are open the person's own habits choose (axisBias, a draw per block so the
 * same person keeps to it), and the corner where both crossings start is
 * preferred (they can take whichever light turns first).
 */
export function planCrossing(bx: number, bz: number, tx: number, tz: number, u: number, p: Persona, salt: number): { corner: number; along: 'x' | 'z' } | null {
  const dx = Math.sign(tx - bx), dz = Math.sign(tz - bz);
  if (!dx && !dz) return null;
  if (dx && dz) return { corner: CORNER_SIGNS.findIndex(([x, z]) => x === dx && z === dz), along: salt < p.axisBias ? 'x' : 'z' };
  const along: 'x' | 'z' = dx ? 'x' : 'z';
  // the two corners on that side; the nearer one round the ring (a wanderer sometimes takes the far one)
  const cands = CORNER_SIGNS.map((s, i) => ({ s, i })).filter(({ s }) => (along === 'x' ? s[0] === dx : s[1] === dz));
  const dist = cands.map(({ i }) => ringDirTo(u, CORNER_U[i], p.keep).dist);
  let pick = dist[0] <= dist[1] ? 0 : 1;
  if (salt < p.wander * 0.35) pick = 1 - pick;
  return { corner: cands[pick].i, along };
}

/** Would crossing from corner c along this axis bring the person nearer to (tx, tz)? */
export function crossingHelps(bx: number, bz: number, c: number, along: 'x' | 'z', tx: number, tz: number): boolean {
  const n = crossTo(bx, bz, c, along);
  if (!insideCity(n.bx, n.bz)) return false;
  return Math.abs(tx - n.bx) + Math.abs(tz - n.bz) < Math.abs(tx - bx) + Math.abs(tz - bz);
}

// ---------------------------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------------------------
export type GoalKind = 'home' | 'work' | 'store' | 'car' | 'park' | 'stroll' | 'jog' | 'ride' | 'charge';

export interface WalkGoal {
  kind: GoalKind;
  /** Block to reach, and where they leave its ring (ring parameter; none: anywhere). */
  bx: number;
  bz: number;
  u?: number;
  door?: Door;
  store?: TenzaStoreDef;
  lot?: TenzaLotDef;
  /** Car park: the bay of their car. */
  carBay?: number;
  /** Park / stroll: how long they stay round the block (m of ring) before the next goal. */
  laps?: number;
}

const blocksWithin = (bx: number, bz: number, rMin: number, rMax: number) => {
  const out: { bx: number; bz: number }[] = [];
  for (const x of BLOCK_COORDS) {
    if (Math.abs(x - bx) > rMax * BLOCK_SIZE) continue;
    for (const z of BLOCK_COORDS) {
      const d = Math.max(Math.abs(x - bx), Math.abs(z - bz)) / BLOCK_SIZE;
      if (d >= rMin && d <= rMax) out.push({ bx: x, bz: z });
    }
  }
  return out;
};

/** A door of a home (or of an office / shop building) 1 to 5 blocks away. */
function doorGoal(kind: 'home' | 'work', bx: number, bz: number, rnd: () => number): WalkGoal | null {
  const want = (d: string) => (kind === 'home' ? d === 'residential' : d === 'downtown' || d === 'midtown');
  const blocks = blocksWithin(bx, bz, 1, 5).filter((b) => want(getDistrict(b.bx, b.bz)));
  for (let k = 0; k < 6 && blocks.length; k++) {
    const b = blocks[Math.floor(rnd() * blocks.length)];
    const doors = doorsOf(b.bx, b.bz);
    if (!doors.length) continue;
    const door = doors[Math.floor(rnd() * doors.length)];
    return { kind, bx: b.bx, bz: b.bz, u: ringUFacing(door), door };
  }
  return null;
}

/**
 * Where someone looks at the boards in a TENZA Store (local, from just
 * inside the door): in an aisle between the tables, facing one, or between
 * the showcases at the back; the way there and their heading.
 */
export function browseSpot(r: () => number): { pts: { x: number; z: number }[]; heading: number } {
  const k = Math.floor(r() * 5), s = r() < 0.5 ? -1 : 1, z = -5 + r() * 5;
  if (k <= 1) return { pts: [{ x: 0, z: 4.8 }, { x: 0, z }, { x: s * 0.95, z }], heading: (s * Math.PI) / 2 };
  if (k <= 3) {
    const f = r() < 0.5 ? -1 : 1;
    return { pts: [{ x: 0, z: 4.8 }, { x: s * 4.8, z: 2.2 }, { x: s * 4.8, z }, { x: s * 4.8 + f * 0.95, z }], heading: (f * Math.PI) / 2 };
  }
  return { pts: [{ x: 0, z: 4.8 }, { x: s * 9, z: 2.2 }, { x: s * 9, z: -10.45 }], heading: r() < 0.5 ? Math.PI / 2 : -Math.PI / 2 };
}

/** The ring parameter in front of a store's door, or of a car park's walkway. */
export function storeGateU(st: TenzaStoreDef): number {
  const p = toWorld(st, 0, RING);
  return ringU(st.x, st.z, p.x, p.z);
}
export function lotGateU(lot: TenzaLotDef): number {
  const p = lotToWorld(lot, LOT_GATE.x, LOT_GATE.z);
  return ringU(lot.x, lot.z, p.x, p.z);
}

/**
 * Where a walker (or jogger) goes next, from block (bx, bz). `rnd` gives the
 * draws (Math.random in the game); `hasCar`: is a car there to drive off in
 * (parked, not already someone's).
 */
export function pickWalkGoal(kind: NpcKind, p: Persona, bx: number, bz: number, rnd: () => number, night = 0, hasCar: (lot: TenzaLotDef, bay: number) => boolean = () => true): WalkGoal {
  if (kind === 'jogger') {
    // a run several blocks long, or laps round a park
    const parks = blocksWithin(bx, bz, 0, 6).filter((b) => isParkBlock(b.bx, b.bz));
    if (parks.length && rnd() < 0.35) {
      const b = parks[Math.floor(rnd() * parks.length)];
      return { kind: 'park', bx: b.bx, bz: b.bz, laps: PERIM * (1 + rnd() * 2) };
    }
    const far = blocksWithin(bx, bz, 3, 7).filter((b) => insideCity(b.bx, b.bz));
    const b = far[Math.floor(rnd() * far.length)] ?? { bx, bz };
    return { kind: 'jog', bx: b.bx, bz: b.bz, laps: RING * (1 + rnd() * 4) };
  }
  const L = p.likes;
  const opts: [string, number][] = [
    ['home', L.home * (1 + night * 1.5)],
    ['work', L.work * (1 - night * 0.7)],
    ['store', L.store],
    ['car', L.car],
    ['park', L.park * (1 - night * 0.6)],
    ['stroll', L.stroll],
  ];
  for (let attempt = 0; attempt < 4; attempt++) {
    const k = weighted(opts, rnd());
    if (k === 'stroll') break;
    if (k === 'home' || k === 'work') {
      const g = doorGoal(k, bx, bz, rnd);
      if (g) return g;
    } else if (k === 'store') {
      const st = nearest(TENZA_STORES, bx, bz, 420);
      if (st) return { kind: 'store', bx: st.x, bz: st.z, u: storeGateU(st), store: st };
    } else if (k === 'car') {
      const lot = nearest(TENZA_LOTS, bx, bz, 420);
      const cars = lot ? parkedCars(lot).filter((c) => hasCar(lot, c.bay)) : [];
      if (lot && cars.length) return { kind: 'car', bx: lot.x, bz: lot.z, u: lotGateU(lot), lot, carBay: cars[Math.floor(rnd() * cars.length)].bay };
    } else if (k === 'park') {
      const parks = blocksWithin(bx, bz, 1, 6).filter((b) => isParkBlock(b.bx, b.bz));
      if (parks.length) {
        const b = parks[Math.floor(rnd() * parks.length)];
        return { kind: 'park', bx: b.bx, bz: b.bz, laps: PERIM * (0.5 + rnd() * 1.5) };
      }
    }
  }
  const near = blocksWithin(bx, bz, 2, 5).filter((b) => insideCity(b.bx, b.bz));
  const b = near[Math.floor(rnd() * near.length)] ?? { bx, bz };
  return { kind: 'stroll', bx: b.bx, bz: b.bz, laps: RING * rnd() * 3 };
}

function nearest<T extends { x: number; z: number }>(list: readonly T[], x: number, z: number, max: number): T | null {
  let best: T | null = null, bd = max;
  for (const o of list) {
    const d = Math.hypot(o.x - x, o.z - z);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Riders
// ---------------------------------------------------------------------------------------------
export type TurnChoice = 'straight' | 'left' | 'right';
export interface LaneLike { axis: 'x' | 'z'; dir: 1 | -1; road: number }

/** Where a rider aims for: a junction, and for a charging post the street, direction and spot. */
export interface RideGoal {
  kind: 'ride' | 'charge' | 'wash';
  ix: number;
  iz: number;
  /** Charge: the lane to be on when leaving that junction, the post and where it is along the street. */
  lane?: LaneLike;
  post?: ChargingStationDef;
  postS?: number;
  /** Wash: the site, the bay chosen once there. */
  site?: WashDrive;
  bay?: number;
}

/** Direction (unit) of travel of a lane. */
const fwd = (l: LaneLike) => (l.axis === 'x' ? { x: l.dir, z: 0 } : { x: 0, z: l.dir });
/** The lane a rider is on after taking `k` at a junction. */
export function laneAfter(l: LaneLike, k: TurnChoice, ix: number, iz: number): LaneLike {
  if (k === 'straight') return l;
  const f = fwd(l);
  const r = { x: -f.z, z: f.x };
  const g = k === 'right' ? r : { x: -r.x, z: -r.z };
  return g.x !== 0 ? { axis: 'x', dir: Math.sign(g.x) as 1 | -1, road: iz } : { axis: 'z', dir: Math.sign(g.z) as 1 | -1, road: ix };
}

/** A junction 3 to 10 blocks away (inside the city) to ride to. */
export function pickRideGoal(ix: number, iz: number, rnd: () => number): RideGoal {
  for (let k = 0; k < 10; k++) {
    const a = rnd() * Math.PI * 2, d = (3 + rnd() * 7) * BLOCK_SIZE;
    const tx = Math.round((ix + Math.cos(a) * d) / BLOCK_SIZE) * BLOCK_SIZE;
    const tz = Math.round((iz + Math.sin(a) * d) / BLOCK_SIZE) * BLOCK_SIZE;
    if (Math.abs(tx) < CITY_HALF && Math.abs(tz) < CITY_HALF) return { kind: 'ride', ix: tx, iz: tz };
  }
  return { kind: 'ride', ix: 0, iz: 0 };
}

/**
 * How to reach kerbside post `st` with the post on the right (riding the
 * kerb half of the hover lane): the street, direction, junction to come from.
 */
export function postApproach(st: ChargingStationDef): { lane: LaneLike; ix: number; iz: number; s: number } {
  // the post's block and side (see curbChargers: side 0 +z, 1 -z, 2 +x, 3 -x)
  const facing = st.facing ?? 0;
  const side = Math.abs(facing) < 0.1 ? 0 : Math.abs(Math.abs(facing) - Math.PI) < 0.1 ? 1 : facing > 0 ? 2 : 3;
  const bx = side < 2 ? st.x - CURB_POST_ALONG : side === 2 ? st.x - CURB_POST_OFFSET : st.x + CURB_POST_OFFSET;
  const bz = side < 2 ? (side === 0 ? st.z - CURB_POST_OFFSET : st.z + CURB_POST_OFFSET) : st.z - CURB_POST_ALONG;
  const half = BLOCK_SIZE / 2;
  if (side === 0) return { lane: { axis: 'x', dir: -1, road: bz + half }, ix: bx + half, iz: bz + half, s: st.x };
  if (side === 1) return { lane: { axis: 'x', dir: 1, road: bz - half }, ix: bx - half, iz: bz - half, s: st.x };
  if (side === 2) return { lane: { axis: 'z', dir: 1, road: bx + half }, ix: bx + half, iz: bz - half, s: st.z };
  return { lane: { axis: 'z', dir: -1, road: bx - half }, ix: bx - half, iz: bz + half, s: st.z };
}

/** The nearest kerbside post (within `max` m) a rider can ride to, as a goal. */
export function pickChargeGoal(x: number, z: number, max = 420): RideGoal | null {
  let best: ChargingStationDef | null = null, bd = max;
  for (const st of CURB_CHARGERS) {
    const d = Math.abs(st.x - x) + Math.abs(st.z - z);
    if (d < bd && d > 40) {
      bd = d;
      best = st;
    }
  }
  if (!best) return null;
  const a = postApproach(best);
  return { kind: 'charge', ix: a.ix, iz: a.iz, lane: a.lane, post: best, postS: a.s };
}

/** The nearest self-service wash of the city (within `max` m), as a goal: along the street to its south, going west. */
export function pickWashGoal(x: number, z: number, max = 300): RideGoal | null {
  let best: WashDrive | null = null, bd = max;
  for (const st of CITY_WASH_DRIVES) {
    const d = Math.abs(st.x - x) + Math.abs(st.z - z);
    if (d < bd) {
      bd = d;
      best = st;
    }
  }
  if (!best) return null;
  const half = BLOCK_SIZE / 2;
  return { kind: 'wash', ix: best.x + half, iz: best.z + half, lane: { axis: 'x', dir: -1, road: best.z + half }, site: best };
}

// --- The way to a post: junctions of the city × the way a rider comes into them ---------------
/** Headings 0 +x, 1 +z, 2 -x, 3 -z (right of h is h + 1). */
const HEAD = [{ x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }, { x: 0, z: -1 }];
const headOf = (l: LaneLike) => (l.axis === 'x' ? (l.dir > 0 ? 0 : 2) : l.dir > 0 ? 1 : 3);
const GRID = Math.round(CITY_HALF / BLOCK_SIZE);
const GN = GRID * 2 + 1;
const routeCache = new Map<string, Int16Array>();

/**
 * Junctions to ride through to leave the goal's junction on the post's
 * street, from each junction of the city reached with each heading (-1: no
 * way). Riders on the kerb half turn either way but never back: coming
 * along the post's street the wrong way, they go round the block.
 */
export function routeTable(goal: RideGoal): Int16Array {
  const lane = goal.lane!;
  const key = `${goal.ix},${goal.iz},${headOf(lane)}`;
  let dist = routeCache.get(key);
  if (dist) return dist;
  dist = new Int16Array(GN * GN * 4).fill(-1);
  const idx = (i: number, j: number, h: number) => (i * GN + j) * 4 + h;
  const inside = (i: number, j: number) => i >= 0 && j >= 0 && i < GN && j < GN;
  const gi = Math.round(goal.ix / BLOCK_SIZE) + GRID, gj = Math.round(goal.iz / BLOCK_SIZE) + GRID, hg = headOf(lane);
  const queue: number[] = [];
  // there: coming in any way but head-on to the way out
  for (let g = 0; g < 4; g++) {
    if (g === (hg + 2) % 4) continue;
    dist[idx(gi, gj, g)] = 0;
    queue.push(gi, gj, g);
  }
  for (let q = 0; q < queue.length; q += 3) {
    const i = queue[q], j = queue[q + 1], h = queue[q + 2];
    const d = dist[idx(i, j, h)];
    // came into (i, j) heading h from the junction behind, where they came in heading h, left(h) or right(h)
    const pi = i - HEAD[h].x, pj = j - HEAD[h].z;
    if (!inside(pi, pj)) continue;
    for (const g of [h, (h + 3) % 4, (h + 1) % 4]) {
      const k = idx(pi, pj, g);
      if (dist[k] !== -1) continue;
      dist[k] = d + 1;
      queue.push(pi, pj, g);
    }
  }
  routeCache.set(key, dist);
  return dist;
}

/** Junctions left to ride once out of junction (ix, iz) heading along lane `n` (Infinity: no way). */
function routeLeft(goal: RideGoal, ix: number, iz: number, n: LaneLike): number {
  const h = headOf(n);
  const i = Math.round(ix / BLOCK_SIZE) + GRID + HEAD[h].x, j = Math.round(iz / BLOCK_SIZE) + GRID + HEAD[h].z;
  if (i < 0 || j < 0 || i >= GN || j >= GN) return Infinity;
  const d = routeTable(goal)[(i * GN + j) * 4 + h];
  return d < 0 ? Infinity : d;
}

/**
 * Turn to take at junction (ix, iz) for a rider on lane `l` going to `goal`:
 * to a charging post, the shortest way onto the post's street (routeTable);
 * otherwise the way out that brings them nearest (blocks along the
 * streets), near-ties going to the person's habits, and now and then a
 * wanderer just takes another street.
 */
export function chooseTurn(l: LaneLike, ix: number, iz: number, opts: readonly TurnChoice[], goal: RideGoal, p: Persona, salt: number): TurnChoice {
  if (!opts.length) return 'straight';
  if (goal.lane) {
    let best: TurnChoice = opts[0], bd = Infinity;
    for (const k of opts) {
      const n = laneAfter(l, k, ix, iz);
      if (ix === goal.ix && iz === goal.iz && n.axis === goal.lane.axis && n.dir === goal.lane.dir && n.road === goal.lane.road) return k;
      const d = routeLeft(goal, ix, iz, n) + (k === 'straight' ? 0 : k === 'right' ? 0.1 : 0.2);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    return best;
  }
  if (salt < p.wander * 0.25) return opts[Math.floor((salt / Math.max(1e-6, p.wander * 0.25)) * opts.length) % opts.length];
  let best: TurnChoice = opts[0], bd = Infinity;
  for (const k of opts) {
    const n = laneAfter(l, k, ix, iz);
    const f = fwd(n);
    const nx = ix + f.x * BLOCK_SIZE, nz = iz + f.z * BLOCK_SIZE;
    // distance left once out of this junction, a little extra for turning (and for the habits)
    const d = Math.abs(goal.ix - nx) + Math.abs(goal.iz - nz) + (k === 'straight' ? 0 : k === 'right' ? 6 : 10) + (n.axis === 'x' ? -1 : 1) * (p.axisBias - 0.5) * 8;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/** Arrived: at (or past) the goal's junction. */
export function rideGoalReached(goal: RideGoal, ix: number, iz: number): boolean {
  return goal.kind === 'ride' && Math.abs(ix - goal.ix) < 1 && Math.abs(iz - goal.iz) < 1;
}
