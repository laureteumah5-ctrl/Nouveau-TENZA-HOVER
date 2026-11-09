// Small building blocks shared by the apps drawn in the phone: a screen with
// its header, sections, rows, switches, choices, sliders, buttons and a
// confirmation sheet. Touch targets are 44 px high at least.
import React from 'react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';

export const Screen: React.FC<{
  title: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}> = ({ title, onBack, backLabel, right, children, className = '', bodyClassName = '' }) => (
  <div className={`absolute inset-0 flex flex-col ${className}`}>
    <div className="shrink-0 h-12 px-2 flex items-center gap-1 border-b border-white/10 bg-slate-950/55 backdrop-blur-md">
      {onBack ? (
        <button onClick={onBack} aria-label={backLabel} className="w-11 h-11 -ml-1 rounded-xl flex items-center justify-center text-cyan-200">
          <ChevronLeft className="w-6 h-6" />
        </button>
      ) : <span className="w-2" />}
      <div className="flex-1 min-w-0 font-black text-[15px] text-white truncate flex items-center gap-2">{title}</div>
      {right}
    </div>
    <div className={`flex-1 min-h-0 overflow-y-auto tz-phone-scroll ${bodyClassName}`}>{children}</div>
  </div>
);

export const Section: React.FC<{ title?: React.ReactNode; children: React.ReactNode; className?: string; note?: React.ReactNode }> = ({ title, children, className = '', note }) => (
  <section className={`px-3 pt-3 ${className}`}>
    {title && <h3 className="px-1 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-200/70">{title}</h3>}
    <div className="rounded-2xl bg-white/[0.06] border border-white/10 overflow-hidden divide-y divide-white/[0.07]">{children}</div>
    {note && <p className="px-1 pt-1.5 text-[11px] text-white/45 leading-snug">{note}</p>}
  </section>
);

export const Card: React.FC<{ children: React.ReactNode; className?: string; onClick?: () => void; testId?: string }> = ({ children, className = '', onClick, testId }) =>
  onClick ? (
    <button onClick={onClick} data-testid={testId} className={`text-left rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-md p-3 ${className}`}>{children}</button>
  ) : (
    <div data-testid={testId} className={`rounded-2xl bg-white/[0.07] border border-white/10 backdrop-blur-md p-3 ${className}`}>{children}</div>
  );

export const Row: React.FC<{
  icon?: React.ReactNode;
  label: React.ReactNode;
  desc?: React.ReactNode;
  value?: React.ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
}> = ({ icon, label, desc, value, onClick, chevron, disabled, danger, testId }) => {
  const body = (
    <>
      {icon && <span className="shrink-0 w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-cyan-200">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className={`block text-[13px] font-semibold truncate ${danger ? 'text-rose-300' : 'text-white'}`}>{label}</span>
        {desc && <span className="block text-[11px] text-white/50 leading-snug">{desc}</span>}
      </span>
      {value !== undefined && <span className="shrink-0 text-[12px] text-white/70 font-mono">{value}</span>}
      {chevron && <ChevronRight className="w-4 h-4 text-white/35 shrink-0" />}
    </>
  );
  return onClick ? (
    <button onClick={onClick} disabled={disabled} data-testid={testId} className="w-full min-h-12 px-3 py-2 flex items-center gap-3 text-left disabled:opacity-40">{body}</button>
  ) : (
    <div data-testid={testId} className="w-full min-h-12 px-3 py-2 flex items-center gap-3">{body}</div>
  );
};

export const Toggle: React.FC<{ label: React.ReactNode; desc?: React.ReactNode; value: boolean; onChange: (v: boolean) => void; icon?: React.ReactNode; testId?: string }> = ({ label, desc, value, onChange, icon, testId }) => (
  <button role="switch" aria-checked={value} onClick={() => onChange(!value)} data-testid={testId} className="w-full min-h-12 px-3 py-2 flex items-center gap-3 text-left">
    {icon && <span className="shrink-0 w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-cyan-200">{icon}</span>}
    <span className="flex-1 min-w-0">
      <span className="block text-[13px] font-semibold text-white">{label}</span>
      {desc && <span className="block text-[11px] text-white/50 leading-snug">{desc}</span>}
    </span>
    <span className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${value ? 'bg-emerald-500' : 'bg-white/20'}`}>
      <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${value ? 'translate-x-5' : ''}`} />
    </span>
  </button>
);

export function Segmented<T extends string>({ value, options, onChange, testId }: { value: T; options: { id: T; label: React.ReactNode }[]; onChange: (v: T) => void; testId?: string }) {
  return (
    <div className="p-1 flex gap-1 rounded-xl bg-black/30 border border-white/10" role="radiogroup" data-testid={testId}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}
          className={`flex-1 min-h-9 px-2 rounded-lg text-[12px] font-bold ${value === o.id ? 'bg-cyan-400 text-slate-950' : 'text-white/70'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Slider: React.FC<{ label: React.ReactNode; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string; testId?: string }> = ({ label, value, min, max, step, onChange, fmt, testId }) => (
  <label className="block px-3 py-2.5">
    <span className="flex justify-between text-[12px] text-white/80 mb-1"><span>{label}</span><span className="font-mono text-cyan-200">{fmt ? fmt(value) : value}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} data-testid={testId} onChange={(e) => onChange(Number(e.target.value))} className="w-full h-6 accent-cyan-400" />
  </label>
);

export const Btn: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'danger' | 'amber';
  disabled?: boolean;
  className?: string;
  testId?: string;
  title?: string;
}> = ({ children, onClick, variant = 'primary', disabled, className = '', testId, title }) => {
  const v = variant === 'primary' ? 'bg-cyan-400 text-slate-950' : variant === 'danger' ? 'bg-rose-500 text-white' : variant === 'amber' ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-white border border-white/15';
  return (
    <button onClick={onClick} disabled={disabled} data-testid={testId} title={title}
      className={`min-h-11 px-4 rounded-xl text-[13px] font-black inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${v} ${className}`}>
      {children}
    </button>
  );
};

/** A choice that is picked (a tick in the corner). */
export const Picked: React.FC<{ on: boolean }> = ({ on }) =>
  on ? <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-cyan-400 text-slate-950 flex items-center justify-center"><Check className="w-3.5 h-3.5" /></span> : null;

/** A sheet over the app asking to confirm (a purchase, a sale, a deletion). */
export const ConfirmSheet: React.FC<{
  title: React.ReactNode;
  text?: React.ReactNode;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
}> = ({ title, text, confirm, cancel, onConfirm, onCancel, danger, disabled, children }) => (
  <div className="absolute inset-0 z-30 bg-black/60 flex items-end tz-fade" onClick={onCancel} role="dialog" aria-modal="true">
    <div className="w-full rounded-t-3xl bg-slate-900 border-t border-white/15 p-4 pb-5 space-y-3" onClick={(e) => e.stopPropagation()} data-testid="phone-confirm">
      <div className="text-[15px] font-black text-white">{title}</div>
      {text && <div className="text-[12px] text-white/70 leading-snug">{text}</div>}
      {children}
      <div className="flex gap-2">
        <Btn variant="ghost" onClick={onCancel} className="flex-1">{cancel}</Btn>
        <Btn variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={disabled} className="flex-1" testId="phone-confirm-ok">{confirm}</Btn>
      </div>
    </div>
  </div>
);
