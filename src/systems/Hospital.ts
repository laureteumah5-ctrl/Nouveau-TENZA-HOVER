// A worn-out board catches fire, and what it costs (pure, tested by
// scripts/test-hospital.ts):
//  - below 15 % of health, a hoverboard no longer levitates: it rubs on the
//    road, and ridden like this it starts to smoke; it can no longer be
//    stopped: about 40 s later (sooner the faster it is ridden) it catches
//    fire, burns 10 s, then lies there burnt (0 %). Boards on wheels (and the
//    indestructible ones) don't burn;
//  - on it when it catches fire, or walking into its flames: the rider dies.
//    The hospital's bill: 1 000 $, less 5 % with the basic insurance, 10 % with
//    Confort, 68 % with Élite;
//  - off it in time: the rider lives, the board is towed and repaired by TENZA
//    Assistance: 1 000 $ plus 20 % (the cheapest boards) to 98 % (the dearest);
//  - each bill can be paid at once, or later: it then becomes a debt that grows
//    by 12 % every game day (20 min of play), paid back in HoverBank.
// The rider's own health (0 … 100 %): each fall costs 3 % (6 % for a hard
// one: a crash, a bad landing); at 0 % the rider faints and is taken to the
// hospital (its bill as above). At the hospital's desk (data/hospital) the
// injuries are cared for: 10 $ for each % missing, with the insurance's
// discount. One comes out of the hospital at 100 %.
import type { GameState } from '../types';
import { HOVERBOARD_MODELS, getHoverboard } from '../data/hoverboards';
import { GAME_DAY_SEC } from './Loans';
import { SURRENDER_OFF, sanitizeOffences, type WantedMemory } from './Wanted';

/** Below this health (%) a ridden board starts to smoke. */
export const SMOKE_BELOW = 15;
/** Smoking this long (s), then on fire this long, then burnt. */
export const SMOKE_SEC = 40;
export const FIRE_SEC = 10;
/** Nearer than this to the flames (m), on foot: the rider burns. */
export const FIRE_REACH = 1.6;
export const HOSPITAL_BASE = 1000;
/** Taken off the hospital's bill by each insurance. */
export const HOSPITAL_DISCOUNT: Record<'basic' | 'confort' | 'elite', number> = { basic: 0.05, confort: 0.1, elite: 0.68 };
/** TENZA Assistance: the base, and how much more for the cheapest … the dearest board. */
export const REPAIR_BASE = 1000;
export const REPAIR_EXTRA_MIN = 0.2;
export const REPAIR_EXTRA_MAX = 0.98;
/** A debt grows by this every game day. */
export const DEBT_DAILY = 0.12;

/** A fall costs the rider this much health (%): a light one, a hard one. */
export const FALL_INJURY = { light: 3, hard: 6 };
/** A crash from this speed (km/h) is a hard fall. */
export const HARD_FALL_KMH = 20;
/** The care of the injuries at the hospital: this much for each % of health missing. */
export const CARE_PER_PCT = 10;

export type BillKind = 'hospital' | 'repair' | 'care' | 'fine';
const KINDS: BillKind[] = ['hospital', 'repair', 'care', 'fine'];
/** A bill waiting for the player's answer (pay now / later). */
export interface PendingBill {
  kind: BillKind;
  boardId: number;
  /** Before the insurance; the share taken off; what is due. */
  base: number;
  discount: number;
  total: number;
  /** The hospital: why (burnt, fainted after too many falls, dead of cold); the care: the health before. */
  cause?: 'fire' | 'injury' | 'cold';
  fromHealth?: number;
  /** The police's fine: what for; taken to the station (4 stars and more). */
  offences?: WantedMemory['offences'];
  station?: boolean;
}
export interface Debt {
  id: string;
  kind: BillKind;
  boardId: number;
  /** What was due when it became a debt, and when (play time, s). */
  amount: number;
  sinceSec: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const playSec = (s: GameState) => s.totalPlayTimeSec || 0;

/** Can this board burn (a hoverboard: not on wheels, not indestructible). */
export const canBurn = (boardId: number) => {
  const b = getHoverboard(boardId);
  return !b.isIndestructible && !b.wheelInches;
};

/** No levitation left at this health: the board lies on the road. */
export const scrapesGround = (boardId: number, health: number) => canBurn(boardId) && health > 0 && health < SMOKE_BELOW;

/** From this speed, rubbing on the road heats it. */
export const SCRAPE_KMH = 3;
/** Does a board start to smoke: on the road and ridden (moving, km/h). */
export const startsSmoking = (boardId: number, health: number, kmh = 10) => scrapesGround(boardId, health) && kmh >= SCRAPE_KMH;
/** How fast the smoke turns to fire: ×1 parked or slow, up to ×2 ridden fast (30 km/h and more). */
export const heatRate = (kmh: number) => 1 + Math.min(1, Math.max(0, kmh - SCRAPE_KMH) / 27);

export function hospitalBill(tier: GameState['subscriptionTier'], cause: NonNullable<PendingBill['cause']> = 'fire'): PendingBill {
  const discount = tier ? HOSPITAL_DISCOUNT[tier] : 0;
  return { kind: 'hospital', boardId: -1, base: HOSPITAL_BASE, discount, total: round2(HOSPITAL_BASE * (1 - discount)), cause };
}

/** The rider's health (%). */
export const playerHealth = (s: GameState) => Math.max(0, Math.min(100, s.playerHealth ?? 100));
/** What a fall costs the rider (%). */
export const fallInjury = (reason: 'balance' | 'impact' | 'landing', impactKmh: number) =>
  reason === 'landing' || (reason === 'impact' && impactKmh >= HARD_FALL_KMH) ? FALL_INJURY.hard : FALL_INJURY.light;
/** The rider hurt by this much (%). */
export const injure = (s: GameState, pct: number): GameState => ({ ...s, playerHealth: Math.max(0, playerHealth(s) - pct) });

/** The hospital's desk: the injuries cared for (null: nothing to care for). */
export function careBill(s: GameState): PendingBill | null {
  const h = playerHealth(s);
  if (h >= 100) return null;
  const discount = s.subscriptionTier ? HOSPITAL_DISCOUNT[s.subscriptionTier] : 0;
  const base = round2(Math.ceil(100 - h) * CARE_PER_PCT);
  return { kind: 'care', boardId: -1, base, discount, total: round2(base * (1 - discount)), fromHealth: Math.round(h) };
}

/** The police's fine: arrested (`stars`), or of one's own accord at a station (25 % less). */
export function fineBill(m: Pick<WantedMemory, 'fine' | 'offences'>, stars = 0, own = false): PendingBill {
  const discount = own ? SURRENDER_OFF : 0;
  return { kind: 'fine', boardId: -1, base: m.fine, discount, total: round2(m.fine * (1 - discount)), offences: m.offences, ...(stars >= 4 ? { station: true } : {}) };
}

const priced = HOVERBOARD_MODELS.filter((b) => b.price > 0).map((b) => Math.log(b.price));
const LOG_MIN = Math.min(...priced), LOG_MAX = Math.max(...priced);

/** How much more than the base the repair of this board costs (0.20 … 0.98: by its price). */
export function repairExtra(boardId: number): number {
  const p = getHoverboard(boardId).price;
  const k = p > 0 ? (Math.log(p) - LOG_MIN) / (LOG_MAX - LOG_MIN) : 0;
  return round2(REPAIR_EXTRA_MIN + (REPAIR_EXTRA_MAX - REPAIR_EXTRA_MIN) * Math.max(0, Math.min(1, k)));
}

export function repairBill(boardId: number): PendingBill {
  return { kind: 'repair', boardId, base: REPAIR_BASE, discount: 0, total: round2(REPAIR_BASE * (1 + repairExtra(boardId))) };
}

/** What a debt is worth now: +12 % for each whole game day since it was made. */
export function debtValue(d: Debt, nowSec: number): number {
  const days = Math.max(0, Math.floor((nowSec - d.sinceSec) / GAME_DAY_SEC));
  return round2(d.amount * (1 + DEBT_DAILY) ** days);
}
export const totalDebt = (s: GameState) => round2((s.debts ?? []).reduce((a, d) => a + debtValue(d, playSec(s)), 0));

/** The board burnt: 0 % on every part. */
export function burnBoard(s: GameState, boardId: number): GameState {
  const parts = { thruster: 0, levitation: 0, coupling: 0 };
  const eq = boardId === s.equippedHoverboardId;
  return {
    ...s,
    partsCondition: eq ? parts : s.partsCondition,
    boardHealth: eq ? 0 : s.boardHealth,
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [boardId]: parts },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [boardId]: 0 },
    isMounted: eq ? false : s.isMounted,
  };
}

/** TENZA Assistance's work (the repair bill answered, now or as a debt): the board as new. */
function repaired(s: GameState, boardId: number): GameState {
  const parts = { thruster: 100, levitation: 100, coupling: 100 };
  const eq = boardId === s.equippedHoverboardId;
  return {
    ...s,
    partsCondition: eq ? parts : s.partsCondition,
    boardHealth: eq ? 100 : s.boardHealth,
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [boardId]: parts },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [boardId]: 100 },
  };
}

/** What the bill was for, done: the board repaired, the rider cared for (a fine: nothing). */
const worked = (s: GameState, b: PendingBill): GameState => (b.kind === 'repair' ? repaired(s, b.boardId) : b.kind === 'fine' ? s : { ...s, playerHealth: 100 });

/** The bill paid at once (false: not enough money). */
export function payBillNow(s: GameState): GameState | null {
  const b = s.pendingBill;
  if (!b || s.money < b.total) return null;
  const next: GameState = { ...s, money: round2(s.money - b.total), pendingBill: null };
  return worked(next, b);
}

/** The bill put off: a debt from now on. */
export function deferBill(s: GameState): GameState {
  const b = s.pendingBill;
  if (!b) return s;
  const now = playSec(s);
  const debt: Debt = { id: `d${Math.round(now)}-${(s.debts ?? []).length}`, kind: b.kind, boardId: b.boardId, amount: b.total, sinceSec: now };
  const next: GameState = { ...s, pendingBill: null, debts: [...(s.debts ?? []), debt] };
  return worked(next, b);
}

/** A debt paid back (null: not enough money, or no such debt). */
export function payDebt(s: GameState, id: string): GameState | null {
  const d = (s.debts ?? []).find((x) => x.id === id);
  if (!d) return null;
  const v = debtValue(d, playSec(s));
  if (s.money < v) return null;
  return { ...s, money: round2(s.money - v), debts: (s.debts ?? []).filter((x) => x.id !== id) };
}

/** From a save: well-formed debts only. */
export function sanitizeDebts(v: unknown): Debt[] {
  if (!Array.isArray(v)) return [];
  return v.filter((d): d is Debt => Boolean(d) && typeof d.id === 'string' && KINDS.includes(d.kind)
    && Number.isFinite(d.amount) && d.amount > 0 && Number.isFinite(d.sinceSec) && Number.isFinite(d.boardId)).slice(0, 50);
}
export function sanitizeBill(v: unknown): PendingBill | null {
  const b = v as PendingBill | null;
  if (!b || !KINDS.includes(b.kind) || !Number.isFinite(b.total) || b.total <= 0) return null;
  const out: PendingBill = { kind: b.kind, boardId: Number(b.boardId) || 0, base: Number(b.base) || b.total, discount: Number(b.discount) || 0, total: b.total };
  if (b.cause === 'fire' || b.cause === 'injury' || b.cause === 'cold') out.cause = b.cause;
  if (b.station === true) out.station = true;
  if (b.kind === 'fine') out.offences = sanitizeOffences(b.offences);
  if (Number.isFinite(b.fromHealth)) out.fromHealth = b.fromHealth;
  return out;
}
