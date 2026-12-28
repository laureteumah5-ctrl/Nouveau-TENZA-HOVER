// Pure game rules (state → state). The engine reports what happened
// (distance, impacts, falls, orbs…); these functions decide the consequences
// (battery, wear, money, statistics, challenges…). UI components call the same
// functions for purchases so every rule lives in one place.
import { phoneBatteryStep } from './phoneBattery';
import { playerHealth } from './Hospital';
import { COLD_FLOOR } from './Climate';
import { HOLIDAY_COLLECTOR_VALUE, NY_ID, NY_SUMMIT_PRICE, nyPhase } from '../data/newYear';
import { NOEL_ID, NOEL_LATE_PRICE, noelPhase } from '../data/noel';

/** The holiday boards once the holidays are over: no longer sold; sold back for HOLIDAY_COLLECTOR_VALUE. */
export const holidayRetired = (id: number, now: Date = new Date()): boolean =>
  (id === NY_ID && nyPhase(now) === 'retired') || (id === NOEL_ID && noelPhase(now) === 'retired');
import { prefsFromState, stepSpeedKmh } from '../utils/units';
import type { GameState, GameNotification, PartsCondition, UpgradesOwned } from '../types';
import { HOVERBOARD_MODELS, SUPPORTER_BOARD_ID, getAutopilotModule, getHoverboard } from '../data/hoverboards';
import { SUPPORTER_VISOR_ID, getAccessory, toggleAccessoryInList } from '../data/accessories';
import { SUPPORTER_KEYS, isSupporter, payCustomization } from './Supporter';
import { getCharger, getTerminalMode } from '../data/chargers';
import { generateRandomChallenges, getAllDailyChallenges, isChallengeComplete } from '../data/challenges';
import { KWH_PER_KM } from '../data/hoverboards';
import { ESKATE_ID, SKATE_MODES, skateModeOf } from '../data/eskate';
import { DEFAULT_PARTS, DRIVE_MODES, getBoardHealth, getBoardParts, getEffectiveStats, getGameplayModifiers, upgradesOf } from '../utils/stats';
import { getDiscountedItemPrice, getTotalPriceWithTax, processSubscriptionPlayTimeTick } from '../utils/subscriptions';
import { t } from '../utils/i18n';
import type { SimTick } from '../game/engine/GameEngine';
import { loanDue, loanTick, noteLoanPurchases, repayLoan, takeLoan } from './Loans';
import { DEFAULT_LOOK, lookKey, lookPrice, type LookPart } from '../data/character';
import { TEST_DRIVE_COOLDOWN_SEC, TEST_DRIVE_SEC, getStore, storeFront } from '../data/store';

let notificationId = 1;

export function todayString(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function notify(s: GameState, text: string, tone: GameNotification['tone'] = 'info'): GameState {
  const list = (s.notifications || []).filter((n) => Date.now() - n.createdAt < 8000 && n.text !== text);
  return { ...s, notifications: [...list.slice(-3), { id: notificationId++, text, tone, createdAt: Date.now() }] };
}

export function tr(s: GameState, key: string, params?: Record<string, string | number>): string {
  prefsFromState(s);
  return t(key, s.language || 'fr', params);
}

function setParts(s: GameState, id: number, parts: PartsCondition): GameState {
  const health = getBoardHealth(parts);
  return {
    ...s,
    partsCondition: id === s.equippedHoverboardId ? parts : s.partsCondition,
    boardHealth: id === s.equippedHoverboardId ? health : s.boardHealth,
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [id]: parts },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [id]: health },
  };
}

function setBattery(s: GameState, km: number): GameState {
  const id = s.equippedHoverboardId;
  const max = getEffectiveStats(s).totalMaxAutonomy;
  const v = Math.max(0, Math.min(max, km));
  return {
    ...s,
    currentBatteryKm: v,
    chargingProgress: max > 0 ? v / max : 1,
    hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [id]: v },
  };
}

function isBrokenBoard(s: GameState): boolean {
  const b = getHoverboard(s.equippedHoverboardId);
  return !b.isIndestructible && s.equippedHoverboardId !== 0 && getBoardHealth(getBoardParts(s)) <= 0;
}

// ---------------------------------------------------------------------------
// Simulation tick (4 Hz)
// ---------------------------------------------------------------------------
export function applySimTick(prev: GameState, tick: SimTick): GameState {
  // A test ride (TENZA Store): no wear, no battery used, no money, no records nor challenges
  if (prev.testDrive) tick = { ...tick, distanceKm: 0, batteryUsedKm: 0, wear: { thruster: 0, levitation: 0, coupling: 0 }, moneyEarned: 0, maxSpeedKmh: 0, overdriveActivations: 0 };
  let s: GameState = { ...prev };
  const id = s.equippedHoverboardId;
  const board = getHoverboard(id);
  s.playerPosition = { x: tick.x, y: tick.y, z: tick.z };
  s.playerRotation = tick.heading;
  if (tick.parked !== undefined) {
    const a = prev.parkedBoard ?? null, b = tick.parked;
    if (!a !== !b || (a && b && (a.x !== b.x || a.z !== b.z || a.heading !== b.heading))) s.parkedBoard = b;
  }
  s.playerSpeedKmh = tick.speedKmh;
  s.throttlePercent = tick.throttlePercent;
  s.throttleHeld = Boolean(tick.throttleHeld);
  s.overdriveEnergy = tick.overdriveEnergy;
  s.isOverdriveActive = tick.overdriveActive;
  s.physicsDebug = tick.physicsDebug;
  if (tick.grip !== undefined && tick.grip !== prev.groundGrip) s.groundGrip = tick.grip;
  if (tick.slick !== undefined && tick.slick !== prev.groundSlick) s.groundSlick = tick.slick;
  // Snow and dirt on the board (kept for each board)
  if (tick.grime) {
    const was = prev.boardGrime?.[id];
    if (!was || Math.abs(was.snow - tick.grime.snow) > 0.004 || Math.abs(was.dirt - tick.grime.dirt) > 0.004 || Math.abs((was.ice ?? 0) - (tick.grime.ice ?? 0)) > 0.004) s.boardGrime = { ...(prev.boardGrime || {}), [id]: { ...tick.grime } };
  }

  // The cold on the rider (systems/Climate): it never takes the last of the health, warmth gives back what it took
  if (tick.coldHealth && !prev.isDead) s.playerHealth = Math.max(Math.min(playerHealth(prev), COLD_FLOOR), Math.min(100, playerHealth(prev) + tick.coldHealth));

  // Time of day & in-game days
  if (tick.hour < (prev.timeOfDay ?? 0) - 12) s.currentInGameDay = (prev.currentInGameDay || 1) + 1;
  s.timeOfDay = Math.round(tick.hour * 1000) / 1000;

  // The phone's battery: runs down with game time, charges on the hoverboard
  let gameHours = tick.hour - (prev.timeOfDay ?? tick.hour);
  if (gameHours < -12) gameHours += 24;
  if (gameHours > 0) {
    const ph = phoneBatteryStep(prev, gameHours);
    s.phoneBattery = ph.pct;
    if (ph.event) s = notify(s, tr(s, `n_phone_${ph.event}`), ph.event === 'full' ? 'success' : 'warning');
  }

  // Distance & odometers
  if (tick.distanceKm > 0) {
    s.sessionDistanceKm = (prev.sessionDistanceKm || 0) + tick.distanceKm;
    s.totalOdometerKm = (prev.totalOdometerKm || 0) + tick.distanceKm;
    s.hoverboardOdometers = { ...(prev.hoverboardOdometers || {}), [id]: (prev.hoverboardOdometers?.[id] || 0) + tick.distanceKm };
    s.distanceSinceFallKm = (prev.distanceSinceFallKm || 0) + tick.distanceKm;
    s.dailyBestNoFallKm = Math.max(prev.dailyBestNoFallKm || 0, s.distanceSinceFallKm);
    s.odometerHistory = { ...(prev.odometerHistory || {}), [todayString()]: s.totalOdometerKm };
  }

  // Battery (an indestructible board, if one is ever made again, is self-sustaining)
  if (board.isIndestructible) {
    s = setBattery(s, getEffectiveStats(s).totalMaxAutonomy);
  } else if (tick.batteryUsedKm !== 0) {
    const before = prev.currentBatteryKm;
    s = setBattery(s, before - tick.batteryUsedKm);
    const max = getEffectiveStats(s).totalMaxAutonomy;
    if (max > 0 && before / max >= 0.2 && s.currentBatteryKm / max < 0.2) s = notify(s, tr(s, 'n_battery_low'), 'warning');
  }

  // Wear of the parts
  if (!board.isIndestructible && (tick.wear.thruster > 0 || tick.wear.levitation > 0 || tick.wear.coupling > 0)) {
    const p = getBoardParts(s);
    s = setParts(s, id, {
      thruster: Math.max(0, p.thruster - tick.wear.thruster),
      levitation: Math.max(0, p.levitation - tick.wear.levitation),
      coupling: Math.max(0, p.coupling - tick.wear.coupling),
    });
  }

  // Money, records, daily counters
  if (tick.moneyEarned > 0) {
    s.money = Math.round(((prev.money || 0) + tick.moneyEarned) * 100) / 100;
    s.totalMoneyEarned = (prev.totalMoneyEarned || 0) + tick.moneyEarned;
  }
  s.dailyMaxSpeedKmh = Math.max(prev.dailyMaxSpeedKmh || 0, tick.maxSpeedKmh);
  s.maxSpeedKmhRecord = Math.max(prev.maxSpeedKmhRecord || 0, tick.maxSpeedKmh);
  if (tick.overdriveActivations > 0) s.dailyOverdriveCount = (prev.dailyOverdriveCount || 0) + tick.overdriveActivations;
  s.totalPlayTimeSec = (prev.totalPlayTimeSec || 0) + tick.playSeconds;

  // Insurance billing every 30 minutes of real gameplay
  if (s.subscriptionTier) {
    const before = s;
    s = processSubscriptionPlayTimeTick(s, tick.playSeconds);
    if (s.equippedHoverboardId !== before.equippedHoverboardId) {
      // Insurance cancelled for non-payment: switch back to the starter board
      // through the normal path so each board keeps its own battery charge.
      s = equipHoverboard({ ...s, equippedHoverboardId: before.equippedHoverboardId, currentBatteryKm: before.currentBatteryKm }, s.equippedHoverboardId);
    }
  }

  // Credit: warning before the due time, then paid back or taken back
  if (s.loan) s = applyLoanTick(s);

  // A broken board cannot be ridden
  if (s.isMounted && !s.testDrive && isBrokenBoard(s)) {
    s = { ...s, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false };
    s = notify(s, tr(s, 'n_board_broken'), 'danger');
  }
  return s;
}

// ---------------------------------------------------------------------------
// Engine events
// ---------------------------------------------------------------------------
export function applyImpact(prev: GameState, speedKmh: number, tag: string, damaging: boolean): GameState {
  // (a test ride takes no damage)
  if (prev.testDrive) return prev;
  let s: GameState = { ...prev, totalCollisions: (prev.totalCollisions || 0) + (damaging ? 1 : 0) };
  const board = getHoverboard(s.equippedHoverboardId);
  if (damaging && !board.isIndestructible) {
    const mods = getGameplayModifiers(s);
    // ~18% at 37 km/h, capped at 30% so one crash never destroys a board.
    const base = Math.min(30, Math.max(4, (speedKmh - 15) * 0.8)) * mods.damageMult;
    const p = getBoardParts(s);
    s = setParts(s, s.equippedHoverboardId, {
      thruster: Math.max(0, p.thruster - base),
      levitation: Math.max(0, p.levitation - base * 1.2),
      coupling: Math.max(0, p.coupling - base * 0.8),
    });
    s = notify(s, tr(s, 'n_impact', { speed: Math.round(speedKmh), damage: Math.round(base) }), 'warning');
    const health = getBoardHealth(getBoardParts(s));
    if (health < 5 && (s.physicsDebug?.emergencyAutoEject ?? true) && s.isMounted && s.equippedHoverboardId !== 0) {
      s = { ...s, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false };
      s = notify(s, tr(s, 'n_emergency_eject'), 'danger');
    }
  } else if (tag === 'vehicle') {
    s = notify(s, tr(s, 'n_vehicle_bump'), 'info');
  }
  return s;
}

export function applyFall(prev: GameState, reason: string): GameState {
  // (a test ride: the rider gets up again, nothing more)
  if (prev.testDrive) return { ...prev, isRagdoll: true, isAutopilotOn: false, isCruiseControlOn: false };
  const board = getHoverboard(prev.equippedHoverboardId);
  const mods = getGameplayModifiers(prev);
  let s: GameState = {
    ...prev,
    isRagdoll: true,
    isAutopilotOn: false,
    isCruiseControlOn: false,
    totalFalls: (prev.totalFalls || 0) + 1,
    distanceSinceFallKm: 0,
  };
  if (!board.isIndestructible) {
    const dmg = upgradesOf(prev).reinforcedChassis ? 2.5 : 5;
    const p = getBoardParts(s);
    s = setParts(s, s.equippedHoverboardId, { thruster: Math.max(0, p.thruster - dmg), levitation: Math.max(0, p.levitation - dmg), coupling: Math.max(0, p.coupling - dmg) });
  }
  const count = (prev.balanceLossCount || 0) + 1;
  if (count >= mods.maxBalanceLosses) {
    s = { ...s, balanceLossCount: 0, isMounted: false };
    s = notify(s, tr(s, 'n_max_falls', { max: mods.maxBalanceLosses }), 'danger');
  } else {
    s = { ...s, balanceLossCount: count };
    s = notify(s, tr(s, reason === 'impact' ? 'n_fall_impact' : reason === 'landing' ? 'n_fall_landing' : 'n_fall_balance', { count, max: mods.maxBalanceLosses }), 'warning');
  }
  return s;
}

export function applyCollect(prev: GameState, count: number): GameState {
  if (prev.testDrive) return prev;
  const gain = 50 * count;
  let s: GameState = {
    ...prev,
    money: Math.round((prev.money + gain) * 100) / 100,
    totalMoneyEarned: (prev.totalMoneyEarned || 0) + gain,
    collectiblesFound: (prev.collectiblesFound || 0) + count,
  };
  s = notify(s, tr(s, 'n_orb', { money: gain }), 'success');
  return s;
}

// ---------------------------------------------------------------------------
// Daily reset / login reward
// ---------------------------------------------------------------------------
export const DAILY_REWARD = 200;

/** New real-world day: the login bonus (money only: the battery and the
 *  overdrive stay as they are) and new challenges. `firstLogin` (brand-new
 *  save) only initialises the daily counters, without a bonus. */
export function applyDailyReset(prev: GameState, today: string, firstLogin = false): GameState {
  const bestBoardSpeed = Math.max(...prev.ownedHoverboardIds.map((id) => getHoverboard(id).maxSpeedKmh));
  return {
    ...prev,
    money: prev.money + (firstLogin ? 0 : DAILY_REWARD),
    totalMoneyEarned: (prev.totalMoneyEarned || 0) + (firstLogin ? 0 : DAILY_REWARD),
    claimedChallengeIds: [],
    dynamicChallenges: generateRandomChallenges(bestBoardSpeed),
    dailyOdometerStartKm: prev.totalOdometerKm,
    dailyCollectiblesStart: prev.collectiblesFound,
    dailyMaxSpeedKmh: 0,
    dailyBestNoFallKm: 0,
    distanceSinceFallKm: 0,
    dailyOverdriveCount: 0,
    lastLoginDate: today,
    currentInGameDay: firstLogin ? prev.currentInGameDay || 1 : (prev.currentInGameDay || 1) + 1,
  };
}

export function claimChallenge(prev: GameState, id: string): GameState {
  const claimed = new Set(prev.claimedChallengeIds || []);
  if (claimed.has(id)) return prev; // no double reward
  const ch = getAllDailyChallenges(prev).find((c) => c.id === id);
  if (!ch || !isChallengeComplete(ch, prev)) return prev;
  let s: GameState = {
    ...prev,
    money: prev.money + ch.rewardMoney,
    totalMoneyEarned: (prev.totalMoneyEarned || 0) + ch.rewardMoney,
    claimedChallengeIds: [...claimed, id],
    totalChallengesCompleted: (prev.totalChallengesCompleted || 0) + 1,
  };
  s = notify(s, tr(s, 'n_challenge_claimed', { money: ch.rewardMoney }), 'success');
  return s;
}

// ---------------------------------------------------------------------------
// Credit (see Loans)
// ---------------------------------------------------------------------------
const fmt = (v: number) => Math.round(v).toLocaleString('fr-FR');

export function applyLoanTick(prev: GameState): GameState {
  const { state, event } = loanTick(prev);
  let s = state;
  if (!s.ownedHoverboardIds.includes(s.equippedHoverboardId)) {
    // The board ridden was taken back: on foot, next to the starter board
    s = equipHoverboard({ ...s, equippedHoverboardId: prev.equippedHoverboardId, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false }, 0);
  }
  if (event === 'warn' && prev.loan) {
    s = notify(s, tr(s, 'n_loan_warn', { due: fmt(loanDue(prev.loan)), min: Math.ceil((prev.loan.dueAtSec - (s.totalPlayTimeSec || 0)) / 60) }), 'warning');
  } else if (event === 'auto' && prev.loan) {
    s = notify(s, tr(s, 'n_loan_auto', { due: fmt(loanDue(prev.loan)), limit: fmt(s.loanLimit || 0) }), 'success');
  } else if (event === 'default') {
    const r = s.loanHistory?.[0];
    s = notify(s, tr(s, 'n_loan_default', { seized: fmt(r?.seized || 0), lost: fmt(r?.lost || 0) }), 'danger');
  }
  return s;
}

export function borrow(s: GameState, amount: number): GameState {
  const next = takeLoan(s, amount);
  return next === s ? s : notify(next, tr(next, 'n_loan_taken', { amount: fmt(amount), due: fmt(loanDue(next.loan!)) }), 'success');
}

export function payBackLoan(s: GameState): ShopResult {
  const next = repayLoan(s);
  if (!next) return { ok: false, reason: 'funds' };
  return { ok: true, state: notify(next, tr(next, 'n_loan_repaid', { limit: fmt(next.loanLimit || 0) }), 'success') };
}

/** Every shop purchase goes through here: a running loan keeps track of what it pays for. */
export function shopPurchase(before: GameState, result: ShopResult): ShopResult {
  return result.ok ? { ok: true, state: noteLoanPurchases(before, result.state) } : result;
}

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------
export function priceTtc(s: GameState, category: Parameters<typeof getDiscountedItemPrice>[0], base: number, boardId?: number): number {
  const disc = getDiscountedItemPrice(category, base, s.subscriptionTier, { hoverboardId: boardId });
  return disc === 0 ? 0 : getTotalPriceWithTax(disc);
}

export type ShopResult = { ok: true; state: GameState } | { ok: false; reason: string };

/** Buys a board; it is equipped straight away unless `equip` is false (bought while riding). */
export function buyHoverboard(s: GameState, id: number, equip = true, now: Date = new Date()): ShopResult {
  const board = getHoverboard(id);
  if (s.ownedHoverboardIds.includes(id)) return { ok: false, reason: 'owned' };
  // (the Supporter Pack's board is not sold: the pack gives it)
  if (id === SUPPORTER_BOARD_ID) return { ok: false, reason: 'supporter' };
  // (the NEW YEAR 2027 edition: in the stores on 31 December — bought — and on 1 January — free —, then at the summit only)
  const ny = id === NY_ID ? nyPhase(now) : null;
  if (ny === 'soon') return { ok: false, reason: 'nySoon' };
  if (ny === 'over') return { ok: false, reason: 'nyOver' };
  // (the NOËL 2026: from the week of Christmas at its price, from 1 January at 200 000 $)
  const noel = id === NOEL_ID ? noelPhase(now) : null;
  if (noel === 'soon') return { ok: false, reason: 'noelSoon' };
  if (ny === 'retired' || noel === 'retired') return { ok: false, reason: 'retired' };
  const price = ny === 'free' ? 0 : noel === 'late' ? NOEL_LATE_PRICE : priceTtc(s, 'hoverboard', board.price, id);
  if (s.money < price) return { ok: false, reason: 'funds' };
  return { ok: true, state: giveHoverboard({ ...s, money: Math.round((s.money - price) * 100) / 100 }, id, equip) };
}

/** The NEW YEAR 2027 ordered before its day: paid now at its price, in the garage on 31 December. */
export function preorderNewYear(s: GameState, now: Date = new Date()): ShopResult {
  if (s.ownedHoverboardIds.includes(NY_ID) || s.nyPreorder) return { ok: false, reason: 'owned' };
  if (nyPhase(now) !== 'soon') return { ok: false, reason: nyPhase(now) === 'retired' ? 'retired' : 'nyOver' };
  const price = priceTtc(s, 'hoverboard', getHoverboard(NY_ID).price, NY_ID);
  if (s.money < price) return { ok: false, reason: 'funds' };
  return { ok: true, state: { ...s, money: Math.round((s.money - price) * 100) / 100, nyPreorder: { paid: price } } };
}
/** The order called off: all of it given back. */
export function cancelNewYearPreorder(s: GameState): GameState {
  return s.nyPreorder ? { ...s, money: Math.round((s.money + s.nyPreorder.paid) * 100) / 100, nyPreorder: null } : s;
}
/** Its day has come: the board ordered is in the garage (or the money back if one is there already). Same state when nothing is due. */
export function deliverNewYearPreorder(s: GameState, now: Date = new Date()): GameState {
  if (!s.nyPreorder || nyPhase(now) === 'soon') return s;
  if (s.ownedHoverboardIds.includes(NY_ID)) return cancelNewYearPreorder(s);
  return notify({ ...giveHoverboard(s, NY_ID, false), nyPreorder: null }, tr(s, 'ny_delivered'), 'success');
}

/** A board added to the garage (bought, or given by a code), new and charged. */
export function giveHoverboard(s: GameState, id: number, equip = true): GameState {
  const board = getHoverboard(id);
  if (s.ownedHoverboardIds.includes(id)) return s;
  let next: GameState = {
    ...s,
    ownedHoverboardIds: [...s.ownedHoverboardIds, id],
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [id]: { ...DEFAULT_PARTS } },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [id]: 100 },
    hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [id]: board.autonomyKm },
  };
  if (board.isUltimate) {
    next.autopilotModules = { ...(next.autopilotModules || {}), [id]: 'pro' };
    next.boardCustomizations = {
      ...(next.boardCustomizations || {}),
      [id]: { customLedColor: id === 13 ? '#ff00ff' : '#00ffff', decalPattern: 'standard', thrusterGlow: 'cosmic_tachyon', headlightLevel: 5, headlightColor: id === 13 ? '#ff00ff' : '#00ffff' },
    };
  }
  if (equip) next = equipHoverboard(next, id);
  return next;
}

/**
 * The NEW YEAR 2027 edition bought at the summit of the Mont Givré (once the
 * edition is over in the stores): 200 000 $, all included, equipped at once.
 */
export function buyNewYearAtSummit(s: GameState, equip = true, now: Date = new Date()): ShopResult {
  if (s.ownedHoverboardIds.includes(NY_ID)) return { ok: false, reason: 'owned' };
  if (nyPhase(now) === 'retired') return { ok: false, reason: 'retired' };
  if (nyPhase(now) !== 'over') return { ok: false, reason: 'nyNotYet' };
  if (s.money < NY_SUMMIT_PRICE) return { ok: false, reason: 'funds' };
  const board = getHoverboard(NY_ID);
  let next: GameState = {
    ...s,
    money: Math.round((s.money - NY_SUMMIT_PRICE) * 100) / 100,
    ownedHoverboardIds: [...s.ownedHoverboardIds, NY_ID],
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [NY_ID]: { ...DEFAULT_PARTS } },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [NY_ID]: 100 },
    hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [NY_ID]: board.autonomyKm },
  };
  if (equip) next = equipHoverboard(next, NY_ID);
  return { ok: true, state: next };
}

/** Changing boards is done on foot: the rider steps off the board first (E). */
export function switchHoverboard(s: GameState, id: number): ShopResult {
  if (!s.ownedHoverboardIds.includes(id)) return { ok: false, reason: 'unavailable' };
  if (s.isMounted) return { ok: false, reason: 'mounted' };
  return { ok: true, state: equipHoverboard(s, id) };
}

/** Switching boards keeps each board's own battery (no more free recharge). */
export function equipHoverboard(s: GameState, id: number): GameState {
  if (!s.ownedHoverboardIds.includes(id)) return s;
  const prevId = s.equippedHoverboardId;
  const batteries = { ...(s.hoverboardBatteries || {}), [prevId]: s.currentBatteryKm };
  const board = getHoverboard(id);
  const custom = s.boardCustomizations?.[id];
  let next: GameState = {
    ...s,
    equippedHoverboardId: id,
    hoverboardBatteries: batteries,
    customization: custom || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 1, headlightColor: '#ffffff' },
    isAutopilotOn: false,
    isCharging: false,
  };
  const parts = next.hoverboardConditions?.[id] || { ...DEFAULT_PARTS };
  next = setParts(next, id, board.isIndestructible ? { ...DEFAULT_PARTS } : parts);
  const stored = batteries[id];
  next = setBattery(next, stored === undefined ? board.autonomyKm : stored);
  return next;
}

export function getSellPrice(s: GameState, id: number, now: Date = new Date()): number {
  // a holiday board after the holidays: a collector's piece
  if (holidayRetired(id, now)) return HOLIDAY_COLLECTOR_VALUE;
  const board = getHoverboard(id);
  const mods = s.boardCustomizationSpent?.[id] ?? 0;
  const odo = s.hoverboardOdometers?.[id] ?? 0;
  if (board.isUltimate) {
    // 0% resale tax on ultimate boards; distance bonus capped at 10% of the price
    // (the original 50 $/km was an infinite-money loop).
    return Math.floor(board.price + mods + Math.min(board.price * 0.1, odo * 5));
  }
  const health = (s.hoverboardHealths?.[id] ?? 100) / 100;
  const odoFactor = Math.max(0.5, 1 - odo / 100);
  return Math.floor((board.price + mods) * 0.7 * health * odoFactor);
}

/** May this board be sold back? (not the starter board, nor the Supporter Pack's) */
export const canSellHoverboard = (id: number): boolean => id !== 0 && id !== SUPPORTER_BOARD_ID;

export function sellHoverboard(s: GameState, id: number, now: Date = new Date()): ShopResult {
  if (!canSellHoverboard(id) || !s.ownedHoverboardIds.includes(id)) return { ok: false, reason: 'invalid' };
  if (id === s.equippedHoverboardId) return { ok: false, reason: 'equipped' };
  const price = getSellPrice(s, id, now);
  const batteries = { ...(s.hoverboardBatteries || {}) };
  delete batteries[id];
  return {
    ok: true,
    state: { ...s, money: Math.round((s.money + price) * 100) / 100, ownedHoverboardIds: s.ownedHoverboardIds.filter((b) => b !== id), hoverboardBatteries: batteries },
  };
}

/**
 * Top speed of the board as ridden (km/h): its speed with the upgrades,
 * accessories and customisations, in the driving mode chosen (all of it in
 * SPORT only, 85 % in STANDARD, 70 % in ECO; the e-skate has its own speeds)
 * — the "max" shown under the speedometer.
 */
export function rideTopSpeedKmh(s: GameState): number {
  if (s.equippedHoverboardId === ESKATE_ID) return SKATE_MODES[skateModeOf(s.drivingMode)].kmh;
  const mode = DRIVE_MODES[s.drivingMode || 'standard'] ?? DRIVE_MODES.standard;
  return getEffectiveStats(s).totalMaxSpeed * mode.topSpeedMult;
}

/**
 * Speeds the autopilot may be set to (town / highway): up to the board's top
 * speed as ridden, above the posted limits if the rider wants (N / "Vitesse
 * des panneaux" sets the limits).
 */
export function autopilotSpeedRange(s: GameState): { cityMax: number; hwMin: number; hwMax: number } {
  const boardMax = Math.max(3, Math.round(rideTopSpeedKmh(s)));
  // Over the posted limits (town 50, highway 130): not with the Basic module,
  // up to +30 % with Advanced, up to the board's top speed with Pro
  const module = getAutopilotModule(s.autopilotModules, s.equippedHoverboardId, s.subscriptionTier) ?? 'basic';
  const k = module === 'pro' ? Infinity : module === 'advanced' ? 1.3 : 1;
  const cityMax = Math.min(boardMax, Math.round(50 * k)), hwMax = Math.min(boardMax, Math.round(130 * k));
  return { cityMax, hwMin: Math.min(20, hwMax), hwMax };
}

/**
 * Cruise control set speed: exactly ±1 km/h per step. Cruise control alone:
 * 3 km/h … top speed of the board as ridden (driving mode included). With the autopilot the step changes the speed of
 * the road being driven: town (3 km/h …) or highway (20 km/h …), up to the
 * board's top speed (the posted limits can be exceeded).
 */
export function stepCruiseSpeed(s: GameState, delta: number, onHighway = false): GameState {
  if (!s.isCruiseControlOn && !s.isAutopilotOn) return s;
  // +1 / −1 in the unit shown: km/h, or mph when the player reads imperial units
  const imperial = s.settings?.unitSystem === 'imperial';
  const step = (kmh: number) => stepSpeedKmh(kmh, delta, imperial);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (s.isAutopilotOn) {
    const r = autopilotSpeedRange(s);
    if (onHighway) {
      const v = clamp(step(s.autopilotHighwayKmh ?? 110), r.hwMin, r.hwMax);
      return v === s.autopilotHighwayKmh ? s : { ...s, autopilotHighwayKmh: v };
    }
    const v = clamp(step(s.cruiseSpeedKmh ?? 40), 3, r.cityMax);
    return v === s.cruiseSpeedKmh ? s : { ...s, cruiseSpeedKmh: v };
  }
  const boardMax = Math.max(3, Math.round(rideTopSpeedKmh(s)));
  const v = clamp(step(s.cruiseSpeedKmh ?? 25), 3, boardMax);
  return v === s.cruiseSpeedKmh ? s : { ...s, cruiseSpeedKmh: v };
}

export function buyAccessory(s: GameState, accId: number): ShopResult {
  // (the Supporter Pack visor is not sold: the pack unlocks it)
  if (accId === SUPPORTER_VISOR_ID) return { ok: false, reason: 'supporter' };
  const acc = getAccessory(accId);
  if (!acc || s.ownedAccessoryIds.includes(accId)) return { ok: false, reason: 'owned' };
  const price = priceTtc(s, 'accessory', acc.price);
  if (s.money < price) return { ok: false, reason: 'funds' };
  return {
    ok: true,
    state: {
      ...s,
      money: Math.round((s.money - price) * 100) / 100,
      ownedAccessoryIds: [...s.ownedAccessoryIds, accId],
      equippedAccessoryIds: toggleAccessoryInList(s.equippedAccessoryIds || [], accId),
    },
  };
}

export function toggleAccessory(s: GameState, accId: number): GameState {
  if (!s.ownedAccessoryIds.includes(accId)) return s;
  return { ...s, equippedAccessoryIds: toggleAccessoryInList(s.equippedAccessoryIds || [], accId) };
}

export function buyCharger(s: GameState, id: number): ShopResult {
  const ch = getCharger(id);
  if (s.ownedChargerIds.includes(id)) return { ok: false, reason: 'owned' };
  const price = priceTtc(s, 'charger', ch.price);
  if (s.money < price) return { ok: false, reason: 'funds' };
  return { ok: true, state: { ...s, money: Math.round((s.money - price) * 100) / 100, ownedChargerIds: [...s.ownedChargerIds, id], equippedChargerId: id } };
}

export function isCustomizationUnlocked(s: GameState, key: string): boolean {
  // (the Supporter Pack items: on every board while the pack is active)
  if (SUPPORTER_KEYS.includes(key)) return isSupporter(s);
  const board = s.boardUnlockedCustomizations?.[s.equippedHoverboardId] || [];
  const legacyGlobal = s.unlockedCustomizations || [];
  return ['color_null', 'pattern_standard', 'thruster_standard', 'headlight_lvl_1', 'hl_color_#ffffff', 'horn_classic'].includes(key) || board.includes(key) || legacyGlobal.includes(key);
}

/** Is this colour of the rider's part theirs (free ones always are)? */
export function isLookUnlocked(s: GameState, part: LookPart, color: string): boolean {
  const price = lookPrice(part, color);
  return price === 0 || (price !== null && (s.unlockedLooks || []).includes(lookKey(part, color)));
}

/** Puts a colour on a part of the rider, buying it first if it is not theirs yet. */
export function buyLook(s: GameState, part: LookPart, color: string): ShopResult {
  const base = lookPrice(part, color);
  if (base === null) return { ok: false, reason: 'invalid' };
  let next = s;
  if (!isLookUnlocked(s, part, color)) {
    // (the Supporter credit pays first)
    const paid = payCustomization(s, priceTtc(s, 'customization', base));
    if (!paid) return { ok: false, reason: 'funds' };
    next = { ...paid.state, unlockedLooks: [...(s.unlockedLooks || []), lookKey(part, color)] };
  }
  return { ok: true, state: { ...next, characterLook: { ...(s.characterLook || DEFAULT_LOOK), [part]: color.toLowerCase() } } };
}

/** Buys a workshop upgrade for the board ridden (each board has its own). */
export function buyUpgrade(s: GameState, id: keyof UpgradesOwned, basePrice: number): ShopResult {
  const board = s.equippedHoverboardId;
  if (upgradesOf(s)[id]) return { ok: false, reason: 'owned' };
  const price = priceTtc(s, 'upgrade', basePrice);
  if (s.money < price) return { ok: false, reason: 'funds' };
  return {
    ok: true,
    state: {
      ...s,
      money: Math.round((s.money - price) * 100) / 100,
      boardUpgrades: { ...(s.boardUpgrades || {}), [board]: { ...upgradesOf(s), [id]: true } },
    },
  };
}

/** Buys (per board) and applies a customisation. */
export function buyCustomization(s: GameState, key: string, basePrice: number, patch: Partial<NonNullable<GameState['customization']>>): ShopResult {
  const id = s.equippedHoverboardId;
  let next: GameState = s;
  if (!isCustomizationUnlocked(s, key)) {
    if (SUPPORTER_KEYS.includes(key)) return { ok: false, reason: 'supporter' };
    // (the Supporter credit pays first; only the money counts in the resale value)
    const paid = payCustomization(s, priceTtc(s, 'customization', basePrice));
    if (!paid) return { ok: false, reason: 'funds' };
    next = {
      ...paid.state,
      boardUnlockedCustomizations: { ...(s.boardUnlockedCustomizations || {}), [id]: [...(s.boardUnlockedCustomizations?.[id] || []), key] },
      boardCustomizationSpent: paid.fromMoney > 0 ? { ...(s.boardCustomizationSpent || {}), [id]: roundCents((s.boardCustomizationSpent?.[id] || 0) + paid.fromMoney) } : s.boardCustomizationSpent,
    };
  }
  const current = next.boardCustomizations?.[id] || next.customization;
  const merged = { ...current, ...patch };
  return { ok: true, state: { ...next, customization: merged, boardCustomizations: { ...(next.boardCustomizations || {}), [id]: merged } } };
}

// ---------------------------------------------------------------------------
// Charging (real time, runs in App even while the terminal is open)
// ---------------------------------------------------------------------------
// The session is billed exactly (no rounding at each step, which used to add
// up to several % over the estimate); the balance is rounded to the cent when
// the session ends. The board has to be switched off (F) to charge.
const roundCents = (v: number) => Math.round(v * 100) / 100;
export function chargingStep(prev: GameState, dtSec: number): GameState {
  if (!prev.isCharging) return prev;
  if (prev.isBoardPowered ?? true) {
    // Switched back on: the cable is unplugged
    return notify({ ...prev, isCharging: false, money: roundCents(prev.money) }, tr(prev, 'n_charge_stopped_power'), 'warning');
  }
  const mode = getTerminalMode(prev.chargingKwSpeed);
  const max = getEffectiveStats(prev).totalMaxAutonomy;
  const mods = getGameplayModifiers(prev);
  const ratePerSec = (max / Math.max(0.05, mods.chargerMinutes * 60)) * mode.speedMult * mods.chargeRateMult;
  const room = Math.max(0, max - prev.currentBatteryKm);
  const addKm = Math.min(room, ratePerSec * dtSec);
  const unit = getDiscountedItemPrice('ev_charging', mode.pricePerKwh, prev.subscriptionTier);
  const cost = unit === 0 ? 0 : addKm * KWH_PER_KM * getTotalPriceWithTax(unit);
  if (cost > prev.money) {
    let s: GameState = { ...prev, isCharging: false, money: roundCents(prev.money) };
    s = notify(s, tr(s, 'n_charge_funds'), 'danger');
    return s;
  }
  let s: GameState = { ...prev, money: Math.max(0, prev.money - cost) };
  s = setBattery(s, prev.currentBatteryKm + addKm);
  if (s.currentBatteryKm >= max - 1e-3) {
    // Full: the board stays off until the rider switches it on (F)
    s = { ...s, isCharging: false, money: roundCents(s.money) };
    s = notify(s, tr(s, 'n_charge_done_off'), 'success');
  }
  return s;
}

/** Starts a charge session at the current station: the board must be switched off first (F). */
export function startCharging(prev: GameState, kw: number): GameState {
  const station = prev.currentStationId;
  if (!prev.isNearServiceStation || !station) return notify(prev, tr(prev, 'n_charge_no_station'), 'warning');
  if (prev.playerSpeedKmh > 2) return notify(prev, tr(prev, 'n_charge_stop_first'), 'warning');
  if (prev.isBoardPowered ?? true) return notify(prev, tr(prev, 'n_charge_power_off_first'), 'warning');
  const max = getEffectiveStats(prev).totalMaxAutonomy;
  if (prev.currentBatteryKm >= max - 0.01) return notify(prev, tr(prev, 'n_charge_already_full'), 'info');
  return {
    ...prev,
    isCharging: true,
    chargingKwSpeed: kw,
    chargingStationId: station,
    isMounted: false,
    isAutopilotOn: false,
    isCruiseControlOn: false,
  };
}

export function stopCharging(prev: GameState): GameState {
  if (!prev.isCharging) return prev;
  return { ...prev, isCharging: false, money: roundCents(prev.money) };
}

/** Estimated seconds for a full charge from the current level. */
export function chargeEtaSeconds(s: GameState, kw?: number): number {
  const mode = getTerminalMode(kw ?? s.chargingKwSpeed);
  const max = getEffectiveStats(s).totalMaxAutonomy;
  const mods = getGameplayModifiers(s);
  const rate = (max / Math.max(0.05, mods.chargerMinutes * 60)) * mode.speedMult * mods.chargeRateMult;
  return rate > 0 ? Math.max(0, max - s.currentBatteryKm) / rate : 0;
}

export function chargeCostEstimate(s: GameState, kw?: number): number {
  const mode = getTerminalMode(kw ?? s.chargingKwSpeed);
  const max = getEffectiveStats(s).totalMaxAutonomy;
  const unit = getDiscountedItemPrice('ev_charging', mode.pricePerKwh, s.subscriptionTier);
  return unit === 0 ? 0 : Math.max(0, max - s.currentBatteryKm) * KWH_PER_KM * getTotalPriceWithTax(unit);
}

export { HOVERBOARD_MODELS };

// ---------------------------------------------------------------------------
// Test rides (TENZA Stores): 90 s on the store's track on a board not owned,
// free, without wear, battery, damage, money nor challenges; then the rider's
// own board exactly as it was. One per board every 10 minutes of play.
// ---------------------------------------------------------------------------

/** Seconds of play before this board can be tried again (0: now). */
export function testDriveWait(s: GameState, boardId: number): number {
  return Math.max(0, (s.testDriveCooldowns?.[boardId] ?? 0) - (s.totalPlayTimeSec || 0));
}

/** The holiday limited editions (TENZA NEW YEAR 2027, TENZA NOËL 2026) are not lent for a test ride. */
export const canTestDrive = (boardId: number) => boardId !== NY_ID && boardId !== NOEL_ID;

export function startTestDrive(s: GameState, boardId: number, storeId: string): ShopResult {
  if (!canTestDrive(boardId)) return { ok: false, reason: 'limited' };
  if (s.testDrive) return { ok: false, reason: 'busy' };
  if (s.ownedHoverboardIds.includes(boardId)) return { ok: false, reason: 'owned' };
  if (!getStore(storeId)) return { ok: false, reason: 'unavailable' };
  if (testDriveWait(s, boardId) > 0) return { ok: false, reason: 'cooldown' };
  const now = s.totalPlayTimeSec || 0;
  const board = getHoverboard(boardId);
  const saved = {
    equippedHoverboardId: s.equippedHoverboardId, currentBatteryKm: s.currentBatteryKm, chargingProgress: s.chargingProgress,
    boardHealth: s.boardHealth, partsCondition: s.partsCondition, customization: s.customization, isBoardPowered: s.isBoardPowered,
  };
  const trial: GameState = { ...s, equippedHoverboardId: boardId };
  return {
    ok: true,
    state: {
      ...trial,
      testDrive: { boardId, storeId, startedAtSec: now, endsAtSec: now + TEST_DRIVE_SEC, saved },
      testDriveCooldowns: { ...(s.testDriveCooldowns || {}), [boardId]: now + TEST_DRIVE_COOLDOWN_SEC },
      currentBatteryKm: board.isIndestructible ? board.autonomyKm : getEffectiveStats(trial).totalMaxAutonomy,
      chargingProgress: 1,
      partsCondition: { ...DEFAULT_PARTS },
      boardHealth: 100,
      customization: { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 1, headlightColor: '#ffffff' },
      isBoardPowered: true,
      isMounted: true,
      isRagdoll: false,
      isCharging: false,
      isAutopilotOn: false,
      isCruiseControlOn: false,
    },
  };
}

/** The test ride is over: the rider's own board as it was, on foot in front of the store. */
export function endTestDrive(s: GameState): GameState {
  const td = s.testDrive;
  if (!td) return s;
  const b = td.saved;
  const st = getStore(td.storeId);
  const f = st ? storeFront(st) : null;
  return {
    ...s,
    testDrive: null,
    equippedHoverboardId: b.equippedHoverboardId,
    currentBatteryKm: b.currentBatteryKm,
    chargingProgress: b.chargingProgress,
    boardHealth: b.boardHealth,
    partsCondition: b.partsCondition,
    customization: b.customization,
    isBoardPowered: b.isBoardPowered,
    isMounted: false,
    isRagdoll: false,
    isAutopilotOn: false,
    isCruiseControlOn: false,
    ...(f ? { playerPosition: { x: f.x, y: 0.3, z: f.z }, playerRotation: f.heading } : {}),
  };
}
