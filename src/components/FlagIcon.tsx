// Small drawn flags for the language buttons: emoji flags are shown as two
// letters on Windows ("FR Français (FR)"), these look the same everywhere.
import React from 'react';

export const FlagIcon: React.FC<{ code: string; className?: string }> = ({ code, className = 'w-5 h-3.5' }) => {
  const frame = { className: `${className} inline-block shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.35)]`, viewBox: '0 0 30 20', 'aria-hidden': true } as const;
  switch (code) {
    case 'fr':
      return (
        <svg {...frame}>
          <rect width="10" height="20" fill="#0055a4" />
          <rect x="10" width="10" height="20" fill="#ffffff" />
          <rect x="20" width="10" height="20" fill="#ef4135" />
        </svg>
      );
    case 'en':
      return (
        <svg {...frame}>
          <rect width="30" height="20" fill="#ffffff" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />)}
          <rect width="13" height={(7 * 20) / 13} fill="#3c3b6e" />
          {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <circle key={`${r}${c}`} cx={2 + c * 3} cy={2 + r * 3.4} r="0.6" fill="#ffffff" />))}
        </svg>
      );
    case 'es':
      return (
        <svg {...frame}>
          <rect width="30" height="20" fill="#aa151b" />
          <rect y="5" width="30" height="10" fill="#f1bf00" />
        </svg>
      );
    case 'de':
      return (
        <svg {...frame}>
          <rect width="30" height="6.67" fill="#000000" />
          <rect y="6.67" width="30" height="6.67" fill="#dd0000" />
          <rect y="13.33" width="30" height="6.67" fill="#ffce00" />
        </svg>
      );
    case 'ja':
      return (
        <svg {...frame}>
          <rect width="30" height="20" fill="#ffffff" />
          <circle cx="15" cy="10" r="6" fill="#bc002d" />
        </svg>
      );
    default:
      return <svg {...frame}><rect width="30" height="20" fill="#64748b" /></svg>;
  }
};
