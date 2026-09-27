// Onboard charger modules. Data from the original project; `chargeTimeMinutes`
// is now really used: it is the time for a 0 → 100% charge on a standard
// 150 kW terminal.
import type { ChargerModel } from '../types';

export const CHARGER_MODELS: ChargerModel[] = [
  { id: 0, name: 'Chargeur Standard', price: 0, chargeTimeMinutes: 5, description: 'Borne de recharge basique. Temps de charge : 5 minutes.' },
  { id: 1, name: 'Petit Chargeur', price: 80, chargeTimeMinutes: 4, description: 'Améliore la vitesse de charge à 4 minutes.' },
  { id: 2, name: 'Chargeur Rapide', price: 150, chargeTimeMinutes: 3, description: 'Recharge votre hoverboard en seulement 3 minutes.' },
  { id: 3, name: 'Chargeur Ultra', price: 250, chargeTimeMinutes: 2, description: 'Technologie haute pression. Recharge en 2 minutes.' },
  { id: 4, name: 'Chargeur Tenza Pro', price: 400, chargeTimeMinutes: 1, description: 'Borne suprême TENZA. Recharge intégrale en 1 minute !' },
  { id: 5, name: 'Super-Chargeur Quantique Flash', price: 800, chargeTimeMinutes: 0.5, description: 'Système de transfert ionique direct. Recharge intégrale en seulement 30 secondes !' },
  { id: 6, name: 'Borne Instantanée Antimatière', price: 1500, chargeTimeMinutes: 0.15, description: "Technologie d'injection instantanée. Recharge à 100% en à peine 9 secondes !" },
];

export function getCharger(id: number | undefined | null): ChargerModel {
  return CHARGER_MODELS.find((c) => c.id === id) || CHARGER_MODELS[0];
}

/** Terminal power modes. `speedMult` scales the charger's nominal speed. */
export interface TerminalMode {
  kw: number;
  name: string;
  pricePerKwh: number;
  speedMult: number;
  highwayOnly?: boolean;
}

export const TERMINAL_MODES: TerminalMode[] = [
  { kw: 22, name: 'Eco AC 22 kW', pricePerKwh: 0.25, speedMult: 0.4 },
  { kw: 150, name: 'DC Fast 150 kW', pricePerKwh: 0.45, speedMult: 1.0 },
  { kw: 350, name: 'Supercharger 350 kW', pricePerKwh: 0.75, speedMult: 1.8 },
  { kw: 500, name: 'HyperCharger T3 500 kW', pricePerKwh: 1.35, speedMult: 2.5, highwayOnly: true },
];

export function getTerminalMode(kw: number | undefined): TerminalMode {
  return TERMINAL_MODES.find((m) => m.kw === kw) || TERMINAL_MODES[1];
}
