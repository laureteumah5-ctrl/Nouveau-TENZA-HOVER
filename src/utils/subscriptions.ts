import { GameState, HOVERBOARD_MODELS, SubscriptionPaymentRecord } from '../types';

export const TAX_RATE = 0.1856; // 18.56% Taxe globale obligatoire sur tous les achats & services

export const getTaxAmount = (price: number): number => {
  return parseFloat((price * TAX_RATE).toFixed(2));
};

export const getTotalPriceWithTax = (price: number): number => {
  return parseFloat((price * (1 + TAX_RATE)).toFixed(2));
};

export const GLOBAL_DEBIT_HISTORY_KEY = 'TENZA_GLOBAL_DEBIT_HISTORY';

export const getGlobalDebitHistory = (): SubscriptionPaymentRecord[] => {
  try {
    const raw = localStorage.getItem(GLOBAL_DEBIT_HISTORY_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error loading global debit history', e);
  }
  return [];
};

export const saveGlobalDebitRecord = (record: SubscriptionPaymentRecord) => {
  try {
    const history = getGlobalDebitHistory();
    const updated = [record, ...history.filter((r) => r.id !== record.id)].slice(0, 100);
    localStorage.setItem(GLOBAL_DEBIT_HISTORY_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Error saving global debit record', e);
  }
};

export interface InsurancePlan {
  id: 'basic' | 'confort' | 'elite';
  name: string;
  badge: string;
  periodHours: number; // in hours of gameplay (0.5 = every 30 minutes)
  cost: number; // in $ HT per period
  taxAmount: number; // in $ Tax (18.56%)
  totalCostTtc: number; // in $ TTC
  discountPercentNonHoverboard: number;
  discountPercentHoverboard: number;
  description: string;
  features: string[];
  color: string;
  borderColor: string;
  glowColor: string;
}

export const INSURANCE_PLANS: Record<'basic' | 'confort' | 'elite', InsurancePlan> = {
  basic: {
    id: 'basic',
    name: 'Assurance Eco Basic',
    badge: 'ECO BASIC -5%',
    periodHours: 0.5, // billed every 30 minutes of play
    cost: 16.99,
    taxAmount: getTaxAmount(16.99),
    totalCostTtc: getTotalPriceWithTax(16.99),
    discountPercentNonHoverboard: 5,
    discountPercentHoverboard: 5,
    description: 'Protection basique à prix réduit avec préavis. -5% sur tous les articles, accessoires, pièces et customisations.',
    features: [
      'Coût : 16,99 $ HT (+18,56% taxes = 20,14 $ TTC) toutes les 30 min de jeu',
      '-5% de réduction immédiate sur tous les achats et accessoires',
      '-5% sur les customisations, pièces détachées et améliorations',
      'Préavis d\'échéance automatique envoyé avant chaque prélèvement',
      'Historique bancaire détaillé des débits par compte'
    ],
    color: 'from-blue-600/30 to-cyan-600/10',
    borderColor: 'border-cyan-500/50',
    glowColor: 'shadow-[0_0_15px_rgba(6,182,212,0.3)]',
  },
  confort: {
    id: 'confort',
    name: 'Assurance Confort Pro',
    badge: 'CONFORT PRO -5%',
    periodHours: 0.5, // billed every 30 minutes of play
    cost: 36.99,
    taxAmount: getTaxAmount(36.99),
    totalCostTtc: getTotalPriceWithTax(36.99),
    discountPercentNonHoverboard: 5,
    discountPercentHoverboard: 5,
    description: 'Couverture complète idéale pour pilotes réguliers. -5% sur TOUT, recharges EV optimisées et préavis régulier.',
    features: [
      'Coût : 36,99 $ HT (+18,56% taxes = 43,85 $ TTC) toutes les 30 min de jeu',
      '-5% de réduction immédiate sur tous les achats et customisations',
      '-80% sur le tarif de recharge à la borne EV !',
      '-5% sur l\'autopilote, améliorations spéciales et révisions en station',
      'Préavis d\'échéance avec alerte sonore & visuelle avant débit',
      'Historique de prélèvement multi-comptes'
    ],
    color: 'from-purple-600/30 to-indigo-600/10',
    borderColor: 'border-purple-500/50',
    glowColor: 'shadow-[0_0_20px_rgba(168,85,247,0.35)]',
  },
  elite: {
    id: 'elite',
    name: 'Assurance Elite Ultra',
    badge: 'ELITE ULTRA -45%',
    periodHours: 0.5, // billed every 30 minutes of play
    cost: 158.99,
    taxAmount: getTaxAmount(158.99),
    totalCostTtc: getTotalPriceWithTax(158.99),
    discountPercentNonHoverboard: 45,
    discountPercentHoverboard: 45,
    description: 'L\'assurance VIP suprême. -45% sur TOUS les achats, Recharges 100% GRATUITES, Réparations 0$ et Hoverboard Ultime à 7 000 $ !',
    features: [
      'Coût : 158,99 $ HT (+18,56% taxes = 188,50 $ TTC) toutes les 30 min de jeu',
      'Recharges à la borne EV 100% GRATUITES (0 $) !',
      '-45% sur TOUS les achats (hoverboards, accessoires, chargeurs, autopilote, améliorations, customisations, réparations)',
      'Hoverboard Ultime (Godmode Infinity) à 7 000 $ au lieu de 50 000 $ !',
      'Réparation GRATUITE (0 $) quand la santé/pièce est détruite entre 20% et 50%',
      'Préavis d\'échéance avec notification et traçabilité bancaire complète'
    ],
    color: 'from-amber-500/30 via-emerald-600/20 to-yellow-500/10',
    borderColor: 'border-amber-400/80',
    glowColor: 'shadow-[0_0_25px_rgba(251,191,36,0.45)]',
  },
};

/**
 * Calculate discounted price according to active insurance subscription:
 * Eco Basic and Confort Pro -5 % (Confort -80 % on charging), Elite Ultra -45 %
 * on every purchase (charging free, repairs free between 20 and 50 %, the
 * Ultimate board at 7 000 $).
 */
export function getDiscountedItemPrice(
  // ev_charging: energy bought at a charging terminal; charger: the onboard charger modules sold in the shop
  itemCategory: 'hoverboard' | 'accessory' | 'charger' | 'ev_charging' | 'upgrade' | 'autopilot' | 'customization' | 'service_repair' | 'other',
  basePrice: number,
  tier?: 'basic' | 'confort' | 'elite' | null,
  options?: {
    hoverboardId?: number;
    healthPercent?: number; // for service_repair free check
  }
): number {
  if (!tier || basePrice <= 0) return basePrice;

  const isSmallDecimal = basePrice < 1;

  // Each insurance gives 5% discount (-5%)
  let multiplier = 0.95;

  if (tier === 'basic') {
    multiplier = 0.95; // -5%
  } else if (tier === 'confort') {
    if (itemCategory === 'ev_charging') {
      multiplier = 0.20; // -80% on EV charging
    } else {
      multiplier = 0.95; // -5%
    }
  } else if (tier === 'elite') {
    multiplier = 0.55; // -45% on every purchase
    if (itemCategory === 'hoverboard') {
      if (options?.hoverboardId === 12) {
        return Math.min(7000, parseFloat((basePrice * multiplier).toFixed(2))); // Ultimate board promotional rate
      }
    } else if (itemCategory === 'service_repair') {
      const h = options?.healthPercent ?? 100;
      // When hoverboard health/part condition is damaged between 20% and 50%, repair is FREE (0$)
      if (h >= 20 && h <= 50) {
        return 0;
      }
    } else if (itemCategory === 'ev_charging') {
      return 0; // charging 100% FREE!
    }
  }

  const discounted = basePrice * multiplier;
  if (isSmallDecimal) {
    return parseFloat(discounted.toFixed(4));
  }
  return parseFloat(discounted.toFixed(2));
}

/**
 * Process gameplay time tick (in minutes) and automatically handle the subscription billing (every 30 minutes of play) & advance notice
 */
export function processSubscriptionPlayTimeTick(prev: GameState, addedSeconds: number = 1): GameState {
  if (!prev.subscriptionTier) {
    return prev;
  }

  const plan = INSURANCE_PLANS[prev.subscriptionTier];
  if (!plan) return prev;

  const currentPlayTimeMinutes = (prev.subscriptionPlayTimeMinutes || 0) + (addedSeconds / 60);
  const periodMinutes = plan.periodHours * 60; // 30 minutes
  let nextPaymentTimeMin = prev.subscriptionNextPaymentTimeMin;

  // No due date yet, or one left over from the old 2-hour cycle: the next one is at most one period away
  if (!nextPaymentTimeMin || nextPaymentTimeMin <= currentPlayTimeMinutes - periodMinutes || nextPaymentTimeMin > currentPlayTimeMinutes + periodMinutes) {
    nextPaymentTimeMin = currentPlayTimeMinutes + periodMinutes;
  }

  let state: GameState = {
    ...prev,
    subscriptionPlayTimeMinutes: parseFloat(currentPlayTimeMinutes.toFixed(3)),
    subscriptionNextPaymentTimeMin: parseFloat(nextPaymentTimeMin.toFixed(3)),
  };

  const minutesRemaining = nextPaymentTimeMin - currentPlayTimeMinutes;
  const currentNotifiedMin = prev.subscriptionNotifiedTimeMin;
  const currentAccount = prev.currentUserAccount || 'Invité / Local';
  const totalTtc = plan.totalCostTtc;
  const taxAmt = plan.taxAmount;

  // 1. Advance notice / préavis: 5 minutes before each payment
  if (minutesRemaining <= 5 && minutesRemaining > 0) {
    const isAlreadyNotifiedForThisCycle = currentNotifiedMin !== undefined && Math.abs(currentNotifiedMin - nextPaymentTimeMin) < 1;
    if (!isAlreadyNotifiedForThisCycle) {
      state.subscriptionNotifiedTimeMin = nextPaymentTimeMin;
      const isLowBalance = state.money < totalTtc;
      state.subscriptionNoticeToast = isLowBalance
        ? `⚠️ PRÉAVIS ASSURANCE : Votre abonnement ${plan.name} (${totalTtc} $ TTC dont ${taxAmt} $ taxes 18,56%) sera prélevé dans ${Math.ceil(minutesRemaining)} min sur le compte [${currentAccount}] ! Solde insuffisant (${Math.floor(state.money)} $).`
        : `⚠️ PRÉAVIS ASSURANCE : Renouvellement de votre ${plan.name} prévu dans ${Math.ceil(minutesRemaining)} min sur le compte [${currentAccount}]. Montant : ${totalTtc} $ TTC (${plan.cost} $ HT + ${taxAmt} $ taxe 18,56%).`;
    }
  }

  // 2. Payment due (30 minutes elapsed)
  if (currentPlayTimeMinutes >= nextPaymentTimeMin) {
    const newNextPaymentMin = currentPlayTimeMinutes + periodMinutes;
    const now = new Date();
    const dateStr = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    if (state.money >= totalTtc) {
      // Successful automatic deduction
      const newMoney = parseFloat((state.money - totalTtc).toFixed(2));

      const newRecord: SubscriptionPaymentRecord = {
        id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        day: state.currentInGameDay || 1,
        dateStr: `${dateStr} (${Math.round(currentPlayTimeMinutes / 60)}h de jeu)`,
        planName: plan.name,
        amount: totalTtc,
        baseAmount: plan.cost,
        taxAmount: taxAmt,
        accountName: currentAccount,
        periodHours: plan.periodHours,
        status: 'renewed',
        details: `Prélèvement automatique (30 min de jeu) : ${plan.cost} $ HT + ${taxAmt} $ Taxe 18,56% = ${totalTtc} $ TTC`,
      };

      saveGlobalDebitRecord(newRecord);
      const existingHistory = state.subscriptionPaymentHistory || [];

      state = {
        ...state,
        money: newMoney,
        subscriptionNextPaymentTimeMin: newNextPaymentMin,
        subscriptionLastPaymentDay: state.currentInGameDay || 1,
        subscriptionNotifiedTimeMin: undefined,
        subscriptionNoticeToast: `✅ ASSURANCE PRÉLEVÉE (30 MIN) : ${totalTtc} $ TTC (${plan.cost} $ HT + ${taxAmt} $ taxes) prélevés pour ${plan.name} sur le compte [${currentAccount}]. Prochaine échéance dans 30 min.`,
        subscriptionPaymentHistory: [newRecord, ...existingHistory].slice(0, 50),
      };
    } else {
      // Insolvency -> Cancel subscription
      const starterBoard = HOVERBOARD_MODELS[0];
      const currentBoard = HOVERBOARD_MODELS[state.equippedHoverboardId];
      const isExempt = currentBoard?.noInsuranceRequired;

      const failedRecord: SubscriptionPaymentRecord = {
        id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        day: state.currentInGameDay || 1,
        dateStr: `${dateStr} (${Math.round(currentPlayTimeMinutes / 60)}h de jeu)`,
        planName: plan.name,
        amount: totalTtc,
        baseAmount: plan.cost,
        taxAmount: taxAmt,
        accountName: currentAccount,
        periodHours: plan.periodHours,
        status: 'failed',
        details: `Échec du prélèvement (30 min) (${Math.floor(state.money)} $ dispo / ${totalTtc} $ requis avec taxes) - Abonnement résilié`,
      };

      saveGlobalDebitRecord(failedRecord);
      const existingHistory = state.subscriptionPaymentHistory || [];

      state = {
        ...state,
        subscriptionTier: null,
        subscriptionNextPaymentTimeMin: undefined,
        subscriptionNextPaymentDay: undefined,
        subscriptionLastPaymentDay: undefined,
        subscriptionNotifiedTimeMin: undefined,
        subscriptionNotifiedDay: undefined,
        equippedHoverboardId: isExempt ? state.equippedHoverboardId : 0,
        currentBatteryKm: isExempt ? state.currentBatteryKm : Math.min(starterBoard.autonomyKm, state.currentBatteryKm),
        subscriptionNoticeToast: `❌ ASSURANCE RÉSILIÉE (DÉFAUT DE PAIEMENT) : Solde insuffisant (${Math.floor(state.money)} $ / ${totalTtc} $ TTC avec taxes 18,56%). Privilèges retirés.`,
        subscriptionPaymentHistory: [failedRecord, ...existingHistory].slice(0, 50),
      };
    }
  }

  return state;
}

/**
 * Backward-compatible day progression tick
 */
export function processSubscriptionDayTick(prev: GameState, newDay: number): GameState {
  return processSubscriptionPlayTimeTick(prev, 60); // 1 virtual min per day step
}

/**
 * Process offline inactivity subscription billing:
 * Charges subscription every 2 days of inactivity when offline/out of game,
 * unless subscriptionDeactivated is true.
 */
export function processOfflineSubscriptionCheck(prev: GameState): GameState {
  if (!prev.subscriptionTier || prev.subscriptionDeactivated) {
    return { ...prev, lastActiveTimestamp: Date.now() };
  }

  const now = Date.now();
  const lastActive = prev.lastActiveTimestamp || now;
  const elapsedMs = now - lastActive;
  const offlineDays = elapsedMs / (1000 * 60 * 60 * 24);

  if (offlineDays < 2) {
    return { ...prev, lastActiveTimestamp: now };
  }

  const cycles = Math.floor(offlineDays / 2);
  const plan = INSURANCE_PLANS[prev.subscriptionTier];
  if (!plan) return { ...prev, lastActiveTimestamp: now };

  let currentMoney = prev.money;
  let currentTier = prev.subscriptionTier;
  let noticeToast = prev.subscriptionNoticeToast;
  let history = [...(prev.subscriptionPaymentHistory || [])];
  let equippedId = prev.equippedHoverboardId;
  let battery = prev.currentBatteryKm;
  let deactivated = prev.subscriptionDeactivated;

  let successfulCycles = 0;
  for (let i = 0; i < cycles; i++) {
    const totalTtc = plan.totalCostTtc;
    const taxAmt = plan.taxAmount;
    if (currentMoney >= totalTtc) {
      currentMoney = parseFloat((currentMoney - totalTtc).toFixed(2));
      successfulCycles++;
      const nowDt = new Date();
      const dateStr = `${nowDt.toLocaleDateString('fr-FR')} ${nowDt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
      const record: SubscriptionPaymentRecord = {
        id: `pay_offline_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 4)}`,
        day: prev.currentInGameDay || 1,
        dateStr: `${dateStr} (Renouvellement hors-ligne ${Math.floor(offlineDays)}j)`,
        planName: plan.name,
        amount: totalTtc,
        baseAmount: plan.cost,
        taxAmount: taxAmt,
        accountName: prev.currentUserAccount || 'Invité / Local',
        periodHours: plan.periodHours,
        status: 'renewed',
        details: `Prélèvement hors-ligne (${(i+1)*2}j d'inactivité) : ${plan.cost} $ HT + ${taxAmt} $ taxes = ${totalTtc} $ TTC`,
      };
      saveGlobalDebitRecord(record);
      history.unshift(record);
    } else {
      currentTier = null as any;
      deactivated = false;
      const starterBoard = HOVERBOARD_MODELS[0];
      const currentBoard = HOVERBOARD_MODELS[equippedId];
      const isExempt = currentBoard?.noInsuranceRequired;
      if (!isExempt) {
        equippedId = 0;
        battery = Math.min(starterBoard.autonomyKm, battery);
      }
      const failRecord: SubscriptionPaymentRecord = {
        id: `pay_offline_fail_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        day: prev.currentInGameDay || 1,
        dateStr: new Date().toLocaleDateString('fr-FR'),
        planName: plan.name,
        amount: totalTtc,
        baseAmount: plan.cost,
        taxAmount: taxAmt,
        accountName: prev.currentUserAccount || 'Invité / Local',
        periodHours: plan.periodHours,
        status: 'failed',
        details: `Échec du prélèvement hors-ligne (${Math.floor(offlineDays)}j d'inactivité, solde ${Math.floor(currentMoney)} $) - Abonnement résilié`,
      };
      saveGlobalDebitRecord(failRecord);
      history.unshift(failRecord);
      noticeToast = `❌ ASSURANCE RÉSILIÉE HORS-LIGNE : Défaut de paiement après ${Math.floor(offlineDays)} jours d'inactivité. Solde insuffisant (${Math.floor(currentMoney)} $ / ${totalTtc} $ TTC).`;
      break;
    }
  }

  if (successfulCycles > 0 && currentTier) {
    noticeToast = `✅ ABONNEMENT RENOUVELÉ HORS-LIGNE : ${successfulCycles} échéance(s) (${successfulCycles * plan.totalCostTtc} $ TTC) prélevée(s) suite à ${Math.floor(offlineDays)} jours d'inactivité hors-ligne.`;
  }

  return {
    ...prev,
    money: currentMoney,
    subscriptionTier: currentTier,
    subscriptionDeactivated: deactivated,
    subscriptionPaymentHistory: history.slice(0, 50),
    subscriptionNoticeToast: noticeToast,
    equippedHoverboardId: equippedId,
    currentBatteryKm: battery,
    lastActiveTimestamp: now,
  };
}

