// A purchase (or a sale, a board switch…) of the shop applied to the game: a
// running loan notes what it pays for, a refusal says why (no money, the board
// equipped, still on the board…), a success makes its sound. The shop and the
// phone's TENZA app both go through here, so buying from either gives the same
// game state.
import type { GameState } from '../types';
import { notify, shopPurchase, tr, type ShopResult } from './GameRules';
import { audioEngine } from '../utils/audio';

export function shopRefusalKey(reason: string): string {
  return reason === 'funds' ? 'n_no_funds' : reason === 'equipped' ? 'n_sell_equipped' : reason === 'mounted' ? 'n_board_dismount_first' : reason === 'nyOver' ? 'ny_over' : reason === 'nySoon' ? 'ny_soon' : reason === 'nyNotYet' ? 'ny_stand_sale' : reason === 'noelSoon' ? 'noel_soon' : reason === 'retired' ? 'holiday_retired' : reason === 'supporter' ? 'supporter_locked' : 'n_unavailable';
}

/** The state after `result` (computed from `p`), with its sound and notice; unchanged (but told why) when refused. */
export function applyShop(p: GameState, result: ShopResult, success?: string, sound = true): GameState {
  const r = shopPurchase(p, result);
  if ('reason' in r) {
    if (sound) audioEngine.playBuzzer();
    return notify(p, tr(p, shopRefusalKey(r.reason)), 'warning');
  }
  if (sound) audioEngine.playPurchaseSound();
  return success ? notify(r.state, tr(r.state, success), 'success') : r.state;
}
