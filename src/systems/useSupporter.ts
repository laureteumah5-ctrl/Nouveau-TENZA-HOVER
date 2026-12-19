// Pack Supporter : garde le pack du compte en ligne à jour dans la partie
// (à la connexion, quand le jeu revient à l'écran et toutes les 5 minutes)
// et active les codes. Sans serveur joignable, rien ne change : le pack déjà
// activé reste là ; seul le serveur peut le retirer (remboursement).
import { useEffect } from 'react';
import type React from 'react';
import type { GameState } from '../types';
import { normalizeSupporterCode, type SupporterError, type SupporterStatus } from '../data/supporter';
import { cloudSupporterClaim, cloudSupporterRedeem, cloudSupporterStatus, getLink } from './CloudAccounts';
import { addSupporterCredit, applySupporterStatus } from './Supporter';

type SetState = React.Dispatch<React.SetStateAction<GameState>>;
const EVERY = 5 * 60 * 1000;

const validStatus = (v: unknown): v is SupporterStatus => {
  const o = v as SupporterStatus | null;
  return !!o && typeof o.active === 'boolean' && typeof o.since === 'number' && typeof o.credit === 'number';
};

/** Le pack du compte selon le serveur, appliqué à la partie ; puis le crédit réclamé s'il en reste. */
export async function syncSupporter(user: string, set: SetState, stopped: () => boolean = () => false): Promise<SupporterStatus | null> {
  const link = getLink(user);
  if (!link) return null;
  const r = await cloudSupporterStatus(link);
  if (stopped() || !r.ok || !validStatus(r.value)) return null;
  const st = r.value;
  set((p) => (p.currentUserAccount === user ? applySupporterStatus(p, st) : p));
  if (st.active && st.credit > 0) {
    const c = await cloudSupporterClaim(link);
    const credit = c.ok && typeof c.value?.credit === 'number' ? c.value.credit : 0;
    if (credit > 0) set((p) => (p.currentUserAccount === user ? addSupporterCredit(applySupporterStatus(p, st), credit) : p));
  }
  return st;
}

export function useSupporterSync(user: string | null, set: SetState) {
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    let busy = false;
    const check = async () => {
      if (busy || stopped) return;
      busy = true;
      try {
        await syncSupporter(user, set, () => stopped);
      } finally {
        busy = false;
      }
    };
    check();
    const iv = setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, EVERY);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, set]);
}

/** Active un code du Pack Supporter pour le compte connecté. */
export async function redeemSupporterCode(user: string | null | undefined, raw: string, set: SetState): Promise<{ ok: true } | { ok: false; error: SupporterError }> {
  const link = user ? getLink(user) : null;
  if (!user || !link) return { ok: false, error: 'login' };
  const code = normalizeSupporterCode(raw);
  if (!code) return { ok: false, error: 'invalid' };
  const r = await cloudSupporterRedeem(link, code);
  if (!r.ok) {
    const e = String(r.error ?? '');
    const known: SupporterError[] = ['invalid', 'used', 'expired', 'already', 'busy', 'disabled'];
    const error: SupporterError = known.includes(e as SupporterError) ? (e as SupporterError) : e === 'token' || e === 'device' || e === 'deleted' ? 'login' : 'offline';
    return { ok: false, error };
  }
  if (validStatus(r.value?.status)) {
    const st = r.value.status;
    set((p) => (p.currentUserAccount === user ? applySupporterStatus(p, st) : p));
  }
  // (le crédit de 10 000 $ : réclamé tout de suite)
  await syncSupporter(user, set);
  return { ok: true };
}
