// TENZA app › Me › My identity card: the card, whether one still looks like its photo, a new one.
import React from 'react';
import { RENEW_PRICE, looksLikeCard, renewPhoto } from '../../../systems/IdentityCard';
import { notify, tr } from '../../../systems/GameRules';
import { audioEngine } from '../../../utils/audio';
import { fmtMoney } from '../../../utils/units';
import { t } from '../../../utils/i18n';
import { IdCardView } from '../../IdPhoto';
import { usePhoneCtx } from '../PhoneContext';
import { Btn } from '../ui';

export const IdCardScreen: React.FC = () => {
  const { gs, setGs, lang } = usePhoneCtx();
  if (!gs.idCard) return null;
  const same = looksLikeCard(gs), wanted = Boolean(gs.wanted), price = fmtMoney(RENEW_PRICE);
  const renew = () => {
    const ok = renewPhoto(gs).ok;
    if (ok) audioEngine.playCashRegister();
    else audioEngine.playBuzzer();
    setGs((p) => {
      const r = renewPhoto(p);
      return r.ok ? notify(r.state, tr(p, 'n_id_renewed', { price }), 'success') : notify(p, tr(p, 'reason' in r && r.reason === 'wanted' ? 'id_wanted' : 'n_id_funds', { price }), 'warning');
    });
  };
  return (
    <div className="absolute inset-0 overflow-y-auto tz-phone-scroll p-3 space-y-3" data-testid="tz-idcard">
      <div className="text-[15px] font-black text-white">{t('id_link', lang)}</div>
      <div className="max-w-sm mx-auto"><IdCardView card={gs.idCard} name={gs.currentUserAccount} lang={lang} /></div>
      <p className={`text-[12.5px] leading-snug ${same ? 'text-emerald-200' : 'text-amber-200'}`} data-testid="id-same" data-same={same}>{t(same ? 'id_same' : 'id_other', lang)}</p>
      <Btn className="w-full" disabled={wanted} onClick={renew} testId="id-renew">{t('id_renew', lang, { price })}</Btn>
      {wanted && <p className="text-[12px] leading-snug text-rose-200" data-testid="id-wanted">{t('id_wanted', lang)}</p>}
      <p className="text-[11px] leading-snug text-white/60">{t('id_why', lang)}</p>
    </div>
  );
};
