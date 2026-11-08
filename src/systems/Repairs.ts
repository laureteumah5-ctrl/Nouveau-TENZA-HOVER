// Repairs and where to go for them, as pure functions shared by the service
// station and the phone (TENZA app › Workshop): the repair quote (per part and
// complete, with the express kit and the insurance discounts), the repair
// itself (and its line in the maintenance log), the nearest service station
// and the nearest chargers. Tested by scripts/test-phone.ts.
import type { GameState, MaintenanceEntry, PartsCondition } from '../types';
import { getDiscountedItemPrice, getTotalPriceWithTax } from '../utils/subscriptions';
import { upgradesOf } from '../utils/stats';
import { CHARGING_STATIONS, type ChargingStationDef } from '../data/stations';
import { ALL_CHARGERS } from '../data/curbChargers';
import { STORE_CHARGERS, getStore } from '../data/store';

const FULL: PartsCondition = { thruster: 100, levitation: 100, coupling: 100 };
const round2 = (v: number) => Math.round(v * 100) / 100;
/** A part needs work below 100 % (the wear is a decimal value: shown rounded). */
export const isWorn = (v: number) => v < 99.5;

export interface RepairQuote {
  parts: PartsCondition;
  health: number;
  expressKit: boolean;
  /** Price with tax of each part (0: nothing to pay, or covered by the insurance). */
  thruster: number;
  levitation: number;
  coupling: number;
  /** The three parts together, and the complete overhaul of the station's "full system" button. */
  total: number;
  full: number;
  needsRepair: boolean;
}

/**
 * What the service station charges for the equipped board: $2 per 1 % of wear
 * for the thruster and the levitation, $2.5 for the coupling, half with the
 * express repair kit, then the insurance discount and the tax.
 */
export function repairQuote(s: GameState): RepairQuote {
  const parts = s.partsCondition ?? FULL;
  const health = s.boardHealth ?? Math.round((parts.thruster + parts.levitation + parts.coupling) / 3);
  const expressKit = Boolean(upgradesOf(s).expressRepairKit);
  const kit = expressKit ? 0.5 : 1;
  const tier = s.subscriptionTier;
  const fullDisc = getDiscountedItemPrice('service_repair', expressKit ? 500 : 1000, tier, { healthPercent: health });
  const part = (key: keyof PartsCondition, rate: number) => {
    const raw = Math.ceil((100 - parts[key]) * rate * kit);
    const disc = getDiscountedItemPrice('service_repair', raw, tier, { healthPercent: parts[key] });
    return disc === 0 ? 0 : round2(getTotalPriceWithTax(disc));
  };
  const thruster = part('thruster', 2);
  const levitation = part('levitation', 2);
  const coupling = part('coupling', 2.5);
  return {
    parts,
    health,
    expressKit,
    thruster,
    levitation,
    coupling,
    total: round2(thruster + levitation + coupling),
    full: fullDisc === 0 ? 0 : getTotalPriceWithTax(fullDisc),
    needsRepair: isWorn(parts.thruster) || isWorn(parts.levitation) || isWorn(parts.coupling),
  };
}

export type RepairWhat = MaintenanceEntry['what'];

/** The repair done and paid: the part (or all of them) back to 100 %, a line in the maintenance log. */
export function applyRepair(prev: GameState, what: RepairWhat, cost: number): GameState {
  const cur = prev.partsCondition ?? FULL;
  const parts: PartsCondition = what === 'all' || what === 'full' ? { ...FULL } : { ...cur, [what]: 100 };
  const health = Math.round((parts.thruster + parts.levitation + parts.coupling) / 3);
  const id = prev.equippedHoverboardId ?? 0;
  const entry: MaintenanceEntry = { at: Date.now(), boardId: id, what, cost: round2(cost) };
  return {
    ...prev,
    money: Math.max(0, round2(prev.money - cost)),
    boardHealth: health,
    ...(what === 'all' || what === 'full' ? { balanceLossCount: 0 } : {}),
    partsCondition: parts,
    hoverboardConditions: { ...(prev.hoverboardConditions || {}), [id]: parts },
    hoverboardHealths: { ...(prev.hoverboardHealths || {}), [id]: health },
    maintenanceLog: [entry, ...(prev.maintenanceLog || [])].slice(0, MAINTENANCE_MAX),
  };
}

export const MAINTENANCE_MAX = 20;

/** The maintenance log from a save (20 entries at most, newest first). */
export function sanitizeMaintenanceLog(v: unknown): MaintenanceEntry[] {
  if (!Array.isArray(v)) return [];
  const whats: readonly RepairWhat[] = ['thruster', 'levitation', 'coupling', 'all', 'full'];
  const out: MaintenanceEntry[] = [];
  for (const e of v) {
    if (typeof e !== 'object' || e === null) continue;
    const r = e as Record<string, unknown>;
    if (typeof r.at !== 'number' || !Number.isFinite(r.at) || typeof r.boardId !== 'number' || !Number.isInteger(r.boardId)) continue;
    if (!whats.includes(r.what as RepairWhat) || typeof r.cost !== 'number' || !Number.isFinite(r.cost)) continue;
    out.push({ at: r.at, boardId: r.boardId, what: r.what as RepairWhat, cost: Math.max(0, round2(r.cost)) });
    if (out.length >= MAINTENANCE_MAX) break;
  }
  return out;
}

// --- Where to go ----------------------------------------------------------------------------------

export interface Nearby {
  station: ChargingStationDef;
  /** Straight-line distance (m). */
  dist: number;
}

/** The nearest service station (plaza stations, highway rest areas and the TENZA Stores' workshops; kerbside posts have none). */
export function nearestServiceStation(x: number, z: number): Nearby {
  let best: Nearby = { station: CHARGING_STATIONS[0], dist: Infinity };
  for (const st of [...CHARGING_STATIONS, ...STORE_CHARGERS.filter((c) => getStore(c.id))]) {
    const d = Math.hypot(st.x - x, st.z - z);
    if (d < best.dist) best = { station: st, dist: d };
  }
  return best;
}

/** The `n` nearest places to charge (stations, rest areas, kerbside posts, the stores' charging corners), nearest first. */
export function nearestChargers(x: number, z: number, n = 5): Nearby[] {
  return ALL_CHARGERS.filter((st) => st.type !== 'store' || !getStore(st.id)).map((st) => ({ station: st, dist: Math.hypot(st.x - x, st.z - z) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, Math.max(0, n));
}
