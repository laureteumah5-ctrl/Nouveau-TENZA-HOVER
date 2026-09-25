import React, { useState, useEffect, useRef } from 'react';
import { GameState } from '../types';
import { X, Zap, BatteryCharging, Power, CreditCard, Sparkles, AlertCircle, CheckCircle2, ShieldCheck, RefreshCw, Wrench } from 'lucide-react';
import { audioEngine } from '../utils/audio';
import { getEffectiveStats } from '../utils/stats';
import { getDiscountedItemPrice, INSURANCE_PLANS, TAX_RATE, getTaxAmount, getTotalPriceWithTax } from '../utils/subscriptions';

interface ChargingTerminalModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
  onOpenServiceStation?: () => void;
}

export const ChargingTerminalModal: React.FC<ChargingTerminalModalProps> = ({
  gameState,
  setGameState,
  onClose,
  onOpenServiceStation,
}) => {
  const effectiveStats = getEffectiveStats(gameState);
  const maxAutonomy = effectiveStats.totalMaxAutonomy;
  const currentBattery = gameState.currentBatteryKm;
  const batteryRatio = Math.min(Math.max(currentBattery / maxAutonomy, 0), 1);

  // Sync gameState in a ref to avoid stale closure issues and nested setState calls in the live charging loop
  const gameStateRef = useRef(gameState);
  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  const isOnHighway = gameState.playerPosition.z > 500 || Math.abs(gameState.playerPosition.x) === 20;

  // Local EV terminal interactive states
  const [isCablePlugged, setIsCablePlugged] = useState<boolean>(gameState.isCharging);
  const [selectedKwMode, setSelectedKwMode] = useState<number>(isOnHighway ? 500 : 150); // 22, 150, 350, or 500 kW
  const [baseSessionKwhAdded, setBaseSessionKwhAdded] = useState<number>(0);
  const [baseSessionCostBilled, setBaseSessionCostBilled] = useState<number>(0);
  const [isPaymentApproved, setIsPaymentApproved] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isChargingActive = gameState.isCharging;

  // Track starting stats for live charging session to compute telemetry without setState in loops
  const startBatteryRef = useRef<number>(currentBattery);
  const startMoneyRef = useRef<number>(gameState.money);
  const prevIsChargingRef = useRef<boolean>(isChargingActive);

  useEffect(() => {
    if (isChargingActive && !prevIsChargingRef.current) {
      startBatteryRef.current = currentBattery;
      startMoneyRef.current = gameState.money;
    }
    prevIsChargingRef.current = isChargingActive;
  }, [isChargingActive, currentBattery, gameState.money]);

  const liveKwhAdded = isChargingActive
    ? Math.max(0, (currentBattery - startBatteryRef.current) / 8.0)
    : 0;
  const liveCostBilled = isChargingActive
    ? Math.max(0, startMoneyRef.current - gameState.money)
    : 0;

  const totalSessionKwhAdded = baseSessionKwhAdded + liveKwhAdded;
  const totalSessionCostBilled = baseSessionCostBilled + liveCostBilled;

  const voltageDisplay = isChargingActive
    ? 795.0 + ((currentBattery * 123.45) % 8.0)
    : 0;
  const currentAmps = isChargingActive
    ? 180 * (selectedKwMode / 150) + ((currentBattery * 67.89) % 15.0)
    : 0;

  // Tariff rates per kWh ($/kWh)
  const TARIFFS: Record<number, { pricePerKwh: number; name: string; desc: string }> = {
    22: { pricePerKwh: 0.25, name: 'Eco AC 22 kW', desc: 'Tarif Standard: 0,25 $/kWh (+18,56% taxe)' },
    150: { pricePerKwh: 0.45, name: 'DC Fast 150 kW', desc: 'Tarif Rapide: 0,45 $/kWh (+18,56% taxe)' },
    350: { pricePerKwh: 0.75, name: 'Supercharger 350 kW 800V', desc: 'Ultra-Rapide 800V: 0,75 $/kWh (+18,56% taxe)' },
    500: { pricePerKwh: 1.35, name: '⚡ Tier-3 HyperCharger 500 kW', desc: '⚡ Hyper-Puissance 500 kW Plasma (1.35 $/kWh + 18,56% taxe)' },
  };

  const currentTariff = TARIFFS[selectedKwMode] || TARIFFS[isOnHighway ? 500 : 150];
  const discountedRate = getDiscountedItemPrice('charger', currentTariff.pricePerKwh, gameState.subscriptionTier);
  const activePricePerKwh = getTotalPriceWithTax(discountedRate);

  // Live charging progression tick while terminal modal is active
  useEffect(() => {
    if (!isChargingActive) return;

    let lastTime = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const deltaSec = Math.min((now - lastTime) / 1000, 0.2);
      lastTime = now;

      setGameState((prev) => {
        if (!prev.isCharging) return prev;

        const kwSpeed = prev.chargingKwSpeed || selectedKwMode || 150;
        const basePricePerKwh = kwSpeed === 500 ? 1.35 : (kwSpeed === 350 ? 0.75 : (kwSpeed === 22 ? 0.25 : 0.45));
        const discPrice = getDiscountedItemPrice('charger', basePricePerKwh, prev.subscriptionTier);
        const pricePerKwh = getTotalPriceWithTax(discPrice);
        const kwhAdded = (kwSpeed / 3600) * deltaSec;
        const chargeKm = kwhAdded * 8.0;
        const moneyDeduction = kwhAdded * pricePerKwh;

        const maxAut = getEffectiveStats(prev).totalMaxAutonomy;

        if (prev.money >= moneyDeduction) {
          const newBattery = Math.min(maxAut, prev.currentBatteryKm + chargeKm);
          const newMoney = Math.max(0, prev.money - moneyDeduction);
          const isFull = newBattery >= maxAut - 0.01;

          if (isFull) {
            audioEngine.playPurchaseSound();
          }

          return {
            ...prev,
            currentBatteryKm: newBattery,
            money: parseFloat(newMoney.toFixed(3)),
            chargingProgress: maxAut > 0 ? newBattery / maxAut : 1,
            isCharging: !isFull,
          };
        } else {
          audioEngine.playBuzzer();
          setErrorMessage("❌ Solde insuffisant ! La recharge s'est arrêtée.");
          return {
            ...prev,
            isCharging: false,
          };
        }
      });
    }, 100);

    return () => clearInterval(timer);
  }, [isChargingActive, selectedKwMode, setGameState]);

  // Handle Kw Mode Selection
  const handleSelectKwMode = (kw: number) => {
    audioEngine.playPurchaseSound();
    setSelectedKwMode(kw);
    if (isChargingActive) {
      setGameState((prev) => ({
        ...prev,
        chargingKwSpeed: kw,
      }));
    }
  };

  // Toggle Cable Plug/Unplug
  const handleToggleCable = () => {
    audioEngine.playPurchaseSound();
    if (isCablePlugged) {
      // Unplug cable -> stops charging automatically
      setIsCablePlugged(false);
      setGameState((prev) => ({
        ...prev,
        isCharging: false,
      }));
    } else {
      setIsCablePlugged(true);
      setErrorMessage(null);
    }
  };

  // Big Physical Terminal Push-Button Click
  const handlePressChargingButton = () => {
    setErrorMessage(null);

    if (isChargingActive) {
      // STOP charging
      audioEngine.playBuzzer();
      setGameState((prev) => ({
        ...prev,
        isCharging: false,
      }));
      return;
    }

    // Check if battery already full
    if (currentBattery >= maxAutonomy - 0.1) {
      audioEngine.playBuzzer();
      setErrorMessage("⚡ Batterie déjà chargée à 100% !");
      return;
    }

    // START charging check
    if (gameState.money <= 0) {
      audioEngine.playBuzzer();
      setErrorMessage("❌ Solde insuffisant ! Veuillez trouver du cash ou accomplir des livraisons pour recharger.");
      return;
    }

    if (!isCablePlugged) {
      setIsCablePlugged(true);
    }

    audioEngine.playPurchaseSound();
    setGameState((prev) => ({
      ...prev,
      isCharging: true,
      chargingKwSpeed: selectedKwMode,
    }));
  };

  // Paid Full Recharge Action
  const handlePaidFullCharge = () => {
    setErrorMessage(null);
    const missingKm = Math.max(0, maxAutonomy - currentBattery);
    if (missingKm <= 0.1) {
      setErrorMessage("Batterie déjà chargée à 100% !");
      return;
    }

    // 1 kWh = ~8 km autonomy
    const requiredKwh = missingKm / 8;
    const totalCost = requiredKwh * activePricePerKwh;

    if (totalCost === 0 || gameState.money >= totalCost) {
      // Full charge approved
      audioEngine.playPurchaseSound();
      setIsCablePlugged(true);
      setGameState((prev) => ({
        ...prev,
        currentBatteryKm: maxAutonomy,
        chargingProgress: 1.0,
        isCharging: false,
        money: Math.max(0, prev.money - totalCost),
      }));
      setBaseSessionCostBilled((prev) => prev + totalCost);
      setBaseSessionKwhAdded((prev) => prev + requiredKwh);
      setErrorMessage(`⚡ Recharge complète ${totalCost === 0 ? 'GRATUITE' : `effectuée pour ${totalCost.toFixed(2)}$`}.`);
    } else if (gameState.money > 0 && activePricePerKwh > 0) {
      // Partial charge with available money
      audioEngine.playPurchaseSound();
      const affordableKwh = gameState.money / activePricePerKwh;
      const affordableKm = affordableKwh * 8;
      const newBattery = Math.min(maxAutonomy, currentBattery + affordableKm);
      const spentMoney = gameState.money;

      setIsCablePlugged(true);
      setGameState((prev) => ({
        ...prev,
        currentBatteryKm: newBattery,
        chargingProgress: newBattery / maxAutonomy,
        isCharging: false,
        money: 0,
      }));
      setBaseSessionCostBilled((prev) => prev + spentMoney);
      setBaseSessionKwhAdded((prev) => prev + affordableKwh);
      setErrorMessage(`⚡ Recharge partielle de ${spentMoney.toFixed(2)}$ effectuée avec le solde disponible.`);
    } else {
      audioEngine.playBuzzer();
      setErrorMessage("❌ Solde insuffisant pour la recharge payante !");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200">
      <div 
        id="charging-terminal-modal"
        className="bg-[#090a10] border-2 border-cyan-500/40 w-full max-w-2xl rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(6,182,212,0.3)] flex flex-col max-h-[92vh] relative"
      >
        {/* Neon station glows */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-32 bg-cyan-500/10 blur-[90px] rounded-full pointer-events-none" />
        <div className="absolute bottom-0 right-10 w-80 h-80 bg-emerald-500/10 blur-[90px] rounded-full pointer-events-none" />

        {/* Header Terminal Screen */}
        <div className="p-6 border-b border-white/10 bg-gradient-to-r from-slate-950 via-[#0d121f] to-slate-950 flex items-center justify-between relative shrink-0">
          <div className="flex items-center space-x-3.5">
            <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center shadow-lg transition-all ${
              isChargingActive 
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.5)] animate-pulse'
                : isCablePlugged
                ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_15px_rgba(251,191,36,0.4)]'
                : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-400'
            }`}>
              <BatteryCharging className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] uppercase font-mono font-bold tracking-widest px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                  BORNE DE RECHARGE EV PAYANTE 800V
                </span>
                <span className="text-[10px] font-mono text-white/40">ID: #{gameState.currentStationId || 'STATION-NEO-01'}</span>
              </div>
              <h2 className="text-xl font-black text-white tracking-tight uppercase italic mt-0.5 flex items-center gap-2">
                Station Supercharger Payante
              </h2>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {onOpenServiceStation && (
              <button
                onClick={() => {
                  onClose();
                  onOpenServiceStation();
                }}
                className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/40 text-cyan-300 border border-cyan-400/50 font-mono text-xs font-bold flex items-center space-x-2 transition-all cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.3)]"
                title="Accéder à l'Atelier / Garage de Réparation"
              >
                <Wrench className="w-4 h-4 text-cyan-300" />
                <span className="hidden sm:inline">🛠️ Atelier & Peinture</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-white/60 hover:text-white border border-white/10 transition-all cursor-pointer"
              title="Fermer la borne"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Terminal Main Body */}
        <div className="p-6 overflow-y-auto space-y-6 custom-scrollbar text-white">

          {/* PAYMENT & WALLET BAR */}
          <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 font-mono text-xs shadow-inner">
            <div className="flex items-center space-x-2">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <span className="text-white/60 uppercase">Paiement :</span>
              <span className="text-emerald-300 font-bold flex items-center space-x-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Carte / Contactless Validé</span>
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <span className="text-white/60 uppercase">Solde Disponible :</span>
              <span className="text-yellow-400 font-black text-sm px-2.5 py-1 rounded-lg bg-yellow-400/10 border border-yellow-400/30">
                ${gameState.money.toFixed(2)}
              </span>
            </div>
          </div>

          {/* ATELIER & PEINTURE ACCESS CARD */}
          {onOpenServiceStation && (
            <div className="bg-gradient-to-r from-cyan-950/40 via-slate-900 to-cyan-950/40 border border-cyan-500/30 rounded-2xl p-4 flex flex-col md:flex-row items-center justify-between gap-4 font-mono shadow-md animate-in fade-in duration-200">
              <div className="flex items-center space-x-3.5">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                  <Wrench className="w-5 h-5 animate-pulse" />
                </div>
                <div className="text-left">
                  <h4 className="text-xs font-black uppercase text-cyan-200 tracking-wider">🛠️ ATELIER & PERSONNALISATION DE L'HOVERBOARD</h4>
                  <p className="text-[10px] text-white/50 mt-0.5">Réparez l'état de votre châssis de lévitation ou changez la couleur LED et la propulsion.</p>
                </div>
              </div>
              <button
                onClick={() => {
                  onClose();
                  onOpenServiceStation();
                }}
                className="w-full md:w-auto px-4 py-2.5 bg-cyan-500/20 hover:bg-cyan-500/40 text-cyan-300 border border-cyan-400/50 rounded-xl text-xs font-bold transition-all flex items-center justify-center space-x-2 cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.2)] hover:scale-[1.02]"
              >
                <span>ACCÉDER À L'ATELIER</span>
                <span>➜</span>
              </button>
            </div>
          )}

          {/* Error / Status Alert Banner */}
          {errorMessage && (
            <div className="bg-red-500/15 border border-red-500/40 rounded-2xl p-3.5 flex items-center space-x-3 text-red-200 text-xs font-mono font-bold animate-in fade-in">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* REAL-TIME CHARGING DASHBOARD DISPLAY */}
          <div className="bg-slate-950/90 border border-cyan-500/30 rounded-2xl p-5 shadow-inner relative overflow-hidden">
            {/* Status Indicator Bar */}
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center space-x-2">
                <div className={`w-3 h-3 rounded-full ${
                  isChargingActive 
                    ? 'bg-emerald-400 shadow-[0_0_10px_#34d399] animate-ping' 
                    : isCablePlugged 
                    ? 'bg-amber-400 shadow-[0_0_10px_#fbbf24]' 
                    : 'bg-red-500 shadow-[0_0_10px_#ef4444]'
                }`} />
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-white">
                  {isChargingActive 
                    ? '⚡ RECHARGE PAYANTE ACTIVE (FACTURATION EN COURS)' 
                    : isCablePlugged 
                    ? '🔌 CÂBLE CCS COMBO 2 VERROUILLÉ (PRÊT À FACTURER)' 
                    : '🔴 CÂBLE DÉCONNECTÉ (STATION EN ATTENTE)'}
                </span>
              </div>

              <div className="font-mono text-xs text-cyan-300 font-bold">
                {selectedKwMode} kW DC
              </div>
            </div>

            {/* Circular Gauge & Key Live Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-5 items-center">
              
              {/* Circular Battery Progress Gauge */}
              <div className="flex flex-col items-center justify-center p-2 relative">
                <div className="relative w-36 h-36 flex items-center justify-center">
                  <svg className="w-full h-full transform -rotate-90">
                    <circle
                      cx="72"
                      cy="72"
                      r="60"
                      stroke="currentColor"
                      strokeWidth="10"
                      className="text-slate-800"
                      fill="transparent"
                    />
                    <circle
                      cx="72"
                      cy="72"
                      r="60"
                      stroke="currentColor"
                      strokeWidth="10"
                      className={`transition-all duration-500 ${
                        isChargingActive
                          ? 'text-emerald-400 drop-shadow-[0_0_10px_#34d399]'
                          : batteryRatio < 0.2
                          ? 'text-red-500'
                          : 'text-cyan-400'
                      }`}
                      fill="transparent"
                      strokeDasharray={376.8}
                      strokeDashoffset={376.8 * (1 - batteryRatio)}
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-3xl font-black font-mono text-white tracking-tight">
                      {Math.round(batteryRatio * 100)}%
                    </span>
                    <span className="text-[10px] font-mono text-cyan-300 uppercase font-bold mt-0.5">
                      {currentBattery.toFixed(1)} / {maxAutonomy.toFixed(1)} KM
                    </span>
                  </div>
                </div>
              </div>

              {/* Digital Telemetry & Billing Panel */}
              <div className="md:col-span-2 grid grid-cols-2 gap-3 font-mono text-xs">
                <div className="bg-slate-900/90 border border-yellow-500/20 rounded-xl p-3 shadow-[0_0_15px_rgba(234,179,8,0.05)] relative overflow-hidden group">
                  <div className="absolute top-0 right-0 w-16 h-16 bg-yellow-500/5 rounded-full blur-xl group-hover:bg-yellow-500/10 transition-all" />
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                    <span>Total Facturé</span>
                    <span className="text-[9px] text-yellow-400/70 bg-yellow-400/10 px-1.5 py-0.5 rounded border border-yellow-400/20 font-sans font-semibold">TTC</span>
                  </span>
                  <span className="text-xl font-black text-yellow-400 mt-1 block tracking-tight font-mono">
                    ${totalSessionCostBilled.toFixed(2)}
                  </span>
                  <span className="text-[9px] text-slate-400/90 mt-0.5 block flex items-center justify-between">
                    <span>Tarif appliqué:</span>
                    <span className="text-white font-semibold">{activePricePerKwh <= 0 ? 'GRATUIT' : `${activePricePerKwh.toFixed(3)}$/kWh`}</span>
                  </span>
                </div>

                <div className="bg-slate-900/90 border border-emerald-500/20 rounded-xl p-3 shadow-[0_0_15px_rgba(16,185,129,0.05)] relative overflow-hidden group">
                  <div className="absolute top-0 right-0 w-16 h-16 bg-emerald-500/5 rounded-full blur-xl group-hover:bg-emerald-500/10 transition-all" />
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                    <span>Tension & Ampérage</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  </span>
                  <div className="flex items-baseline space-x-2 mt-1">
                    <span className="text-xl font-black text-emerald-400 block tracking-tight font-mono">
                      {isChargingActive ? voltageDisplay.toFixed(1) : '0.0'} <span className="text-xs font-bold text-emerald-500/80">V</span>
                    </span>
                    <span className="text-xs font-bold text-emerald-300/90 font-mono">
                      / {isChargingActive ? currentAmps.toFixed(1) : '0.0'} <span className="text-[10px] text-emerald-500/80">A</span>
                    </span>
                  </div>
                  <span className="text-[9px] text-slate-400/90 mt-0.5 block flex items-center justify-between">
                    <span>Architecture CCS:</span>
                    <span className="text-emerald-300 font-semibold">800V DC Ultra</span>
                  </span>
                </div>

                <div className="bg-slate-900/90 border border-pink-500/20 rounded-xl p-3 shadow-[0_0_15px_rgba(236,72,153,0.05)] relative overflow-hidden group">
                  <div className="absolute top-0 right-0 w-16 h-16 bg-pink-500/5 rounded-full blur-xl group-hover:bg-pink-500/10 transition-all" />
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                    <span>Énergie Livrée</span>
                    <span className="text-[9px] text-pink-400/80 font-sans font-medium">Session</span>
                  </span>
                  <span className="text-xl font-black text-pink-400 mt-1 block tracking-tight font-mono">
                    {totalSessionKwhAdded.toFixed(3)} <span className="text-xs font-bold text-pink-300/80">kWh</span>
                  </span>
                  <span className="text-[9px] text-slate-400/90 mt-0.5 block flex items-center justify-between">
                    <span>Autonomie gagnée:</span>
                    <span className="text-pink-300 font-semibold">+{(totalSessionKwhAdded * 8).toFixed(1)} km</span>
                  </span>
                </div>

                <div className="bg-slate-900/90 border border-cyan-500/20 rounded-xl p-3 shadow-[0_0_15px_rgba(6,182,212,0.05)] relative overflow-hidden group">
                  <div className="absolute top-0 right-0 w-16 h-16 bg-cyan-500/5 rounded-full blur-xl group-hover:bg-cyan-500/10 transition-all" />
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center justify-between">
                    <span>Puissance Effective</span>
                    <span className="text-[9px] text-cyan-400/80 font-sans font-medium">Pic: {selectedKwMode}kW</span>
                  </span>
                  <span className="text-xl font-black text-cyan-400 mt-1 block tracking-tight font-mono">
                    {isChargingActive ? (selectedKwMode + (Math.random() * 2.4 - 1.2)).toFixed(1) : '0.0'} <span className="text-xs font-bold text-cyan-300/80">kW</span>
                  </span>
                  <span className="text-[9px] text-slate-400/90 mt-0.5 block flex items-center justify-between">
                    <span>Rendement borne:</span>
                    <span className="text-cyan-300 font-semibold">97.8% (HPC)</span>
                  </span>
                </div>
              </div>

            </div>
          </div>

          {/* POWER SELECTOR WITH TARIFFS */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-mono uppercase font-bold text-cyan-300 flex items-center space-x-1.5">
                <Zap className="w-4 h-4 text-cyan-400" />
                <span>Choix du Tarif & Mode de Puissance de la Borne :</span>
              </label>

              {gameState.subscriptionTier && INSURANCE_PLANS[gameState.subscriptionTier] && (
                <div className="flex items-center space-x-1 text-[11px] font-mono font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-1 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Réduction Assurance : -{INSURANCE_PLANS[gameState.subscriptionTier].discountPercentNonHoverboard}%</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { kw: 22, name: 'Eco AC 22 kW', rawPrice: 0.25, desc: 'Charge Lente Standard' },
                { kw: 150, name: 'DC Rapide 150 kW', rawPrice: 0.45, desc: 'Charge Rapide Standard' },
                { kw: 350, name: 'Supercharger 350 kW', rawPrice: 0.75, desc: 'Ultra-Rapide 800V' },
                { kw: 500, name: '⚡ HyperCharger 500 kW', rawPrice: 1.35, desc: '⚡ Tier-3 Ultra Fast Plasma' },
              ].map((mode) => {
                const discountedPrice = getDiscountedItemPrice('charger', mode.rawPrice, gameState.subscriptionTier);
                const hasDiscount = discountedPrice < mode.rawPrice;

                return (
                  <button
                    key={mode.kw}
                    onClick={() => handleSelectKwMode(mode.kw)}
                    className={`p-3 rounded-2xl border text-left font-mono transition-all cursor-pointer ${
                      selectedKwMode === mode.kw
                        ? mode.kw === 500
                          ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.5)] scale-[1.02]'
                          : 'bg-cyan-500/20 border-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.4)] scale-[1.02]'
                        : 'bg-slate-900/60 border-white/10 hover:border-white/30 text-white/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-white">{mode.name}</span>
                    </div>
                    <div className="flex items-center space-x-1.5 mt-0.5">
                      {hasDiscount ? (
                        <>
                          <span className="text-[10px] text-zinc-400 line-through">{mode.rawPrice.toFixed(2)} $</span>
                          {discountedPrice <= 0 ? (
                            <span className="text-xs font-bold text-emerald-400">GRATUIT</span>
                          ) : (
                            <span className="text-xs font-bold text-emerald-400">{discountedPrice.toFixed(3)} $/kWh</span>
                          )}
                          <span className="text-[9px] bg-emerald-500/20 text-emerald-300 px-1 rounded font-bold">REMISE</span>
                        </>
                      ) : (
                        <span className={`text-xs font-bold ${mode.kw === 500 ? 'text-amber-300 font-extrabold' : 'text-yellow-400'}`}>
                          {mode.rawPrice.toFixed(2)} $/kWh
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-white/50 mt-0.5">{mode.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* REALISTIC CABLE & PHYSICAL PUSH BUTTON */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            
            {/* 1. Plug/Unplug Heavy EV Cable */}
            <button
              onClick={handleToggleCable}
              className={`p-4 rounded-2xl border font-mono font-bold flex flex-col items-center justify-center space-y-2 transition-all cursor-pointer ${
                isCablePlugged
                  ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.2)]'
                  : 'bg-slate-900 border-white/20 hover:border-cyan-400 text-white'
              }`}
            >
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isCablePlugged ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-white'}`}>
                <Power className="w-5 h-5" />
              </div>
              <span className="text-xs uppercase tracking-wider text-center">
                {isCablePlugged ? '🔌 Câble CCS2 Branché (Cliquer pour Débrancher)' : '🔌 Brancher le Câble de Charge'}
              </span>
            </button>

            {/* 2. THE BIG ILLUMINATED PHYSICAL PUSH-BUTTON */}
            <button
              onClick={handlePressChargingButton}
              className={`p-5 rounded-2xl border-2 font-mono font-black uppercase tracking-wider flex flex-col items-center justify-center space-y-2 transition-all transform active:scale-95 cursor-pointer shadow-2xl relative overflow-hidden ${
                isChargingActive
                  ? 'bg-gradient-to-r from-red-600 via-red-500 to-red-700 border-red-400 text-white shadow-[0_0_30px_rgba(239,68,68,0.7)] animate-pulse'
                  : 'bg-gradient-to-r from-cyan-600 via-emerald-500 to-cyan-700 border-emerald-400 text-slate-950 shadow-[0_0_35px_rgba(52,211,153,0.8)] hover:scale-[1.02]'
              }`}
            >
              <div className="w-12 h-12 rounded-full bg-slate-950/30 border-2 border-white/50 flex items-center justify-center text-white shadow-inner">
                <Zap className={`w-7 h-7 ${isChargingActive ? 'animate-bounce text-yellow-300' : 'text-emerald-300'}`} />
              </div>

              <span className="text-sm text-center font-extrabold drop-shadow">
                {isChargingActive
                  ? '🔴 ARRÊTER LA RECHARGE SUR LA BORNE'
                  : '⚡ APPUYER POUR DÉMARRER LA RECHARGE PAYANTE'}
              </span>
              <span className="text-[10px] font-normal opacity-90 tracking-normal font-sans">
                {isChargingActive ? 'Facturation au kWh en cours...' : 'Bouton Poussoir Borne EV Payante'}
              </span>
            </button>

          </div>

          {/* INSTANT DISCHARGE & WORKSHOP BUTTONS */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/10">
            <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full sm:w-auto">
              <button
                onClick={() => {
                  audioEngine.playBuzzer();
                  setIsCablePlugged(false);
                  setGameState((prev) => ({
                    ...prev,
                    currentBatteryKm: 0,
                    chargingProgress: 0,
                    isCharging: false,
                  }));
                  setErrorMessage("🔋 Vidage instantané effectué : Batterie à 0 km !");
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-gradient-to-r from-red-500/30 to-amber-500/30 hover:from-red-500/50 hover:to-amber-500/50 border border-red-400/50 text-red-200 font-mono text-xs font-bold flex items-center justify-center space-x-2 transition-all cursor-pointer shadow-[0_0_15px_rgba(239,68,68,0.3)]"
              >
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span>⚡ Vidage Instantané (Vider Batterie)</span>
              </button>

              {onOpenServiceStation && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenServiceStation();
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-white/20 text-white font-mono text-xs font-bold flex items-center justify-center space-x-2 transition-all cursor-pointer"
                >
                  <Wrench className="w-4 h-4 text-cyan-400" />
                  <span>🛠️ Atelier & Réparations</span>
                </button>
              )}
            </div>

            <div className="text-[11px] font-mono text-white/50 text-center sm:text-right">
              Borne Supercharger 800V DC.
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
