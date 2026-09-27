// Workshop upgrades (sold at service stations). Every upgrade has a real
// gameplay effect, implemented in utils/stats.ts (getGameplayModifiers).
import type { UpgradeModel } from '../types';

export const UPGRADE_MODELS: UpgradeModel[] = [
  {
    id: 'reinforcedChassis',
    name: 'Châssis Renforcé Titanium',
    price: 300,
    description: "Structure renforcée réduisant la perte de vie de l'hoverboard de 50% lors des chutes et impacts.",
    iconName: 'Shield',
  },
  {
    id: 'gyroAntiFall',
    name: 'Stabilisateur Gyro Anti-Décrochage',
    price: 450,
    description: "Augmente la tolérance d'équilibre (+35%) et porte à 25 pertes d'équilibre (au lieu de 15) le seuil avant le démontage automatique.",
    iconName: 'Cpu',
  },
  {
    id: 'expressRepairKit',
    name: 'Nano-Kit Réparation Atelier',
    price: 500,
    description: 'Réduit définitivement de 50% le coût des réparations à la station-service (réparation complète 500$ au lieu de 1000$).',
    iconName: 'Wrench',
  },
  {
    id: 'overdriveBoost',
    name: 'Suralimentation Double-Molette',
    price: 350,
    description: "Double clic sur la molette (ou double appui sur MAJ) : suralimentation instantanée de 3 s. L'Overdrive gagne aussi +10% de puissance et consomme 25% d'énergie en moins.",
    iconName: 'Zap',
  },
];
