import React, { useState, useRef, useEffect } from 'react';
import { GameState, UPGRADE_MODELS, UpgradesOwned } from '../types';
import { X, Wrench, Shield, BatteryCharging, Coins, AlertTriangle, Sparkles, Navigation, Info, Cpu, Zap, Check, HeartPulse, Palette, Loader2 } from 'lucide-react';
import { audioEngine } from '../utils/audio';
import { getDiscountedItemPrice, getTotalPriceWithTax, getTaxAmount, TAX_RATE } from '../utils/subscriptions';
import { upgradesOf } from '../utils/stats';
import { getHoverboard } from '../data/hoverboards';
import { t } from '../utils/i18n';
import { fmtMoney } from '../utils/units';

interface ServiceStationModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
  onOpenChargingTerminal?: () => void;
}

export const ServiceStationModal: React.FC<ServiceStationModalProps> = ({
  gameState,
  setGameState,
  onClose,
  onOpenChargingTerminal,
}) => {
  const [activeTab, setActiveTab] = useState<'garage' | 'paint'>('garage');
  const [repairingState, setRepairingState] = useState<{
    partKey: 'thruster' | 'levitation' | 'coupling' | 'all';
    progress: number;
    cost: number;
  } | null>(null);

  const repairIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (repairIntervalRef.current) {
        clearInterval(repairIntervalRef.current);
      }
    };
  }, []);

  const parts = gameState.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 };
  const isNear = gameState.isNearServiceStation ?? false;
  const boardHealth = gameState.boardHealth ?? Math.round((parts.thruster + parts.levitation + parts.coupling) / 3);
  const fallsCount = gameState.balanceLossCount ?? 0;
  const boardUps = upgradesOf(gameState);
  const maxFalls = boardUps.gyroAntiFall ? 25 : 15;
  const isPowered = gameState.isBoardPowered ?? true;

  const hasExpressKit = boardUps.expressRepairKit ?? false;
  const rawFullRepairCost = hasExpressKit ? 500 : 1000;
  const discountedFullRepair = getDiscountedItemPrice('service_repair', rawFullRepairCost, gameState.subscriptionTier, { healthPercent: boardHealth });
  const fullRepairCost = discountedFullRepair === 0 ? 0 : getTotalPriceWithTax(discountedFullRepair);
  const repairDiscount = hasExpressKit ? 0.5 : 1.0;

  // Pricing: $2 per 1% wear for thruster and levitation, $2.5 for power coupling
  const rawThruster = Math.ceil((100 - parts.thruster) * 2 * repairDiscount);
  const rawLevitation = Math.ceil((100 - parts.levitation) * 2 * repairDiscount);
  const rawCoupling = Math.ceil((100 - parts.coupling) * 2.5 * repairDiscount);

  const discThruster = getDiscountedItemPrice('service_repair', rawThruster, gameState.subscriptionTier, { healthPercent: parts.thruster });
  const discLevitation = getDiscountedItemPrice('service_repair', rawLevitation, gameState.subscriptionTier, { healthPercent: parts.levitation });
  const discCoupling = getDiscountedItemPrice('service_repair', rawCoupling, gameState.subscriptionTier, { healthPercent: parts.coupling });

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const costThruster = discThruster === 0 ? 0 : round2(getTotalPriceWithTax(discThruster));
  const costLevitation = discLevitation === 0 ? 0 : round2(getTotalPriceWithTax(discLevitation));
  const costCoupling = discCoupling === 0 ? 0 : round2(getTotalPriceWithTax(discCoupling));
  const totalCost = round2(costThruster + costLevitation + costCoupling);
  // A part needs work below 100 % (the wear is a decimal value: shown rounded)
  const worn = (v: number) => v < 99.5;
  const needsRepair = worn(parts.thruster) || worn(parts.levitation) || worn(parts.coupling);
  /** Price label: amounts to the cent, "free" when the insurance covers it. */
  const priceLabel = (c: number) => (c <= 0 ? (gameState.subscriptionTier === 'elite' ? 'gratuit · Elite' : 'gratuit') : `${fmtMoney(c)}`);

  const startRepairAnimation = (
    partKey: 'thruster' | 'levitation' | 'coupling' | 'all',
    cost: number,
    onComplete: () => void
  ) => {
    if (repairingState) return;
    audioEngine.playChime();
    setRepairingState({ partKey, progress: 0, cost });

    let currentProgress = 0;
    if (repairIntervalRef.current) clearInterval(repairIntervalRef.current);

    const durationMs = 1200;
    const intervalMs = 30;
    const increment = 100 / (durationMs / intervalMs);

    repairIntervalRef.current = setInterval(() => {
      currentProgress += increment;
      if (currentProgress >= 100) {
        if (repairIntervalRef.current) clearInterval(repairIntervalRef.current);
        repairIntervalRef.current = null;
        setRepairingState(null);
        audioEngine.playPurchaseSound();
        onComplete();
      } else {
        setRepairingState({ partKey, progress: Math.min(99, currentProgress), cost });
      }
    }, intervalMs);
  };

  const repairPart = (partKey: 'thruster' | 'levitation' | 'coupling', cost: number) => {
    if (!isNear || isPowered || gameState.money < cost || repairingState) return;

    startRepairAnimation(partKey, cost, () => {
      setGameState((prev) => {
        const currentParts = prev.partsCondition ?? { thruster: 100, levitation: 100, coupling: 100 };
        const updatedParts = {
          ...currentParts,
          [partKey]: 100,
        };
        const newHealth = Math.round((updatedParts.thruster + updatedParts.levitation + updatedParts.coupling) / 3);
        const equippedId = prev.equippedHoverboardId ?? 0;
        const conditions = { ...(prev.hoverboardConditions || {}), [equippedId]: updatedParts };
        const healths = { ...(prev.hoverboardHealths || {}), [equippedId]: newHealth };
        return {
          ...prev,
          money: Math.max(0, prev.money - cost),
          boardHealth: newHealth,
          partsCondition: updatedParts,
          hoverboardConditions: conditions,
          hoverboardHealths: healths,
        };
      });
    });
  };

  const repairAll = () => {
    if (!isNear || isPowered || gameState.money < totalCost || !needsRepair || repairingState) return;

    startRepairAnimation('all', totalCost, () => {
      setGameState((prev) => {
        const fullParts = { thruster: 100, levitation: 100, coupling: 100 };
        const equippedId = prev.equippedHoverboardId ?? 0;
        const conditions = { ...(prev.hoverboardConditions || {}), [equippedId]: fullParts };
        const healths = { ...(prev.hoverboardHealths || {}), [equippedId]: 100 };
        return {
          ...prev,
          money: Math.max(0, prev.money - totalCost),
          boardHealth: 100,
          balanceLossCount: 0,
          partsCondition: fullParts,
          hoverboardConditions: conditions,
          hoverboardHealths: healths,
        };
      });
    });
  };

  const repairFullSystem = () => {
    if (isPowered || gameState.money < fullRepairCost) return;
    audioEngine.playPurchaseSound();
    setGameState((prev) => {
      const fullParts = { thruster: 100, levitation: 100, coupling: 100 };
      const equippedId = prev.equippedHoverboardId ?? 0;
      const conditions = { ...(prev.hoverboardConditions || {}), [equippedId]: fullParts };
      const healths = { ...(prev.hoverboardHealths || {}), [equippedId]: 100 };
      return {
        ...prev,
        money: Math.max(0, prev.money - fullRepairCost),
        boardHealth: 100,
        balanceLossCount: 0,
        partsCondition: fullParts,
        hoverboardConditions: conditions,
        hoverboardHealths: healths,
      };
    });
  };

  const buyUpgrade = (upgradeId: keyof UpgradesOwned, basePrice: number) => {
    const discounted = getDiscountedItemPrice('upgrade', basePrice, gameState.subscriptionTier);
    const finalPriceTtc = getTotalPriceWithTax(discounted);
    if (gameState.money < finalPriceTtc) return;
    audioEngine.playPurchaseSound();
    // for the board ridden: each board has its own upgrades
    setGameState((prev) => ({
      ...prev,
      money: parseFloat(Math.max(0, prev.money - finalPriceTtc).toFixed(2)),
      boardUpgrades: { ...(prev.boardUpgrades || {}), [prev.equippedHoverboardId]: { ...upgradesOf(prev), [upgradeId]: true } },
    }));
  };

  // Computed values during active repair animation
  const isThrusterRepairing = repairingState && (repairingState.partKey === 'thruster' || repairingState.partKey === 'all');
  const isLevitationRepairing = repairingState && (repairingState.partKey === 'levitation' || repairingState.partKey === 'all');
  const isCouplingRepairing = repairingState && (repairingState.partKey === 'coupling' || repairingState.partKey === 'all');

  const animatedThruster = isThrusterRepairing
    ? Math.min(100, Math.round(parts.thruster + (100 - parts.thruster) * (repairingState.progress / 100)))
    : parts.thruster;

  const animatedLevitation = isLevitationRepairing
    ? Math.min(100, Math.round(parts.levitation + (100 - parts.levitation) * (repairingState.progress / 100)))
    : parts.levitation;

  const animatedCoupling = isCouplingRepairing
    ? Math.min(100, Math.round(parts.coupling + (100 - parts.coupling) * (repairingState.progress / 100)))
    : parts.coupling;

  const animatedOverallHealth = repairingState
    ? Math.round((animatedThruster + animatedLevitation + animatedCoupling) / 3)
    : boardHealth;

  const getStatusColor = (health: number) => {
    if (health > 60) return 'text-emerald-400';
    if (health > 25) return 'text-amber-400';
    return 'text-red-500 animate-pulse';
  };

  const getStatusBg = (health: number) => {
    if (health > 60) return 'bg-emerald-500';
    if (health > 25) return 'bg-amber-500';
    return 'bg-red-500';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200 short:p-0 short:items-stretch">
      <div 
        id="service-station-modal"
        className="bg-[#0b0c14] border-2 border-cyan-500/30 w-full max-w-2xl rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(6,182,212,0.25)] flex flex-col max-h-[90dvh] relative short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0"
      >
        {/* Glow highlight */}
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-cyan-500/5 blur-[80px] rounded-full pointer-events-none" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-purple-500/5 blur-[80px] rounded-full pointer-events-none" />

        {/* Header */}
        <div className="p-6 border-b border-white/5 flex items-center justify-between relative shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white tracking-tight uppercase italic flex items-center gap-2">
                Station-Service & Diagnostics
              </h2>
              <p className="text-white/40 text-xs mt-0.5">
                Maintenance technique et réparation des composants de l'hoverboard.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Tab Selection */}
        <div className="flex border-b border-white/10 bg-black/20 p-2 space-x-2">
          <button
            onClick={() => setActiveTab('garage')}
            className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all ${
              activeTab === 'garage'
                ? 'bg-cyan-600 text-white shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            Garage / Réparation
          </button>
          <button
            onClick={() => setActiveTab('paint')}
            className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all ${
              activeTab === 'paint'
                ? 'bg-fuchsia-600 text-white shadow-[0_0_15px_rgba(217,70,239,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            Paint Booth
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {activeTab === 'garage' ? (
            <>
              {/* Station Proximity Alert Banner */}
              {onOpenChargingTerminal && (
                <div className="bg-gradient-to-r from-slate-950 via-cyan-950/60 to-slate-950 border border-cyan-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-[0_0_20px_rgba(6,182,212,0.2)]">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-300">
                      <Zap className="w-5 h-5 animate-pulse" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-cyan-300 font-mono uppercase tracking-wider">
                        Borne EV Supercharger 800V
                      </h3>
                      <p className="text-white/60 text-xs">
                        Interface de recharge interactive avec bouton poussoir de borne.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      onClose();
                      onOpenChargingTerminal();
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs font-mono uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.5)] shrink-0"
                  >
                    ⚡ Ouvrir la Borne de Recharge
                  </button>
                </div>
              )}

              {/* Active Repair Progress Banner */}
              {repairingState && (
                <div className="bg-gradient-to-r from-cyan-950/80 via-indigo-950/80 to-slate-950 border-2 border-cyan-400 rounded-2xl p-4 shadow-[0_0_30px_rgba(6,182,212,0.35)] animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-3">
                      <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-300">
                        <Wrench className="w-5 h-5 animate-spin" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-cyan-300 uppercase tracking-wider font-mono flex items-center gap-1.5">
                          <span>Restauration Nanotechnologique...</span>
                          <Sparkles className="w-3.5 h-3.5 text-yellow-300 animate-pulse" />
                        </h4>
                        <p className="text-[11px] text-white/70">
                          {repairingState.partKey === 'all'
                            ? "Régénération intégrale de tous les composants de l'hoverboard"
                            : repairingState.partKey === 'thruster'
                            ? "Recalibrage des injecteurs d'alignement de poussée"
                            : repairingState.partKey === 'levitation'
                            ? "Régénération des patins conducteurs de lévitation"
                            : "Reconfiguration du couplage d'énergie ionique"}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono font-black text-sm text-cyan-300 bg-cyan-500/20 px-3 py-1 rounded-lg border border-cyan-400/40 shrink-0">
                      {Math.round(repairingState.progress)}%
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full bg-black/60 h-3.5 rounded-full overflow-hidden relative border border-cyan-500/40 p-0.5 shadow-inner">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-500 via-teal-400 to-indigo-500 rounded-full transition-all duration-75 shadow-[0_0_15px_rgba(6,182,212,0.8)] relative overflow-hidden"
                      style={{ width: `${repairingState.progress}%` }}
                    >
                      <div className="absolute inset-0 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.4),transparent)] animate-pulse" />
                    </div>
                  </div>
                </div>
              )}

              {isNear ? (
                <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 flex items-start space-x-3 animate-pulse">
                  <Sparkles className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">Connecté à la Station-Service !</h3>
                    <p className="text-white/60 text-xs mt-0.5">
                      Pont élévateur ionique actif. Vous pouvez réparer vos pièces à l'aide des outils de diagnostic et de l'assistance automatisée.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 flex items-start space-x-3">
                  <AlertTriangle className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider">Hors Station de Service</h3>
                    <p className="text-white/60 text-xs mt-1 leading-relaxed">
                      Vous pouvez diagnostiquer votre matériel à distance, mais la réparation requiert un équipement d'atelier. 
                      <strong className="text-cyan-300 block mt-1">
                        📍 Rendez-vous à une borne de recharge cyan sur la carte, puis descendez de votre hoverboard (touche E) pour vous connecter.
                      </strong>
                    </p>
                  </div>
                </div>
              )}
              {isPowered && (
                 <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 flex items-start space-x-3">
                  <AlertTriangle className="w-5 h-5 text-red-400 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-xs font-bold text-red-300 uppercase tracking-wider">Hoverboard Allumé</h3>
                    <p className="text-white/60 text-xs mt-0.5">
                      Veuillez éteindre l'hoverboard pour effectuer des modifications ou réparations.
                    </p>
                    <button
                      onClick={() => {
                        audioEngine.playBuzzer();
                        setGameState((prev) => ({ ...prev, isBoardPowered: false, isMounted: false, isAutopilotOn: false, isCruiseControlOn: false }));
                      }}
                      className="mt-2 px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-400/50 text-red-100 text-xs font-bold"
                    >
                      Éteindre maintenant [F]
                    </button>
                  </div>
                </div>
              )}
              {/* Money & Board Overall Health Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex items-center justify-between">
                  <span className="text-xs text-white/50 uppercase font-mono tracking-wider">Votre Solde Actuel</span>
                  <div className="flex items-center space-x-2 font-mono font-bold text-lg text-amber-300">
                    <Coins className="w-5 h-5 text-amber-400" />
                    <span>{fmtMoney(gameState.money)}</span>
                  </div>
                </div>

                <div className="bg-white/5 border border-white/10 rounded-2xl p-4 flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <HeartPulse className="w-5 h-5 text-rose-400" />
                    <span className="text-xs text-white/50 uppercase font-mono tracking-wider">Santé Hoverboard</span>
                  </div>
                  <div className="flex items-center space-x-2 font-mono font-black text-lg">
                    <span className={getStatusColor(animatedOverallHealth)}>{Math.round(animatedOverallHealth)}%</span>
                  </div>
                </div>
              </div>

              {/* Balance Loss Counter Tracker */}
              <div className="bg-cyan-950/30 border border-cyan-500/20 rounded-2xl p-4 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <Shield className="w-5 h-5 text-cyan-400" />
                  <div>
                    <span className="text-xs font-bold text-white uppercase italic block">Pertes d'Équilibre Consécutives</span>
                    <span className="text-[11px] text-white/50">Si vous perdez l'équilibre {maxFalls} fois, vous êtes éjecté de l'hoverboard.</span>
                  </div>
                </div>
                <span className="text-sm font-mono font-black text-cyan-300 bg-cyan-500/10 px-3 py-1.5 rounded-lg border border-cyan-500/30">
                  {fallsCount} / {maxFalls} Chutes
                </span>
              </div>

              {/* Parts Diagnostic List */}
              <div className="space-y-4">
                <h3 className="text-xs font-bold text-white/40 uppercase tracking-widest font-mono">
                  Rapport d'État Systèmes
                </h3>

                {/* Part 1: Thrusters */}
                <div className={`border rounded-2xl p-5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  isThrusterRepairing
                    ? 'border-cyan-400/80 bg-cyan-500/10 shadow-[0_0_20px_rgba(6,182,212,0.25)]'
                    : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.04]'
                }`}>
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <span className="text-sm font-bold text-white uppercase italic">1. Injecteurs d'Alignement de Poussée</span>
                        {isThrusterRepairing && (
                          <span className="text-[10px] font-bold font-mono text-cyan-300 bg-cyan-500/20 px-2 py-0.5 rounded border border-cyan-400/40 animate-pulse">
                            RESTAURATION...
                          </span>
                        )}
                      </div>
                      <span className={`text-sm font-mono font-black ${getStatusColor(animatedThruster)}`}>
                        {Math.round(animatedThruster)}%
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden relative">
                      <div 
                        className={`h-full transition-all duration-150 ${
                          isThrusterRepairing
                            ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 animate-pulse'
                            : getStatusBg(animatedThruster)
                        }`}
                        style={{ width: `${animatedThruster}%` }}
                      />
                    </div>

                    <div className="flex items-start space-x-1.5 text-[11px] text-white/50 leading-relaxed">
                      <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      <span>
                        Influence la vitesse de pointe. À 0% de santé, votre vitesse maximale est amputée de <strong className="text-red-400">40%</strong>.
                      </span>
                    </div>
                  </div>

                  {/* Repair Action Button */}
                  <div className="shrink-0 flex items-center">
                    {!worn(animatedThruster) && !isThrusterRepairing ? (
                      <span className="text-xs font-bold font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 rounded-xl">
                        Composant Intact
                      </span>
                    ) : (
                      <button
                        disabled={!isNear || isPowered || gameState.money < costThruster || repairingState !== null}
                        onClick={() => repairPart('thruster', costThruster)}
                        className={`w-full md:w-auto font-mono text-xs font-bold px-4 py-2.5 rounded-xl transition-all uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                          isThrusterRepairing
                            ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-400 cursor-wait'
                            : !isNear || isPowered || repairingState !== null
                            ? 'bg-white/5 text-white/30 border border-white/5 cursor-not-allowed'
                            : gameState.money < costThruster
                            ? 'bg-red-500/10 text-red-400 border border-red-500/20 cursor-not-allowed'
                            : 'bg-cyan-500 hover:bg-cyan-400 text-black cursor-pointer shadow-[0_2px_10px_rgba(6,182,212,0.3)]'
                        }`}
                      >
                        {isThrusterRepairing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                            <span>Réparation...</span>
                          </>
                        ) : (
                          <>
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Réparer ({priceLabel(costThruster)})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Part 2: Levitation Pads */}
                <div className={`border rounded-2xl p-5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  isLevitationRepairing
                    ? 'border-cyan-400/80 bg-cyan-500/10 shadow-[0_0_20px_rgba(6,182,212,0.25)]'
                    : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.04]'
                }`}>
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <span className="text-sm font-bold text-white uppercase italic">2. Patins Conducteurs de Lévitation</span>
                        {isLevitationRepairing && (
                          <span className="text-[10px] font-bold font-mono text-cyan-300 bg-cyan-500/20 px-2 py-0.5 rounded border border-cyan-400/40 animate-pulse">
                            RESTAURATION...
                          </span>
                        )}
                      </div>
                      <span className={`text-sm font-mono font-black ${getStatusColor(animatedLevitation)}`}>
                        {Math.round(animatedLevitation)}%
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden relative">
                      <div 
                        className={`h-full transition-all duration-150 ${
                          isLevitationRepairing
                            ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 animate-pulse'
                            : getStatusBg(animatedLevitation)
                        }`}
                        style={{ width: `${animatedLevitation}%` }}
                      />
                    </div>

                    <div className="flex items-start space-x-1.5 text-[11px] text-white/50 leading-relaxed">
                      <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      <span>
                        Assure la stabilité de sustentation. L'usure réduit la hauteur de survol et provoque un <strong className="text-amber-400">tangage instable (tremblements)</strong>.
                      </span>
                    </div>
                  </div>

                  {/* Repair Action Button */}
                  <div className="shrink-0 flex items-center">
                    {!worn(animatedLevitation) && !isLevitationRepairing ? (
                      <span className="text-xs font-bold font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 rounded-xl">
                        Composant Intact
                      </span>
                    ) : (
                      <button
                        disabled={!isNear || isPowered || gameState.money < costLevitation || repairingState !== null}
                        onClick={() => repairPart('levitation', costLevitation)}
                        className={`w-full md:w-auto font-mono text-xs font-bold px-4 py-2.5 rounded-xl transition-all uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                          isLevitationRepairing
                            ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-400 cursor-wait'
                            : !isNear || isPowered || repairingState !== null
                            ? 'bg-white/5 text-white/30 border border-white/5 cursor-not-allowed'
                            : gameState.money < costLevitation
                            ? 'bg-red-500/10 text-red-400 border border-red-500/20 cursor-not-allowed'
                            : 'bg-cyan-500 hover:bg-cyan-400 text-black cursor-pointer shadow-[0_2px_10px_rgba(6,182,212,0.3)]'
                        }`}
                      >
                        {isLevitationRepairing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                            <span>Réparation...</span>
                          </>
                        ) : (
                          <>
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Réparer ({priceLabel(costLevitation)})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Part 3: Power Coupling */}
                <div className={`border rounded-2xl p-5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  isCouplingRepairing
                    ? 'border-cyan-400/80 bg-cyan-500/10 shadow-[0_0_20px_rgba(6,182,212,0.25)]'
                    : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.04]'
                }`}>
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <span className="text-sm font-bold text-white uppercase italic">3. Couplage d'Énergie & ESC Ionique</span>
                        {isCouplingRepairing && (
                          <span className="text-[10px] font-bold font-mono text-cyan-300 bg-cyan-500/20 px-2 py-0.5 rounded border border-cyan-400/40 animate-pulse">
                            RESTAURATION...
                          </span>
                        )}
                      </div>
                      <span className={`text-sm font-mono font-black ${getStatusColor(animatedCoupling)}`}>
                        {Math.round(animatedCoupling)}%
                      </span>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full bg-white/5 h-2 rounded-full overflow-hidden relative">
                      <div 
                        className={`h-full transition-all duration-150 ${
                          isCouplingRepairing
                            ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 animate-pulse'
                            : getStatusBg(animatedCoupling)
                        }`}
                        style={{ width: `${animatedCoupling}%` }}
                      />
                    </div>

                    <div className="flex items-start space-x-1.5 text-[11px] text-white/50 leading-relaxed">
                      <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      <span>
                        Gère l'efficacité énergétique du circuit de puissance. À 0% de santé, la consommation de batterie est multipliée par <strong className="text-red-400">2.5x</strong>.
                      </span>
                    </div>
                  </div>

                  {/* Repair Action Button */}
                  <div className="shrink-0 flex items-center">
                    {!worn(animatedCoupling) && !isCouplingRepairing ? (
                      <span className="text-xs font-bold font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-4 py-2 rounded-xl">
                        Composant Intact
                      </span>
                    ) : (
                      <button
                        disabled={!isNear || isPowered || gameState.money < costCoupling || repairingState !== null}
                        onClick={() => repairPart('coupling', costCoupling)}
                        className={`w-full md:w-auto font-mono text-xs font-bold px-4 py-2.5 rounded-xl transition-all uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                          isCouplingRepairing
                            ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-400 cursor-wait'
                            : !isNear || isPowered || repairingState !== null
                            ? 'bg-white/5 text-white/30 border border-white/5 cursor-not-allowed'
                            : gameState.money < costCoupling
                            ? 'bg-red-500/10 text-red-400 border border-red-500/20 cursor-not-allowed'
                            : 'bg-cyan-500 hover:bg-cyan-400 text-black cursor-pointer shadow-[0_2px_10px_rgba(6,182,212,0.3)]'
                        }`}
                      >
                        {isCouplingRepairing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                            <span>Réparation...</span>
                          </>
                        ) : (
                          <>
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Réparer ({priceLabel(costCoupling)})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

              </div>

              {/* Améliorations High-Tech */}
              <div className="space-y-4 pt-4 border-t border-white/5">
                <h3 className="text-xs font-bold text-cyan-400 uppercase tracking-widest font-mono flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  Améliorations Systèmes & Protections
                </h3>
                <p className="text-[11px] text-white/50">{t('upgrades_per_board', gameState.language || 'fr', { board: getHoverboard(gameState.equippedHoverboardId).name })}</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {UPGRADE_MODELS.map((upg) => {
                    const isOwned = Boolean(boardUps[upg.id]);
                    const discountedPrice = getDiscountedItemPrice('upgrade', upg.price, gameState.subscriptionTier);
                    const upgradePriceTtc = getTotalPriceWithTax(discountedPrice);
                    const canAfford = gameState.money >= upgradePriceTtc;

                    return (
                      <div
                        key={upg.id}
                        className={`p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                          isOwned
                            ? 'bg-cyan-500/10 border-cyan-500/40'
                            : 'bg-white/[0.02] border-white/5 hover:border-white/20'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-xs font-black text-white uppercase italic">{upg.name}</span>
                            {isOwned && (
                              <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30">
                                <Check className="w-3 h-3" /> ACQUIS
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-white/60 leading-relaxed mb-3">{upg.description}</p>
                        </div>

                        {!isOwned && (
                          <button
                            disabled={isPowered || !canAfford}
                            onClick={() => buyUpgrade(upg.id, upg.price)}
                            className={`w-full py-2 px-3 rounded-xl font-bold text-xs font-mono uppercase transition-all flex items-center justify-center gap-1.5 ${
                              isPowered || !canAfford
                                ? 'bg-white/5 text-white/30 border border-white/5 cursor-not-allowed'
                                : 'bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-black shadow-[0_2px_10px_rgba(6,182,212,0.3)] cursor-pointer'
                            }`}
                          >
                            <Coins className="w-3.5 h-3.5 text-black" />
                            <span>Acheter ({fmtMoney(upgradePriceTtc)} TTC)</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-6">
              {/* Power Off Warning Banner */}
              {isPowered ? (
                <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 flex items-center justify-between animate-pulse">
                  <div className="flex items-center space-x-3">
                    <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
                    <div>
                      <h3 className="text-xs font-bold text-red-300 uppercase tracking-wider">Hoverboard Sous Tension</h3>
                      <p className="text-white/60 text-xs mt-0.5">
                        Vous devez éteindre l'hoverboard (<strong className="text-white">Touche F</strong>) pour appliquer des couleurs et modifier la personnalisation.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      audioEngine.playBuzzer();
                      setGameState((prev) => ({ ...prev, isBoardPowered: false, isMounted: false }));
                    }}
                    className="px-3 py-1.5 rounded-xl bg-red-500 hover:bg-red-400 text-black font-extrabold text-xs uppercase tracking-wider transition-all shrink-0 cursor-pointer"
                  >
                    Éteindre [F]
                  </button>
                </div>
              ) : (
                <div className="bg-fuchsia-500/10 border border-fuchsia-500/20 rounded-2xl p-3 flex items-center space-x-3">
                  <Sparkles className="w-5 h-5 text-fuchsia-400 shrink-0" />
                  <p className="text-xs text-fuchsia-200">
                    Série d'Atelier Peinture : Sélectionnez vos teintes néon LED, vos motifs de châssis et vos skins de particules de propulsion !
                  </p>
                </div>
              )}

              {/* SECTION A: COULEURS LED & NEON */}
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="text-xs font-bold text-fuchsia-400 uppercase tracking-widest font-mono flex items-center gap-2">
                    <Palette className="w-4 h-4 text-fuchsia-400" />
                    Personnalisation NÉON LED & Châssis
                  </h3>
                  <span className="text-[10px] text-white/40 font-mono">
                    Actuel: {gameState.customization?.customLedColor || 'Défaut Modèle'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { name: 'Cyan Néon', color: '#06b6d4' },
                    { name: 'Fuchsia Hyper', color: '#d946ef' },
                    { name: 'Émeraude Matrix', color: '#10b981' },
                    { name: 'Ambre Photon', color: '#f59e0b' },
                    { name: 'Rouge Laser', color: '#ef4444' },
                    { name: 'Violet Tachyon', color: '#8b5cf6' },
                    { name: 'Blanc Pur', color: '#ffffff' },
                    { name: 'Or Solaire', color: '#facc15' },
                  ].map((preset) => {
                    const isSelected = gameState.customization?.customLedColor === preset.color;
                    return (
                      <button
                        key={preset.color}
                        disabled={isPowered}
                        onClick={() => {
                          if (isPowered) return;
                          audioEngine.playChime();
                          setGameState((prev) => {
                            const bId = prev.equippedHoverboardId;
                            const boardCusts = prev.boardCustomizations || {};
                            const currentCust = boardCusts[bId] || prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' };
                            return {
                              ...prev,
                              boardCustomizations: { ...boardCusts, [bId]: { ...currentCust, customLedColor: preset.color } },
                              customization: { ...(prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' }), customLedColor: preset.color },
                            };
                          });
                        }}
                        className={`p-2.5 rounded-xl border flex items-center space-x-2 transition-all ${
                          isPowered ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:scale-102'
                        } ${
                          isSelected ? 'border-fuchsia-400 bg-fuchsia-500/20 shadow-[0_0_12px_rgba(217,70,239,0.3)]' : 'border-white/10 bg-white/5'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full border border-white/40 shrink-0" style={{ backgroundColor: preset.color }} />
                        <span className="text-[11px] font-bold text-white truncate">{preset.name}</span>
                      </button>
                    );
                  })}

                  {/* HTML Color Picker for Custom Hex */}
                  <div className="p-2 rounded-xl border border-white/10 bg-white/5 flex items-center space-x-2 col-span-2 sm:col-span-2">
                    <input
                      type="color"
                      disabled={isPowered}
                      value={gameState.customization?.customLedColor || '#06b6d4'}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGameState((prev) => {
                          const bId = prev.equippedHoverboardId;
                          const boardCusts = prev.boardCustomizations || {};
                          const currentCust = boardCusts[bId] || prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' };
                          return {
                            ...prev,
                            boardCustomizations: { ...boardCusts, [bId]: { ...currentCust, customLedColor: val } },
                            customization: { ...(prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' }), customLedColor: val },
                          };
                        });
                      }}
                      className="w-8 h-8 rounded-lg bg-transparent border-0 cursor-pointer"
                      title="Pipette de couleur personnalisée"
                    />
                    <div className="flex-1">
                      <span className="text-[10px] text-white/50 block font-mono">Sélecteur Personnalisé</span>
                      <span className="text-xs font-mono font-bold text-fuchsia-300">
                        {gameState.customization?.customLedColor || '#06b6d4'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION B: SKINS & EFFETS DE PROPULSION */}
              <div className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-xs font-bold text-cyan-400 uppercase tracking-widest font-mono flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  Skins de Particules & Traînée Haute Vitesse
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { id: 'standard', name: 'Standard Cyan Spark', desc: 'Particules lumineuses cyan classiques', color: '#06b6d4' },
                    { id: 'hyper_plasma', name: 'Hyper Plasma Pink', desc: 'Traînée fuchsia intense à haute vitesse', color: '#d946ef' },
                    { id: 'overdrive_vortex', name: 'Overdrive Vortex Purple', desc: 'Spires de particules électro-violettes', color: '#8b5cf6' },
                    { id: 'antimatter_gold', name: 'Antimatter Gold Sparkles', desc: 'Nuage d\'étincelles d\'or haute température', color: '#facc15' },
                    { id: 'cosmic_tachyon', name: 'Cosmic Tachyon Stream', desc: 'Traînée d\'étoiles et tachyons cosmiques', color: '#10b981' },
                  ].map((skin) => {
                    const isEquipped = (gameState.customization?.thrusterGlow || 'standard') === skin.id;
                    return (
                      <button
                        key={skin.id}
                        disabled={isPowered}
                        onClick={() => {
                          if (isPowered) return;
                          audioEngine.playChime();
                          setGameState((prev) => {
                            const bId = prev.equippedHoverboardId;
                            const boardCusts = prev.boardCustomizations || {};
                            const currentCust = boardCusts[bId] || prev.customization || { customLedColor: null, decalPattern: 'standard' };
                            return {
                              ...prev,
                              boardCustomizations: { ...boardCusts, [bId]: { ...currentCust, thrusterGlow: skin.id as any } },
                              customization: { ...(prev.customization || { customLedColor: null, decalPattern: 'standard' }), thrusterGlow: skin.id as any },
                            };
                          });
                        }}
                        className={`p-3 rounded-2xl border text-left transition-all flex items-center justify-between ${
                          isPowered ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:scale-101'
                        } ${
                          isEquipped
                            ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.25)]'
                            : 'bg-white/5 border-white/10 hover:border-white/30'
                        }`}
                      >
                        <div className="flex items-center space-x-3">
                          <span className="w-4 h-4 rounded-full shrink-0 border border-white/40 shadow-sm" style={{ backgroundColor: skin.color }} />
                          <div>
                            <span className="text-xs font-black text-white uppercase italic block">{skin.name}</span>
                            <span className="text-[10px] text-white/50 block mt-0.5">{skin.desc}</span>
                          </div>
                        </div>
                        {isEquipped && (
                          <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/40 shrink-0">
                            ÉQUIPÉ
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer / Bulk Repair All */}
        <div className="p-6 border-t border-white/5 bg-white/[0.01] flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0">
          <div>
            <span className="text-[10px] text-white/40 uppercase font-mono block">Révision Intégrale</span>
            <span className="text-xs text-white/60">Remettez à neuf l'ensemble des systèmes en un clic.</span>
          </div>

          {!needsRepair && !repairingState ? (
            <span className="text-xs font-bold font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-6 py-3.5 rounded-2xl">
              Votre Hoverboard est à 100% Neuf !
            </span>
          ) : (
            <button
              disabled={!isNear || isPowered || gameState.money < totalCost || repairingState !== null}
              onClick={repairAll}
              className={`w-full sm:w-auto py-3.5 px-6 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${
                repairingState !== null
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400 cursor-wait'
                  : !isNear || isPowered
                  ? 'bg-white/5 text-white/30 border border-white/10 cursor-not-allowed'
                  : gameState.money < totalCost
                  ? 'bg-red-500/15 text-red-400 border border-red-500/20 cursor-not-allowed'
                  : 'bg-gradient-to-r from-cyan-500 to-indigo-500 hover:from-cyan-400 hover:to-indigo-400 text-black font-extrabold cursor-pointer shadow-[0_4px_20px_rgba(6,182,212,0.3)] hover:scale-102 active:scale-98'
              }`}
            >
              {repairingState !== null ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                  <span>Réparation... ({Math.round(repairingState.progress)}%)</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-black" />
                  <span>Tout Remettre à Neuf ({priceLabel(totalCost)})</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
