// Pause › Settings › Button hover: the colour a button's background takes
// under the cursor (dark blue, light blue or golden yellow), applied to every
// button of the game through `data-hover` on <html> (index.css).
import React from 'react';
import { MousePointer2 } from 'lucide-react';
import type { GameSettings, HoverColor } from '../types';
import { t, type SupportedLanguage } from '../utils/i18n';

export const HOVER_COLORS: { id: HoverColor; swatch: string }[] = [
  { id: 'dark', swatch: '#1e3a8a' },
  { id: 'light', swatch: '#38bdf8' },
  { id: 'gold', swatch: '#e0b23a' },
];

/** The hover colour in use (dark blue unless chosen otherwise). */
export const hoverColorOf = (s?: GameSettings): HoverColor => (s?.hoverColor === 'light' || s?.hoverColor === 'gold' ? s.hoverColor : 'dark');

export const HoverColorSettings: React.FC<{
  lang: SupportedLanguage;
  settings: GameSettings;
  setSetting: <K extends keyof GameSettings>(k: K, v: GameSettings[K]) => void;
}> = ({ lang, settings, setSetting }) => {
  const current = hoverColorOf(settings);
  return (
    <section className="sp-inset p-3 space-y-2">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 flex items-center gap-1.5"><MousePointer2 className="w-4 h-4" />{t('hover_color', lang)}</h3>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('hover_color', lang)}>
        {HOVER_COLORS.map((c) => (
          <button key={c.id} onClick={() => setSetting('hoverColor', c.id)} role="radio" aria-checked={current === c.id} data-hover-try={c.id}
            className={`sp-btn p-2 flex items-center gap-2 ${current === c.id ? 'sp-primary' : ''}`}>
            <span className="w-5 h-5 rounded-full border-2 border-white/60 shrink-0" style={{ background: c.swatch }} />
            <span className="sp-screen text-xs text-left">{t(`hover_${c.id}`, lang)}</span>
          </button>
        ))}
      </div>
      <p className="text-[10px] sp-engraved opacity-80">{t('hover_note', lang)}</p>
    </section>
  );
};
