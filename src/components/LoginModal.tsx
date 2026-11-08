// Pilot accounts: log in, register, play as guest, manage the profile.
// Each account has its own save slot (TENZA_HOVER_SAVE_V1_<USERNAME>); guests use
// TENZA_HOVER_SAVE_V1_GUEST. Passwords are stored hashed (see AccountSystem).
// Accounts are also kept online when the accounts server can be reached (see
// CloudAccounts): an account created elsewhere logs in here too, and a local
// one goes online at its next login. A transfer code moves an account without
// any server.
import React, { useEffect, useRef, useState } from 'react';
import { User, Lock, LogIn, UserPlus, Ghost, LogOut, Trash2, KeyRound, X, Globe, Check, Cloud, CloudOff, ArrowRightLeft, Copy, Hourglass, Download, MonitorSmartphone } from 'lucide-react';
import type { GameState } from '../types';
import {
  accountHasPassword, changePassword, createAccount, deleteUserAccount, findAccountByName, getAccount, hashPassword, isValidUsername, noteRemoved, saveUserAccount, verifyPassword,
  wasRemovedHere,
} from '../systems/AccountSystem';
import { deleteSave } from '../systems/SaveSystem';
import {
  cloudChangePassword, cloudDelete, cloudDevices, cloudLogin, cloudLogout, cloudRecoveryKey, cloudRegister, cloudRemoveDevice, cloudReset, cloudServer, getLink, makeTransferCode,
  readLocalSave, readTransferCode, writeLocalSave, type CloudError, type CloudResult, type DeviceInfo, type SavePayload,
} from '../systems/CloudAccounts';
import { SUPPORTED_LANGUAGES, SupportedLanguage, t } from '../utils/i18n';
import { audioEngine } from '../utils/audio';
import { FlagIcon } from './FlagIcon';
import { fmtDist, fmtMoney } from '../utils/units';

interface Props {
  gameState: GameState;
  onPlayAsGuest: () => void;
  /** `notice`: a message (i18n key) to show once in the game. */
  onLoggedIn: (username: string, transferGuestProgress: boolean, notice?: string) => void;
  onLogout: () => void;
  onLanguageChange: (l: SupportedLanguage) => void;
  onClose?: () => void;
  /** Opened from the phone's Profile app on "log in" or "sign up". */
  initialMode?: 'login' | 'register';
}

export const LoginModal: React.FC<Props> = ({ gameState, onPlayAsGuest, onLoggedIn, onLogout, onLanguageChange, onClose, initialMode }) => {
  const lang = gameState.language || 'fr';
  const current = gameState.currentUserAccount;
  const [mode, setMode] = useState<'login' | 'register'>(initialMode ?? 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [transfer, setTransfer] = useState(!current && (gameState.totalOdometerKm > 0.5 || gameState.ownedHoverboardIds.length > 1));
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Online accounts: server reachable (null: still looking), request under way, slow server
  const [online, setOnline] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [waking, setWaking] = useState(false);
  const skipRef = useRef<(() => void) | null>(null);
  // Transfer code section: import the account (its password) or forgotten
  // password (a new one, twice); transfer code made from the profile
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeMode, setCodeMode] = useState<'import' | 'forgot'>('import');
  const [importCode, setImportCode] = useState('');
  const [codeUser, setCodeUser] = useState<string | null>(null);
  const [importPw, setImportPw] = useState('');
  const [resetPw, setResetPw] = useState('');
  const [resetPw2, setResetPw2] = useState('');
  const [transferPw, setTransferPw] = useState('');
  const [transferNote, setTransferNote] = useState('');
  /** Profile: the section the latest error belongs to. */
  const [errAt, setErrAt] = useState<'password' | 'transfer'>('password');
  const [transferCode, setTransferCode] = useState('');
  const [copied, setCopied] = useState(false);
  // The account is already used on its 3 devices: those devices, and what to do
  // once one of them is let go (login or import goes on)
  const [full, setFull] = useState<{ list: DeviceInfo[]; retry: (evict: string) => void } | null>(null);
  // Profile: the account's devices (online accounts)
  const [devices, setDevices] = useState<{ max: number; devices: DeviceInfo[] } | null>(null);

  useEffect(() => {
    let alive = true;
    // Asked right away: a sleeping server wakes up while the player types
    cloudServer().then((b) => alive && setOnline(b !== null));
    return () => {
      alive = false;
    };
  }, []);

  // Profile of an online account: its devices
  useEffect(() => {
    let alive = true;
    const link = current ? getLink(current) : null;
    if (link) cloudDevices(link).then((r) => alive && r.ok && setDevices(r.value!));
    else setDevices(null);
    return () => {
      alive = false;
    };
  }, [current]);

  // The account of the pasted code, shown under it
  useEffect(() => {
    let alive = true;
    if (!importCode.trim()) setCodeUser(null);
    else readTransferCode(importCode).then((b) => alive && setCodeUser(b && isValidUsername(b.username) ? b.username : null));
    return () => {
      alive = false;
    };
  }, [importCode]);

  const openCode = (m: 'import' | 'forgot') => {
    setCodeOpen(!(codeOpen && codeMode === m));
    setCodeMode(m);
    setError(null);
  };

  const fail = (key: string) => {
    audioEngine.playError();
    setError(t(key, lang));
    setInfo(null);
  };

  /** Waits for the accounts server, unless the player goes on without it (then null). */
  const withServer = async <T,>(job: (onWaking: () => void) => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setWaking(false);
    try {
      return await Promise.race([
        job(() => setWaking(true)),
        new Promise<null>((resolve) => {
          skipRef.current = () => resolve(null);
        }),
      ]);
    } finally {
      skipRef.current = null;
      setBusy(false);
      setWaking(false);
    }
  };

  /** Online account with this password: kept here too, with the more recent progression. */
  const adoptOnline = (name: string, pw: string, save: SavePayload | null) => {
    const local = getAccount(name);
    if (local) saveUserAccount({ ...local, username: name, password: undefined, passwordHash: hashPassword(name, pw), lastLoginAt: Date.now() });
    else createAccount(name, pw, { language: lang });
    const mine = readLocalSave(name);
    if (save && (!mine || (save.savedAt || 0) > (mine.savedAt || 0))) writeLocalSave(name, save);
  };

  const cloudFail = (err: CloudError | undefined, fallback: string) =>
    fail(err === 'password' ? 'acc_err_password' : err === 'busy' ? 'acc_err_busy' : err === 'taken' ? 'acc_err_taken_online' : err === 'devices' ? 'acc_err_devices'
      : err === 'deleted' ? 'acc_err_deleted' : fallback);

  /** The account was taken out online: its copy here goes too, and the player is told. */
  const accountDeleted = (name: string) => {
    deleteUserAccount(name);
    deleteSave(name);
    noteRemoved([name]);
    fail('acc_err_deleted');
  };

  /**
   * Online login of `name` for this device. All 3 places taken: says so and
   * lists the devices (one can be let go with this password, then `then` goes
   * on); otherwise `then` gets the answer (null: no server).
   */
  const loginOnline = async (name: string, pw: string, then: (r: CloudResult<{ link: import('../systems/CloudAccounts').CloudLink; save: SavePayload | null }> | null) => void) => {
    const attempt = async (evict?: string) => {
      const r = await withServer((w) => cloudLogin(name, pw, w, evict));
      if (r && !r.ok && r.error === 'devices') {
        setFull({ list: r.devices ?? [], retry: (id) => void attempt(id) });
        return fail('acc_err_devices');
      }
      setFull(null);
      then(r);
    };
    await attempt();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const name = username.trim();
    if (!isValidUsername(name)) return fail('acc_err_username');
    const existing = mode === 'register' ? findAccountByName(name) : getAccount(name) ?? findAccountByName(name);
    if (mode === 'register') {
      if (existing) return fail('acc_err_exists');
      if (password.length < 4) return fail('acc_err_password_short');
      if (password !== confirm) return fail('acc_err_password_match');
      // The name must be free online too (the same account everywhere)
      const r = await withServer((w) => cloudRegister(name, password, w));
      if (r && !r.ok && r.error !== 'offline') return cloudFail(r.error, 'acc_err_exists');
      createAccount(name, password, { language: lang });
      audioEngine.playPurchaseSuccess();
      onLoggedIn(name, transfer);
      return;
    }
    if (existing && verifyPassword(existing, password)) {
      const done = () => {
        saveUserAccount({ ...(getAccount(existing.username) || existing), lastLoginAt: Date.now() });
        audioEngine.playPurchaseSuccess();
        onLoggedIn(existing.username, false);
      };
      if (getLink(existing.username)) return done();
      // Not linked here yet: an online account takes at most 3 devices
      return loginOnline(existing.username, password, (r) => {
        if (r && !r.ok && r.error === 'deleted') return accountDeleted(existing.username);
        if (r && r.ok) adoptOnline(r.value!.link.username, password, r.value!.save);
        else if (r && r.error === 'unknown') cloudRegister(existing.username, password);
        done();
      });
    }
    // Not on this device (or another password here): the online account
    await loginOnline(name, password, (r) => {
      if (r && r.ok) {
        const real = r.value!.link.username;
        adoptOnline(real, password, r.value!.save);
        audioEngine.playPurchaseSuccess();
        onLoggedIn(real, false);
        return;
      }
      if (existing) return fail('acc_err_password');
      // An account taken out on this device (duplicate): told so
      if (wasRemovedHere(name) && (!r || r.error === 'offline' || r.error === 'unknown')) return fail('acc_err_deleted');
      if (!r || r.error === 'offline') return fail('acc_err_unknown_offline');
      cloudFail(r.error, 'acc_err_unknown');
    });
  };

  const importAccount = async () => {
    setError(null);
    const b = await readTransferCode(importCode);
    if (!b || !isValidUsername(b.username)) return fail('acc_err_code');
    const here = getAccount(b.username);
    const probe = { username: b.username, passwordHash: b.passwordHash };
    if (!verifyPassword(probe, importPw)) return fail('acc_err_password');
    if (here && !verifyPassword(here, importPw)) return fail('acc_err_exists');
    // An online account takes at most 3 devices: this one gets a place first
    // (not called when they are all taken, until one is let go)
    await loginOnline(b.username, importPw, (r) => {
      if (r && !r.ok && r.error === 'deleted') return accountDeleted(b.username);
      if (r && !r.ok && r.error === 'unknown') cloudRegister(b.username, importPw);
      if (here) saveUserAccount({ ...here, passwordHash: b.passwordHash, password: undefined, lastLoginAt: Date.now() });
      else saveUserAccount({ username: b.username, passwordHash: b.passwordHash, createdAt: Date.now(), lastLoginAt: Date.now(), language: lang });
      const mine = readLocalSave(b.username);
      if (b.save && (!mine || (b.save.savedAt || 0) > (mine.savedAt || 0))) writeLocalSave(b.username, b.save);
      audioEngine.playPurchaseSuccess();
      onLoggedIn(b.username, false);
    });
  };

  /**
   * Forgotten password: the transfer code proves the account is yours. The new
   * password applies here, and online too when the code carries the recovery
   * key of the online account (used once).
   */
  const resetWithCode = async () => {
    setError(null);
    const b = await readTransferCode(importCode);
    if (!b || !isValidUsername(b.username)) return fail('acc_err_code');
    if (resetPw.length < 4) return fail('acc_err_password_short');
    if (resetPw !== resetPw2) return fail('acc_err_password_match');
    let notice = 'n_reset_device';
    let onlineSave: SavePayload | null = null;
    if (b.recovery) {
      const r = await withServer((w) => cloudReset(b.username, b.recovery!, resetPw, w));
      if (r && r.ok) {
        notice = 'n_reset_done';
        onlineSave = r.value.save;
      } else if (r && (r.error === 'recovery' || r.error === 'unknown')) notice = 'n_reset_used';
      else if (r && r.error === 'busy') return fail('acc_err_busy');
      else notice = 'n_reset_offline';
    }
    const here = getAccount(b.username);
    const passwordHash = hashPassword(b.username, resetPw);
    if (here) saveUserAccount({ ...here, passwordHash, password: undefined, lastLoginAt: Date.now() });
    else saveUserAccount({ username: b.username, passwordHash, createdAt: Date.now(), lastLoginAt: Date.now(), language: lang });
    // The most recent progression: this device, the code, or the online account
    for (const save of [b.save, onlineSave]) {
      const mine = readLocalSave(b.username);
      if (save && (!mine || (save.savedAt || 0) > (mine.savedAt || 0))) writeLocalSave(b.username, save);
    }
    audioEngine.playPurchaseSuccess();
    onLoggedIn(b.username, false, notice);
  };

  /** Transfer code of my account; online, it carries a recovery key (password asked again). */
  const showTransfer = async () => {
    if (!current) return;
    setError(null);
    setErrAt('transfer');
    const acc = getAccount(current);
    if (acc && accountHasPassword(acc) && !verifyPassword(acc, transferPw)) return fail('acc_err_password');
    const passwordHash = acc?.passwordHash?.startsWith('sha256$') ? acc.passwordHash : acc?.password ? hashPassword(current, acc.password) : undefined;
    let recovery: string | undefined;
    const link = getLink(current);
    setTransferNote('');
    if (link && transferPw) {
      const r = await withServer(() => cloudRecoveryKey(link, transferPw));
      if (r && r.ok) recovery = r.value.recovery;
      else setTransferNote(t('acc_transfer_offline', lang));
    }
    setTransferCode(await makeTransferCode({ username: current, passwordHash, save: readLocalSave(current), recovery }));
    setTransferPw('');
  };
  const copyTransfer = async () => {
    try {
      await navigator.clipboard.writeText(transferCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the code stays selectable
    }
  };

  /** `type` 'new-password': a password field the browser must not fill with the saved one. */
  const input = (icon: React.ReactNode, value: string, set: (v: string) => void, placeholder: string, type = 'text') => (
    <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 focus-within:border-cyan-400/60">
      <span className="text-white/40">{icon}</span>
      <input
        type={type === 'new-password' ? 'password' : type}
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-white/30"
        autoComplete={type === 'new-password' ? 'new-password' : type === 'password' ? 'current-password' : 'username'}
      />
    </label>
  );

  const account = current ? getAccount(current) : undefined;

  /** Waiting for the accounts server (it may be waking up), with a way to go on without it. */
  const busyNote = busy && (
    <div className="text-xs text-amber-100 bg-amber-500/10 border border-amber-400/40 rounded-lg px-3 py-2 space-y-1.5" role="status">
      <p className="flex items-center gap-1.5"><Hourglass className="w-3.5 h-3.5 animate-pulse" />{t(waking ? 'acc_cloud_waking' : 'acc_cloud_searching', lang)}</p>
      {waking && <button type="button" onClick={() => skipRef.current?.()} className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-white">{t('acc_cloud_skip', lang)}</button>}
    </div>
  );

  /** All 3 places of the account taken: its devices, one of which can be let go (password given). */
  const devicesFull = full && (
    <div className="text-[11px] text-white/75 bg-white/5 border border-white/10 rounded-lg px-3 py-2 space-y-1.5">
      <p>{t('acc_devices_full_hint', lang)}</p>
      {full.list.map((d) => (
        <div key={d.id} className="flex items-center justify-between gap-2">
          <span className="truncate">{d.name}<span className="text-white/35"> · {new Date(d.lastSeen).toLocaleDateString()}</span></span>
          <button type="button" disabled={busy} onClick={() => full.retry(d.id)} className="shrink-0 px-2 py-0.5 rounded-md bg-cyan-400/15 border border-cyan-400/40 text-cyan-100 disabled:opacity-40">{t('acc_device_replace', lang)}</button>
        </div>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-md bg-[#070910] border border-cyan-400/30 rounded-3xl p-6 shadow-[0_0_60px_rgba(6,182,212,0.2)] relative short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
        {onClose && (
          <button onClick={onClose} className="absolute top-4 right-4 w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>
        )}
        <h2 className="text-2xl font-black text-white tracking-tight">TENZA HOVER</h2>
        <p className="text-xs text-white/45 mb-5">{current ? t('acc_profile_subtitle', lang) : t('acc_subtitle', lang)}</p>

        {current ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/5 border border-white/10">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center text-black text-xl font-black">{current[0].toUpperCase()}</div>
              <div>
                <div className="font-bold text-white">{current}</div>
                <div className="text-[11px] text-white/45">
                  {t('acc_created', lang)} {account?.createdAt ? new Date(account.createdAt).toLocaleDateString() : '—'} · {fmtDist(gameState.totalOdometerKm)} · {fmtMoney(gameState.money, { cents: false })}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-white/55">
              {getLink(current) ? <><Cloud className="w-3.5 h-3.5 text-cyan-300" />{t('acc_status_online', lang)}</> : <><CloudOff className="w-3.5 h-3.5" />{t('acc_status_local', lang)}</>}
            </div>
            {account && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setErrAt('password');
                  if (newPw.length < 4) return fail('acc_err_password_short');
                  if (newPw !== newPw2) return fail('acc_err_password_match');
                  if (!changePassword(current, null, newPw)) return fail('acc_err_password');
                  // Online too (the session of this device is enough)
                  const link = getLink(current);
                  if (link) {
                    cloudChangePassword(link, null, newPw).then((r) => {
                      if (!r.ok) setInfo(t('acc_password_changed_local', lang));
                    });
                  }
                  setNewPw('');
                  setNewPw2('');
                  setError(null);
                  setInfo(t('acc_password_changed', lang));
                  audioEngine.playPurchaseSuccess();
                }}
              >
                <div className="text-xs font-bold text-white/60 flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" />{t('acc_change_password', lang)}</div>
                {input(<Lock className="w-4 h-4" />, newPw, setNewPw, t('acc_new_password', lang), 'new-password')}
                {input(<Lock className="w-4 h-4" />, newPw2, setNewPw2, t('acc_confirm_new_password', lang), 'new-password')}
                {error && errAt === 'password' && <div className="text-xs text-rose-300" role="alert">{error}</div>}
                {info && <div className="text-xs text-emerald-300">{info}</div>}
                <button className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm text-white font-semibold">{t('save', lang)}</button>
              </form>
            )}
            <div className="space-y-2">
              <div className="text-xs font-bold text-white/60 flex items-center gap-1"><ArrowRightLeft className="w-3.5 h-3.5" />{t('acc_transfer', lang)}</div>
              <div className="flex gap-2">
                {account && accountHasPassword(account) && (
                  <div className="flex-1 min-w-0">{input(<Lock className="w-4 h-4" />, transferPw, setTransferPw, t('acc_transfer_pw', lang), 'password')}</div>
                )}
                <button type="button" onClick={showTransfer} disabled={busy || Boolean(account && accountHasPassword(account) && !transferPw)}
                  className="shrink-0 px-3 py-2 rounded-xl bg-white/5 border border-white/10 hover:border-cyan-400/50 disabled:opacity-40 text-xs text-white/80">
                  {t('acc_transfer_create', lang)}
                </button>
              </div>
              {error && errAt === 'transfer' && <div className="text-xs text-rose-300" role="alert">{error}</div>}
              {transferNote && <p className="text-[10px] text-amber-200/90">{transferNote}</p>}
              {transferCode && (
                <div className="space-y-1.5">
                  <textarea readOnly value={transferCode} rows={3} onFocus={(e) => e.currentTarget.select()} aria-label={t('acc_import_code', lang)}
                    className="w-full rounded-lg bg-black/40 border border-white/10 p-2 text-[10px] font-mono text-white/70 outline-none" />
                  <div className="flex items-start gap-2">
                    <p className="flex-1 text-[10px] text-white/45">{t('acc_transfer_hint', lang)}</p>
                    <button type="button" onClick={copyTransfer} className="shrink-0 px-2 py-1 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-white flex items-center gap-1">
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{t(copied ? 'mp_copied' : 'mp_copy', lang)}
                    </button>
                  </div>
                </div>
              )}
            </div>
            {devices && (
              // The account's devices (at most 3): one can be let go from here
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-white/60 flex items-center gap-1"><MonitorSmartphone className="w-3.5 h-3.5" />{t('acc_devices', lang, { n: devices.devices.length, max: devices.max })}</div>
                {devices.devices.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 text-[11px] text-white/70 px-2 py-1.5 rounded-lg bg-white/5 border border-white/10">
                    <span className="truncate">{d.name}{d.current ? ` · ${t('acc_device_this', lang)}` : ''}<span className="text-white/35"> · {new Date(d.lastSeen).toLocaleDateString()}</span></span>
                    {!d.current && (
                      <button type="button" onClick={() => {
                        const link = current ? getLink(current) : null;
                        if (link) cloudRemoveDevice(link, d.id).then((r) => r.ok && setDevices(r.value!));
                      }} className="shrink-0 px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/40 text-rose-200">{t('acc_device_remove', lang)}</button>
                    )}
                  </div>
                ))}
                <p className="text-[10px] text-white/40">{t('acc_devices_hint', lang)}</p>
              </div>
            )}
            <div>
              <div className="text-xs font-bold text-white/60 flex items-center gap-1 mb-1.5"><Globe className="w-3.5 h-3.5" />{t('language', lang)}</div>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_LANGUAGES.map((l) => (
                  <button key={l.code} onClick={() => onLanguageChange(l.code)} className={`px-2.5 py-1 rounded-lg text-xs border inline-flex items-center gap-1.5 ${lang === l.code ? 'bg-cyan-400 text-black border-cyan-300 font-bold' : 'bg-white/5 border-white/10 text-white/70'}`}>
                    <FlagIcon code={l.code} className="w-4 h-3" /> {l.code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button onClick={() => {
                // (logging out frees this device's place on the online account)
                const link = current ? getLink(current) : null;
                if (link) cloudLogout(link);
                onLogout();
              }} className="py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white/80 flex items-center justify-center gap-1.5">
                <LogOut className="w-4 h-4" /> {t('acc_logout', lang)}
              </button>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)} className="py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-sm text-rose-300 flex items-center justify-center gap-1.5">
                  <Trash2 className="w-4 h-4" /> {t('acc_delete', lang)}
                </button>
              ) : (
                <button
                  onClick={() => {
                    const link = getLink(current);
                    if (link) cloudDelete(link);
                    deleteUserAccount(current);
                    deleteSave(current);
                    onLogout();
                  }}
                  className="py-2.5 rounded-xl bg-rose-600 text-sm text-white font-bold flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" /> {t('acc_delete_confirm', lang)}
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-1 p-1 rounded-xl bg-white/5 border border-white/10 mb-4">
              {(['login', 'register'] as const).map((m) => (
                <button key={m} onClick={() => { setMode(m); setError(null); }} className={`flex-1 py-2 rounded-lg text-xs font-bold ${mode === m ? 'bg-cyan-400 text-black' : 'text-white/60'}`}>
                  {m === 'login' ? t('acc_login', lang) : t('acc_register', lang)}
                </button>
              ))}
            </div>
            <form onSubmit={submit} className="space-y-2.5">
              {input(<User className="w-4 h-4" />, username, setUsername, t('username_label', lang))}
              {input(<Lock className="w-4 h-4" />, password, setPassword, t('acc_password', lang), 'password')}
              {mode === 'register' && input(<Lock className="w-4 h-4" />, confirm, setConfirm, t('acc_confirm_password', lang), 'password')}
              {mode === 'register' && (
                <label className="flex items-center gap-2 text-xs text-white/60">
                  <input type="checkbox" checked={transfer} onChange={(e) => setTransfer(e.target.checked)} className="accent-cyan-400" />
                  {t('acc_transfer_guest', lang)}
                </label>
              )}
              {error && !codeOpen && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2" role="alert">{error}</div>}
              {full && !codeOpen && devicesFull}
              {info && <div className="text-xs text-emerald-300">{info}</div>}
              {!codeOpen && busyNote}
              <button type="submit" disabled={busy} className="w-full py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-60 text-black font-black text-sm flex items-center justify-center gap-2">
                {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                {mode === 'login' ? t('acc_login', lang) : t('acc_create', lang)}
              </button>
            </form>
            <button type="button" onClick={() => openCode('forgot')} className="mt-2 w-full text-[11px] text-cyan-300/80 hover:text-cyan-200 flex items-center justify-center gap-1">
              <KeyRound className="w-3.5 h-3.5" />{t('acc_forgot', lang)}
            </button>
            <button type="button" onClick={() => openCode('import')} className="mt-1 w-full text-[11px] text-cyan-300/80 hover:text-cyan-200 flex items-center justify-center gap-1">
              <Download className="w-3.5 h-3.5" />{t('acc_import', lang)}
            </button>
            {codeOpen && (
              <form
                className="mt-2 space-y-2 p-3 rounded-xl bg-white/5 border border-white/10"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!busy) (codeMode === 'import' ? importAccount : resetWithCode)();
                }}
              >
                <div className="text-xs font-bold text-white/60 flex items-center gap-1"><ArrowRightLeft className="w-3.5 h-3.5" />{t('acc_import_code', lang)}</div>
                <textarea value={importCode} onChange={(e) => setImportCode(e.target.value)} placeholder="TZ1:…" rows={3} aria-label={t('acc_import_code', lang)}
                  className="w-full rounded-lg bg-black/40 border border-white/10 p-2 text-[11px] font-mono text-white/80 outline-none focus:border-cyan-400/60" />
                {codeUser && <div className="text-[11px] text-cyan-200 flex items-center gap-1"><User className="w-3.5 h-3.5" />{t('acc_code_account', lang, { name: codeUser })}</div>}
                <div className="flex gap-1 p-1 rounded-lg bg-black/30 border border-white/10">
                  {(['import', 'forgot'] as const).map((m) => (
                    <button key={m} type="button" onClick={() => { setCodeMode(m); setError(null); }}
                      className={`flex-1 py-1.5 rounded-md text-[11px] font-bold ${codeMode === m ? 'bg-cyan-400 text-black' : 'text-white/60'}`}>
                      {t(m === 'import' ? 'acc_code_tab_import' : 'acc_code_tab_forgot', lang)}
                    </button>
                  ))}
                </div>
                {codeMode === 'import' ? (
                  <>
                    <p className="text-[10px] text-white/45">{t('acc_import_hint', lang)}</p>
                    {input(<Lock className="w-4 h-4" />, importPw, setImportPw, t('acc_transfer_pw', lang), 'password')}
                  </>
                ) : (
                  <>
                    <p className="text-[10px] text-white/45">{t('acc_forgot_hint', lang)}</p>
                    {input(<Lock className="w-4 h-4" />, resetPw, setResetPw, t('acc_new_password', lang), 'new-password')}
                    {input(<Lock className="w-4 h-4" />, resetPw2, setResetPw2, t('acc_confirm_new_password', lang), 'new-password')}
                  </>
                )}
                {error && <div className="text-xs text-rose-300" role="alert">{error}</div>}
                {full && devicesFull}
                {busyNote}
                <button type="submit" disabled={busy || !importCode.trim() || (codeMode === 'import' ? !importPw : !resetPw || !resetPw2)}
                  className="w-full py-2 rounded-lg bg-cyan-400/90 hover:bg-cyan-300 disabled:opacity-40 text-xs text-black font-bold">
                  {t(codeMode === 'import' ? 'acc_import_btn' : 'acc_reset_btn', lang)}
                </button>
              </form>
            )}
            <div className="flex items-center gap-3 my-4 text-[10px] text-white/30 uppercase tracking-widest"><div className="flex-1 h-px bg-white/10" />{t('or', lang)}<div className="flex-1 h-px bg-white/10" /></div>
            <button onClick={() => { audioEngine.playPurchaseSuccess(); onPlayAsGuest(); }} className="w-full py-3 rounded-xl bg-white/5 border border-white/15 hover:border-violet-400/60 text-sm text-white font-semibold flex items-center justify-center gap-2">
              <Ghost className="w-4 h-4 text-violet-300" /> {t('acc_guest', lang)}
            </button>
            <p className="text-[10px] text-white/40 mt-3 text-center flex items-center justify-center gap-1">
              {online ? <Cloud className="w-3 h-3 text-cyan-300" /> : online === false ? <CloudOff className="w-3 h-3" /> : <Hourglass className="w-3 h-3" />}
              {t(online ? 'acc_note_online' : online === false ? 'acc_local_note' : 'acc_cloud_searching', lang)}
            </p>
          </>
        )}
      </div>
    </div>
  );
};
