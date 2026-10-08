// Autopilot sensors around the board (front, right, rear, left): each zone
// lights up with what is there and how close (green clear, amber near, red
// very close), a dot when it is someone on foot.
import React from 'react';
import { t } from '../../utils/i18n';
import { metres } from '../../utils/units';

interface Props {
  /** Gap (m) per zone, front / right / rear / left; -1 when clear. */
  gaps: number[];
  people: boolean[];
  /** Blind spots left / right: 0 clear, 1 a vehicle there, 2 the autopilot waits for it. */
  blind?: number[];
  lang: string;
}

const tone = (d: number) => (d < 0 ? '#10b98133' : d < 0.8 ? '#f43f5e' : d < 2.5 ? '#f97316' : '#fbbf24');

export const SensorRadar: React.FC<Props> = ({ gaps, people, blind = [0, 0], lang }) => {
  const [front, right, rear, left] = gaps;
  const label = (d: number) => (d < 0 ? '' : metres(d, d < 10 ? 1 : 0));
  const zones: { d: number; path: string; tx: number; ty: number; person: boolean }[] = [
    { d: front, path: 'M30 22 Q50 2 70 22 L62 30 Q50 20 38 30 Z', tx: 50, ty: 9, person: people[0] },
    { d: right, path: 'M72 34 Q86 50 72 66 L64 60 Q70 50 64 40 Z', tx: 86, ty: 52, person: people[1] },
    { d: rear, path: 'M30 78 Q50 98 70 78 L62 70 Q50 80 38 70 Z', tx: 50, ty: 97, person: people[2] },
    { d: left, path: 'M28 34 Q14 50 28 66 L36 60 Q30 50 36 40 Z', tx: 14, ty: 52, person: people[3] },
  ];
  return (
    <div className="flex items-center gap-2 mb-2" aria-label={t('ap_sensors', lang)} title={t('ap_sensors', lang)}>
      <svg viewBox="0 0 100 100" className="w-16 h-16 shrink-0">
        {zones.map((z, i) => (
          <path key={i} d={z.path} fill={tone(z.d)} stroke={z.d >= 0 ? '#fff' : 'none'} strokeOpacity={0.5} strokeWidth={0.8} />
        ))}
        <rect x={44} y={36} width={12} height={28} rx={5} fill="#22d3ee" />
        <rect x={46} y={38} width={8} height={5} rx={2} fill="#0e7490" />
        {zones.map((z, i) => z.person && <circle key={`p${i}`} cx={z.tx} cy={z.ty} r={3.4} fill="#fff" stroke="#f43f5e" strokeWidth={1.4} />)}
        {/* Blind spots: rear left / rear right, amber (a vehicle there), red (the autopilot waits for it) */}
        {[0, 1].map((k) => blind[k] > 0 && (
          <path key={`b${k}`} d={k === 0 ? 'M16 70 L28 64 L28 86 Z' : 'M84 70 L72 64 L72 86 Z'} fill={blind[k] === 2 ? '#f43f5e' : '#f59e0b'} stroke="#fff" strokeWidth={0.8}>
            {blind[k] === 2 && <animate attributeName="opacity" values="1;0.3;1" dur="0.6s" repeatCount="indefinite" />}
          </path>
        ))}
      </svg>
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px] font-mono text-white/60 flex-1">
        {(blind[0] > 0 || blind[1] > 0) && (
          <span className={`col-span-2 font-bold ${blind[0] === 2 || blind[1] === 2 ? 'text-rose-300' : 'text-amber-200'}`}>
            {t('ap_blind', lang)} {[blind[0] > 0 ? t('ap_sensor_left', lang) : '', blind[1] > 0 ? t('ap_sensor_right', lang) : ''].filter(Boolean).join(' + ')}
          </span>
        )}
        {(['front', 'right', 'rear', 'left'] as const).map((k, i) => (
          <span key={k} className={gaps[i] >= 0 && gaps[i] < 0.8 ? 'text-rose-300 font-bold' : gaps[i] >= 0 ? 'text-amber-200' : ''}>
            {t(`ap_sensor_${k}`, lang)} {gaps[i] >= 0 ? label(gaps[i]) : '—'}
          </span>
        ))}
      </div>
    </div>
  );
};
