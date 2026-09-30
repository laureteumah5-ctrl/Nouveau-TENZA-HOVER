// The game's side of the gift mailbox (server/gifts.ts): send a gift, pick
// up the gifts waiting for me. Same server as the online accounts (this one,
// or the public site from the claude.ai page).
import { cloudServer, forgetCloudServer } from '../systems/CloudAccounts';
import type { Gift, GiftContent } from './giftProtocol';

/** Who I am for the mailbox: my friend code and what proves it (see server/gifts.ts). */
export interface GiftIdentity {
  code: string;
  name: string;
  key: string;
  /** My durable id when my code is made from it (site): it proves the code again. */
  pid?: string;
}

export type GiftError = 'offline' | 'disabled' | 'key' | 'full' | 'busy' | 'invalid' | 'self' | 'server';

async function post<T>(path: string, body: unknown): Promise<{ ok: true; value: T } | { ok: false; error: GiftError }> {
  const base = await cloudServer();
  if (base === null) return { ok: false, error: 'offline' };
  try {
    const r = await fetch(`${base}/api/gifts${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const j = (await r.json().catch(() => ({}))) as { error?: GiftError } & T;
    if (r.ok) return { ok: true, value: j };
    return { ok: false, error: j.error ?? (r.status === 503 ? 'disabled' : 'server') };
  } catch {
    forgetCloudServer();
    return { ok: false, error: 'offline' };
  }
}

/** Sends a gift (the caller makes the giver pay once it is accepted). */
export async function sendGiftOnline(me: GiftIdentity, to: string, gift: GiftContent, paid: number) {
  return post<{ id: string }>('/send', { from: { code: me.code, name: me.name, key: me.key, pid: me.pid }, to, gift, paid });
}

/** The gifts waiting for me (taken out of the mailbox: add them all). */
export async function claimGiftsOnline(me: GiftIdentity): Promise<{ ok: true; value: Gift[] } | { ok: false; error: GiftError }> {
  const r = await post<{ gifts: Gift[] }>('/claim', { code: me.code, key: me.key, pid: me.pid });
  if (r.ok === false) return { ok: false, error: r.error };
  return { ok: true, value: Array.isArray(r.value.gifts) ? r.value.gifts : [] };
}
