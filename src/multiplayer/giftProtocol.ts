// Gifts between players, as they travel: what a gift is and its bounds,
// checked by the game and by the server's mailbox (server/gifts.ts). The
// rules of the game (costs, what a received gift does) are in systems/Gifts.
import { HOVERBOARD_MODELS } from '../data/hoverboards';

export type InsuranceTier = 'basic' | 'confort' | 'elite';
export const INSURANCE_TIERS: InsuranceTier[] = ['basic', 'confort', 'elite'];

export type GiftContent =
  | { kind: 'money'; amount: number }
  | { kind: 'board'; boardId: number }
  | { kind: 'insurance'; tier: InsuranceTier; periods: number };

/** A gift as kept by the server and handed to the recipient. */
export interface Gift {
  id: string;
  from: { code: string; name: string };
  to: string;
  /** Server time it was sent (ms). */
  at: number;
  gift: GiftContent;
  /** What the giver paid ($): a board already owned is turned into this much money. */
  paid: number;
}

export const GIFT_MONEY_MIN = 1;
export const GIFT_MONEY_MAX = 1_000_000;
/** Insurance: periods of 30 min of play that can be offered (choices shown), and the most. */
export const GIFT_PERIOD_CHOICES = [1, 2, 4, 8, 16, 48];
export const GIFT_PERIODS_MAX = 96;
/** Most a gift can have cost (the dearest board, the longest elite insurance, the most money). */
export const GIFT_PAID_MAX = 2_000_000;

/** Boards that can be offered (all but the starter board). */
export function giftableBoards(): number[] {
  return HOVERBOARD_MODELS.filter((b) => b.id !== 0).map((b) => b.id);
}

/** Shape and bounds of a gift. */
export function validGiftContent(g: unknown): g is GiftContent {
  if (!g || typeof g !== 'object') return false;
  const r = g as Record<string, unknown>;
  if (r.kind === 'money') return Number.isInteger(r.amount) && (r.amount as number) >= GIFT_MONEY_MIN && (r.amount as number) <= GIFT_MONEY_MAX;
  if (r.kind === 'board') return Number.isInteger(r.boardId) && giftableBoards().includes(r.boardId as number);
  if (r.kind === 'insurance') {
    return INSURANCE_TIERS.includes(r.tier as InsuranceTier) && Number.isInteger(r.periods) && (r.periods as number) >= 1 && (r.periods as number) <= GIFT_PERIODS_MAX;
  }
  return false;
}

/** Only what a gift is made of (anything else sent along is dropped). */
export function cleanGiftContent(g: GiftContent): GiftContent {
  if (g.kind === 'money') return { kind: 'money', amount: g.amount };
  if (g.kind === 'board') return { kind: 'board', boardId: g.boardId };
  return { kind: 'insurance', tier: g.tier, periods: g.periods };
}
