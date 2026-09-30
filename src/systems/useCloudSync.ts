// Keeps the save of an account linked online in step with its online copy:
// looks for a newer one when the game starts or comes back to the screen,
// sends this device's progression every minute and when the page is hidden.
// When both changed, the more recently played one wins.
import { useEffect } from 'react';
import type { GameState } from '../types';
import { cloudPull, cloudPush, dropLink, getLink, readLocalSave, setLink, writeLocalSave, type SavePayload } from './CloudAccounts';
import { saveGame } from './SaveSystem';

/** Same progression (the time stamps aside). */
const content = (s: SavePayload) => JSON.stringify(s.state, (k, v) => (k === 'lastActiveTimestamp' ? undefined : v));

export function useCloudSync(user: string | null, stateRef: { current: GameState }, adopt: (save: SavePayload) => void, removed?: (user: string, why: 'device' | 'deleted') => void) {
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    let busy = false;
    let sent = '';
    /** The link no longer opens the account; this device let go, or the account taken out: logged out here. */
    const lost = (error?: string) => {
      if (error !== 'token' && error !== 'device' && error !== 'deleted') return;
      dropLink(user);
      if ((error === 'device' || error === 'deleted') && !stopped) removed?.(user, error);
    };

    /** The online save `savedAt` (with `save`) is known: keep the more recent one. */
    const settle = (save: SavePayload | null, savedAt: number) => {
      const link = getLink(user);
      if (!link || savedAt <= link.seen) return;
      saveGame(stateRef.current);
      const local = readLocalSave(user);
      setLink({ ...link, seen: savedAt });
      if (save && (!local || (save.savedAt || 0) > (local.savedAt || 0))) {
        writeLocalSave(user, save);
        sent = content(save);
        adopt(save);
      }
    };
    const pull = async () => {
      const link = getLink(user);
      if (!link || busy) return;
      busy = true;
      const r = await cloudPull(link);
      busy = false;
      if (stopped) return;
      if (r.ok) settle(r.value.save, r.value.savedAt);
      else lost(r.error);
    };
    const push = async (leaving = false) => {
      const link = getLink(user);
      if (!link || busy || stateRef.current.currentUserAccount !== user) return;
      saveGame(stateRef.current);
      const local = readLocalSave(user);
      if (!local) return;
      const c = content(local);
      // Unchanged, or too big to go out while the page closes
      if (c === sent || (leaving && c.length > 60000)) return;
      busy = true;
      const r = await cloudPush(link, local, leaving);
      busy = false;
      if (stopped && !leaving) return;
      if (!r.ok) lost(r.error);
      else if (r.value.newer) settle(r.value.newer, r.value.savedAt);
      else sent = c;
    };

    pull();
    const iv = setInterval(() => {
      if (document.visibilityState === 'visible') push();
    }, 60000);
    const onVisibility = () => (document.visibilityState === 'hidden' ? push(true) : pull());
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, stateRef, adopt, removed]);
}
