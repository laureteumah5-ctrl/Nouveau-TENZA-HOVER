// Multiplayer window › Échanges: offer another player money, a hoverboard or
// an insurance for the time chosen. The giver pays; the gift reaches the other
// player right away when online, else at their next connection (server
// mailbox), with a notification saying who it comes from. Latest exchanges.
import React, { useMemo, useState } from 'react';
import { Banknote, Gift as GiftIcon, Loader2, Shield, Zap } from 'lucide-react';
import type { GameState } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';
import { audioEngine } from '../utils/audio';
import { getHoverboard } from '../data/hoverboards';
import { INSURANCE_PLANS } from '../utils/subscriptions';
import { notify, tr } from '../systems/GameRules';
import {
  GIFT_MONEY_MAX, GIFT_PERIOD_CHOICES, INSURANCE_TIERS, checkGift, describeGift, giftCost, giftableBoards, payForGift,
  type GiftContent, type InsuranceTier,
} from '../systems/Gifts';
import { isFriendCode } from '../multiplayer/protocol';
import { sendGiftOnline } from '../multiplayer/giftClient';
import { mp } from '../multiplayer/service';
import { currencySymbol, fmtMoney, fromCurrency, toCurrency } from '../utils/units';

export interface GiftPerson {
  code: string;
  name: string;
  online: boolean;
}

interface Props {
  lang: string;
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  /** Players around and friends. */
  people: GiftPerson[];
  to: string;
  setTo: (code: string) => void;
}

const money = (v: number) => fmtMoney(v, { cents: Math.round(v) !== v });
/** A number of 30-min periods as time of play. */
export const periodsLabel = (n: number, lang: string) => {
  const min = n * 30;
  const time = min >= 60 ? `${min / 60} h` : `${min} min`;
  return t('gift_of_play', lang as SupportedLanguage, { time });
};

export const GiftPanel: React.FC<Props> = ({ lang, gameState: s, setGameState, people, to, setTo }) => {
  const [kind, setKind] = useState<GiftContent['kind']>('money');
  const [amount, setAmount] = useState(1000);
  const boards = useMemo(() => giftableBoards(), []);
  const [boardId, setBoardId] = useState(boards[0]);
  const [tier, setTier] = useState<InsuranceTier>('basic');
  const [periods, setPeriods] = useState(2);
  const [codeInput, setCodeInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const small = 'sp-tab text-xs py-1 px-2 disabled:opacity-40';
  const input = 'min-w-0 flex-1 rounded-lg bg-[#0e2524] border-2 border-[#8c6b3b] px-2 py-1.5 text-sm text-[#effdf9] placeholder:text-teal-100/30 outline-none focus:border-teal-300';
  const select = 'rounded-lg bg-[#0e2524] border-2 border-[#8c6b3b] px-2 py-1.5 text-sm text-[#effdf9] outline-none focus:border-teal-300';

  const person = people.find((p) => p.code === to);
  const toName = person?.name || to;
  const content: GiftContent = kind === 'money'
    ? { kind: 'money', amount: Math.max(1, Math.floor(amount) || 0) }
    : kind === 'board' ? { kind: 'board', boardId } : { kind: 'insurance', tier, periods };
  const cost = giftCost(s, content);
  const check = checkGift(s, content);
  const canSend = isFriendCode(to) && to !== mp.getSnapshot().me.code && check === 'ok' && !busy;

  const send = async () => {
    if (!canSend) {
      if (check !== 'ok') setMsg({ ok: false, text: t(`gift_err_${check}`, lang) });
      return;
    }
    setBusy(true);
    setMsg(null);
    const g = content;
    const r = await sendGiftOnline(mp.giftIdentity(), to, g, cost);
    setBusy(false);
    if (r.ok === false) {
      audioEngine.playBuzzer();
      setMsg({ ok: false, text: t(`gift_err_${r.error}`, lang) });
      return;
    }
    // Accepted by the mailbox: the giver pays now
    audioEngine.playPurchaseSuccess();
    setGameState((p) => notify(payForGift(p, g, toName, lang), tr(p, 'n_gift_sent', { name: toName, what: describeGift(g, lang), cost: money(cost) }), 'success'));
    mp.pingGift(to);
    setMsg({ ok: true, text: t('gift_sent', lang, { name: toName }) });
  };

  const pickCode = () => {
    const c = codeInput.trim().toUpperCase();
    if (!isFriendCode(c)) {
      setMsg({ ok: false, text: t('gift_err_code', lang) });
      return;
    }
    setTo(c);
    setMsg(null);
  };

  const tab = (k: GiftContent['kind'], icon: React.ReactNode, label: string) => (
    <button type="button" onClick={() => { setKind(k); setMsg(null); }}
      className={`${small} flex-1 justify-center ${kind === k ? 'ring-2 ring-teal-300 text-white' : ''}`} aria-pressed={kind === k}>
      {icon}{label}
    </button>
  );

  return (
    <div className="space-y-2.5 text-sm">
      <p className="text-xs opacity-80">{t('gift_hint', lang)}</p>
      {/* Who */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs opacity-80">{t('gift_to', lang)}</span>
        <select className={`${select} flex-1 min-w-[10rem]`} value={people.some((p) => p.code === to) ? to : ''} onChange={(e) => { setTo(e.target.value); setMsg(null); }} aria-label={t('gift_to', lang)}>
          <option value="">{t('gift_pick', lang)}</option>
          {people.map((p) => <option key={p.code} value={p.code}>{p.name} · {p.code}{p.online ? '' : ` · ${t('mp_offline', lang)}`}</option>)}
        </select>
      </div>
      <div className="flex gap-2">
        <input className={input} placeholder={t('mp_code_ph', lang)} value={codeInput} maxLength={9}
          onChange={(e) => setCodeInput(e.target.value.toUpperCase())} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') pickCode(); }} aria-label={t('gift_code_ph', lang)} />
        <button className={small} onClick={pickCode} disabled={!codeInput.trim()}>{t('gift_code_use', lang)}</button>
      </div>
      {isFriendCode(to) && <p className="text-xs">{t('gift_for', lang)} <b className="text-white">{toName}</b> <span className="font-mono opacity-70">{to}</span></p>}

      {/* What */}
      <div className="flex gap-1.5">
        {tab('money', <Banknote className="w-3.5 h-3.5" />, t('gift_money', lang))}
        {tab('board', <Zap className="w-3.5 h-3.5" />, t('gift_board', lang))}
        {tab('insurance', <Shield className="w-3.5 h-3.5" />, t('gift_insurance', lang))}
      </div>
      {kind === 'money' && (
        <div className="space-y-1.5">
          <div className="flex gap-2 items-center">
            {/* typed in the currency shown; the game sends dollars */}
            <input type="number" className={input} min={1} max={Math.floor(toCurrency(Math.min(GIFT_MONEY_MAX, Math.floor(s.money))))} step={1} value={Math.round(toCurrency(amount))}
              onChange={(e) => setAmount(fromCurrency(Number(e.target.value)))} onKeyDown={(e) => e.stopPropagation()} aria-label={t('gift_amount', lang)} />
            <span className="opacity-80">{currencySymbol()}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[500, 1000, 5000, 10000, 50000].map((v) => <button key={v} className={small} onClick={() => setAmount(v)}>{fmtMoney(v, { cents: false })}</button>)}
          </div>
        </div>
      )}
      {kind === 'board' && (
        <div className="space-y-1">
          <select className={`${select} w-full`} value={boardId} onChange={(e) => setBoardId(Number(e.target.value))} aria-label={t('gift_board', lang)}>
            {boards.map((id) => <option key={id} value={id}>{getHoverboard(id).name} · {money(giftCost(s, { kind: 'board', boardId: id }))}</option>)}
          </select>
          <p className="text-xs opacity-75">{t('gift_board_note', lang)}</p>
        </div>
      )}
      {kind === 'insurance' && (
        <div className="space-y-1.5">
          <select className={`${select} w-full`} value={tier} onChange={(e) => setTier(e.target.value as InsuranceTier)} aria-label={t('gift_plan', lang)}>
            {INSURANCE_TIERS.map((k) => <option key={k} value={k}>{INSURANCE_PLANS[k].name} · {t('gift_per_period', lang, { price: money(INSURANCE_PLANS[k].totalCostTtc) })}</option>)}
          </select>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('gift_duration', lang)}>
            {GIFT_PERIOD_CHOICES.map((n) => (
              <button key={n} className={`${small} ${periods === n ? 'ring-2 ring-teal-300 text-white' : ''}`} onClick={() => setPeriods(n)} aria-pressed={periods === n}>{periodsLabel(n, lang)}</button>
            ))}
          </div>
          <p className="text-xs opacity-75">{t('gift_ins_note', lang)}</p>
        </div>
      )}

      {/* Price and send */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#8c6b3b]/40">
        <span className="text-xs">{t('gift_you_pay', lang)} <b className="text-white text-sm">{money(cost)}</b> · {t('gift_balance', lang)} {money(s.money)}</span>
        <button className="sp-tab text-sm py-1.5 px-3 disabled:opacity-40 flex items-center gap-1.5" onClick={send} disabled={!canSend}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GiftIcon className="w-4 h-4" />}
          {busy ? t('gift_sending', lang) : isFriendCode(to) ? t('gift_send', lang, { name: toName }) : t('gift_pick', lang)}
        </button>
      </div>
      {check !== 'ok' && check !== 'invalid' && <p className="text-xs text-amber-200">{t(`gift_err_${check}`, lang)}</p>}
      {msg && <p className={`text-xs ${msg.ok ? 'text-teal-200' : 'text-rose-300'}`} role="status">{msg.text}</p>}

      {/* Latest exchanges */}
      {(s.giftLog?.length ?? 0) > 0 && (
        <div className="pt-1">
          <div className="text-xs opacity-80 mb-1">{t('gift_log', lang)}</div>
          <ul className="space-y-0.5 max-h-32 overflow-y-auto pr-1 text-xs">
            {s.giftLog!.slice(0, 12).map((e) => (
              <li key={`${e.at}-${e.who}-${e.what}`} className="flex gap-1.5">
                <span>{e.dir === 'in' ? '🎁' : '📤'}</span>
                <span className="flex-1 min-w-0">
                  {t(e.dir === 'in' ? 'gift_log_in' : 'gift_log_out', lang, { name: e.who })} : <b className="text-white">{e.what}</b>
                  <span className="opacity-60"> · {new Date(e.at).toLocaleDateString()}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
