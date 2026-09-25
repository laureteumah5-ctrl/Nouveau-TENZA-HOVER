import React, { useState } from 'react';
import { GameState, HOVERBOARD_MODELS, CHARGER_MODELS, ACCESSORY_MODELS } from '../types';
import { X, ShoppingBag, Zap, CheckCircle2, Lock, Shield, Glasses, Backpack, Cpu, Palette, Sparkles, Layers, Gauge, BatteryCharging, Lightbulb, ShieldCheck } from 'lucide-react';
import { HoverboardVisualCard } from './HoverboardVisualCard';
import { audioEngine } from '../utils/audio';
import { getEffectiveStats, getDecalBonus, getThrusterBonus } from '../utils/stats';
import { getDiscountedItemPrice, INSURANCE_PLANS, TAX_RATE, getTaxAmount, getTotalPriceWithTax } from '../utils/subscriptions';

interface ShopModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({ gameState, setGameState, onClose }) => {
  const [tab, setTab] = useState<'hoverboards' | 'accessories' | 'chargers' | 'customization'>('hoverboards');

  const buyHoverboard = (boardId: number, basePrice: number) => {
    const discountedPrice = getDiscountedItemPrice('hoverboard', basePrice, gameState.subscriptionTier, { hoverboardId: boardId });
    const finalPriceTtc = getTotalPriceWithTax(discountedPrice);
    if (gameState.money < finalPriceTtc) return;

    const newBoard = HOVERBOARD_MODELS[boardId] || HOVERBOARD_MODELS[0];
    audioEngine.playPurchaseSound();
    setGameState((prev) => {
      const defaultParts = { thruster: 100, levitation: 100, coupling: 100 };
      const conditions = { ...(prev.hoverboardConditions || {}), [boardId]: defaultParts };
      const healths = { ...(prev.hoverboardHealths || {}), [boardId]: 100 };
      
      let apModules = prev.autopilotModules || {};
      let bCustoms = prev.boardCustomizations || {};
      
      if (boardId === 12 || boardId === 13) {
        apModules = { ...apModules, [boardId]: 'pro' };
        bCustoms = {
          ...bCustoms,
          [boardId]: {
            customLedColor: boardId === 13 ? '#ff00ff' : '#00ffff',
            decalPattern: 'plasma_4d',
            thrusterGlow: 'cosmic_tachyon',
            headlightLevel: 5,
            headlightColor: boardId === 13 ? '#ff00ff' : '#00ffff'
          }
        };
      }

      return {
        ...prev,
        money: parseFloat((prev.money - finalPriceTtc).toFixed(2)),
        ownedHoverboardIds: [...prev.ownedHoverboardIds, boardId],
        equippedHoverboardId: boardId,
        currentBatteryKm: newBoard.autonomyKm,
        hoverboardConditions: conditions,
        hoverboardHealths: healths,
        partsCondition: defaultParts,
        boardHealth: 100,
        autopilotModules: apModules,
        boardCustomizations: bCustoms,
      };
    });
  };

  const equipHoverboard = (boardId: number) => {
    const newBoard = HOVERBOARD_MODELS[boardId] || HOVERBOARD_MODELS[0];
    audioEngine.playChime();
    setGameState((prev) => {
      const conditions = prev.hoverboardConditions || {};
      const healths = prev.hoverboardHealths || {};
      const boardCond = conditions[boardId] || { thruster: 100, levitation: 100, coupling: 100 };
      const boardHlth = healths[boardId] !== undefined ? healths[boardId] : 100;
      
      let apModules = prev.autopilotModules || {};
      let bCustoms = prev.boardCustomizations || {};
      
      if (boardId === 12 || boardId === 13) {
        apModules = { ...apModules, [boardId]: 'pro' };
        bCustoms = {
          ...bCustoms,
          [boardId]: {
            customLedColor: boardId === 13 ? '#ff00ff' : '#00ffff',
            decalPattern: 'plasma_4d',
            thrusterGlow: 'cosmic_tachyon',
            headlightLevel: 5,
            headlightColor: boardId === 13 ? '#ff00ff' : '#00ffff'
          }
        };
      }

      return {
        ...prev,
        equippedHoverboardId: boardId,
        currentBatteryKm: newBoard.autonomyKm,
        partsCondition: boardCond,
        boardHealth: boardHlth,
        autopilotModules: apModules,
        boardCustomizations: bCustoms,
      };
    });
  };

  const getSellPrice = (boardId: number, basePrice: number) => {
    const board = HOVERBOARD_MODELS[boardId];
    const modsSpent = gameState.boardCustomizationSpent?.[boardId] ?? 0;
    const odo = gameState.hoverboardOdometers?.[boardId] ?? 0;

    if (board?.isUltimate) {
      // 0% tax on ultimate hoverboard: full refund of purchase price + upgrades spent + distance boost (50 credits per km)
      return Math.floor(basePrice + modsSpent + (odo * 50));
    }

    const health = gameState.hoverboardHealths?.[boardId] ?? 100;
    const healthFactor = health / 100;
    // Odometer penalty: -1% per km, max -50%, plus 30% tax (0.7 factor)
    const odoFactor = Math.max(0.5, 1 - (odo / 100));
    
    return Math.floor((basePrice + modsSpent) * 0.7 * healthFactor * odoFactor); // 30% tax / depreciation
  };

  const sellHoverboard = (boardId: number) => {
    const board = HOVERBOARD_MODELS[boardId];
    if (!board || boardId === 0 || (gameState.isBoardPowered ?? true)) return;
    const sellPrice = getSellPrice(boardId, board.price);
    
    audioEngine.playPurchaseSound();
    setGameState((prev) => {
      return {
        ...prev,
        money: parseFloat((prev.money + sellPrice).toFixed(2)),
        ownedHoverboardIds: prev.ownedHoverboardIds.filter(id => id !== boardId),
      };
    });
  };

  const buyAutopilotModule = (boardId: number, tier: 'basic' | 'pro', baseCost: number) => {
    const discountedCost = getDiscountedItemPrice('autopilot', baseCost, gameState.subscriptionTier);
    const finalCostTtc = getTotalPriceWithTax(discountedCost);
    if (gameState.money < finalCostTtc) {
      audioEngine.playBuzzer();
      return;
    }
    audioEngine.playPurchaseSound();
    setGameState((prev) => ({
      ...prev,
      money: parseFloat((prev.money - finalCostTtc).toFixed(2)),
      autopilotModules: {
        ...(prev.autopilotModules || {}),
        [boardId]: tier,
      },
    }));
  };

  const buyAccessory = (accId: number, basePrice: number) => {
    const discountedPrice = getDiscountedItemPrice('accessory', basePrice, gameState.subscriptionTier);
    const finalPriceTtc = getTotalPriceWithTax(discountedPrice);
    if (gameState.money < finalPriceTtc) return;
    audioEngine.playPurchaseSound();
    setGameState((prev) => ({
      ...prev,
      money: parseFloat((prev.money - finalPriceTtc).toFixed(2)),
      ownedAccessoryIds: [...(prev.ownedAccessoryIds || []), accId],
      equippedAccessoryIds: [...(prev.equippedAccessoryIds || []), accId],
    }));
  };

  const toggleAccessory = (accId: number) => {
    audioEngine.playChime();
    setGameState((prev) => {
      const current = prev.equippedAccessoryIds || [];
      const exists = current.includes(accId);
      const updated = exists ? current.filter(id => id !== accId) : [...current, accId];
      return { ...prev, equippedAccessoryIds: updated };
    });
  };

  const buyCharger = (chargerId: number, basePrice: number) => {
    const discountedPrice = getDiscountedItemPrice('charger', basePrice, gameState.subscriptionTier);
    const finalPriceTtc = getTotalPriceWithTax(discountedPrice);
    if (gameState.money < finalPriceTtc) return;
    audioEngine.playPurchaseSound();
    setGameState((prev) => ({
      ...prev,
      money: parseFloat((prev.money - finalPriceTtc).toFixed(2)),
      ownedChargerIds: [...prev.ownedChargerIds, chargerId],
      equippedChargerId: chargerId,
    }));
  };

  const equipCharger = (chargerId: number) => {
    audioEngine.playChime();
    setGameState((prev) => ({ ...prev, equippedChargerId: chargerId }));
  };

  const getAccessoryIcon = (category: string) => {
    switch (category) {
      case 'helmet': return <Shield className="w-5 h-5 text-amber-400" />;
      case 'goggles': return <Glasses className="w-5 h-5 text-cyan-400" />;
      case 'backpack': return <Backpack className="w-5 h-5 text-purple-400" />;
      default: return <Cpu className="w-5 h-5 text-emerald-400" />;
    }
  };

  const setCustomLedColor = (color: string | null) => {
    setGameState((prev) => {
      const boardId = prev.equippedHoverboardId;
      const boardCusts = prev.boardCustomizations || {};
      const currentCust = boardCusts[boardId] || prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' };
      return {
        ...prev,
        boardCustomizations: {
          ...boardCusts,
          [boardId]: { ...currentCust, customLedColor: color }
        },
        customization: {
          ...(prev.customization || { decalPattern: 'standard', thrusterGlow: 'standard' }),
          customLedColor: color,
        },
      };
    });
  };

  const setDecalPattern = (pattern: 'standard' | 'cyber_stripes' | 'world_cup_gold' | 'matrix_grid' | 'tron_light' | 'dragon_celestial' | 'titan_diamond' | 'plasma_4d') => {
    setGameState((prev) => {
      const boardId = prev.equippedHoverboardId;
      const boardCusts = prev.boardCustomizations || {};
      const currentCust = boardCusts[boardId] || prev.customization || { customLedColor: null, thrusterGlow: 'standard' };
      return {
        ...prev,
        boardCustomizations: {
          ...boardCusts,
          [boardId]: { ...currentCust, decalPattern: pattern }
        },
        customization: {
          ...(prev.customization || { customLedColor: null, thrusterGlow: 'standard' }),
          decalPattern: pattern,
        },
      };
    });
  };

  const setThrusterGlow = (glow: 'standard' | 'hyper_plasma' | 'overdrive_vortex' | 'antimatter_gold' | 'cosmic_tachyon') => {
    setGameState((prev) => {
      const boardId = prev.equippedHoverboardId;
      const boardCusts = prev.boardCustomizations || {};
      const currentCust = boardCusts[boardId] || prev.customization || { customLedColor: null, decalPattern: 'standard' };
      return {
        ...prev,
        boardCustomizations: {
          ...boardCusts,
          [boardId]: { ...currentCust, thrusterGlow: glow }
        },
        customization: {
          ...(prev.customization || { customLedColor: null, decalPattern: 'standard' }),
          thrusterGlow: glow,
        },
      };
    });
  };

  const setHeadlightLevel = (level: number) => {
    setGameState((prev) => {
      const boardId = prev.equippedHoverboardId;
      const boardCusts = prev.boardCustomizations || {};
      const currentCust = boardCusts[boardId] || prev.customization || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard' };
      return {
        ...prev,
        boardCustomizations: {
          ...boardCusts,
          [boardId]: { ...currentCust, headlightLevel: level }
        },
        customization: {
          ...(prev.customization || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard' }),
          headlightLevel: level,
        },
      };
    });
  };

  const setHeadlightColor = (color: string) => {
    setGameState((prev) => {
      const boardId = prev.equippedHoverboardId;
      const boardCusts = prev.boardCustomizations || {};
      const currentCust = boardCusts[boardId] || prev.customization || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard' };
      return {
        ...prev,
        boardCustomizations: {
          ...boardCusts,
          [boardId]: { ...currentCust, headlightColor: color }
        },
        customization: {
          ...(prev.customization || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard' }),
          headlightColor: color,
        },
      };
    });
  };

  const boardId = gameState.equippedHoverboardId;
  const boardUnlocked = gameState.boardUnlockedCustomizations?.[boardId] || [];
  const globalUnlocked = gameState.unlockedCustomizations || ['color_null', 'pattern_standard', 'thruster_standard'];
  const unlockedKeys = [...new Set([...boardUnlocked, ...globalUnlocked])];

  const handleCustomizationAction = (key: string, price: number, applyFn: () => void) => {
    const isUnlocked = unlockedKeys.includes(key);
    if (isUnlocked) {
      audioEngine.playChime();
      applyFn();
      return;
    }

    const discountedPrice = getDiscountedItemPrice('customization', price, gameState.subscriptionTier);
    const finalPriceTtc = getTotalPriceWithTax(discountedPrice);

    if (gameState.money < finalPriceTtc) {
      audioEngine.playBuzzer();
      return;
    }

    // Purchase customization item
    audioEngine.playChime();
    setGameState((prev) => {
      const bId = prev.equippedHoverboardId;
      const bUnlocked = prev.boardUnlockedCustomizations || {};
      const bSpent = prev.boardCustomizationSpent || {};
      
      return {
        ...prev,
        money: parseFloat((prev.money - finalPriceTtc).toFixed(2)),
        boardUnlockedCustomizations: {
          ...bUnlocked,
          [bId]: [...(bUnlocked[bId] || []), key]
        },
        boardCustomizationSpent: {
          ...bSpent,
          [bId]: (bSpent[bId] || 0) + finalPriceTtc
        },
        unlockedCustomizations: [...(prev.unlockedCustomizations || ['color_null', 'pattern_standard', 'thruster_standard']), key], // keep global backward compatibility just in case
      };
    });
    applyFn();
  };

  const activeCustom = gameState.boardCustomizations?.[boardId] || gameState.customization || { customLedColor: null, decalPattern: 'standard', thrusterGlow: 'standard' };
  const currentHoverboard = HOVERBOARD_MODELS[gameState.equippedHoverboardId] || HOVERBOARD_MODELS[0];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-lg flex items-center justify-center p-6 animate-in fade-in duration-200">
      <div className="bg-[#0a0a10] border border-white/20 w-full max-w-5xl rounded-3xl overflow-hidden shadow-[0_0_50px_rgba(239,68,68,0.2)] flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-black/40">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-500/40 flex items-center justify-center text-red-400">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white uppercase italic">Boutique TENZA Official</h2>
              <p className="text-white/40 text-xs">Hoverboards, accessoires haute technologie & bornes de charge ultra-rapides</p>
            </div>
          </div>

          <div className="flex items-center space-x-4">
            <button
              onClick={() => setGameState((prev) => ({ ...prev, showInsuranceModal: true }))}
              className="bg-cyan-950/80 hover:bg-cyan-900 border border-cyan-400/50 px-3 py-2 rounded-xl text-left flex items-center space-x-2.5 transition-all cursor-pointer"
              title="Gérer vos abonnements d'assurance"
            >
              <ShieldCheck className="w-5 h-5 text-cyan-400 animate-pulse" />
              <div>
                <div className="text-[9px] uppercase tracking-wider text-cyan-300 font-bold">Assurance</div>
                <div className="text-xs font-mono font-bold text-white">
                  {gameState.subscriptionTier && INSURANCE_PLANS[gameState.subscriptionTier]
                    ? INSURANCE_PLANS[gameState.subscriptionTier].name
                    : 'S\'abonner (-5% à -50%)'}
                </div>
              </div>
            </button>

            <div className="bg-white/5 border border-white/10 px-4 py-2 rounded-xl text-right">
              <div className="text-[9px] uppercase tracking-wider text-white/40">Votre Solde</div>
              <div className="text-lg font-mono font-bold text-red-400">{gameState.money.toFixed(1)} $</div>
            </div>

            <button
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-white/10 bg-black/20 p-2 space-x-2">
          <button
            onClick={() => setTab('hoverboards')}
            className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all ${
              tab === 'hoverboards'
                ? 'bg-red-600 text-white shadow-[0_0_15px_rgba(239,68,68,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            Hoverboards TENZA
          </button>
          <button
            onClick={() => setTab('accessories')}
            className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all ${
              tab === 'accessories'
                ? 'bg-amber-600 text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            Accessoires & Équipements
          </button>
          <button
            onClick={() => setTab('customization')}
            className={`flex-1 py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-1.5 ${
              tab === 'customization'
                ? 'bg-fuchsia-600 text-white shadow-[0_0_15px_rgba(217,70,239,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <Palette className="w-4 h-4 text-fuchsia-300" />
            <span>Personnalisation & Skins</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar">
          {tab === 'hoverboards' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {HOVERBOARD_MODELS.map((board) => {
                const isOwned = gameState.ownedHoverboardIds.includes(board.id);
                const isEquipped = gameState.equippedHoverboardId === board.id;
                const boardPrice = getDiscountedItemPrice('hoverboard', board.price, gameState.subscriptionTier, { hoverboardId: board.id });
                const canAfford = gameState.money >= boardPrice;

                const apBasicPrice = getDiscountedItemPrice('autopilot', 10000, gameState.subscriptionTier);
                const apProPrice = getDiscountedItemPrice('autopilot', 12000, gameState.subscriptionTier);

                return (
                  <div
                    key={board.id}
                    className={`bg-white/5 border rounded-2xl p-5 flex flex-col justify-between transition-all ${
                      isEquipped
                        ? 'border-red-500 shadow-[0_0_25px_rgba(239,68,68,0.25)] bg-red-950/20'
                        : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <div>
                      {/* Concept Visual Artwork Card */}
                      <HoverboardVisualCard modelId={board.id} className="mb-4" />

                      <p className="text-white/60 text-xs mb-3 leading-relaxed">{board.description}</p>

                      {/* Complete Technical Specifications Sheet */}
                      <div className="bg-black/50 p-3 rounded-xl border border-white/10 mb-4 space-y-2 text-[11px] font-mono">
                        <div className="grid grid-cols-3 gap-2 pb-2 border-b border-white/10 text-center">
                          <div>
                            <div className="text-[8px] uppercase tracking-wider text-white/40">Vitesse Max</div>
                            <div className="text-xs font-bold text-white">{board.maxSpeedKmh} km/h</div>
                          </div>
                          <div>
                            <div className="text-[8px] uppercase tracking-wider text-white/40">Autonomie</div>
                            <div className="text-xs font-bold text-white">{board.autonomyKm} km</div>
                          </div>
                          <div>
                            <div className="text-[8px] uppercase tracking-wider text-white/40">Prix</div>
                            <div className="text-xs font-bold text-amber-400">
                              {boardPrice === 0 ? "GRATUIT" : `${boardPrice} $`}
                              {board.price > boardPrice && (
                                <span className="line-through text-white/40 text-[9px] ml-1">{board.price} $</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Battery Usage Time Per Mode */}
                        <div className="grid grid-cols-3 gap-1 text-[10px] bg-white/5 p-2 rounded-lg text-white/70">
                          <div>
                            <span className="text-emerald-400 font-bold">🌱 Éco: </span>
                            <span>{(board.autonomyKm / (board.maxSpeedKmh * 0.55)).toFixed(1)}h</span>
                          </div>
                          <div>
                            <span className="text-cyan-400 font-bold">⚖️ Std: </span>
                            <span>{(board.autonomyKm / (board.maxSpeedKmh * 0.75)).toFixed(1)}h</span>
                          </div>
                          <div>
                            <span className="text-fuchsia-400 font-bold">⚡ Sport: </span>
                            <span>{(board.autonomyKm / board.maxSpeedKmh).toFixed(1)}h</span>
                          </div>
                        </div>

                        {/* Tech & Headlight Range & ACC */}
                        <div className="space-y-1 pt-1 text-[10px]">
                          <div className="flex justify-between items-center">
                            <span className="text-white/50">Technologie:</span>
                            <span className="text-cyan-300 font-semibold">{board.technologySpec || "Lévitation Magnétique Standard"}</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/50">Portée Phares:</span>
                            <span className="text-amber-300 font-semibold">{board.headlightRangeM || 15} Mètres</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/50">Régulateur Adaptatif (ACC):</span>
                            <span className={board.accTier === 'none' ? 'text-white/40' : board.accTier === 'basic' ? 'text-cyan-300 font-bold' : 'text-emerald-400 font-bold'}>
                              {board.accTier === 'none' ? '❌ Aucun (Manuel)' : board.accTier === 'basic' ? '⚡ ACC Basique (15m)' : '🛡️ ACC Avancé (30m)'}
                            </span>
                          </div>
                        </div>

                        {/* Autopilot Module Section */}
                        <div className="mt-2 pt-2 border-t border-white/10">
                          <div className="flex justify-between items-center mb-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300 flex items-center space-x-1">
                              <Cpu className="w-3 h-3 text-purple-400" />
                              <span>Module Autopilot (Touche P)</span>
                            </span>
                            {gameState.autopilotModules?.[board.id] ? (
                              <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-400/40 font-bold text-[9px] uppercase">
                                🤖 {String(gameState.autopilotModules[board.id] || '').toUpperCase()}
                              </span>
                            ) : (
                              <span className="text-white/40 text-[9px]">Non équipé</span>
                            )}
                          </div>

                          {!gameState.autopilotModules?.[board.id] ? (
                            <div className="grid grid-cols-2 gap-1.5 mt-1">
                              <button
                                onClick={() => buyAutopilotModule(board.id, 'basic', apBasicPrice)}
                                disabled={gameState.money < apBasicPrice}
                                className={`py-1.5 px-2 rounded-lg text-[9px] font-bold uppercase transition-all flex flex-col items-center justify-center cursor-pointer ${
                                  gameState.money >= apBasicPrice
                                    ? 'bg-purple-600/30 hover:bg-purple-600/50 border border-purple-400/50 text-purple-200'
                                    : 'bg-white/5 border border-white/10 text-white/30 cursor-not-allowed'
                                }`}
                                title="Autopilot Standard: Maintien de voie + ACC + Détection de bordure"
                              >
                                <span>Autopilot Standard</span>
                                <span className="text-amber-300 font-mono">{apBasicPrice} $</span>
                              </button>

                              <button
                                onClick={() => buyAutopilotModule(board.id, 'pro', apProPrice)}
                                disabled={gameState.money < apProPrice}
                                className={`py-1.5 px-2 rounded-lg text-[9px] font-bold uppercase transition-all flex flex-col items-center justify-center cursor-pointer ${
                                  gameState.money >= apProPrice
                                    ? 'bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 border border-purple-300 text-white shadow-[0_0_10px_rgba(168,85,247,0.4)]'
                                    : 'bg-white/5 border border-white/10 text-white/30 cursor-not-allowed'
                                }`}
                                title="Autopilot Pro Carte: Carte intégrée, virages automatiques 90° aux bordures et esquive intelligente"
                              >
                                <span>Autopilot Pro Carte</span>
                                <span className="text-amber-300 font-mono">{apProPrice} $</span>
                              </button>
                            </div>
                          ) : (
                            <div className="text-[9px] text-purple-300/80 bg-purple-950/30 border border-purple-500/20 p-1.5 rounded-lg text-center font-mono">
                              {gameState.autopilotModules[board.id] === 'pro'
                                ? '✨ Autopilot Pro actif: Connaissance totale de la carte & virages 90° auto !'
                                : '🤖 Autopilot Standard actif: Maintien de voie & arrêt auto avant bordure.'}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div>
                      {isEquipped ? (
                        <div className="flex flex-col space-y-2">
                          <div className="flex justify-between items-center px-2 py-1 bg-black/30 rounded-lg text-xs font-mono mb-2">
                            <div>
                              <span className="text-white/50">Santé: </span>
                              <span className={gameState.hoverboardHealths?.[board.id] < 50 ? 'text-red-400' : 'text-emerald-400'}>{gameState.hoverboardHealths?.[board.id] ?? 100}%</span>
                            </div>
                            <div>
                              <span className="text-white/50">Odo: </span>
                              <span className="text-white">{Math.floor(gameState.hoverboardOdometers?.[board.id] ?? 0)} km</span>
                            </div>
                          </div>
                          <div className="w-full py-3 bg-red-600/20 border border-red-500/40 text-red-400 font-bold text-xs uppercase tracking-widest rounded-xl text-center flex items-center justify-center space-x-2">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Équipé en Jeu</span>
                          </div>
                        </div>
                      ) : isOwned ? (
                        <div className="flex flex-col space-y-2">
                          {board.id !== 0 && (
                            <div className="flex justify-between items-center px-2 py-1 bg-black/30 rounded-lg text-xs font-mono mb-2">
                              <div>
                                <span className="text-white/50">Santé: </span>
                                <span className={gameState.hoverboardHealths?.[board.id] < 50 ? 'text-red-400' : 'text-emerald-400'}>{gameState.hoverboardHealths?.[board.id] ?? 100}%</span>
                              </div>
                              <div>
                                <span className="text-white/50">Odo: </span>
                                <span className="text-white">{Math.floor(gameState.hoverboardOdometers?.[board.id] ?? 0)} km</span>
                              </div>
                            </div>
                          )}
                          <div className="flex space-x-2">
                            <button
                              onClick={() => equipHoverboard(board.id)}
                              className="flex-1 py-3 bg-white/10 border border-white/20 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition-all cursor-pointer"
                            >
                              Équiper
                            </button>
                            {board.id !== 0 && (
                              <button
                                disabled={Boolean(gameState.isBoardPowered)}
                                onClick={() => sellHoverboard(board.id)}
                                className={`flex-1 py-3 font-bold text-xs uppercase tracking-widest rounded-xl transition-all ${
                                  gameState.isBoardPowered
                                    ? 'bg-white/5 border border-white/10 text-white/30 cursor-not-allowed'
                                    : 'bg-red-500/10 border border-red-500/20 hover:bg-red-500/30 text-red-400 cursor-pointer'
                                }`}
                                title={gameState.isBoardPowered ? "Éteignez l'hoverboard (Touche F) pour le vendre" : "Vendre cet hoverboard"}
                              >
                                {gameState.isBoardPowered ? "Éteindre [F]" : `Vendre (${getSellPrice(board.id, board.price)}$)`}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => buyHoverboard(board.id, boardPrice)}
                          disabled={!canAfford}
                          className={`w-full py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
                            canAfford
                              ? 'bg-red-600 hover:bg-red-500 text-white shadow-[0_0_15px_rgba(239,68,68,0.4)]'
                              : 'bg-white/5 text-white/30 border border-white/10 cursor-not-allowed'
                          }`}
                        >
                          {!canAfford && <Lock className="w-4 h-4" />}
                          <span>Acheter pour {boardPrice} $</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'accessories' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {ACCESSORY_MODELS.map((acc) => {
                const owned = (gameState.ownedAccessoryIds || []).includes(acc.id);
                const equipped = (gameState.equippedAccessoryIds || []).includes(acc.id);
                const accPrice = getDiscountedItemPrice('accessory', acc.price, gameState.subscriptionTier);
                const canAfford = gameState.money >= accPrice;

                return (
                  <div
                    key={acc.id}
                    className={`bg-white/5 border rounded-2xl p-6 flex flex-col justify-between transition-all ${
                      equipped
                        ? 'border-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.2)] bg-amber-950/20'
                        : 'border-white/10 hover:border-white/30'
                    }`}
                  >
                    <div>
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <span className="text-[10px] font-bold text-amber-400 uppercase tracking-widest">Accessoire TENZA</span>
                          <h3 className="text-lg font-bold text-white">{acc.name}</h3>
                        </div>
                        {getAccessoryIcon(acc.category)}
                      </div>

                      <p className="text-white/60 text-xs mb-4 leading-relaxed">{acc.description}</p>

                      <div className="bg-black/40 p-3 rounded-xl border border-white/5 mb-6">
                        <div className="text-[9px] uppercase tracking-wider text-amber-400 font-mono">Bonus Actif</div>
                        <div className="text-xs font-mono font-bold text-white">{acc.statBonus}</div>
                      </div>
                    </div>

                    <div>
                      {equipped ? (
                        <button
                          onClick={() => toggleAccessory(acc.id)}
                          className="w-full py-3 bg-amber-600/20 border border-amber-500/40 text-amber-300 font-bold text-xs uppercase tracking-widest rounded-xl text-center flex items-center justify-center space-x-2 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4 text-amber-400" />
                          <span>Équipé (Cliquer pour retirer)</span>
                        </button>
                      ) : owned ? (
                        <button
                          onClick={() => toggleAccessory(acc.id)}
                          className="w-full py-3 bg-white/10 border border-white/20 hover:bg-white/20 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition-all cursor-pointer"
                        >
                          Équiper cet accessoire
                        </button>
                      ) : (
                        <button
                          onClick={() => buyAccessory(acc.id, accPrice)}
                          disabled={!canAfford}
                          className={`w-full py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
                            canAfford
                              ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                              : 'bg-white/5 text-white/30 border border-white/10 cursor-not-allowed'
                          }`}
                        >
                          {!canAfford && <Lock className="w-4 h-4" />}
                          <span>Acheter pour {accPrice} $</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'customization' && (() => {
            const currentStats = getEffectiveStats(gameState);
            return (
            <div className="space-y-8">
              {/* CURRENT BOARD PREVIEW BANNER WITH REAL-TIME STAT BOOSTS */}
              <div className="bg-gradient-to-r from-fuchsia-950/40 via-purple-950/30 to-black p-6 rounded-2xl border border-fuchsia-500/30 flex flex-col md:flex-row items-center justify-between gap-6">
                <div className="flex items-center space-x-4">
                  <div 
                    className="w-16 h-16 rounded-2xl border flex items-center justify-center text-2xl font-bold shadow-lg shrink-0"
                    style={{ 
                      borderColor: activeCustom.customLedColor || currentHoverboard.ledColor,
                      boxShadow: `0 0 20px ${activeCustom.customLedColor || currentHoverboard.ledColor}88`,
                      backgroundColor: `${activeCustom.customLedColor || currentHoverboard.ledColor}22`,
                      color: activeCustom.customLedColor || currentHoverboard.ledColor
                    }}
                  >
                    ⚡
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-fuchsia-400">Hoverboard Modifié</span>
                    <h3 className="text-xl font-bold text-white">{currentHoverboard.name}</h3>
                    <p className="text-xs text-white/50">{currentHoverboard.imageTagline}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 w-full md:w-auto">
                  <div className="bg-black/60 border border-fuchsia-500/30 px-3.5 py-2 rounded-xl">
                    <div className="text-[9px] font-mono text-fuchsia-300 uppercase flex items-center space-x-1">
                      <Gauge className="w-3 h-3 text-red-400" />
                      <span>Vitesse Max</span>
                    </div>
                    <div className="text-sm font-mono font-extrabold text-white flex items-baseline space-x-1">
                      <span>{currentStats.totalMaxSpeed} km/h</span>
                      {currentStats.decalBonusSpeed + currentStats.thrusterBonusSpeed + currentStats.accessoryBonusSpeed > 0 && (
                        <span className="text-[10px] text-emerald-400">
                          (+{currentStats.decalBonusSpeed + currentStats.thrusterBonusSpeed + currentStats.accessoryBonusSpeed})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-black/60 border border-cyan-500/30 px-3.5 py-2 rounded-xl">
                    <div className="text-[9px] font-mono text-cyan-300 uppercase flex items-center space-x-1">
                      <BatteryCharging className="w-3 h-3 text-cyan-400" />
                      <span>Autonomie</span>
                    </div>
                    <div className="text-sm font-mono font-extrabold text-white flex items-baseline space-x-1">
                      <span>{currentStats.totalMaxAutonomy} km</span>
                      {currentStats.decalBonusAutonomy + currentStats.thrusterBonusAutonomy + currentStats.accessoryBonusAutonomy > 0 && (
                        <span className="text-[10px] text-emerald-400">
                          (+{currentStats.decalBonusAutonomy + currentStats.thrusterBonusAutonomy + currentStats.accessoryBonusAutonomy})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="bg-black/60 border border-amber-500/30 px-3.5 py-2 rounded-xl col-span-2 sm:col-span-1">
                    <div className="text-[9px] font-mono text-amber-300 uppercase">Glow LED</div>
                    <div className="text-xs font-mono font-bold uppercase truncate" style={{ color: activeCustom.customLedColor || currentHoverboard.ledColor }}>
                      {activeCustom.customLedColor ? 'Sur Mesure' : 'Constructeur'}
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 1: NEON COLOR SELECTION */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center space-x-2">
                    <Palette className="w-5 h-5 text-fuchsia-400" />
                    <h4 className="text-sm font-bold uppercase tracking-wider text-white">1. Teinte des Bandeaux Néons & Réacteurs LED</h4>
                  </div>
                  <span className="text-[10px] font-mono text-fuchsia-300 bg-fuchsia-500/10 border border-fuchsia-500/20 px-2.5 py-1 rounded-full">
                    Achat unique & réutilisable
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-2.5">
                  {[
                    { key: 'color_null', color: null, label: 'Défaut', hex: currentHoverboard.ledColor, price: 0 },
                    { key: 'color_#06b6d4', color: '#06b6d4', label: 'Cyan Cyber', hex: '#06b6d4', price: 15 },
                    { key: 'color_#ec4899', color: '#ec4899', label: 'Pink Plasma', hex: '#ec4899', price: 15 },
                    { key: 'color_#10b981', color: '#10b981', label: 'Émeraude', hex: '#10b981', price: 15 },
                    { key: 'color_#f59e0b', color: '#f59e0b', label: 'Or World Cup', hex: '#f59e0b', price: 25 },
                    { key: 'color_#8b5cf6', color: '#8b5cf6', label: 'Violet Hyper', hex: '#8b5cf6', price: 20 },
                    { key: 'color_#ef4444', color: '#ef4444', label: 'Rouge Laser', hex: '#ef4444', price: 20 },
                    { key: 'color_#ffffff', color: '#ffffff', label: 'Blanc Xénon', hex: '#ffffff', price: 30 },
                    { key: 'color_#eab308', color: '#eab308', label: 'Or Pur 24K', hex: '#eab308', price: 150 },
                    { key: 'color_#18181b', color: '#18181b', label: 'Trou Noir', hex: '#18181b', price: 250 },
                    { key: 'color_#a855f7', color: '#a855f7', label: 'Iridescent 8K', hex: '#a855f7', price: 400 },
                  ].map((item) => {
                    const isSelected = activeCustom.customLedColor === item.color;
                    const isUnlocked = unlockedKeys.includes(item.key);
                    const canAfford = gameState.money >= item.price;

                    return (
                      <button
                        key={item.key}
                        onClick={() => handleCustomizationAction(item.key, item.price, () => setCustomLedColor(item.color))}
                        className={`p-3 rounded-xl border flex flex-col items-center space-y-2 transition-all relative ${
                          isSelected
                            ? 'border-fuchsia-400 bg-fuchsia-500/20 shadow-[0_0_15px_rgba(217,70,239,0.5)] scale-105'
                            : isUnlocked
                            ? 'border-white/20 bg-black/40 hover:border-white/40'
                            : canAfford
                            ? 'border-amber-500/40 bg-black/60 hover:border-amber-400'
                            : 'border-white/10 bg-black/80 opacity-60'
                        }`}
                      >
                        <div
                          className="w-8 h-8 rounded-full border border-white/20 shadow-md relative flex items-center justify-center"
                          style={{ backgroundColor: item.hex, boxShadow: `0 0 10px ${item.hex}` }}
                        >
                          {!isUnlocked && (
                            <Lock className="w-3.5 h-3.5 text-black drop-shadow-md" />
                          )}
                        </div>
                        <span className="text-[10px] font-mono font-bold text-white/90">{item.label}</span>
                        <div className="text-[9px] font-mono font-bold">
                          {isSelected ? (
                            <span className="text-fuchsia-300">Équipé</span>
                          ) : isUnlocked ? (
                            <span className="text-emerald-400">Possédé</span>
                          ) : (
                            <span className={canAfford ? 'text-amber-400' : 'text-red-400'}>${item.price}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SECTION 2: DECAL DECK PATTERNS WITH PERFORMANCE BOOSTS */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                <div className="flex items-center space-x-2 mb-4">
                  <Layers className="w-5 h-5 text-amber-400" />
                  <h4 className="text-sm font-bold uppercase tracking-wider text-white">2. Motifs & Decals de Châssis (Skins & Boosts)</h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    { key: 'pattern_standard', id: 'standard', title: 'Carbon Matrix', desc: 'Tissage carbone haute rigidité', price: 0 },
                    { key: 'pattern_cyber_stripes', id: 'cyber_stripes', title: 'Cyber Racing', desc: 'Bandes doubles haute vitesse', price: 35 },
                    { key: 'pattern_world_cup_gold', id: 'world_cup_gold', title: 'World Cup 2026', desc: 'Blason officiel du tournoi', price: 50 },
                    { key: 'pattern_matrix_grid', id: 'matrix_grid', title: 'Grille Hologramme', desc: 'Circuits imprimés rétro-éclairés', price: 45 },
                    { key: 'pattern_tron_light', id: 'tron_light', title: 'Sillons Tron', desc: 'Lignes de force luminescentes', price: 60 },
                    { key: 'pattern_dragon_celestial', id: 'dragon_celestial', title: 'Dragon Céleste', desc: 'Écailles dorees gravées au laser', price: 150 },
                    { key: 'pattern_titan_diamond', id: 'titan_diamond', title: 'Titan Diamant', desc: 'Blindage synthétique incrusté', price: 300 },
                    { key: 'pattern_plasma_4d', id: 'plasma_4d', title: 'Plasma Mouvant 4D', desc: 'Texture dynamique mouvante en temps réel', price: 500 },
                  ].map((pattern) => {
                    const isSelected = activeCustom.decalPattern === pattern.id;
                    const isUnlocked = unlockedKeys.includes(pattern.key);
                    const canAfford = gameState.money >= pattern.price;
                    const bonus = getDecalBonus(pattern.id);

                    return (
                      <button
                        key={pattern.key}
                        onClick={() => handleCustomizationAction(pattern.key, pattern.price, () => setDecalPattern(pattern.id as any))}
                        className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between ${
                          isSelected
                            ? 'border-amber-400 bg-amber-500/20 shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                            : isUnlocked
                            ? 'border-white/20 bg-black/40 hover:border-white/40'
                            : canAfford
                            ? 'border-amber-500/40 bg-black/60 hover:border-amber-400'
                            : 'border-white/10 bg-black/80 opacity-60'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <div className="text-xs font-bold text-white">{pattern.title}</div>
                            {!isUnlocked && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                          </div>
                          <p className="text-[10px] text-white/50 mb-2">{pattern.desc}</p>
                          
                          {/* STAT BOOST BADGES */}
                          <div className="flex items-center space-x-2 text-[9px] font-mono font-bold text-emerald-400 bg-emerald-950/40 px-2 py-1 rounded border border-emerald-500/30 w-fit mb-2">
                            <span>+{bonus.speed} km/h</span>
                            <span>•</span>
                            <span>+{bonus.autonomy} km</span>
                          </div>
                        </div>

                        <div className="mt-2 text-[10px] font-mono font-bold uppercase flex items-center space-x-1">
                          {isSelected ? (
                            <span className="text-amber-300 flex items-center space-x-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Équipé</span>
                            </span>
                          ) : isUnlocked ? (
                            <span className="text-emerald-400">Possédé</span>
                          ) : (
                            <span className={`flex items-center space-x-1 ${canAfford ? 'text-amber-400' : 'text-red-400'}`}>
                              <ShoppingBag className="w-3 h-3" />
                              <span>Acheter ${pattern.price}</span>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SECTION 3: THRUSTER EFFECTS WITH PERFORMANCE BOOSTS */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                <div className="flex items-center space-x-2 mb-4">
                  <Sparkles className="w-5 h-5 text-cyan-400" />
                  <h4 className="text-sm font-bold uppercase tracking-wider text-white">3. Mode Réacteurs & Effet de Lévitation (Boosts)</h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                  {[
                    { key: 'thruster_standard', id: 'standard', title: 'Lévitation Classique', desc: 'Propulsion uniforme', price: 0 },
                    { key: 'thruster_hyper_plasma', id: 'hyper_plasma', title: 'Plasma Hyper-Réactif', desc: 'Vapeur ionique lumineuse', price: 75 },
                    { key: 'thruster_overdrive_vortex', id: 'overdrive_vortex', title: 'Vortex Overdrive', desc: 'Anneau de force concentrique', price: 120 },
                    { key: 'thruster_antimatter_gold', id: 'antimatter_gold', title: 'Antimatière Dorée', desc: 'Particules dorees incandescente', price: 250 },
                    { key: 'thruster_cosmic_tachyon', id: 'cosmic_tachyon', title: 'Tachyons Cosmiques', desc: 'Traînée spatiale violette 180 km/h', price: 600 },
                  ].map((thruster) => {
                    const isSelected = activeCustom.thrusterGlow === thruster.id;
                    const isUnlocked = unlockedKeys.includes(thruster.key);
                    const canAfford = gameState.money >= thruster.price;
                    const bonus = getThrusterBonus(thruster.id);

                    return (
                      <button
                        key={thruster.key}
                        onClick={() => handleCustomizationAction(thruster.key, thruster.price, () => setThrusterGlow(thruster.id as any))}
                        className={`p-4 rounded-xl border text-left transition-all flex flex-col justify-between ${
                          isSelected
                            ? 'border-cyan-400 bg-cyan-500/20 shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                            : isUnlocked
                            ? 'border-white/20 bg-black/40 hover:border-white/40'
                            : canAfford
                            ? 'border-cyan-500/40 bg-black/60 hover:border-cyan-400'
                            : 'border-white/10 bg-black/80 opacity-60'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <div className="text-xs font-bold text-white">{thruster.title}</div>
                            {!isUnlocked && <Lock className="w-3.5 h-3.5 text-cyan-400" />}
                          </div>
                          <p className="text-[10px] text-white/50 mb-2">{thruster.desc}</p>
                          
                          {/* STAT BOOST BADGES */}
                          <div className="flex items-center space-x-2 text-[9px] font-mono font-bold text-emerald-400 bg-emerald-950/40 px-2 py-1 rounded border border-emerald-500/30 w-fit mb-2">
                            <span>+{bonus.speed} km/h</span>
                            <span>•</span>
                            <span>+{bonus.autonomy} km</span>
                          </div>
                        </div>

                        <div className="mt-2 text-[10px] font-mono font-bold uppercase flex items-center space-x-1">
                          {isSelected ? (
                            <span className="text-cyan-300 flex items-center space-x-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Équipé</span>
                            </span>
                          ) : isUnlocked ? (
                            <span className="text-emerald-400">Possédé</span>
                          ) : (
                            <span className={`flex items-center space-x-1 ${canAfford ? 'text-cyan-400' : 'text-red-400'}`}>
                              <ShoppingBag className="w-3 h-3" />
                              <span>Acheter ${thruster.price}</span>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SECTION 4: HEADLIGHT (PORTÉE & COULEUR) */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                <div className="flex items-center space-x-2 mb-4">
                  <Lightbulb className="w-5 h-5 text-yellow-400" />
                  <h4 className="text-sm font-bold uppercase tracking-wider text-white">4. Phare Avant / Headlight [Touche L] (Portée & Couleur)</h4>
                </div>
                <div className="space-y-6">
                  <div>
                    <span className="text-xs text-white/60 mb-2 block font-mono uppercase">Niveau de Puissance & Portée du Phare</span>
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                      {[
                        { level: 1, key: 'headlight_lvl_1', name: 'Phare Standard', range: 'Portée 30m', price: 0 },
                        { level: 2, key: 'headlight_lvl_2', name: 'Phare Xénon Pro', range: 'Portée 45m', price: 75 },
                        { level: 3, key: 'headlight_lvl_3', name: 'Phare Laser Quantum', range: 'Portée 65m', price: 150 },
                        { level: 4, key: 'headlight_lvl_4', name: 'Phare Hyperion Ion', range: 'Portée 95m', price: 250 },
                        { level: 5, key: 'headlight_lvl_5', name: 'Phare Militaire Apex 4D', range: 'Portée 140m', price: 450 },
                      ].map((hl) => {
                        const currentLevel = activeCustom.headlightLevel || 1;
                        const isSelected = currentLevel === hl.level;
                        const isUnlocked = hl.level === 1 || unlockedKeys.includes(hl.key);
                        const canAfford = gameState.money >= hl.price;

                        return (
                          <button
                            key={hl.key}
                            onClick={() => handleCustomizationAction(hl.key, hl.price, () => setHeadlightLevel(hl.level))}
                            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between ${
                              isSelected
                                ? 'border-yellow-400 bg-yellow-500/20 shadow-[0_0_15px_rgba(234,179,8,0.4)]'
                                : isUnlocked
                                ? 'border-white/20 bg-black/40 hover:border-white/40'
                                : canAfford
                                ? 'border-amber-500/40 bg-black/60 hover:border-amber-400'
                                : 'border-white/10 bg-black/80 opacity-60'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-bold text-white">Niv. {hl.level}</span>
                                {!isUnlocked && <Lock className="w-3.5 h-3.5 text-yellow-400" />}
                              </div>
                              <div className="text-[11px] font-bold text-yellow-300">{hl.name}</div>
                              <p className="text-[10px] text-white/50 mb-2">{hl.range}</p>
                            </div>
                            <div className="text-[10px] font-mono font-bold uppercase">
                              {isSelected ? (
                                <span className="text-yellow-300">Équipé</span>
                              ) : isUnlocked ? (
                                <span className="text-emerald-400">Possédé</span>
                              ) : (
                                <span className={canAfford ? 'text-amber-400' : 'text-red-400'}>${hl.price}</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="text-xs text-white/60 mb-2 block font-mono uppercase">Teinte du Faisceau Lumineux</span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
                      {[
                        { key: 'hl_color_#ffffff', color: '#ffffff', label: 'Blanc Xénon', hex: '#ffffff', price: 0 },
                        { key: 'hl_color_#06b6d4', color: '#06b6d4', label: 'Cyan Cyber', hex: '#06b6d4', price: 20 },
                        { key: 'hl_color_#facc15', color: '#facc15', label: 'Jaune Or', hex: '#facc15', price: 20 },
                        { key: 'hl_color_#ec4899', color: '#ec4899', label: 'Rose Plasma', hex: '#ec4899', price: 25 },
                        { key: 'hl_color_#a855f7', color: '#a855f7', label: 'Violet Hyper', hex: '#a855f7', price: 25 },
                        { key: 'hl_color_#10b981', color: '#10b981', label: 'Vert Émeraude', hex: '#10b981', price: 30 },
                        { key: 'hl_color_#ef4444', color: '#ef4444', label: 'Rouge Laser', hex: '#ef4444', price: 30 },
                      ].map((hc) => {
                        const currentHlColor = activeCustom.headlightColor || '#ffffff';
                        const isSelected = currentHlColor === hc.color;
                        const isUnlocked = hc.price === 0 || unlockedKeys.includes(hc.key);
                        const canAfford = gameState.money >= hc.price;

                        return (
                          <button
                            key={hc.key}
                            onClick={() => handleCustomizationAction(hc.key, hc.price, () => setHeadlightColor(hc.color))}
                            className={`p-3 rounded-xl border flex flex-col items-center space-y-2 transition-all ${
                              isSelected
                                ? 'border-yellow-400 bg-yellow-500/20 shadow-[0_0_15px_rgba(234,179,8,0.5)]'
                                : isUnlocked
                                ? 'border-white/20 bg-black/40 hover:border-white/40'
                                : canAfford
                                ? 'border-amber-500/40 bg-black/60 hover:border-amber-400'
                                : 'border-white/10 bg-black/80 opacity-60'
                            }`}
                          >
                            <div
                              className="w-7 h-7 rounded-full border border-white/20 shadow-md relative flex items-center justify-center"
                              style={{ backgroundColor: hc.hex, boxShadow: `0 0 10px ${hc.hex}` }}
                            >
                              {!isUnlocked && <Lock className="w-3 h-3 text-black" />}
                            </div>
                            <span className="text-[10px] font-mono font-bold text-white/90">{hc.label}</span>
                            <div className="text-[9px] font-mono font-bold">
                              {isSelected ? (
                                <span className="text-yellow-300">Équipé</span>
                              ) : isUnlocked ? (
                                <span className="text-emerald-400">Possédé</span>
                              ) : (
                                <span className={canAfford ? 'text-amber-400' : 'text-red-400'}>${hc.price}</span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            );
          })()}
        </div>

      </div>
    </div>
  );
};


