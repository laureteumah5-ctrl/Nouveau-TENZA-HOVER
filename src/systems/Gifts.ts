// Exchanges between players (multiplayer window › Échanges): money, a
// hoverboard, or an insurance for the time the giver chooses. The giver pays
// when sending (the board at its shop price, the insurance for every period
// chosen); the gift then waits in the game server's mailbox (server/gifts.ts)
// until the other player's game picks it up — right away when online, else at
// the next connection — and adds it, telling who it comes from. A gifted
// insurance pays the recipient's periods (30 min of play each, also while
// away) and then ends, or gives the way back to their own insurance.
import type { GameState, GiftLogEntry, InsuranceGift } from '../types';
import { getHoverboard } from '../data/hoverboards';
import { INSURANCE_PLANS, saveGlobalDebitRecord } from '../utils/subscriptions';
import { DEFAULT_PARTS } from '../utils/stats';
import { priceTtc } from './GameRules';

import { GIFT_PERIODS_MAX, INSURANCE_TIERS, validGiftContent, type Gift, type GiftContent, type InsuranceTier } from '../multiplayer/giftProtocol';
import { fmtMoney } from '../utils/units';

export * from '../multiplayer/giftProtocol';

const LOG_KEEP = 30;

/** What the giver pays ($, taxes included, with the giver's own insurance discounts). */
export function giftCost(s: GameState, g: GiftContent): number {
  if (g.kind === 'money') return g.amount;
  if (g.kind === 'board') return priceTtc(s, 'hoverboard', getHoverboard(g.boardId).price, g.boardId);
  return Math.round(INSURANCE_PLANS[g.tier].totalCostTtc * g.periods * 100) / 100;
}

/** Can this player offer it now? */
export function checkGift(s: GameState, g: GiftContent): 'ok' | 'invalid' | 'funds' | 'loan' {
  if (!validGiftContent(g)) return 'invalid';
  // No gift on borrowed money (it would leave the loan's reach)
  if (s.loan) return 'loan';
  return s.money + 1e-6 >= giftCost(s, g) ? 'ok' : 'funds';
}

/** Short wording of a gift, for notifications and the exchange log. */
export function describeGift(g: GiftContent, lang = 'fr'): string {
  const fr = lang === 'fr';
  if (g.kind === 'money') return `${fmtMoney(g.amount, { cents: false })}`;
  if (g.kind === 'board') return getHoverboard(g.boardId).name;
  const plan = INSURANCE_PLANS[g.tier];
  const minutes = g.periods * 30;
  const time = minutes >= 60 ? `${minutes / 60} h` : `${minutes} min`;
  return fr ? `${plan.name} (${time} de jeu)` : `${plan.name} (${time} of play)`;
}

const logged = (s: GameState, e: GiftLogEntry): GiftLogEntry[] => [e, ...(s.giftLog || [])].slice(0, LOG_KEEP);

/** The giver pays (call once the server has taken the gift). */
export function payForGift(s: GameState, g: GiftContent, toName: string, lang = 'fr'): GameState {
  const cost = giftCost(s, g);
  return {
    ...s,
    money: Math.round((s.money - cost) * 100) / 100,
    giftLog: logged(s, { at: Date.now(), dir: 'out', who: toName, what: describeGift(g, lang) }),
  };
}

/**
 * A gift received: added to this game. Returns the new state and the
 * notification (i18n key and its values).
 */
export function receiveGift(s: GameState, gift: Gift, lang = 'fr'): { state: GameState; key: string; params: Record<string, string | number> } {
  const who = gift.from.name || '?';
  const g = gift.gift;
  const what = describeGift(g, lang);
  let state: GameState = s;
  let key = 'n_gift_received';
  const params: Record<string, string | number> = { name: who, what };
  if (g.kind === 'money') {
    state = { ...s, money: Math.round((s.money + g.amount) * 100) / 100 };
  } else if (g.kind === 'board') {
    if (s.ownedHoverboardIds.includes(g.boardId)) {
      // Already in the garage: its value in money instead
      const value = Math.max(0, Math.round(gift.paid));
      state = { ...s, money: Math.round((s.money + value) * 100) / 100 };
      key = 'n_gift_board_owned';
      params.amount = value.toLocaleString('fr-FR');
    } else {
      const board = getHoverboard(g.boardId);
      state = {
        ...s,
        ownedHoverboardIds: [...s.ownedHoverboardIds, g.boardId],
        hoverboardConditions: { ...(s.hoverboardConditions || {}), [g.boardId]: { ...DEFAULT_PARTS } },
        hoverboardHealths: { ...(s.hoverboardHealths || {}), [g.boardId]: 100 },
        hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [g.boardId]: board.autonomyKm },
      };
      if (board.isUltimate) {
        state.autopilotModules = { ...(state.autopilotModules || {}), [g.boardId]: 'pro' };
      }
    }
  } else {
    state = receiveInsurance(s, g.tier, g.periods, who);
  }
  return { state: { ...state, giftLog: logged(state, { at: Date.now(), dir: 'in', who, what }) }, key, params };
}

/**
 * Gifted insurance: without one running, it starts now (its first period of
 * 30 min is the one being played, the rider's own plan comes back after);
 * the same plan as the rider's own: the next periods are paid by the gift;
 * a gift already running: this one follows it.
 */
function receiveInsurance(s: GameState, tier: InsuranceTier, periods: number, from: string): GameState {
  const gifts = s.subscriptionGifts || [];
  if (gifts.length) return { ...s, subscriptionGifts: [...gifts, { tier, periods, from }] };
  const own = s.subscriptionTier ?? null;
  if (own === tier) {
    return { ...s, subscriptionGifts: [{ tier, periods, from }], subscriptionAfterGift: own };
  }
  const plan = INSURANCE_PLANS[tier];
  const playMin = s.subscriptionPlayTimeMinutes || 0;
  const now = new Date();
  const record = {
    id: `gift_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    day: s.currentInGameDay || 1,
    dateStr: `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
    planName: plan.name,
    amount: 0,
    baseAmount: 0,
    taxAmount: 0,
    accountName: s.currentUserAccount || 'Invité / Local',
    periodHours: plan.periodHours,
    status: 'gift' as const,
    details: `Assurance offerte par ${from} : ${periods} × 30 min de jeu (${fmtMoney(0)} prélevé)`,
  };
  saveGlobalDebitRecord(record);
  return {
    ...s,
    subscriptionTier: tier,
    subscriptionDeactivated: false,
    subscriptionGifts: [{ tier, periods: periods - 1, from }],
    subscriptionAfterGift: own,
    subscriptionNextPaymentTimeMin: playMin + plan.periodHours * 60,
    subscriptionNotifiedTimeMin: undefined,
    subscriptionPaymentHistory: [record, ...(s.subscriptionPaymentHistory || [])].slice(0, 50),
  };
}

/** Periods (30 min of play) of gifted insurance still to come, and from whom (the running gift). */
export function giftedInsuranceLeft(s: GameState): { periods: number; from: string } | null {
  const gifts = s.subscriptionGifts || [];
  if (!gifts.length) return null;
  return { periods: gifts.reduce((n, g) => n + Math.max(0, g.periods), 0), from: (gifts.find((g) => g.periods > 0) ?? gifts[0]).from };
}

/** Saved gift fields, checked (see SaveSystem). */
export function sanitizeGiftFields(r: Record<string, unknown>): Pick<GameState, 'subscriptionGifts' | 'subscriptionAfterGift' | 'giftLog'> {
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const gifts: InsuranceGift[] = Array.isArray(r.subscriptionGifts)
    ? r.subscriptionGifts
      .filter((g): g is Record<string, unknown> => Boolean(g) && typeof g === 'object')
      .filter((g) => INSURANCE_TIERS.includes(g.tier as InsuranceTier) && Number.isFinite(g.periods))
      .map((g) => ({ tier: g.tier as InsuranceTier, periods: Math.max(0, Math.min(GIFT_PERIODS_MAX * 20, Math.round(g.periods as number))), from: str(g.from, 24) || '?' }))
      .slice(0, 20)
    : [];
  const after = INSURANCE_TIERS.includes(r.subscriptionAfterGift as InsuranceTier) ? (r.subscriptionAfterGift as InsuranceTier) : null;
  const log: GiftLogEntry[] = Array.isArray(r.giftLog)
    ? r.giftLog
      .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object')
      .filter((e) => (e.dir === 'in' || e.dir === 'out') && Number.isFinite(e.at))
      .map((e) => ({ at: e.at as number, dir: e.dir as 'in' | 'out', who: str(e.who, 24), what: str(e.what, 80) }))
      .slice(0, LOG_KEEP)
    : [];
  return { subscriptionGifts: gifts, subscriptionAfterGift: gifts.length ? after : undefined, giftLog: log };
}
