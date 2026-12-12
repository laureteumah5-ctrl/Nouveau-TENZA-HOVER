// The rider's looks (shop › Character): the colours of the rider model
// (the designer's TENZA character) part by part. The same rider whatever the board; the other
// players see it too (sent as `lk`, see multiplayer/protocol).
export interface CharacterLook {
  skin: string;
  hair: string;
  jacket: string;
  shirt: string;
  pants: string;
  shoes: string;
  gloves: string;
  /** The suit's light strips. */
  glow: string;
}

export type LookPart = keyof CharacterLook;

/**
 * The character's own colours (perso_01_modele.py). The former pilot's
 * defaults are no longer offered: saves that kept them get these.
 */
export const DEFAULT_LOOK: CharacterLook = {
  skin: '#8a5a3b', hair: '#0a0a0a', jacket: '#111318', shirt: '#0e0f12', pants: '#2e3138', shoes: '#f2f4f7', gloves: '#101114', glow: '#6ff0ff',
};

/** What can be chosen for each part and its price before tax ($; 0 = free). */
export const LOOK_OPTIONS: { part: LookPart; options: { color: string; price: number }[] }[] = [
  { part: 'skin', options: ['#8a5a3b', '#ffdbac', '#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#5c3a21'].map((color) => ({ color, price: 0 })) },
  {
    part: 'hair',
    options: [
      ...['#0a0a0a', '#4a2c1a', '#8a5a2b', '#d6b370', '#a33a1e', '#e5e7eb'].map((color) => ({ color, price: 0 })),
      { color: '#2563eb', price: 40 }, { color: '#ec4899', price: 40 }, { color: '#10b981', price: 40 }, { color: '#8b5cf6', price: 40 },
    ],
  },
  {
    part: 'jacket',
    options: [
      { color: '#111318', price: 0 }, { color: '#b91c1c', price: 45 }, { color: '#1d4ed8', price: 45 }, { color: '#047857', price: 45 },
      { color: '#6d28d9', price: 55 }, { color: '#c2410c', price: 55 }, { color: '#e5e7eb', price: 60 }, { color: '#be185d', price: 60 }, { color: '#a16207', price: 90 },
    ],
  },
  {
    part: 'shirt',
    options: [{ color: '#0e0f12', price: 0 }, { color: '#f1f5f9', price: 15 }, { color: '#06b6d4', price: 20 }, { color: '#facc15', price: 20 }, { color: '#ef4444', price: 20 }, { color: '#a855f7', price: 25 }],
  },
  {
    part: 'pants',
    options: [{ color: '#2e3138', price: 0 }, { color: '#1e293b', price: 25 }, { color: '#1e3a5f', price: 30 }, { color: '#a8a29e', price: 30 }, { color: '#e5e7eb', price: 40 }, { color: '#7f1d1d', price: 40 }],
  },
  {
    part: 'shoes',
    options: [{ color: '#f2f4f7', price: 0 }, { color: '#16181c', price: 30 }, { color: '#dc2626', price: 35 }, { color: '#2563eb', price: 35 }, { color: '#ca8a04', price: 60 }],
  },
  {
    part: 'gloves',
    options: [{ color: '#101114', price: 0 }, { color: '#f8fafc', price: 15 }, { color: '#dc2626', price: 20 }, { color: '#22d3ee', price: 25 }],
  },
  {
    part: 'glow',
    options: [
      { color: '#6ff0ff', price: 0 }, { color: '#22d3ee', price: 60 }, { color: '#f472b6', price: 70 }, { color: '#4ade80', price: 70 },
      { color: '#fb923c', price: 80 }, { color: '#a78bfa', price: 80 }, { color: '#f87171', price: 90 }, { color: '#facc15', price: 120 },
    ],
  },
];

export const LOOK_PARTS: LookPart[] = LOOK_OPTIONS.map((o) => o.part);

/** Key of a colour of a part (shop unlocks). */
export const lookKey = (part: LookPart, color: string) => `look_${part}_${color.toLowerCase()}`;

/** Price of a colour of a part (null: not on offer). */
export function lookPrice(part: LookPart, color: string): number | null {
  const o = LOOK_OPTIONS.find((p) => p.part === part)?.options.find((c) => c.color.toLowerCase() === color.toLowerCase());
  return o ? o.price : null;
}

/** A look from anything (saves, other players): the offered colours, the default elsewhere. */
export function cleanLook(v: unknown): CharacterLook {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_LOOK };
  for (const part of LOOK_PARTS) {
    const c = o[part];
    if (typeof c === 'string' && lookPrice(part, c) !== null) out[part] = c.toLowerCase();
  }
  return out;
}

/** Compact form for the other players: the 8 colours, without '#'. */
export function encodeLook(l: CharacterLook): string {
  return LOOK_PARTS.map((p) => l[p].replace('#', '')).join('');
}

export function decodeLook(s: unknown): CharacterLook | null {
  if (typeof s !== 'string' || !/^([0-9a-fA-F]{6}){8}$/.test(s)) return null;
  const o: Record<string, string> = {};
  LOOK_PARTS.forEach((p, i) => (o[p] = `#${s.slice(i * 6, i * 6 + 6)}`));
  return cleanLook(o);
}

export const isDefaultLook = (l: CharacterLook) => LOOK_PARTS.every((p) => l[p].toLowerCase() === DEFAULT_LOOK[p].toLowerCase());
