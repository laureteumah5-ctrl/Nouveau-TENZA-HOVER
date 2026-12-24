// "What the AI sees": the cameras and the distance sensors of TENZA PILOT
// (ai/sensors), seen from above, our way up. The nearer, the larger: metres
// are squeezed towards the edge. A person is an amber disc, a vehicle a blue
// block; filled when it is one of those the model reads, hollow otherwise.
// Drawn 10 times a second at most, only while the panel is open; it lets the
// touches through (steering under it), its close button apart.
import React, { useEffect, useRef, useState } from 'react';
import { ScanEye, X } from 'lucide-react';
import { CAMERA_RANGE, CAMERAS, type SensorView } from '../../ai/sensors';
import { getEngine } from '../../systems/engineBridge';
import type { Telemetry } from '../../systems/telemetry';
import { t } from '../../utils/i18n';
import { metres } from '../../utils/units';

const SIZE = 184;
const EVERY_MS = 100;
const PERSON = '#fbbf24', VEHICLE = '#60a5fa', AI = '#34d399';
const RINGS = [10, 30, CAMERA_RANGE];

/** Metres → pixels from the middle. */
const far = (d: number) => (SIZE / 2 - 2) * Math.pow(Math.min(1, d / CAMERA_RANGE), 0.6);

function draw(g: CanvasRenderingContext2D, view: SensorView | null, driving: boolean) {
  const c = SIZE / 2, at = (a: number, d: number): [number, number] => [c + Math.sin(a) * far(d), c - Math.cos(a) * far(d)];
  g.clearRect(0, 0, SIZE, SIZE);
  // the four cameras' fields (brighter: somebody in it), and the distances
  CAMERAS.forEach((cam, i) => {
    const n = view?.cameras[i].seen.length ?? 0, a = cam.angle - Math.PI / 2;
    g.beginPath();
    g.moveTo(c, c);
    g.arc(c, c, far(cam.range), a - cam.fov / 2, a + cam.fov / 2);
    g.closePath();
    g.fillStyle = `rgba(148, 197, 255, ${!view ? 0.03 : n ? 0.13 : 0.06})`;
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    g.lineWidth = 1;
    g.stroke();
  });
  g.font = '600 8px system-ui, sans-serif';
  g.textAlign = 'center';
  for (const d of RINGS.slice(0, -1)) {
    g.beginPath();
    g.arc(c, c, far(d), 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    g.stroke();
  }
  // the distance sensors: free as far as they reach, or stopped by something fixed (a bar across)
  for (const r of view?.rays ?? []) {
    const [x, y] = at(r.sensor.angle, r.distance);
    g.beginPath();
    g.moveTo(c, c);
    g.lineTo(x, y);
    g.strokeStyle = r.hit ? 'rgba(255, 255, 255, 0.75)' : 'rgba(52, 211, 153, 0.4)';
    g.lineWidth = r.hit ? 1.2 : 1;
    g.stroke();
    if (!r.hit) continue;
    const ux = Math.cos(r.sensor.angle) * 4, uy = Math.sin(r.sensor.angle) * 4;
    g.beginPath();
    g.moveTo(x - ux, y - uy);
    g.lineTo(x + ux, y + uy);
    g.strokeStyle = '#fff';
    g.lineWidth = 2.5;
    g.stroke();
  }
  // people and vehicles, the nearest on top
  for (const m of (view?.cameras.flatMap((k) => k.seen) ?? []).sort((u, v) => v.distance - u.distance)) {
    const [x, y] = at(m.angle, m.distance), person = m.kind === 'person';
    g.save();
    g.translate(x, y);
    g.beginPath();
    if (person) g.arc(0, 0, 3.6, 0, Math.PI * 2);
    else {
      g.rotate(m.facing);
      g.rect(-3.4, -3.4 * Math.min(2.6, m.hl / m.hw), 6.8, 6.8 * Math.min(2.6, m.hl / m.hw));
    }
    if (m.read) {
      g.fillStyle = person ? PERSON : VEHICLE;
      g.fill();
    }
    g.strokeStyle = m.read ? '#0b0d10' : person ? PERSON : VEHICLE;
    g.lineWidth = m.read ? 1 : 1.3;
    g.globalAlpha = m.read ? 1 : 0.7;
    g.stroke();
    g.restore();
  }
  for (const d of RINGS.slice(0, -1)) {
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillText(metres(d), c - Math.SQRT1_2 * far(d), c + Math.SQRT1_2 * far(d) + 3);
  }
  // the board, its nose up
  g.beginPath();
  g.roundRect(c - 4, c - 9, 8, 18, 4);
  g.fillStyle = driving ? AI : '#e5e7eb';
  g.fill();
  g.strokeStyle = '#0b0d10';
  g.lineWidth = 1.2;
  g.stroke();
}

interface Told { working: boolean; people: number; vehicles: number; front: string; frontKind: 'person' | 'vehicle' | null; all: string }

export const PilotVision: React.FC<{ status: Telemetry['tenzaPilot']; lang: string; onClose: () => void; className?: string }> = ({ status, lang, onClose, className = '' }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [told, setTold] = useState<Told>({ working: false, people: 0, vehicles: 0, front: '', frontKind: null, all: '' });
  const driving = status === 'pilot';
  useEffect(() => {
    const el = canvas.current, g = el?.getContext('2d');
    if (!el || !g) return;
    const k = Math.min(2, window.devicePixelRatio || 1);
    el.width = el.height = Math.round(SIZE * k);
    g.setTransform(k, 0, 0, k, 0, 0);
    const tick = () => {
      if (document.hidden) return;
      const view = getEngine()?.pilotView() ?? null, seen = view?.cameras.flatMap((c) => c.seen) ?? [];
      draw(g, view, driving);
      const people = seen.filter((m) => m.kind === 'person').length;
      const next: Told = {
        working: view !== null, people, vehicles: seen.length - people, front: view?.front ? metres(view.front.gap) : '', frontKind: view?.front?.kind ?? null,
        all: view?.cameras.map((c) => `${t(c.sensor.name, lang)} : ${c.seen.length}`).join(' · ') ?? '',
      };
      // (the words are only written again when one of them changes)
      setTold((p) => ((Object.keys(next) as (keyof Told)[]).every((key) => p[key] === next[key]) ? p : next));
    };
    tick();
    const id = window.setInterval(tick, EVERY_MS);
    return () => window.clearInterval(id);
  }, [driving, lang]);
  return (
    <section data-testid="pilot-vision" aria-label={t('tp_view', lang)} className={`pointer-events-none text-[10px] ${className}`}>
      <div className="flex items-center gap-1.5 pl-1">
        <ScanEye className="w-3.5 h-3.5 shrink-0" style={{ color: driving ? AI : undefined }} />
        <span className="flex-1 min-w-0 leading-tight">
          <span className="block text-[11px] font-semibold text-white truncate">{t('tp_view', lang)}</span>
          <span className={`block text-[9px] truncate ${driving ? 'text-emerald-300' : 'text-white/45'}`}>{t(told.working ? `tp_${status}` : 'tp_view_idle', lang)}</span>
        </span>
        <button type="button" data-testid="pilot-vision-close" onClick={onClose} aria-label={t('tp_view_close', lang)} title={t('tp_view_close', lang)}
          className="touch-target pointer-events-auto w-10 h-10 -my-1 -mr-1 shrink-0 rounded-xl text-white/60 hover:text-white hover:bg-white/10 flex items-center justify-center">
          <X className="w-4 h-4" />
        </button>
      </div>
      <canvas ref={canvas} role="img" aria-label={told.all} className="block mx-auto my-1 w-[184px] h-[184px] short:w-[136px] short:h-[136px]" />
      <div className="px-1 flex items-center justify-between gap-2 tabular-nums" data-testid="pilot-vision-front">
        <span className="text-white/60">{t(told.frontKind ? 'tp_view_front' : 'tp_view_clear', lang)}</span>
        {told.frontKind && <span className="text-[12px] font-semibold text-white">{told.front} <span className="text-[10px] font-normal text-white/60">({t(`tp_view_${told.frontKind}`, lang)})</span></span>}
      </div>
      <div className="px-1 mt-0.5 flex items-center justify-between gap-2 text-white/60 tabular-nums">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: PERSON }} />{t('tp_view_people', lang)} {told.people}</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2.5" style={{ background: VEHICLE }} />{t('tp_view_vehicles', lang)} {told.vehicles}</span>
      </div>
    </section>
  );
};
