// The phone's state, kept in App (not in the game state, not saved): out or
// away, the app on screen and the screens opened in it (navigation stack),
// the three latest apps, and what covers the screen (control centre,
// notifications, recent apps, search). Only the preferences are saved, in the
// settings (systems/Phone).
import { useCallback, useMemo, useRef, useState } from 'react';
import type { PhoneAppId } from '../../systems/Phone';

/** The app on screen and its sub-screens (e.g. settings › wallpaper). */
export interface PhoneRoute {
  app: PhoneAppId;
  path: string[];
}
export type PhoneOverlay = 'none' | 'control' | 'notifs' | 'recents' | 'search';

export interface PhoneApi {
  open: boolean;
  route: PhoneRoute | null;
  recents: PhoneAppId[];
  overlay: PhoneOverlay;
  /** When it last came out (the lock screen starts again). */
  openedAt: number;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Shows an app drawn in the phone (its first screen). */
  showApp: (id: PhoneAppId, path?: string[]) => void;
  /** An app was used (the recent apps list), drawn in the phone or not. */
  noteRecent: (id: PhoneAppId) => void;
  push: (screen: string) => void;
  /** The app's screens replaced (a tab of the TENZA app). */
  setPath: (path: string[]) => void;
  /** Back: the overlay, then the previous screen, then the home screen; false when already home. */
  back: () => boolean;
  home: () => void;
  setOverlay: (o: PhoneOverlay) => void;
}

export function usePhone(): PhoneApi {
  const [open, setOpenState] = useState(false);
  const [route, setRoute] = useState<PhoneRoute | null>(null);
  const [recents, setRecents] = useState<PhoneAppId[]>([]);
  const [overlay, setOverlayState] = useState<PhoneOverlay>('none');
  const [openedAt, setOpenedAt] = useState(0);
  // (back() decides on the current values, not on a render behind)
  const cur = useRef({ open, route, overlay });
  cur.current = { open, route, overlay };

  const setOpen = useCallback((o: boolean) => {
    if (o === cur.current.open) return;
    setOpenState(o);
    setOverlayState('none');
    if (o) setOpenedAt(Date.now());
  }, []);
  const toggle = useCallback(() => setOpen(!cur.current.open), [setOpen]);
  const noteRecent = useCallback((id: PhoneAppId) => setRecents((r) => [id, ...r.filter((x) => x !== id)].slice(0, 3)), []);
  const showApp = useCallback((id: PhoneAppId, path: string[] = []) => {
    setRoute({ app: id, path });
    setOverlayState('none');
    noteRecent(id);
  }, [noteRecent]);
  const push = useCallback((screen: string) => setRoute((r) => (r ? { ...r, path: [...r.path, screen] } : r)), []);
  const setPath = useCallback((path: string[]) => setRoute((r) => (r ? { ...r, path } : r)), []);
  const back = useCallback(() => {
    const c = cur.current;
    if (c.overlay !== 'none') {
      setOverlayState('none');
      return true;
    }
    if (c.route && c.route.path.length) {
      setRoute({ ...c.route, path: c.route.path.slice(0, -1) });
      return true;
    }
    if (c.route) {
      setRoute(null);
      return true;
    }
    return false;
  }, []);
  const home = useCallback(() => {
    setRoute(null);
    setOverlayState('none');
  }, []);
  const setOverlay = useCallback((o: PhoneOverlay) => setOverlayState(o), []);

  return useMemo(() => ({ open, route, recents, overlay, openedAt, setOpen, toggle, showApp, noteRecent, push, setPath, back, home, setOverlay }),
    [open, route, recents, overlay, openedAt, setOpen, toggle, showApp, noteRecent, push, setPath, back, home, setOverlay]);
}
