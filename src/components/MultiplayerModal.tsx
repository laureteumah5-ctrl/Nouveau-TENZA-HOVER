// Multiplayer window (pause menu › Multiplayer, or the HUD button): online
// (by itself at start-up) or left on purpose (solo), pseudo / colour / friend
// code, public world or private game, the shared traffic and NPCs, bumping
// into the others, the chat, the players online (add as friend, mute their
// chat, join their game, go to them), friends, friend requests received and
// sent, add a friend by code, and the exchanges (gifts: money, a hoverboard,
// an insurance). Same brass look as the pause menu.
import { useOnline } from '../pwa/registerSW';
import { OfflineUnavailable } from './PwaControls';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Car, Check, Copy, FastForward, Gift, Globe, Hourglass, Lock, LogOut, Magnet, MapPin, MessageCircle, MessageCircleOff, Music, Plug, PlugZap, Send, Trash2, UserPlus, Users, X } from 'lucide-react';
import type { GameState } from '../types';
import { GiftPanel, type GiftPerson } from './GiftPanel';
import { t } from '../utils/i18n';
import { mp } from '../multiplayer/service';
import { PUBLIC_WORLD, isWorld, newPrivateWorld } from '../multiplayer/protocol';
import { PUBLIC_SITE_URL } from '../multiplayer/transports';
import { getHoverboard } from '../data/hoverboards';
import { Rivets } from './steampunk';
import { AppIcon } from './phone/AppIcon';
import { appName } from './phone/apps';
import { SupporterBadge } from './SupporterBadge';

interface Props {
  lang: string;
  onClose: () => void;
  /** Go next to a player of my world (free warp). */
  onGoTo: (x: number, z: number) => void;
  /** The game (the exchanges pay from it). */
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  /** Opened from the phone on a part (Gifty = the exchanges). */
  initialSection?: 'gifts';
}

const COLORS = ['#5eead4', '#f472b6', '#fbbf24', '#a78bfa', '#60a5fa', '#34d399', '#fb923c', '#f87171'];

export const MultiplayerModal: React.FC<Props> = ({ lang, onClose, onGoTo, gameState, setGameState, initialSection }) => {
  const netOffline = !useOnline();
  const s = useSyncExternalStore(mp.subscribe, mp.getSnapshot);
  // Exchanges: who the gift is for (from a 🎁 button, the list or a code)
  const [giftTo, setGiftTo] = useState('');
  const giftRef = useRef<HTMLDivElement>(null);
  const offerTo = (code: string) => {
    setGiftTo(code);
    setTimeout(() => giftRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  };
  // (Gifty: straight to the exchanges)
  useEffect(() => {
    if (initialSection !== 'gifts') return;
    const tm = setTimeout(() => giftRef.current?.scrollIntoView({ block: 'start' }), 60);
    return () => clearTimeout(tm);
  }, [initialSection]);
  const giftPeople: GiftPerson[] = [];
  for (const p of s.players) if (!giftPeople.some((x) => x.code === p.code)) giftPeople.push({ code: p.code, name: p.name, online: true });
  for (const f of s.friends) if (!giftPeople.some((x) => x.code === f.code)) giftPeople.push({ code: f.code, name: f.name || f.code, online: f.online });
  const [name, setName] = useState(s.me.name);
  const [joinCode, setJoinCode] = useState('');
  const [friendInput, setFriendInput] = useState('');
  const [msg, setMsg] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatHint, setChatHint] = useState('');
  const online = s.status === 'online' || s.status === 'offline';
  // Only the tabs of this browser are linked: say so plainly (nobody else can be seen)
  const onClaude = typeof window !== 'undefined' && 'claude' in window;
  // Texts that name the public site get it as a link
  const withSite = (text: string) => {
    const i = text.indexOf(PUBLIC_SITE_URL);
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <a href={PUBLIC_SITE_URL} target="_blank" rel="noopener noreferrer" className="underline font-semibold text-teal-200 break-all">{PUBLIC_SITE_URL.replace(/^https:\/\//, '')}</a>
        {text.slice(i + PUBLIC_SITE_URL.length)}
      </>
    );
  };
  const site = { url: PUBLIC_SITE_URL };
  const worldLabel = (w: string | null) => (!w ? '' : w === PUBLIC_WORLD ? t('mp_world_public', lang) : t('mp_world_private', lang, { code: w }));

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setMsg(text);
    }
  };
  const sendRequest = (code: string) => {
    const r = mp.requestFriend(code);
    setMsg(r === 'sent' ? t('mp_request_sent', lang) : t(`mp_err_${r}`, lang));
    if (r === 'sent') setFriendInput('');
  };
  const say = () => {
    const r = mp.sendChat(chatText);
    if (r === 'sent') {
      setChatText('');
      setChatHint('');
    } else if (r !== 'empty') setChatHint(t(r === 'slow' ? 'mp_chat_slow' : 'mp_chat_off', lang));
  };
  const goTo = (code: string) => {
    const pos = mp.positionOf(code);
    if (pos && pos.world === s.me.world) {
      onGoTo(pos.x, pos.z);
      onClose();
    }
  };

  const section = (title: React.ReactNode, children: React.ReactNode) => (
    <section className="sp-inset p-3">
      <h3 className="sp-serif text-sm font-bold uppercase tracking-wider text-teal-200 mb-2 flex items-center gap-1.5">{title}</h3>
      {children}
    </section>
  );
  const small = 'sp-tab text-xs py-1 px-2 disabled:opacity-40';
  const input = 'min-w-0 flex-1 rounded-lg bg-[#0e2524] border-2 border-[#8c6b3b] px-2 py-1.5 text-sm text-[#effdf9] placeholder:text-teal-100/30 outline-none focus:border-teal-300';

  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm overflow-y-auto" role="dialog" aria-modal="true" aria-label={t('mp_title', lang)}>
      <div className="min-h-full flex items-center justify-center p-4">
        <div className="sp-frame w-full max-w-3xl">
          <Rivets />
          <div className="sp-plate p-3 md:p-4 space-y-3 text-[#e9d3a4]">
            <div className="flex items-start justify-between gap-3">
              <div className="sp-copper px-4 py-2.5 flex-1 min-w-0">
                <h2 className="sp-serif sp-title text-2xl md:text-3xl font-extrabold leading-none flex items-center gap-2"><AppIcon id={initialSection === 'gifts' ? 'gifts' : 'crew'} size={34} />{appName(initialSection === 'gifts' ? 'gifts' : 'crew')}</h2>
                <p className="sp-engraved text-xs mt-1 font-semibold">
                  {t(`mp_status_${s.status}`, lang)}{s.mode ? ` · ${t(`mp_mode_${s.mode}`, lang)}` : ''}
                </p>
              </div>
              <button onClick={onClose} className="sp-round shrink-0" aria-label={t('close', lang)}><X className="w-4 h-4" /></button>
            </div>

            {netOffline ? <OfflineUnavailable lang={lang} /> : !online ? (
              section(<><Globe className="w-4 h-4" />{t('mp_title', lang)}</>, (
                <div className="space-y-3">
                  <p className="text-sm leading-relaxed">{t('mp_intro', lang)}</p>
                  {!s.autoConnect && s.status === 'off' && <p className="text-xs text-amber-200/90">{t('mp_left_note', lang)}</p>}
                  <button className="sp-btn sp-primary w-full" onClick={() => mp.connect()} disabled={s.status === 'connecting'}>
                    <span className="sp-medal"><Plug className="w-5 h-5" /></span>
                    <span className="sp-screen">{s.status === 'connecting' ? t('mp_status_connecting', lang) : t('mp_connect', lang)}</span>
                  </button>
                  {s.status === 'connecting' && s.waking && (
                    <div className="rounded-lg border border-amber-400/60 bg-amber-500/15 text-amber-100 text-sm p-3 space-y-2" role="status">
                      <p className="flex items-start gap-2"><Hourglass className="w-4 h-4 shrink-0 mt-0.5 animate-pulse" />{t('mp_waking', lang)}</p>
                      <button className={small} onClick={() => mp.skipPublic()}><FastForward className="w-3.5 h-3.5" />{t('mp_skip_public', lang)}</button>
                    </div>
                  )}
                  <p className="text-[11px] opacity-75">{t('mp_ghost_note', lang)}</p>
                </div>
              ))
            ) : (
              <>
                {s.mode === 'local' && (
                  <p className="rounded-lg border border-amber-400/60 bg-amber-500/15 text-amber-100 text-sm p-3" role="status">
                    ⚠️ {withSite(t(onClaude ? 'mp_local_claude' : 'mp_help_local', lang, site))}
                  </p>
                )}
                {section(<>{t('mp_you', lang)}</>, (
                  <div className="grid md:grid-cols-2 gap-3 text-sm">
                    <div className="space-y-2">
                      <label className="block text-xs">{t('mp_name', lang)}</label>
                      <div className="flex gap-2">
                        <input className={input} value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') mp.setName(name); }} />
                        <button className={small} onClick={() => mp.setName(name)} disabled={!name.trim() || name.trim() === s.me.name}><Check className="w-3.5 h-3.5" /></button>
                      </div>
                      <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label={t('mp_color', lang)}>
                        {COLORS.map((c) => (
                          <button key={c} role="radio" aria-checked={s.me.color === c} aria-label={c} onClick={() => mp.setColor(c)}
                            className={`w-6 h-6 rounded-full border-2 ${s.me.color === c ? 'border-white scale-110' : 'border-[#3b2410]'}`} style={{ background: c }} />
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs">{t('mp_code', lang)}</label>
                      <div className="flex items-center gap-2">
                        <span className="sp-screen font-mono tracking-widest text-center select-all">{s.me.code}</span>
                        <button className={small} onClick={() => copy(s.me.code)}>{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied ? t('mp_copied', lang) : t('mp_copy', lang)}</button>
                      </div>
                      <p className="text-[11px] opacity-75">{t('mp_code_hint', lang)}</p>
                    </div>
                  </div>
                ))}

                {section(<><Car className="w-4 h-4" />{t('mp_shared', lang)}</>, (
                  <div className="space-y-2 text-sm">
                    <p>{s.role === 'host' ? t('mp_world_host', lang) : s.role === 'follower' ? t('mp_world_follower', lang, { name: s.hostName ?? '?' }) : t('mp_world_solo', lang)}</p>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" checked={s.collide} onChange={(e) => mp.setCollide(e.target.checked)} className="mt-1 accent-teal-400" />
                      <span><span className="font-semibold flex items-center gap-1"><Magnet className="w-3.5 h-3.5" />{t('mp_collide', lang)}</span><span className="block text-[11px] opacity-75">{t('mp_collide_hint', lang)}</span></span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" checked={s.music} onChange={(e) => mp.setMusic(e.target.checked)} className="mt-1 accent-teal-400" />
                      <span><span className="font-semibold flex items-center gap-1"><Music className="w-3.5 h-3.5" />{t('mp_music', lang)}</span><span className="block text-[11px] opacity-75">{t('mp_music_hint', lang)}</span></span>
                    </label>
                    <p className="text-[11px] opacity-75">{t('mp_sky_hint', lang)}</p>
                  </div>
                ))}

                {section(<><MessageCircle className="w-4 h-4" />{t('mp_chat', lang)}</>, (
                  <div className="space-y-2">
                    {s.chat.length === 0 ? <p className="text-sm opacity-80">{t('mp_chat_empty', lang)}</p> : (
                      <ul className="space-y-1 max-h-40 overflow-y-auto pr-1 text-sm" aria-live="polite">
                        {s.chat.slice(-30).map((c) => (
                          <li key={c.key} className="break-words">
                            <b style={{ color: c.color }}>{c.me ? t('mp_you_label', lang) : `${c.friend ? '★ ' : ''}${c.name}`}</b>{c.supporter && <SupporterBadge mini className="ml-1" />}
                            <span className="opacity-90"> : {c.text}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex gap-2">
                      <input className={input} value={chatText} maxLength={120} placeholder={t('mp_chat_ph', lang)} aria-label={t('mp_chat', lang)}
                        onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') say(); }} />
                      <button className={small} onClick={say} disabled={!chatText.trim()}><Send className="w-3.5 h-3.5" />{t('mp_chat_send', lang)}</button>
                    </div>
                    {chatHint && <p className="text-xs text-amber-200" role="status">{chatHint}</p>}
                  </div>
                ))}

                {section(<>{s.me.world === PUBLIC_WORLD ? <Globe className="w-4 h-4" /> : <Lock className="w-4 h-4" />}{t('mp_world', lang)} · {worldLabel(s.me.world)}</>, (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {s.me.world !== PUBLIC_WORLD && <button className={small} onClick={() => mp.setWorld(PUBLIC_WORLD)}><Globe className="w-3.5 h-3.5" />{t('mp_back_public', lang)}</button>}
                    <button className={small} onClick={() => mp.setWorld(newPrivateWorld())}><Lock className="w-3.5 h-3.5" />{t('mp_create_private', lang)}</button>
                    <div className="flex gap-2 flex-1 min-w-[220px]">
                      <input className={input} placeholder="p-abc123" value={joinCode} onChange={(e) => setJoinCode(e.target.value.trim().toLowerCase())} onKeyDown={(e) => e.stopPropagation()} />
                      <button className={small} disabled={!isWorld(joinCode)} onClick={() => { mp.setWorld(joinCode); setJoinCode(''); }}>{t('mp_join', lang)}</button>
                    </div>
                    {s.me.world !== PUBLIC_WORLD && <p className="w-full text-[11px] opacity-75">{t('mp_private_hint', lang, { code: s.me.world })}</p>}
                  </div>
                ))}

                {s.incoming.length > 0 && section(<><UserPlus className="w-4 h-4" />{t('mp_requests', lang)}</>, (
                  <ul className="space-y-1.5">
                    {s.incoming.map((r) => (
                      <li key={r.code} className="flex items-center gap-2 text-sm">
                        <span className="flex-1 min-w-0 truncate"><b className="text-white">{r.name}</b> <span className="font-mono text-xs opacity-70">{r.code}</span></span>
                        <button className={small} onClick={() => mp.accept(r.code)}><Check className="w-3.5 h-3.5" />{t('mp_accept', lang)}</button>
                        <button className={small} onClick={() => mp.decline(r.code)}><X className="w-3.5 h-3.5" />{t('mp_decline', lang)}</button>
                      </li>
                    ))}
                  </ul>
                ))}

                {section(<><Users className="w-4 h-4" />{t('mp_players', lang)} ({s.players.length})</>, (
                  s.players.length === 0 ? <p className="text-sm opacity-80">{t('mp_no_players', lang)}</p> : (
                    <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {s.players.map((p) => (
                        <li key={p.key} className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.color }} />
                          <span className="flex-1 min-w-0 truncate">
                            <b className="text-white">{p.friend ? '★ ' : ''}{p.name}</b>{p.supporter && <SupporterBadge className="ml-1.5" />}
                            {p.stars > 0 && <span className="ml-1.5 text-[11px] text-amber-300" title={t('hud_wanted', lang)} data-testid="mp-stars">🚨 {'★'.repeat(p.stars)}</span>}
                            <span className="text-xs opacity-70"> · {getHoverboard(p.boardId).name} · {p.sameWorld ? t('mp_here', lang) : worldLabel(p.world)}</span>
                          </span>
                          {!p.friend && !s.outgoing.includes(p.code) && <button className={small} onClick={() => sendRequest(p.code)}><UserPlus className="w-3.5 h-3.5" />{t('mp_add_friend', lang)}</button>}
                          {!p.friend && s.outgoing.includes(p.code) && <span className="text-xs opacity-70">{t('mp_request_sent', lang)}</span>}
                          {s.muted.includes(p.code)
                            ? <button className={small} onClick={() => mp.unmute(p.code)} title={t('mp_unmute', lang)} aria-label={t('mp_unmute', lang)}><MessageCircleOff className="w-3.5 h-3.5" /></button>
                            : <button className={small} onClick={() => mp.mute(p.code)} title={t('mp_mute', lang)} aria-label={t('mp_mute', lang)}><MessageCircle className="w-3.5 h-3.5" /></button>}
                          <button className={small} onClick={() => offerTo(p.code)} title={t('gift_offer', lang)}><Gift className="w-3.5 h-3.5" />{t('gift_offer', lang)}</button>
                          {!p.sameWorld && <button className={small} onClick={() => mp.setWorld(p.world)}><PlugZap className="w-3.5 h-3.5" />{t('mp_join_game', lang)}</button>}
                          {p.sameWorld && <button className={small} onClick={() => goTo(p.code)}><MapPin className="w-3.5 h-3.5" />{t('mp_goto', lang)}</button>}
                        </li>
                      ))}
                    </ul>
                  )
                ))}

                <div ref={giftRef}>
                  {section(<><AppIcon id="gifts" size={20} />{appName('gifts')} · {t('mp_gifts', lang)}</>, (
                    <GiftPanel lang={lang} gameState={gameState} setGameState={setGameState} people={giftPeople} to={giftTo} setTo={setGiftTo} />
                  ))}
                </div>

                {section(<>★ {t('mp_friends', lang)} ({s.friends.length})</>, (
                  <div className="space-y-2">
                    {s.friends.length === 0 ? <p className="text-sm opacity-80">{t('mp_no_friends', lang)}</p> : (
                      <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {s.friends.map((f) => (
                          <li key={f.code} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${f.online ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-stone-500'}`} />
                            <span className="flex-1 min-w-0 truncate">
                              <b className="text-white">{f.name || f.code}</b> <span className="font-mono text-xs opacity-70">{f.code}</span>
                              <span className="text-xs opacity-70"> · {f.online ? `${t('mp_online', lang)} · ${f.world === s.me.world ? t('mp_here', lang) : worldLabel(f.world)}` : t('mp_offline', lang)}</span>
                            </span>
                            {f.online && f.world && f.world !== s.me.world && <button className={small} onClick={() => mp.setWorld(f.world!)}><PlugZap className="w-3.5 h-3.5" />{t('mp_join_game', lang)}</button>}
                            {f.online && f.world === s.me.world && <button className={small} onClick={() => goTo(f.code)}><MapPin className="w-3.5 h-3.5" />{t('mp_goto', lang)}</button>}
                            <button className={small} onClick={() => offerTo(f.code)} title={t('gift_offer', lang)} aria-label={t('gift_offer', lang)}><Gift className="w-3.5 h-3.5" /></button>
                            <button className={small} onClick={() => mp.removeFriend(f.code)} aria-label={t('mp_remove', lang)} title={t('mp_remove', lang)}><Trash2 className="w-3.5 h-3.5" /></button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex gap-2 pt-1">
                      <input className={input} placeholder={t('mp_code_ph', lang)} value={friendInput} maxLength={9}
                        onChange={(e) => setFriendInput(e.target.value.toUpperCase())} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') sendRequest(friendInput); }} aria-label={t('mp_add_by_code', lang)} />
                      <button className={small} onClick={() => sendRequest(friendInput)} disabled={!friendInput.trim()}><Send className="w-3.5 h-3.5" />{t('mp_add_by_code', lang)}</button>
                    </div>
                    {s.outgoing.length > 0 && (
                      <div className="text-xs space-y-1">
                        <div className="opacity-80">{t('mp_outgoing', lang)}</div>
                        {s.outgoing.map((c) => (
                          <div key={c} className="flex items-center gap-2">
                            <span className="font-mono flex-1">{c}</span>
                            <button className={small} onClick={() => mp.cancelRequest(c)}>{t('mp_cancel', lang)}</button>
                          </div>
                        ))}
                      </div>
                    )}
                    {msg && <p className="text-xs text-teal-200" role="status">{msg}</p>}
                  </div>
                ))}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-80 px-1">
                  <span className="flex-1 min-w-[220px]">{s.mode && s.mode !== 'local' ? withSite(t(`mp_help_${s.mode}`, lang, site)) : ''} {t('mp_ghost_note', lang)}</span>
                  <button className={small} onClick={() => mp.disconnect(true)} title={t('mp_leave_hint', lang)}><LogOut className="w-3.5 h-3.5" />{t('mp_leave', lang)}</button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MultiplayerModal;
