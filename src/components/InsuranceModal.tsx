import React, { useState, useMemo } from 'react';
import { X, Banknote, Lock, ShieldCheck, ShieldAlert, Zap, Sparkles, Check, AlertCircle, ArrowRight, DollarSign, Clock, RefreshCw, Award, History, FileText, CheckCircle2, XCircle, User, Users, Receipt, BarChart3, TrendingUp } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { GameState, HOVERBOARD_MODELS, SubscriptionPaymentRecord } from '../types';
import { INSURANCE_PLANS, InsurancePlan, getDiscountedItemPrice, TAX_RATE, getTaxAmount, getTotalPriceWithTax, getGlobalDebitHistory, saveGlobalDebitRecord } from '../utils/subscriptions';
import { audioEngine } from '../utils/audio';
import { canCancelSubscription } from '../systems/Loans';
import { giftedInsuranceLeft } from '../systems/Gifts';
import { t } from '../utils/i18n';
import { CreditPanel } from './CreditPanel';
import { fmtMoney, localizeText } from '../utils/units';
import { StatementPanel } from './StatementPanel';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';

interface InsuranceModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
  /** Opened from the phone on a part (HoverBank = the credit). */
  initialSection?: 'plans' | 'transactions' | 'credit';
}

export const InsuranceModal: React.FC<InsuranceModalProps> = ({ gameState, setGameState, onClose, initialSection }) => {
  const [activeTab, setActiveTab] = useState<'plans' | 'transactions' | 'credit'>(initialSection ?? 'plans');
  const [selectedTier, setSelectedTier] = useState<'basic' | 'confort' | 'elite' | null>(gameState.subscriptionTier || null);
  const [pendingAuthorizationPlan, setPendingAuthorizationPlan] = useState<InsurancePlan | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<SubscriptionPaymentRecord | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed' | 'cancelled'>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const currentTier = gameState.subscriptionTier || null;
  const currentPlan = currentTier ? INSURANCE_PLANS[currentTier] : null;
  const currentAccount = gameState.currentUserAccount || 'Invité / Local';
  
  const currentPlayMin = gameState.subscriptionPlayTimeMinutes || 0;
  const nextPaymentMin = gameState.subscriptionNextPaymentTimeMin || (currentPlan ? currentPlayMin + (currentPlan.periodHours * 60) : 0);
  const minutesRemaining = currentPlan ? Math.max(0, Math.ceil(nextPaymentMin - currentPlayMin)) : 0;
  // A subscription can be cancelled only once it has been paid a second time
  const cancelLocked = Boolean(currentPlan) && !canCancelSubscription(gameState);
  const lang = gameState.language || 'fr';
  const cancelTitle = cancelLocked ? t('sub_cancel_locked', lang, { min: Math.max(1, minutesRemaining) }) : "Annuler définitivement votre abonnement d'assurance";
  const hoursRemaining = (minutesRemaining / 60).toFixed(1);
  // Insurance given by another player (Échanges): nothing to pay while it lasts
  const gifted = giftedInsuranceLeft(gameState);
  const giftTime = (() => {
    if (!gifted) return '';
    const min = gifted.periods * 30 + minutesRemaining;
    return min >= 60 ? `${Math.round((min / 60) * 10) / 10} h` : `${min} min`;
  })();

  // Combine and deduplicate global history + gameState history
  const combinedHistory = useMemo(() => {
    const globalHistory = getGlobalDebitHistory();
    const stateHistory = gameState.subscriptionPaymentHistory || [];
    const map = new Map<string, SubscriptionPaymentRecord>();
    
    // Add all from state
    stateHistory.forEach(r => map.set(r.id, r));
    // Add all from global storage
    globalHistory.forEach(r => map.set(r.id, r));
    
    const list = Array.from(map.values());
    list.sort((a, b) => (b.id > a.id ? 1 : -1));
    return list;
  }, [gameState.subscriptionPaymentHistory]);

  // Financial statistics
  const stats = useMemo(() => {
    let totalTtcDebited = 0;
    let totalTaxCollected = 0;
    let successfulDebits = 0;
    let failedDebits = 0;

    combinedHistory.forEach((r) => {
      if (r.status === 'renewed' || r.status === 'initial') {
        totalTtcDebited += r.amount;
        totalTaxCollected += r.taxAmount ?? getTaxAmount(r.baseAmount ?? (r.amount / (1 + TAX_RATE)));
        successfulDebits++;
      } else if (r.status === 'failed') {
        failedDebits++;
      }
    });

    return {
      totalTtcDebited: parseFloat(totalTtcDebited.toFixed(2)),
      totalTaxCollected: parseFloat(totalTaxCollected.toFixed(2)),
      successfulDebits,
      failedDebits,
      totalCount: combinedHistory.length,
    };
  }, [combinedHistory]);

  // 7-day spending breakdown for the Recharts Bar Chart
  const last7DaysData = useMemo(() => {
    const now = new Date();
    const days: {
      dateKey: string;
      dateStr: string;
      label: string;
      rawDate: Date;
      baseAmount: number;
      taxAmount: number;
      totalTtc: number;
      count: number;
    }[] = [];

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);

      const dayName = d.toLocaleDateString('fr-FR', { weekday: 'short' });
      const dayNum = String(d.getDate()).padStart(2, '0');
      const monthNum = String(d.getMonth() + 1).padStart(2, '0');
      const formattedDate = `${dayNum}/${monthNum}`;
      const label = i === 0 ? `Aujourd'hui` : `${dayName.charAt(0).toUpperCase() + dayName.slice(1)} ${formattedDate}`;

      days.push({
        dateKey: `${d.getFullYear()}-${monthNum}-${dayNum}`,
        dateStr: formattedDate,
        label,
        rawDate: d,
        baseAmount: 0,
        taxAmount: 0,
        totalTtc: 0,
        count: 0,
      });
    }

    // Populate spending from combinedHistory for matching days
    combinedHistory.forEach((r) => {
      if (r.status !== 'renewed' && r.status !== 'initial') return;
      if (accountFilter !== 'all' && (r.accountName || 'Invité / Local') !== accountFilter) return;

      const rDate = new Date(r.timestamp);
      rDate.setHours(0, 0, 0, 0);
      const rTime = rDate.getTime();

      const dayObj = days.find((day) => day.rawDate.getTime() === rTime);
      if (dayObj) {
        const base = r.baseAmount ?? (r.amount > 0 ? r.amount / (1 + TAX_RATE) : 0);
        const tax = r.taxAmount ?? (r.amount - base);
        dayObj.baseAmount += base;
        dayObj.taxAmount += tax;
        dayObj.totalTtc += r.amount;
        dayObj.count += 1;
      }
    });

    return days.map((d) => ({
      ...d,
      baseAmount: parseFloat(d.baseAmount.toFixed(2)),
      taxAmount: parseFloat(d.taxAmount.toFixed(2)),
      totalTtc: parseFloat(d.totalTtc.toFixed(2)),
    }));
  }, [combinedHistory, accountFilter]);

  const last7DaysTotal = useMemo(() => {
    return parseFloat(last7DaysData.reduce((acc, curr) => acc + curr.totalTtc, 0).toFixed(2));
  }, [last7DaysData]);

  // Extract distinct account names from history
  const distinctAccounts = useMemo(() => {
    const set = new Set<string>();
    if (currentAccount) set.add(currentAccount);
    combinedHistory.forEach(r => {
      if (r.accountName) set.add(r.accountName);
    });
    return Array.from(set);
  }, [combinedHistory, currentAccount]);

  const filteredHistory = useMemo(() => {
    return combinedHistory.filter((r) => {
      // Account filter
      if (accountFilter !== 'all' && (r.accountName || 'Invité / Local') !== accountFilter) {
        return false;
      }
      // Status filter
      if (statusFilter === 'success' && r.status !== 'renewed' && r.status !== 'initial') {
        return false;
      }
      if (statusFilter === 'failed' && r.status !== 'failed') {
        return false;
      }
      if (statusFilter === 'cancelled' && r.status !== 'cancelled') {
        return false;
      }
      // Search term
      if (searchTerm.trim() !== '') {
        const query = searchTerm.toLowerCase();
        const matchesPlan = (r.planName || '').toLowerCase().includes(query);
        const matchesDate = (r.dateStr || '').toLowerCase().includes(query);
        const matchesDetails = (r.details || '').toLowerCase().includes(query);
        const matchesAccount = (r.accountName || '').toLowerCase().includes(query);
        const matchesId = (r.id || '').toLowerCase().includes(query);
        if (!matchesPlan && !matchesDate && !matchesDetails && !matchesAccount && !matchesId) {
          return false;
        }
      }
      return true;
    });
  }, [combinedHistory, accountFilter, statusFilter, searchTerm]);

  const handleOpenAuthorization = (plan: InsurancePlan) => {
    if (currentTier === plan.id) return;
    if (gifted) {
      // A gifted insurance is running: the rider's own choice comes once it is over (or given up)
      audioEngine.playBuzzer();
      setMessage({ type: 'error', text: t('sub_gift_blocks', lang, { name: gifted.from }) });
      return;
    }

    if (gameState.money < plan.totalCostTtc) {
      audioEngine.playBuzzer();
      setMessage({
        type: 'error',
        text: `❌ Solde insuffisant ! Vous avez besoin de ${fmtMoney(plan.totalCostTtc)} TTC (${fmtMoney(plan.cost)} HT + ${fmtMoney(plan.taxAmount)} taxe 18,56%) pour souscrire (Solde : ${fmtMoney(gameState.money, { cents: false })}).`,
      });
      return;
    }

    // Open authorization window
    setPendingAuthorizationPlan(plan);
  };

  const confirmSubscription = (plan: InsurancePlan) => {
    audioEngine.playPurchaseSound();
    const periodMin = plan.periodHours * 60;
    const newNextMin = currentPlayMin + periodMin;
    const now = new Date();
    const dateStr = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    const newRecord: SubscriptionPaymentRecord = {
      id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      day: gameState.currentInGameDay || 1,
      dateStr: `${dateStr} (${Math.round(currentPlayMin / 60)}h de jeu)`,
      planName: plan.name,
      amount: plan.totalCostTtc,
      baseAmount: plan.cost,
      taxAmount: plan.taxAmount,
      accountName: currentAccount,
      periodHours: plan.periodHours,
      status: 'initial',
      details: `Souscription initiale : ${fmtMoney(plan.cost)} HT + ${fmtMoney(plan.taxAmount)} Taxe 18,56% = ${fmtMoney(plan.totalCostTtc)} TTC (Valide 30 min)`,
    };

    saveGlobalDebitRecord(newRecord);

    setGameState((prev) => {
      return {
        ...prev,
        money: parseFloat((prev.money - plan.totalCostTtc).toFixed(2)),
        subscriptionTier: plan.id,
        subscriptionPlayTimeMinutes: currentPlayMin,
        subscriptionNextPaymentTimeMin: newNextMin,
        subscriptionLastPaymentDay: prev.currentInGameDay || 1,
        subscriptionNotifiedTimeMin: undefined,
        subscriptionNoticeToast: `🎉 ABONNEMENT ACTIVÉ : Bienvenue dans l'${plan.name} ! ${fmtMoney(plan.totalCostTtc)} TTC prélevés sur le compte [${currentAccount}]. Prochaine échéance dans 30 min de jeu.`,
        subscriptionPaymentHistory: [newRecord, ...(prev.subscriptionPaymentHistory || [])].slice(0, 50),
      };
    });

    setPendingAuthorizationPlan(null);
    setMessage({
      type: 'success',
      text: `✅ Autorisation accordée ! Abonnement ${plan.name} activé et premier prélèvement de ${fmtMoney(plan.totalCostTtc)} TTC (${fmtMoney(plan.cost)} HT + ${fmtMoney(plan.taxAmount)} taxes) effectué. Prochaine échéance dans 30 min de jeu.`,
    });
  };



  const handleCancelSubscription = () => {
    if (!currentTier) return;
    if (cancelLocked) {
      audioEngine.playBuzzer();
      setMessage({ type: 'error', text: `🔒 ${t('sub_cancel_rule', lang)} ${t('sub_cancel_locked', lang, { min: Math.max(1, minutesRemaining) })}` });
      return;
    }

    audioEngine.playPurchaseSound();
    const now = new Date();
    const dateStr = `${now.toLocaleDateString('fr-FR')} ${now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;

    const cancelRecord: SubscriptionPaymentRecord = {
      id: `pay_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      day: gameState.currentInGameDay || 1,
      dateStr: `${dateStr} (${Math.round(currentPlayMin / 60)}h de jeu)`,
      planName: currentPlan?.name || 'Assurance',
      amount: 0,
      baseAmount: 0,
      taxAmount: 0,
      accountName: currentAccount,
      periodHours: 0.5,
      status: 'cancelled',
      details: 'Résiliation volontaire par le joueur',
    };

    saveGlobalDebitRecord(cancelRecord);

    setGameState((prev) => {
      const hadUltimate = prev.equippedHoverboardId === 12;
      const updatedOwnedBoards = hadUltimate ? prev.ownedHoverboardIds.filter((id) => id !== 12) : prev.ownedHoverboardIds;
      const starterBoard = HOVERBOARD_MODELS[0];

      return {
        ...prev,
        subscriptionTier: null,
        subscriptionGifts: [],
        subscriptionAfterGift: undefined,
        subscriptionNextPaymentTimeMin: undefined,
        subscriptionNextPaymentDay: undefined,
        subscriptionLastPaymentDay: undefined,
        subscriptionNotifiedTimeMin: undefined,
        subscriptionNotifiedDay: undefined,
        equippedHoverboardId: hadUltimate ? 0 : prev.equippedHoverboardId,
        ownedHoverboardIds: updatedOwnedBoards.length > 0 ? updatedOwnedBoards : [0],
        currentBatteryKm: hadUltimate ? Math.min(starterBoard.autonomyKm, prev.currentBatteryKm) : prev.currentBatteryKm,
        subscriptionNoticeToast: `ℹ️ Votre abonnement Assurance Hoverboard a été résilié pour le compte [${currentAccount}].`,
        subscriptionPaymentHistory: [cancelRecord, ...(prev.subscriptionPaymentHistory || [])].slice(0, 50),
      };
    });

    setMessage({
      type: 'success',
      text: "ℹ️ Votre abonnement a été résilié. Tous les privilèges et réductions de 5% ont été retirés.",
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in short:p-0 short:items-stretch">
      <div className="relative w-full max-w-4xl bg-[#090b14] border border-cyan-500/40 rounded-3xl shadow-[0_0_50px_rgba(6,182,212,0.25)] flex flex-col max-h-[90dvh] overflow-hidden short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-cyan-950/40 via-purple-950/20 to-black">
          <div className="flex items-center space-x-3">
            <AppIcon id={activeTab === 'credit' ? 'bank' : 'insurance'} size={48} />
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-xl font-black text-white tracking-wider">
                  {activeTab === 'credit' ? appName('bank') : appName('insurance')}
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-bold">
                  -5% à -45% de réductions
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                  Taxes 18,56%
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5 flex items-center space-x-2">
                <span>Cycles de 30 min de jeu avec préavis d'échéance</span>
                <span className="text-cyan-400">•</span>
                <span className="text-cyan-300 flex items-center space-x-1">
                  <User className="w-3 h-3 inline" />
                  <span>Compte : {currentAccount}</span>
                </span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2.5 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 text-white/70 hover:text-white transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Message Banner */}
        {message && (
          <div
            className={`px-6 py-3 text-xs font-bold flex items-center justify-between border-b ${
              message.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300'
                : 'bg-rose-950/80 border-rose-500/50 text-rose-300'
            }`}
          >
            <span>{message.text}</span>
            <button onClick={() => setMessage(null)} className="text-white/60 hover:text-white cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {/* Current Subscription Active Banner */}
        <div className="px-6 py-4 bg-black/60 border-b border-white/10 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-white/5 border border-white/10 text-cyan-400">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <div className="text-[10px] uppercase text-zinc-400 font-bold">Statut de Couverture Actuelle</div>
              <div className="text-sm font-bold text-white flex items-center space-x-2">
                {currentPlan ? (
                  <>
                    <span className="text-cyan-300">{currentPlan.name}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                      ACTIF ({currentPlan.badge})
                    </span>
                  </>
                ) : (
                  <span className="text-zinc-500">Aucune Assurance Active (Plein tarif appliqué)</span>
                )}
              </div>
            </div>
          </div>

          {currentPlan ? (
            <div className="flex items-center space-x-4">
              <div className="text-right">
                {gifted ? (
                  <div className="text-xs font-bold text-emerald-300 max-w-[16rem]">{t('sub_gift_banner', lang, { name: gifted.from, time: giftTime })}</div>
                ) : (
                  <>
                    <div className="text-[10px] text-zinc-400">Prochain prélèvement (30 min)</div>
                    <div className="text-xs font-bold text-amber-300 flex items-center space-x-1 justify-end">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        dans {minutesRemaining > 60 ? `${hoursRemaining} h` : `${minutesRemaining} min`} ({fmtMoney(currentPlan.totalCostTtc)} TTC)
                      </span>
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center space-x-2">

                <button
                  onClick={handleCancelSubscription}
                  aria-disabled={cancelLocked}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${cancelLocked ? 'bg-white/5 border border-white/15 text-zinc-400' : 'bg-rose-600/30 border border-rose-500/60 hover:bg-rose-600/60 text-rose-200 shadow-[0_0_15px_rgba(244,63,94,0.3)]'}`}
                  title={cancelTitle}
                >
                  {cancelLocked ? <Lock className="w-4 h-4" /> : <X className="w-4 h-4 text-rose-300" />}
                  <span>{cancelLocked ? t('sub_cancel_locked', lang, { min: Math.max(1, minutesRemaining) }) : 'Résilier'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-zinc-400 italic">
              Souscrivez à une formule pour bénéficier immédiatement des 5% de réduction !
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 pb-0 bg-black/40 border-b border-white/10 flex items-center space-x-2 text-xs">
          <button
            onClick={() => setActiveTab('plans')}
            className={`px-4 py-2.5 rounded-t-xl font-bold transition-all flex items-center space-x-2 cursor-pointer border-t border-x ${
              activeTab === 'plans'
                ? 'bg-[#090b14] text-cyan-300 border-cyan-500/50 border-b-[#090b14] shadow-[0_-5px_15px_rgba(6,182,212,0.15)]'
                : 'bg-white/5 text-zinc-400 border-transparent hover:text-white hover:bg-white/10'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span>Formules & tarifs (30 min)</span>
          </button>

          <button
            onClick={() => setActiveTab('transactions')}
            className={`px-4 py-2.5 rounded-t-xl font-bold transition-all flex items-center space-x-2 cursor-pointer border-t border-x ${
              activeTab === 'transactions'
                ? 'bg-[#090b14] text-cyan-300 border-cyan-500/50 border-b-[#090b14] shadow-[0_-5px_15px_rgba(6,182,212,0.15)]'
                : 'bg-white/5 text-zinc-400 border-transparent hover:text-white hover:bg-white/10'
            }`}
          >
            <Receipt className="w-4 h-4 text-amber-400" />
            <span>{t('stm_tab', lang)}</span>
            <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] border border-cyan-400/30">
              {(gameState.moneyLog?.length ?? 0) + combinedHistory.length}
            </span>
          </button>

          <button
            onClick={() => setActiveTab('credit')}
            className={`px-4 py-2.5 rounded-t-xl font-bold transition-all flex items-center space-x-2 cursor-pointer border-t border-x ${
              activeTab === 'credit'
                ? 'bg-[#090b14] text-cyan-300 border-cyan-500/50 border-b-[#090b14] shadow-[0_-5px_15px_rgba(6,182,212,0.15)]'
                : 'bg-white/5 text-zinc-400 border-transparent hover:text-white hover:bg-white/10'
            }`}
          >
            <AppIcon id="bank" size={18} />
            <span>{appName('bank')}</span>
            {gameState.loan && <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />}
          </button>
        </div>

        {/* Plans & Transactions Content Body */}
        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar space-y-6">
          {activeTab === 'credit' ? (
            <CreditPanel gameState={gameState} setGameState={setGameState} />
          ) : activeTab === 'plans' ? (
            <>
              {/* Plans Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {(Object.keys(INSURANCE_PLANS) as Array<'basic' | 'confort' | 'elite'>).map((planKey) => {
                  const plan = INSURANCE_PLANS[planKey];
                  const isCurrent = currentTier === plan.id;

                  return (
                    <div
                      key={plan.id}
                      className={`relative rounded-2xl p-5 border flex flex-col justify-between transition-all bg-gradient-to-b ${
                        plan.color
                      } ${plan.borderColor} ${isCurrent ? plan.glowColor + ' ring-2 ring-cyan-400' : 'hover:border-white/30'}`}
                    >
                      {isCurrent && (
                        <div className="absolute -top-3 right-4 px-3 py-0.5 bg-emerald-500 text-black font-extrabold text-[10px] uppercase rounded-full shadow-md flex items-center space-x-1">
                          <Check className="w-3 h-3" />
                          <span>Formule Actuelle</span>
                        </div>
                      )}

                      <div className="space-y-4">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold tracking-widest text-cyan-400 uppercase">
                              {plan.badge}
                            </span>
                            <span className="text-[9px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-300">
                              30 min de jeu
                            </span>
                          </div>
                          <h3 className="text-lg font-black text-white mt-0.5">{plan.name}</h3>
                          <p className="text-xs text-zinc-300 mt-1">{localizeText(plan.description)}</p>
                        </div>

                        <div className="p-3 rounded-xl bg-black/70 border border-white/10 space-y-1.5">
                          <div className="flex items-baseline justify-between">
                            <div className="text-2xl font-black text-cyan-300 flex items-baseline space-x-1">
                              <span>{fmtMoney(plan.cost)}</span>
                              <span className="text-xs font-normal text-zinc-400">HT / 30 min</span>
                            </div>
                            <span className="text-xs font-bold text-amber-300">
                              {fmtMoney(plan.totalCostTtc)} TTC
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-1 border-t border-white/10">
                            <span>Taxe obligatoire 18,56% :</span>
                            <span className="text-amber-400 font-bold">+{fmtMoney(plan.taxAmount)}</span>
                          </div>
                          <p className="text-[10px] text-emerald-400 font-bold">
                            🔔 Préavis envoyé automatiquement avant chaque débit
                          </p>
                        </div>

                        <ul className="space-y-2 text-xs">
                          {plan.features.map((feat, idx) => (
                            <li key={idx} className="flex items-start space-x-2 text-zinc-300">
                              <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{localizeText(feat)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-6 pt-4 border-t border-white/10 space-y-2">
                        {isCurrent ? (
                          <>
                            <div className="w-full py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-center flex items-center justify-center space-x-1.5">
                              <Check className="w-4 h-4 text-emerald-400" />
                              <span>Abonnement Actif</span>
                            </div>
                            <button
                              onClick={handleCancelSubscription}
                              aria-disabled={cancelLocked}
                              title={cancelTitle}
                              className={`w-full py-2 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-1.5 cursor-pointer ${cancelLocked ? 'bg-white/5 text-zinc-400 border border-white/15' : 'bg-rose-600/30 hover:bg-rose-600/60 text-rose-200 border border-rose-500/50'}`}
                            >
                              {cancelLocked ? <Lock className="w-4 h-4" /> : <X className="w-4 h-4 text-rose-300" />}
                              <span>{cancelLocked ? t('sub_cancel_locked', lang, { min: Math.max(1, minutesRemaining) }) : "Résilier l'abonnement"}</span>
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleOpenAuthorization(plan)}
                            className="w-full py-2.5 rounded-xl font-extrabold text-xs uppercase tracking-wider transition-all flex items-center justify-center space-x-2 cursor-pointer bg-cyan-600 hover:bg-cyan-500 text-white shadow-[0_0_15px_rgba(6,182,212,0.4)]"
                          >
                            <span>Souscrire ({fmtMoney(plan.totalCostTtc)} TTC)</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Important Rules & Guarantees */}
              <div className="bg-black/50 border border-amber-500/30 rounded-2xl p-4 text-xs space-y-2">
                <div className="flex items-center space-x-2 text-amber-400 font-bold">
                  <AlertCircle className="w-4 h-4" />
                  <span>Règles Officielles & Prélèvements :</span>
                </div>
                <ul className="list-disc list-inside text-zinc-300 space-y-1 text-[11px] pl-1">
                  <li>
                    <strong className="text-white">Maximum 1 Assurance Active :</strong> Vous ne pouvez posséder <strong className="text-cyan-300">qu'une seule assurance</strong> à la fois. Changer de formule remplace automatiquement l'ancienne.
                  </li>
                  <li>
                    <strong className="text-white">Échéance toutes les 30 min de jeu :</strong> Le montant TTC (incluant 18,56% de taxe) est prélevé automatiquement toutes les 30 minutes de jeu réel.
                  </li>
                  <li>
                    <strong className="text-white">Préavis d'échéance :</strong> Un préavis vous informe <strong className="text-amber-300">30 min avant chaque prélèvement</strong> pour vous permettre d'ajuster votre solde.
                  </li>
                  <li>
                    <strong className="text-white">Réductions :</strong> Eco Basic et Confort Pro octroient 5% de remise immédiate sur tous les achats ; Elite Ultra octroie <strong className="text-amber-300">45% de remise sur tous les achats</strong> (hoverboards, pièces, accessoires, améliorations, customisations, réparations).
                  </li>
                  <li>
                    <strong className="text-white">Historique Bancaire des Comptes :</strong> Tous les débits, renouvellements et transactions sont enregistrés par compte dans l'onglet Transactions.
                  </li>
                </ul>
              </div>
            </>
          ) : (
            /* Transactions Tab: the account statement, then the insurance debits in detail */
            <div className="space-y-5">
              <StatementPanel gameState={gameState} lang={lang} />
              <details className="rounded-2xl border border-white/10 bg-black/30 group" data-testid="insurance-debits">
                <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-white/80 flex items-center gap-2"><Receipt className="w-4 h-4 text-amber-400" />{t('stm_insurance_detail', lang, { n: combinedHistory.length })}</summary>
            <div className="space-y-5 p-4 pt-0">
              {/* Transactions Financial Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-black/60 border border-white/10 flex flex-col justify-between">
                  <div className="text-[10px] text-zinc-400 font-bold uppercase flex items-center justify-between">
                    <span>Total Débité (TTC)</span>
                    <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                  </div>
                  <div className="text-lg font-black text-amber-300 mt-1">
                    {fmtMoney(stats.totalTtcDebited)} TTC
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">
                    Sur l'ensemble des comptes
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-black/60 border border-white/10 flex flex-col justify-between">
                  <div className="text-[10px] text-zinc-400 font-bold uppercase flex items-center justify-between">
                    <span>Taxes Versées (18,56%)</span>
                    <Receipt className="w-3.5 h-3.5 text-cyan-400" />
                  </div>
                  <div className="text-lg font-black text-cyan-300 mt-1">
                    +{fmtMoney(stats.totalTaxCollected)}
                  </div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">
                    TVA légale TENZA 18,56%
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-black/60 border border-white/10 flex flex-col justify-between">
                  <div className="text-[10px] text-zinc-400 font-bold uppercase flex items-center justify-between">
                    <span>Prélèvements Réussis</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div className="text-lg font-black text-emerald-300 mt-1">
                    {stats.successfulDebits} <span className="text-xs text-zinc-400 font-normal">/ {stats.totalCount}</span>
                  </div>
                  <div className="text-[10px] text-emerald-500 mt-0.5 font-bold">
                    {stats.failedDebits > 0 ? `⚠️ ${stats.failedDebits} échec(s)` : '✅ 100% à jour'}
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-black/60 border border-cyan-500/30 flex flex-col justify-between">
                  <div className="text-[10px] text-cyan-400 font-bold uppercase flex items-center justify-between">
                    <span>Prochain débit (30 min)</span>
                    <Clock className="w-3.5 h-3.5 text-cyan-300" />
                  </div>
                  <div className="text-sm font-black text-white mt-1">
                    {currentPlan ? `${fmtMoney(currentPlan.totalCostTtc)} TTC` : 'Aucun'}
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">
                    {currentPlan ? `dans ${minutesRemaining > 60 ? `${hoursRemaining} h` : `${minutesRemaining} min`}` : 'Souscription requise'}
                  </div>
                </div>
              </div>

              {/* 7-DAY SPENDING BAR CHART (RECHARTS) */}
              <div className="p-5 rounded-3xl bg-black/60 border border-cyan-500/30 shadow-[0_0_25px_rgba(6,182,212,0.15)] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-white/10">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                      <BarChart3 className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-black text-white tracking-wide uppercase flex items-center gap-2">
                        <span>Répartition des Dépenses d'Assurance</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                          7 Derniers Jours
                        </span>
                      </h4>
                      <p className="text-[11px] text-zinc-400">
                        Ventilation des coûts Base HT et Taxes 18,56% débités au cours des 7 derniers jours
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 text-right">
                    <div>
                      <div className="text-[10px] text-zinc-400 font-bold uppercase">Cumul 7 Jours (TTC)</div>
                      <div className="text-base font-black text-amber-300">
                        {fmtMoney(last7DaysTotal)} TTC
                      </div>
                    </div>
                  </div>
                </div>

                {/* Recharts Bar Chart Container */}
                <div className="w-full h-56 text-xs">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={last7DaysData}
                      margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.35} vertical={false} />
                      <XAxis
                        dataKey="dateStr"
                        stroke="#94a3b8"
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        tickLine={{ stroke: '#475569' }}
                      />
                      <YAxis
                        stroke="#94a3b8"
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                        tickLine={{ stroke: '#475569' }}
                        unit="$"
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0]?.payload;
                            return (
                              <div className="bg-[#090b14]/95 border border-cyan-500/60 p-3 rounded-2xl shadow-[0_0_25px_rgba(6,182,212,0.35)] text-xs space-y-1.5 backdrop-blur-md min-w-[190px]">
                                <div className="text-cyan-300 font-bold border-b border-white/10 pb-1 flex justify-between items-center gap-3">
                                  <span>📅 {data.label}</span>
                                  <span className="text-zinc-400 text-[10px]">{data.dateStr}</span>
                                </div>
                                <div className="text-amber-300 font-black text-sm pt-0.5 flex justify-between items-center">
                                  <span>Total TTC :</span>
                                  <span>{fmtMoney(data.totalTtc)}</span>
                                </div>
                                <div className="text-[11px] text-zinc-300 flex justify-between items-center">
                                  <span className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-cyan-400 inline-block"></span>
                                    Base HT :
                                  </span>
                                  <span className="font-bold text-white">{fmtMoney(data.baseAmount)}</span>
                                </div>
                                <div className="text-[11px] text-amber-400 flex justify-between items-center">
                                  <span className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-amber-400 inline-block"></span>
                                    Taxe 18,56% :
                                  </span>
                                  <span className="font-bold">+{fmtMoney(data.taxAmount)}</span>
                                </div>
                                <div className="text-[10px] text-zinc-400 pt-1 border-t border-white/10 flex justify-between items-center">
                                  <span>Prélèvements :</span>
                                  <span className="text-emerald-400 font-bold">{data.count} débit(s)</span>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        iconType="circle"
                        wrapperStyle={{ paddingBottom: '8px', fontSize: '11px', fontFamily: 'monospace' }}
                      />
                      <Bar
                        dataKey="baseAmount"
                        name="Base HT ($)"
                        stackId="insuranceSpending"
                        fill="#06b6d4"
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="taxAmount"
                        name="Taxes 18,56% ($)"
                        stackId="insuranceSpending"
                        fill="#f59e0b"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Filter Controls Bar */}
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
                {/* Search input */}
                <div className="flex-1 min-w-[200px]">
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="🔍 Rechercher par forfait, date ou compte..."
                    className="w-full px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-zinc-500 text-xs focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Status filter */}
                  <div className="flex items-center space-x-1">
                    <span className="text-zinc-400 text-[11px]">Statut :</span>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as any)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/20 text-cyan-300 font-bold focus:outline-none focus:border-cyan-400 cursor-pointer text-xs"
                    >
                      <option value="all" className="bg-[#090b14] text-white">Tous les statuts</option>
                      <option value="success" className="bg-[#090b14] text-emerald-300">✅ Prélèvements Réussis</option>
                      <option value="failed" className="bg-[#090b14] text-rose-300">❌ Échecs de débit</option>
                      <option value="cancelled" className="bg-[#090b14] text-amber-300">🛑 Résiliations</option>
                    </select>
                  </div>

                  {/* Account Filter Dropdown */}
                  <div className="flex items-center space-x-1">
                    <Users className="w-3.5 h-3.5 text-zinc-400" />
                    <span className="text-zinc-400 text-[11px]">Compte :</span>
                    <select
                      value={accountFilter}
                      onChange={(e) => setAccountFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/20 text-cyan-300 font-bold focus:outline-none focus:border-cyan-400 cursor-pointer text-xs"
                    >
                      <option value="all" className="bg-[#090b14] text-white">
                        Tous les comptes ({combinedHistory.length})
                      </option>
                      {distinctAccounts.map((acc) => (
                        <option key={acc} value={acc} className="bg-[#090b14] text-cyan-300">
                          {acc} {acc === currentAccount ? '(Actif)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Transactions List */}
              {filteredHistory.length === 0 ? (
                <div className="p-12 text-center rounded-2xl bg-white/5 border border-white/10 text-zinc-400 space-y-3">
                  <Receipt className="w-12 h-12 text-zinc-600 mx-auto" />
                  <p className="text-sm font-bold text-zinc-300">Aucune transaction enregistrée pour ce filtre</p>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Tous vos prélèvements automatiques réguliers (toutes les 30 min de jeu) et souscriptions s'afficheront ici en détail avec la date, le forfait, les taxes de 18,56% et le statut.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[50dvh] overflow-y-auto pr-1 custom-scrollbar">
                  {filteredHistory.map((item) => {
                    const isSuccess = item.status === 'renewed' || item.status === 'initial';
                    const isFailed = item.status === 'failed';
                    const isCancelled = item.status === 'cancelled';
                    const baseCost = item.baseAmount ?? (item.amount > 0 ? parseFloat((item.amount / (1 + TAX_RATE)).toFixed(2)) : 0);
                    const taxAmt = item.taxAmount ?? (item.amount > 0 ? parseFloat((item.amount - baseCost).toFixed(2)) : 0);

                    return (
                      <div
                        key={item.id}
                        className={`p-4 rounded-2xl border flex flex-col md:flex-row items-start md:items-center justify-between gap-4 transition-all ${
                          isSuccess
                            ? 'bg-emerald-950/20 border-emerald-500/30 hover:border-emerald-500/50 shadow-sm'
                            : isFailed
                            ? 'bg-rose-950/30 border-rose-500/40 hover:border-rose-500/60 shadow-sm'
                            : 'bg-zinc-900/40 border-zinc-700/50 hover:border-zinc-500'
                        }`}
                      >
                        <div className="flex items-start space-x-3.5 flex-1">
                          <div
                            className={`p-3 rounded-2xl border shrink-0 mt-0.5 ${
                              isSuccess
                                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.2)]'
                                : isFailed
                                ? 'bg-rose-500/20 border-rose-500/40 text-rose-400 shadow-[0_0_15px_rgba(244,63,94,0.2)]'
                                : 'bg-zinc-800 border-zinc-600 text-zinc-400'
                            }`}
                          >
                            {isSuccess ? (
                              <CheckCircle2 className="w-6 h-6" />
                            ) : isFailed ? (
                              <XCircle className="w-6 h-6" />
                            ) : (
                              <RefreshCw className="w-6 h-6" />
                            )}
                          </div>

                          <div className="space-y-1.5 flex-1">
                            {/* Title & Status Badge */}
                            <div className="flex items-center flex-wrap gap-2">
                              <span className="text-base font-black text-white tracking-wide">{item.planName}</span>
                              
                              <span className="text-[10px] px-2 py-0.5 rounded-md bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-bold flex items-center space-x-1">
                                <User className="w-3 h-3 inline" />
                                <span>{item.accountName || 'Invité / Local'}</span>
                              </span>

                              <span
                                className={`text-[10px] px-2.5 py-0.5 rounded-full uppercase font-black border flex items-center space-x-1 ${
                                  item.status === 'renewed'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                                    : item.status === 'initial'
                                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                                    : item.status === 'failed'
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                                    : 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                }`}
                              >
                                {item.status === 'renewed' ? (
                                  <>
                                    <span>🔄</span>
                                    <span>Prélèvement automatique (30 min)</span>
                                  </>
                                ) : item.status === 'initial' ? (
                                  <>
                                    <span>🎉</span>
                                    <span>Souscription Initiale</span>
                                  </>
                                ) : item.status === 'failed' ? (
                                  <>
                                    <span>❌</span>
                                    <span>Échec (Solde Insuffisant)</span>
                                  </>
                                ) : (
                                  <>
                                    <span>🛑</span>
                                    <span>Résiliation Volontaire</span>
                                  </>
                                )}
                              </span>
                            </div>

                            {/* Details text */}
                            <div className="text-xs text-zinc-300 leading-relaxed">
                              {item.details || 'Débit automatique récurrent toutes les 30 minutes de jeu'}
                            </div>

                            {/* Detailed breakdown: Base HT + Tax 18,56% + Total TTC */}
                            <div className="flex items-center flex-wrap gap-x-4 gap-y-1 text-[11px] pt-1 border-t border-white/5">
                              <span className="text-zinc-400">
                                📅 <strong>Date :</strong> {item.dateStr}
                              </span>
                              {item.amount > 0 && (
                                <>
                                  <span className="text-zinc-300">
                                    💰 <strong>Base HT :</strong> {fmtMoney(baseCost)}
                                  </span>
                                  <span className="text-amber-400 font-bold">
                                    🏛️ <strong>Taxe 18,56% :</strong> +{fmtMoney(taxAmt)}
                                  </span>
                                </>
                              )}
                              <span className="text-zinc-500 text-[10px]">
                                Réf : <code className="text-zinc-400">{item.id}</code>
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Amount & Actions */}
                        <div className="flex flex-row md:flex-col items-center md:items-end justify-between w-full md:w-auto gap-2 border-t md:border-t-0 pt-2 md:pt-0 border-white/10 shrink-0">
                          <div className="text-left md:text-right">
                            <div
                              className={`text-lg font-black ${
                                item.amount > 0
                                  ? isFailed
                                    ? 'text-rose-400 line-through'
                                    : 'text-amber-300'
                                  : 'text-zinc-400'
                              }`}
                            >
                              {item.amount > 0 ? `-${fmtMoney(item.amount)} TTC` : fmtMoney(0)}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              {isSuccess ? 'Débité avec succès' : isFailed ? 'Non débité' : 'Résilié'}
                            </div>
                          </div>

                          <button
                            onClick={() => setSelectedReceipt(item)}
                            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-cyan-500/20 border border-white/15 hover:border-cyan-400/40 text-cyan-300 hover:text-cyan-200 text-xs font-bold transition-all cursor-pointer flex items-center space-x-1.5"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Voir le Reçu</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
              </details>
            </div>
          )}
        </div>
      </div>

      {/* TRANSACTION RECEIPT MODAL */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-[120] bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in short:p-0 short:items-stretch">
          <div className="bg-[#0b0e1b] border-2 border-cyan-500/80 rounded-3xl max-w-md w-full p-6 shadow-[0_0_50px_rgba(6,182,212,0.4)] text-zinc-200 space-y-4 animate-scale-up relative short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
            <button
              onClick={() => setSelectedReceipt(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 text-cyan-400 border-b border-white/10 pb-3">
              <Receipt className="w-7 h-7 text-cyan-400 shrink-0" />
              <div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  Reçu de Transaction Bancaire
                </h3>
                <p className="text-[11px] text-zinc-400">
                  TENZA Insurance Corporation • Prélèvement Automatique
                </p>
              </div>
            </div>

            <div className="bg-black/60 p-4 rounded-2xl border border-white/10 space-y-2.5 text-xs">
              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Référence Débit :</span>
                <code className="text-cyan-300 text-[11px]">{selectedReceipt.id}</code>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Date & Heure :</span>
                <span className="text-white font-bold">{selectedReceipt.dateStr}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Compte Débiteur :</span>
                <span className="text-cyan-300 font-bold">{selectedReceipt.accountName || 'Invité / Local'}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Forfait Souscrit :</span>
                <span className="text-white font-bold">{selectedReceipt.planName}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Période Couverte :</span>
                <span className="text-zinc-300 font-bold">2 Heures de jeu</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Statut Bancaire :</span>
                <span
                  className={`font-black uppercase text-[11px] ${
                    selectedReceipt.status === 'renewed' || selectedReceipt.status === 'initial'
                      ? 'text-emerald-400'
                      : selectedReceipt.status === 'failed'
                      ? 'text-rose-400'
                      : 'text-amber-400'
                  }`}
                >
                  {selectedReceipt.status === 'renewed'
                    ? '✅ Prélèvement 30 min réussi'
                    : selectedReceipt.status === 'initial'
                    ? '🎉 Souscription Validée'
                    : selectedReceipt.status === 'failed'
                    ? '❌ Échec (Solde Insuffisant)'
                    : '🛑 Abonnement Résilié'}
                </span>
              </div>

              {/* Financial Calculation breakdown */}
              {selectedReceipt.amount > 0 && (
                <div className="pt-2 space-y-1.5">
                  <div className="flex justify-between items-center text-zinc-300">
                    <span>Montant Hors Taxe (HT) :</span>
                    <span className="font-bold">
                      {fmtMoney(selectedReceipt.baseAmount ?? (selectedReceipt.amount / (1 + TAX_RATE)))}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-amber-400 font-bold">
                    <span>Taxe d'assurance (18,56%) :</span>
                    <span>
                      +{fmtMoney(selectedReceipt.taxAmount ?? getTaxAmount(selectedReceipt.baseAmount ?? (selectedReceipt.amount / (1 + TAX_RATE))))}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-white/10 text-sm font-black text-amber-300">
                    <span>TOTAL DÉBITÉ (TTC) :</span>
                    <span>{fmtMoney(selectedReceipt.amount)} TTC</span>
                  </div>
                </div>
              )}
            </div>

            <div className="text-[10px] text-zinc-500 text-center leading-relaxed">
              Certification bancaire TENZA • TVA ID : FR-TENZA-1856 • Débit récurrent toutes les 30 min avec préavis 5 min.
            </div>

            <button
              onClick={() => setSelectedReceipt(null)}
              className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs uppercase tracking-wider transition-all cursor-pointer text-center"
            >
              Fermer le Reçu
            </button>
          </div>
        </div>
      )}

      {/* AUTHORIZATION WINDOW MODAL OVERLAY */}
      {pendingAuthorizationPlan && (
        <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in short:p-0 short:items-stretch">
          <div className="bg-[#0c0f1d] border-2 border-cyan-500/80 rounded-3xl max-w-lg w-full p-6 shadow-[0_0_50px_rgba(6,182,212,0.5)] text-zinc-200 space-y-5 animate-scale-up relative short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto">
            <button
              onClick={() => setPendingAuthorizationPlan(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center space-x-3 text-cyan-400 border-b border-cyan-500/30 pb-3">
              <ShieldCheck className="w-8 h-8 text-cyan-400 shrink-0 animate-pulse" />
              <div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  Autorisation de prélèvement (30 min)
                </h3>
                <p className="text-xs text-cyan-300/80 font-semibold">
                  Souscription & Mandat de prélèvement régulier
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs bg-black/60 p-4 rounded-2xl border border-white/10">
              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Compte débiteur :</span>
                <span className="font-extrabold text-cyan-300 flex items-center space-x-1">
                  <User className="w-3.5 h-3.5 inline" />
                  <span>{currentAccount}</span>
                </span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Formule d'assurance :</span>
                <span className="font-extrabold text-white text-sm">{pendingAuthorizationPlan.name}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Montant de base HT :</span>
                <span className="font-bold text-zinc-200">{fmtMoney(pendingAuthorizationPlan.cost)} HT</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Taxe légale (18,56%) :</span>
                <span className="font-bold text-amber-400">+{fmtMoney(pendingAuthorizationPlan.taxAmount)}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Total TTC à prélever :</span>
                <span className="font-black text-amber-300 text-lg">-{fmtMoney(pendingAuthorizationPlan.totalCostTtc)} TTC</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-white/10">
                <span className="text-zinc-400">Fréquence de prélèvement :</span>
                <span className="font-bold text-cyan-300">Toutes les 30 minutes de jeu (avec préavis)</span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-zinc-400">Solde actuel disponible :</span>
                <span className="font-bold text-emerald-400">{fmtMoney(gameState.money, { cents: false })}</span>
              </div>
            </div>

            <div className="bg-cyan-950/40 border border-cyan-500/30 p-3 rounded-xl text-[11px] text-cyan-200/90 leading-relaxed space-y-1.5">
              <p className="font-bold text-cyan-300 flex items-center space-x-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 inline shrink-0" />
                <span>Mandat de débit direct :</span>
              </p>
              <p>
                En confirmant, vous autorisez le prélèvement immédiat de <strong>{fmtMoney(pendingAuthorizationPlan.totalCostTtc)} TTC</strong> sur le compte <strong>[{currentAccount}]</strong> ainsi que les renouvellements automatiques toutes les 30 minutes de jeu.
              </p>
              <p className="text-zinc-400 italic">
                Un préavis de renouvellement vous sera envoyé 30 minutes avant chaque échéance. Vous pouvez résilier à tout moment sans frais.
              </p>
            </div>

            <div className="flex items-center space-x-3 pt-2">
              <button
                onClick={() => setPendingAuthorizationPlan(null)}
                className="flex-1 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-zinc-300 font-bold text-xs uppercase transition-all cursor-pointer text-center"
              >
                Annuler
              </button>
              <button
                onClick={() => confirmSubscription(pendingAuthorizationPlan)}
                className="flex-[1.5] py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-extrabold text-xs uppercase tracking-wider transition-all shadow-[0_0_20px_rgba(6,182,212,0.5)] flex items-center justify-center space-x-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                <span>Autoriser & Payer {fmtMoney(pendingAuthorizationPlan.totalCostTtc)} TTC</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

