import React, { useState, useEffect } from 'react';
import {
  X,
  Zap,
  HardDrive,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  FileArchive,
  Layers,
  Settings,
  Trash2,
  Copy,
  Download,
  Upload,
  ArrowRight,
  TrendingDown,
  RefreshCw,
  Cpu,
  Database,
  Check
} from 'lucide-react';
import { GameState } from '../types';
import {
  analyzeStorageUsage,
  optimizeAndDefragmentData,
  deepScanAndRepairState,
  purgeSystemCaches,
  compressString,
  decompressString,
  formatBytes,
  getOptimizerSettings,
  saveOptimizerSettings,
  StorageAnalysisResult,
  OptimizationReport,
  IntegrityCheckResult,
  OptimizerSettings
} from '../utils/dataOptimizer';
import { audioEngine } from '../utils/audio';

interface DataOptimizerModalProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  onClose: () => void;
}

export const DataOptimizerModal: React.FC<DataOptimizerModalProps> = ({
  gameState,
  setGameState,
  onClose
}) => {
  const [activeTab, setActiveTab] = useState<'optimize' | 'integrity' | 'compression' | 'inspector' | 'settings'>('optimize');
  const [storageData, setStorageData] = useState<StorageAnalysisResult | null>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [lastReport, setLastReport] = useState<OptimizationReport | null>(null);
  const [integrityResult, setIntegrityResult] = useState<IntegrityCheckResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [optimizerSettings, setOptimizerSettingsState] = useState<OptimizerSettings>(getOptimizerSettings());
  
  // Compression sandbox states
  const [compressedExportStr, setCompressedExportStr] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [importInputStr, setImportInputStr] = useState('');
  const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Live log terminal
  const [logs, setLogs] = useState<Array<{ id: number; time: string; text: string; type: 'info' | 'success' | 'warn' }>>([]);

  const addLog = (text: string, type: 'info' | 'success' | 'warn' = 'info') => {
    const time = new Date().toLocaleTimeString('fr-FR', { hour12: false });
    setLogs((prev) => [{ id: Date.now() + Math.random(), time, text, type }, ...prev.slice(0, 40)]);
  };

  const refreshStorage = () => {
    const analysis = analyzeStorageUsage(gameState.currentUserAccount);
    setStorageData(analysis);
  };

  useEffect(() => {
    refreshStorage();
    addLog("Inspecteur de données initialisé • Analyse du stockage Web local prête", "info");

    // Prepare compressed snapshot
    const raw = JSON.stringify(gameState);
    const comp = compressString(raw);
    setCompressedExportStr(comp);
  }, []);

  // Handler: Run Total Optimization & Defrag
  const handleRunOptimization = () => {
    audioEngine.playButton();
    setIsOptimizing(true);
    addLog("Démarrage de l'optimisation complète et défragmentation...", "info");

    setTimeout(() => {
      try {
        const { report, cleanedGameState } = optimizeAndDefragmentData(gameState, gameState.currentUserAccount);
        setGameState(cleanedGameState);
        setLastReport(report);
        refreshStorage();
        setIsOptimizing(false);

        // Update compressed string
        const comp = compressString(JSON.stringify(cleanedGameState));
        setCompressedExportStr(comp);

        audioEngine.playCollectibleSound();
        addLog(
          `✅ Optimisation terminée ! ${formatBytes(report.bytesSaved)} économisés (-${report.percentSaved}%) en ${report.executionTimeMs}ms.`,
          "success"
        );
        if (report.repairedIssues.length > 0) {
          addLog(`🛠️ ${report.repairedIssues.length} anomalies structurelles corrigées automatiquement.`, "info");
        }
      } catch (err: any) {
        setIsOptimizing(false);
        audioEngine.playBuzzer();
        addLog(`❌ Erreur pendant l'optimisation: ${err.message}`, "warn");
      }
    }, 600);
  };

  // Handler: Run Deep 4D Integrity Scanner
  const handleRunIntegrityScan = () => {
    audioEngine.playButton();
    setIsScanning(true);
    addLog("Scan approfondi d'intégrité (Finances, Odomètre, Garage, Batterie, Pièces)...", "info");

    setTimeout(() => {
      try {
        const { result, repairedGameState } = deepScanAndRepairState(gameState);
        setIntegrityResult(result);
        if (result.anomaliesFixed > 0) {
          setGameState(repairedGameState);
          refreshStorage();
          audioEngine.playChime();
          addLog(`🛡️ Scan terminé: ${result.checksPassed}/${result.checksTotal} vérifications passées. ${result.anomaliesFixed} corrections appliquées.`, "success");
        } else {
          audioEngine.playButton();
          addLog(`🛡️ Intégrité 100% Intacte ! Aucun défaut détecté sur les ${result.checksTotal} contrôles.`, "success");
        }
        setIsScanning(false);
      } catch (err: any) {
        setIsScanning(false);
        addLog(`❌ Erreur pendant le scan: ${err.message}`, "warn");
      }
    }, 500);
  };

  // Handler: Purge System Caches
  const handlePurgeCaches = () => {
    audioEngine.playButton();
    const { keysRemoved, bytesFreed } = purgeSystemCaches();
    refreshStorage();
    if (keysRemoved > 0) {
      audioEngine.playChime();
      addLog(`🧹 ${keysRemoved} fichiers de cache purgés (${formatBytes(bytesFreed)} libérés).`, "success");
    } else {
      addLog("ℹ️ Aucun fichier de cache résiduel à purger. Tout est propre.", "info");
    }
  };

  // Handler: Copy Compressed Data
  const handleCopyCompressed = () => {
    if (!compressedExportStr) return;
    audioEngine.playButton();
    navigator.clipboard.writeText(compressedExportStr);
    setCopiedCode(true);
    addLog("📋 Sauvegarde compressée TZC1 copiée dans le presse-papier !", "success");
    setTimeout(() => setCopiedCode(false), 2000);
  };

  // Handler: Download Compressed Backup File
  const handleDownloadCompressedFile = () => {
    if (!compressedExportStr) return;
    audioEngine.playButton();
    const blob = new Blob([compressedExportStr], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const userStr = (gameState.currentUserAccount || 'PILOT').toUpperCase();
    link.download = `TENZA_SAVE_OPTIMIZED_${userStr}_${new Date().toISOString().slice(0, 10)}.tzc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addLog("💾 Fichier compressé .tzc téléchargé avec succès !", "success");
  };

  // Handler: Import and Decompress Backup
  const handleApplyDecompressedImport = () => {
    audioEngine.playButton();
    setImportStatus(null);

    if (!importInputStr.trim()) {
      setImportStatus({ type: 'error', message: 'Veuillez coller une chaîne compressée (TZC1:...) ou un JSON !' });
      return;
    }

    try {
      let jsonString = importInputStr.trim();
      if (jsonString.startsWith('TZC1:')) {
        jsonString = decompressString(jsonString);
      }

      const parsed = JSON.parse(jsonString);
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('Données décompressées invalides.');
      }

      // Deep repair imported data
      const { repairedGameState } = deepScanAndRepairState(parsed);
      setGameState((prev) => ({
        ...prev,
        ...repairedGameState,
      }));

      // Save to localStorage
      const currentSaveKey = gameState.currentUserAccount
        ? `TENZA_HOVER_SAVE_V1_${gameState.currentUserAccount.toUpperCase()}`
        : 'TENZA_HOVER_SAVE_V1_GUEST';
      localStorage.setItem(currentSaveKey, JSON.stringify(repairedGameState));

      setImportStatus({ type: 'success', message: '✅ Données décompressées, réparées et restaurées avec succès !' });
      addLog("📥 Sauvegarde importée et restaurée dans la session active.", "success");
      setImportInputStr('');
      refreshStorage();
      audioEngine.playCollectibleSound();
    } catch (err: any) {
      audioEngine.playBuzzer();
      setImportStatus({ type: 'error', message: `❌ Échec décompression: ${err.message || 'Données corrompues'}` });
    }
  };

  // Toggle Setting
  const handleToggleSetting = (key: keyof OptimizerSettings) => {
    audioEngine.playButton();
    const updated = { ...optimizerSettings, [key]: !optimizerSettings[key] };
    setOptimizerSettingsState(updated);
    saveOptimizerSettings(updated);
    addLog(`⚙️ Paramètre [${key}] modifié: ${updated[key] ? 'ACTIVÉ' : 'DÉSACTIVÉ'}`, "info");
  };

  // Safe Item Deletion from Storage
  // Two-click confirmation (window.confirm is unavailable in embedded pages)
  const pendingDeleteRef = React.useRef<{ key: string; at: number } | null>(null);
  const handleDeleteStorageItem = (key: string, label: string) => {
    audioEngine.playButton();
    const pending = pendingDeleteRef.current;
    if (!pending || pending.key !== key || Date.now() - pending.at > 5000) {
      pendingDeleteRef.current = { key, at: Date.now() };
      addLog(`⚠️ Cliquez à nouveau sur supprimer dans les 5 s pour effacer [${label}].`, "warn");
      return;
    }
    pendingDeleteRef.current = null;
    localStorage.removeItem(key);
    refreshStorage();
    addLog(`🗑️ Élément de stockage [${label}] supprimé.`, "warn");
  };

  const rawJsonSize = new Blob([JSON.stringify(gameState)]).size;
  const compressedSize = new Blob([compressedExportStr]).size;
  const compressionRatio = rawJsonSize > 0 ? Math.round(((rawJsonSize - compressedSize) / rawJsonSize) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-xl animate-in fade-in duration-200 short:p-0 short:items-stretch">
      <div className="relative w-full max-w-5xl max-h-[92dvh] flex flex-col bg-gradient-to-b from-[#0b0f19] via-[#090d16] to-[#04060a] border border-cyan-500/40 rounded-3xl shadow-[0_0_60px_rgba(6,182,212,0.25)] overflow-hidden font-sans text-white short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0">
        
        {/* Modal Top Header */}
        <div className="px-6 py-4 border-b border-cyan-500/20 bg-cyan-950/20 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-2xl bg-cyan-500/10 border border-cyan-400/40 text-cyan-300 shadow-[0_0_20px_rgba(6,182,212,0.3)]">
              <Zap className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-lg font-black uppercase tracking-wider font-mono bg-gradient-to-r from-cyan-300 via-sky-200 to-blue-400 bg-clip-text text-transparent">
                  Système d'Optimisation des Données
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 uppercase">
                  V2.4 PRO
                </span>
              </div>
              <p className="text-xs text-white/50 font-mono">
                Défragmentation, compression dynamique LZW, nettoyage du cache et réparation d'intégrité
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={refreshStorage}
              className="p-2 rounded-xl bg-white/5 border border-white/10 hover:bg-cyan-500/20 hover:border-cyan-400/40 text-cyan-300 transition-all cursor-pointer"
              title="Rafraîchir les métriques"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => { audioEngine.playButton(); onClose(); }}
              className="p-2 rounded-xl bg-white/5 border border-white/10 hover:bg-red-500/20 hover:border-red-400/40 text-white/60 hover:text-white transition-all cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Global Storage Live Banner Gauge */}
        <div className="px-6 py-3 bg-black/40 border-b border-white/5 flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
          <div className="flex items-center space-x-4">
            <div className="flex items-center space-x-2">
              <HardDrive className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-white/60">Stockage Local:</span>
              <span className="text-cyan-300 font-bold">{storageData?.totalFormatted || '...'}</span>
              <span className="text-white/40">/ {storageData?.quotaFormatted || '5.0 MB'}</span>
            </div>
            
            <div className="w-32 h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10 hidden sm:block">
              <div
                className={`h-full transition-all duration-500 ${
                  (storageData?.usagePercentage || 0) > 75
                    ? 'bg-red-500'
                    : (storageData?.usagePercentage || 0) > 40
                    ? 'bg-amber-400'
                    : 'bg-gradient-to-r from-cyan-400 to-sky-400'
                }`}
                style={{ width: `${Math.max(4, storageData?.usagePercentage || 0)}%` }}
              />
            </div>
            <span className="text-[11px] text-cyan-200">({storageData?.usagePercentage || 0}%)</span>
          </div>

          <div className="flex items-center space-x-3">
            <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Santé: {storageData?.healthStatus === 'optimal' ? 'OPTIMALE' : 'BONNE'}</span>
            </div>
            <div className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300">
              <Database className="w-3.5 h-3.5" />
              <span>{storageData?.itemCount || 0} Tables Clés</span>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-white/10 px-6 bg-black/30 overflow-x-auto custom-scrollbar">
          {[
            { id: 'optimize', label: '1-Clic Optimisation', icon: Zap, color: 'text-cyan-400' },
            { id: 'integrity', label: 'Scan d\'Intégrité 4D', icon: ShieldCheck, color: 'text-emerald-400' },
            { id: 'compression', label: 'Compression LZW', icon: FileArchive, color: 'text-sky-400' },
            { id: 'inspector', label: 'Inspecteur Stockage', icon: Layers, color: 'text-purple-400' },
            { id: 'settings', label: 'Paramètres Auto', icon: Settings, color: 'text-amber-400' },
          ].map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => { audioEngine.playButton(); setActiveTab(t.id as any); }}
                className={`flex items-center space-x-2 px-4 py-3 text-xs font-mono font-bold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-cyan-400 text-cyan-300 bg-cyan-500/10'
                    : 'border-transparent text-white/50 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? t.color : 'text-white/40'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Modal Main Content Body */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar space-y-6">

          {/* TAB 1: 1-CLIC OPTIMISATION & DÉFRAGMENTATION */}
          {activeTab === 'optimize' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              
              {/* Primary Action Hero Card */}
              <div className="p-6 rounded-3xl bg-gradient-to-br from-cyan-950/40 via-blue-950/20 to-black border border-cyan-500/30 relative overflow-hidden shadow-[0_0_40px_rgba(6,182,212,0.15)]">
                <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                  <div className="space-y-2 max-w-xl">
                    <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 text-[11px] font-mono font-bold">
                      <Sparkles className="w-3.5 h-3.5 animate-spin" />
                      <span>NETTOYAGE ET DÉFRAGMENTATION EN 1 CLIC</span>
                    </div>
                    <h3 className="text-xl font-bold text-white tracking-wide">
                      Optimisez la vitesse de chargement et l'espace de stockage
                    </h3>
                    <p className="text-xs text-white/60 leading-relaxed font-sans">
                      Élimine instantanément les clés fantômes, déduplique les listes de récompenses, purge les données éphémères de physique/souris et calibre tous les compteurs pour un jeu 100% fluide.
                    </p>
                  </div>

                  <button
                    onClick={handleRunOptimization}
                    disabled={isOptimizing}
                    className={`px-6 py-4 rounded-2xl font-mono font-bold text-sm tracking-wider uppercase flex items-center space-x-3 transition-all cursor-pointer shadow-[0_0_30px_rgba(6,182,212,0.4)] ${
                      isOptimizing
                        ? 'bg-cyan-600/50 text-cyan-200 cursor-not-allowed'
                        : 'bg-gradient-to-r from-cyan-500 via-sky-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-black hover:scale-105 active:scale-95'
                    }`}
                  >
                    {isOptimizing ? (
                      <>
                        <RefreshCw className="w-5 h-5 animate-spin" />
                        <span>Optimisation en cours...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-5 h-5 fill-current" />
                        <span>Lancer l'Optimisation</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Decorative background grid */}
                <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />
              </div>

              {/* Last Optimization Report Card */}
              {lastReport && (
                <div className="p-5 rounded-2xl bg-black/60 border border-emerald-500/40 space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div className="flex items-center space-x-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                      <span className="font-mono font-bold text-sm text-emerald-300">Rapport de Dernière Optimisation</span>
                    </div>
                    <span className="text-[11px] font-mono text-white/40">
                      {new Date(lastReport.timestamp).toLocaleTimeString()} • {lastReport.executionTimeMs} ms
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-white/5 border border-white/5">
                      <div className="text-[10px] text-white/50 font-mono">Taille Initiale</div>
                      <div className="text-sm font-bold font-mono text-white">{formatBytes(lastReport.initialSizeBytes)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-white/5 border border-white/5">
                      <div className="text-[10px] text-white/50 font-mono">Taille Optimisée</div>
                      <div className="text-sm font-bold font-mono text-cyan-300">{formatBytes(lastReport.optimizedSizeBytes)}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                      <div className="text-[10px] text-emerald-300/70 font-mono">Espace Économisé</div>
                      <div className="text-sm font-bold font-mono text-emerald-400">-{formatBytes(lastReport.bytesSaved)} ({lastReport.percentSaved}%)</div>
                    </div>
                    <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-500/30">
                      <div className="text-[10px] text-blue-300/70 font-mono">Champs Traités</div>
                      <div className="text-sm font-bold font-mono text-blue-300">{lastReport.prunedFields.length + lastReport.repairedIssues.length}</div>
                    </div>
                  </div>

                  {lastReport.prunedFields.length > 0 && (
                    <div className="space-y-1.5 pt-2">
                      <span className="text-xs font-mono text-white/60 font-bold">Actions Réalisées :</span>
                      <div className="flex flex-wrap gap-1.5">
                        {lastReport.prunedFields.map((f, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono text-white/80">
                            {f}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3 Quick Action Tiles */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl bg-black/40 border border-white/10 hover:border-cyan-500/40 transition-all flex flex-col justify-between space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2 text-cyan-300 font-mono font-bold text-xs">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Audit d'Intégrité</span>
                    </div>
                    <p className="text-[11px] text-white/60">
                      Vérifie l'absence de valeurs NaN ou de corruption de données.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('integrity')}
                    className="w-full py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 hover:bg-cyan-500/20 text-cyan-300 text-xs font-mono font-bold transition-all cursor-pointer"
                  >
                    Ouvrir l'Audit
                  </button>
                </div>

                <div className="p-4 rounded-2xl bg-black/40 border border-white/10 hover:border-sky-500/40 transition-all flex flex-col justify-between space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2 text-sky-300 font-mono font-bold text-xs">
                      <FileArchive className="w-4 h-4" />
                      <span>Compression LZW</span>
                    </div>
                    <p className="text-[11px] text-white/60">
                      Exporte ou importe une sauvegarde ultra-légère (-{compressionRatio}%).
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('compression')}
                    className="w-full py-2 rounded-xl bg-sky-500/10 border border-sky-500/30 hover:bg-sky-500/20 text-sky-300 text-xs font-mono font-bold transition-all cursor-pointer"
                  >
                    Gérer la Compression
                  </button>
                </div>

                <div className="p-4 rounded-2xl bg-black/40 border border-white/10 hover:border-amber-500/40 transition-all flex flex-col justify-between space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2 text-amber-300 font-mono font-bold text-xs">
                      <Trash2 className="w-4 h-4" />
                      <span>Purge du Cache</span>
                    </div>
                    <p className="text-[11px] text-white/60">
                      Supprime les buffers temporaires sans toucher à la progression.
                    </p>
                  </div>
                  <button
                    onClick={handlePurgeCaches}
                    className="w-full py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 text-amber-300 text-xs font-mono font-bold transition-all cursor-pointer"
                  >
                    Purger le Cache
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SCAN D'INTÉGRITÉ 4D */}
          {activeTab === 'integrity' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 rounded-2xl bg-emerald-950/20 border border-emerald-500/30">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-400" />
                    <h3 className="text-sm font-bold font-mono uppercase text-emerald-300">
                      Scanner d'Intégrité Structurelle 4D
                    </h3>
                  </div>
                  <p className="text-xs text-white/60 font-sans">
                    Analyse en temps réel les finances, la batterie, les pièces, les odomètres et l'horloge. Corrige automatiquement toute valeur corrompue.
                  </p>
                </div>

                <button
                  onClick={handleRunIntegrityScan}
                  disabled={isScanning}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono font-bold text-xs uppercase transition-all cursor-pointer shadow-[0_0_20px_rgba(16,185,129,0.4)] whitespace-nowrap flex items-center space-x-2"
                >
                  {isScanning ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                  <span>{isScanning ? 'Scan en cours...' : 'Lancer le Scan'}</span>
                </button>
              </div>

              {integrityResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                    <div className="p-3 rounded-xl bg-black/60 border border-white/10">
                      <div className="text-[10px] text-white/50">Points de Contrôle</div>
                      <div className="text-base font-bold text-white">{integrityResult.checksTotal}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                      <div className="text-[10px] text-emerald-400/70">Contrôles Valides</div>
                      <div className="text-base font-bold text-emerald-300">{integrityResult.checksPassed}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/30">
                      <div className="text-[10px] text-amber-400/70">Anomalies Trouvées</div>
                      <div className="text-base font-bold text-amber-300">{integrityResult.anomaliesFound}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/30">
                      <div className="text-[10px] text-cyan-400/70">Auto-Réparations</div>
                      <div className="text-base font-bold text-cyan-300">{integrityResult.anomaliesFixed}</div>
                    </div>
                  </div>

                  {integrityResult.issuesList.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-xs font-mono font-bold uppercase text-white/70">Détail des Anomalies Traitées :</h4>
                      <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar">
                        {integrityResult.issuesList.map((issue, idx) => (
                          <div key={idx} className="p-3 rounded-xl bg-black/70 border border-white/10 flex items-start justify-between gap-3 text-xs font-mono">
                            <div className="space-y-1">
                              <div className="flex items-center space-x-2">
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                  issue.severity === 'high' ? 'bg-red-500/20 text-red-300 border border-red-500/40' :
                                  issue.severity === 'medium' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40' :
                                  'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                                }`}>
                                  {issue.severity}
                                </span>
                                <span className="text-white font-bold">{issue.target}</span>
                              </div>
                              <p className="text-white/60">{issue.description}</p>
                            </div>
                            <div className="text-right text-emerald-400 shrink-0">
                              <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 px-2 py-1 rounded-lg inline-block">
                                ✓ {issue.actionTaken}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-2xl bg-black/40 border border-emerald-500/20 text-center space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                      <div className="text-sm font-mono font-bold text-emerald-300">Tous les sous-systèmes sont 100% Intègres</div>
                      <p className="text-xs text-white/50 max-w-md mx-auto">
                        Aucun décalage de batterie, crédits fantômes ou usure anormale n'a été détecté.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-10 rounded-2xl bg-black/40 border border-white/5 text-center space-y-3">
                  <ShieldCheck className="w-12 h-12 text-white/20 mx-auto" />
                  <div className="text-sm font-mono text-white/60">Cliquez sur « Lancer le Scan » pour auditer les tables de données.</div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: COMPRESSION DYNAMIQUE LZW */}
          {activeTab === 'compression' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              
              {/* Compression Ratio Stat Header */}
              <div className="p-5 rounded-2xl bg-sky-950/20 border border-sky-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 font-mono">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <FileArchive className="w-5 h-5 text-sky-400" />
                    <h3 className="text-sm font-bold uppercase text-sky-300">
                      Algorithme de Compression TZC1 (LZW)
                    </h3>
                  </div>
                  <p className="text-xs text-white/60 font-sans">
                    Compresse le dictionnaire JSON en flux de caractères encodés, idéal pour les exports légers.
                  </p>
                </div>

                <div className="flex items-center space-x-4 bg-black/60 px-4 py-2 rounded-xl border border-white/10">
                  <div>
                    <div className="text-[10px] text-white/40">JSON Brut</div>
                    <div className="text-xs font-bold text-white">{formatBytes(rawJsonSize)}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-sky-400" />
                  <div>
                    <div className="text-[10px] text-sky-300">Compressé</div>
                    <div className="text-xs font-bold text-sky-300">{formatBytes(compressedSize)}</div>
                  </div>
                  <div className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                    -{compressionRatio}%
                  </div>
                </div>
              </div>

              {/* Export Compressed String */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-white/80 uppercase">
                    Sauvegarde Active Compressée (Format TZC1) :
                  </span>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={handleCopyCompressed}
                      className="px-3 py-1 rounded-lg bg-white/10 hover:bg-sky-500/20 border border-white/10 hover:border-sky-400 text-xs font-mono text-sky-300 transition-all flex items-center space-x-1.5 cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copié !' : 'Copier Code'}</span>
                    </button>
                    <button
                      onClick={handleDownloadCompressedFile}
                      className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-mono text-sky-200 transition-all flex items-center space-x-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Télécharger .tzc</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  value={compressedExportStr}
                  rows={4}
                  className="w-full p-3 bg-black/80 border border-white/10 rounded-xl font-mono text-xs text-sky-300/80 focus:outline-none custom-scrollbar select-all"
                />
              </div>

              {/* Import & Decompress Section */}
              <div className="space-y-3 pt-4 border-t border-white/10">
                <span className="text-xs font-mono font-bold text-white/80 uppercase">
                  Importer et Décompresser une Sauvegarde :
                </span>
                <textarea
                  value={importInputStr}
                  onChange={(e) => setImportInputStr(e.target.value)}
                  placeholder="Collez ici votre chaîne compressée (ex: TZC1:...) ou un objet JSON..."
                  rows={3}
                  className="w-full p-3 bg-black/80 border border-white/10 focus:border-cyan-400 rounded-xl font-mono text-xs text-white focus:outline-none custom-scrollbar"
                />
                
                {importStatus && (
                  <div className={`p-3 rounded-xl text-xs font-mono ${
                    importStatus.type === 'success' ? 'bg-emerald-950/40 border border-emerald-500 text-emerald-300' : 'bg-red-950/40 border border-red-500 text-red-300'
                  }`}>
                    {importStatus.message}
                  </div>
                )}

                <button
                  onClick={handleApplyDecompressedImport}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-black font-mono font-bold text-xs uppercase tracking-wider flex items-center space-x-2 transition-all cursor-pointer shadow-[0_0_20px_rgba(56,189,248,0.3)]"
                >
                  <Upload className="w-4 h-4" />
                  <span>Décompresser & Restaurer la Sauvegarde</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: INSPECTEUR DE STOCKAGE LOCAL */}
          {activeTab === 'inspector' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold font-mono uppercase text-purple-300">
                    Tables et Clés de Stockage ({storageData?.itemCount || 0})
                  </h3>
                  <p className="text-xs text-white/50">
                    Vue détaillée de l'occupation mémoire dans votre navigateur
                  </p>
                </div>
                <button
                  onClick={refreshStorage}
                  className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-xs font-mono text-white/80 transition-all flex items-center space-x-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualiser</span>
                </button>
              </div>

              <div className="border border-white/10 rounded-2xl overflow-hidden bg-black/60">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="bg-white/5 border-b border-white/10 text-white/60 uppercase text-[10px]">
                    <tr>
                      <th className="p-3">Catégorie / Nom</th>
                      <th className="p-3">Clé Système</th>
                      <th className="p-3">Taille</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {storageData?.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-white/5 transition-colors">
                        <td className="p-3">
                          <div className="font-bold text-white flex items-center space-x-2">
                            <span className={`w-2 h-2 rounded-full ${
                              item.category === 'save' ? 'bg-cyan-400' :
                              item.category === 'accounts' ? 'bg-purple-400' :
                              item.category === 'history' ? 'bg-emerald-400' : 'bg-slate-400'
                            }`} />
                            <span>{item.label}</span>
                          </div>
                          <div className="text-[10px] text-white/40">{item.description}</div>
                        </td>
                        <td className="p-3 text-white/60 text-[11px] truncate max-w-[160px]">
                          {item.key}
                        </td>
                        <td className="p-3 text-cyan-300 font-bold">
                          {item.sizeFormatted}
                        </td>
                        <td className="p-3 text-right">
                          {item.isDeletable ? (
                            <button
                              onClick={() => handleDeleteStorageItem(item.key, item.label)}
                              className="p-1.5 rounded-lg bg-red-500/10 border border-red-500/30 hover:bg-red-500/30 text-red-300 transition-all cursor-pointer"
                              title="Purger cette clé"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span className="text-[10px] text-white/30 px-2 py-0.5 rounded bg-white/5">
                              Protégé
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 5: PARAMÈTRES D'OPTIMISATION CONTINUE */}
          {activeTab === 'settings' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div className="p-5 rounded-2xl bg-amber-950/20 border border-amber-500/30 space-y-1">
                <div className="flex items-center space-x-2">
                  <Settings className="w-5 h-5 text-amber-400" />
                  <h3 className="text-sm font-bold font-mono uppercase text-amber-300">
                    Paramètres d'Optimisation Continue en Arrière-Plan
                  </h3>
                </div>
                <p className="text-xs text-white/60 font-sans">
                  Ces options s'exécutent automatiquement à chaque sauvegarde pour maintenir un jeu toujours ultra-réactif.
                </p>
              </div>

              <div className="space-y-3 font-mono text-xs">
                {[
                  {
                    key: 'autoPruneOnSave',
                    title: 'Élagage Automatique lors des Sauvegardes',
                    desc: 'Supprime automatiquement les champs éphémères (coordonnées souris, physique debug) avant écriture sur le disque.',
                  },
                  {
                    key: 'autoDefragOnLoad',
                    title: 'Défragmentation & Calibration au Démarrage',
                    desc: 'Vérifie et calibre automatiquement l\'intégrité des batteries et composants au lancement du jeu.',
                  },
                  {
                    key: 'cleanTransientOnExit',
                    title: 'Nettoyage des Fichiers Temporaires à la Fermeture',
                    desc: 'Purge les tampons audio et météo en mémoire morte pour libérer le quota Web storage.',
                  },
                ].map((opt) => {
                  const isEnabled = optimizerSettings[opt.key as keyof OptimizerSettings];
                  return (
                    <div
                      key={opt.key}
                      onClick={() => handleToggleSetting(opt.key as any)}
                      className={`p-4 rounded-2xl border transition-all flex items-center justify-between cursor-pointer ${
                        isEnabled
                          ? 'bg-cyan-950/30 border-cyan-500/40 text-cyan-200'
                          : 'bg-black/40 border-white/10 text-white/50 hover:border-white/20'
                      }`}
                    >
                      <div className="space-y-1 max-w-lg">
                        <div className="font-bold text-sm text-white">{opt.title}</div>
                        <div className="text-[11px] text-white/50 font-sans">{opt.desc}</div>
                      </div>

                      <div className={`w-12 h-6 rounded-full p-1 transition-colors ${
                        isEnabled ? 'bg-cyan-500' : 'bg-slate-800'
                      }`}>
                        <div className={`w-4 h-4 rounded-full bg-black transition-transform ${
                          isEnabled ? 'translate-x-6' : 'translate-x-0'
                        }`} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Real-time Event Log Console */}
          <div className="p-4 rounded-2xl bg-black/80 border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono font-bold text-white/50 uppercase">
              <div className="flex items-center space-x-2">
                <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                <span>Console de Diagnostics en Direct</span>
              </div>
              <button
                onClick={() => setLogs([])}
                className="text-white/40 hover:text-white text-[10px] cursor-pointer"
              >
                Effacer logs
              </button>
            </div>

            <div className="bg-[#03060a] p-3 rounded-xl border border-white/5 max-h-32 overflow-y-auto custom-scrollbar font-mono text-[11px] space-y-1">
              {logs.length === 0 ? (
                <div className="text-white/30 italic">En attente d'opérations...</div>
              ) : (
                logs.map((l) => (
                  <div key={l.id} className="flex items-start space-x-2">
                    <span className="text-white/30 shrink-0">[{l.time}]</span>
                    <span className={
                      l.type === 'success' ? 'text-emerald-400' :
                      l.type === 'warn' ? 'text-amber-400' : 'text-cyan-300/90'
                    }>
                      {l.text}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Modal Bottom Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-black/60 flex items-center justify-between text-xs font-mono text-white/50">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>Moteur d'Optimisation Tenza Actif</span>
          </div>

          <button
            onClick={() => { audioEngine.playButton(); onClose(); }}
            className="px-5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold font-mono transition-all cursor-pointer"
          >
            Fermer
          </button>
        </div>

      </div>
    </div>
  );
};
