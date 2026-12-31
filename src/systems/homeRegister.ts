// HoverHome's register, seen from the game (server/homes.ts): which homes are
// taken by other players. A home is bought only once the server has entered it
// for the player's online account: one home per player, one owner per home.
import { isTestZone } from './SaveSystem';
import type { GameState } from '../types';
import { cloudHomeClaim, cloudHomeRelease, cloudHomeSync, cloudHomesTaken, cloudServer, getLink } from './CloudAccounts';
import { loseHome } from './HoverHome';

let taken: ReadonlySet<number> = new Set();
const listeners = new Set<() => void>();
/** A purchase, a sale or a check under way: one at a time. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(f: () => Promise<T>): Promise<T> => {
  const p = queue.then(f, f);
  queue = p.catch(() => undefined);
  return p;
};

export const homeRegister = {
  /** The homes the server has as taken (the player's own included). */
  get taken(): ReadonlySet<number> {
    return taken;
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
export function setTaken(ids: unknown) {
  if (!Array.isArray(ids)) return;
  const next = new Set(ids.filter((n): n is number => typeof n === 'number'));
  if (next.size === taken.size && [...next].every((n) => taken.has(n))) return;
  taken = next;
  listeners.forEach((l) => l());
}

export type ReserveRefusal = 'sold' | 'login' | 'offline';
/** Enters a home for the player's online account, before it is paid for. */
export function reserveHome(user: string | null | undefined, id: number): Promise<'ok' | ReserveRefusal> {
  return inTurn(async () => {
    const link = isTestZone() ? null : getLink(user); // (nothing reserved from the test zone)
    if (!link) return 'login';
    const r = await cloudHomeClaim(link, id);
    if (r.ok) {
      setTaken(r.value.taken);
      return 'ok';
    }
    const e = String(r.error);
    if (e === 'sold') {
      setTaken([...taken, id]);
      return 'sold';
    }
    return e === 'token' || e === 'device' || e === 'deleted' ? 'login' : 'offline';
  });
}
/** The home is sold (or its purchase fell through): free for the others. */
export function freeHome(user: string | null | undefined, id: number): Promise<void> {
  return inTurn(async () => {
    const link = isTestZone() ? null : getLink(user); // (nothing reserved from the test zone)
    const r = link ? await cloudHomeRelease(link, id) : null;
    // (not reached: the next checks do it, from the account's save)
    if (r?.ok) setTaken(r.value.taken);
  });
}

/**
 * The homes taken now, and the player's own checked: entered if it was not
 * yet, taken back (paid back in full) when another player has it.
 */
export function checkHomes(read: () => GameState, lost: (home: number) => void, stopped: () => boolean = () => false): Promise<void> {
  return inTurn(async () => {
    const s = read(), user = s.currentUserAccount ?? null, home = s.ownedHome ?? null;
    const link = isTestZone() ? null : getLink(user); // (nothing reserved from the test zone)
    const same = () => !stopped() && (read().currentUserAccount ?? null) === user && (read().ownedHome ?? null) === home;
    if (link) {
      const r = await cloudHomeSync(link, home);
      if (!r.ok || stopped()) return;
      setTaken(r.value.taken);
      if (r.value.refused === true && home !== null && same()) lost(home);
      return;
    }
    const base = await cloudServer();
    const r = base === null ? null : await cloudHomesTaken(base);
    if (!r?.ok || stopped()) return;
    setTaken(r.value.taken);
    // (a guest has no reservation: an account's comes first. An account logged out of the server is left alone.)
    if (user === null && home !== null && taken.has(home) && same()) lost(home);
  });
}
export { loseHome };
