// Sends a player's comment to the game's server (server/comments.ts).
import { cloudServer, forgetCloudServer } from './CloudAccounts';
import type { CommentDraft } from '../data/comments';

export type CommentError = 'offline' | 'disabled' | 'busy' | 'invalid' | 'server';

export async function sendComment(c: CommentDraft): Promise<{ ok: true } | { ok: false; error: CommentError }> {
  const base = await cloudServer();
  if (base === null) return { ok: false, error: 'offline' };
  try {
    const r = await fetch(`${base}/api/comments`, {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: CommentError };
    if (r.ok) return { ok: true };
    return { ok: false, error: j.error ?? 'server' };
  } catch {
    forgetCloudServer();
    return { ok: false, error: 'offline' };
  }
}
