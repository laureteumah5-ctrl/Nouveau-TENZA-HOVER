// Multiplayer service (outside React, like the telemetry store): connects
// through the best transport, publishes this player's presence, keeps the
// other players (profile + smoothed ride), the friends and the requests, the
// chat, and who hosts the shared world (traffic and NPCs, see worldSync.ts).
// The game goes online by itself unless the player chose to leave the
// multiplayer (then it stays solo until "Play online").
// React reads `getSnapshot()` (changes only when a profile, a world, a
// friendship, a request, a chat line or the host changes, never on each
// position); the 3D engine publishes the ride with `publishRide`, draws the
// others from `remoteRides` and shares the world through `updateWorld` /
// `publishWorld`.
import {
  CHAT_KEEP, CHAT_TTL, PROTOCOL_VERSION, PUBLIC_WORLD, cleanChat, cleanName, friendCode, isFriendCode, isWorld, r2, r3, sanitizePresence, sanitizeWorld,
  type ChatLine, type PlayerPresence, type WorldState,
} from './protocol';
import {
  acceptFriend, cancelRequest, declineFriend, emptyBook, incomingRequests, presenceFriendFields, reconcile, removeFriend, requestFriend,
  type Friend, type FriendBook, type PeerProfile,
} from './friends';
import { RideBuffer } from './interp';
import { CHASE_LAYOUT, RecordBuffer } from './worldSync';
import { claudeUserId, openTransport, type PeerInfo, type Transport, type TransportChoice, type TransportKind } from './transports';
import type { GiftIdentity } from './giftClient';

const NOBODY: ReadonlySet<string> = new Set();

export interface RemotePlayer {
  /** The open game it plays in (a tab). */
  key: string;
  code: string;
  name: string;
  color: string;
  world: string;
  friend: boolean;
  sameWorld: boolean;
  boardId: number;
  /** Shows the SUPPORTER badge. */
  supporter: boolean;
  /** Stars the police want them for (0-5). */
  stars: number;
}

export interface MpSnapshot {
  status: 'off' | 'connecting' | 'online' | 'offline';
  mode: TransportKind | null;
  /** Waiting for the public server to wake up (it sleeps while nobody plays). */
  waking: boolean;
  me: { code: string; name: string; color: string; world: string };
  /** Everyone online (all worlds), me excluded. */
  players: RemotePlayer[];
  friends: (Friend & { online: boolean; world: string | null })[];
  incoming: { code: string; name: string }[];
  outgoing: string[];
  /** Online by itself when the game starts (false once the player left the multiplayer). */
  autoConnect: boolean;
  /** Chat of my world, oldest first. */
  chat: ChatEntry[];
  /** Players whose chat lines are hidden. */
  muted: string[];
  /** Bumping into the other players (my side). */
  collide: boolean;
  /** Hearing the music of the other players' boards. */
  music: boolean;
  /** Shared traffic and NPCs: alone, run here for everyone, or shown from the host's game. */
  role: WorldRole;
  hostName: string | null;
  /** Other players in my world. */
  inWorld: number;
}

export interface ChatEntry {
  key: string;
  code: string;
  name: string;
  color: string;
  text: string;
  /** Local time it arrived (ms, performance.now). */
  at: number;
  me: boolean;
  friend: boolean;
  /** Its sender shows the SUPPORTER badge. */
  supporter: boolean;
}

export type WorldRole = 'solo' | 'host' | 'follower';

export type MpEvent =
  | { type: 'request'; name: string; code: string }
  | { type: 'friend'; name: string; code: string }
  | { type: 'joined'; name: string; friend: boolean }
  | { type: 'left'; name: string; friend: boolean }
  | { type: 'friendOnline'; name: string }
  | { type: 'chat'; name: string; text: string; me: boolean }
  | { type: 'welcome' }
  /** Someone just sent me a gift: pick it up now. */
  | { type: 'giftPing' }
  /** Someone rang at my home's door. */
  | { type: 'doorbell'; name: string }
  /** Another player of my world just got five stars. */
  | { type: 'wanted'; name: string };

/** Another player's home in my world: its owner, its door, its TV (position now). */
export interface RemoteHome {
  id: number;
  code: string;
  name: string;
  locked: boolean;
  tv: { id: string; time: number; playing: boolean } | null;
}

/** What the engine publishes about the ride (see PlayerPresence for the fields). */
export type RideState = Pick<PlayerPresence, 'x' | 'y' | 'z' | 'h' | 'sp' | 'b' | 'led' | 'dc' | 'm' | 'rg' | 'pw' | 'hl' | 'od' | 'ult' | 'st' | 'pi' | 'ro' | 'mu' | 'mt' | 'hk' | 'hn' | 'hh' | 'lk' | 'gr' | 'ph' | 'bd' | 'sb' | 'wl' | 'pc' | 'pt' | 'of'>;

/** A remote rider to draw now (same world), pose smoothed. */
export interface RemoteRide {
  key: string;
  name: string;
  color: string;
  friend: boolean;
  pose: { x: number; y: number; z: number; h: number; sp: number };
  p: PlayerPresence;
  /** Music out of their board: track, position (s) and when that position was received (local ms). */
  music?: { track: string; time: number; at: number };
  /** The police cars after them that their game runs (smoothed). */
  chase?: SharedChase[];
  /** The police officer on foot after them (smoothed as they are). */
  officer?: SharedOfficer;
}

/** The officer after another player: his place, whether he has them, and the time into the arrest (s, null before it). */
export interface SharedOfficer { x: number; y: number; z: number; heading: number; sink: number; holding: boolean; cuffT: number | null }

/** A police car after another player: its number in their game, its place. */
export interface SharedChase { id: number; x: number; z: number; heading: number; speed: number; siren: boolean }

interface Stored {
  pid: string;
  name: string;
  color: string;
  book: FriendBook;
  /** The player left the multiplayer: the game no longer goes online by itself. */
  offline: boolean;
  /** The "you are online" notice was shown. */
  welcomed: boolean;
  muted: string[];
  collide: boolean;
  music: boolean;
  /** Secret of this device for the gift mailbox (see server/gifts.ts). */
  giftKey: string;
}

const newGiftKey = () => `${rid()}${rid()}`.replace(/-/g, '');
const fresh = (defaultName: string): Stored => ({
  pid: rid(), name: defaultName, color: COLORS[Math.floor(Math.random() * COLORS.length)], book: emptyBook(), offline: false, welcomed: false, muted: [], collide: true, music: true,
  giftKey: newGiftKey(),
});

const COLORS = ['#5eead4', '#f472b6', '#fbbf24', '#a78bfa', '#60a5fa', '#34d399', '#fb923c', '#f87171'];
const storageKey = (account: string) => `TENZA_MP_V1_${(account || 'GUEST').toUpperCase()}`;
const rid = () => (crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

function load(account: string, defaultName: string): Stored {
  try {
    const raw = localStorage.getItem(storageKey(account));
    if (raw) {
      const s = JSON.parse(raw) as Partial<Stored>;
      if (typeof s.pid === 'string') {
        return {
          pid: s.pid,
          name: cleanName(s.name) || defaultName,
          color: typeof s.color === 'string' ? s.color : COLORS[0],
          book: {
            friends: Array.isArray(s.book?.friends) ? s.book!.friends.filter((f) => isFriendCode(f?.code)).map((f) => ({ code: f.code, name: cleanName(f.name) })) : [],
            outgoing: Array.isArray(s.book?.outgoing) ? s.book!.outgoing.filter(isFriendCode) : [],
            declined: Array.isArray(s.book?.declined) ? s.book!.declined.filter(isFriendCode) : [],
          },
          offline: s.offline === true,
          welcomed: s.welcomed === true,
          muted: Array.isArray(s.muted) ? s.muted.filter(isFriendCode).slice(0, 200) : [],
          collide: s.collide !== false,
          music: s.music !== false,
          giftKey: typeof s.giftKey === 'string' && s.giftKey.length >= 16 ? s.giftKey : newGiftKey(),
        };
      }
    }
  } catch {
    // storage blocked or corrupt: start fresh
  }
  return fresh(defaultName);
}

/** A world frame not renewed for this long no longer counts (ms). */
const FRAME_FRESH = 2500;
/** A host that sends no frame for this long is passed over for a while (ms). */
const HOST_SILENT = 4000;
const HOST_SKIP = 15000;
const CHAT_LOG = 60;

export class MultiplayerService {
  private account = '';
  private stored: Stored = { ...fresh('Rider'), pid: '' };
  private code = '';
  private world = PUBLIC_WORLD;
  private transport: Transport | null = null;
  private offs: (() => void)[] = [];
  private peers = new Map<string, { p: PlayerPresence; buf: RideBuffer; musicAt: number; tvAt: number; chase?: RecordBuffer; officer?: RideBuffer }>();
  /** Players with five stars (told once). */
  private mostWanted = new Set<string>();
  /** My home (id, door locked) and my TV now (video, position at `at`, playing). */
  private myHome: { id: number; locked: boolean } | null = null;
  private myTv: { i: string; p: number; s: boolean; at: number } | null = null;
  /** Doorbells I rang (pings in my presence), and the rings for me already heard. */
  private bellPings: { ping: string; until: number }[] = [];
  private bellSeq = 0;
  private bellsSeen = new Set<string>();
  /** Gifts I just sent (pings in my presence), and the pings for me already seen. */
  private giftPings: { ping: string; until: number }[] = [];
  private giftSeq = 0;
  private pingsSeen = new Set<string>();
  private snapshot: MpSnapshot;
  private listeners = new Set<() => void>();
  private eventFns = new Set<(e: MpEvent) => void>();
  private ride: RideState | null = null;
  private lastSent = 0;
  /** My board moved, was parked or picked up since the last presence sent (it goes out at once). */
  private boardDirty = false;
  private lastRideT = 0;
  private status: MpSnapshot['status'] = 'off';
  private announced = new Set<string>();
  private profileSig = '';
  /** When the world was entered: players already there are not announced one by one. */
  private quietUntil = 0;
  private waking = false;
  /** Stops waiting for the public server (see skipPublic). */
  private waitAbort: AbortController | null = null;
  /** Each connection attempt; a newer one (or a disconnect) makes the older one moot. */
  private attempt = 0;
  /** Page shown and game running (may host the shared world). */
  private active = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  /** When I entered my world (my clock). */
  private since = 0;
  // Chat
  private myChat: ChatLine[] = [];
  private chatLog: ChatEntry[] = [];
  private chatSeen = new Set<string>();
  private chatSent: number[] = [];
  private chatSeq = 0;
  // Shared world
  private frames = new Map<string, { w: WorldState; at: number }>();
  private myFrameAt = 0;
  /** World frame riding in my presence (transports without world frames). */
  private embedded: WorldState | null = null;
  private skipHost = new Map<string, number>();
  private hostWatch: { key: string; since: number } | null = null;
  private role: WorldRole = 'solo';
  private hostKey: string | null = null;

  /** `open` picks the way to reach the others (tests give their own). */
  constructor(private open: (choice: TransportChoice) => Promise<Transport> = openTransport) {
    this.snapshot = this.build();
  }

  // --- store for React ------------------------------------------------------
  getSnapshot = (): MpSnapshot => this.snapshot;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  onEvent(fn: (e: MpEvent) => void) {
    this.eventFns.add(fn);
    return () => this.eventFns.delete(fn);
  }
  private emit(e: MpEvent) {
    this.eventFns.forEach((f) => f(e));
  }
  private refresh() {
    this.snapshot = this.build();
    this.listeners.forEach((f) => f());
  }

  /** Profile, friends and auto-connect of this account (before connecting). */
  useAccount(account: string, defaultName: string) {
    if (account === this.account && this.stored.pid) return;
    if (this.transport) this.disconnect();
    this.account = account;
    this.stored = load(account, cleanName(defaultName) || 'Rider');
    this.code = friendCode(this.stored.pid);
    this.save(); // keeps a gift key made just now
    this.refresh();
  }

  private save() {
    try {
      localStorage.setItem(storageKey(this.account), JSON.stringify(this.stored));
    } catch {
      // storage unavailable: kept for this session only
    }
  }

  get connected() {
    return this.status === 'online';
  }

  // --- connection -----------------------------------------------------------
  async connect() {
    if (this.transport || this.status === 'connecting') return;
    this.status = 'connecting';
    this.waking = false;
    const attempt = ++this.attempt;
    const abort = (this.waitAbort = new AbortController());
    this.refresh();
    this.stored.offline = false;
    this.save();
    const t = await this.open({
      signal: abort.signal,
      onWaking: () => {
        if (this.waitAbort !== abort) return;
        this.waking = true;
        this.refresh();
      },
    });
    // Durable identity: the claude.ai account when there is one (the room
    // vouches for it, else the page tells it), so the friend code follows the
    // account; other tabs of this browser each count as a player of their own.
    const self = (await t.selfId()) ?? (t.kind === 'local' ? null : await claudeUserId());
    if (this.waitAbort === abort) {
      this.waitAbort = null;
      this.waking = false;
    }
    if (attempt !== this.attempt || this.status !== 'connecting') {
      t.close();
      this.refresh();
      return;
    }
    this.transport = t;
    if (self) this.code = friendCode(`u:${self}`);
    else if (t.kind === 'local') {
      let tab = '';
      try {
        tab = sessionStorage.getItem('TENZA_MP_TAB') || '';
        if (!tab) sessionStorage.setItem('TENZA_MP_TAB', (tab = rid()));
      } catch {
        tab = rid();
      }
      this.code = friendCode(`${this.stored.pid}:${tab}`);
    } else this.code = friendCode(this.stored.pid);
    this.offs.push(t.onStatus((c) => {
      this.status = c ? 'online' : 'offline';
      this.refresh();
    }));
    this.offs.push(t.onPeers((list) => this.onPeers(list)));
    if (t.onWorld) {
      this.offs.push(t.onWorld((peer, w) => {
        const ws = sanitizeWorld(w);
        if (ws) this.frames.set(peer, { w: ws, at: performance.now() });
      }));
    }
    this.status = 'online';
    this.since = Date.now();
    this.quietUntil = performance.now() + 2500;
    this.publish(true);
    if (!this.stored.welcomed) {
      this.stored.welcomed = true;
      this.save();
      this.emit({ type: 'welcome' });
    }
    this.refresh();
  }

  /** Stop waiting for the public server to wake up: play with what else is there. */
  skipPublic() {
    this.waitAbort?.abort();
  }

  disconnect(forget = false) {
    this.attempt++;
    this.waitAbort?.abort();
    this.waitAbort = null;
    this.waking = false;
    this.offs.forEach((f) => f());
    this.offs = [];
    this.transport?.close();
    this.transport = null;
    this.peers.clear();
    this.frames.clear();
    this.embedded = null;
    this.announced.clear();
    this.profileSig = '';
    this.status = 'off';
    this.role = 'solo';
    this.hostKey = null;
    if (forget) {
      // Left the multiplayer on purpose: solo from now on, even after a restart
      this.stored.offline = true;
      this.save();
    }
    this.refresh();
  }

  /** Page shown / hidden: a hidden game cannot run the shared world for the others. */
  setActive(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    this.publish(true);
  }

  // --- profile, world, friends ------------------------------------------------
  setName(name: string) {
    const n = cleanName(name);
    if (!n || n === this.stored.name) return;
    this.stored.name = n;
    this.save();
    this.publish(true);
    this.refresh();
  }
  setColor(color: string) {
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return;
    this.stored.color = color;
    this.save();
    this.publish(true);
    this.refresh();
  }
  setWorld(world: string) {
    if (!isWorld(world) || world === this.world) return;
    this.world = world;
    this.since = Date.now();
    this.announced.clear();
    this.chatLog = [];
    this.embedded = null;
    this.quietUntil = performance.now() + 2500;
    this.publish(true);
    this.refresh();
  }
  setCollide(on: boolean) {
    this.stored.collide = on;
    this.save();
    this.refresh();
  }
  /** Bumping into the other players (my side). */
  get collisionsOn() {
    return this.stored.collide;
  }
  setMusic(on: boolean) {
    this.stored.music = on;
    this.save();
    this.refresh();
  }
  /** Hearing the music of the other players' boards (not the muted players'). */
  get othersMusicOn() {
    return this.stored.music;
  }
  // --- gifts (see systems/Gifts, server/gifts.ts) ------------------------------------
  /** Who I am for the gift mailbox. */
  giftIdentity(): GiftIdentity {
    return {
      code: this.code,
      name: this.stored.name,
      key: this.stored.giftKey,
      // On the site my code is made from my durable id (secret): it proves the code again
      pid: this.code === friendCode(this.stored.pid) ? this.stored.pid : undefined,
    };
  }
  /** A gift was just sent to `code`: my presence says so for a minute (they pick it up at once). */
  pingGift(code: string) {
    if (!isFriendCode(code)) return;
    this.giftPings = [...this.giftPings.filter((g) => g.until > Date.now()), { ping: `${code}.${(++this.giftSeq).toString(36)}`, until: Date.now() + 60000 }].slice(-8);
    this.publish(true);
  }
  // --- homes (HoverHome: door, doorbell, TV watched together) -------------------------
  /** My home and whether its door is locked to the others (null: none). */
  setHome(id: number | null, locked: boolean) {
    const next = id === null ? null : { id, locked };
    if (next?.id === this.myHome?.id && next?.locked === this.myHome?.locked) return;
    this.myHome = next;
    this.publish(true);
  }
  /** My home TV (null: off): sent at once on a new video, a pause or a jump; the position follows with each presence. */
  setTv(tv: { id: string; time: number; playing: boolean } | null) {
    const now = performance.now();
    const old = this.myTv;
    this.myTv = tv ? { i: tv.id, p: tv.time, s: tv.playing, at: now } : null;
    const expected = old ? old.p + (old.s ? (now - old.at) / 1000 : 0) : 0;
    if (!old !== !tv || (old && tv && (old.i !== tv.id || old.s !== tv.playing || Math.abs(expected - tv.time) > 2))) this.publish(true);
  }
  /** Rings at a player's home door (that owner, online in my world, hears it). */
  ring(code: string, homeId: number) {
    if (!isFriendCode(code)) return;
    this.bellPings = [...this.bellPings.filter((g) => g.until > Date.now()), { ping: `${code}.${homeId}.${(++this.bellSeq).toString(36)}`, until: Date.now() + 30000 }].slice(-4);
    this.publish(true);
  }
  /** The other players' homes in my world (their owner online). */
  remoteHomes(now = performance.now()): RemoteHome[] {
    const out: RemoteHome[] = [];
    for (const { p, tvAt } of this.peers.values()) {
      if (p.world !== this.world || !p.hm) continue;
      const tv = p.tv ? { id: p.tv.i, time: p.tv.p + (p.tv.s ? Math.max(0, now - tvAt) / 1000 : 0), playing: p.tv.s === 1 } : null;
      out.push({ id: p.hm[0], code: p.code, name: p.name, locked: p.hm[1] === 1, tv });
    }
    return out;
  }
  isMuted(code: string) {
    return this.stored.muted.includes(code);
  }
  mute(code: string) {
    if (!isFriendCode(code) || this.stored.muted.includes(code)) return;
    this.stored.muted = [...this.stored.muted, code];
    this.chatLog = this.chatLog.filter((c) => c.code !== code);
    this.save();
    this.refresh();
  }
  unmute(code: string) {
    this.stored.muted = this.stored.muted.filter((c) => c !== code);
    this.save();
    this.refresh();
  }

  // --- chat -------------------------------------------------------------------
  /** Says a line to the players of my world. */
  sendChat(text: string): 'sent' | 'empty' | 'slow' | 'off' {
    const x = cleanChat(text);
    if (!x) return 'empty';
    if (!this.transport) return 'off';
    const now = Date.now();
    this.chatSent = this.chatSent.filter((t) => now - t < 20000);
    const last = this.chatSent[this.chatSent.length - 1] ?? 0;
    if (this.chatSent.length >= 5 || now - last < 1200) return 'slow';
    this.chatSent.push(now);
    const line: ChatLine = { i: `${(++this.chatSeq).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, x, t: now };
    this.myChat = [...this.myChat.filter((l) => now - l.t < CHAT_TTL), line].slice(-CHAT_KEEP);
    this.addChat({ key: `me:${line.i}`, code: this.code, name: this.stored.name, color: this.stored.color, text: x, at: performance.now(), me: true, friend: false, supporter: this.ride?.sb === 1 });
    this.emit({ type: 'chat', name: this.stored.name, text: x, me: true });
    this.publish(true);
    this.refresh();
    return 'sent';
  }

  private addChat(e: ChatEntry) {
    this.chatLog = [...this.chatLog, e].slice(-CHAT_LOG);
  }

  /** New lines of the players of my world (each line once). */
  private takeChat(p: PlayerPresence): boolean {
    if (p.world !== this.world || !p.chat.length) return false;
    let added = false;
    const friend = this.stored.book.friends.some((f) => f.code === p.code);
    for (const l of p.chat) {
      const k = `${p.code}:${l.i}`;
      if (this.chatSeen.has(k)) continue;
      this.chatSeen.add(k);
      if (this.stored.muted.includes(p.code)) continue;
      this.addChat({ key: k, code: p.code, name: p.name, color: p.color, text: l.x, at: performance.now(), me: false, friend, supporter: p.sb === 1 });
      this.emit({ type: 'chat', name: p.name, text: l.x, me: false });
      added = true;
    }
    if (this.chatSeen.size > 600) this.chatSeen = new Set([...this.chatSeen].slice(-300));
    return added;
  }
  private setBook(book: FriendBook) {
    if (book === this.stored.book) return;
    this.stored.book = book;
    this.save();
    this.publish(true);
    this.refresh();
  }
  requestFriend(code: string): 'sent' | 'self' | 'already' | 'invalid' {
    const c = code.trim().toUpperCase();
    if (!isFriendCode(c)) return 'invalid';
    if (c === this.code) return 'self';
    if (this.stored.book.friends.some((f) => f.code === c)) return 'already';
    // They asked me already: accepting is enough
    const asking = this.profiles().find((p) => p.code === c && p.req.includes(this.code));
    this.setBook(asking ? acceptFriend(this.stored.book, c, asking.name) : requestFriend(this.stored.book, c));
    return 'sent';
  }
  accept(code: string) {
    const p = this.profiles().find((x) => x.code === code);
    this.setBook(acceptFriend(this.stored.book, code, p?.name ?? ''));
    if (p) this.emit({ type: 'friend', name: p.name, code });
  }
  decline(code: string) {
    this.setBook(declineFriend(this.stored.book, code));
  }
  removeFriend(code: string) {
    this.setBook(removeFriend(this.stored.book, code));
  }
  cancelRequest(code: string) {
    this.setBook(cancelRequest(this.stored.book, code));
  }

  // --- peers --------------------------------------------------------------
  private profiles(): PeerProfile[] {
    return [...this.peers.values()].map(({ p }) => ({ code: p.code, name: p.name, req: p.req, acc: p.acc }));
  }

  private onPeers(list: PeerInfo[]) {
    const now = performance.now();
    const seen = new Set<string>();
    let chatAdded = false;
    for (const info of list) {
      const p = sanitizePresence(info.presence);
      // Not a player yet, or me in another tab
      if (!p || p.code === this.code) continue;
      // The claude.ai room vouches for who sent it: a code must match that id
      if (info.by && p.code !== friendCode(`u:${info.by}`)) continue;
      seen.add(info.peer);
      let e = this.peers.get(info.peer);
      if (!e) {
        e = { p, buf: new RideBuffer(), musicAt: now, tvAt: now };
        this.peers.set(info.peer, e);
        e.buf.push({ at: now, x: p.x, y: p.y, z: p.z, h: p.h, sp: p.sp });
      } else if (p.t !== e.p.t) e.buf.push({ at: now, x: p.x, y: p.y, z: p.z, h: p.h, sp: p.sp });
      // The police after them
      if (p.pc) {
        if (p.t !== e.p.t || !e.chase) (e.chase ??= new RecordBuffer(CHASE_LAYOUT, 12)).push(now, p.pc);
      } else e.chase = undefined;
      if (p.of) {
        if (p.t !== e.p.t || !e.officer) (e.officer ??= new RideBuffer()).push({ at: now, x: p.of[0], y: p.of[1], z: p.of[2], h: p.of[3], sp: p.of[4], c: p.of[6] });
      } else e.officer = undefined;
      if (p.wl === 5 && p.world === this.world && !this.mostWanted.has(info.peer)) this.emit({ type: 'wanted', name: p.name });
      if (p.wl === 5) this.mostWanted.add(info.peer);
      else this.mostWanted.delete(info.peer);
      if (p.mu !== e.p.mu || p.mt !== e.p.mt) e.musicAt = now;
      // (their TV's position is the one at sending: counted from when it arrived)
      if (p.tv && (p.tv.p !== e.p.tv?.p || p.tv.i !== e.p.tv?.i || p.tv.s !== e.p.tv?.s)) e.tvAt = now;
      // Someone rang at my door (once per ring), in my world
      if (this.myHome && p.world === this.world) {
        const rang = (p.bl || []).filter((b) => b.startsWith(`${this.code}.${this.myHome!.id}.`) && !this.bellsSeen.has(`${info.peer}:${b}`));
        if (rang.length) {
          for (const b of rang) this.bellsSeen.add(`${info.peer}:${b}`);
          if (this.bellsSeen.size > 500) this.bellsSeen.clear();
          this.emit({ type: 'doorbell', name: p.name });
        }
      }
      // A gift for me just sent by this player: pick it up now (once per ping)
      const mine = (p.gt || []).filter((g) => g.startsWith(`${this.code}.`) && !this.pingsSeen.has(`${info.peer}:${g}`));
      if (mine.length) {
        for (const g of mine) this.pingsSeen.add(`${info.peer}:${g}`);
        if (this.pingsSeen.size > 500) this.pingsSeen.clear();
        this.emit({ type: 'giftPing' });
      }
      e.p = p;
      if (this.takeChat(p)) chatAdded = true;
      // Transports without world frames: the frame rides in the host's presence
      if (p.ws && this.frames.get(info.peer)?.w.s !== p.ws.s) this.frames.set(info.peer, { w: p.ws, at: now });
    }
    for (const k of [...this.peers.keys()]) {
      if (seen.has(k)) continue;
      this.peers.delete(k);
      this.frames.delete(k);
      this.mostWanted.delete(k);
    }

    // Friends: my requests they accepted, names
    const { book, added } = reconcile(this.stored.book, this.code, this.profiles());
    if (book !== this.stored.book) {
      this.stored.book = book;
      this.save();
      for (const f of added) this.emit({ type: 'friend', name: f.name, code: f.code });
    }
    // Only profile-level changes reach React (and re-publish my req / acc)
    const sig = JSON.stringify([...this.peers].map(([k, { p }]) => [k, p.code, p.name, p.color, p.world, p.req, p.acc, p.b, p.wl]).sort()) + this.stored.book.friends.length + this.stored.book.outgoing.join();
    if (sig !== this.profileSig) {
      this.announce();
      this.profileSig = sig;
      this.publish(true);
      this.refresh();
    } else if (chatAdded) this.refresh();
  }

  /** Notifications: requests received, players joining / leaving my world, friends coming online. */
  private announce() {
    const now = new Set<string>();
    const quiet = performance.now() < this.quietUntil;
    const friends = new Set(this.stored.book.friends.map((f) => f.code));
    for (const req of incomingRequests(this.stored.book, this.code, this.profiles())) {
      const k = `req:${req.code}`;
      now.add(k);
      if (!this.announced.has(k)) this.emit({ type: 'request', name: req.name, code: req.code });
    }
    for (const { p } of this.peers.values()) {
      const friend = friends.has(p.code);
      if (friend) {
        const k = `on:${p.code}`;
        now.add(k);
        if (!this.announced.has(k) && p.world !== this.world && !quiet) this.emit({ type: 'friendOnline', name: p.name });
      }
      if (p.world === this.world) {
        const k = `in:${p.code}`;
        now.add(k);
        if (!this.announced.has(k) && !quiet) this.emit({ type: 'joined', name: p.name, friend });
      }
    }
    for (const k of this.announced) {
      if (now.has(k) || !k.startsWith('in:')) continue;
      const code = k.slice(3);
      const f = this.stored.book.friends.find((x) => x.code === code);
      this.emit({ type: 'left', name: f?.name ?? code, friend: Boolean(f) });
    }
    this.announced = now;
  }

  // --- ride -----------------------------------------------------------------
  /** Called by the engine every frame; sent about 12 times a second while moving. */
  publishRide(r: RideState) {
    // A honk is heard at once (not with the next position), and stops at once when let go
    const honked = (r.hn !== undefined && r.hn !== this.ride?.hn) || (r.hh ?? 0) !== (this.ride?.hh ?? 0);
    // (my board flying back to me, or just parked / picked up: the others see it at once)
    const prev = this.ride?.bd;
    if (Boolean(r.bd) !== Boolean(prev) || (r.bd && prev && Math.hypot(r.bd[0] - prev[0], r.bd[1] - prev[1], r.bd[2] - prev[2]) > 0.02)) this.boardDirty = true;
    if (r.wl !== this.ride?.wl || Boolean(r.of) !== Boolean(this.ride?.of)) this.boardDirty = true;
    this.ride = r;
    if (!this.transport) return;
    const now = performance.now();
    if (honked) {
      this.publish(true);
      return;
    }
    const moving = Math.abs(r.sp) > 0.05 || r.rg === 1 || this.boardDirty || Boolean(r.pc?.length) || Boolean(r.of);
    // Hosting over a transport without world frames: my presence carries the
    // world, so it goes out a little less often
    const every = this.embedded ? 200 : moving ? 83 : 1000;
    if (now - this.lastSent >= every) this.publish(false);
  }

  private publish(profileChanged: boolean) {
    if (!this.transport) return;
    const now = performance.now();
    if (!profileChanged && now - this.lastSent < 60) return;
    this.lastSent = now;
    this.boardDirty = false;
    const r = this.ride;
    if (r) this.lastRideT = Date.now();
    const f = presenceFriendFields(this.stored.book, this.code, this.profiles());
    const p: PlayerPresence = {
      v: PROTOCOL_VERSION, code: this.code, name: this.stored.name, color: this.stored.color, world: this.world,
      x: r2(r?.x ?? 0), y: r2(r?.y ?? 0), z: r2(r?.z ?? 0), h: r3(r?.h ?? 0), sp: r2(r?.sp ?? 0),
      b: r?.b ?? 0, led: r?.led ?? '#00e0ff', dc: r?.dc ?? 'standard',
      m: r?.m ?? 1, rg: r?.rg ?? 0, pw: r?.pw ?? 1, hl: r?.hl ?? 0, od: r?.od ?? 0, ult: r?.ult ?? 0,
      st: r2(r?.st ?? 0), pi: r2(r?.pi ?? 0), ro: r2(r?.ro ?? 0),
      t: this.lastRideT, req: f.req, acc: f.acc,
      act: this.active ? 1 : 0, since: this.since,
      chat: this.myChat.filter((l) => Date.now() - l.t < CHAT_TTL),
    };
    const pings = this.giftPings.filter((g) => g.until > Date.now());
    if (pings.length) p.gt = pings.map((g) => g.ping);
    if (r?.mu) {
      p.mu = r.mu;
      p.mt = Math.round((r.mt ?? 0) * 10) / 10;
    }
    if (r?.hk && r.hn !== undefined) {
      p.hk = r.hk;
      p.hn = r.hn;
      p.hh = r.hh ?? 0;
    }
    if (r?.lk) p.lk = r.lk;
    if (r?.gr) p.gr = r.gr;
    if (r?.ph === 1) p.ph = 1;
    if (r?.sb === 1) p.sb = 1;
    if (r?.wl) p.wl = r.wl;
    if (r?.pc?.length) p.pc = r.pc;
    if (r?.pt?.length) p.pt = r.pt;
    if (r?.of) p.of = [r2(r.of[0]), r2(r.of[1]), r2(r.of[2]), r3(r.of[3]), r2(r.of[4]), r.of[5], r2(r.of[6])];
    if (r?.bd) p.bd = [r2(r.bd[0]), r2(r.bd[1]), r2(r.bd[2]), r3(r.bd[3]), r2(r.bd[4])];
    if (this.myHome) p.hm = [this.myHome.id, this.myHome.locked ? 1 : 0];
    if (this.myTv) p.tv = { i: this.myTv.i, p: Math.round((this.myTv.p + (this.myTv.s ? (now - this.myTv.at) / 1000 : 0)) * 10) / 10, s: this.myTv.s ? 1 : 0 };
    const bells = this.bellPings.filter((g) => g.until > Date.now());
    if (bells.length) p.bl = bells.map((g) => g.ping);
    if (this.embedded && this.role === 'host') p.ws = this.embedded;
    this.transport.setPresence(p);
  }

  // --- shared world (traffic and NPCs) -----------------------------------------
  /**
   * Who runs the traffic and the NPCs of my world, called by the engine each
   * frame: alone in my world (solo), me for everyone (host), or another
   * player whose frames I show (follower, with the latest frame). The player
   * who has been in the world the longest hosts; one already sending frames
   * keeps hosting while active (a newcomer never takes over); a host that
   * sends nothing for a while is passed over. `away`: players in another of
   * the game's worlds (data/worlds), who share theirs.
   */
  updateWorld(now = performance.now(), away: ReadonlySet<string> = NOBODY): { role: WorldRole; frame: { w: WorldState; at: number } | null } {
    let role: WorldRole = 'solo';
    let hostKey: string | null = null;
    if (this.transport && this.status === 'online') {
      for (let guard = 0; guard < 8; guard++) {
        const cands: { key: string; since: number; code: string; sending: boolean }[] = [];
        let others = 0;
        for (const [key, { p }] of this.peers) {
          if (p.world !== this.world || away.has(key)) continue;
          others++;
          if (!p.act || (this.skipHost.get(key) ?? 0) > now) continue;
          const f = this.frames.get(key);
          cands.push({ key, since: p.since || Number.MAX_SAFE_INTEGER, code: p.code, sending: Boolean(f) && now - f!.at < FRAME_FRESH });
        }
        if (!others) break;
        if (this.active) cands.push({ key: 'me', since: this.since, code: this.code, sending: now - this.myFrameAt < FRAME_FRESH });
        if (!cands.length) break;
        const pool = cands.some((c) => c.sending) ? cands.filter((c) => c.sending) : cands;
        pool.sort((a, b) => a.since - b.since || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
        const host = pool[0];
        if (host.key === 'me') {
          role = 'host';
          break;
        }
        // Following: a host that stays silent is passed over for a while
        if (!this.hostWatch || this.hostWatch.key !== host.key) this.hostWatch = { key: host.key, since: now };
        const last = Math.max(this.frames.get(host.key)?.at ?? 0, this.hostWatch.since);
        if (now - last > HOST_SILENT) {
          this.skipHost.set(host.key, now + HOST_SKIP);
          this.hostWatch = null;
          continue;
        }
        role = 'follower';
        hostKey = host.key;
        break;
      }
    }
    if (role !== 'host') this.embedded = null;
    if (role !== this.role || hostKey !== this.hostKey) {
      this.role = role;
      this.hostKey = hostKey;
      this.refresh();
    }
    return { role, frame: hostKey ? this.frames.get(hostKey) ?? null : null };
  }

  /** Hosting: the traffic and NPCs for the other players of my world. */
  publishWorld(w: WorldState) {
    if (!this.transport || this.role !== 'host') return;
    this.myFrameAt = performance.now();
    if (this.transport.sendWorld) this.transport.sendWorld(w);
    else this.embedded = w;
  }

  /** Room for a frame on this transport (bytes of JSON). */
  get worldBudget(): number {
    return this.transport?.sendWorld ? 14000 : 2800;
  }

  /** Riders of my world to draw at local time `now` (ms), smoothed. */
  remoteRides(now: number): RemoteRide[] {
    const friends = new Set(this.stored.book.friends.map((f) => f.code));
    const out: RemoteRide[] = [];
    for (const [key, { p, buf, musicAt, chase, officer }] of this.peers) {
      if (p.world !== this.world) continue;
      const pose = buf.sample(now);
      if (!pose) continue;
      const music = p.mu && p.pw ? { track: p.mu, time: p.mt ?? 0, at: musicAt } : undefined;
      const o = officer?.sample(now);
      out.push({ key, name: p.name, color: p.color, friend: friends.has(p.code), pose, p, music, officer: o ? { x: o.x, y: o.y, z: o.z, heading: o.h, sink: 0, holding: p.of?.[5] === 1, cuffT: (o.c ?? -1) < 0 ? null : o.c! } : undefined, chase: chase && [...chase.sample(now).values()].map((c) => ({ id: c[0], x: c[1] / 10, z: c[2] / 10, heading: c[3] / 1000, speed: c[4] / 10, siren: c[5] === 1 })) });
    }
    return out;
  }

  /** Latest known position of a player (map, "go to"). */
  positionOf(code: string): { x: number; z: number; world: string } | null {
    for (const { p } of this.peers.values()) if (p.code === code) return { x: p.x, z: p.z, world: p.world };
    return null;
  }

  private build(): MpSnapshot {
    const friendsSet = new Set(this.stored.book.friends.map((f) => f.code));
    const byCode = new Map<string, PlayerPresence>();
    const players: RemotePlayer[] = [];
    for (const [key, { p }] of this.peers) {
      byCode.set(p.code, p);
      players.push({ key, code: p.code, name: p.name, color: p.color, world: p.world, friend: friendsSet.has(p.code), sameWorld: p.world === this.world, boardId: p.b, supporter: p.sb === 1, stars: p.wl ?? 0 });
    }
    players.sort((a, b) => Number(b.friend) - Number(a.friend) || a.name.localeCompare(b.name));
    return {
      status: this.status,
      mode: this.transport?.kind ?? null,
      waking: this.waking,
      me: { code: this.code, name: this.stored.name, color: this.stored.color, world: this.world },
      players,
      friends: this.stored.book.friends.map((f) => ({ ...f, online: byCode.has(f.code), world: byCode.get(f.code)?.world ?? null })),
      incoming: incomingRequests(this.stored.book, this.code, this.profiles()).map((p) => ({ code: p.code, name: p.name })),
      outgoing: this.stored.book.outgoing,
      autoConnect: !this.stored.offline,
      chat: this.chatLog,
      muted: this.stored.muted,
      collide: this.stored.collide,
      music: this.stored.music,
      role: this.role,
      hostName: this.hostKey ? this.peers.get(this.hostKey)?.p.name ?? null : null,
      inWorld: players.filter((p) => p.sameWorld).length,
    };
  }
}

export const mp = new MultiplayerService();
