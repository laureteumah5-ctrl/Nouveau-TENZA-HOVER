// « Codes » (phone app): the player types a code and gets its reward
// (src/systems/Codes.ts): once per save / account, saved at once.
import React, { useState } from 'react';
import { Check, Gift, Ticket } from 'lucide-react';
import { t } from '../../utils/i18n';
import { notify } from '../../systems/GameRules';
import { redeemCode, type CodeId } from '../../systems/Codes';
import { looksLikeSupporterCode } from '../../data/supporter';
import { redeemSupporterCode } from '../../systems/useSupporter';
import { getHoverboard } from '../../data/hoverboards';
import { fmtMoney } from '../../utils/units';
import { audioEngine } from '../../utils/audio';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, Screen } from './ui';

const CODE_NAMES: Record<CodeId, string> = { NOEL: 'NOËL', 'NEW-YEAR': 'NEW-YEAR' };

export const CodesApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const used = (gs.redeemedCodes ?? []) as CodeId[];

  /** A Supporter Pack code (TENZA-XXXX-XXXX-XXXX): checked by the server, for the online account. */
  const submitSupporter = async () => {
    if (pending) return;
    setPending(true);
    const r = await redeemSupporterCode(gs.currentUserAccount, code, ctx.setGs);
    setPending(false);
    if ('error' in r) {
      audioEngine.playBuzzer();
      setMsg({ ok: false, text: t(`supporter_err_${r.error}`, lang) });
      return;
    }
    audioEngine.playPurchaseSuccess();
    ctx.setGs((p) => notify(p, t('supporter_success', lang), 'success'));
    setMsg({ ok: true, text: t('supporter_success', lang) });
    setCode('');
  };

  const submit = () => {
    if (looksLikeSupporterCode(code)) {
      submitSupporter();
      return;
    }
    const r = redeemCode(gs, code);
    if ('reason' in r) {
      setMsg({ ok: false, text: t(`code_err_${r.reason}`, lang) });
      return;
    }
    const text = r.reward.kind === 'board'
      ? t('code_ok_board', lang, { name: getHoverboard(r.reward.id).name })
      : t('code_ok_money', lang, { amount: fmtMoney(r.reward.amount, { cents: false }) });
    audioEngine.playPurchaseSuccess();
    ctx.setGs(() => notify(r.state, `🎁 ${text}`, 'success'));
    setMsg({ ok: true, text });
    setCode('');
  };

  return (
    <Screen title={<AppTitle id="codes" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="codes-app">
        <Card className="space-y-2">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/55"><Ticket className="w-3.5 h-3.5" />{t('code_title', lang)}</div>
          <p className="text-[12px] text-white/70">{t('code_intro', lang)}</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <input value={code} onChange={(e) => { setCode(e.target.value); setMsg(null); }} placeholder={t('code_placeholder', lang)}
              maxLength={32} autoCapitalize="characters" autoComplete="off" spellCheck={false} data-testid="code-input"
              className="min-w-0 flex-1 rounded-xl bg-black/40 border border-white/15 px-3 text-[15px] font-mono uppercase tracking-wider text-white outline-none focus:border-amber-300" />
            <Btn variant="amber" disabled={!code.trim() || pending} testId="code-submit" onClick={submit}>{t('code_redeem', lang)}</Btn>
          </form>
          {msg && (
            <div className={`rounded-xl px-3 py-2 text-[12px] font-semibold ${msg.ok ? 'bg-emerald-500/15 border border-emerald-400/50 text-emerald-100' : 'bg-rose-500/15 border border-rose-400/50 text-rose-100'}`}
              role="status" data-testid="code-msg">
              {msg.text}
            </div>
          )}
        </Card>
        {used.length > 0 && (
          <Card className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/55"><Gift className="w-3.5 h-3.5" />{t('code_used', lang)}</div>
            {used.map((c) => (
              <div key={c} className="flex items-center gap-2 text-[13px] text-white/85"><Check className="w-4 h-4 text-emerald-300" /><span className="font-mono">{CODE_NAMES[c] ?? c}</span></div>
            ))}
          </Card>
        )}
      </div>
    </Screen>
  );
};
