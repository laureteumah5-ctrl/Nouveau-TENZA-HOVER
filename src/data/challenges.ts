// Daily challenges. The six fixed challenges come from the original project;
// dynamic ones are regenerated every day. Progress is now persisted (daily
// counters in GameState) instead of being read from instantaneous values.
import type { Challenge, GameState } from '../types';

export type ChallengeKind = 'speed' | 'distance' | 'collect' | 'no_fall' | 'overdrive';

export const INITIAL_CHALLENGES: Challenge[] = [
  {
    id: 'speed_40',
    title: 'Pointeur de Vitesse',
    description: 'Atteindre une vitesse instantanée de 20 km/h',
    targetValue: 20,
    currentValue: 0,
    unit: 'km/h',
    rewardMoney: 100,
    completed: false,
    claimed: false,
  },
  {
    id: 'distance_5',
    title: 'Pilote Assidu',
    description: "Parcourir 5.0 km aujourd'hui dans la ville",
    targetValue: 5,
    currentValue: 0,
    unit: 'km',
    rewardMoney: 150,
    completed: false,
    claimed: false,
  },
  {
    id: 'no_fall_2',
    title: 'Équilibre Parfait',
    description: "Parcourir 2.0 km d'affilée sans aucune chute",
    targetValue: 2,
    currentValue: 0,
    unit: 'km',
    rewardMoney: 200,
    completed: false,
    claimed: false,
  },
  {
    id: 'collect_5',
    title: 'Chasseur de Batteries',
    description: 'Trouver 5 orbes énergétiques cachés dans la ville',
    targetValue: 5,
    currentValue: 0,
    unit: 'orbes',
    rewardMoney: 250,
    completed: false,
    claimed: false,
  },
  {
    id: 'overdrive_boost',
    title: 'Postcombustion Overdrive',
    description: "Activer le mode Overdrive [MAJ / SHIFT] pour franchir les limites de vitesse",
    targetValue: 1,
    currentValue: 0,
    unit: 'activation',
    rewardMoney: 300,
    completed: false,
    claimed: false,
  },
  {
    id: 'speed_100',
    title: 'Mur du Son Street',
    description: 'Atteindre une vitesse phénoménale de 80 km/h',
    targetValue: 80,
    currentValue: 0,
    unit: 'km/h',
    rewardMoney: 500,
    completed: false,
    claimed: false,
  },
];

export function getChallengeKind(id: string): ChallengeKind {
  if (id.startsWith('speed_') || id.startsWith('dyn_speed_')) return 'speed';
  if (id.startsWith('distance_') || id.startsWith('dyn_distance_')) return 'distance';
  if (id.startsWith('collect_') || id.startsWith('dyn_collect_')) return 'collect';
  if (id.startsWith('no_fall_')) return 'no_fall';
  return 'overdrive';
}

/**
 * @param topSpeedKmh top speed of the rider's best board, so speed challenges
 *   are always achievable (the original asked 60-140 km/h even with a 10 km/h board).
 */
export function generateRandomChallenges(topSpeedKmh = 45): Challenge[] {
  const speedTarget = () => Math.max(8, Math.round(topSpeedKmh * (0.55 + Math.random() * 0.4)));
  const templates = [
    { idPrefix: 'dyn_speed_', title: 'Pic de Vitesse', desc: 'Atteindre {val} km/h', unit: 'km/h', getVal: speedTarget, perUnit: 2 },
    { idPrefix: 'dyn_distance_', title: 'Explorateur', desc: "Parcourir {val} km aujourd'hui", unit: 'km', getVal: () => 1 + Math.floor(Math.random() * 8), perUnit: 20 },
    { idPrefix: 'dyn_collect_', title: 'Chasseur de Trésors', desc: 'Collecter {val} orbes', unit: 'orbes', getVal: () => 2 + Math.floor(Math.random() * 8), perUnit: 30 },
  ];

  const challenges: Challenge[] = [];
  const stamp = Date.now();
  for (let i = 0; i < 5; i++) {
    const tpl = templates[Math.floor(Math.random() * templates.length)];
    const val = tpl.getVal();
    challenges.push({
      id: `${tpl.idPrefix}${stamp}_${i}`,
      title: tpl.title,
      description: tpl.desc.replace('{val}', val.toString()),
      targetValue: val,
      currentValue: 0,
      unit: tpl.unit,
      rewardMoney: 50 + val * tpl.perUnit,
      completed: false,
      claimed: false,
    });
  }
  return challenges;
}

/** Current progress of a challenge, from persisted daily counters. */
export function getChallengeProgress(ch: Challenge, s: GameState): number {
  switch (getChallengeKind(ch.id)) {
    case 'speed':
      return s.dailyMaxSpeedKmh ?? 0;
    case 'distance':
      return Math.max(0, (s.totalOdometerKm ?? 0) - (s.dailyOdometerStartKm ?? s.totalOdometerKm ?? 0));
    case 'collect':
      return Math.max(0, (s.collectiblesFound ?? 0) - (s.dailyCollectiblesStart ?? s.collectiblesFound ?? 0));
    case 'no_fall':
      return Math.max(s.dailyBestNoFallKm ?? 0, s.distanceSinceFallKm ?? 0);
    case 'overdrive':
      return s.dailyOverdriveCount ?? 0;
  }
}

export function getAllDailyChallenges(s: GameState): Challenge[] {
  return [...INITIAL_CHALLENGES, ...(s.dynamicChallenges || [])];
}

export function isChallengeComplete(ch: Challenge, s: GameState): boolean {
  return getChallengeProgress(ch, s) >= ch.targetValue;
}

export function countClaimableChallenges(s: GameState): number {
  const claimed = new Set(s.claimedChallengeIds || []);
  return getAllDailyChallenges(s).filter((ch) => !claimed.has(ch.id) && isChallengeComplete(ch, s)).length;
}
