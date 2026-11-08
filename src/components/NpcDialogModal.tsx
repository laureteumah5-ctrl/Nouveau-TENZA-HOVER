import React, { useMemo, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { GameState } from '../types';
import { STORE_ADVISOR_ID, getNpc } from '../data/npcs';
import { advisorAnswer } from '../systems/storeAdvisor';
import { getNpcTimeGreeting, getTimeSlotLabel } from '../data/npcDialogueMapper';
import { audioEngine } from '../utils/audio';
import { t } from '../utils/i18n';
import { localizeText } from '../utils/units';

/** Local conversation with a story NPC (greeting depends on the time of day). */
export const NpcDialogModal: React.FC<{ npcId: string; gameState: GameState; onClose: () => void }> = ({ npcId, gameState, onClose }) => {
  const npc = getNpc(npcId);
  const lang = gameState.language || 'fr';
  // (the stores' advisor speaks the player's language: her texts are i18n keys)
  const advisor = npcId === STORE_ADVISOR_ID;
  const tx = (k: string) => (advisor ? t(k, lang) : k);
  const greeting = useMemo(() => (npc ? (advisor ? { greeting: t(npc.greeting, lang), timeSlot: getNpcTimeGreeting(npc, gameState.timeOfDay).timeSlot } : getNpcTimeGreeting(npc, gameState.timeOfDay)) : null), [npc, gameState.timeOfDay, advisor, lang]);
  const [log, setLog] = useState<{ from: 'npc' | 'me'; text: string }[]>(() => (greeting ? [{ from: 'npc', text: greeting.greeting }] : []));
  if (!npc || !greeting) return null;

  const ask = (i: number) => {
    audioEngine.playChime();
    const reply = advisor ? advisorAnswer(i, gameState) : npc.replies?.[i] || npc.greeting;
    setLog((l) => [...l, { from: 'me', text: tx(npc.quickPrompts[i]) }, { from: 'npc', text: reply }]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4 short:p-0 short:items-stretch">
      <div className="w-full max-w-lg bg-[#090b13] border rounded-3xl overflow-hidden shadow-2xl short:max-w-none short:w-full short:h-dvh short:max-h-dvh short:rounded-none short:border-0 short:overflow-y-auto" style={{ borderColor: `${npc.avatarColor}66` }}>
        <div className="flex items-center gap-3 p-4 border-b border-white/10">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-xl font-black text-black" style={{ background: npc.avatarColor }}>
            {npc.name[0]}
          </div>
          <div className="flex-1">
            <div className="font-bold text-white">{npc.name} <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-white/60 ml-1">{tx(npc.badge)}</span></div>
            <div className="text-xs text-white/50">{tx(npc.title)} · {getTimeSlotLabel(greeting.timeSlot)}</div>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 space-y-2 max-h-72 overflow-y-auto">
          {log.map((m, i) => (
            <div key={i} className={`flex ${m.from === 'me' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] text-sm px-3 py-2 rounded-2xl ${m.from === 'me' ? 'bg-cyan-500/20 text-cyan-50 rounded-br-sm' : 'bg-white/5 text-white/85 rounded-bl-sm'}`}>{m.from === 'me' ? m.text : localizeText(m.text)}</div>
            </div>
          ))}
        </div>
        <div className="p-4 pt-0 flex flex-wrap gap-2">
          {npc.quickPrompts.map((q, i) => (
            <button key={q} onClick={() => ask(i)} className="text-xs px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 hover:border-cyan-400/50 text-white/80 flex items-center gap-1">
              <MessageSquare className="w-3 h-3" /> {tx(q)}
            </button>
          ))}
          <button onClick={onClose} className="ml-auto text-xs px-3 py-1.5 rounded-xl bg-cyan-500 text-black font-bold">{t('close', lang)}</button>
        </div>
      </div>
    </div>
  );
};
