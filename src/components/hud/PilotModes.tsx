// Who drives with the autopilot on: the usual autopilot, the AI (TENZA PILOT),
// or "Auto", by the length of the trip. In the HUD's autopilot panel and in the TENZA app.
import { BrainCircuit, Lock } from 'lucide-react';
import React from 'react';
import { hasTenzaPilot } from '../../game/engine/PilotRide';
import { telemetryStore, useTelemetry, type Telemetry } from '../../systems/telemetry';
import { PILOT_MODES, pilotMode, setPilotMode } from '../../systems/tenzaPilot';
import type { GameState } from '../../types';
import { t, type SupportedLanguage } from '../../utils/i18n';
import { fmtDist } from '../../utils/units';

interface Props { gs: GameState; setGs: (fn: (s: GameState) => GameState) => void; lang: SupportedLanguage; /** bigger, for the phone's app */ app?: boolean }

/** "Auto" mode, in one line: this trip and who drives it. */
const tripText = (tel: Pick<Telemetry, 'pilotTrip' | 'pilotTripKm' | 'tenzaPilot'>, lang: SupportedLanguage) =>
  t(tel.pilotTrip && tel.tenzaPilot !== 'none' ? `tp_trip_${tel.pilotTrip}` : 'tp_auto_desc', lang, { dist: fmtDist(tel.pilotTripKm) });

export const PilotModes: React.FC<Props> = ({ gs, setGs, lang, app }) => {
  const tel = useTelemetry();
  const has = hasTenzaPilot(gs), mode = pilotMode(gs);
  return (
    <div data-testid={app ? 'tz-tenza-pilot' : 'ap-tenza-pilot'} data-mode={mode} role="group" aria-label={`${t('tp_name', lang)} · ${t('tp_mode', lang)}`} className={app ? 'px-3 py-2.5' : 'mb-2'}>
      <div className={`flex flex-wrap items-center justify-between gap-1 mb-1.5 ${app ? 'text-[13px] font-semibold text-white' : 'text-[10px] font-semibold text-white/80'}`}>
        <span className="flex items-center gap-1">{has ? <BrainCircuit className="w-3 h-3" /> : <Lock className="w-3 h-3" />}{t('tp_name', lang)}</span>
        <span className={`text-[10px] ${has && tel.tenzaPilot === 'pilot' ? 'text-emerald-300' : 'text-white/45'}`}>{has ? (mode === 'usual' ? '' : t(`tp_${tel.tenzaPilot}`, lang)) : t('tp_locked', lang)}</span>
      </div>
      {/* (the phone held sideways is narrow: one under the other) */}
      <div className={`grid gap-1 ${app ? 'grid-cols-[repeat(auto-fit,minmax(5rem,1fr))]' : 'grid-cols-3'}`}>
        {PILOT_MODES.map((m) => (
          <button key={m} data-testid={`${app ? 'tz' : 'ap'}-pilot-${m}`} aria-pressed={mode === m} data-on={mode === m} onClick={() => setGs((s) => setPilotMode(s, m))}
            className={`hud-opt ${app ? 'min-h-10 !text-[12px]' : 'py-1.5 coarse:min-h-10'}`}>
            {t(`tp_mode_${m}`, lang)}
          </button>
        ))}
      </div>
      {mode === 'auto' && <div data-testid={app ? 'tz-pilot-trip' : 'ap-pilot-trip'} className={`mt-1 leading-snug text-white/55 ${app ? 'text-[11px]' : 'text-[10px]'}`}>{tripText(tel, lang)}</div>}
    </div>
  );
};
