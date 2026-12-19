// Rider accessories. Names, prices, categories and texts come from the original
// project. `effects` turns every `statBonus` text into a real gameplay effect.
import type { AccessoryModel } from '../types';

export interface AccessoryEffects {
  /** Multiplier on battery consumption (0.85 = -15%). */
  batteryDrainMult?: number;
  /** Multiplier on steering responsiveness. */
  steeringMult?: number;
  /** Multiplier on station charging speed. */
  chargeRateMult?: number;
  /** Extra balance tolerance before a fall (0.4 = +40%). */
  balanceTolerance?: number;
  /** Multiplier on top speed. */
  topSpeedMult?: number;
  /** Prevents every balance-loss fall. */
  fallImmunity?: boolean;
  /** Multiplier on structural damage taken. */
  damageMult?: number;
  /** Multiplier on fall recovery time. */
  recoveryTimeMult?: number;
  /** Reduces the rain grip / visibility penalty (0.5 = half). */
  rainPenaltyMult?: number;
}

export const ACCESSORY_MODELS: AccessoryModel[] = [
  {
    id: 0,
    name: 'Casque Cyberpunk TENZA',
    price: 120,
    category: 'helmet',
    description: 'Casque renforcé en fibre de carbone avec visière HUD interactive.',
    statBonus: "Améliore l'efficience batterie de +15%",
  },
  {
    id: 1,
    name: 'Lunettes Hydro-Goggles',
    price: 180,
    category: 'goggles',
    description: 'Verres polarisés haute fréquence. Réduit la réfraction sous la pluie.',
    statBonus: 'Virages gyroscopiques +25% plus réactifs',
  },
  {
    id: 2,
    name: 'Sac à Dos World Cup 2026',
    price: 220,
    category: 'backpack',
    description: 'Sac à dos à batterie additionnelle intégré aux couleurs du tournoi.',
    statBonus: 'Accélère la vitesse de recharge en station de +30%',
  },
  {
    id: 3,
    name: 'Ailerons Stabilisateurs Quantum',
    price: 350,
    category: 'stabilizer',
    description: "Micro-ailerons à champ magnétique latéral prévenant la perte d'équilibre.",
    statBonus: 'Champ anti-chute prévenant les déséquilibres',
  },
  {
    id: 4,
    name: 'Combinaison Wing-Suit Pro',
    price: 600,
    category: 'stabilizer',
    description: 'Micro-propulseurs dorsaux stabilisateurs. Vitesse de pointe augmentée de +15%.',
    statBonus: 'Vitesse de pointe boostée de +15%',
  },
  {
    id: 5,
    name: 'Casque Holographique Apex 8K',
    price: 950,
    category: 'helmet',
    description: 'Interface cérébrale directe & bouclier anti-choc ionique. Réduit la consommation de batterie de 35%.',
    statBonus: 'Consommation batterie réduite de -35%',
  },
  {
    id: 6,
    name: 'Générateur de Bouclier Quantique',
    price: 1800,
    category: 'goggles',
    description: "Champ de force d'inviolabilité totale. Prévient 100% des chutes et déséquilibres à haute vitesse !",
    statBonus: 'Inviolabilité totale aux chutes',
  },
  {
    id: 7,
    name: 'Coque TENZA pour téléphone',
    price: 45,
    category: 'phone',
    description: 'Coque antichoc en polymère graphite qui habille le téléphone du pilote, bien visible quand il le tient en main.',
    statBonus: 'Cosmétique : coque du téléphone en main',
  },
  // The designer's visor (scripts/visiere-export.py), in three rarities: fitted on
  // the character's head, over its own visor (public/models/visiere-*.glb)
  {
    id: 8,
    name: 'Visière TENZA Core',
    price: 750,
    category: 'visor',
    rarity: 'commun',
    description: 'Visière enveloppante à verre miroir cyan, monture en plastique mat, charnières en acier et LED cyan douces sur les branches.',
    statBonus: 'Verre miroir : pluie −25 % (visibilité et adhérence)',
  },
  {
    id: 9,
    name: 'Visière TENZA Pulse',
    price: 2500,
    category: 'visor',
    rarity: 'rare',
    description: 'Barre et boîtiers en carbone, charnières en argent brossé, LED cyan vives, LED de statut verte et affichage holographique de la vitesse et de la batterie sur le verre.',
    statBonus: 'HUD : pluie −40 %, virages +8 %',
  },
  {
    id: 10,
    name: 'Visière TENZA Aurora',
    price: 9900,
    category: 'visor',
    rarity: 'legendaire',
    description: 'Verre irisé cyan, violet et or, boîtiers et filet en or brossé, LED arc-en-ciel qui défilent, HUD doré et balayage holographique animé.',
    statBonus: 'HUD doré : pluie −60 %, virages +12 %',
  },
  // The designer's fingerless gloves (scripts/gants-export.py), in three rarities: skinned on
  // the character's bones, over its own gloves (public/models/gants-*.glb)
  {
    id: 11,
    name: 'Gants TENZA Grip',
    price: 650,
    category: 'gloves',
    rarity: 'commun',
    description: 'Gants sans doigts en néoprène, coutures grises, grip en picots sur la paume, plaque en plastique mat, coussinets en caoutchouc sur les phalanges et un filet néon doux sur la sangle.',
    statBonus: 'Grip : équilibre +10 %',
  },
  {
    id: 12,
    name: 'Gants TENZA Pulse',
    price: 2200,
    category: 'gloves',
    rarity: 'rare',
    description: 'Coutures cyan, plaque en carbone cerclée de néon avec le triangle TENZA vert, renforts en titane brossé avec LED et LED de statut verte sur la sangle.',
    statBonus: 'Grip : équilibre +18 %, relevé après chute −15 %',
  },
  {
    id: 13,
    name: 'Gants TENZA Aurora',
    price: 8900,
    category: 'gloves',
    rarity: 'legendaire',
    description: "Coutures or, panneau et renforts en or brossé, néons arc-en-ciel qui défilent, cristal TENZA lumineux et onde d'énergie animée toutes les 2 secondes.",
    statBonus: 'Grip : équilibre +25 %, relevé après chute −30 %',
  },
  // The designer's backpack (scripts/sac-export.py), in three rarities: skinned on the
  // character's bones, on its back over the jacket (public/models/sac-a-dos-*.glb)
  {
    id: 14,
    name: 'Sac à dos TENZA Cargo',
    price: 950,
    category: 'backpack',
    rarity: 'commun',
    description: 'Corps souple en nylon ripstop, coque bouclier TENZA blanche mate au logo noir, poche basse à fermeture éclair lumineuse, poignée, sangles de compression, bretelles rembourrées et sangle de poitrine à boucle TENZA.',
    statBonus: 'Batterie de secours : autonomie +5 %, recharge +10 %',
  },
  {
    id: 15,
    name: 'Sac à dos TENZA Pulse',
    price: 3200,
    category: 'backpack',
    rarity: 'rare',
    description: 'Coque en carbone avec panneau noir et contour néon cyan, triangle TENZA vert, jauge de batterie à 3 LED, filets néon sur les bretelles et boucles en titane brossé.',
    statBonus: 'Batterie de secours : autonomie +10 %, recharge +20 %',
  },
  {
    id: 16,
    name: 'Sac à dos TENZA Aurora',
    price: 12500,
    category: 'backpack',
    rarity: 'legendaire',
    description: "Coque carbone, panneau et boucles en or brossé, néons arc-en-ciel qui défilent, cristal TENZA lumineux, onde d'énergie et deux propulseurs dorés à flammes animées.",
    statBonus: 'Propulseurs : autonomie +15 %, recharge +30 %, vitesse +3 %',
  },
];

/**
 * Supporter Pack visor: not sold, unlocked by the pack (cosmetic only, no
 * effect). Kept out of ACCESSORY_MODELS so the shops and stores don't list it.
 */
export const SUPPORTER_VISOR_ID = 17;
export const SUPPORTER_VISOR: AccessoryModel = {
  id: SUPPORTER_VISOR_ID,
  name: 'Visière TENZA Supporter',
  price: 0,
  category: 'visor',
  description: 'Verre cyan translucide, monture noire fine, charnières gunmetal, LED cyan et logo TENZA, avec un reflet lumineux qui passe sur le verre.',
  statBonus: 'Cosmétique seulement : aucun avantage',
};

/** The visors (accessories 8, 9, 10 and the Supporter one): their model files. */
export const VISOR_FILES: Record<number, string> = {
  8: 'models/visiere-commun.glb',
  9: 'models/visiere-rare.glb',
  10: 'models/visiere-legendaire.glb',
  [SUPPORTER_VISOR_ID]: 'models/visiere-supporter.glb',
};

/** The gloves (accessories 11, 12, 13): their model files. */
export const GLOVE_FILES: Record<number, string> = {
  11: 'models/gants-commun.glb',
  12: 'models/gants-rare.glb',
  13: 'models/gants-legendaire.glb',
};

/** The backpacks (accessories 14, 15, 16): their model files. */
export const BACKPACK_FILES: Record<number, string> = {
  14: 'models/sac-a-dos-commun.glb',
  15: 'models/sac-a-dos-rare.glb',
  16: 'models/sac-a-dos-legendaire.glb',
};

/** The phone case (accessory): shown on the phone in the rider's hand when it is on. */
export const PHONE_CASE_ID = 7;

export const ACCESSORY_EFFECTS: Record<number, AccessoryEffects> = {
  0: { batteryDrainMult: 0.85, recoveryTimeMult: 0.6 },
  1: { steeringMult: 1.25, rainPenaltyMult: 0.5 },
  2: { chargeRateMult: 1.3 },
  3: { balanceTolerance: 0.45 },
  4: { topSpeedMult: 1.15, balanceTolerance: 0.1 },
  5: { batteryDrainMult: 0.65, damageMult: 0.7, recoveryTimeMult: 0.4 },
  6: { fallImmunity: true, damageMult: 0.12 },
  // (cosmetic: the phone case)
  7: {},
  8: { rainPenaltyMult: 0.75 },
  9: { rainPenaltyMult: 0.6, steeringMult: 1.08 },
  10: { rainPenaltyMult: 0.4, steeringMult: 1.12 },
  11: { balanceTolerance: 0.1 },
  12: { balanceTolerance: 0.18, recoveryTimeMult: 0.85 },
  13: { balanceTolerance: 0.25, recoveryTimeMult: 0.7 },
  14: { batteryDrainMult: 0.95, chargeRateMult: 1.1 },
  15: { batteryDrainMult: 0.9, chargeRateMult: 1.2 },
  16: { batteryDrainMult: 0.85, chargeRateMult: 1.3, topSpeedMult: 1.03 },
  // (cosmetic: the Supporter Pack visor)
  [SUPPORTER_VISOR_ID]: {},
};

export function getAccessory(id: number): AccessoryModel | undefined {
  return id === SUPPORTER_VISOR_ID ? SUPPORTER_VISOR : ACCESSORY_MODELS.find((a) => a.id === id);
}

/**
 * One accessory per category can be worn at a time (two helmets at once made
 * no sense and stacked bonuses). Returns the new equipped list.
 */
export function toggleAccessoryInList(equipped: number[], accId: number): number[] {
  const acc = getAccessory(accId);
  if (!acc) return equipped;
  if (equipped.includes(accId)) return equipped.filter((id) => id !== accId);
  const withoutSameCategory = equipped.filter((id) => getAccessory(id)?.category !== acc.category);
  return [...withoutSameCategory, accId];
}
