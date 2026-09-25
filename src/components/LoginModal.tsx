import React, { useState, useEffect } from 'react';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  Settings,
  HelpCircle,
  Compass,
  Zap,
  Sliders,
  Trophy,
  Coins,
  Check,
  X,
  Shield,
  Sparkles,
  LogOut,
  Trash2,
  Key,
  AlertTriangle,
  Monitor,
  Smartphone,
  Globe,
  RefreshCw,
  Mail,
  Calendar,
  Clock,
  ChevronRight,
  Edit3,
} from 'lucide-react';
import { GameState, UserAccount, UserSession } from '../types';
import { audioEngine } from '../utils/audio';
import { setStoredLanguage, SUPPORTED_LANGUAGES, SupportedLanguage } from '../utils/i18n';

const ACCOUNTS_DB_KEY = 'TENZA_ACCOUNTS_DB';
const CURRENT_USER_KEY = 'TENZA_CURRENT_USER';

interface LoginModalProps {
  isOpen: boolean;
  currentUser?: string | null;
  gameState?: GameState;
  onLoginSuccess: (username: string, savedGameState?: Partial<GameState>) => void;
  onUsernameChange?: (newUsername: string) => void;
  onLogout?: () => void;
  onDeleteAccount?: () => void;
  onClose?: () => void;
  onOpenSettings?: () => void;
}

export const getStoredAccounts = (): Record<string, UserAccount> => {
  try {
    const raw = localStorage.getItem(ACCOUNTS_DB_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.error('Error reading accounts DB', e);
  }
  return {};
};

export const saveUserAccount = (account: UserAccount) => {
  try {
    const accounts = getStoredAccounts();
    accounts[account.username.toLowerCase()] = account;
    localStorage.setItem(ACCOUNTS_DB_KEY, JSON.stringify(accounts));
  } catch (e) {
    console.error('Error saving user account', e);
  }
};

export const deleteUserAccount = (username: string) => {
  try {
    const accounts = getStoredAccounts();
    delete accounts[username.toLowerCase()];
    localStorage.setItem(ACCOUNTS_DB_KEY, JSON.stringify(accounts));
    if (getStoredCurrentUser()?.toLowerCase() === username.toLowerCase()) {
      setStoredCurrentUser(null);
    }
    localStorage.removeItem('TENZA_HOVER_GAME_STATE');
  } catch (e) {
    console.error('Error deleting user account', e);
  }
};

export const getStoredCurrentUser = (): string | null => {
  return localStorage.getItem(CURRENT_USER_KEY);
};

export const setStoredCurrentUser = (username: string | null) => {
  if (username) {
    localStorage.setItem(CURRENT_USER_KEY, username);
  } else {
    localStorage.removeItem(CURRENT_USER_KEY);
  }
};

interface PasswordStrengthMeterProps {
  password: string;
  confirmPassword?: string;
  showConfirmMatch?: boolean;
}

const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
  confirmPassword,
  showConfirmMatch = false,
}) => {
  if (!password) return null;

  const hasLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasUpperLower = hasUpper && hasLower;
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const metCount = [hasLength, hasUpperLower, hasNumber, hasSpecial].filter(Boolean).length;

  let rating = {
    label: 'TRÈS FAIBLE',
    color: 'text-rose-400',
    bgColor: 'bg-rose-500/20 border-rose-500/40',
    barColor: 'bg-rose-500',
  };

  if (metCount === 2) {
    rating = {
      label: 'MOYEN',
      color: 'text-amber-400',
      bgColor: 'bg-amber-500/20 border-amber-500/40',
      barColor: 'bg-amber-500',
    };
  } else if (metCount === 3) {
    rating = {
      label: 'FORT',
      color: 'text-emerald-400',
      bgColor: 'bg-emerald-500/20 border-emerald-500/40',
      barColor: 'bg-emerald-400',
    };
  } else if (metCount === 4) {
    rating = {
      label: 'TRÈS FORT',
      color: 'text-cyan-300',
      bgColor: 'bg-cyan-500/20 border-cyan-500/40',
      barColor: 'bg-gradient-to-r from-emerald-400 to-cyan-400',
    };
  }

  const isMatch = showConfirmMatch && confirmPassword !== undefined && confirmPassword.length > 0;
  const passwordsMatch = isMatch && password === confirmPassword;

  return (
    <div className="mt-2.5 p-3 rounded-xl bg-slate-900/90 border border-purple-500/30 space-y-2.5 font-mono text-[11px] animate-fade-in shadow-inner">
      <div className="flex items-center justify-between">
        <span className="text-slate-400 uppercase text-[10px] font-bold flex items-center space-x-1.5">
          <Shield className="w-3.5 h-3.5 text-purple-400" />
          <span>FORCE DU MOT DE PASSE :</span>
        </span>
        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase tracking-wider ${rating.bgColor} ${rating.color}`}>
          {rating.label}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5 h-1.5">
        {[1, 2, 3, 4].map((step) => {
          const isActive = metCount >= step;
          return (
            <div
              key={step}
              className={`h-full rounded-full transition-all duration-300 ${
                isActive ? rating.barColor : 'bg-slate-800'
              }`}
            />
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-1.5 pt-1 text-[10px]">
        <div className={`flex items-center space-x-1.5 ${hasLength ? 'text-emerald-400 font-bold' : 'text-slate-500'}`}>
          {hasLength ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
          <span>8+ caractères ({password.length}/8)</span>
        </div>

        <div className={`flex items-center space-x-1.5 ${hasUpperLower ? 'text-emerald-400 font-bold' : 'text-slate-500'}`}>
          {hasUpperLower ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
          <span>Maj. & Min.</span>
        </div>

        <div className={`flex items-center space-x-1.5 ${hasNumber ? 'text-emerald-400 font-bold' : 'text-slate-500'}`}>
          {hasNumber ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
          <span>Au moins 1 chiffre</span>
        </div>

        <div className={`flex items-center space-x-1.5 ${hasSpecial ? 'text-emerald-400 font-bold' : 'text-slate-500'}`}>
          {hasSpecial ? <Check className="w-3 h-3 shrink-0" /> : <X className="w-3 h-3 shrink-0" />}
          <span>Caractère spécial (!@#$)</span>
        </div>
      </div>

      {isMatch && (
        <div className={`mt-1 pt-1.5 border-t border-white/10 flex items-center space-x-1.5 text-[10px] font-bold ${
          passwordsMatch ? 'text-emerald-400' : 'text-rose-400'
        }`}>
          {passwordsMatch ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Les mots de passe correspondent parfaitement.</span>
            </>
          ) : (
            <>
              <X className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>Les mots de passe ne correspondent pas encore.</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  currentUser,
  gameState,
  onLoginSuccess,
  onUsernameChange,
  onLogout,
  onDeleteAccount,
  onClose,
  onOpenSettings,
}) => {
  // Navigation for logged-in user dashboard
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'logout' | 'delete'>('profile');

  // Auth form states (when NOT logged in)
  const [isRegistering, setIsRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [country, setCountry] = useState('France');
  const [birthDate, setBirthDate] = useState('2000-01-01');
  const [acceptTerms, setAcceptTerms] = useState(true);
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Forgot password modal
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStep, setForgotStep] = useState<'input' | 'sending' | 'sent'>('input');
  const [showHelpModal, setShowHelpModal] = useState(false);

  // Profile Edit states
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAvatar, setEditAvatar] = useState('⚡');
  const [editLanguage, setEditLanguage] = useState('Français (FR)');
  const [editTimezone, setEditTimezone] = useState('UTC+01:00 Paris');

  // Security states
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [twoFactor, setTwoFactor] = useState(false);
  const [sessions, setSessions] = useState<UserSession[]>([
    {
      id: 'sess_1',
      device: 'PC Windows 11 (Tenza Client)',
      browser: 'Chrome Cyber 128.0',
      ip: '192.168.1.42 (Paris, FR)',
      lastActive: 'Actif maintenant',
      isCurrent: true,
    },
    {
      id: 'sess_2',
      device: 'Mobile Tenza App',
      browser: 'Safari Mobile 17.5',
      ip: '82.120.45.18 (Lyon, FR)',
      lastActive: 'Il y a 2 heures',
      isCurrent: false,
    },
  ]);

  // Account Deletion States
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteConfirmPassword, setDeleteConfirmPassword] = useState('');
  const [deleteTypedConfirm, setDeleteTypedConfirm] = useState('');
  const [deleteCountdown, setDeleteCountdown] = useState(5);
  const [isDeleteTimerRunning, setIsDeleteTimerRunning] = useState(false);

  // Preview tab
  const [activePreviewTab, setActivePreviewTab] = useState<string | null>(null);

  // Sync profile data when currentUser changes or modal opens
  useEffect(() => {
    if (isOpen) {
      audioEngine.playNotification();
      if (currentUser) {
        const accounts = getStoredAccounts();
        const acc = accounts[currentUser.toLowerCase()];
        if (acc) {
          setEditUsername(acc.username);
          setEditEmail(acc.email || `${acc.username.toLowerCase()}@tenza-hover.com`);
          setEditAvatar(acc.avatarUrl || '⚡');
          setEditLanguage(acc.language || 'Français (FR)');
          setEditTimezone(acc.timezone || 'UTC+01:00 Paris');
          setTwoFactor(acc.twoFactorEnabled || false);
          if (acc.sessions && acc.sessions.length > 0) {
            setSessions(acc.sessions);
          }
        } else {
          setEditUsername(currentUser);
          setEditEmail(`${currentUser.toLowerCase()}@tenza-hover.com`);
        }
      }
    }
  }, [isOpen, currentUser]);

  // Handle deletion countdown
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (deleteStep === 2 && deleteCountdown > 0) {
      setIsDeleteTimerRunning(true);
      timer = setInterval(() => {
        setDeleteCountdown((prev) => prev - 1);
      }, 1000);
    } else if (deleteCountdown === 0) {
      setIsDeleteTimerRunning(false);
    }
    return () => clearInterval(timer);
  }, [deleteStep, deleteCountdown]);

  if (!isOpen) return null;

  // Quick Guest Login
  const handleGuestLogin = () => {
    audioEngine.playPurchaseSuccess();
    const guestUser = username.trim() || `Pilote_${Math.floor(100 + Math.random() * 900)}`;
    setSuccessMessage(`Connexion réussie : Bienvenue ${guestUser} !`);
    setStoredCurrentUser(guestUser);
    setTimeout(() => {
      onLoginSuccess(guestUser, gameState);
    }, 400);
  };

  // Login / Register Form Submit
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const cleanUser = username.trim() || `Pilote_${Math.floor(100 + Math.random() * 900)}`;
    const accounts = getStoredAccounts();
    const key = cleanUser.toLowerCase();

    if (isRegistering) {
      if (!acceptTerms) {
        setErrorMessage('Vous devez accepter les conditions d\'utilisation.');
        audioEngine.playError();
        return;
      }
      if (password && password !== confirmPassword) {
        setErrorMessage('Les mots de passe ne correspondent pas.');
        audioEngine.playError();
        return;
      }
      if (password && password.length < 6) {
        setErrorMessage('Le mot de passe doit contenir au moins 6 caractères.');
        audioEngine.playError();
        return;
      }
      if (accounts[key]) {
        setErrorMessage('Un compte existe déjà avec ce nom. Connectez-vous !');
        audioEngine.playError();
        return;
      }

      const newAccount: UserAccount = {
        username: cleanUser,
        email: email || `${cleanUser.toLowerCase()}@tenza-hover.com`,
        password: password || '123456',
        passwordHash: password || '123456',
        createdAt: new Date().toLocaleDateString('fr-FR'),
        lastLoginAt: new Date().toLocaleDateString('fr-FR'),
        rememberMe,
        country,
        birthDate,
        gameState: gameState || {},
      };

      saveUserAccount(newAccount);
      if (rememberMe) setStoredCurrentUser(cleanUser);
      else setStoredCurrentUser(null);

      audioEngine.playPurchaseSuccess();
      setSuccessMessage('Compte créé avec succès ! Bienvenue dans TENZA Hover.');
      setTimeout(() => {
        onLoginSuccess(cleanUser, newAccount.gameState);
      }, 500);
    } else {
      const existing = accounts[key];
      if (!existing) {
        // Auto create account if not registered yet for seamless onboarding
        const autoAccount: UserAccount = {
          username: cleanUser,
          password: password || '123456',
          passwordHash: password || '123456',
          createdAt: new Date().toLocaleDateString('fr-FR'),
          lastLoginAt: new Date().toLocaleDateString('fr-FR'),
          rememberMe,
          gameState: gameState || {},
        };
        saveUserAccount(autoAccount);
        if (rememberMe) setStoredCurrentUser(cleanUser);

        audioEngine.playPurchaseSuccess();
        setSuccessMessage('Compte connecté avec succès !');
        setTimeout(() => {
          onLoginSuccess(cleanUser, autoAccount.gameState);
        }, 500);
        return;
      }

      if (password && existing.password && existing.password !== password && existing.passwordHash !== password) {
        setErrorMessage('Mot de passe incorrect. Veuillez réappuyer.');
        audioEngine.playError();
        return;
      }

      existing.lastLoginAt = new Date().toLocaleDateString('fr-FR');
      saveUserAccount(existing);

      if (rememberMe) setStoredCurrentUser(cleanUser);
      else setStoredCurrentUser(null);

      audioEngine.playPurchaseSuccess();
      setSuccessMessage(`Content de vous revoir, ${existing.username} !`);
      setTimeout(() => {
        onLoginSuccess(existing.username, existing.savedGameState || existing.gameState);
      }, 500);
    }
  };

  const handleOAuthClick = (provider: string) => {
    audioEngine.playButton();
    setErrorMessage('');
    setSuccessMessage(`Liaison OAuth ${provider} activée. Chargement du profil...`);

    const oauthUsername = `${provider}_User`;
    const accounts = getStoredAccounts();
    const existing = accounts[oauthUsername.toLowerCase()];
    if (!existing) {
      const oauthAcc: UserAccount = {
        username: oauthUsername,
        createdAt: new Date().toLocaleDateString('fr-FR'),
        lastLoginAt: new Date().toLocaleDateString('fr-FR'),
        rememberMe: true,
        gameState: gameState || {},
      };
      saveUserAccount(oauthAcc);
    }
    setStoredCurrentUser(oauthUsername);

    setTimeout(() => {
      onLoginSuccess(oauthUsername, existing?.savedGameState || existing?.gameState);
    }, 900);
  };

  const handleForgotPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) return;
    audioEngine.playButton();
    setForgotStep('sending');

    setTimeout(() => {
      audioEngine.playPurchaseSuccess();
      setForgotStep('sent');
      setSuccessMessage(`Lien de réinitialisation sécurisé envoyé à ${forgotEmail}.`);
    }, 1200);
  };

  // Profile Save with Username & Metadata Update
  const handleSaveProfile = () => {
    if (!currentUser) return;
    setErrorMessage('');
    setSuccessMessage('');

    const newUsername = editUsername.trim();
    if (!newUsername) {
      setErrorMessage('Le nom d\'utilisateur ne peut pas être vide.');
      audioEngine.playError();
      return;
    }
    if (newUsername.length < 2) {
      setErrorMessage('Le nom d\'utilisateur doit comporter au moins 2 caractères.');
      audioEngine.playError();
      return;
    }

    const accounts = getStoredAccounts();
    const oldKey = currentUser.toLowerCase();
    const newKey = newUsername.toLowerCase();
    const isRenaming = newKey !== oldKey;

    if (isRenaming && accounts[newKey]) {
      setErrorMessage(`Le nom d'utilisateur "${newUsername}" est déjà utilisé par un autre compte.`);
      audioEngine.playError();
      return;
    }

    audioEngine.playPurchaseSuccess();
    const oldAcc = accounts[oldKey] || {
      username: currentUser,
      password: '',
      createdAt: new Date().toLocaleDateString('fr-FR'),
      lastLoginAt: new Date().toLocaleDateString('fr-FR'),
      gameState: gameState || {},
    };

    const langCodeMap: Record<string, SupportedLanguage> = {
      'Français (FR)': 'fr',
      'English (US)': 'en',
      'Español (ES)': 'es',
      'Deutsch (DE)': 'de',
      '日本語 (JP)': 'ja',
      'fr': 'fr',
      'en': 'en',
      'es': 'es',
      'de': 'de',
      'ja': 'ja',
    };
    const mappedLangCode: SupportedLanguage = langCodeMap[editLanguage] || 'fr';
    setStoredLanguage(mappedLangCode);

    const updatedAcc: UserAccount = {
      ...oldAcc,
      username: newUsername,
      email: editEmail || `${newUsername.toLowerCase()}@tenza-hover.com`,
      avatarUrl: editAvatar,
      language: editLanguage,
      timezone: editTimezone,
    };

    if (isRenaming) {
      // Transfer account in database
      delete accounts[oldKey];
      accounts[newKey] = updatedAcc;
      try {
        localStorage.setItem(ACCOUNTS_DB_KEY, JSON.stringify(accounts));
        
        // Migrate game state save key
        const oldStorageKey = `TENZA_HOVER_SAVE_V1_${currentUser.toUpperCase()}`;
        const newStorageKey = `TENZA_HOVER_SAVE_V1_${newUsername.toUpperCase()}`;
        const existingSave = localStorage.getItem(oldStorageKey);
        if (existingSave) {
          localStorage.setItem(newStorageKey, existingSave);
          localStorage.removeItem(oldStorageKey);
        }
      } catch (e) {
        console.error('Error saving migrated account or save file', e);
      }

      setStoredCurrentUser(newUsername);
      if (onUsernameChange) {
        onUsernameChange(newUsername);
      } else {
        onLoginSuccess(newUsername, { ...(gameState || {}), language: mappedLangCode });
      }
      setSuccessMessage(`Nom d'utilisateur modifié avec succès : "${newUsername}" ! 🎉`);
    } else {
      saveUserAccount(updatedAcc);
      onLoginSuccess(newUsername, { ...(gameState || {}), language: mappedLangCode });
      setSuccessMessage('Profil mis à jour avec succès !');
    }

    setTimeout(() => {
      setSuccessMessage('');
    }, 3500);
  };

  // Change Password
  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const accounts = getStoredAccounts();
    const acc = accounts[currentUser.toLowerCase()];
    if (acc && acc.password && acc.password !== oldPassword) {
      setErrorMessage('L\'ancien mot de passe est incorrect.');
      audioEngine.playError();
      return;
    }
    if (newPassword.length < 6) {
      setErrorMessage('Le nouveau mot de passe doit faire au moins 6 caractères.');
      audioEngine.playError();
      return;
    }

    if (acc) {
      acc.password = newPassword;
      acc.passwordHash = newPassword;
      saveUserAccount(acc);
    }
    audioEngine.playPurchaseSuccess();
    setSuccessMessage('Mot de passe changé avec succès !');
    setOldPassword('');
    setNewPassword('');
    setTimeout(() => setSuccessMessage(''), 3000);
  };

  // Toggle 2FA
  const handleToggle2FA = () => {
    if (!currentUser) return;
    const accounts = getStoredAccounts();
    const acc = accounts[currentUser.toLowerCase()];
    const nextState = !twoFactor;
    setTwoFactor(nextState);
    if (acc) {
      acc.twoFactorEnabled = nextState;
      saveUserAccount(acc);
    }
    audioEngine.playNotification();
    setSuccessMessage(`Authentification 2FA ${nextState ? 'activée 🔒' : 'désactivée 🔓'}`);
    setTimeout(() => setSuccessMessage(''), 3000);
  };

  // Close session
  const handleCloseSession = (id: string) => {
    audioEngine.playButton();
    setSessions((prev) => prev.filter((s) => s.id !== id));
    setSuccessMessage('Session déconnectée avec succès.');
    setTimeout(() => setSuccessMessage(''), 3000);
  };

  const handleCloseAllSessions = () => {
    audioEngine.playError();
    setSessions((prev) => prev.filter((s) => s.isCurrent));
    setSuccessMessage('Toutes les autres sessions à distance ont été fermées.');
    setTimeout(() => setSuccessMessage(''), 3000);
  };

  // Logout current user
  const handleLogoutCurrent = () => {
    audioEngine.playNotification();
    setStoredCurrentUser(null);
    setSuccessMessage('Déconnexion réussie. Vous pouvez vous reconnecter.');
    if (onLogout) onLogout();
  };

  // Account Deletion Execution
  const handleFinalDeleteAccount = () => {
    if (!currentUser) return;
    audioEngine.playCrash();
    deleteUserAccount(currentUser);

    if (onDeleteAccount) {
      onDeleteAccount();
    } else if (onLogout) {
      onLogout();
    }

    setSuccessMessage('Compte et toutes les données associées ont été définitivement supprimés.');
    setDeleteStep(1);
    setDeleteConfirmPassword('');
    setDeleteTypedConfirm('');
  };

  const previewItems = [
    { id: 'monde', label: 'MONDE OUVERT', icon: Compass, title: 'Ville Futuriste TENZA City', desc: 'Un monde ouvert cybernétique de 400m x 400m avec 21 avenues, trafic IA, stations de charge, et zones secrètes.' },
    { id: 'hover', label: 'HOVERBOARD', icon: Zap, title: '12 Modèles Ultra-Performants', desc: 'Du Tenza Début au Titan Diamant 4D avec sustentation magnétique, phares LED personnalisables et autonavigation.' },
    { id: 'custom', label: 'PERSONNALISATION', icon: Sliders, title: 'Atelier & Tuning LED', desc: 'Personnalise les effets de néon, motifs de châssis, propulseurs plasma et phares haute visibilité.' },
    { id: 'defis', label: 'DÉFIS', icon: Trophy, title: 'Missions & Récompenses', desc: 'Relève des défis quotidiens de vitesse, récolte d\'orbes lumineuses et cascades pour gagner du Cash et des trophées.' },
    { id: 'eco', label: 'ÉCONOMIE', icon: Coins, title: 'Gestion de Batterie & Service', desc: 'Achète des chargeurs ultra-rapides, gère le niveau de batterie en station et répare ton châssis pour la compétition.' },
  ];

  const avatars = ['⚡', '🛸', '🏎️', '🤖', '👾', '🚀', '🔥', '💎', '🛡️', '👑'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md overflow-y-auto p-4 md:p-6 animate-fade-in font-sans select-none">
      {/* Background visual ambience */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-purple-900/40 via-black to-black pointer-events-none" />
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-500 via-purple-500 to-pink-500 shadow-[0_0_20px_#a855f7]" />

      <div className="relative w-full max-w-6xl min-h-[640px] rounded-3xl bg-slate-950/90 border border-purple-500/30 shadow-[0_0_80px_rgba(168,85,247,0.3)] overflow-hidden flex flex-col justify-between my-auto">
        
        {/* Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/50">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-purple-600 to-cyan-400 flex items-center justify-center font-black text-black text-xl shadow-[0_0_15px_#a855f7]">
              T
            </div>
            <div>
              <span className="font-black tracking-wider text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-cyan-300 to-white text-base uppercase">
                TENZA HOVER SYSTEM v3.5
              </span>
              {currentUser && (
                <div className="flex items-center space-x-2 text-[11px] font-mono text-cyan-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Connecté : {currentUser}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {onOpenSettings && (
              <button
                onClick={() => { audioEngine.playButton(); onOpenSettings(); }}
                className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-purple-500/20 hover:border-purple-400 text-white/70 hover:text-white flex items-center justify-center transition"
                title="Paramètres"
              >
                <Settings className="w-5 h-5" />
              </button>
            )}
            <button
              onClick={() => { audioEngine.playButton(); setShowHelpModal(true); }}
              className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-purple-500/20 hover:border-purple-400 text-white/70 hover:text-white flex items-center justify-center transition"
              title="Aide & Infos"
            >
              <HelpCircle className="w-5 h-5" />
            </button>
            {onClose && (
              <button
                onClick={() => { audioEngine.playButton(); onClose(); }}
                className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-red-500/20 hover:border-red-400 text-white/70 hover:text-white flex items-center justify-center transition"
                title="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Global Notifications inside modal */}
        {errorMessage && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-red-500/20 border border-red-500/50 text-red-300 text-xs font-mono text-center animate-shake flex items-center justify-center space-x-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-xs font-mono text-center flex items-center justify-center space-x-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* MAIN BODY: Check if LOGGED IN or NOT LOGGED IN */}
        {currentUser ? (
          /* ==================================================== */
          /* LOGGED IN USER: AAA ACCOUNT DASHBOARD & SECURITY PANEL */
          /* ==================================================== */
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 p-6 md:p-8 gap-6">
            
            {/* Sidebar Navigation */}
            <div className="lg:col-span-3 space-y-2">
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 mb-4 flex items-center justify-between">
                <div className="flex items-center space-x-3 overflow-hidden">
                  <div className="w-12 h-12 rounded-xl bg-purple-600/30 border border-purple-400 flex items-center justify-center text-2xl shadow-[0_0_15px_#a855f7] shrink-0">
                    {editAvatar}
                  </div>
                  <div className="overflow-hidden">
                    <h4 className="font-extrabold text-white text-sm truncate">{currentUser}</h4>
                    <span className="text-[10px] font-mono text-slate-400">PILOTE CERTIFIÉ</span>
                  </div>
                </div>
                <button
                  onClick={handleLogoutCurrent}
                  className="p-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 hover:text-amber-200 transition shrink-0 ml-2"
                  title="Déconnexion du compte"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={() => { audioEngine.playButton(); setActiveTab('profile'); }}
                className={`w-full p-3.5 rounded-xl border flex items-center space-x-3 text-xs font-bold transition text-left cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-purple-600/30 border-purple-400 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <User className="w-4 h-4 text-purple-400" />
                <span>MON PROFIL & APPAREIL</span>
              </button>

              <button
                onClick={() => { audioEngine.playButton(); setActiveTab('security'); }}
                className={`w-full p-3.5 rounded-xl border flex items-center space-x-3 text-xs font-bold transition text-left cursor-pointer ${
                  activeTab === 'security'
                    ? 'bg-purple-600/30 border-purple-400 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <Shield className="w-4 h-4 text-cyan-400" />
                <span>SÉCURITÉ & SESSIONS</span>
              </button>

              <button
                onClick={() => { audioEngine.playButton(); setActiveTab('logout'); }}
                className={`w-full p-3.5 rounded-xl border flex items-center space-x-3 text-xs font-bold transition text-left cursor-pointer ${
                  activeTab === 'logout'
                    ? 'bg-purple-600/30 border-purple-400 text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <LogOut className="w-4 h-4 text-amber-400" />
                <span>DÉCONNEXION DE COMPTE</span>
              </button>

              <button
                onClick={() => { audioEngine.playButton(); setActiveTab('delete'); }}
                className={`w-full p-3.5 rounded-xl border flex items-center space-x-3 text-xs font-bold transition text-left cursor-pointer ${
                  activeTab === 'delete'
                    ? 'bg-red-600/30 border-red-500 text-red-300 shadow-[0_0_20px_rgba(239,68,68,0.3)]'
                    : 'bg-red-500/5 border-red-500/20 text-red-400 hover:bg-red-500/15'
                }`}
              >
                <Trash2 className="w-4 h-4 text-red-400" />
                <span>SUPPRIMER LE COMPTE</span>
              </button>
            </div>

            {/* Main Tab Content */}
            <div className="lg:col-span-9 bg-black/50 border border-purple-500/30 rounded-2xl p-6 overflow-y-auto max-h-[480px]">
              
              {/* TAB 1: PROFILE & GAME STATS */}
              {activeTab === 'profile' && (
                <div className="space-y-6">
                  <div className="border-b border-white/10 pb-4 flex items-center justify-between">
                    <div>
                      <h3 className="text-xl font-extrabold text-white uppercase">Tableau de Bord du Pilote</h3>
                      <p className="text-xs font-mono text-slate-400">Gérez vos informations personnelles et vos préférences.</p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-400/30 text-cyan-300 text-xs font-mono">
                      Compte Certifié Cloud
                    </span>
                  </div>

                  {/* Stats Cards Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                    <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/30">
                      <div className="flex items-center space-x-2 text-purple-400 text-xs">
                        <Coins className="w-4 h-4" />
                        <span>Crédits</span>
                      </div>
                      <p className="text-lg font-black text-amber-300 mt-1">${gameState?.money?.toLocaleString() || 0}</p>
                    </div>

                    <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/30">
                      <div className="flex items-center space-x-2 text-cyan-400 text-xs">
                        <Compass className="w-4 h-4" />
                        <span>Distance</span>
                      </div>
                      <p className="text-lg font-black text-cyan-300 mt-1">{gameState?.totalOdometerKm?.toFixed(1) || 0} km</p>
                    </div>

                    <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/30">
                      <div className="flex items-center space-x-2 text-pink-400 text-xs">
                        <Zap className="w-4 h-4" />
                        <span>Hoverboard</span>
                      </div>
                      <p className="text-xs font-extrabold text-white mt-1.5 truncate">
                        Modèle N°{(gameState?.selectedHoverboard || 0) + 1}
                      </p>
                    </div>

                    <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/30">
                      <div className="flex items-center space-x-2 text-emerald-400 text-xs">
                        <Trophy className="w-4 h-4" />
                        <span>Succès</span>
                      </div>
                      <p className="text-lg font-black text-emerald-300 mt-1">
                        {gameState?.unlockedAchievements?.length || 0} / 8
                      </p>
                    </div>
                  </div>

                  {/* Avatar Selection */}
                  <div>
                    <label className="block text-xs font-mono uppercase text-slate-400 font-bold mb-2">
                      Choisir un Avatar Cyber
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {avatars.map((av) => (
                        <button
                          key={av}
                          onClick={() => setEditAvatar(av)}
                          className={`w-10 h-10 rounded-xl text-xl flex items-center justify-center transition ${
                            editAvatar === av
                              ? 'bg-purple-600 border-2 border-cyan-400 scale-110 shadow-[0_0_15px_#a855f7]'
                              : 'bg-white/5 border border-white/10 hover:bg-white/15'
                          }`}
                        >
                          {av}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* User details inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2 bg-purple-950/20 border border-purple-500/30 rounded-2xl p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block text-[11px] font-mono uppercase text-cyan-300 font-bold flex items-center space-x-1.5">
                          <Edit3 className="w-3.5 h-3.5 text-cyan-400" />
                          <span>Nom d'utilisateur / Pseudo du Pilote</span>
                        </label>
                        <span className="text-[10px] font-mono text-purple-300 bg-purple-500/20 px-2 py-0.5 rounded-md border border-purple-500/30">
                          {editUsername.trim().length} / 24 car.
                        </span>
                      </div>
                      
                      <div className="flex items-center space-x-2">
                        <div className="relative flex-1">
                          <input
                            type="text"
                            value={editUsername}
                            onChange={(e) => setEditUsername(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleSaveProfile();
                              }
                            }}
                            placeholder="Entrez votre nouveau nom d'utilisateur..."
                            maxLength={24}
                            className="w-full px-3.5 py-2.5 bg-slate-900/90 border border-cyan-500/40 focus:border-cyan-300 rounded-xl text-white text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-cyan-400/40 transition shadow-inner"
                          />
                          {editUsername.trim() !== currentUser && editUsername.trim().length >= 2 && (
                            <span className="absolute right-3 top-2.5 text-[10px] font-mono font-bold text-amber-300 bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 rounded animate-pulse">
                              Non enregistré
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={handleSaveProfile}
                          disabled={!editUsername.trim() || editUsername.trim() === currentUser}
                          className={`px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider font-mono transition flex items-center space-x-1.5 shrink-0 ${
                            editUsername.trim() && editUsername.trim() !== currentUser
                              ? 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-[0_0_15px_rgba(6,182,212,0.5)] cursor-pointer'
                              : 'bg-white/5 border border-white/10 text-white/40 cursor-not-allowed'
                          }`}
                          title="Valider le nouveau nom d'utilisateur"
                        >
                          <Check className="w-4 h-4" />
                          <span className="hidden sm:inline">Renommer</span>
                        </button>
                      </div>

                      <p className="text-[10px] font-mono text-slate-400">
                        ✨ Ce pseudo identifie votre compte, vos records, votre carte d'assurance et vos classements.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                        Adresse E-mail
                      </label>
                      <input
                        type="email"
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-purple-500/30 rounded-xl text-white text-xs font-mono focus:outline-none focus:border-purple-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                        Langue d'affichage
                      </label>
                      <select
                        value={editLanguage}
                        onChange={(e) => setEditLanguage(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-purple-500/30 rounded-xl text-white text-xs font-mono focus:outline-none focus:border-purple-400"
                      >
                        <option value="Français (FR)">Français (FR)</option>
                        <option value="English (US)">English (US)</option>
                        <option value="Español (ES)">Español (ES)</option>
                        <option value="Deutsch (DE)">Deutsch (DE)</option>
                        <option value="日本語 (JP)">日本語 (JP)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                        Fuseau Horaire
                      </label>
                      <select
                        value={editTimezone}
                        onChange={(e) => setEditTimezone(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-900 border border-purple-500/30 rounded-xl text-white text-xs font-mono focus:outline-none focus:border-purple-400"
                      >
                        <option value="UTC+01:00 Paris">UTC+01:00 Paris</option>
                        <option value="UTC+00:00 London">UTC+00:00 London</option>
                        <option value="UTC-05:00 New York">UTC-05:00 New York</option>
                        <option value="UTC+09:00 Tokyo">UTC+09:00 Tokyo</option>
                      </select>
                    </div>
                  </div>

                  <div className="pt-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handleLogoutCurrent}
                      className="px-4 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold text-xs uppercase tracking-wider transition flex items-center space-x-2"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Se Déconnecter</span>
                    </button>
                    <button
                      onClick={handleSaveProfile}
                      className="px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase tracking-wider shadow-[0_0_15px_#a855f7] transition"
                    >
                      Enregistrer le Profil
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: SECURITY & SESSIONS */}
              {activeTab === 'security' && (
                <div className="space-y-6">
                  <div className="border-b border-white/10 pb-4">
                    <h3 className="text-xl font-extrabold text-white uppercase">Sécurité du Compte & Sessions</h3>
                    <p className="text-xs font-mono text-slate-400">Modifiez votre mot de passe et gérez vos appareils connectés.</p>
                  </div>

                  {/* Change Password Form */}
                  <form onSubmit={handleChangePassword} className="space-y-3 bg-white/5 p-4 rounded-xl border border-white/10">
                    <h4 className="text-sm font-bold text-white uppercase flex items-center space-x-2">
                      <Key className="w-4 h-4 text-purple-400" />
                      <span>Modifier le Mot de passe</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold mb-1">
                          Ancien mot de passe
                        </label>
                        <input
                          type="password"
                          value={oldPassword}
                          onChange={(e) => setOldPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3 py-2 bg-slate-900 border border-purple-500/30 rounded-xl text-white text-xs font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-400 font-bold mb-1">
                          Nouveau mot de passe
                        </label>
                        <input
                          type="password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full px-3 py-2 bg-slate-900 border border-purple-500/30 rounded-xl text-white text-xs font-mono"
                        />
                      </div>
                    </div>

                    {newPassword.length > 0 && (
                      <PasswordStrengthMeter password={newPassword} />
                    )}

                    <div className="text-right pt-1">
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs uppercase"
                      >
                        Changer le Mot de Passe
                      </button>
                    </div>
                  </form>

                  {/* 2FA Toggle */}
                  <div className="p-4 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-white uppercase flex items-center space-x-2">
                        <Shield className="w-4 h-4 text-cyan-400" />
                        <span>Double Authentification (2FA)</span>
                      </h4>
                      <p className="text-xs text-slate-400 mt-0.5">Renforce la sécurité lors de vos connexions sur de nouveaux navigateurs.</p>
                    </div>
                    <button
                      onClick={handleToggle2FA}
                      className={`px-4 py-2 rounded-xl text-xs font-bold uppercase transition ${
                        twoFactor
                          ? 'bg-emerald-500 text-black shadow-[0_0_15px_#10b981]'
                          : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      {twoFactor ? 'Activé 🔒' : 'Désactivé 🔓'}
                    </button>
                  </div>

                  {/* Active Sessions List */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-white uppercase flex items-center space-x-2">
                        <Monitor className="w-4 h-4 text-pink-400" />
                        <span>Appareils & Sessions Ouvertes ({sessions.length})</span>
                      </h4>
                      {sessions.length > 1 && (
                        <button
                          onClick={handleCloseAllSessions}
                          className="text-xs font-mono text-red-400 hover:text-red-300 underline"
                        >
                          Déconnecter les autres appareils
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="p-3 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-between text-xs font-mono"
                        >
                          <div className="flex items-center space-x-3">
                            {s.device.includes('Mobile') ? (
                              <Smartphone className="w-5 h-5 text-purple-400 shrink-0" />
                            ) : (
                              <Monitor className="w-5 h-5 text-cyan-400 shrink-0" />
                            )}
                            <div>
                              <p className="text-white font-bold">{s.device} {s.isCurrent && <span className="text-emerald-400 text-[10px] ml-1">(Cet appareil)</span>}</p>
                              <p className="text-slate-400 text-[11px]">{s.browser} • IP: {s.ip}</p>
                            </div>
                          </div>

                          {!s.isCurrent && (
                            <button
                              onClick={() => handleCloseSession(s.id)}
                              className="px-3 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-[11px]"
                            >
                              Fermer
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: LOGOUT */}
              {activeTab === 'logout' && (
                <div className="space-y-6 text-center py-6">
                  <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 mx-auto shadow-[0_0_30px_rgba(245,158,11,0.3)]">
                    <LogOut className="w-8 h-8" />
                  </div>

                  <div>
                    <h3 className="text-2xl font-black text-white uppercase">Déconnexion de TENZA</h3>
                    <p className="text-xs font-mono text-slate-400 max-w-md mx-auto mt-2">
                      Vos données et votre progression locale sont enregistrées sur le compte. Vous pourrez vous reconnecter à tout moment.
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
                    <button
                      onClick={handleLogoutCurrent}
                      className="w-full sm:w-auto px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-extrabold text-xs uppercase tracking-wider shadow-[0_0_20px_rgba(245,158,11,0.4)] transition"
                    >
                      Se Déconnecter
                    </button>

                    <button
                      onClick={() => {
                        handleCloseAllSessions();
                        handleLogoutCurrent();
                      }}
                      className="w-full sm:w-auto px-6 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white font-bold text-xs uppercase transition"
                    >
                      Déconnecter Tous les Appareils
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: DELETE ACCOUNT */}
              {activeTab === 'delete' && (
                <div className="space-y-6">
                  <div className="border-b border-red-500/30 pb-4">
                    <h3 className="text-xl font-black text-red-500 uppercase flex items-center space-x-2">
                      <AlertTriangle className="w-5 h-5 text-red-500 animate-pulse" />
                      <span>Suppression Définitive du Compte</span>
                    </h3>
                    <p className="text-xs font-mono text-slate-400">
                      Zone à haut risque. Cette action est irréversible.
                    </p>
                  </div>

                  {deleteStep === 1 ? (
                    <div className="space-y-4 bg-red-950/30 border border-red-500/40 p-5 rounded-2xl text-xs font-mono">
                      <div className="text-red-300 space-y-2">
                        <p className="font-bold text-sm text-red-400">⚠️ AVERTISSEMENT DE DESTRUCTION :</p>
                        <p>En supprimant votre compte TENZA, vous perdrez définitivement :</p>
                        <ul className="list-disc pl-5 space-y-1 text-slate-300">
                          <li>Toute votre progression en kilomètres et vos statistiques de pilote</li>
                          <li>Vos {gameState?.money?.toLocaleString() || 0}$ de crédits accumulés</li>
                          <li>Tous vos hoverboards débloqués dans le garage</li>
                          <li>Vos succès, trophées et badges de profil</li>
                          <li>Votre historique de connexions et paramètres personnalisés</li>
                        </ul>
                      </div>

                      <div className="pt-4 flex justify-end">
                        <button
                          onClick={() => {
                            audioEngine.playError();
                            setDeleteStep(2);
                            setDeleteCountdown(5);
                          }}
                          className="px-6 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-extrabold uppercase tracking-wider shadow-[0_0_20px_rgba(239,68,68,0.5)] transition"
                        >
                          Je Comprends, Continuer la Suppression
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4 bg-red-950/40 border-2 border-red-500 p-6 rounded-2xl font-mono text-xs">
                      <div className="text-center space-y-2">
                        <h4 className="text-lg font-black text-white uppercase">CONFIRMATION FINALE REQUISE</h4>
                        <p className="text-slate-300">
                          Tapez <strong className="text-red-400 font-black">SUPPRIMER MON COMPTE</strong> ci-dessous pour débloquer le bouton.
                        </p>
                      </div>

                      <div>
                        <input
                          type="text"
                          value={deleteTypedConfirm}
                          onChange={(e) => setDeleteTypedConfirm(e.target.value)}
                          placeholder="SUPPRIMER MON COMPTE"
                          className="w-full px-4 py-3 bg-black border border-red-500/60 rounded-xl text-center text-red-400 font-extrabold text-sm focus:outline-none focus:border-red-400"
                        />
                      </div>

                      <div className="flex items-center justify-between pt-2">
                        <button
                          onClick={() => setDeleteStep(1)}
                          className="px-4 py-2 rounded-xl bg-white/10 text-slate-300 font-bold"
                        >
                          Annuler
                        </button>

                        <button
                          disabled={isDeleteTimerRunning || deleteTypedConfirm.trim() !== 'SUPPRIMER MON COMPTE'}
                          onClick={handleFinalDeleteAccount}
                          className={`px-6 py-3 rounded-xl font-extrabold uppercase tracking-wider transition ${
                            isDeleteTimerRunning || deleteTypedConfirm.trim() !== 'SUPPRIMER MON COMPTE'
                              ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-white/5'
                              : 'bg-red-600 hover:bg-red-500 text-white shadow-[0_0_30px_rgba(239,68,68,0.8)] cursor-pointer'
                          }`}
                        >
                          {isDeleteTimerRunning
                            ? `Attente de Sécurité (${deleteCountdown}s)...`
                            : 'CONFIRMER LA SUPPRESSION DÉFINITIVE'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        ) : (
          /* ==================================================== */
          /* NOT LOGGED IN USER: LOGIN & REGISTER PANEL           */
          /* ==================================================== */
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 p-6 md:p-10 gap-8 items-center">
            
            {/* Left Column: Brand Hero Banner */}
            <div className="lg:col-span-7 flex flex-col justify-between h-full space-y-6">
              <div className="space-y-4">
                <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-purple-500/10 border border-purple-400/30 text-purple-300 text-xs font-mono font-bold">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
                  <span>EXPÉRIENCE CYBERPUNK AAA</span>
                </div>

                <div className="space-y-1">
                  <h1 className="text-5xl md:text-6xl font-black italic tracking-tighter text-white drop-shadow-[0_0_25px_rgba(168,85,247,0.6)]">
                    TENZA
                  </h1>
                  <h2 className="text-3xl md:text-4xl font-extrabold tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-pink-400 to-cyan-300">
                    HOVER
                  </h2>
                </div>

                <p className="text-lg md:text-xl font-mono font-bold tracking-widest text-slate-300 uppercase space-x-2">
                  <span className="text-cyan-400">EXPLORE.</span>
                  <span className="text-purple-400">ROULE.</span>
                  <span className="text-pink-400">DEVIENS LA LÉGENDE.</span>
                </p>

                <p className="text-sm text-slate-400 max-w-md leading-relaxed">
                  Connecte-toi à ton profil pilote pour sauvegarder ta progression, débloquer les 12 modèles d'hoverboards et défier le trafic urbain.
                </p>
              </div>

              {/* PEGI 3 Badge */}
              <div className="flex items-center space-x-4 pt-4">
                <div className="w-14 h-16 bg-lime-500 text-black font-black flex flex-col items-center justify-center rounded border-2 border-white shadow-md">
                  <span className="text-2xl leading-none">3</span>
                  <span className="text-[8px] tracking-tighter">www.pegi.info</span>
                </div>
                <div className="text-xs text-slate-400 font-mono">
                  <p className="text-slate-200 font-bold">TENZA Interactive Studios</p>
                  <p>Sauvegarde cloud et synchronisation en temps réel.</p>
                </div>
              </div>
            </div>

            {/* Right Column: Login & Register Form Panel */}
            <div className="lg:col-span-5 bg-black/60 backdrop-blur-2xl border border-purple-500/40 rounded-3xl p-6 md:p-8 shadow-[0_0_50px_rgba(168,85,247,0.2)] flex flex-col justify-center relative">
              
              <div className="text-center mb-5">
                <div className="inline-flex w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-600 to-pink-500 items-center justify-center text-white font-black text-2xl shadow-[0_0_20px_#a855f7] mb-3">
                  T
                </div>
                <h3 className="text-2xl font-black uppercase text-white tracking-wider">
                  {isRegistering ? 'CRÉATION DE COMPTE' : 'CONNEXION'}
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-1">
                  {isRegistering
                    ? 'Crée ton profil pilote pour commencer ton aventure'
                    : 'Connecte-toi pour continuer ton aventure'}
                </p>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                    Nom d'utilisateur (Pseudo)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                      <User className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Pilote_Tenza"
                      className="w-full pl-9 pr-4 py-2.5 bg-slate-900/80 border border-purple-500/30 rounded-xl text-white text-xs focus:outline-none focus:border-purple-400 transition font-mono"
                    />
                  </div>
                </div>

                {isRegistering && (
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                      Adresse E-mail
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="pilote@tenza-hover.com"
                        className="w-full pl-9 pr-4 py-2.5 bg-slate-900/80 border border-purple-500/30 rounded-xl text-white text-xs focus:outline-none focus:border-purple-400 transition font-mono"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                    Mot de passe
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-9 pr-9 py-2.5 bg-slate-900/80 border border-purple-500/30 rounded-xl text-white text-xs focus:outline-none focus:border-purple-400 transition font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isRegistering && (
                  <div>
                    <label className="block text-[11px] font-mono uppercase text-slate-400 font-bold mb-1">
                      Confirmer le mot de passe
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-purple-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full pl-9 pr-9 py-2.5 bg-slate-900/80 border border-purple-500/30 rounded-xl text-white text-xs focus:outline-none focus:border-purple-400 transition font-mono"
                      />
                    </div>
                  </div>
                )}

                {/* Real-time Password Strength Meter */}
                {isRegistering && password.length > 0 && (
                  <PasswordStrengthMeter
                    password={password}
                    confirmPassword={confirmPassword}
                    showConfirmMatch={true}
                  />
                )}

                {/* Options Row */}
                {!isRegistering ? (
                  <div className="flex items-center justify-between text-xs font-mono">
                    <label className="flex items-center space-x-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-slate-700 text-purple-600 focus:ring-purple-500 bg-slate-900"
                      />
                      <span>Se souvenir de moi</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep('input');
                        setShowForgotModal(true);
                      }}
                      className="text-purple-400 hover:text-purple-300 underline"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2 text-[11px] font-mono">
                    <label className="flex items-center space-x-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptTerms}
                        onChange={(e) => setAcceptTerms(e.target.checked)}
                        className="rounded border-slate-700 text-purple-600 focus:ring-purple-500 bg-slate-900"
                      />
                      <span>J'accepte les conditions et la politique de confidentialité TENZA.</span>
                    </label>
                  </div>
                )}

                {/* Primary Submit Button */}
                <button
                  type="submit"
                  onClick={() => audioEngine.playButton()}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-purple-700 hover:from-purple-500 hover:to-pink-500 text-white font-extrabold uppercase text-xs tracking-wider shadow-[0_0_25px_rgba(168,85,247,0.5)] transition-all hover:scale-[1.01] active:scale-[0.99] cursor-pointer mt-2"
                >
                  {isRegistering ? 'CRÉER MON COMPTE' : 'SE CONNECTER'}
                </button>

                {!isRegistering && (
                  <button
                    type="button"
                    onClick={handleGuestLogin}
                    className="w-full py-2.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 font-bold uppercase text-[11px] tracking-wider transition-all cursor-pointer flex items-center justify-center space-x-2"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
                    <span>JOUER SANS COMPTE (MODE INVITÉ)</span>
                  </button>
                )}
              </form>

              {/* Divider */}
              <div className="relative my-4">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-white/10" />
                </div>
                <div className="relative flex justify-center text-[10px] uppercase font-mono">
                  <span className="bg-slate-950 px-3 text-slate-500">OU VIA VOS COMPTES</span>
                </div>
              </div>

              {/* OAuth Buttons */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleOAuthClick('Google')}
                  className="py-2 px-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-[11px] flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>GOOGLE</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOAuthClick('Microsoft')}
                  className="py-2 px-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-[11px] flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 23 23">
                    <path fill="#f35325" d="M1 1h10v10H1z" />
                    <path fill="#81bc06" d="M12 1h10v10H12z" />
                    <path fill="#05a6f0" d="M1 12h10v10H1z" />
                    <path fill="#ffba08" d="M12 12h10v10H12z" />
                  </svg>
                  <span>MICROSOFT</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOAuthClick('Apple')}
                  className="py-2 px-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-[11px] flex items-center justify-center space-x-1.5 transition cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5 fill-current text-white" viewBox="0 0 170 170">
                    <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.34.13-9.14-1.92-14.4-6.15-3.58-3.03-7.61-7.92-12.09-14.67-6.28-9.47-11.31-20.03-15.08-31.69-3.77-11.66-5.66-22.84-5.66-33.53 0-15.03 3.75-27.42 11.25-37.17 7.5-9.75 16.98-14.68 28.44-14.79 4.34 0 9.27 1.13 14.79 3.39 5.52 2.26 9.4 3.39 11.64 3.39 1.85 0 5.86-1.18 12.03-3.53 6.17-2.35 11.13-3.44 14.88-3.26 11.05.78 20.12 4.88 27.22 12.3 2.18 2.26 4.12 4.58 5.83 6.96-10.99 6.64-16.37 15.82-16.14 27.53.23 10.23 4.23 18.66 12.02 25.3 4.22 3.6 8.92 6.06 14.1 7.38-2.61 7.63-6.07 15.22-10.38 22.77zM119.22 31.84c0-7.39 2.72-14.47 8.16-21.25 5.44-6.78 12.22-10.59 20.34-11.43.18 1.13.27 2.12.27 2.97 0 7.39-2.78 14.54-8.34 21.45-5.56 6.91-12.33 10.7-20.31 11.38-.06-.82-.12-1.86-.12-3.12z" />
                  </svg>
                  <span>APPLE</span>
                </button>
              </div>

              {/* Toggle Register / Login */}
              <div className="mt-5 text-center text-xs font-mono">
                <span className="text-slate-400">
                  {isRegistering ? 'Déjà un compte ?' : 'Pas encore de compte ?'}
                </span>{' '}
                <button
                  type="button"
                  onClick={() => {
                    audioEngine.playButton();
                    setIsRegistering(!isRegistering);
                    setErrorMessage('');
                    setSuccessMessage('');
                  }}
                  className="text-purple-400 hover:text-purple-300 font-extrabold underline uppercase ml-1"
                >
                  {isRegistering ? 'SE CONNECTER' : 'CRÉER UN COMPTE'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Feature Preview Navigation Bar */}
        <div className="px-6 py-3 bg-black/80 border-t border-white/10 flex flex-wrap items-center justify-around gap-2 text-xs font-mono">
          {previewItems.map((item) => {
            const Icon = item.icon;
            const isSelected = activePreviewTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  audioEngine.playButton();
                  setActivePreviewTab(isSelected ? null : item.id);
                }}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl border transition ${
                  isSelected
                    ? 'bg-purple-600/30 border-purple-400 text-purple-300 shadow-[0_0_15px_#a855f7]'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-white hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5 text-purple-400" />
                <span className="font-bold">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Preview Info Modal */}
        {activePreviewTab && (
          <div className="p-4 bg-purple-950/90 border-t border-purple-400/40 text-xs font-mono text-slate-200 flex items-center justify-between animate-fade-in">
            {(() => {
              const item = previewItems.find((p) => p.id === activePreviewTab);
              if (!item) return null;
              return (
                <div className="flex items-center justify-between w-full">
                  <div>
                    <span className="font-bold text-purple-300 text-sm uppercase mr-2">{item.title}:</span>
                    <span>{item.desc}</span>
                  </div>
                  <button
                    onClick={() => setActivePreviewTab(null)}
                    className="ml-4 text-purple-400 hover:text-white font-bold"
                  >
                    [Fermer]
                  </button>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in font-sans">
          <div className="bg-slate-950 border border-purple-500/50 rounded-3xl p-6 md:p-8 max-w-md w-full space-y-5 shadow-[0_0_50px_rgba(168,85,247,0.3)] relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-400 via-purple-500 to-pink-500" />
            
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2 text-purple-400 font-mono text-xs uppercase font-bold">
                <Key className="w-4 h-4 text-cyan-400" />
                <span>RÉINITIALISATION DE SÉCURITÉ</span>
              </div>
              <button
                onClick={() => setShowForgotModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {forgotStep === 'input' && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-2">
                  <h3 className="text-xl font-black text-white uppercase">Mot de passe oublié ?</h3>
                  <p className="text-xs text-slate-300 leading-relaxed font-mono">
                    Entrez l'adresse e-mail associée à votre compte pilote TENZA pour recevoir un lien de réinitialisation sécurisé.
                  </p>
                </div>

                <div className="relative">
                  <Mail className="absolute left-3 top-3 w-4 h-4 text-purple-400" />
                  <input
                    type="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="pilote@tenza-hover.com"
                    required
                    className="w-full pl-9 pr-4 py-2.5 bg-slate-900 border border-purple-500/40 rounded-xl text-white text-xs font-mono focus:outline-none focus:border-purple-300"
                  />
                </div>

                <div className="flex justify-end space-x-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-4 py-2 rounded-xl bg-white/10 text-slate-300 text-xs font-mono font-bold hover:bg-white/20"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-black text-xs uppercase tracking-wider shadow-[0_0_15px_#a855f7]"
                  >
                    Envoyer le Lien
                  </button>
                </div>
              </form>
            )}

            {forgotStep === 'sending' && (
              <div className="py-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-full border-2 border-purple-400 border-t-transparent animate-spin mx-auto" />
                <p className="text-xs font-mono text-purple-300 uppercase tracking-widest font-bold">
                  Génération du jeton de réinitialisation...
                </p>
              </div>
            )}

            {forgotStep === 'sent' && (
              <div className="space-y-4 text-center py-2 animate-fade-in">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 flex items-center justify-center text-emerald-400 mx-auto shadow-[0_0_25px_rgba(16,185,129,0.3)]">
                  <Check className="w-7 h-7" />
                </div>

                <div className="space-y-2">
                  <h4 className="text-lg font-black text-white uppercase">E-mail de Récupération Envoyé !</h4>
                  <p className="text-xs font-mono text-slate-300 leading-relaxed">
                    Un lien temporaire de réinitialisation sécurisé a été généré et transmis à :
                  </p>
                  <p className="text-xs font-mono font-bold text-cyan-300 bg-cyan-950/60 p-2 rounded-xl border border-cyan-500/30">
                    {forgotEmail}
                  </p>
                </div>

                <div className="p-3 bg-purple-950/40 border border-purple-500/30 rounded-xl text-[11px] font-mono text-purple-300 text-left space-y-1">
                  <p className="font-bold text-white flex items-center space-x-1.5">
                    <Shield className="w-3.5 h-3.5 text-purple-400" />
                    <span>Instructions de sécurité :</span>
                  </p>
                  <p>1. Cliquez sur le lien reçu dans les 15 minutes.</p>
                  <p>2. Définissez un nouveau mot de passe fort (min 6 caractères).</p>
                  <p>3. Reconnectez-vous à votre portail TENZA Hover.</p>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setForgotStep('input')}
                    className="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-mono font-bold"
                  >
                    Renvoyer un autre e-mail
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-black uppercase tracking-wider shadow-[0_0_15px_#a855f7]"
                  >
                    Retour à la Connexion
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Help Modal */}
      {showHelpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="bg-slate-900 border border-purple-500/40 rounded-2xl p-6 max-w-md w-full space-y-4 text-xs font-mono text-slate-300">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h3 className="text-base font-bold text-white uppercase">Aide & Guide du Pilote</h3>
              <button onClick={() => setShowHelpModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p><strong className="text-purple-400">Sauvegarde Automatique:</strong> Tous vos crédits, modèles débloqués, statistiques et position sont enregistrés sur votre nom de compte.</p>
            <p><strong className="text-cyan-400">Changer de Compte / Déconnexion:</strong> Cliquez sur "Changer de Compte" dans le menu rapide pour accéder à votre profil, vos appareils connectés ou votre sécurité.</p>
            <p><strong className="text-red-400">Suppression du Compte:</strong> Vous pouvez à tout moment supprimer votre compte et toutes vos données en toute sécurité avec confirmation double.</p>
            <div className="text-right pt-2">
              <button
                onClick={() => setShowHelpModal(false)}
                className="px-4 py-2 rounded-xl bg-purple-600 text-white font-bold"
              >
                Compris !
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
