// TENZA PILOT's modes (off, by the length of the trip, always): only with the Elite Ultra insurance (says so otherwise);
// and its panel "what the AI sees", opened and closed.
import { hasTenzaPilot } from '../game/engine/PilotRide';
import type { GameState } from '../types';
import { notify, tr } from './GameRules';

/** Who drives with the autopilot on: the usual one, the AI, or by the length of the trip (engine/PilotTrip.ts). */
export type PilotMode = 'usual' | 'auto' | 'ai';
export const PILOT_MODES: readonly PilotMode[] = ['usual', 'auto', 'ai'];
export const pilotMode = (s: GameState): PilotMode => (!pilotOn(s) ? 'usual' : s.tenzaPilotAuto ? 'auto' : 'ai');

export function setPilotMode(s: GameState, mode: PilotMode): GameState {
  const on = mode !== 'usual', next = { ...s, tenzaPilot: on && hasTenzaPilot(s), tenzaPilotAuto: mode === 'auto' && hasTenzaPilot(s) };
  if (on && !hasTenzaPilot(s)) return notify(next, tr(s, 'n_tp_locked'), 'warning');
  return notify(next, tr(s, !on ? 'n_tp_off' : mode === 'auto' ? 'n_tp_auto' : s.isAutopilotOn ? 'n_tp_on' : 'n_tp_on_later'), on ? 'success' : 'info');
}

/** TENZA PILOT is asked for, and allowed. */
export const pilotOn = (s: GameState) => hasTenzaPilot(s) && Boolean(s.tenzaPilot);
export const togglePilotView = (s: GameState): GameState => ({ ...s, settings: { ...s.settings!, pilotView: !s.settings?.pilotView } });
