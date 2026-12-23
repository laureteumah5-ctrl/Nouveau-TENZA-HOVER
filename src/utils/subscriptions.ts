import { GameState, HOVERBOARD_MODELS, SubscriptionPaymentRecord } from '../types';
import { getHoverboard } from '../data/hoverboards';
import { fmtMoney } from './units';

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
  /** Autopilot module included while the insurance runs (on every board). */
  autopilot: 'basic' | 'advanced' | 'pro';
  description: string;
  features: string[];
  color: string;
  borderColor: string;
  glowColor: string;
}

/** Insurance prices went up 20 % when the autopilot modules came with them. */
export const PRICE_INCREASE = 1.2;
/** Away from the game: billed every 7 days, 15 % less than a period played. */
export const OFFLINE_CYCLE_DAYS = 7;
export const OFFLINE_DISCOUNT = 0.15;

const round2 = (n: number) => Math.round(n * 100) / 100;
/** 20.39 → "20,39 $" */
const usd = (n: number) => fmtMoney(n);
/** Price of a plan: the former price + 20 %, with its tax. */
const priced = (before: number) => {
  const cost = round2(before * PRICE_INCREASE);
  return { cost, taxAmount: getTaxAmount(cost), totalCostTtc: getTotalPriceWithTax(cost) };
};
/** What one week away from the game costs: 15 % off the price HT, then the tax. */
export const offlineCharge = (costHt: number) => {
  const baseAmt = round2(costHt * (1 - OFFLINE_DISCOUNT));
  const taxAmt = getTaxAmount(baseAmt);
  return { baseAmt, taxAmt, totalTtc: round2(baseAmt + taxAmt) };
};
const billing = (p: { cost: number; taxAmount: number; totalCostTtc: number }) => [
  `Coût : ${usd(p.cost)} HT (+18,56% taxes = ${usd(p.totalCostTtc)} TTC) toutes les 30 min de jeu`,
  `Absent du jeu : prélevé tous les ${OFFLINE_CYCLE_DAYS} jours, ${Math.round(OFFLINE_DISCOUNT * 100)} % moins cher (${usd(offlineCharge(p.cost).totalTtc)} TTC)`,
];

const BASIC = priced(16.99), CONFORT = priced(36.99), ELITE = priced(158.99);

export const INSURANCE_PLANS: Record<'basic' | 'confort' | 'elite', InsurancePlan> = {
  basic: {
    id: 'basic',
    name: 'Assurance Eco Basic',
    badge: 'ECO BASIC -5%',
    periodHours: 0.5, // billed every 30 minutes of play
    ...BASIC,
    discountPercentNonHoverboard: 5,
    discountPercentHoverboard: 5,
    autopilot: 'basic',
    description: 'Protection basique à prix réduit avec préavis, autopilote Basic inclus. -5% sur tous les articles, accessoires, pièces et customisations.',
    features: [
      ...billing(BASIC),
      '🤖 Autopilote BASIC inclus sur tous vos hoverboards',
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
    ...CONFORT,
    discountPercentNonHoverboard: 5,
    discountPercentHoverboard: 5,
    autopilot: 'advanced',
    description: 'Couverture complète idéale pour pilotes réguliers, autopilote Advanced inclus. -5% sur TOUT, recharges EV optimisées et préavis régulier.',
    features: [
      ...billing(CONFORT),
      '🤖 Autopilote ADVANCED inclus sur tous vos hoverboards',
      '-5% de réduction immédiate sur tous les achats et customisations',
      '-80% sur le tarif de recharge à la borne EV !',
      '-5% sur les améliorations spéciales et révisions en station',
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
    ...ELITE,
    discountPercentNonHoverboard: 45,
    discountPercentHoverboard: 45,
    autopilot: 'pro',
    description: 'L\'assurance VIP suprême, autopilote Pro inclus. -45% sur TOUS les achats, Recharges 100% GRATUITES, Réparations 0$ et Hoverboard Ultime à 7 000 $ !',
    features: [
      ...billing(ELITE),
      '🤖 Autopilote PRO inclus sur tous vos hoverboards',
      '🧠 TENZA Pilote : l’IA entraînée au volant de votre autopilote (exclusivité Elite Ultra)',
      'Recharges à la borne EV 100% GRATUITES (0 $) !',
      '-45% sur TOUS les achats (hoverboards, accessoires, chargeurs, améliorations, customisations, réparations)',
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
/**
 * Insurance given by other players (Échanges, see systems/Gifts): the period
 * that falls due is paid by the first gift still running (its plan is the
 * rider's while it lasts), the rider's money is not touched. Once every gift
 * is used up: back to the rider's own insurance (billed as usual from then
 * on), or without one, no insurance any more.
 * - paid: this period is paid by a gift,
 * - back: gifts over, the rider's own plan is back and must be billed now,
 * - ended: gifts over and no insurance of the rider's own,
 * - null: no gift involved.
 */
export function payPeriodFromGifts(s: GameState, label: string): { kind: 'paid' | 'back' | 'ended'; state: GameState; from: string } | null {
  const all = s.subscriptionGifts || [];
  if (!all.length) return null;
  const running = all.filter((g) => g.periods > 0);
  const lastFrom = all[all.length - 1].from;
  if (running.length) {
    const g = { ...running[0], periods: running[0].periods - 1 };
    const plan = INSURANCE_PLANS[g.tier];
    const record: SubscriptionPaymentRecord = {
      id: `gift_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      day: s.currentInGameDay || 1,
      dateStr: label,
      planName: plan.name,
      amount: 0,
      baseAmount: 0,
      taxAmount: 0,
      accountName: s.currentUserAccount || 'Invité / Local',
      periodHours: plan.periodHours,
      status: 'gift',
      details: `Période de 30 min offerte par ${g.from} (cadeau) : ${fmtMoney(0)} prélevé`,
    };
    saveGlobalDebitRecord(record);
    const left = g.periods + running.slice(1).reduce((n, x) => n + x.periods, 0);
    return {
      kind: 'paid',
      from: g.from,
      state: {
        ...s,
        subscriptionTier: g.tier,
        subscriptionDeactivated: false,
        subscriptionGifts: [g, ...running.slice(1)],
        subscriptionPaymentHistory: [record, ...(s.subscriptionPaymentHistory || [])].slice(0, 50),
        subscriptionNoticeToast: `🎁 ASSURANCE OFFERTE : ${plan.name} payée par ${g.from} pour 30 min de jeu (${fmtMoney(0)} pour vous${left > 0 ? `, encore ${left} × 30 min offertes` : ''}).`,
      },
    };
  }
  const after = s.subscriptionAfterGift ?? null;
  const base: GameState = { ...s, subscriptionGifts: [], subscriptionAfterGift: undefined };
  if (after && INSURANCE_PLANS[after]) return { kind: 'back', from: lastFrom, state: { ...base, subscriptionTier: after } };
  return {
    kind: 'ended',
    from: lastFrom,
    state: {
      ...base,
      subscriptionTier: null,
      subscriptionNextPaymentTimeMin: undefined,
      subscriptionNotifiedTimeMin: undefined,
      subscriptionNoticeToast: `🎁 L'assurance offerte par ${lastFrom} est terminée (rien ne vous a été prélevé).`,
    },
  };
}

export function processSubscriptionPlayTimeTick(prev: GameState, addedSeconds: number = 1): GameState {
  if (!prev.subscriptionTier) {
    return prev;
  }

  let plan = INSURANCE_PLANS[prev.subscriptionTier];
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
  let totalTtc = plan.totalCostTtc;
  let taxAmt = plan.taxAmount;
  const giftRunning = (prev.subscriptionGifts || []).find((g) => g.periods > 0);
  const giftOver = (prev.subscriptionGifts || []).length > 0 && !giftRunning;

  // 1. Advance notice / préavis: 5 minutes before each payment
  if (minutesRemaining <= 5 && minutesRemaining > 0) {
    const isAlreadyNotifiedForThisCycle = currentNotifiedMin !== undefined && Math.abs(currentNotifiedMin - nextPaymentTimeMin) < 1;
    if (!isAlreadyNotifiedForThisCycle && (giftRunning || (giftOver && !prev.subscriptionAfterGift))) {
      // Gifted insurance: nothing to pay (the next period is offered, or it simply ends)
      state.subscriptionNotifiedTimeMin = nextPaymentTimeMin;
      state.subscriptionNoticeToast = giftRunning
        ? `🎁 PRÉAVIS : la prochaine période de votre assurance est offerte par ${giftRunning.from} (${fmtMoney(0)} prélevé).`
        : `🎁 PRÉAVIS : l'assurance offerte par ${prev.subscriptionGifts![prev.subscriptionGifts!.length - 1].from} se termine dans ${Math.ceil(minutesRemaining)} min (rien ne sera prélevé).`;
    } else if (!isAlreadyNotifiedForThisCycle) {
      state.subscriptionNotifiedTimeMin = nextPaymentTimeMin;
      const isLowBalance = state.money < totalTtc;
      state.subscriptionNoticeToast = isLowBalance
        ? `⚠️ PRÉAVIS ASSURANCE : Votre abonnement ${plan.name} (${fmtMoney(totalTtc)} TTC dont ${fmtMoney(taxAmt)} taxes 18,56%) sera prélevé dans ${Math.ceil(minutesRemaining)} min sur le compte [${currentAccount}] ! Solde insuffisant (${fmtMoney(state.money, { cents: false })}).`
        : `⚠️ PRÉAVIS ASSURANCE : Renouvellement de votre ${plan.name} prévu dans ${Math.ceil(minutesRemaining)} min sur le compte [${currentAccount}]. Montant : ${fmtMoney(totalTtc)} TTC (${fmtMoney(plan.cost)} HT + ${fmtMoney(taxAmt)} taxe 18,56%).`;
    }
  }

  // 2. Payment due (30 minutes elapsed)
  if (currentPlayTimeMinutes >= nextPaymentTimeMin) {
    const newNextPaymentMin = currentPlayTimeMinutes + periodMinutes;
    const now = new Date();
    const dateStr = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    // Insurance given by another player pays first
    const gift = payPeriodFromGifts(state, `${dateStr} (${Math.round(currentPlayTimeMinutes / 60)}h de jeu)`);
    if (gift?.kind === 'paid') {
      return { ...gift.state, subscriptionNextPaymentTimeMin: newNextPaymentMin, subscriptionLastPaymentDay: state.currentInGameDay || 1, subscriptionNotifiedTimeMin: undefined };
    }
    if (gift?.kind === 'ended') return gift.state;
    if (gift?.kind === 'back') {
      // Back to the rider's own plan: billed now, as usual
      state = gift.state;
      plan = INSURANCE_PLANS[state.subscriptionTier!];
      totalTtc = plan.totalCostTtc;
      taxAmt = plan.taxAmount;
    }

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
        details: `Prélèvement automatique (30 min de jeu) : ${fmtMoney(plan.cost)} HT + ${fmtMoney(taxAmt)} Taxe 18,56% = ${fmtMoney(totalTtc)} TTC`,
      };

      saveGlobalDebitRecord(newRecord);
      const existingHistory = state.subscriptionPaymentHistory || [];

      state = {
        ...state,
        money: newMoney,
        subscriptionNextPaymentTimeMin: newNextPaymentMin,
        subscriptionLastPaymentDay: state.currentInGameDay || 1,
        subscriptionNotifiedTimeMin: undefined,
        subscriptionNoticeToast: `✅ ASSURANCE PRÉLEVÉE (30 MIN) : ${fmtMoney(totalTtc)} TTC (${fmtMoney(plan.cost)} HT + ${fmtMoney(taxAmt)} taxes) prélevés pour ${plan.name} sur le compte [${currentAccount}]. Prochaine échéance dans 30 min.`,
        subscriptionPaymentHistory: [newRecord, ...existingHistory].slice(0, 50),
      };
    } else {
      // Insolvency -> Cancel subscription
      const starterBoard = HOVERBOARD_MODELS[0];
      const currentBoard = getHoverboard(state.equippedHoverboardId);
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
        details: `Échec du prélèvement (30 min) (${fmtMoney(state.money, { cents: false })} dispo / ${fmtMoney(totalTtc)} requis avec taxes) - Abonnement résilié`,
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
        subscriptionNoticeToast: `❌ ASSURANCE RÉSILIÉE (DÉFAUT DE PAIEMENT) : Solde insuffisant (${fmtMoney(state.money, { cents: false })} / ${fmtMoney(totalTtc)} TTC avec taxes 18,56%). Privilèges retirés.`,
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
 * Process offline inactivity subscription billing: away from the game, an
 * active insurance is billed every OFFLINE_CYCLE_DAYS (7) days, 15 % less
 * than a period played, unless subscriptionDeactivated is true.
 */
export function processOfflineSubscriptionCheck(prev: GameState): GameState {
  if (!prev.subscriptionTier || prev.subscriptionDeactivated) {
    return { ...prev, lastActiveTimestamp: Date.now() };
  }

  const now = Date.now();
  const lastActive = prev.lastActiveTimestamp || now;
  const elapsedMs = now - lastActive;
  const offlineDays = elapsedMs / (1000 * 60 * 60 * 24);

  if (offlineDays < OFFLINE_CYCLE_DAYS) {
    return { ...prev, lastActiveTimestamp: now };
  }

  const cycles = Math.floor(offlineDays / OFFLINE_CYCLE_DAYS);
  if (!INSURANCE_PLANS[prev.subscriptionTier]) return { ...prev, lastActiveTimestamp: now };

  let st: GameState = { ...prev };
  let noticeToast = prev.subscriptionNoticeToast;
  let successfulCycles = 0;
  let paidTotal = 0;
  let giftCycles = 0;
  let giftFrom = '';

  for (let i = 0; i < cycles; i++) {
    if (!st.subscriptionTier) break;
    // Insurance given by another player pays first (even while the rider is away)
    const gift = payPeriodFromGifts(st, `${new Date().toLocaleDateString('fr-FR')} (hors-ligne ${Math.floor(offlineDays)}j)`);
    if (gift?.kind === 'paid') {
      st = gift.state;
      giftCycles++;
      giftFrom = gift.from;
      continue;
    }
    if (gift?.kind === 'ended') {
      st = gift.state;
      noticeToast = gift.state.subscriptionNoticeToast;
      break;
    }
    if (gift?.kind === 'back') st = gift.state;

    const plan = INSURANCE_PLANS[st.subscriptionTier!];
    // Away from the game: 15 % less than a period played
    const { baseAmt, taxAmt, totalTtc } = offlineCharge(plan.cost);
    if (st.money >= totalTtc) {
      successfulCycles++;
      paidTotal += totalTtc;
      const nowDt = new Date();
      const dateStr = `${nowDt.toLocaleDateString('fr-FR')} ${nowDt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
      const record: SubscriptionPaymentRecord = {
        id: `pay_offline_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 4)}`,
        day: prev.currentInGameDay || 1,
        dateStr: `${dateStr} (Renouvellement hors-ligne ${Math.floor(offlineDays)}j)`,
        planName: plan.name,
        amount: totalTtc,
        baseAmount: baseAmt,
        taxAmount: taxAmt,
        accountName: prev.currentUserAccount || 'Invité / Local',
        periodHours: plan.periodHours,
        status: 'renewed',
        details: `Prélèvement hors-ligne (${(i + 1) * OFFLINE_CYCLE_DAYS}j d'absence, -${Math.round(OFFLINE_DISCOUNT * 100)} %) : ${fmtMoney(baseAmt)} HT + ${fmtMoney(taxAmt)} taxes = ${fmtMoney(totalTtc)} TTC`,
      };
      saveGlobalDebitRecord(record);
      st = {
        ...st,
        money: parseFloat((st.money - totalTtc).toFixed(2)),
        subscriptionPaymentHistory: [record, ...(st.subscriptionPaymentHistory || [])].slice(0, 50),
      };
    } else {
      const starterBoard = HOVERBOARD_MODELS[0];
      const currentBoard = getHoverboard(st.equippedHoverboardId);
      const isExempt = currentBoard?.noInsuranceRequired;
      const failRecord: SubscriptionPaymentRecord = {
        id: `pay_offline_fail_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        day: prev.currentInGameDay || 1,
        dateStr: new Date().toLocaleDateString('fr-FR'),
        planName: plan.name,
        amount: totalTtc,
        baseAmount: baseAmt,
        taxAmount: taxAmt,
        accountName: prev.currentUserAccount || 'Invité / Local',
        periodHours: plan.periodHours,
        status: 'failed',
        details: `Échec du prélèvement hors-ligne (${Math.floor(offlineDays)}j d'inactivité, solde ${fmtMoney(st.money, { cents: false })}) - Abonnement résilié`,
      };
      saveGlobalDebitRecord(failRecord);
      st = {
        ...st,
        subscriptionTier: null,
        subscriptionDeactivated: false,
        equippedHoverboardId: isExempt ? st.equippedHoverboardId : 0,
        currentBatteryKm: isExempt ? st.currentBatteryKm : Math.min(starterBoard.autonomyKm, st.currentBatteryKm),
        subscriptionPaymentHistory: [failRecord, ...(st.subscriptionPaymentHistory || [])].slice(0, 50),
      };
      noticeToast = `❌ ASSURANCE RÉSILIÉE HORS-LIGNE : Défaut de paiement après ${Math.floor(offlineDays)} jours d'inactivité. Solde insuffisant (${fmtMoney(st.money, { cents: false })} / ${fmtMoney(totalTtc)} TTC).`;
      break;
    }
  }

  if (successfulCycles > 0 && st.subscriptionTier) {
    noticeToast = `✅ ABONNEMENT RENOUVELÉ HORS-LIGNE : ${successfulCycles} échéance(s) de ${OFFLINE_CYCLE_DAYS} jours (${fmtMoney(parseFloat(paidTotal.toFixed(2)))} TTC, ${Math.round(OFFLINE_DISCOUNT * 100)} % moins cher qu'en jeu) prélevée(s) pendant vos ${Math.floor(offlineDays)} jours d'absence.`;
  } else if (giftCycles > 0 && st.subscriptionTier) {
    noticeToast = `🎁 ASSURANCE OFFERTE : ${giftCycles} échéance(s) payée(s) par ${giftFrom} pendant votre absence (${fmtMoney(0)} prélevé).`;
  }

  return {
    ...st,
    subscriptionNoticeToast: noticeToast,
    lastActiveTimestamp: now,
  };
}

