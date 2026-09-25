// Pilot accounts: log in, register, play as guest, manage the profile.
// Each account has its own save slot (TENZA_HOVER_SAVE_V1_<USERNAME>); guests use
// TENZA_HOVER_SAVE_V1_GUEST. Passwords are stored hashed (see AccountSystem).
import React, { useState } from 'react';
import { User, Lock, LogIn, UserPlus, Ghost, LogOut, Trash2, KeyRound, X, Globe, Check } from 'lucide-react';
import type { GameState } from '../types';
import {
  accountHasPassword, changePassword, createAccount, deleteUserAccount, getAccount, isValidUsername, saveUserAccount, verifyPassword,
} from '../systems/AccountSystem';
import { deleteSave } from '../systems/SaveSystem';
import { SUPPORTED_LANGUAGES, SupportedLanguage, t } from '../utils/i18n';
import { audioEngine } from '../utils/audio';

interface Props {
  gameState: GameState;
  onPlayAsGuest: () => void;
  onLoggedIn: (username: string, transferGuestProgress: boolean) => void;
  onLogout: () => void;
  onLanguageChange: (l: SupportedLanguage) => void;
  onClose?: () => void;
}

export const LoginModal: React.FC<Props> = ({ gameState, onPlayAsGuest, onLoggedIn, onLogout, onLanguageChange, onClose }) => {
  const lang = gameState.language || 'fr';
  const current = gameState.currentUserAccount;
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [transfer, setTransfer] = useState(!current && (gameState.totalOdometerKm > 0.5 || gameState.ownedHoverboardIds.length > 1));
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fail = (key: string) => {
    audioEngine.playError();
    setError(t(key, lang));
    setInfo(null);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const name = username.trim();
    if (!isValidUsername(name)) return fail('acc_err_username');
    const existing = getAccount(name);
    if (mode === 'register') {
      if (existing) return fail('acc_err_exists');
      if (password.length < 4) return fail('acc_err_password_short');
      if (password !== confirm) return fail('acc_err_password_match');
      createAccount(name, password, { language: lang });
      audioEngine.playPurchaseSuccess();
      onLoggedIn(name, transfer);
      return;
    }
    if (!existing) return fail('acc_err_unknown');
    if (!verifyPassword(existing, password)) return fail('acc_err_password');
    saveUserAccount({ ...(getAccount(name) || existing), lastLoginAt: Date.now() });
    audioEngine.playPurchaseSuccess();
    onLoggedIn(existing.username, false);
  };

  const input = (icon: React.ReactNode, value: string, set: (v: string) => void, placeholder: string, type = 'text') => (
    <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 focus-within:border-cyan-400/60">
      <span className="text-white/40">{icon}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
        className="flex-1 bg-transparent outline-none text-sm text-white placeholder:text-white/30"
        autoComplete={type === 'password' ? 'current-password' : 'username'}
      />
    </label>
  );

  const account = current ? getAccount(current) : undefined;

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#070910] border border-cyan-400/30 rounded-3xl p-6 shadow-[0_0_60px_rgba(6,182,212,0.2)] relative">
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
                  {t('acc_created', lang)} {account?.createdAt ? new Date(account.createdAt).toLocaleDateString() : '—'} · {gameState.totalOdometerKm.toFixed(1)} km · {Math.round(gameState.money)} $
                </div>
              </div>
            </div>
            {account && accountHasPassword(account) && (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newPw.length < 4) return fail('acc_err_password_short');
                  if (!changePassword(current, oldPw, newPw)) return fail('acc_err_password');
                  setOldPw('');
                  setNewPw('');
                  setError(null);
                  setInfo(t('acc_password_changed', lang));
                  audioEngine.playPurchaseSuccess();
                }}
              >
                <div className="text-xs font-bold text-white/60 flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" />{t('acc_change_password', lang)}</div>
                {input(<Lock className="w-4 h-4" />, oldPw, setOldPw, t('acc_old_password', lang), 'password')}
                {input(<Lock className="w-4 h-4" />, newPw, setNewPw, t('acc_new_password', lang), 'password')}
                <button className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm text-white font-semibold">{t('save', lang)}</button>
              </form>
            )}
            <div>
              <div className="text-xs font-bold text-white/60 flex items-center gap-1 mb-1.5"><Globe className="w-3.5 h-3.5" />{t('language', lang)}</div>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_LANGUAGES.map((l) => (
                  <button key={l.code} onClick={() => onLanguageChange(l.code)} className={`px-2.5 py-1 rounded-lg text-xs border ${lang === l.code ? 'bg-cyan-400 text-black border-cyan-300 font-bold' : 'bg-white/5 border-white/10 text-white/70'}`}>
                    {l.flag} {l.code.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <button onClick={onLogout} className="py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white/80 flex items-center justify-center gap-1.5">
                <LogOut className="w-4 h-4" /> {t('acc_logout', lang)}
              </button>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)} className="py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-sm text-rose-300 flex items-center justify-center gap-1.5">
                  <Trash2 className="w-4 h-4" /> {t('acc_delete', lang)}
                </button>
              ) : (
                <button
                  onClick={() => {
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
              {error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">{error}</div>}
              {info && <div className="text-xs text-emerald-300">{info}</div>}
              <button type="submit" className="w-full py-3 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-black font-black text-sm flex items-center justify-center gap-2">
                {mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                {mode === 'login' ? t('acc_login', lang) : t('acc_create', lang)}
              </button>
            </form>
            <div className="flex items-center gap-3 my-4 text-[10px] text-white/30 uppercase tracking-widest"><div className="flex-1 h-px bg-white/10" />{t('or', lang)}<div className="flex-1 h-px bg-white/10" /></div>
            <button onClick={() => { audioEngine.playPurchaseSuccess(); onPlayAsGuest(); }} className="w-full py-3 rounded-xl bg-white/5 border border-white/15 hover:border-violet-400/60 text-sm text-white font-semibold flex items-center justify-center gap-2">
              <Ghost className="w-4 h-4 text-violet-300" /> {t('acc_guest', lang)}
            </button>
            <p className="text-[10px] text-white/30 mt-3 text-center">{t('acc_local_note', lang)}</p>
          </>
        )}
      </div>
    </div>
  );
};
