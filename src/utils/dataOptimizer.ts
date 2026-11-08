import { GameState } from '../types';
import { fmtMoney } from './units';

export interface StorageItemBreakdown {
  key: string;
  label: string;
  sizeBytes: number;
  sizeFormatted: string;
  itemCount: number;
  description: string;
  category: 'save' | 'accounts' | 'history' | 'cache' | 'system';
  isDeletable?: boolean;
}

export interface StorageAnalysisResult {
  totalUsedBytes: number;
  totalFormatted: string;
  estimatedQuotaBytes: number;
  quotaFormatted: string;
  usagePercentage: number;
  itemCount: number;
  items: StorageItemBreakdown[];
  fragmentationScore: number; // 0 to 100%
  healthStatus: 'optimal' | 'good' | 'fragmented' | 'heavy';
  redundantFieldsCount: number;
  corruptedKeysCount: number;
}

export interface OptimizationReport {
  timestamp: number;
  initialSizeBytes: number;
  optimizedSizeBytes: number;
  bytesSaved: number;
  percentSaved: number;
  prunedFields: string[];
  repairedIssues: string[];
  zombieKeysRemoved: number;
  executionTimeMs: number;
}

export interface IntegrityCheckResult {
  timestamp: number;
  checksTotal: number;
  checksPassed: number;
  anomaliesFound: number;
  anomaliesFixed: number;
  issuesList: Array<{
    target: string;
    severity: 'low' | 'medium' | 'high';
    description: string;
    actionTaken: string;
  }>;
}

export interface OptimizerSettings {
  autoPruneOnSave: boolean;
  compressionEnabled: boolean;
  autoDefragOnLoad: boolean;
  maxHistoryEntries: number;
  cleanTransientOnExit: boolean;
}

const DEFAULT_SETTINGS: OptimizerSettings = {
  autoPruneOnSave: true,
  compressionEnabled: false,
  autoDefragOnLoad: true,
  maxHistoryEntries: 30,
  cleanTransientOnExit: true,
};

const OPTIMIZER_CONFIG_KEY = 'TENZA_DATA_OPTIMIZER_CONFIG';

/**
 * Format bytes to readable string (B, KB, MB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

/**
 * Load Optimizer Settings from localStorage
 */
export function getOptimizerSettings(): OptimizerSettings {
  try {
    const raw = localStorage.getItem(OPTIMIZER_CONFIG_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/**
 * Save Optimizer Settings to localStorage
 */
export function saveOptimizerSettings(settings: Partial<OptimizerSettings>): void {
  try {
    const current = getOptimizerSettings();
    const updated = { ...current, ...settings };
    localStorage.setItem(OPTIMIZER_CONFIG_KEY, JSON.stringify(updated));
  } catch {
    // Storage quota or private mode
  }
}

/**
 * Lightweight LZW compression algorithm for JSON strings
 */
export function compressString(str: string): string {
  if (!str) return '';
  const dict: Record<string, number> = {};
  const data = (str + '').split('');
  const out: number[] = [];
  let currChar: string;
  let phrase = data[0];
  let code = 256;

  for (let i = 1; i < data.length; i++) {
    currChar = data[i];
    if (dict[phrase + currChar] != null) {
      phrase += currChar;
    } else {
      out.push(phrase.length > 1 ? dict[phrase] : phrase.charCodeAt(0));
      dict[phrase + currChar] = code;
      code++;
      phrase = currChar;
    }
  }
  out.push(phrase.length > 1 ? dict[phrase] : phrase.charCodeAt(0));

  // Convert number codes to Unicode UTF-16 string
  let compressed = '';
  for (let i = 0; i < out.length; i++) {
    compressed += String.fromCharCode(out[i]);
  }
  return 'TZC1:' + btoa(unescape(encodeURIComponent(compressed)));
}

/**
 * Lightweight LZW decompression algorithm
 */
export function decompressString(compressedStr: string): string {
  if (!compressedStr) return '';
  if (!compressedStr.startsWith('TZC1:')) {
    return compressedStr; // Not compressed with TZC1
  }

  try {
    const raw = decodeURIComponent(escape(atob(compressedStr.slice(5))));
    const dict: Record<number, string> = {};
    const data = (raw + '').split('');
    let currChar = data[0];
    let oldPhrase = currChar;
    const out = [currChar];
    let code = 256;
    let phrase: string;

    for (let i = 1; i < data.length; i++) {
      const currCode = data[i].charCodeAt(0);
      if (currCode < 256) {
        phrase = data[i];
      } else {
        phrase = dict[currCode] ? dict[currCode] : oldPhrase + currChar;
      }
      out.push(phrase);
      currChar = phrase.charAt(0);
      dict[code] = oldPhrase + currChar;
      code++;
      oldPhrase = phrase;
    }
    return out.join('');
  } catch {
    return compressedStr;
  }
}

/**
 * Analyze localStorage Footprint & Data Quality
 */
export function analyzeStorageUsage(currentUser?: string | null): StorageAnalysisResult {
  const items: StorageItemBreakdown[] = [];
  let totalBytes = 0;
  let redundantFieldsCount = 0;
  let corruptedKeysCount = 0;
  const estimatedQuotaBytes = 5 * 1024 * 1024; // 5 MB standard web storage limit

  const currentSaveKey = currentUser ? `TENZA_HOVER_SAVE_V1_${currentUser.toUpperCase()}` : 'TENZA_HOVER_SAVE_V1_GUEST';

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;

    const rawVal = localStorage.getItem(key) || '';
    const itemBytes = new Blob([key + rawVal]).size;
    totalBytes += itemBytes;

    let category: StorageItemBreakdown['category'] = 'cache';
    let label = key;
    let description = 'Données en cache local';
    let count = 1;
    let isDeletable = true;

    if (key === currentSaveKey) {
      category = 'save';
      label = `Sauvegarde Active (${currentUser || 'Invité'})`;
      description = 'Progression, argent, hoverboards, pièces et améliorations du pilote actuel';
      isDeletable = false;
      try {
        const parsed = JSON.parse(rawVal);
        // Estimate redundant keys in current save
        const transientKeys = ['mouseState', 'footPressure', 'physicsDebug', 'isTeleporting', 'autopilotStatusMsg', 'subscriptionNoticeToast'];
        transientKeys.forEach((tk) => {
          if (parsed && tk in parsed) redundantFieldsCount++;
        });
        count = Object.keys(parsed || {}).length;
      } catch {
        corruptedKeysCount++;
      }
    } else if (key.startsWith('TENZA_HOVER_SAVE_V1_')) {
      category = 'save';
      const user = key.replace('TENZA_HOVER_SAVE_V1_', '');
      label = `Sauvegarde Compte (${user})`;
      description = 'Sauvegarde locale archivée d\'un autre compte joueur';
    } else if (key === 'TENZA_ACCOUNTS_DB') {
      category = 'accounts';
      label = 'Base des Comptes Pilotes';
      description = 'Identifiants, dates d\'inscription et profils de sécurité';
      isDeletable = false;
      try {
        const parsed = JSON.parse(rawVal);
        count = Object.keys(parsed || {}).length;
      } catch {
        corruptedKeysCount++;
      }
    } else if (key === 'TENZA_SUBSCRIPTION_DEBIT_HISTORY') {
      category = 'history';
      label = 'Historique des Débits d\'Assurance';
      description = 'Reçus bancaires, cotisations d\'assurance et contrats souscrits';
      try {
        const parsed = JSON.parse(rawVal);
        count = Array.isArray(parsed) ? parsed.length : 1;
        if (count > 50) redundantFieldsCount += count - 30;
      } catch {
        corruptedKeysCount++;
      }
    } else if (key === 'TENZA_CURRENT_USER') {
      category = 'system';
      label = 'Session Active (Auth)';
      description = 'Jeton de session du compte connecté';
      isDeletable = false;
    } else if (key === OPTIMIZER_CONFIG_KEY) {
      category = 'system';
      label = 'Configuration Optimiseur';
      description = 'Préférences d\'optimisation de données et de compression';
    } else if (key === 'TENZA_LANGUAGE') {
      category = 'system';
      label = 'Préférences Linguistiques';
      description = 'Langue active de l\'interface';
    }

    items.push({
      key,
      label,
      sizeBytes: itemBytes,
      sizeFormatted: formatBytes(itemBytes),
      itemCount: count,
      description,
      category,
      isDeletable,
    });
  }

  // Sort items by size descending
  items.sort((a, b) => b.sizeBytes - a.sizeBytes);

  const usagePercentage = Math.min(100, (totalBytes / estimatedQuotaBytes) * 100);

  // Calculate fragmentation & health
  const fragmentationScore = Math.min(100, Math.round((redundantFieldsCount * 8) + (corruptedKeysCount * 25) + (items.length > 15 ? 20 : 0)));
  let healthStatus: StorageAnalysisResult['healthStatus'] = 'optimal';
  if (corruptedKeysCount > 0 || fragmentationScore > 60) {
    healthStatus = 'critical' as any;
  } else if (fragmentationScore > 35 || usagePercentage > 50) {
    healthStatus = 'fragmented';
  } else if (fragmentationScore > 15) {
    healthStatus = 'good';
  }

  return {
    totalUsedBytes: totalBytes,
    totalFormatted: formatBytes(totalBytes),
    estimatedQuotaBytes,
    quotaFormatted: formatBytes(estimatedQuotaBytes),
    usagePercentage: parseFloat(usagePercentage.toFixed(2)),
    itemCount: items.length,
    items,
    fragmentationScore,
    healthStatus,
    redundantFieldsCount,
    corruptedKeysCount,
  };
}

/**
 * Deep Data Optimization & Defragmentation Routine
 */
export function optimizeAndDefragmentData(
  currentGameState: GameState,
  currentUser?: string | null
): {
  report: OptimizationReport;
  cleanedGameState: GameState;
} {
  const startTime = performance.now();
  const rawInitial = JSON.stringify(currentGameState);
  const initialSizeBytes = new Blob([rawInitial]).size;

  const prunedFields: string[] = [];
  const repairedIssues: string[] = [];
  let zombieKeysRemoved = 0;

  // 1. Clone state
  const cleaned: GameState = JSON.parse(rawInitial);

  // 2. Remove Transient / Session-only / High-frequency noise fields
  const transientFields: Array<keyof GameState> = [
    'mouseState',
    'footPressure',
    'physicsDebug',
    'isTeleporting',
    'autopilotStatusMsg',
    'subscriptionNoticeToast',
    'isFreeCam',
    'freeCamSpeed',
    'testDrive',
    'testDriveCooldowns',
  ];

  transientFields.forEach((field) => {
    if (cleaned[field] !== undefined) {
      delete (cleaned as any)[field];
      prunedFields.push(`Champ éphémère purgé: ${String(field)}`);
    }
  });

  // 3. Deduplicate and clean Arrays
  if (Array.isArray(cleaned.claimedChallengeIds)) {
    const originalLen = cleaned.claimedChallengeIds.length;
    cleaned.claimedChallengeIds = Array.from(new Set(cleaned.claimedChallengeIds));
    if (cleaned.claimedChallengeIds.length < originalLen) {
      prunedFields.push(`Doublons défis éliminés: ${originalLen - cleaned.claimedChallengeIds.length}`);
    }
  }

  if (Array.isArray(cleaned.equippedAccessoryIds)) {
    cleaned.equippedAccessoryIds = Array.from(new Set(cleaned.equippedAccessoryIds));
  }

  if (Array.isArray(cleaned.unlockedCustomizations)) {
    cleaned.unlockedCustomizations = Array.from(new Set(cleaned.unlockedCustomizations));
  }

  // 4. Validate & Clamp Numeric Stats (Prevent NaN / Infinite / Out-of-bounds)
  if (isNaN(cleaned.money) || cleaned.money < 0) {
    cleaned.money = Math.max(0, isNaN(cleaned.money) ? 1000 : cleaned.money);
    repairedIssues.push('Montant de crédits normalisé');
  }

  if (isNaN(cleaned.totalOdometerKm) || cleaned.totalOdometerKm < 0) {
    cleaned.totalOdometerKm = Math.max(0, isNaN(cleaned.totalOdometerKm) ? 0 : cleaned.totalOdometerKm);
    repairedIssues.push('Odomètre total réparé');
  }

  if (cleaned.boardHealth !== undefined) {
    if (isNaN(cleaned.boardHealth) || cleaned.boardHealth < 0 || cleaned.boardHealth > 100) {
      cleaned.boardHealth = Math.min(100, Math.max(0, isNaN(cleaned.boardHealth) ? 100 : cleaned.boardHealth));
      repairedIssues.push('Santé de l\'hoverboard bornée à 0-100%');
    }
  }

  // 5. Clean Parts Condition
  if (cleaned.partsCondition) {
    const parts = cleaned.partsCondition;
    ['thruster', 'levitation', 'coupling'].forEach((part) => {
      const val = (parts as any)[part];
      if (isNaN(val) || val < 0 || val > 100) {
        (parts as any)[part] = Math.min(100, Math.max(0, isNaN(val) ? 100 : val));
        repairedIssues.push(`État pièce [${part}] réparé et calibré`);
      }
    });
  }

  // 6. Prune Bloated Subscriptions History (> 30 entries)
  try {
    const rawHist = localStorage.getItem('TENZA_SUBSCRIPTION_DEBIT_HISTORY');
    if (rawHist) {
      const hist = JSON.parse(rawHist);
      if (Array.isArray(hist) && hist.length > 30) {
        const trimmed = hist.slice(-30);
        localStorage.setItem('TENZA_SUBSCRIPTION_DEBIT_HISTORY', JSON.stringify(trimmed));
        prunedFields.push(`Historique de débits élagué (${hist.length} -> 30 entrées)`);
      }
    }
  } catch {
    // Ignore
  }

  // 7. Clean Zombie/Stray Keys in LocalStorage
  const knownPrefixes = ['TENZA_HOVER_SAVE_V1_', 'TENZA_ACCOUNTS_DB', 'TENZA_CURRENT_USER', 'TENZA_LANGUAGE', 'TENZA_SUBSCRIPTION_DEBIT_HISTORY', OPTIMIZER_CONFIG_KEY];
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i);
    if (key && !knownPrefixes.some((p) => key.startsWith(p)) && (key.startsWith('undefined') || key.startsWith('null') || key.startsWith('tmp_') || key.includes('NaN'))) {
      localStorage.removeItem(key);
      zombieKeysRemoved++;
      prunedFields.push(`Clé orpheline supprimée: ${key}`);
    }
  }

  // 8. Re-serialize and calculate compression / savings
  const rawOptimized = JSON.stringify(cleaned);
  const optimizedSizeBytes = new Blob([rawOptimized]).size;
  const bytesSaved = Math.max(0, initialSizeBytes - optimizedSizeBytes);
  const percentSaved = initialSizeBytes > 0 ? Math.round((bytesSaved / initialSizeBytes) * 100) : 0;
  const executionTimeMs = parseFloat((performance.now() - startTime).toFixed(2));

  // 9. Persist optimized save back to LocalStorage
  const saveKey = currentUser ? `TENZA_HOVER_SAVE_V1_${currentUser.toUpperCase()}` : 'TENZA_HOVER_SAVE_V1_GUEST';
  try {
    localStorage.setItem(saveKey, rawOptimized);
  } catch {
    // Quota handled
  }

  return {
    report: {
      timestamp: Date.now(),
      initialSizeBytes,
      optimizedSizeBytes,
      bytesSaved,
      percentSaved,
      prunedFields,
      repairedIssues,
      zombieKeysRemoved,
      executionTimeMs,
    },
    cleanedGameState: cleaned,
  };
}

/**
 * 4D Deep Integrity Scanner & Auto-Repair Routine
 */
export function deepScanAndRepairState(gameState: GameState): {
  result: IntegrityCheckResult;
  repairedGameState: GameState;
} {
  const issuesList: IntegrityCheckResult['issuesList'] = [];
  let checksTotal = 0;
  let checksPassed = 0;
  let anomaliesFound = 0;
  let anomaliesFixed = 0;

  const repaired: GameState = JSON.parse(JSON.stringify(gameState));

  // Check 1: Financial Balance
  checksTotal++;
  if (typeof repaired.money !== 'number' || isNaN(repaired.money) || repaired.money < 0) {
    anomaliesFound++;
    const oldVal = repaired.money;
    repaired.money = isNaN(oldVal) ? 1000 : Math.max(0, oldVal);
    anomaliesFixed++;
    issuesList.push({
      target: 'Finance / Crédits',
      severity: 'high',
      description: `Valeur monétaire invalide détectée: ${oldVal}`,
      actionTaken: `Réinitialisé à ${fmtMoney(repaired.money)} crédits sécurisés`,
    });
  } else {
    checksPassed++;
  }

  // Check 2: Total Odometer
  checksTotal++;
  if (typeof repaired.totalOdometerKm !== 'number' || isNaN(repaired.totalOdometerKm) || repaired.totalOdometerKm < 0) {
    anomaliesFound++;
    repaired.totalOdometerKm = 0;
    anomaliesFixed++;
    issuesList.push({
      target: 'Télémétrie / Odomètre',
      severity: 'medium',
      description: 'Donnée kilométrique corrompue ou NaN',
      actionTaken: 'Compteur kilométrique réinitialisé à 0.0 KM',
    });
  } else {
    checksPassed++;
  }

  // Check 3: Current Battery & Max Autonomy Range
  checksTotal++;
  if (typeof repaired.currentBatteryKm !== 'number' || isNaN(repaired.currentBatteryKm) || repaired.currentBatteryKm < 0) {
    anomaliesFound++;
    repaired.currentBatteryKm = 25.0;
    anomaliesFixed++;
    issuesList.push({
      target: 'Batterie / Autonomie',
      severity: 'high',
      description: 'Niveau d\'énergie de batterie invalide',
      actionTaken: 'Batterie rechargée par défaut à 25.0 KM',
    });
  } else {
    checksPassed++;
  }

  // Check 4: Hoverboard Condition & Parts
  checksTotal++;
  if (!repaired.partsCondition || typeof repaired.partsCondition !== 'object') {
    anomaliesFound++;
    repaired.partsCondition = { thruster: 100, levitation: 100, coupling: 100 };
    anomaliesFixed++;
    issuesList.push({
      target: 'Pièces Mécaniques',
      severity: 'medium',
      description: 'Structure des pièces d\'usure manquante',
      actionTaken: 'Injecteurs, patins et couplage restaurés à 100%',
    });
  } else {
    let partFixed = false;
    (['thruster', 'levitation', 'coupling'] as const).forEach((p) => {
      const v = repaired.partsCondition![p];
      if (typeof v !== 'number' || isNaN(v) || v < 0 || v > 100) {
        repaired.partsCondition![p] = 100;
        partFixed = true;
      }
    });
    if (partFixed) {
      anomaliesFound++;
      anomaliesFixed++;
      issuesList.push({
        target: 'Pièces Mécaniques',
        severity: 'low',
        description: 'Pourcentage d\'usure hors bornes',
        actionTaken: 'Calibré à 100% de santé',
      });
    } else {
      checksPassed++;
    }
  }

  // Check 5: Equipped Hoverboard ID
  checksTotal++;
  if (!repaired.equippedHoverboardId || typeof repaired.equippedHoverboardId !== 'number') {
    anomaliesFound++;
    repaired.equippedHoverboardId = 1;
    anomaliesFixed++;
    issuesList.push({
      target: 'Garage / Hoverboard Équipé',
      severity: 'high',
      description: 'Identifiant du modèle équipé manquant',
      actionTaken: 'Équipé le modèle Standard Apex Pulse V1 (ID: 1)',
    });
  } else {
    checksPassed++;
  }

  // Check 6: Unlocked Hoverboards
  checksTotal++;
  if (!Array.isArray(repaired.ownedHoverboardIds) || repaired.ownedHoverboardIds.length === 0) {
    anomaliesFound++;
    repaired.ownedHoverboardIds = [1];
    anomaliesFixed++;
    issuesList.push({
      target: 'Garage / Modèles Débloqués',
      severity: 'medium',
      description: 'Liste de véhicules débloqués vide ou absente',
      actionTaken: 'Débloqué l\'hoverboard de base #1',
    });
  } else {
    checksPassed++;
  }

  // Check 7: Subscriptions Dates
  checksTotal++;
  if (repaired.subscriptionTier && typeof repaired.subscriptionNextPaymentTimeMin !== 'number') {
    anomaliesFound++;
    repaired.subscriptionNextPaymentTimeMin = (repaired.subscriptionPlayTimeMinutes || 0) + 120;
    anomaliesFixed++;
    issuesList.push({
      target: 'Assurance / Échéancier',
      severity: 'low',
      description: 'Prochaine date de prélèvement d\'assurance non initialisée',
      actionTaken: 'Cycle recalé à 120 minutes de jeu',
    });
  } else {
    checksPassed++;
  }

  // Check 8: Time of Day
  checksTotal++;
  if (typeof repaired.timeOfDay !== 'number' || isNaN(repaired.timeOfDay) || repaired.timeOfDay < 0 || repaired.timeOfDay > 24) {
    anomaliesFound++;
    repaired.timeOfDay = 8.0;
    anomaliesFixed++;
    issuesList.push({
      target: 'Environnement / Horloge',
      severity: 'low',
      description: 'Heure de la journée corrompue',
      actionTaken: 'Réinitialisé à 08:00 (Matin)',
    });
  } else {
    checksPassed++;
  }

  return {
    result: {
      timestamp: Date.now(),
      checksTotal,
      checksPassed,
      anomaliesFound,
      anomaliesFixed,
      issuesList,
    },
    repairedGameState: repaired,
  };
}

/**
 * Purge non-essential caches (Audio markers, temp keys)
 */
export function purgeSystemCaches(): { keysRemoved: number; bytesFreed: number } {
  let keysRemoved = 0;
  let bytesFreed = 0;

  const removableKeys = [
    'TENZA_TMP_AUDIO_CACHE',
    'TENZA_WEATHER_SIM_CACHE',
    'TENZA_PHYSICS_FRAME_DUMP',
    'TENZA_ODOMETER_BUFFER',
  ];

  removableKeys.forEach((k) => {
    const val = localStorage.getItem(k);
    if (val) {
      bytesFreed += new Blob([k + val]).size;
      localStorage.removeItem(k);
      keysRemoved++;
    }
  });

  return { keysRemoved, bytesFreed };
}
