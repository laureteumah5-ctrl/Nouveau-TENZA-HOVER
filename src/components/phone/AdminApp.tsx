// « Admin » (phone app, administrator accounts only — src/systems/admins.ts):
// the online accounts, money given to one (picked up by its game, once), an
// account taken out; the players' comments. The server checks the account's own token again.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Coins, RefreshCw, RotateCcw, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { t } from '../../utils/i18n';
import { notify } from '../../systems/GameRules';
import { adminAccounts, adminCommentDelete, adminCommentDone, adminComments, adminDelete, adminGrant, getLink, type AdminAccount } from '../../systems/CloudAccounts';
import type { PlayerComment } from '../../data/comments';
import { usePhoneCtx } from './PhoneContext';
import { AppTitle } from './AppIcon';
import { Btn, Card, ConfirmSheet, Screen } from './ui';

export const AdminApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const link = getLink(gs.currentUserAccount);
  const [list, setList] = useState<AdminAccount[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [give, setGive] = useState<AdminAccount | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [drop, setDrop] = useState<AdminAccount | null>(null);
  const [tab, setTab] = useState<'accounts' | 'comments'>('accounts');
  const [comments, setComments] = useState<{ comments: PlayerComment[]; total: number; todo: number } | null>(null);
  const [commentsOff, setCommentsOff] = useState(false);
  const [erase, setErase] = useState<PlayerComment | null>(null);

  const load = useCallback(async () => {
    if (!link) return;
    setErr(null);
    const r = await adminAccounts(link);
    if (r.ok) setList(r.value.accounts);
    else setErr(t(r.error === 'offline' ? 'adm_err_offline' : 'adm_err_denied', lang));
    const c = await adminComments(link);
    if (c.ok) setComments(c.value);
    setCommentsOff(!c.ok);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.token, lang]);
  useEffect(() => { void load(); }, [load]);

  if (!link) {
    return (
      <Screen title={<AppTitle id="admin" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
        <div className="p-3"><Card className="text-[12px] text-white/75">{t('adm_need_online', lang)}</Card></div>
      </Screen>
    );
  }

  const sum = Number(amount.replace(/[\s$]/g, '').replace(',', '.'));
  const shown = (list ?? []).filter((a) => a.username.toLowerCase().includes(q.trim().toLowerCase()));
  const fmt = (n: number) => `${n.toLocaleString('fr-FR')} $`;

  return (
    <Screen title={<AppTitle id="admin" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)}>
      <div className="p-3 space-y-3" data-testid="admin-app">
        <Card className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-amber-300 shrink-0" />
          <div className="text-[12px] text-white/75 flex-1">{t('adm_intro', lang, { name: gs.currentUserAccount ?? '' })}</div>
          <button onClick={() => void load()} className="p-2 rounded-lg bg-white/10" aria-label={t('adm_refresh', lang)}><RefreshCw className="w-4 h-4" /></button>
        </Card>
        {err && <Card className="border-rose-400/50 bg-rose-500/10 text-[12px] text-rose-100">{err}</Card>}
        <div className="grid grid-cols-2 gap-1.5" role="tablist">
          {(['accounts', 'comments'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`admin-tab-${k}`}
              className={`min-h-10 rounded-xl border text-[12px] font-bold ${tab === k ? 'bg-amber-400/20 border-amber-300 text-amber-50' : 'bg-white/5 border-white/15 text-white/70'}`}>
              {t(`adm_tab_${k}`, lang)}{k === 'comments' && comments && comments.todo > 0 ? ` (${comments.todo})` : ''}
            </button>
          ))}
        </div>
        {tab === 'comments' && commentsOff && <Card className="text-[12px] text-white/75">{t('adm_c_off', lang)}</Card>}
        {tab === 'comments' && !commentsOff && comments && (
          <>
            <div className="text-[11px] text-white/55">{comments.total ? t('adm_c_count', lang, { todo: comments.todo, n: comments.total }) : t('adm_c_none', lang)}</div>
            {comments.comments.map((c) => (
              <Card key={c.id} className={`space-y-1.5 ${c.done ? 'opacity-60' : ''}`} testId="admin-comment">
                <div className="flex items-center gap-2">
                  <div className="font-black text-white truncate flex-1">{c.name || t('guest', lang)}</div>
                  {c.stars > 0 && <span className="text-[12px] text-amber-300">{'★'.repeat(c.stars)}</span>}
                </div>
                <div className="text-[11px] text-white/50">{t(`fb_kind_${c.kind}`, lang)} · {new Date(c.at).toLocaleString()}{c.version && ` · v${c.version}`}</div>
                <p className="text-[13px] text-white/90 whitespace-pre-wrap break-words">{c.text}</p>
                <div className="flex gap-2">
                  <Btn variant="ghost" className="flex-1 !min-h-9" onClick={async () => { await adminCommentDone(link, c.id, !c.done); void load(); }} testId="admin-comment-done">
                    {c.done ? <RotateCcw className="w-4 h-4" /> : <Check className="w-4 h-4" />}{t(c.done ? 'adm_c_undone' : 'adm_c_done', lang)}
                  </Btn>
                  <Btn variant="ghost" className="!min-h-9" onClick={() => setErase(c)} title={t('adm_c_delete', lang)}><Trash2 className="w-4 h-4 text-rose-300" /></Btn>
                </div>
              </Card>
            ))}
          </>
        )}
        {tab === 'accounts' && list && (
          <>
            <label className="flex items-center gap-2 rounded-xl bg-black/40 border border-white/15 px-3">
              <Search className="w-4 h-4 text-white/50" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('adm_search', lang, { n: list.length })}
                className="min-w-0 flex-1 bg-transparent py-2.5 text-[13px] text-white outline-none" data-testid="admin-search" />
            </label>
            {shown.map((a) => (
              <Card key={a.username} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <div className="font-black text-white truncate flex-1">{a.username}{a.admin && <span className="ml-1.5 text-[10px] text-amber-300">★ ADMIN</span>}</div>
                  {a.grants > 0 && <span className="text-[10px] text-emerald-300 font-mono">+{fmt(a.grants)}</span>}
                </div>
                <div className="text-[11px] text-white/50">{t('adm_saved', lang)} {a.savedAt ? new Date(a.savedAt).toLocaleString() : '—'} · {a.devices.length} 📱</div>
                <div className="flex gap-2">
                  <Btn variant="amber" className="flex-1 !min-h-9" onClick={() => { setGive(a); setAmount(''); setNote(''); }} testId="admin-give"><Coins className="w-4 h-4" />{t('adm_give', lang)}</Btn>
                  {!a.admin && <Btn variant="ghost" className="!min-h-9" onClick={() => setDrop(a)} title={t('adm_delete', lang)}><Trash2 className="w-4 h-4 text-rose-300" /></Btn>}
                </div>
              </Card>
            ))}
          </>
        )}
      </div>
      {give && (
        <ConfirmSheet title={t('adm_give_to', lang, { name: give.username })} text={t('adm_give_text', lang)}
          confirm={t('adm_give', lang)} cancel={t('cancel', lang)} disabled={!(sum > 0)}
          onCancel={() => setGive(null)}
          onConfirm={async () => {
            const who = give.username;
            setGive(null);
            const r = await adminGrant(link, who, sum, note.trim());
            ctx.setGs((p) => notify(p, r.ok ? t('adm_given', lang, { amount: fmt(sum), name: who }) : t('adm_err_denied', lang), r.ok ? 'success' : 'warning'));
            void load();
          }}>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={t('adm_amount', lang)} autoFocus
            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2.5 text-[15px] font-mono text-white outline-none focus:border-amber-300" data-testid="admin-amount" />
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder={t('adm_note', lang)}
            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2.5 text-[13px] text-white outline-none" />
        </ConfirmSheet>
      )}
      {erase && (
        <ConfirmSheet title={t('adm_c_delete_q', lang)} text={t('adm_c_delete_text', lang)} danger
          confirm={t('adm_c_delete', lang)} cancel={t('cancel', lang)} onCancel={() => setErase(null)}
          onConfirm={async () => {
            const id = erase.id;
            setErase(null);
            await adminCommentDelete(link, id);
            void load();
          }} />
      )}
      {drop && (
        <ConfirmSheet title={t('adm_delete_q', lang, { name: drop.username })} text={t('adm_delete_text', lang)} danger
          confirm={t('adm_delete', lang)} cancel={t('cancel', lang)} onCancel={() => setDrop(null)}
          onConfirm={async () => {
            const who = drop.username;
            setDrop(null);
            const r = await adminDelete(link, who);
            if (!r.ok) setErr(t('adm_err_denied', lang));
            void load();
          }} />
      )}
    </Screen>
  );
};
