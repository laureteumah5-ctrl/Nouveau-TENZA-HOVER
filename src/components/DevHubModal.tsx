import React, { useState } from 'react';
import { X, Code2, PaintBucket, Cpu, Copy, CheckCircle2, Save, Download, Upload, RotateCcw, AlertTriangle, FileJson, HardDrive, Activity, Zap, Database, Sparkles } from 'lucide-react';
import { csharpScripts, shaderScripts, optimizationGuidelines, CodeSnippet } from '../data';
import { GameState } from '../types';
import { OdometerChart } from './OdometerChart';
import { fmtDist } from '../utils/units';

interface DevHubModalProps {
  gameState?: GameState;
  setGameState?: React.Dispatch<React.SetStateAction<GameState>>;
  onResetGame?: () => void;
  onClose: () => void;
}

const getStorageKey = (username: string | undefined | null) => {
  return username ? `TENZA_HOVER_SAVE_V1_${username.toUpperCase()}` : 'TENZA_HOVER_SAVE_V1_GUEST';
};

function CodeBlock({ snippet }: { snippet: CodeSnippet; key?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(snippet.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="bg-[#08080c] rounded-2xl overflow-hidden border border-white/10 mb-6">
      <div className="bg-black/60 px-4 py-3 flex items-center justify-between border-b border-white/10">
        <h3 className="text-white font-mono text-sm tracking-widest uppercase font-bold">{snippet.title}</h3>
        <button
          onClick={handleCopy}
          className="text-white/40 hover:text-white transition-colors flex items-center space-x-2 text-xs bg-white/5 border border-white/10 hover:bg-white/10 px-3 py-1.5 rounded-lg cursor-pointer"
        >
          {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'Copié' : 'Copier'}</span>
        </button>
      </div>
      <div className="p-4">
        <p className="text-white/60 text-xs mb-3 font-sans leading-relaxed">{snippet.description}</p>
        <pre className="overflow-x-auto p-4 bg-black/80 rounded-xl border border-white/5 custom-scrollbar max-h-80">
          <code className="text-emerald-400/90 font-mono text-xs leading-relaxed">{snippet.code}</code>
        </pre>
      </div>
    </div>
  );
}

export const DevHubModal: React.FC<DevHubModalProps> = ({ gameState, setGameState, onResetGame, onClose }) => {
  const [tab, setTab] = useState<'saves' | 'analytics' | 'scripts' | 'shaders' | 'optimizations'>('saves');
  
  // Save management states
  const [importJsonText, setImportJsonText] = useState('');
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [copiedSave, setCopiedSave] = useState(false);
  const [showConfirmReset, setShowConfirmReset] = useState(false);
  const [showRawJsonPreview, setShowRawJsonPreview] = useState(false);

  const saveJsonFormatted = gameState ? JSON.stringify(gameState, null, 2) : '{}';

  // Export as file download
  const handleDownloadSave = () => {
    if (!gameState) return;
    const blob = new Blob([JSON.stringify(gameState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `TENZA_HOVERBOARD_SAVE_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Copy raw JSON to clipboard
  const handleCopySaveJson = () => {
    if (!gameState) return;
    navigator.clipboard.writeText(JSON.stringify(gameState, null, 2));
    setCopiedSave(true);
    setTimeout(() => setCopiedSave(false), 2000);
  };

  // Import JSON file upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        setImportJsonText(content);
      }
    };
    reader.readAsText(file);
  };

  // Process Import JSON
  const handleApplyImport = () => {
    setImportStatus(null);
    if (!importJsonText.trim()) {
      setImportStatus({ type: 'error', msg: 'Veuillez coller du code JSON valide ou sélectionner un fichier .json !' });
      return;
    }

    try {
      const parsed = JSON.parse(importJsonText);
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('Le format JSON fourni est invalide.');
      }

      // Save to localStorage
      localStorage.setItem(getStorageKey(gameState.currentUserAccount), JSON.stringify(parsed));

      if (setGameState) {
        setGameState((prev) => ({
          ...prev,
          ...parsed,
        }));
      }

      setImportStatus({ type: 'success', msg: '✅ Sauvegarde importée et appliquée avec succès !' });
      setImportJsonText('');
    } catch (err: any) {
      setImportStatus({ type: 'error', msg: `❌ Erreur lors de l'importation: ${err.message || 'JSON Corrompu'}` });
    }
  };

  // Handle Reset Game
  const handleConfirmReset = () => {
    localStorage.removeItem(getStorageKey(gameState.currentUserAccount));
    if (onResetGame) {
      onResetGame();
    } else if (setGameState) {
      window.location.reload();
    }
    setShowConfirmReset(false);
    setImportStatus({ type: 'success', msg: '🔄 Réinitialisation effectuée ! Toutes les données sont remises à zéro.' });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl flex items-center justify-center p-4 md:p-6 animate-in fade-in duration-200 short:p-0 short:items-stretch">
      <div className="bg-[#0a0a10] border border-white/20 w-full max-w-5xl h-[90dvh] rounded-3xl overflow-hidden shadow-[0_0_60px_rgba(16,185,129,0.2)] flex flex-col short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        
        {/* Header */}
        <div className="p-5 md:p-6 border-b border-white/10 flex justify-between items-center bg-black/40">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg md:text-xl font-bold tracking-tight text-white uppercase italic">Hub Développeur & Sauvegardes</h2>
              <p className="text-white/40 text-xs">Gestion de la sauvegarde locale, export JSON, réinitialisation et scripts Unity</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-white/10 bg-black/20 p-2 space-x-2 overflow-x-auto">
          <button
            onClick={() => setTab('saves')}
            className={`flex-1 min-w-[140px] py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
              tab === 'saves'
                ? 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <Save className="w-4 h-4" />
            <span>Gestion Sauvegardes</span>
          </button>

          <button
            onClick={() => setTab('analytics')}
            className={`flex-1 min-w-[140px] py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
              tab === 'analytics'
                ? 'bg-cyan-600 text-white shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span>Graphique Odomètre</span>
          </button>

          <button
            onClick={() => setTab('scripts')}
            className={`flex-1 min-w-[140px] py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
              tab === 'scripts'
                ? 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>Scripts C# Unity</span>
          </button>

          <button
            onClick={() => setTab('shaders')}
            className={`flex-1 min-w-[140px] py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
              tab === 'shaders'
                ? 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <PaintBucket className="w-4 h-4" />
            <span>Shaders HLSL</span>
          </button>

          <button
            onClick={() => setTab('optimizations')}
            className={`flex-1 min-w-[140px] py-3 rounded-xl font-bold text-xs uppercase tracking-widest transition-all flex items-center justify-center space-x-2 cursor-pointer ${
              tab === 'optimizations'
                ? 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(16,185,129,0.4)]'
                : 'text-white/40 hover:text-white hover:bg-white/5'
            }`}
          >
            <Cpu className="w-4 h-4" />
            <span>Guide Optimisation</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar">
          
          {/* TAB: ANALYTICS (ODOMETER RECHARTS GRAPH) */}
          {tab === 'analytics' && (
            <div className="space-y-6">
              <OdometerChart gameState={gameState} />
            </div>
          )}

          {/* TAB 1: SAVES MANAGEMENT */}
          {tab === 'saves' && (
            <div className="space-y-6">
              
              {/* Feedback status banner */}
              {importStatus && (
                <div
                  className={`p-4 rounded-2xl border flex items-center justify-between text-xs font-bold font-mono transition-all ${
                    importStatus.type === 'success'
                      ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                      : 'bg-red-950/80 border-red-500 text-red-300'
                  }`}
                >
                  <span>{importStatus.msg}</span>
                  <button onClick={() => setImportStatus(null)} className="text-white/50 hover:text-white">✕</button>
                </div>
              )}

              {/* 7-Day Odometer Recharts Graph Embedded at the top of Saves Tab */}
              <OdometerChart gameState={gameState} />

              {/* Data Optimizer Quick Action Card */}
              <div className="bg-gradient-to-r from-cyan-950/40 via-blue-950/30 to-black border border-cyan-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-[0_0_20px_rgba(6,182,212,0.15)]">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 shrink-0">
                    <Zap className="w-5 h-5 animate-pulse" />
                  </div>
                  <div>
                    <div className="text-xs font-mono font-bold text-cyan-200 uppercase tracking-wider flex items-center space-x-2">
                      <span>Système d'Optimisation des Données & Défragmentation</span>
                      <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 text-cyan-300 text-[9px]">V2.4 PRO</span>
                    </div>
                    <p className="text-[11px] text-white/50">
                      Compression LZW, audit d'intégrité 4D, purge des mémoires tampons et calibration des sous-systèmes.
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => {
                    if (setGameState) {
                      setGameState((prev) => ({ ...prev, showDataOptimizerModal: true }));
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-mono font-bold text-xs uppercase tracking-wider transition-all flex items-center space-x-2 shrink-0 cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.4)] hover:scale-105"
                >
                  <Database className="w-4 h-4" />
                  <span>Ouvrir l'Optimiseur</span>
                </button>
              </div>

              {/* Current Local Game State Overview */}
              <div className="bg-[#08080c] border border-white/10 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div className="flex items-center space-x-2 text-emerald-400 font-mono text-xs font-bold uppercase tracking-wider">
                    <HardDrive className="w-4 h-4" />
                    <span>État Actuel de la Sauvegarde LocalStorage (`{getStorageKey(gameState.currentUserAccount)}`)</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono">
                    STATUT: SYNCHRONISÉ
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div className="bg-black/50 p-3 rounded-xl border border-white/5">
                    <span className="text-zinc-500 text-[10px] uppercase">Solde Monnaie</span>
                    <p className="text-sm font-bold text-emerald-400">${gameState?.money ?? 0}</p>
                  </div>
                  <div className="bg-black/50 p-3 rounded-xl border border-white/5">
                    <span className="text-zinc-500 text-[10px] uppercase">Odomètre Total</span>
                    <p className="text-sm font-bold text-cyan-300">{fmtDist(gameState?.totalOdometerKm ?? 0)}</p>
                  </div>
                  <div className="bg-black/50 p-3 rounded-xl border border-white/5">
                    <span className="text-zinc-500 text-[10px] uppercase">Hoverboards Débloqués</span>
                    <p className="text-sm font-bold text-purple-300">{gameState?.ownedHoverboardIds.length ?? 0} / 12</p>
                  </div>
                  <div className="bg-black/50 p-3 rounded-xl border border-white/5">
                    <span className="text-zinc-500 text-[10px] uppercase">Tutoriel Matin</span>
                    <p className="text-sm font-bold text-amber-300">{gameState?.tutorialCompleted ? 'Complété' : 'En Cours'}</p>
                  </div>
                </div>
              </div>

              {/* Action Grid: Export / Download & Import */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* Export Card */}
                <div className="bg-[#08080c] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center space-x-2 text-white font-bold text-sm uppercase font-mono">
                    <Download className="w-4 h-4 text-cyan-400" />
                    <span>1. Exporter / Télécharger la Sauvegarde</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Sauvegardez vos crédits, votre garage d'hoverboards et vos customisations dans un fichier JSON portable ou dans votre presse-papiers.
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      onClick={handleDownloadSave}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-cyan-600/20 border border-cyan-500/60 hover:bg-cyan-500 hover:text-black text-cyan-300 font-bold text-xs uppercase font-mono transition-all flex items-center justify-center space-x-2 cursor-pointer shadow-[0_0_15px_rgba(6,182,212,0.2)]"
                    >
                      <Download className="w-4 h-4" />
                      <span>Télécharger (.json)</span>
                    </button>

                    <button
                      onClick={handleCopySaveJson}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 border border-white/10 hover:bg-white/20 text-white font-bold text-xs uppercase font-mono transition-all flex items-center justify-center space-x-2 cursor-pointer"
                    >
                      {copiedSave ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedSave ? 'Copié !' : 'Copier JSON'}</span>
                    </button>
                  </div>

                  <button
                    onClick={() => setShowRawJsonPreview((prev) => !prev)}
                    className="text-[11px] font-mono text-zinc-400 hover:text-white underline cursor-pointer"
                  >
                    {showRawJsonPreview ? 'Masquer le code JSON brut' : 'AFFICHER LE CODE JSON BRUT'}
                  </button>

                  {showRawJsonPreview && (
                    <pre className="overflow-x-auto p-3 bg-black/90 rounded-xl border border-white/10 text-[10px] font-mono text-cyan-300 max-h-44 custom-scrollbar">
                      <code>{saveJsonFormatted}</code>
                    </pre>
                  )}
                </div>

                {/* Import Card */}
                <div className="bg-[#08080c] border border-white/10 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center space-x-2 text-white font-bold text-sm uppercase font-mono">
                    <Upload className="w-4 h-4 text-emerald-400" />
                    <span>2. Importer une Sauvegarde Externe</span>
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Chargez un fichier `.json` exporté précédemment ou collez le code JSON direct pour restaurer votre profil.
                  </p>

                  <div className="space-y-2">
                    <label className="block text-[10px] text-zinc-400 font-mono uppercase">Charger un fichier .json :</label>
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleFileUpload}
                      className="block w-full text-xs text-zinc-400 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border file:border-emerald-500/40 file:text-xs file:font-mono file:bg-emerald-500/10 file:text-emerald-300 hover:file:bg-emerald-500/20 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[10px] text-zinc-400 font-mono uppercase">Ou coller le JSON direct :</label>
                    <textarea
                      rows={3}
                      value={importJsonText}
                      onChange={(e) => setImportJsonText(e.target.value)}
                      placeholder='{"money": 5000, "ownedHoverboardIds": [0,1,2,3,4,5,6,7,8,9,10,11], ...}'
                      className="w-full bg-black/80 border border-white/10 rounded-xl p-3 text-xs font-mono text-emerald-300 focus:border-emerald-500 focus:outline-none custom-scrollbar"
                    />
                  </div>

                  <button
                    onClick={handleApplyImport}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600/30 border border-emerald-500 hover:bg-emerald-500 hover:text-black text-emerald-300 font-bold text-xs uppercase font-mono transition-all flex items-center justify-center space-x-2 cursor-pointer shadow-[0_0_15px_rgba(16,185,129,0.2)]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Valider & Appliquer la Sauvegarde</span>
                  </button>
                </div>

              </div>

              {/* Emergency Auto-Eject Toggle Setting */}
              <div className="bg-[#08080c] border border-white/10 rounded-2xl p-5 flex items-center justify-between">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2 text-cyan-400 font-mono text-xs font-bold uppercase tracking-wider">
                    <Cpu className="w-4 h-4" />
                    <span>Éjection Automatique d'Urgence (&lt;5% Santé)</span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Force automatiquement le pilote à descendre de l'hoverboard si la santé globale tombe en dessous de 5%, évitant la destruction totale instantanée.
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (setGameState) {
                      setGameState((prev) => ({
                        ...prev,
                        physicsDebug: {
                          collisionBoundaryAlert: prev.physicsDebug?.collisionBoundaryAlert ?? false,
                          distanceToBoundary: prev.physicsDebug?.distanceToBoundary ?? 200,
                          impactForceG: prev.physicsDebug?.impactForceG ?? 1.0,
                          fallStatus: prev.physicsDebug?.fallStatus ?? 'STABLE',
                          autoFallOnCollision: prev.physicsDebug?.autoFallOnCollision ?? false,
                          nearObstacle: prev.physicsDebug?.nearObstacle ?? false,
                          emergencyAutoEject: !(prev.physicsDebug?.emergencyAutoEject ?? true),
                        },
                      }));
                    }
                  }}
                  className={`px-4 py-2 rounded-xl font-mono text-xs font-bold uppercase transition-all cursor-pointer ${
                    (gameState?.physicsDebug?.emergencyAutoEject ?? true)
                      ? 'bg-cyan-500 text-black shadow-[0_0_15px_rgba(6,182,212,0.4)]'
                      : 'bg-white/5 text-white/40 border border-white/10'
                  }`}
                >
                  {(gameState?.physicsDebug?.emergencyAutoEject ?? true) ? 'Activé (ON)' : 'Désactivé (OFF)'}
                </button>
              </div>

              {/* Danger Zone: Reset Progression */}
              <div className="bg-red-950/20 border-2 border-red-500/40 rounded-2xl p-5 space-y-3">
                <div className="flex items-center space-x-2 text-red-400 font-bold text-sm uppercase font-mono">
                  <AlertTriangle className="w-5 h-5 text-red-400 animate-pulse" />
                  <span>3. Réinitialiser la Progression (RAZ / Hard Reset)</span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  Cette action efface définitivement votre sauvegarde locale dans le navigateur et remet à zéro l'argent, les garages, les customisations et relance le tutoriel initial du matin.
                </p>

                {!showConfirmReset ? (
                  <button
                    onClick={() => setShowConfirmReset(true)}
                    className="py-2.5 px-4 rounded-xl bg-red-600/30 border border-red-500 hover:bg-red-500 hover:text-white text-red-300 font-bold text-xs uppercase font-mono transition-all flex items-center space-x-2 cursor-pointer shadow-[0_0_15px_rgba(239,68,68,0.3)]"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>⚡ Réinitialiser la Progression (RAZ)</span>
                  </button>
                ) : (
                  <div className="p-4 rounded-xl bg-black/80 border border-red-500 space-y-3 animate-fade-in">
                    <p className="text-xs font-bold text-red-300 font-mono">
                      ⚠️ Êtes-vous sûr à 100% ? Toutes vos données de jeu locales seront immédiatement supprimées.
                    </p>
                    <div className="flex space-x-3">
                      <button
                        onClick={handleConfirmReset}
                        className="py-2 px-4 rounded-lg bg-red-600 text-white hover:bg-red-500 font-bold text-xs uppercase font-mono cursor-pointer"
                      >
                        OUI, EFFACER TOUT
                      </button>
                      <button
                        onClick={() => setShowConfirmReset(false)}
                        className="py-2 px-4 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700 font-bold text-xs uppercase font-mono cursor-pointer"
                      >
                        ANNULER
                      </button>
                    </div>
                  </div>
                )}
              </div>

            </div>
          )}

          {/* TAB 2: SCRIPTS */}
          {tab === 'scripts' && csharpScripts.map((snippet) => <CodeBlock key={snippet.title} snippet={snippet} />)}
          
          {/* TAB 3: SHADERS */}
          {tab === 'shaders' && shaderScripts.map((snippet) => <CodeBlock key={snippet.title} snippet={snippet} />)}
          
          {/* TAB 4: OPTIMIZATIONS */}
          {tab === 'optimizations' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {optimizationGuidelines.map((guide, idx) => (
                <div key={idx} className="bg-black/40 border border-white/10 p-6 rounded-2xl">
                  <div className="flex items-center space-x-3 mb-3">
                    <Cpu className="w-5 h-5 text-emerald-400" />
                    <h3 className="text-base font-bold text-white uppercase tracking-wider">{guide.title}</h3>
                  </div>
                  <p className="text-white/50 text-xs leading-relaxed">{guide.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

