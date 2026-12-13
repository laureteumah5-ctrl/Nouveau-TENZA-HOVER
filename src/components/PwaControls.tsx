// The installed app's controls, shown only in the pause menu and on the start
// screen (never while riding): « Installer » (with the iPhone steps), the new
// version's « Redémarrer », « Rendre disponible hors ligne », plus the offline
// badge of the HUD and the install reminder.
import React, { useState } from 'react';
import { CloudDownload, Download, RefreshCw, Share, SquarePlus, WifiOff, X } from 'lucide-react';
import { t, type SupportedLanguage } from '../utils/i18n';
import { dismissInstalledNotice, promptInstall, snoozeInstall, useInstall } from '../pwa/install';
import { cacheAllMedia, swActive, useOnline, useSwUpdate } from '../pwa/registerSW';
import { offlineAssets } from '../pwa/offlineAssets';
import { swRelease } from '../version';

const stop = (e: React.SyntheticEvent) => e.stopPropagation();
const pill = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-colors';

/** The iPhone / iPad steps (Share › Add to Home Screen › Add), or the browser-menu hint. */
const InstallHelp: React.FC<{ lang: SupportedLanguage; way: 'ios' | 'menu'; onClose: () => void }> = ({ lang, way, onClose }) => (
  <div className="fixed inset-0 z-[100001] bg-black/80 flex items-center justify-center p-4" role="dialog" aria-modal="true"
    aria-label={t('pwa_install', lang)} onClick={(e) => { stop(e); onClose(); }} data-testid="pwa-install-help">
    <div className="w-full max-w-md rounded-2xl bg-slate-950 border border-cyan-400/40 p-5 text-white shadow-xl" onClick={stop}
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <h3 className="text-lg font-black">{way === 'ios' ? t('pwa_install_ios_title', lang) : t('pwa_install', lang)}</h3>
        <button onClick={onClose} className="p-1 rounded-full hover:bg-white/10" aria-label="OK"><X className="w-5 h-5" /></button>
      </div>
      {way === 'ios' ? (
        <ol className="space-y-3 text-sm text-white/85">
          <li className="flex gap-3"><Share className="w-5 h-5 shrink-0 text-cyan-300" />{t('pwa_install_ios_step1', lang)}</li>
          <li className="flex gap-3"><SquarePlus className="w-5 h-5 shrink-0 text-cyan-300" />{t('pwa_install_ios_step2', lang)}</li>
          <li className="flex gap-3"><Download className="w-5 h-5 shrink-0 text-cyan-300" />{t('pwa_install_ios_step3', lang)}</li>
        </ol>
      ) : (
        <p className="text-sm text-white/85">{t('pwa_install_menu', lang)}</p>
      )}
    </div>
  </div>
);

/** « Installer le jeu »: hidden once installed or where the game cannot be installed. */
export const InstallButton: React.FC<{ lang: SupportedLanguage; className?: string }> = ({ lang, className }) => {
  const { way, installed } = useInstall();
  const [help, setHelp] = useState<'ios' | 'menu' | null>(null);
  if (installed || way === 'none') return null;
  return (
    <>
      <button className={className ?? `${pill} bg-cyan-400 text-black hover:bg-cyan-300`} data-testid="pwa-install"
        onClick={(e) => { stop(e); if (way === 'prompt') void promptInstall(); else setHelp(way); }}>
        <Download className="w-4 h-4" />{t('pwa_install', lang)}
      </button>
      {help && <InstallHelp lang={lang} way={help} onClose={() => setHelp(null)} />}
    </>
  );
};

/** « Nouvelle version disponible (vX) — Redémarrer ». */
export const UpdateBanner: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const { waiting, version, restart } = useSwUpdate();
  if (!waiting) return null;
  return (
    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-xs font-semibold" onClick={stop} data-testid="pwa-update">
      <RefreshCw className="w-4 h-4" />
      {/* (the waiting version's own number and build day) */}
      <span>{(({ version: v, date }) => t(date ? 'pwa_update_ready_dated' : 'pwa_update_ready', lang, { version: v, date }))(swRelease(version, lang))}</span>
      <button className={`${pill} bg-emerald-400 text-black hover:bg-emerald-300`} onClick={restart}>{t('pwa_update_restart', lang)}</button>
    </div>
  );
};

/** « Rendre disponible hors ligne »: every model, texture, music and horn into the cache, with progress. */
export const OfflineDownload: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const online = useOnline();
  const [p, setP] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ failed: number } | null>(null);
  if (!swActive()) return null;
  const busy = p != null && result == null;
  const label = result
    ? (result.failed ? t('pwa_offline_failed', lang, { n: result.failed }) : t('pwa_offline_ready', lang))
    : busy ? t('pwa_offline_progress', lang, { done: p.done, total: p.total })
      : t('pwa_offline_download', lang);
  return (
    <button className={`${pill} bg-white/10 text-white hover:bg-white/20 disabled:opacity-60`} disabled={busy || !online || (result != null && !result.failed)}
      data-testid="pwa-offline-download"
      onClick={(e) => {
        stop(e);
        setResult(null);
        setP({ done: 0, total: 0 });
        cacheAllMedia(offlineAssets(), (done, total) => setP({ done, total }))
          .then((r) => setResult({ failed: r.failed }), () => setResult({ failed: 1 }));
      }}>
      <CloudDownload className="w-4 h-4" />{label}
    </button>
  );
};

/** The pause menu's / start screen's row (nothing when there is nothing to offer). */
export const PwaStrip: React.FC<{ lang: SupportedLanguage; offline?: boolean }> = ({ lang, offline = true }) => (
  <div className="flex flex-wrap items-center gap-2 empty:hidden" data-testid="pwa-strip">
    <UpdateBanner lang={lang} />
    <InstallButton lang={lang} />
    {offline && <OfflineDownload lang={lang} />}
  </div>
);

/** HUD: a small « Hors ligne » badge while the network is gone. */
export const OfflineBadge: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 border border-amber-400/50 text-amber-200 text-[10px] font-bold uppercase tracking-wide pointer-events-none"
      data-testid="pwa-offline-badge">
      <WifiOff className="w-3 h-3" />{t('pwa_offline', lang)}
    </div>
  );
};

/** In place of an online-only feature (multiplayer, account, gifts) when offline. */
export const OfflineUnavailable: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => (
  <div className="flex flex-col items-center justify-center gap-2 py-8 text-center text-white/80" data-testid="pwa-offline-unavailable">
    <WifiOff className="w-8 h-8 text-amber-300" />
    <p className="font-bold">{t('pwa_offline_unavailable', lang)}</p>
  </div>
);

/** The install reminder (after the second finished game) and the « installé » notice: menus only. */
export const InstallToast: React.FC<{ lang: SupportedLanguage }> = ({ lang }) => {
  const { toast, justInstalled, way } = useInstall();
  const [help, setHelp] = useState<'ios' | 'menu' | null>(null);
  if (justInstalled) {
    return (
      <div className="fixed left-1/2 -translate-x-1/2 z-[100000] px-4 py-2 rounded-full bg-emerald-500 text-black text-sm font-bold shadow-lg"
        style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }} onClick={dismissInstalledNotice} data-testid="pwa-installed">
        {t('pwa_installed', lang)}
      </div>
    );
  }
  if (!toast) return help ? <InstallHelp lang={lang} way={help} onClose={() => setHelp(null)} /> : null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 z-[100000] w-[min(92vw,28rem)] flex items-center gap-3 px-4 py-3 rounded-2xl bg-slate-950/95 border border-cyan-400/40 text-white shadow-xl"
      style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }} data-testid="pwa-install-toast" onClick={stop}>
      <p className="flex-1 text-xs text-white/85">{t('pwa_install_toast', lang)}</p>
      <button className={`${pill} bg-cyan-400 text-black`} onClick={() => {
        snoozeInstall();
        if (way === 'prompt') void promptInstall(); else if (way !== 'none') setHelp(way);
      }}>{t('pwa_install', lang)}</button>
      <button className={`${pill} bg-white/10`} onClick={() => snoozeInstall()}>{t('pwa_install_later', lang)}</button>
    </div>
  );
};
