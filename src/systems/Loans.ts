// Credit (insurance office › Credit): borrow 5 000 $ up to a limit that
// starts at 5 000 $ and grows by 10 000 $ with each loan paid back on time,
// up to 55 000 $. One loan at a time, 5 % fee, due within 2 game days
// (a game day is 20 min of play: the day / night cycle). Paid back on time
// (by hand, or taken automatically at the due time when the money is there):
// the limit grows. Not paid back: what was bought with the loan in the shop
// is taken back, the loan money not spent is seized, no borrowing for 2 game
// days and the limit goes back to 5 000 $.
// Time is play time (totalPlayTimeSec): the clock stops in menus and offline.
import type { GameState, UpgradesOwned } from '../types';
import { DEFAULT_LOOK, type LookPart } from '../data/character';
import { decodeGear, encodeGear, gearKey, isGearKey } from '../data/boardGear';

export const LOAN_MIN = 5000;
export const LOAN_MAX = 55000;
export const LOAN_STEP = 10000;
export const LOAN_FEE = 0.05;
/** One game day: 24 h of the day / night cycle (0.02 h per second of play). */
export const GAME_DAY_SEC = 1200;
export const LOAN_TERM_SEC = 2 * GAME_DAY_SEC;
export const LOAN_BAN_SEC = 2 * GAME_DAY_SEC;
/** Warned this long before the due time. */
export const LOAN_WARN_SEC = 300;

export type LoanPurchaseKind = 'hoverboard' | 'accessory' | 'charger' | 'upgrade' | 'autopilot' | 'customization' | 'look';

export interface LoanPurchase {
  kind: LoanPurchaseKind;
  /** Board / accessory / charger id, upgrade name, customisation key. */
  id: number | string;
  /** Board the autopilot module, customisation or upgrade belongs to. */
  board?: number;
  /** Autopilot module the board had before (restored if taken back). */
  prev?: string | null;
  cost: number;
}

export interface Loan {
  amount: number;
  fee: number;
  takenAtSec: number;
  dueAtSec: number;
  purchases: LoanPurchase[];
  warned?: boolean;
}

export interface LoanRecord {
  at: number;
  amount: number;
  fee: number;
  outcome: 'repaid' | 'auto' | 'default';
  /** Default: money seized and value of what was taken back. */
  seized?: number;
  lost?: number;
}

export const loanDue = (l: Loan) => l.amount + l.fee;
export const loanFee = (amount: number) => Math.round(amount * LOAN_FEE);
const now = (s: GameState) => s.totalPlayTimeSec || 0;
const cents = (v: number) => Math.round(v * 100) / 100;

export function loanLimit(s: GameState): number {
  return Math.max(LOAN_MIN, Math.min(LOAN_MAX, s.loanLimit ?? LOAN_MIN));
}

/** Seconds of play left before the loan is due (or the ban ends). */
export function loanTimeLeft(s: GameState): number {
  return s.loan ? Math.max(0, s.loan.dueAtSec - now(s)) : 0;
}
export function loanBanLeft(s: GameState): number {
  return Math.max(0, (s.loanBanUntilSec ?? 0) - now(s));
}

export type BorrowCheck = { ok: true } | { ok: false; reason: 'active' | 'banned' | 'amount' };

export function canBorrow(s: GameState, amount: number): BorrowCheck {
  if (s.loan) return { ok: false, reason: 'active' };
  if (loanBanLeft(s) > 0) return { ok: false, reason: 'banned' };
  if (!Number.isFinite(amount) || amount < LOAN_MIN || amount > loanLimit(s) || amount % 1000 !== 0) return { ok: false, reason: 'amount' };
  return { ok: true };
}

function record(s: GameState, r: LoanRecord): LoanRecord[] {
  return [r, ...(s.loanHistory || [])].slice(0, 20);
}

export function takeLoan(s: GameState, amount: number): GameState {
  if (!canBorrow(s, amount).ok) return s;
  const t = now(s);
  return {
    ...s,
    money: cents(s.money + amount),
    loan: { amount, fee: loanFee(amount), takenAtSec: t, dueAtSec: t + LOAN_TERM_SEC, purchases: [] },
  };
}

/** Pays the loan back (all of it); false when the money is not there. */
export function repayLoan(s: GameState, auto = false): GameState | null {
  const l = s.loan;
  if (!l || s.money < loanDue(l)) return null;
  return {
    ...s,
    money: cents(s.money - loanDue(l)),
    loan: null,
    loanLimit: Math.min(LOAN_MAX, loanLimit(s) + LOAN_STEP),
    loanRepaidCount: (s.loanRepaidCount || 0) + 1,
    loanHistory: record(s, { at: Date.now(), amount: l.amount, fee: l.fee, outcome: auto ? 'auto' : 'repaid' }),
  };
}

// ---------------------------------------------------------------------------
// What is bought while a loan runs (the shop reports each purchase)
// ---------------------------------------------------------------------------
const UPGRADE_KEYS: (keyof UpgradesOwned)[] = ['reinforcedChassis', 'gyroAntiFall', 'expressRepairKit', 'overdriveBoost'];

/** The purchases between two shop states (what appeared, and its price). */
export function purchasesBetween(before: GameState, after: GameState): LoanPurchase[] {
  const cost = cents(before.money - after.money);
  if (cost <= 0) return [];
  const out: LoanPurchase[] = [];
  for (const id of after.ownedHoverboardIds) if (!before.ownedHoverboardIds.includes(id)) out.push({ kind: 'hoverboard', id, cost: 0 });
  for (const id of after.ownedAccessoryIds) if (!before.ownedAccessoryIds.includes(id)) out.push({ kind: 'accessory', id, cost: 0 });
  for (const id of after.ownedChargerIds) if (!before.ownedChargerIds.includes(id)) out.push({ kind: 'charger', id, cost: 0 });
  for (const [b, ups] of Object.entries(after.boardUpgrades || {})) {
    const board = Number(b);
    for (const k of UPGRADE_KEYS) if (ups[k] && !before.boardUpgrades?.[board]?.[k]) out.push({ kind: 'upgrade', id: k, board, cost: 0 });
  }
  for (const [k, tier] of Object.entries(after.autopilotModules || {})) {
    const board = Number(k);
    const was = before.autopilotModules?.[board] ?? null;
    // (an ultimate board comes with its module: part of the board)
    if (tier !== was && before.ownedHoverboardIds.includes(board)) out.push({ kind: 'autopilot', id: tier, board, prev: was, cost: 0 });
  }
  for (const [k, keys] of Object.entries(after.boardUnlockedCustomizations || {})) {
    const board = Number(k);
    const had = before.boardUnlockedCustomizations?.[board] || [];
    for (const key of keys) if (!had.includes(key)) out.push({ kind: 'customization', id: key, board, cost: 0 });
  }
  // (an object for the boards: theirs on every board)
  for (const key of after.unlockedCustomizations || []) if (isGearKey(key) && !(before.unlockedCustomizations || []).includes(key)) out.push({ kind: 'customization', id: key, cost: 0 });
  for (const key of after.unlockedLooks || []) if (!(before.unlockedLooks || []).includes(key)) out.push({ kind: 'look', id: key, cost: 0 });
  if (out.length) out[0].cost = cost; // one purchase at a time in the shop
  return out;
}

/** Keeps track of what a running loan pays for (called on each shop purchase). */
export function noteLoanPurchases(before: GameState, after: GameState): GameState {
  if (!after.loan || !before.loan) return after;
  const found = purchasesBetween(before, after);
  if (!found.length) return after;
  return { ...after, loan: { ...after.loan, purchases: [...after.loan.purchases, ...found] } };
}

// ---------------------------------------------------------------------------
// Due time
// ---------------------------------------------------------------------------
const CUSTOM_RESET: [string, Record<string, unknown>][] = [
  ['color_', { customLedColor: null }],
  ['pattern_', { decalPattern: 'standard' }],
  ['thruster_', { thrusterGlow: 'standard' }],
  ['headlight_lvl_', { headlightLevel: 1 }],
  ['hl_color_', { headlightColor: '#ffffff' }],
  ['horn_', { horn: 'classic' }],
];

/** An object screwed on the boards: no longer theirs, off every board. */
function takeBackGear(s: GameState, key: string): GameState {
  const off = (c: GameState['customization']): GameState['customization'] => {
    if (!c?.gear) return c;
    const { gear, ...rest } = c;
    const left = encodeGear(decodeGear(gear).filter((g) => gearKey(g.id) !== key));
    return left ? { ...rest, gear: left } : rest;
  };
  return {
    ...s,
    unlockedCustomizations: (s.unlockedCustomizations || []).filter((k) => k !== key),
    customization: off(s.customization),
    boardCustomizations: Object.fromEntries(Object.entries(s.boardCustomizations || {}).map(([b, c]) => [b, off(c)])),
  };
}

/** Takes back one purchase. */
function takeBack(s: GameState, p: LoanPurchase): GameState {
  switch (p.kind) {
    case 'hoverboard': {
      const id = Number(p.id);
      if (id === 0 || !s.ownedHoverboardIds.includes(id)) return s;
      // (the rider is put back on an owned board by the caller: see applyLoanTick)
      return { ...s, ownedHoverboardIds: s.ownedHoverboardIds.filter((b) => b !== id) };
    }
    case 'accessory': {
      const id = Number(p.id);
      return { ...s, ownedAccessoryIds: s.ownedAccessoryIds.filter((a) => a !== id), equippedAccessoryIds: (s.equippedAccessoryIds || []).filter((a) => a !== id) };
    }
    case 'charger': {
      const id = Number(p.id);
      if (id === 0) return s;
      const owned = s.ownedChargerIds.filter((c) => c !== id);
      return { ...s, ownedChargerIds: owned, equippedChargerId: s.equippedChargerId === id ? (owned[0] ?? 0) : s.equippedChargerId };
    }
    case 'upgrade': {
      // (purchases noted before upgrades were per board: the board ridden)
      const board = p.board ?? s.equippedHoverboardId;
      return { ...s, boardUpgrades: { ...(s.boardUpgrades || {}), [board]: { ...(s.boardUpgrades?.[board] || {}), [p.id]: false } } };
    }
    case 'autopilot': {
      const mods = { ...(s.autopilotModules || {}) };
      if (p.board === undefined) return s;
      if (p.prev) mods[p.board] = p.prev as 'basic' | 'advanced' | 'pro';
      else delete mods[p.board];
      return { ...s, autopilotModules: mods };
    }
    case 'look': {
      // look_<part>_<colour>: no longer theirs, the part back to its first colour
      const key = String(p.id);
      const part = key.split('_')[1] as LookPart;
      const look = { ...(s.characterLook || DEFAULT_LOOK) };
      if (part in look && look[part] === key.slice(`look_${part}_`.length)) look[part] = DEFAULT_LOOK[part];
      return { ...s, unlockedLooks: (s.unlockedLooks || []).filter((k) => k !== key), characterLook: look };
    }
    case 'customization': {
      const key = String(p.id);
      if (isGearKey(key)) return takeBackGear(s, key);
      if (p.board === undefined) return s;
      const unlocked = { ...(s.boardUnlockedCustomizations || {}), [p.board]: (s.boardUnlockedCustomizations?.[p.board] || []).filter((k) => k !== key) };
      const reset = CUSTOM_RESET.find(([prefix]) => key.startsWith(prefix))?.[1] ?? {};
      const look = { ...(s.boardCustomizations?.[p.board] || s.customization), ...reset } as GameState['customization'];
      return {
        ...s,
        boardUnlockedCustomizations: unlocked,
        boardCustomizations: { ...(s.boardCustomizations || {}), [p.board]: look },
        customization: s.equippedHoverboardId === p.board ? look : s.customization,
      };
    }
  }
}

/** Not paid back: what the loan bought goes back, its unspent money is seized. */
export function defaultLoan(s: GameState): GameState {
  const l = s.loan;
  if (!l) return s;
  // Bought with the loan: the purchases, in order, until they add up to it
  let covered = 0;
  let next: GameState = s;
  let lost = 0;
  for (const p of l.purchases) {
    if (covered >= l.amount) break;
    next = takeBack(next, p);
    covered += p.cost;
    lost += p.cost;
  }
  const spent = l.purchases.reduce((a, p) => a + p.cost, 0);
  const seized = cents(Math.min(next.money, Math.max(0, l.amount - spent)));
  next = {
    ...next,
    money: cents(next.money - seized),
    loan: null,
    loanLimit: LOAN_MIN,
    loanBanUntilSec: now(s) + LOAN_BAN_SEC,
    loanHistory: record(s, { at: Date.now(), amount: l.amount, fee: l.fee, outcome: 'default', seized, lost: cents(lost) }),
  };
  return next;
}

export type LoanEvent = 'warn' | 'auto' | 'default' | null;

/** Each simulation tick: warning before the due time, then paid or defaulted. */
export function loanTick(s: GameState): { state: GameState; event: LoanEvent } {
  const l = s.loan;
  if (!l) return { state: s, event: null };
  const left = l.dueAtSec - now(s);
  if (left <= 0) {
    const paid = repayLoan(s, true);
    return paid ? { state: paid, event: 'auto' } : { state: defaultLoan(s), event: 'default' };
  }
  if (left <= LOAN_WARN_SEC && !l.warned) return { state: { ...s, loan: { ...l, warned: true } }, event: 'warn' };
  return { state: s, event: null };
}

// ---------------------------------------------------------------------------
// Saves
// ---------------------------------------------------------------------------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const KINDS: LoanPurchaseKind[] = ['hoverboard', 'accessory', 'charger', 'upgrade', 'autopilot', 'customization', 'look'];

export function sanitizeLoanFields(r: Record<string, unknown>): Pick<GameState, 'loan' | 'loanLimit' | 'loanBanUntilSec' | 'loanRepaidCount' | 'loanHistory'> {
  let loan: Loan | null = null;
  if (isObj(r.loan)) {
    const l = r.loan;
    const amount = n(l.amount, LOAN_MIN, LOAN_MAX, 0);
    if (amount >= LOAN_MIN) {
      loan = {
        amount,
        fee: n(l.fee, 0, amount, loanFee(amount)),
        takenAtSec: n(l.takenAtSec, 0, 1e12, 0),
        dueAtSec: n(l.dueAtSec, 0, 1e12, 0),
        purchases: (Array.isArray(l.purchases) ? l.purchases : [])
          .filter((p): p is Record<string, unknown> => isObj(p) && KINDS.includes(p.kind as LoanPurchaseKind) && (typeof p.id === 'number' || typeof p.id === 'string'))
          .slice(0, 100)
          .map((p) => ({
            kind: p.kind as LoanPurchaseKind,
            id: p.id as number | string,
            board: typeof p.board === 'number' ? p.board : undefined,
            prev: typeof p.prev === 'string' ? p.prev : null,
            cost: n(p.cost, 0, 1e9, 0),
          })),
        warned: Boolean(l.warned),
      };
    }
  }
  return {
    loan,
    loanLimit: n(r.loanLimit, LOAN_MIN, LOAN_MAX, LOAN_MIN),
    loanBanUntilSec: n(r.loanBanUntilSec, 0, 1e12, 0),
    loanRepaidCount: Math.floor(n(r.loanRepaidCount, 0, 1e6, 0)),
    loanHistory: (Array.isArray(r.loanHistory) ? r.loanHistory : [])
      .filter((x): x is Record<string, unknown> => isObj(x) && ['repaid', 'auto', 'default'].includes(x.outcome as string))
      .slice(0, 20)
      .map((x) => ({
        at: n(x.at, 0, 1e15, 0),
        amount: n(x.amount, 0, LOAN_MAX, 0),
        fee: n(x.fee, 0, LOAN_MAX, 0),
        outcome: x.outcome as LoanRecord['outcome'],
        seized: typeof x.seized === 'number' ? x.seized : undefined,
        lost: typeof x.lost === 'number' ? x.lost : undefined,
      })),
  };
}

// ---------------------------------------------------------------------------
// Insurance: cancelled only once it has been paid a second time
// ---------------------------------------------------------------------------
/** Payments of the current subscription (the first one included), from its history. */
export function subscriptionPaymentsMade(s: GameState): number {
  let count = 0;
  for (const r of s.subscriptionPaymentHistory || []) {
    if (r.status === 'renewed' || r.status === 'gift') count++;
    else if (r.status === 'initial') return count + 1;
    else break; // cancelled / failed: an older subscription
  }
  // No subscription record (older saves): nothing to wait for
  return s.subscriptionTier ? Math.max(count, 2) : 0;
}

export function canCancelSubscription(s: GameState): boolean {
  // A gifted insurance (not paid by the rider) can be given up at any time
  return Boolean(s.subscriptionTier) && ((s.subscriptionGifts?.length ?? 0) > 0 || subscriptionPaymentsMade(s) >= 2);
}
