// The phone's Profile app: who plays (a guest, or an account with its avatar,
// its level and rank, the ★ ADMIN badge for an administrator account, its
// status online / on this device, since when), the administrator's card (to
// the Admin app), the player's numbers, the garage, the achievements, the
// language, and for an account: change the password (here and online), its
// devices (one can be let go), a transfer code to another device, log out,
// delete it (typing its name). Guests get « log in » / « create an account »
// (the login window on the right tab). The account actions are the login
// window's own (account/accountActions).
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Award, Check, Cloud, CloudOff, Copy, Globe, KeyRound, Lock, LogIn, LogOut, MonitorSmartphone, ShieldCheck, Shirt, Trash2, UserPlus, ArrowRightLeft, Warehouse } from 'lucide-react';
import { SUPPORTED_LANGUAGES, setStoredLanguage, t } from '../../../utils/i18n';
import { getAccount, accountHasPassword, saveUserAccount } from '../../../systems/AccountSystem';
import { cloudDevices, cloudRemoveDevice, getLink, type DeviceInfo } from '../../../systems/CloudAccounts';
import { readAside, saveSync } from '../../../systems/cloudSync';
import { summaryOf } from '../../../systems/saveLineage';
import { SaveFacts } from '../../SaveChoiceModal';
import { routeToNearestStore } from '../../../systems/storeRoute';
import { fmtDist, fmtMoney } from '../../../utils/units';
import { audioEngine } from '../../../utils/audio';
import { RARITY_INFO, boardCount, getHoverboard } from '../../../data/hoverboards';
import { isAdminName } from '../../../systems/admins';
import { isSupporter, showsSupporterBadge } from '../../../systems/Supporter';
import { SupporterBadgeToggle } from '../../SupporterPack';
import { SupporterBadge } from '../../SupporterBadge';
import { achievements, playerLevel } from '../../../systems/profile';
import { accountTransferCode, changeAccountPassword, deleteAccount, logoutAccount } from '../../account/accountActions';
import { usePhoneCtx } from '../PhoneContext';
import { AppTitle } from '../AppIcon';
import { Btn, ConfirmSheet, Screen, Section } from '../ui';
import { fmtDuration } from '../hooks';
import { isTestZone } from '../../../systems/SaveSystem';

const field = 'w-full min-h-11 px-3 rounded-xl bg-white/[0.07] border border-white/15 text-[13px] text-white placeholder:text-white/35 outline-none focus:border-cyan-300/70';

export const ProfileApp: React.FC = () => {
  const ctx = usePhoneCtx();
  const { gs, lang } = ctx;
  const user = gs.currentUserAccount ?? null;
  const account = user ? getAccount(user) : undefined;
  const link = user ? getLink(user) : null;

  // the other game of this account, put aside on this device
  const aside = useSyncExternalStore(saveSync.subscribe, saveSync.version);
  const other = useMemo(() => (user && link ? readAside(user) : null), [user, aside]); // eslint-disable-line react-hooks/exhaustive-deps
  const [restore, setRestore] = useState(false);

  // password
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // devices (online accounts)
  const [devices, setDevices] = useState<{ max: number; devices: DeviceInfo[] } | null>(null);
  useEffect(() => {
    let alive = true;
    if (link) cloudDevices(link).then((r) => alive && r.ok && setDevices(r.value!));
    else setDevices(null);
    return () => {
      alive = false;
    };
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // transfer code
  const [tPw, setTPw] = useState('');
  const [code, setCode] = useState('');
  const [codeNote, setCodeNote] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [copied, setCopied] = useState(false);
  // deletion
  const [del, setDel] = useState(false);
  const [delName, setDelName] = useState('');

  const changePw = async () => {
    if (!user) return;
    if (pw1.length < 4) return setPwMsg({ ok: false, text: t('acc_err_password_short', lang) });
    if (pw1 !== pw2) return setPwMsg({ ok: false, text: t('acc_err_password_match', lang) });
    const r = await changeAccountPassword(user, pw1);
    if (r === 'fail') return setPwMsg({ ok: false, text: t('acc_err_password', lang) });
    setPw1('');
    setPw2('');
    audioEngine.playPurchaseSuccess();
    setPwMsg({ ok: true, text: t(r === 'local' ? 'acc_password_changed_local' : 'acc_password_changed', lang) });
  };
  const makeCode = async () => {
    if (!user) return;
    setCodeErr('');
    setCodeNote('');
    const r = await accountTransferCode(user, tPw);
    if ('error' in r) return setCodeErr(t('acc_err_password', lang));
    if (r.offline) setCodeNote(t('acc_transfer_offline', lang));
    setCode(r.code);
    setTPw('');
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the code stays selectable
    }
  };
  const setLang = (l: typeof lang) => {
    setStoredLanguage(l);
    ctx.setGs((p) => ({ ...p, language: l }));
    if (user && account) saveUserAccount({ ...account, language: l });
  };

  const { owned, total: boardsTotal } = boardCount(gs.ownedHoverboardIds);
  const stats: [string, string][] = [
    [t('pr_km', lang), fmtDist(gs.totalOdometerKm || 0)],
    [t('pr_money', lang), fmtMoney(gs.money, { cents: false })],
    [t('pr_boards', lang), `${owned}/${boardsTotal}`],
    [t('pr_play', lang), fmtDuration(gs.totalPlayTimeSec || 0)],
    [t('pr_challenges', lang), String(gs.totalChallengesCompleted || 0)],
    [t('pr_falls', lang), String(gs.totalFalls || 0)],
    [t('pr_top_speed', lang), `${Math.round(gs.maxSpeedKmhRecord || 0)} km/h`],
    [t('pr_earned', lang), fmtMoney(gs.totalMoneyEarned || 0, { cents: false })],
    [t('pr_collectibles', lang), `${gs.collectiblesFound || 0}/${gs.totalCollectibles || 20}`],
  ];
  const admin = isAdminName(user);
  const lvl = playerLevel(gs);
  const ach = achievements(gs);
  const board = getHoverboard(gs.equippedHoverboardId);
  const led = gs.customization?.customLedColor || board.ledColor || '#22d3ee';
  const rarity = RARITY_INFO[board.rarity as keyof typeof RARITY_INFO];

  return (
    <Screen title={<AppTitle id="profile" size={26} />} onBack={ctx.back} backLabel={t('phone_back', lang)} bodyClassName="pb-6">
      <div data-testid="phone-app-profile-body">
        {/* Who plays: avatar ringed in the board's colour, name, ★ ADMIN, level and rank */}
        <div className="px-3 pt-3">
          <div className={`rounded-2xl border p-3 space-y-2.5 ${admin ? 'bg-gradient-to-br from-amber-500/25 via-slate-900/40 to-violet-500/20 border-amber-300/50' : showsSupporterBadge(gs) ? 'bg-gradient-to-br from-cyan-500/25 via-slate-900/40 to-emerald-500/20 border-cyan-300/50' : 'bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border-white/15'}`} data-testid="profile-card">
            <div className="flex items-center gap-3">
              <div className="relative shrink-0">
                <div className="w-16 h-16 rounded-2xl p-[3px]" style={{ background: `conic-gradient(${led}, #8b5cf6, ${led})` }}>
                  <div className="w-full h-full rounded-[13px] bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center text-white text-2xl font-black" aria-hidden>
                    {(user || t('pr_guest', lang))[0].toUpperCase()}
                  </div>
                </div>
                <div className="absolute -bottom-1.5 -right-1.5 min-w-7 h-7 px-1 rounded-full bg-cyan-400 text-slate-950 text-[11px] font-black flex items-center justify-center border-2 border-slate-950" title={t('pr_level', lang)} data-testid="profile-level">
                  {lvl.level}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-black text-white break-all leading-tight" data-testid="profile-name">{user ?? t('pr_guest', lang)}</div>
                <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                  {admin && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400 text-slate-950 px-1.5 py-0.5 text-[9.5px] font-black tracking-wide" data-testid="profile-admin-badge">
                      <ShieldCheck className="w-3 h-3" />ADMIN
                    </span>
                  )}
                  {showsSupporterBadge(gs) && <SupporterBadge />}
                  <span className="text-[11px] font-bold text-cyan-200">{t(`pr_rank_${lvl.rank}`, lang)} · {t('pr_level', lang)} {lvl.level}</span>
                </div>
                {user ? (
                  <div className="text-[11px] text-white/60 flex items-center gap-1 flex-wrap">
                    {link ? <><Cloud className="w-3.5 h-3.5 text-cyan-300" />{t('pr_online', lang)}</> : <><CloudOff className="w-3.5 h-3.5" />{t('pr_local', lang)}</>}
                    {account?.createdAt && <span className="text-white/45">· {t('pr_since', lang, { d: new Date(account.createdAt).toLocaleDateString(lang) })}</span>}
                  </div>
                ) : <div className="text-[11px] text-white/60">{t('pr_guest_hint', lang)}</div>}
              </div>
            </div>
            <div>
              <div className="h-1.5 rounded-full bg-black/40 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: `${lvl.progress * 100}%` }} /></div>
              <div className="mt-1 flex justify-between text-[10px] text-white/50 tabular-nums"><span>{lvl.xp.toLocaleString(lang)} XP</span><span>{t('pr_next_level', lang, { xp: lvl.toNext.toLocaleString(lang) })}</span></div>
            </div>
          </div>
        </div>

        {/* Supporter Pack: show or hide the SUPPORTER badge */}
        {isSupporter(gs) && (
          <div className="px-3 pt-3" data-testid="profile-supporter">
            <SupporterBadgeToggle gameState={gs} setGameState={ctx.setGs} />
          </div>
        )}

        {/* An administrator account: its role, and the way to the Admin app */}
        {admin && (
          <div className="px-3 pt-3">
            <div className="rounded-2xl border border-amber-300/50 bg-amber-400/10 p-3 space-y-2" data-testid="profile-admin">
              <div className="flex items-center gap-2 text-[13px] font-black text-amber-100"><ShieldCheck className="w-4 h-4 text-amber-300" />{t('pr_admin_title', lang)}</div>
              <p className="text-[11.5px] text-white/70">{t(link ? 'pr_admin_text' : 'pr_admin_offline', lang)}</p>
              <Btn variant="amber" className="w-full" onClick={() => ctx.launch('admin')} testId="profile-open-admin"><ShieldCheck className="w-4 h-4" />{t('pr_admin_open', lang)}</Btn>
            </div>
          </div>
        )}
        {!user && !isTestZone() && (
          <div className="px-3 pt-3 grid grid-cols-2 gap-2">
            <Btn onClick={() => ctx.open({ kind: 'login', mode: 'login' })} testId="profile-login"><LogIn className="w-4 h-4" />{t('pr_login', lang)}</Btn>
            <Btn variant="ghost" onClick={() => ctx.open({ kind: 'login', mode: 'register' })} testId="profile-register"><UserPlus className="w-4 h-4" />{t('pr_register', lang)}</Btn>
          </div>
        )}

        {/* The player's numbers */}
        <Section title={t('pr_stats', lang)}>
          <div className="grid grid-cols-3 divide-x divide-white/[0.07]">
            {stats.map(([k, v], i) => (
              <div key={k} className={`p-2.5 text-center ${i >= 3 ? 'border-t border-white/[0.07]' : ''}`}>
                <div className="text-[14px] font-black text-white tabular-nums truncate">{v}</div>
                <div className="text-[9.5px] uppercase tracking-wider text-white/45 truncate">{k}</div>
              </div>
            ))}
          </div>
        </Section>

        {/* The garage: the board ridden, the others */}
        <Section title={<span className="inline-flex items-center gap-1"><Warehouse className="w-3.5 h-3.5" />{t('pr_garage', lang, { n: owned, total: boardsTotal })}</span>}>
          <div className="p-2.5 space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-2.5 h-10 rounded-full" style={{ background: led, boxShadow: `0 0 10px ${led}` }} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-black text-white truncate">{board.name}</div>
                <div className="text-[10.5px]" style={{ color: rarity?.color }}>{rarity ? t(rarity.key, lang) : ''} · {t('pr_riding', lang)}</div>
              </div>
              <Btn variant="ghost" className="!min-h-9 !px-3" onClick={() => ctx.launch('tenza')}>{t('pr_garage_open', lang)}</Btn>
            </div>
            <div className="flex flex-wrap gap-1">
              {gs.ownedHoverboardIds.filter((id) => id !== board.id).map((id) => {
                const b = getHoverboard(id);
                return <span key={id} className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.07] border border-white/10 text-white/70">{b.name}</span>;
              })}
            </div>
          </div>
        </Section>

        {/* Achievements */}
        <Section title={<span className="inline-flex items-center gap-1"><Award className="w-3.5 h-3.5" />{t('pr_achievements', lang, { n: ach.filter((a) => a.done).length, total: ach.length })}</span>}>
          <div className="p-2 grid grid-cols-2 gap-1.5" data-testid="profile-achievements">
            {ach.map((a) => (
              <div key={a.id} className={`rounded-xl px-2 py-1.5 border ${a.done ? 'bg-amber-400/10 border-amber-300/40' : 'bg-white/[0.04] border-white/10'}`}>
                <div className={`flex items-center gap-1 text-[11px] font-bold ${a.done ? 'text-amber-100' : 'text-white/55'}`}>
                  {a.done ? <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" /> : <Lock className="w-3 h-3 shrink-0" />}<span className="truncate">{t(`pr_ach_${a.id}`, lang)}</span>
                </div>
                {!a.done && <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-white/40" style={{ width: `${(a.value / a.goal) * 100}%` }} /></div>}
              </div>
            ))}
          </div>
        </Section>

        {/* Language */}
        <Section title={<span className="inline-flex items-center gap-1"><Globe className="w-3.5 h-3.5" />{t('pr_language', lang)}</span>}>
          <div className="p-2 flex flex-wrap gap-1.5">
            {SUPPORTED_LANGUAGES.map((l) => (
              <button key={l.code} onClick={() => setLang(l.code)} data-testid={`profile-lang-${l.code}`}
                className={`min-h-10 px-3 rounded-xl text-[12px] font-bold border ${lang === l.code ? 'bg-cyan-400 text-slate-950 border-cyan-300' : 'bg-white/[0.06] text-white/75 border-white/10'}`}>
                {l.nativeName}
              </button>
            ))}
          </div>
        </Section>

        {/* The rider's look: in a store's fitting room */}
        <Section title={<span className="inline-flex items-center gap-1"><Shirt className="w-3.5 h-3.5" />{t('pr_character', lang)}</span>} note={t('pr_character_hint', lang)}>
          <div className="p-2"><Btn variant="ghost" className="w-full" onClick={() => ctx.setGs(routeToNearestStore)}>{t('st_go', lang)}</Btn></div>
        </Section>

        {other && (
          <Section title={<span className="inline-flex items-center gap-1"><Cloud className="w-3.5 h-3.5" />{t('sv_aside', lang)}</span>}>
            <div className="p-3 space-y-2.5" data-testid="profile-aside">
              <SaveFacts s={summaryOf(other)} lang={lang} />
              <Btn variant="ghost" className="w-full" onClick={() => setRestore(true)} testId="profile-restore">{t('sv_restore', lang)}</Btn>
            </div>
          </Section>
        )}

        {user && account && !isTestZone() && (
          <>
            <Section title={<span className="inline-flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" />{t('acc_change_password', lang)}</span>}>
              <div className="p-2 space-y-2">
                <input type="password" autoComplete="new-password" value={pw1} onChange={(e) => setPw1(e.target.value)} placeholder={t('acc_new_password', lang)} className={field} data-testid="profile-pw1" />
                <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder={t('acc_confirm_new_password', lang)} className={field} data-testid="profile-pw2" />
                {pwMsg && <p className={`text-[11.5px] ${pwMsg.ok ? 'text-emerald-300' : 'text-rose-300'}`} role="status">{pwMsg.text}</p>}
                <Btn className="w-full" onClick={changePw} disabled={!pw1} testId="profile-pw-save">{t('save', lang)}</Btn>
              </div>
            </Section>

            {devices && (
              <Section title={<span className="inline-flex items-center gap-1"><MonitorSmartphone className="w-3.5 h-3.5" />{(devices.max ? t('acc_devices', lang, { n: devices.devices.length, max: devices.max }) : t('acc_devices_unlimited', lang, { n: devices.devices.length }))}</span>} note={t(devices.max ? 'acc_devices_hint' : 'acc_devices_hint_admin', lang)}>
                {devices.devices.map((d) => (
                  <div key={d.id} className="min-h-11 px-3 py-2 flex items-center gap-2 text-[12px] text-white/80">
                    <span className="flex-1 min-w-0 truncate">{d.name}{d.current ? ` · ${t('acc_device_this', lang)}` : ''}<span className="text-white/40"> · {new Date(d.lastSeen).toLocaleDateString(lang)}</span></span>
                    {!d.current && (
                      <button onClick={() => link && cloudRemoveDevice(link, d.id).then((r) => r.ok && setDevices(r.value!))}
                        className="shrink-0 min-h-9 px-3 rounded-lg bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-bold">{t('acc_device_remove', lang)}</button>
                    )}
                  </div>
                ))}
              </Section>
            )}

            <Section title={<span className="inline-flex items-center gap-1"><ArrowRightLeft className="w-3.5 h-3.5" />{t('acc_transfer', lang)}</span>}>
              <div className="p-2 space-y-2">
                {accountHasPassword(account) && (
                  <input type="password" autoComplete="current-password" value={tPw} onChange={(e) => setTPw(e.target.value)} placeholder={t('acc_transfer_pw', lang)} className={field} data-testid="profile-transfer-pw" />
                )}
                <Btn variant="ghost" className="w-full" onClick={makeCode} disabled={accountHasPassword(account) && !tPw} testId="profile-transfer-make">{t('acc_transfer_create', lang)}</Btn>
                {codeErr && <p className="text-[11.5px] text-rose-300" role="alert">{codeErr}</p>}
                {codeNote && <p className="text-[11px] text-amber-200/90">{codeNote}</p>}
                {code && (
                  <>
                    <textarea readOnly value={code} rows={3} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-xl bg-black/40 border border-white/10 p-2 text-[10px] font-mono text-white/75 outline-none select-text" data-testid="profile-transfer-code" />
                    <div className="flex items-start gap-2">
                      <p className="flex-1 text-[10.5px] text-white/50">{t('acc_transfer_hint', lang)}</p>
                      <button onClick={copy} className="shrink-0 min-h-9 px-3 rounded-lg bg-white/10 text-[11px] text-white flex items-center gap-1">
                        {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{t(copied ? 'mp_copied' : 'mp_copy', lang)}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </Section>

            <div className="px-3 pt-3 grid grid-cols-2 gap-2">
              <Btn variant="ghost" onClick={() => { logoutAccount(user); ctx.logout(); }} testId="profile-logout"><LogOut className="w-4 h-4" />{t('acc_logout', lang)}</Btn>
              <Btn variant="danger" onClick={() => { setDel(true); setDelName(''); }} testId="profile-delete"><Trash2 className="w-4 h-4" />{t('acc_delete', lang)}</Btn>
            </div>
          </>
        )}
      </div>
      {restore && (
        <ConfirmSheet title={t('sv_restore', lang)} text={t('sv_aside_text', lang)} confirm={t('sv_restore', lang)} cancel={t('st_cancel', lang)}
          onCancel={() => setRestore(false)} onConfirm={() => { setRestore(false); saveSync.restore(); }} />
      )}
      {del && user && (
        <ConfirmSheet title={t('pr_delete_title', lang, { name: user })} text={t('pr_delete_text', lang)} confirm={t('acc_delete_confirm', lang)} cancel={t('st_cancel', lang)} danger
          disabled={delName.trim() !== user}
          onCancel={() => setDel(false)}
          onConfirm={() => { deleteAccount(user); setDel(false); ctx.logout(); }}>
          <input value={delName} onChange={(e) => setDelName(e.target.value)} placeholder={t('pr_delete_ph', lang)} className={field} data-testid="profile-delete-name" autoComplete="off" />
        </ConfirmSheet>
      )}
    </Screen>
  );
};
