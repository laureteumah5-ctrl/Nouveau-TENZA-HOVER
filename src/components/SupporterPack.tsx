// Pack Supporter TENZA : la carte de la boutique (aperçu, contenu exact, prix,
// achat par le lien de paiement configuré sur le serveur) et l'écran
// « J'ai déjà un code ». La planche exclusive y tourne en 3D.
// Le prix réel s'affiche tel quel (pas converti dans la devise du jeu).
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BadgeCheck, Check, Coins, ExternalLink, KeyRound, LogIn, Rotate3d, Sparkles, Ticket, Zap } from 'lucide-react';
import type { GameState } from '../types';
import { SUPPORTER_PRICE_LABEL, type SupporterError } from '../data/supporter';
import { cloudSupporterConfig, getLink, type SupporterConfig } from '../systems/CloudAccounts';
import { SUPPORTER_BOARD_LOOK, isSupporter, setSupporterBadge, showsSupporterBadge, supporterCredit } from '../systems/Supporter';
import { redeemSupporterCode } from '../systems/useSupporter';
import { notify, switchHoverboard } from '../systems/GameRules';
import { applyShop } from '../systems/shopApply';
import { SUPPORTER_BOARD, SUPPORTER_BOARD_ID } from '../data/hoverboards';
import { audioEngine } from '../utils/audio';
import { fmtDist, fmtMoney, fmtSpeed } from '../utils/units';
import { t, type SupportedLanguage } from '../utils/i18n';
import { SupporterBadge } from './SupporterBadge';
import { ECLAT_IMAGE } from './HoverboardVisualCard';

const BoardViewer = React.lazy(() => import('./phone/tenza/BoardViewer'));

const PREVIEW = new URL('../assets/supporter/pack-apercu.webp', import.meta.url).href;
export const SUPPORTER_THUMBS = {
  skin: new URL('../assets/supporter/skin.webp', import.meta.url).href,
  visor: new URL('../assets/supporter/visiere.webp', import.meta.url).href,
  trail: new URL('../assets/supporter/trainee.webp', import.meta.url).href,
};

/** Après un essai raté, on attend un peu avant le suivant (le serveur limite aussi). */
const RETRY_MS = 2500;

/** Afficher ou masquer le badge (grand bouton, facile au doigt et à la manette). */
export const SupporterBadgeToggle: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
}> = ({ gameState: s, setGameState }) => {
  if (!isSupporter(s)) return null;
  const lang = (s.language || 'fr') as SupportedLanguage;
  const on = showsSupporterBadge(s);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => { audioEngine.playPhoneNotif('pop', 0.4); setGameState((p) => setSupporterBadge(p, !showsSupporterBadge(p))); }}
      className="w-full min-h-12 flex items-center justify-between gap-3 rounded-xl border border-cyan-300/30 bg-black/30 px-3 py-2 text-left hover:bg-black/40"
      data-testid="supporter-badge-toggle"
    >
      <span className="flex items-center gap-2 min-w-0 text-[12.5px] font-bold text-white">
        <BadgeCheck className={`w-4 h-4 shrink-0 ${on ? 'text-cyan-300' : 'text-white/40'}`} />
        <span className="min-w-0">{t('supporter_badge_label', lang)}</span>
      </span>
      <span className="flex items-center gap-2 shrink-0">
        <span className={`text-[11px] font-black ${on ? 'text-emerald-300' : 'text-white/50'}`}>{t(on ? 'supporter_badge_shown' : 'supporter_badge_hidden', lang)}</span>
        <span className={`relative w-11 h-6 rounded-full transition-colors ${on ? 'bg-gradient-to-r from-cyan-400 to-emerald-400' : 'bg-white/15'}`} aria-hidden>
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
        </span>
      </span>
    </button>
  );
};

export const SupporterPackPanel: React.FC<{
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onLogin?: () => void;
  initialView?: 'card' | 'code';
}> = ({ gameState: s, setGameState, onLogin, initialView = 'card' }) => {
  const lang = (s.language || 'fr') as SupportedLanguage;
  const [view, setView] = useState<'card' | 'code'>(initialView);
  const [config, setConfig] = useState<SupporterConfig | null | 'loading'>('loading');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const waitUntil = useRef(0);
  const active = isSupporter(s);
  // La planche en 3D (l'image seule en qualité « mobile ») : telle que le joueur l'a habillée, sinon son look d'origine
  const spin = s.performanceMode !== 'mobile';
  const lowPerf = s.performanceMode === 'light' || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const mine = s.boardCustomizations?.[SUPPORTER_BOARD_ID];
  const look = useMemo(() => mine ?? SUPPORTER_BOARD_LOOK, [mine]);
  const user = s.currentUserAccount ?? null;
  const linked = Boolean(user && getLink(user));

  useEffect(() => {
    let alive = true;
    cloudSupporterConfig().then((c) => alive && setConfig(c));
    return () => {
      alive = false;
    };
  }, []);

  const price = config && config !== 'loading' && config.price ? config.price : SUPPORTER_PRICE_LABEL;
  const payUrl = config && config !== 'loading' ? config.paymentUrl : '';

  const buy = () => {
    if (!payUrl) return;
    audioEngine.playChime();
    window.open(payUrl, '_blank', 'noopener,noreferrer');
  };

  const submit = async () => {
    if (pending || !code.trim()) return;
    if (Date.now() < waitUntil.current) {
      setMsg({ ok: false, text: t('supporter_err_busy', lang) });
      return;
    }
    setPending(true);
    setMsg(null);
    const r = await redeemSupporterCode(user, code, setGameState);
    setPending(false);
    if (!('error' in r)) {
      audioEngine.playPurchaseSuccess();
      setGameState((p) => notify(p, t('supporter_success', lang), 'success'));
      setMsg({ ok: true, text: t('supporter_success', lang) });
      setCode('');
      return;
    }
    const e: SupporterError = r.error;
    if (e !== 'already' && e !== 'login') waitUntil.current = Date.now() + RETRY_MS;
    audioEngine.playBuzzer();
    setMsg({ ok: false, text: t(`supporter_err_${e}`, lang) });
  };

  const boardStats = { v: fmtSpeed(SUPPORTER_BOARD.maxSpeedKmh), a: fmtDist(SUPPORTER_BOARD.autonomyKm, 0) };
  const riding = s.equippedHoverboardId === SUPPORTER_BOARD_ID;
  const items: { img?: string; icon?: React.ReactNode; title: string; desc: string }[] = [
    { img: ECLAT_IMAGE, title: t('supporter_item_board', lang), desc: t('supporter_item_board_desc', lang, boardStats) },
    { img: SUPPORTER_THUMBS.skin, title: t('supporter_item_skin', lang), desc: `${t('supporter_item_skin_desc', lang)} ${t('supporter_skin_note', lang)}` },
    { img: SUPPORTER_THUMBS.visor, title: t('supporter_item_visor', lang), desc: t('supporter_item_visor_desc', lang) },
    { img: SUPPORTER_THUMBS.trail, title: t('supporter_item_trail', lang), desc: t('supporter_item_trail_desc', lang) },
    { icon: <BadgeCheck className="w-7 h-7 text-cyan-300" />, title: t('supporter_item_badge', lang), desc: t('supporter_item_badge_desc', lang) },
    { icon: <Coins className="w-6 h-6 text-amber-300" />, title: t('supporter_item_credit', lang), desc: t('supporter_item_credit_desc', lang) },
  ];

  if (view === 'code') {
    return (
      <div className="max-w-xl mx-auto space-y-3" data-testid="supporter-code">
        <button onClick={() => { setView('card'); setMsg(null); }} className="min-h-11 px-3 rounded-xl bg-white/5 border border-white/15 text-sm text-white/85 flex items-center gap-1.5">
          <ArrowLeft className="w-4 h-4" />{t('supporter_back', lang)}
        </button>
        <div className="rounded-2xl border border-cyan-400/40 bg-cyan-500/[0.06] p-4 space-y-3">
          <h3 className="text-base font-black text-white flex items-center gap-2"><Ticket className="w-5 h-5 text-cyan-300" />{t('supporter_code_title', lang)}</h3>
          <p className="text-[13px] text-white/70">{t('supporter_code_hint', lang)}</p>
          {active ? (
            <div className="rounded-xl px-3 py-2 text-[13px] font-semibold bg-emerald-500/15 border border-emerald-400/50 text-emerald-100">{t('supporter_err_already', lang)}</div>
          ) : !linked ? (
            <div className="space-y-2">
              <div className="rounded-xl px-3 py-2 text-[13px] bg-amber-500/10 border border-amber-400/40 text-amber-100" data-testid="supporter-login-needed">{t('supporter_err_login', lang)}</div>
              {onLogin && (
                <button onClick={onLogin} className="w-full min-h-12 rounded-xl bg-cyan-400 text-black text-sm font-black flex items-center justify-center gap-2">
                  <LogIn className="w-4 h-4" />{t('supporter_login', lang)}
                </button>
              )}
            </div>
          ) : (
            <form className="flex flex-col sm:flex-row gap-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <input value={code} onChange={(e) => { setCode(e.target.value); setMsg(null); }} placeholder="TENZA-XXXX-XXXX-XXXX"
                maxLength={30} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} inputMode="text" aria-label={t('supporter_code_title', lang)} data-testid="supporter-code-input"
                className="min-w-0 flex-1 min-h-12 rounded-xl bg-black/40 border border-white/15 px-3 text-[16px] font-mono uppercase tracking-wider text-white outline-none focus:border-cyan-300" />
              <button type="submit" disabled={pending || !code.trim()} data-testid="supporter-code-submit"
                className="min-h-12 px-5 rounded-xl bg-cyan-400 disabled:bg-white/10 disabled:text-white/40 text-black text-sm font-black flex items-center justify-center gap-2">
                <KeyRound className="w-4 h-4" />{pending ? t('supporter_activating', lang) : t('supporter_activate', lang)}
              </button>
            </form>
          )}
          {msg && (
            <div role="status" data-testid="supporter-code-msg"
              className={`rounded-xl px-3 py-2 text-[13px] font-semibold ${msg.ok ? 'bg-emerald-500/15 border border-emerald-400/50 text-emerald-100' : 'bg-rose-500/15 border border-rose-400/50 text-rose-100'}`}>
              {msg.text}
            </div>
          )}
          {msg?.ok && <p className="text-[12px] text-white/60">{t('supporter_equip_hint', lang)}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-4" data-testid="supporter-card">
      <div className="space-y-3">
        <div className="relative w-full aspect-[16/10] rounded-2xl border border-emerald-400/40 overflow-hidden bg-[radial-gradient(circle_at_50%_60%,#0b3a4a,#05070c_70%)]" data-testid="supporter-3d">
          {spin ? (
            <Suspense fallback={null}>
              <BoardViewer boardId={SUPPORTER_BOARD_ID} custom={look} powered headlights={false} active lowPerf={lowPerf} poster={ECLAT_IMAGE} inPage className="absolute inset-0" />
            </Suspense>
          ) : (
            <img src={ECLAT_IMAGE} alt={SUPPORTER_BOARD.name} loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
          )}
          <div className="absolute left-3 top-2.5 pointer-events-none">
            <div className="text-sm font-black text-white">{SUPPORTER_BOARD.name}</div>
            <div className="text-[12px] font-mono text-emerald-200">{boardStats.v} · {boardStats.a}</div>
          </div>
          {spin && <div className="absolute right-3 bottom-2 pointer-events-none text-[10.5px] text-white/55 flex items-center gap-1"><Rotate3d className="w-3.5 h-3.5" />{t('supporter_spin', lang)}</div>}
        </div>
        <img src={PREVIEW} alt={t('supporter_title', lang)} width={900} height={600} loading="lazy" decoding="async"
          className="w-full aspect-[3/2] object-cover rounded-2xl border border-cyan-400/30 bg-black" />
        <p className="text-[12px] text-white/55">{t('supporter_skin_note', lang)}</p>
      </div>
      <div className="space-y-3">
        <div>
          <h3 className="text-xl font-black text-white flex items-center gap-2"><Sparkles className="w-5 h-5 text-cyan-300" />{t('supporter_title', lang)}</h3>
          <p className="text-[13px] text-white/65">{t('supporter_tagline', lang)}</p>
        </div>
        {active && (
          <div className="rounded-2xl border border-emerald-400/50 bg-emerald-500/10 p-3 space-y-1" data-testid="supporter-active">
            <div className="flex items-center gap-2 text-emerald-100 font-black text-sm"><Check className="w-4 h-4" />{t('supporter_active', lang)} <SupporterBadge /></div>
            {(s.supporter?.since ?? 0) > 0 && <div className="text-[12px] text-white/60">{t('supporter_active_since', lang, { d: new Date(s.supporter?.since ?? 0).toLocaleDateString(lang) })}</div>}
            <div className="text-[12px] text-amber-200">{t('supporter_credit', lang, { v: fmtMoney(supporterCredit(s), { cents: false }) })}</div>
            <p className="text-[12px] text-white/60">{t('supporter_equip_hint', lang)}</p>
            <button type="button" disabled={riding} data-testid="supporter-ride"
              onClick={() => setGameState((p) => {
                const r = applyShop(p, switchHoverboard(p, SUPPORTER_BOARD_ID));
                return r.equippedHoverboardId === SUPPORTER_BOARD_ID ? notify(r, t('supporter_board_ready', lang), 'success') : r;
              })}
              className="w-full min-h-12 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 disabled:from-white/10 disabled:to-white/10 disabled:text-white/60 text-black text-sm font-black flex items-center justify-center gap-2">
              <Zap className="w-4 h-4" />{t(riding ? 'supporter_board_on' : 'supporter_board_ride', lang)}
            </button>
            <SupporterBadgeToggle gameState={s} setGameState={setGameState} />
          </div>
        )}
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-white/50">{t('supporter_contents', lang)}</div>
          {items.map((it) => (
            <div key={it.title} className="flex items-center gap-3">
              <div className="w-16 h-11 shrink-0 rounded-lg overflow-hidden bg-black/50 border border-white/10 flex items-center justify-center">
                {it.img ? <img src={it.img} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" /> : it.icon}
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-bold text-white">{it.title}</div>
                <div className="text-[11.5px] text-white/55 leading-snug">{it.desc}</div>
              </div>
            </div>
          ))}
        </div>
        {!active && (
          <>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-2xl font-black text-white font-mono" data-testid="supporter-price">{price}</span>
              <span className="text-[13px] text-white/60">— {t('supporter_once', lang)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-[12.5px] text-emerald-200"><Zap className="w-4 h-4 shrink-0" />{t('supporter_power', lang, boardStats)}</div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button onClick={buy} disabled={!payUrl} data-testid="supporter-buy"
                className="flex-1 min-h-12 px-4 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 disabled:from-white/10 disabled:to-white/10 disabled:text-white/45 text-black text-sm font-black flex items-center justify-center gap-2">
                {payUrl ? <><ExternalLink className="w-4 h-4" />{t('supporter_buy', lang)}</> : config === 'loading' ? '…' : t('supporter_soon', lang)}
              </button>
              <button onClick={() => setView('code')} data-testid="supporter-have-code"
                className="flex-1 min-h-12 px-4 rounded-xl bg-white/10 border border-white/20 text-white text-sm font-black flex items-center justify-center gap-2">
                <Ticket className="w-4 h-4" />{t('supporter_have_code', lang)}
              </button>
            </div>
            <p className="text-[11.5px] text-white/50">{t('supporter_buy_hint', lang)}</p>
          </>
        )}
        {active && <p className="text-[12.5px] text-cyan-100">{t('supporter_thanks', lang)}</p>}
        <details className="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
          <summary className="cursor-pointer min-h-8 flex items-center text-[12px] font-bold text-white/70">{t('supporter_refund_title', lang)}</summary>
          <p className="text-[12px] text-white/55 mt-1" data-testid="supporter-refund">{t('supporter_refund', lang)}</p>
        </details>
      </div>
    </div>
  );
};
