// The account statement (Assur'Hover › Relevé): every change of the player's
// money, with its real date and time, its game day, what it was, the amount
// and the balance after it. Recorded in one place (App's setGameState, through
// `recordMoney`): the label is the notice shown at the same moment (« Achat… »),
// the kind is read from what changed with it. The small earnings of a ride are
// put together (one line per ride). Pure, tested by scripts/test-money-log.ts.
import type { GameState, MoneyTxn, MoneyTxnKind, SubscriptionPaymentRecord } from '../types';

/** Lines kept in the save. */
export const MONEY_LOG_MAX = 300;
/** Ride earnings closer than this (ms) go on the same line. */
export const RIDE_MERGE_MS = 3 * 60 * 1000;

const clean = (text: string) => text.replace(/^[\p{Extended_Pictographic}️‍\s]+/u, '').trim();

/** What kind of money move it was, from what changed with it. */
export function kindOf(prev: GameState, next: GameState, delta: number, label: string): MoneyTxnKind {
  if ((next.redeemedCodes?.length ?? 0) > (prev.redeemedCodes?.length ?? 0)) return 'code';
  if ((next.ownedHome ?? null) !== (prev.ownedHome ?? null)) return delta < 0 ? 'purchase' : 'sale';
  // (the game's own tick moves the rider: money gained with it is what the ride earned)
  if (delta > 0 && next.playerPosition !== prev.playerPosition && !(next.subscriptionPaymentHistory?.length !== prev.subscriptionPaymentHistory?.length)) return 'ride';
  if ((next.subscriptionPaymentHistory?.length ?? 0) > (prev.subscriptionPaymentHistory?.length ?? 0)) return 'insurance';
  if (next.loan !== prev.loan || (next.loanHistory?.length ?? 0) !== (prev.loanHistory?.length ?? 0)) return 'loan';
  if ((next.debts?.length ?? 0) < (prev.debts?.length ?? 0)) return 'loan';
  if ((next.giftLog?.length ?? 0) > (prev.giftLog?.length ?? 0)) return 'gift';
  if (next.ownedHoverboardIds.length > prev.ownedHoverboardIds.length) return 'purchase';
  if (next.ownedHoverboardIds.length < prev.ownedHoverboardIds.length) return 'sale';
  if (/TENZA team|équipe TENZA|equipo TENZA/i.test(label)) return 'admin';
  if (/répar|repair|repara|entretien|maintenance/i.test(label)) return 'repair';
  if (/recharg|charg|carga/i.test(label)) return 'charge';
  if (!label && delta > 0) return 'ride';
  return delta < 0 ? 'purchase' : 'income';
}

/**
 * `next` with its money change written in the statement (unchanged when the
 * money did not move, or when a whole save came in: another account, a save
 * from the cloud — those carry their own statement).
 */
export function recordMoney(prev: GameState, next: GameState, now = Date.now()): GameState {
  if (next === prev || next.money === prev.money) return next;
  if (next.currentUserAccount !== prev.currentUserAccount || next.moneyLog !== prev.moneyLog) return next;
  const delta = Math.round((next.money - prev.money) * 100) / 100;
  if (!delta || !Number.isFinite(delta)) return next;
  const seen = new Set((prev.notifications ?? []).map((n) => n.id));
  const fresh = (next.notifications ?? []).filter((n) => !seen.has(n.id));
  let label = fresh.length ? clean(fresh[fresh.length - 1].text) : '';
  const kind = kindOf(prev, next, delta, label);
  if (kind === 'ride') label = '';
  const log = prev.moneyLog ?? [];
  const last = log[0];
  // (a ride's earnings: one line, growing)
  if (kind === 'ride' && last?.kind === 'ride' && now - last.at < RIDE_MERGE_MS) {
    const merged: MoneyTxn = { ...last, at: now, amount: Math.round((last.amount + delta) * 100) / 100, balance: next.money };
    return { ...next, moneyLog: [merged, ...log.slice(1)] };
  }
  const txn: MoneyTxn = {
    id: `m${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: now, day: next.currentInGameDay || 1, amount: delta, balance: next.money, kind, label,
  };
  return { ...next, moneyLog: [txn, ...log].slice(0, MONEY_LOG_MAX) };
}

/** The insurance's own records (kept before the statement existed), as statement lines. */
export function insuranceLines(records: SubscriptionPaymentRecord[]): MoneyTxn[] {
  return records.flatMap((r) => {
    const at = Number(/_(\d{12,})_/.exec(r.id)?.[1]);
    if (!Number.isFinite(at) || !r.amount || r.status === 'gift' || r.status === 'cancelled' || r.status === 'failed') return [];
    return [{ id: `ins_${r.id}`, at, day: r.day || 1, amount: -Math.abs(r.amount), balance: Number.NaN, kind: 'insurance' as const, label: `${r.planName}${r.details ? ` — ${r.details}` : ''}` }];
  });
}

/** The statement shown: the log and the older insurance records, newest first, without doubles. */
export function statement(log: MoneyTxn[], insurance: SubscriptionPaymentRecord[] = []): MoneyTxn[] {
  const covered = (x: MoneyTxn) => log.some((l) => l.kind === 'insurance' && Math.abs(l.at - x.at) < 5000);
  const older = insuranceLines(insurance).filter((x) => !covered(x));
  return [...log, ...older].sort((a, b) => b.at - a.at);
}

/** Lines grouped by calendar day (local time), newest day first. */
export function byDay(lines: MoneyTxn[]): { key: string; date: Date; lines: MoneyTxn[]; total: number }[] {
  const groups = new Map<string, { key: string; date: Date; lines: MoneyTxn[]; total: number }>();
  for (const l of lines) {
    const d = new Date(l.at);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), lines: [], total: 0 }));
    g.lines.push(l);
    g.total = Math.round((g.total + l.amount) * 100) / 100;
  }
  return [...groups.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** Money in and out over the lines. */
export function totals(lines: MoneyTxn[]): { in: number; out: number } {
  let i = 0, o = 0;
  for (const l of lines) l.amount > 0 ? (i += l.amount) : (o -= l.amount);
  return { in: Math.round(i * 100) / 100, out: Math.round(o * 100) / 100 };
}
