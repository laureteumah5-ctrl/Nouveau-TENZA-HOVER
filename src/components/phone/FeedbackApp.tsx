// « Commentaires » (phone app): the player tells the TENZA team what they
// think (idea, bug, compliment…); the administrators read it on their page
// and in the « Admin » app. A comment that could not be sent stays typed in.
import React, { useState } from 'react';
import { Bug, Heart, Lightbulb, MessageSquareText, Send, Star } from 'lucide-react';
import { t } from '../../utils/i18n';
import { audioEngine } from '../../utils/audio';
import { APP_VERSION } from '../../version';
import { COMMENT_KINDS, COMMENT_MAX, COMMENT_MIN, type CommentKind } from '../../data/comments';
import { sendComment } from '../../systems/commentClient';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, Screen } from './ui';

const ICONS: Record<CommentKind, React.ReactNode> = {
  idea: <Lightbulb className="w-4 h-4" />, bug: <Bug className="w-4 h-4" />, love: <Heart className="w-4 h-4" />, other: <MessageSquareText className="w-4 h-4" />,
};
/** What is being typed (kept if the app is closed and opened again). */
let draft: { kind: CommentKind; stars: number; text: string } = { kind: 'idea', stars: 0, text: '' };

export const FeedbackApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const [d, setD] = useState(draft);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const edit = (p: Partial<typeof draft>) => {
    draft = { ...d, ...p };
    setD(draft);
    setMsg(null);
  };
  const ready = d.text.trim().length >= COMMENT_MIN;

  const submit = async () => {
    if (pending || !ready) return;
    setPending(true);
    const r = await sendComment({ ...d, text: d.text.trim(), name: gs.currentUserAccount ?? '', version: APP_VERSION, lang });
    setPending(false);
    if ('error' in r) {
      audioEngine.playBuzzer();
      setMsg({ ok: false, text: t(`fb_err_${r.error}`, lang) });
      return;
    }
    audioEngine.playChime();
    draft = { kind: d.kind, stars: 0, text: '' };
    setD(draft);
    setMsg({ ok: true, text: t('fb_sent', lang) });
  };

  return (
    <Screen title={<AppTitle id="feedback" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="feedback-app">
        <Card className="space-y-3">
          <p className="text-[12px] text-white/75">{t('fb_intro', lang)}</p>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={t('fb_kind', lang)}>
            {COMMENT_KINDS.map((k) => (
              <button key={k} role="radio" aria-checked={d.kind === k} onClick={() => edit({ kind: k })} data-testid={`fb-kind-${k}`}
                className={`min-h-10 rounded-xl border px-2 flex items-center justify-center gap-1.5 text-[12px] font-bold ${d.kind === k ? 'bg-cyan-400/20 border-cyan-300 text-cyan-50' : 'bg-white/5 border-white/15 text-white/70'}`}>
                {ICONS[k]}{t(`fb_kind_${k}`, lang)}
              </button>
            ))}
          </div>
          <div>
            <div className="text-[11px] text-white/55 mb-1">{t('fb_stars', lang)}</div>
            <div className="flex">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} onClick={() => edit({ stars: d.stars === n ? 0 : n })} aria-label={`${n} / 5`} aria-pressed={d.stars >= n} data-testid={`fb-star-${n}`} className="p-1.5">
                  <Star className={`w-6 h-6 ${d.stars >= n ? 'text-amber-300 fill-amber-300' : 'text-white/35'}`} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <textarea value={d.text} onChange={(e) => edit({ text: e.target.value })} rows={6} maxLength={COMMENT_MAX}
              placeholder={t('fb_placeholder', lang)} aria-label={t('fb_placeholder', lang)} data-testid="fb-text"
              className="w-full resize-none rounded-xl bg-black/40 border border-white/15 px-3 py-2.5 text-[14px] text-white outline-none focus:border-cyan-300" />
            <div className="text-right text-[10px] text-white/45">{d.text.length} / {COMMENT_MAX}</div>
          </div>
          <Btn variant="primary" className="w-full" disabled={!ready || pending} onClick={() => void submit()} testId="fb-send"><Send className="w-4 h-4" />{t(pending ? 'fb_sending' : 'fb_send', lang)}</Btn>
          {msg && (
            <div role="status" data-testid="fb-msg" className={`rounded-xl px-3 py-2 text-[12px] font-semibold border ${msg.ok ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100' : 'bg-rose-500/15 border-rose-400/50 text-rose-100'}`}>{msg.text}</div>
          )}
          <p className="text-[10.5px] text-white/45">{t('fb_privacy', lang, { name: gs.currentUserAccount || t('guest', lang) })}</p>
        </Card>
      </div>
    </Screen>
  );
};
