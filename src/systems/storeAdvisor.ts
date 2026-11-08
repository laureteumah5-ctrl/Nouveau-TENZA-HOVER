// What the TENZA Stores' advisor answers (data/npcs STORE_ADVISOR): the board
// to take with the player's money (and the next one worth saving for), the
// rarities, the insurance. Local answers, no online AI.
import type { GameState } from '../types';
import { HOVERBOARD_MODELS } from '../data/hoverboards';
import { getEffectiveStats } from '../utils/stats';
import { fmtDist, fmtMoney, fmtSpeed } from '../utils/units';
import { t, type SupportedLanguage } from '../utils/i18n';
import { priceTtc, tr } from './GameRules';

export function advisorAnswer(i: number, s: GameState): string {
  const lang = (s.language || 'fr') as SupportedLanguage;
  tr(s, 'adv_q1'); // (units and currency of the player)
  if (i === 1) return t('adv_a2', lang);
  if (i === 2) return t('adv_a3', lang);
  const offers = HOVERBOARD_MODELS.filter((b) => !s.ownedHoverboardIds.includes(b.id))
    .map((b) => ({ b, price: priceTtc(s, 'hoverboard', b.price, b.id) }))
    .sort((a, b) => a.price - b.price);
  if (!offers.length) return t('adv_a1_none', lang);
  const best = [...offers].reverse().find((o) => o.price <= s.money);
  const next = offers.find((o) => o.price > s.money);
  const parts: string[] = [];
  if (best) {
    const st = getEffectiveStats({ ...s, equippedHoverboardId: best.b.id });
    parts.push(t('adv_a1', lang, {
      money: fmtMoney(s.money, { cents: false }), best: best.b.name, price: fmtMoney(best.price, { cents: false }),
      speed: fmtSpeed(st.totalMaxSpeed), range: st.totalMaxAutonomy >= 9999 ? '∞' : fmtDist(st.totalMaxAutonomy),
    }));
  }
  if (next) parts.push(t('adv_a1_next', lang, { price: fmtMoney(next.price, { cents: false }), next: next.b.name }));
  return parts.join(' ') || t('adv_a1_none', lang);
}
