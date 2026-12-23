// Keeps HoverHome's register in step: a little after the game starts or comes
// back to the screen (once the online save is in), then every 3 minutes.
import { useEffect } from 'react';
import type React from 'react';
import type { GameState } from '../types';
import { fmtMoney } from '../utils/units';
import { notify, tr } from './GameRules';
import { loseHome } from './HoverHome';
import { checkHomes } from './homeRegister';

const FIRST = 6000, EVERY = 3 * 60 * 1000;

export function useHomeRegister(user: string | null, stateRef: { current: GameState }, set: React.Dispatch<React.SetStateAction<GameState>>) {
  useEffect(() => {
    let stopped = false;
    const lost = (home: number) => set((p) => {
      const r = (p.currentUserAccount ?? null) === user && p.ownedHome === home ? loseHome(p) : null;
      return r ? notify(r.state, tr(p, 'hh_lost', { address: r.home.address, amount: fmtMoney(r.amount, { cents: false }) }), 'warning') : p;
    });
    const check = () => {
      if (document.visibilityState === 'visible') checkHomes(() => stateRef.current, lost, () => stopped);
    };
    let first = setTimeout(check, FIRST);
    const iv = setInterval(check, EVERY);
    const onVisibility = () => {
      clearTimeout(first);
      first = setTimeout(check, FIRST);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, stateRef, set]);
}
