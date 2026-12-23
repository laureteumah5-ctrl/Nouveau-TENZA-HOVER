// Chat of my world, over the game (bottom left): the last lines for a few
// seconds, all the recent ones and a line to type in while open (T or Enter
// in the game; Enter sends, Escape closes).
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MessageCircle } from 'lucide-react';
import { mp } from '../../multiplayer/service';
import { t } from '../../utils/i18n';
import { CHAT_MAX } from '../../multiplayer/protocol';
import { useKeyboardInset } from '../../utils/device';
import { AppIcon } from '../phone/AppIcon';
import { appName } from '../phone/apps';
import { SupporterBadge } from '../SupporterBadge';

interface Props {
  lang: string;
  open: boolean;
  onClose: () => void;
}

const SHOW_MS = 12000;

export const ChatBox: React.FC<Props> = ({ lang, open, onClose }) => {
  const s = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  const [text, setText] = useState('');
  const [hint, setHint] = useState('');
  const [, tick] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  // On a phone the keyboard covers the bottom: the line goes just above it
  const keyboard = useKeyboardInset(open);
  const now = performance.now();
  const lines = open ? s.chat.slice(-8) : s.chat.filter((c) => now - c.at < SHOW_MS).slice(-5);

  // Lines fade out: look again every second while some are shown
  useEffect(() => {
    if (open || !lines.length) return;
    const iv = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, [open, lines.length]);

  useEffect(() => {
    if (!open) return;
    setHint('');
    // After the key that opened it (T / Enter) has gone
    const id = setTimeout(() => input.current?.focus(), 0);
    return () => clearTimeout(id);
  }, [open]);

  if (!open && (!lines.length || s.status !== 'online')) return null;

  const send = () => {
    const r = mp.sendChat(text);
    if (r === 'sent') {
      setText('');
      onClose();
    } else if (r === 'empty') onClose();
    else setHint(t(r === 'slow' ? 'mp_chat_slow' : 'mp_chat_off', lang));
  };

  return (
    <div className={`absolute left-3 bottom-24 lg:bottom-40 short:bottom-20 w-[min(380px,calc(100vw-24px))] z-30 ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
      style={keyboard > 0 ? { bottom: keyboard + 8 } : undefined}>
      <ul className="space-y-1 mb-1.5" aria-live="polite">
        {lines.map((c) => {
          const age = now - c.at;
          const fade = open ? 1 : Math.max(0, Math.min(1, (SHOW_MS - age) / 2500));
          return (
            <li key={c.key} style={{ opacity: fade }} className="w-fit max-w-full rounded-lg bg-slate-950/75 backdrop-blur px-2.5 py-1 text-[13px] leading-snug text-white shadow break-words">
              <b style={{ color: c.color }}>{c.me ? t('mp_you_label', lang) : `${c.friend ? '★ ' : ''}${c.name}`}</b>{c.supporter && <SupporterBadge mini className="ml-1" />}
              <span className="text-white/90"> : {c.text}</span>
            </li>
          );
        })}
      </ul>
      {open && (
        <div className="rounded-xl bg-slate-950/90 border border-teal-300/50 p-1.5 shadow-lg">
          <div className="flex items-center gap-1.5">
            <AppIcon id="messages" size={22} className="ml-0.5" />
            <span className="text-[11px] font-bold text-green-200 shrink-0">{appName('messages')}</span>
            <input
              ref={input}
              value={text}
              maxLength={CHAT_MAX}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') send();
                if (e.key === 'Escape') onClose();
              }}
              onBlur={() => {
                if (!text.trim()) onClose();
              }}
              placeholder={t('mp_chat_ph', lang)}
              aria-label={t('mp_chat', lang)}
              className="flex-1 min-w-0 bg-transparent outline-none text-sm text-white placeholder:text-white/40 py-1"
            />
          </div>
          <p className="text-[10px] text-white/45 px-1 pt-0.5">{hint || t('chat_hint', lang)}</p>
        </div>
      )}
    </div>
  );
};
