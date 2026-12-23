// Pack Supporter, côté jeu. Le serveur confirme le pack du compte en ligne
// (server/supporter.ts) ; ici, les règles : ce que le pack débloque (la planche
// TENZA ÉCLAT, rapide ; et le cosmétique : skin néon, traînée lumineuse,
// visière, badge), le crédit de personnalisation (10 000 $, une seule fois) et
// ce qui se passe quand le pack est retiré (remboursement).
import type { GameState, HoverboardCustomization, SupporterState } from '../types';
import { SUPPORTER_VISOR_ID } from '../data/accessories';
import { STARTER_BOARD_ID, SUPPORTER_BOARD, SUPPORTER_BOARD_ID, getHoverboard } from '../data/hoverboards';
import { DEFAULT_PARTS, getBoardHealth } from '../utils/stats';
import type { SupporterStatus } from '../data/supporter';

/** Le skin néon (motif de planche) et la traînée lumineuse (propulseurs) du pack. */
export const SUPPORTER_PATTERN = { key: 'pattern_supporter_neon', id: 'supporter_neon', title: 'Néon Supporter', price: 0 } as const;
export const SUPPORTER_GLOW = { key: 'thruster_supporter_trail', id: 'supporter_trail', title: 'Traînée Supporter', price: 0 } as const;
/** Les clés de personnalisation que seul le pack débloque. */
export const SUPPORTER_KEYS: readonly string[] = [SUPPORTER_PATTERN.key, SUPPORTER_GLOW.key];

const round2 = (v: number) => Math.round(v * 100) / 100;

export const isSupporter = (s: GameState): boolean => s.supporter?.active === true;

/** Le badge « SUPPORTER » est-il affiché (pack actif et badge pas masqué) ? */
export const showsSupporterBadge = (s: GameState): boolean => isSupporter(s) && s.supporter?.hideBadge !== true;

/** Affiche ou masque le badge (comme équiper ou retirer un objet du pack). */
export function setSupporterBadge(s: GameState, show: boolean): GameState {
  if (!isSupporter(s) || showsSupporterBadge(s) === show) return s;
  const { hideBadge: _old, ...rest } = s.supporter as SupporterState;
  return { ...s, supporter: show ? rest : { ...rest, hideBadge: true } };
}

/** Le crédit de personnalisation qui reste (0 sans pack actif). */
export const supporterCredit = (s: GameState): number => (isSupporter(s) ? Math.max(0, s.supporter?.credit ?? 0) : 0);

/** Ce que le joueur peut dépenser en personnalisation : son argent et le crédit. */
export const customizationBudget = (s: GameState): number => round2(s.money + supporterCredit(s));

/**
 * Paie `price` (personnalisation) : le crédit d'abord, puis l'argent.
 * `fromMoney` : la part payée en argent (seule elle compte dans la valeur de
 * revente de la planche). null si le joueur n'a pas assez.
 */
export function payCustomization(s: GameState, price: number): { state: GameState; fromMoney: number } | null {
  const credit = supporterCredit(s);
  const fromCredit = Math.min(credit, price);
  const fromMoney = round2(price - fromCredit);
  if (s.money < fromMoney) return null;
  const next: GameState = { ...s, money: round2(s.money - fromMoney) };
  if (fromCredit > 0 && s.supporter) next.supporter = { ...s.supporter, credit: round2(credit - fromCredit) };
  return { state: next, fromMoney };
}

/** L'apparence d'origine de la planche TENZA ÉCLAT : son propre plateau (le motif néon reste au choix) et la traînée (modifiable ensuite, comme les autres). */
export const SUPPORTER_BOARD_LOOK: HoverboardCustomization = {
  customLedColor: null, decalPattern: 'standard', thrusterGlow: SUPPORTER_GLOW.id, headlightLevel: 5, headlightColor: '#ffffff',
};

/** La planche du pack ajoutée au garage : neuve et chargée la première fois, telle quelle si elle revient. */
function giveSupporterBoard(s: GameState): GameState {
  const id = SUPPORTER_BOARD_ID;
  if (s.ownedHoverboardIds.includes(id)) return s;
  return {
    ...s,
    ownedHoverboardIds: [...s.ownedHoverboardIds, id],
    hoverboardConditions: { ...(s.hoverboardConditions || {}), [id]: s.hoverboardConditions?.[id] ?? { ...DEFAULT_PARTS } },
    hoverboardHealths: { ...(s.hoverboardHealths || {}), [id]: s.hoverboardHealths?.[id] ?? 100 },
    hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [id]: s.hoverboardBatteries?.[id] ?? SUPPORTER_BOARD.autonomyKm },
    autopilotModules: { ...(s.autopilotModules || {}), [id]: 'pro' },
    boardCustomizations: { ...(s.boardCustomizations || {}), [id]: { ...SUPPORTER_BOARD_LOOK } },
  };
}

/** La planche du pack enlevée du garage ; si le joueur l'avait, il se retrouve à pied avec la planche de départ. */
function takeSupporterBoard(s: GameState): GameState {
  const id = SUPPORTER_BOARD_ID;
  if (!s.ownedHoverboardIds.includes(id)) return s;
  const next: GameState = { ...s, ownedHoverboardIds: s.ownedHoverboardIds.filter((b) => b !== id) };
  if (s.boardsOut?.some((b) => b.id === id)) next.boardsOut = s.boardsOut.filter((b) => b.id !== id);
  if (s.equippedHoverboardId !== id) return next;
  const back = STARTER_BOARD_ID;
  const parts = s.hoverboardConditions?.[back] ?? { ...DEFAULT_PARTS };
  const full = getHoverboard(back).autonomyKm;
  const km = s.hoverboardBatteries?.[back] ?? full;
  return {
    ...next,
    equippedHoverboardId: back,
    customization: s.boardCustomizations?.[back] ?? { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard', headlightLevel: 1, headlightColor: '#ffffff' },
    partsCondition: parts,
    boardHealth: getBoardHealth(parts),
    hoverboardBatteries: { ...(s.hoverboardBatteries || {}), [id]: s.currentBatteryKm, [back]: km },
    currentBatteryKm: km,
    chargingProgress: Math.min(1, km / full),
    isMounted: false,
    isAutopilotOn: false,
    isCruiseControlOn: false,
    isCharging: false,
  };
}

/** Une personnalisation est-elle retirée faute de pack (skin néon, traînée) ? */
function stripSupporterLook(c: HoverboardCustomization | undefined): HoverboardCustomization | undefined {
  if (!c || (c.decalPattern !== SUPPORTER_PATTERN.id && c.thrusterGlow !== SUPPORTER_GLOW.id)) return c;
  return {
    ...c,
    decalPattern: c.decalPattern === SUPPORTER_PATTERN.id ? 'standard' : c.decalPattern,
    thrusterGlow: c.thrusterGlow === SUPPORTER_GLOW.id ? 'standard' : c.thrusterGlow,
  };
}

/**
 * Retire tout ce que le pack donnait (pack retiré ou sauvegarde sans pack) :
 * sa planche, la visière, le skin et la traînée sur toutes les planches, et le
 * crédit. Le reste de la progression ne change pas.
 */
export function removeSupporterItems(before: GameState): GameState {
  const s = takeSupporterBoard(before);
  let changed = false;
  const owned = s.ownedAccessoryIds.filter((id) => id !== SUPPORTER_VISOR_ID);
  const equipped = (s.equippedAccessoryIds || []).filter((id) => id !== SUPPORTER_VISOR_ID);
  if (owned.length !== s.ownedAccessoryIds.length || equipped.length !== (s.equippedAccessoryIds || []).length) changed = true;
  const customization = stripSupporterLook(s.customization);
  if (customization !== s.customization) changed = true;
  let boards = s.boardCustomizations;
  if (boards) {
    for (const [k, c] of Object.entries(boards)) {
      const clean = stripSupporterLook(c);
      if (clean !== c) {
        boards = { ...boards, [k]: clean as HoverboardCustomization };
        changed = true;
      }
    }
  }
  if (!changed) return s;
  return { ...s, ownedAccessoryIds: owned, equippedAccessoryIds: equipped, customization: customization as GameState['customization'], boardCustomizations: boards };
}

/**
 * Applique ce que le serveur dit du pack. Activé : la planche TENZA ÉCLAT
 * et la visière sont ajoutées (à équiper ou non), le skin et la traînée se débloquent. Retiré : tout ce
 * que le pack donnait est enlevé et le crédit passe à 0. Sans changement,
 * le même état est rendu (rien à sauvegarder).
 */
export function applySupporterStatus(s: GameState, st: Pick<SupporterStatus, 'active' | 'since'>): GameState {
  if (!st.active) {
    if (!s.supporter) return s;
    const cleared = removeSupporterItems(s);
    return { ...cleared, supporter: { active: false, since: s.supporter.since, credit: 0 } };
  }
  const was = s.supporter;
  const owned = s.ownedAccessoryIds.includes(SUPPORTER_VISOR_ID);
  const since = st.since > 0 ? st.since : was?.since ?? 0;
  if (was?.active && owned && was.since === since && s.ownedHoverboardIds.includes(SUPPORTER_BOARD_ID)) return s;
  const supporter: SupporterState = { active: true, since, credit: was?.active ? Math.max(0, was.credit) : 0 };
  // le choix « badge masqué » reste quand le serveur reconfirme le pack
  if (was?.active && was.hideBadge === true) supporter.hideBadge = true;
  return { ...giveSupporterBoard(s), supporter, ownedAccessoryIds: owned ? s.ownedAccessoryIds : [...s.ownedAccessoryIds, SUPPORTER_VISOR_ID] };
}

/** Ajoute le crédit réclamé au serveur (POST …/supporter/claim), une seule fois par pack. */
export function addSupporterCredit(s: GameState, amount: number): GameState {
  if (!isSupporter(s) || !(amount > 0)) return s;
  return { ...s, supporter: { ...(s.supporter as SupporterState), credit: round2(supporterCredit(s) + amount) } };
}

/** La partie « supporter » d'une sauvegarde (valeurs inconnues ou cassées ignorées). */
export function sanitizeSupporter(v: unknown): SupporterState | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const credit = typeof o.credit === 'number' && Number.isFinite(o.credit) ? Math.min(1e6, Math.max(0, round2(o.credit))) : 0;
  const since = typeof o.since === 'number' && Number.isFinite(o.since) && o.since > 0 ? Math.round(o.since) : 0;
  const active = o.active === true;
  const out: SupporterState = { active, since, credit: active ? credit : 0 };
  if (active && o.hideBadge === true) out.hideBadge = true;
  return out;
}
