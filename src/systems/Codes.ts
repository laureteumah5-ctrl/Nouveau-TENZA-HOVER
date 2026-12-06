// Reward codes (the phone's « Codes » app): typed by the player, each one
// usable once per save / account. Written in any case, with or without
// accents or spaces (« noël », « NOEL », « New Year » all work).
//   NOËL      the TENZA NOËL 2026 board, free, from the week of Christmas
//             (Monday 21 December 2026)
//   NEW-YEAR  the price of everything that can be bought in the game (taxes
//             included), rounded up to the next 10 000 $
// Every code expires on 11 January 2027 (usable until 23:59 that day).
// Pure, tested by scripts/test-codes.ts.
import type { GameState } from '../types';
import { HOVERBOARD_MODELS } from '../data/hoverboards';
import { ACCESSORY_MODELS } from '../data/accessories';
import { CHARGER_MODELS } from '../data/chargers';
import { UPGRADE_MODELS } from '../data/upgrades';
import { HORN_MODELS } from '../data/horns';
import { LOOK_OPTIONS } from '../data/character';
import { GLOWS, HEADLIGHT_COLORS, HEADLIGHT_LEVELS, LED_COLORS, PATTERNS } from '../data/customizations';
import { NOEL_ID } from '../data/noel';
import { getTotalPriceWithTax } from '../utils/subscriptions';
import { giveHoverboard } from './GameRules';

export type CodeId = 'NOEL' | 'NEW-YEAR';
export const CODE_IDS: CodeId[] = ['NOEL', 'NEW-YEAR'];

/** NOËL works from the week of Christmas 2026: Monday 21 December, 00:00 (local time). */
export const NOEL_CODE_START = new Date(2026, 11, 21);
/** Every code stops working after 11 January 2027 (from 12 January, 00:00, local time). */
export const CODES_END = new Date(2027, 0, 12);
/** NEW-YEAR's amount is rounded up to this step. */
export const NEW_YEAR_ROUND = 10_000;

/** « Noël », « noel », « New Year », « new_year »… → the code's id (or the cleaned text). */
export function normalizeCode(input: string): string {
  return input
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().trim()
    .replace(/[\s_.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

const sum = (list: readonly { price?: number }[]) => list.reduce((s, x) => s + (x.price || 0), 0);
/** Everything that can be bought (boards, chargers, accessories, workshop, horns, looks, customisation), before tax. */
export function shopTotalBeforeTax(): number {
  return sum(HOVERBOARD_MODELS) + sum(CHARGER_MODELS) + sum(ACCESSORY_MODELS) + sum(UPGRADE_MODELS) + sum(HORN_MODELS)
    + LOOK_OPTIONS.reduce((s, o) => s + sum(o.options), 0)
    + sum(LED_COLORS) + sum(PATTERNS) + sum(GLOWS) + sum(HEADLIGHT_LEVELS) + sum(HEADLIGHT_COLORS);
}
/** NEW-YEAR's reward: that total with taxes, rounded up to the next 10 000 $. */
export const newYearReward = () => Math.ceil(getTotalPriceWithTax(shopTotalBeforeTax()) / NEW_YEAR_ROUND) * NEW_YEAR_ROUND;

export type RedeemResult =
  | { ok: true; state: GameState; code: CodeId; reward: { kind: 'board'; id: number } | { kind: 'money'; amount: number } }
  | { ok: false; reason: 'empty' | 'unknown' | 'used' | 'notYet' | 'expired' | 'owned' };

/** The code typed by the player: its reward added and the code marked as used, or why not. */
export function redeemCode(s: GameState, input: string, now: Date = new Date()): RedeemResult {
  const code = normalizeCode(input);
  if (!code) return { ok: false, reason: 'empty' };
  if (!(CODE_IDS as string[]).includes(code)) return { ok: false, reason: 'unknown' };
  const id = code as CodeId;
  const used = s.redeemedCodes ?? [];
  if (used.includes(id)) return { ok: false, reason: 'used' };
  if (now >= CODES_END) return { ok: false, reason: 'expired' };
  const mark = (st: GameState): GameState => ({ ...st, redeemedCodes: [...used, id] });
  if (id === 'NOEL') {
    if (now < NOEL_CODE_START) return { ok: false, reason: 'notYet' };
    if (s.ownedHoverboardIds.includes(NOEL_ID)) return { ok: false, reason: 'owned' };
    return { ok: true, code: id, reward: { kind: 'board', id: NOEL_ID }, state: mark(giveHoverboard(s, NOEL_ID, false)) };
  }
  const amount = newYearReward();
  return { ok: true, code: id, reward: { kind: 'money', amount }, state: mark({ ...s, money: Math.round((s.money + amount) * 100) / 100, totalMoneyEarned: (s.totalMoneyEarned ?? 0) + amount }) };
}
