// Pack Supporter TENZA : ce que le jeu et le serveur partagent.
// Le pack donne une planche exclusive et rapide (TENZA ÉCLAT, voir
// data/hoverboards.ts) et des objets cosmétiques (sans effet sur la conduite),
// payé une seule fois (4,99 $ CAD) et activé par un code à usage unique
// lié au compte en ligne du joueur.

/** Prix affiché (le paiement se fait hors du jeu, par le lien de paiement). */
export const SUPPORTER_PRICE_LABEL = '4,99 $ CAD';

/** Crédit unique de personnalisation remis avec le pack (pas de l'argent : il ne paie que la personnalisation). */
export const SUPPORTER_BONUS = 10_000;

/** Les objets du pack (identifiants stables, gardés dans les sauvegardes). */
export const SUPPORTER_ITEMS = ['supporter_board', 'supporter_skin_neon', 'supporter_visor', 'supporter_light_trail', 'supporter_badge'] as const;
export type SupporterItem = (typeof SUPPORTER_ITEMS)[number];

// ---------------------------------------------------------------------------
// Codes : TENZA-XXXX-XXXX-XXXX
// ---------------------------------------------------------------------------
// Alphabet de Crockford (base 32 sans I, L, O ni U : pas de confusion entre
// 0 et O, 1 et I ou L). 12 caractères = 60 bits de hasard par code.
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_GROUPS = 3;
export const CODE_GROUP_LEN = 4;

/** Le format exact d'un code (déjà normalisé). */
export const SUPPORTER_CODE_RE = /^TENZA-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/**
 * Le code tel que le joueur l'a tapé, remis au format exact (majuscules,
 * tirets, O → 0, I et L → 1), ou null s'il ne peut pas être un code Supporter.
 */
export function normalizeSupporterCode(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 60) return null;
  let s = raw.toUpperCase().replace(/[\s\-_.]/g, '');
  if (!s.startsWith('TENZA')) return null;
  s = s.slice(5).replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== CODE_GROUPS * CODE_GROUP_LEN) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  const out = `TENZA-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
  return SUPPORTER_CODE_RE.test(out) ? out : null;
}

/** Ce qui ressemble à un code Supporter (même mal tapé) : il part au serveur, pas aux codes du jeu. */
export const looksLikeSupporterCode = (raw: string) => /^\s*TENZA[\s\-_.]*[0-9A-Z]/i.test(raw);

/** Les réponses du serveur à une activation. */
export type SupporterError = 'invalid' | 'used' | 'expired' | 'already' | 'busy' | 'offline' | 'disabled' | 'login';

/** L'état du pack d'un compte, tel que le serveur le donne. */
export interface SupporterStatus {
  active: boolean;
  /** Date d'activation (ms), 0 sans pack. */
  since: number;
  /** Retiré (remboursement, contestation) : les objets se reverrouillent. */
  revoked: boolean;
  /** Crédit de personnalisation pas encore remis au jeu. */
  credit: number;
}
