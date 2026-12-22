// Players' comments (the phone's « Commentaires » app → the administrators'
// page): what one is made of, shared by the game and the server.
export const COMMENT_KINDS = ['idea', 'bug', 'love', 'other'] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];
export const COMMENT_MIN = 3;
export const COMMENT_MAX = 1000;

export interface CommentDraft {
  kind: CommentKind;
  /** 1 … 5 stars, 0: none given. */
  stars: number;
  text: string;
  /** The name the game shows for the player ('' for a guest): not checked by the server. */
  name: string;
  version: string;
  lang: string;
}
export interface PlayerComment extends CommentDraft {
  id: string;
  at: number;
  /** Handled by an administrator. */
  done: boolean;
}

/* eslint-disable no-control-regex */
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');

/** A comment as received, tidied up; null when there is nothing to keep. */
export function cleanComment(b: unknown): CommentDraft | null {
  const o = (b ?? {}) as Record<string, unknown>;
  const text = clean(o.text, COMMENT_MAX).replace(/\n{3,}/g, '\n\n');
  if (text.length < COMMENT_MIN) return null;
  const stars = Math.round(Number(o.stars));
  return {
    text,
    kind: (COMMENT_KINDS as readonly unknown[]).includes(o.kind) ? (o.kind as CommentKind) : 'other',
    stars: stars >= 1 && stars <= 5 ? stars : 0,
    name: clean(o.name, 32).replace(/\n/g, ' '),
    version: clean(o.version, 16).replace(/\n/g, ' '),
    lang: ['fr', 'en', 'es'].includes(o.lang as string) ? (o.lang as string) : '',
  };
}
