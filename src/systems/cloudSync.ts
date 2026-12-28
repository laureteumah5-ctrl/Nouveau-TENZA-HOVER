// Keeps the save of an account in step with its online copy, on every device
// it is played on (the hook: useCloudSync; which save goes on: saveLineage).
// When the game opens or comes back to the screen, the online save is looked
// at; then, every minute, what was played here goes up — or, when nobody
// plays here, what was played elsewhere comes in. Two games really played
// apart: the player chooses, and the other one is kept on this device.
import type { GameState } from '../types';
import {
  cloudClaimGrants, cloudPull, cloudPush, cloudServer, deviceLabel, dropLink, getLink, randomId, readLocalSave, setLink, writeLocalSave,
  type CloudGrant, type SavePayload,
} from './CloudAccounts';
import { addStep, forThisDevice, hasMore, idsOf, joinTrail, markOf, meet, stepOf, summaryOf, trailOf, type SaveSummary } from './saveLineage';
import { getSaveKey, saveGame, savePayload } from './SaveSystem';

// --- The question to the player, and the save put aside -------------------------
export interface SaveQuestion { user: string; mine: SaveSummary; online: SaveSummary; answer: (keep: 'mine' | 'online') => void }
let question: SaveQuestion | null = null;
let version = 0;
let swap: (() => void) | null = null;
const listeners = new Set<() => void>();
const say = () => {
  version++;
  listeners.forEach((f) => f());
};
export const saveSync = {
  subscribe: (f: () => void) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  /** Changes with every question, answer and save put aside. */
  version: () => version,
  question: () => question,
  /** Plays the save put aside again (the one of now takes its place). */
  restore: () => swap?.(),
};

const asideKey = (user: string) => `${getSaveKey(user)}_OTHER`;
export function readAside(user: string): SavePayload | null {
  try {
    const raw = JSON.parse(localStorage.getItem(asideKey(user)) || 'null');
    return raw && typeof raw === 'object' ? (raw as SavePayload) : null;
  } catch {
    return null;
  }
}
/** False: no room for it on this device. */
function putAside(user: string, save: SavePayload): boolean {
  try {
    localStorage.setItem(asideKey(user), JSON.stringify(save));
    say();
    return true;
  } catch {
    return false;
  }
}

export interface SyncGame {
  user: string;
  stateRef: { current: GameState };
  /** The save of this account on this device was replaced: load it. */
  adopt: () => void;
  removed?: (user: string, why: 'device' | 'deleted') => void;
  granted?: (grants: CloudGrant[]) => void;
  /** This account is only on this device, though the accounts server answers. */
  localOnly?: () => void;
  /** The online save takes time to come (the server wakes up). */
  waiting?: () => void;
}

/** One account on this device; `useCloudSync` calls it (and the tests). */
export function startSync(game: SyncGame) {
  const { user, stateRef } = game;
  let stopped = false;
  let busy = false;
  let asking = false;
  /** Until the online save was looked at, since the game opened or came back to the screen. */
  let opening = true;
  /** Something was done here since the last save sent. */
  let acted = false;
  /** When this device was last played, before now. */
  let left = readLocalSave(user)?.savedAt ?? 0;
  const mine = (): SavePayload => ({ ...(JSON.parse(JSON.stringify(savePayload(stateRef.current))) as SavePayload), device: deviceLabel() });
  const lastStep = () => {
    const link = getLink(user);
    return link ? trailOf(link).at(-1) : undefined;
  };
  const played = () => acted || (stateRef.current.totalOdometerKm ?? 0) - (lastStep()?.odo ?? 0) > 0.02;

  /** The link no longer opens the account; this device let go, or the account taken out: logged out here. */
  const lost = (error?: string) => {
    if (error !== 'token' && error !== 'device' && error !== 'deleted') return;
    dropLink(user);
    if (stopped) return;
    if (error === 'token') game.localOnly?.();
    else game.removed?.(user, error);
  };

  /** This save is played here from now on. False: no room for it on this device, nothing changes. */
  const load = (save: SavePayload): boolean => {
    writeLocalSave(user, forThisDevice(save, stateRef.current));
    const there = readLocalSave(user);
    if (!there || markOf(there) !== markOf(save)) {
      saveGame(stateRef.current);
      return false;
    }
    game.adopt();
    return true;
  };

  /** The online save `savedAt` is known: which one goes on? True: this device's (to be sent). */
  const settle = async (save: SavePayload | null, savedAt: number): Promise<boolean> => {
    const link = getLink(user);
    if (!link || savedAt <= link.seen) return false;
    if (!save) {
      setLink({ ...link, seen: savedAt });
      return true;
    }
    const ids = idsOf(save, savedAt), here = mine();
    let found = meet(here, trailOf(link), save, savedAt, opening || !played());
    if (found === 'ask') {
      asking = true;
      const answer = await new Promise<'mine' | 'online'>((resolve) => {
        question = { user, mine: { ...summaryOf(here), at: (opening && left) || here.savedAt }, online: summaryOf(save), answer: resolve };
        say();
      });
      asking = false;
      question = null;
      say();
      if (stopped) return false;
      putAside(user, answer === 'mine' ? save : mine());
      found = answer === 'mine' ? 'keep' : 'take';
      acted = true;
    } else if (found === 'take' && hasMore(here, save)) putAside(user, here);
    if (found === 'take') {
      if (!load(save)) return false;
      acted = false;
    }
    const now = getLink(user);
    if (now) setLink({ ...now, seen: savedAt, trail: joinTrail(trailOf(now), ids, found === 'keep' ? undefined : mine()) });
    return found === 'keep';
  };

  const pull = async () => {
    const link = getLink(user);
    if (!link || busy || asking) return;
    busy = true;
    const slow = opening ? setTimeout(() => !stopped && game.waiting?.(), 5000) : undefined;
    const r = await cloudPull(link);
    clearTimeout(slow);
    busy = false;
    if (stopped) return;
    if (!r.ok) return lost(r.error);
    const mineGoesOn = await settle(r.value.save, r.value.savedAt);
    // (what was played here without the server goes up too, if any)
    const send = mineGoesOn || opening;
    opening = false;
    if (send && !stopped) await push();
  };

  const changed = () => {
    const last = lastStep();
    return !last?.ok || last.h !== markOf(mine());
  };
  const push = async (leaving = false): Promise<void> => {
    const link = getLink(user);
    if (!link || busy || asking || stateRef.current.currentUserAccount !== user || !changed()) return;
    saveGame(stateRef.current);
    const save = mine();
    const step = stepOf(randomId().slice(0, 12), save);
    // (noted before it goes out: a page that closes never gets the answer)
    const sending = { ...link, trail: addStep(trailOf(link), step) };
    setLink(sending);
    save.trail = sending.trail.map((x) => x.id);
    busy = true;
    // (a page that closes can only send so much)
    const r = await cloudPush(sending, save, leaving && JSON.stringify(save).length < 60000);
    busy = false;
    if (stopped && !leaving) return;
    const now = getLink(user);
    if (!r.ok) return lost(r.error);
    if (!now) return;
    if (!r.value.newer) {
      setLink({ ...now, trail: trailOf(now).map((x) => (x.id === step.id ? { ...x, ok: true } : x)) });
      acted = false;
      return;
    }
    setLink({ ...now, trail: trailOf(now).filter((x) => x.id !== step.id) });
    // (this one goes on: sent again, on top of the one it met)
    if ((await settle(r.value.newer, r.value.savedAt)) && !stopped && !leaving) return push();
  };

  /** The administrators' gifts of money, if any (each one handed out once, where the player is). */
  const claim = async () => {
    const link = getLink(user);
    if (!link || !game.granted || asking || stopped) return;
    const r = await cloudClaimGrants(link);
    if (!stopped && r.ok && Array.isArray(r.value.grants) && r.value.grants.length) {
      game.granted(r.value.grants);
      acted = true;
    }
  };

  swap = () => {
    const other = readAside(user);
    const now = mine();
    if (!other || asking || !putAside(user, now)) return;
    if (!load(other)) return void putAside(user, other);
    acted = true;
    void push();
  };

  return {
    /** The game opens, or comes back to the screen. */
    open: async () => {
      opening = true;
      if (!getLink(user)) {
        if ((await cloudServer()) !== null && !stopped && !getLink(user)) game.localOnly?.();
        return;
      }
      await pull();
      await claim();
    },
    /** Every minute on the screen. */
    tick: async () => {
      const here = !opening && played();
      if (here && changed()) await push();
      else await pull();
      if (here) await claim();
    },
    leave: () => {
      left = Date.now();
      return !opening && played() ? push(true) : Promise.resolve();
    },
    /** The player did something. */
    act: () => void (acted = true),
    stop: () => {
      stopped = true;
      swap = null;
      if (question?.user === user) question.answer('mine');
    },
  };
}
