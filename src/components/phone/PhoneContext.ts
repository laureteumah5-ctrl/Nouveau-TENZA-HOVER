// What the apps drawn in the phone get from App: the game state, the
// navigation inside the phone, the game's actions (the same as the keys),
// opening a window of the game (with its tab), the horn held, the phone's
// settings, and the device it is used on.
import React, { useContext } from 'react';
import type { GameState, PhoneSettings } from '../../types';
import type { GameAction } from '../../game/engine/InputManager';
import type { SupportedLanguage } from '../../utils/i18n';
import type { PhoneRoute } from './usePhone';

/** Shop tabs (ShopModal). */
export type ShopTab = 'hoverboards' | 'hoverboards_x' | 'chargers' | 'accessories' | 'upgrades' | 'custom' | 'character' | 'supporter';

/** A window of the game, opened from an app (the phone goes away meanwhile). */
export type PhoneTarget =
  | { kind: 'shop'; tab?: ShopTab }
  | { kind: 'map'; focus?: { x: number; z: number } }
  | { kind: 'challenges' }
  | { kind: 'station' }
  | { kind: 'charging' }
  | { kind: 'stats' }
  | { kind: 'insurance'; section?: 'plans' | 'transactions' | 'credit' }
  | { kind: 'music' }
  | { kind: 'multiplayer'; section?: 'gifts' }
  | { kind: 'chat' }
  | { kind: 'login'; mode?: 'login' | 'register' }
  | { kind: 'pause'; tab?: 'menu' | 'settings' | 'controls' }
  | { kind: 'optimizer' }
  | { kind: 'devhub' }
  /** « Personnaliser »: the board in 3D, objects screwed on it. */
  | { kind: 'custom' }
  /** TENZA TV (at home: the living room's TV). */
  | { kind: 'tv' };

/** How the phone is shown: framed (computer), framed sideways and larger (tablet), the whole screen (a real phone). */
/** framed: at the bottom right (computer); wide: a large sideways phone (tablet); full: the whole screen (phone); held: on the 3D phone's screen, in first person. */
export type PhoneLayout = 'framed' | 'wide' | 'full' | 'held';

export interface PhoneCtx {
  gs: GameState;
  setGs: React.Dispatch<React.SetStateAction<GameState>>;
  lang: SupportedLanguage;
  route: PhoneRoute;
  push: (screen: string) => void;
  /** The app's screens replaced (a tab). */
  go: (path: string[]) => void;
  back: () => void;
  home: () => void;
  /** A game action, as its key does it. */
  act: (a: GameAction) => void;
  open: (target: PhoneTarget) => void;
  /** Another app of the phone (Profile, Settings…). */
  launch: (id: import('../../systems/Phone').PhoneAppId) => void;
  /** The horn, as long as the button is held. */
  horn: (on: boolean) => void;
  settings: PhoneSettings;
  setPhone: (patch: Partial<PhoneSettings>) => void;
  layout: PhoneLayout;
  /** Touch screen (bigger targets, light vibrations). */
  touch: boolean;
  /** A light quality (no moving wallpaper, a cheaper 3D view). */
  lowPerf: boolean;
  /** The phone is on screen (the 3D view of the board stops when it is not). */
  visible: boolean;
  /** Logs the player out (back to the guest's game). */
  logout: () => void;
}

export const PhoneContext = React.createContext<PhoneCtx | null>(null);

export function usePhoneCtx(): PhoneCtx {
  const c = useContext(PhoneContext);
  if (!c) throw new Error('usePhoneCtx outside the phone');
  return c;
}

/** A light tap under the finger (touch screens, when the vibrations are on). */
export function phoneHaptic(ctx: Pick<PhoneCtx, 'touch' | 'settings'>, ms = 8) {
  if (!ctx.touch || !ctx.settings.vibrate) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    // not supported
  }
}
