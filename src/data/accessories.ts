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
];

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
};

export function getAccessory(id: number): AccessoryModel | undefined {
  return ACCESSORY_MODELS.find((a) => a.id === id);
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
