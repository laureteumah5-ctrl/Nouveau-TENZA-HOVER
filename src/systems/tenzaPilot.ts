// TENZA PILOT's modes (off, by the road or the trip, always): only with the Elite Ultra insurance (says so otherwise);
// and its panel "what the AI sees", opened and closed.
import { hasTenzaPilot } from '../game/engine/PilotRide';
import type { AutoBy } from '../game/engine/PilotTrip';
import type { GameState } from '../types';
import { notify, tr } from './GameRules';

/** Who drives with the autopilot on: the usual one, the AI, or by the road or the trip (engine/PilotTrip.ts). */
export type PilotMode = 'usual' | 'auto' | 'ai';
export const PILOT_MODES: readonly PilotMode[] = ['usual', 'auto', 'ai'];
export const pilotMode = (s: GameState): PilotMode => (!pilotOn(s) ? 'usual' : s.tenzaPilotAuto ? 'auto' : 'ai');

export function setPilotMode(s: GameState, mode: PilotMode): GameState {
  const on = mode !== 'usual', next = { ...s, tenzaPilot: on && hasTenzaPilot(s), tenzaPilotAuto: mode === 'auto' && hasTenzaPilot(s) };
  if (on && !hasTenzaPilot(s)) return notify(next, tr(s, 'n_tp_locked'), 'warning');
  return notify(next, tr(s, !on ? 'n_tp_off' : mode === 'auto' ? `n_tp_auto_${pilotAutoBy(s)}` : s.isAutopilotOn ? 'n_tp_on' : 'n_tp_on_later'), on ? 'success' : 'info');
}

/** What "Auto" mode goes by: the road (the AI on the highway), or the length of the trip (the AI under 20 km). */
export const pilotAutoBy = (s: Pick<GameState, 'tenzaPilotAutoBy'>): AutoBy => s.tenzaPilotAutoBy ?? 'road';
export const setPilotAutoBy = (s: GameState, by: AutoBy): GameState =>
  notify({ ...s, tenzaPilotAutoBy: by === 'trip' ? 'trip' : undefined }, tr(s, `n_tp_auto_${by}`), 'success');

/** TENZA PILOT is asked for, and allowed. */
export const pilotOn = (s: GameState) => hasTenzaPilot(s) && Boolean(s.tenzaPilot);
export const togglePilotView = (s: GameState): GameState => ({ ...s, settings: { ...s.settings!, pilotView: !s.settings?.pilotView } });
