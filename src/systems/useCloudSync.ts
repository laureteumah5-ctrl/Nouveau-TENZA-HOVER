// Keeps the save of an account linked online in step with its online copy
// (see cloudSync): when the game opens or comes back to the screen, every
// minute, and when the page is hidden.
import { useEffect, useRef } from 'react';
import { startSync, type SyncGame } from './cloudSync';

export function useCloudSync(user: string | null, game: Omit<SyncGame, 'user'>) {
  const now = useRef(game);
  now.current = game;
  useEffect(() => {
    if (!user) return;
    const sync = startSync({
      user,
      stateRef: now.current.stateRef,
      adopt: () => now.current.adopt(),
      removed: (u, why) => now.current.removed?.(u, why),
      granted: (g) => now.current.granted?.(g),
      localOnly: () => now.current.localOnly?.(),
      waiting: () => now.current.waiting?.(),
    });
    void sync.open();
    const iv = setInterval(() => {
      if (document.visibilityState === 'visible') void sync.tick();
    }, 60000);
    const onVisibility = () => void (document.visibilityState === 'hidden' ? sync.leave() : sync.open());
    const acts = ['pointerdown', 'keydown', 'touchstart'] as const;
    document.addEventListener('visibilitychange', onVisibility);
    acts.forEach((a) => window.addEventListener(a, sync.act, { capture: true, passive: true }));
    return () => {
      sync.stop();
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisibility);
      acts.forEach((a) => window.removeEventListener(a, sync.act, { capture: true }));
    };
  }, [user]);
}
