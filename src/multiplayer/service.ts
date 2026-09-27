// Multiplayer service (outside React, like the telemetry store): connects
// through the best transport, publishes this player's presence, keeps the
// other players (profile + smoothed ride), the friends and the requests.
// React reads `getSnapshot()` (changes only when a profile, a world, a
// friendship or a request changes, never on each position); the 3D engine
// publishes the ride with `publishRide` and draws the others from
// `remoteRides`.
import {
  PROTOCOL_VERSION, PUBLIC_WORLD, cleanName, friendCode, isFriendCode, isWorld, r2, r3, sanitizePresence, type PlayerPresence,
} from './protocol';
import {
  acceptFriend, cancelRequest, declineFriend, emptyBook, incomingRequests, presenceFriendFields, reconcile, removeFriend, requestFriend,
  type Friend, type FriendBook, type PeerProfile,
} from './friends';
import { RideBuffer } from './interp';
import { claudeUserId, openTransport, type PeerInfo, type Transport, type TransportChoice, type TransportKind } from './transports';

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
  autoConnect: boolean;
}

export type MpEvent =
  | { type: 'request'; name: string; code: string }
  | { type: 'friend'; name: string; code: string }
  | { type: 'joined'; name: string; friend: boolean }
  | { type: 'left'; name: string; friend: boolean }
  | { type: 'friendOnline'; name: string };

/** What the engine publishes about the ride (see PlayerPresence for the fields). */
export type RideState = Pick<PlayerPresence, 'x' | 'y' | 'z' | 'h' | 'sp' | 'b' | 'led' | 'dc' | 'm' | 'rg' | 'pw' | 'hl' | 'od' | 'ult' | 'st' | 'pi' | 'ro'>;

/** A remote rider to draw now (same world), pose smoothed. */
export interface RemoteRide {
  key: string;
  name: string;
  color: string;
  friend: boolean;
  pose: { x: number; y: number; z: number; h: number; sp: number };
  p: PlayerPresence;
}

interface Stored {
  pid: string;
  name: string;
  color: string;
  book: FriendBook;
  auto: boolean;
}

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
          auto: Boolean(s.auto),
        };
      }
    }
  } catch {
    // storage blocked or corrupt: start fresh
  }
  return { pid: rid(), name: defaultName, color: COLORS[Math.floor(Math.random() * COLORS.length)], book: emptyBook(), auto: false };
}

export class MultiplayerService {
  private account = '';
  private stored: Stored = { pid: '', name: 'Rider', color: COLORS[0], book: emptyBook(), auto: false };
  private code = '';
  private world = PUBLIC_WORLD;
  private transport: Transport | null = null;
  private offs: (() => void)[] = [];
  private peers = new Map<string, { p: PlayerPresence; buf: RideBuffer }>();
  private snapshot: MpSnapshot;
  private listeners = new Set<() => void>();
  private eventFns = new Set<(e: MpEvent) => void>();
  private ride: RideState | null = null;
  private lastSent = 0;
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
    this.stored.auto = true;
    this.save();
    this.offs.push(t.onStatus((c) => {
      this.status = c ? 'online' : 'offline';
      this.refresh();
    }));
    this.offs.push(t.onPeers((list) => this.onPeers(list)));
    this.status = 'online';
    this.quietUntil = performance.now() + 2500;
    this.publish(true);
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
    this.announced.clear();
    this.profileSig = '';
    this.status = 'off';
    if (forget) {
      this.stored.auto = false;
      this.save();
    }
    this.refresh();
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
    this.announced.clear();
    this.quietUntil = performance.now() + 2500;
    this.publish(true);
    this.refresh();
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
    for (const info of list) {
      const p = sanitizePresence(info.presence);
      // Not a player yet, or me in another tab
      if (!p || p.code === this.code) continue;
      // The claude.ai room vouches for who sent it: a code must match that id
      if (info.by && p.code !== friendCode(`u:${info.by}`)) continue;
      seen.add(info.peer);
      let e = this.peers.get(info.peer);
      if (!e) {
        e = { p, buf: new RideBuffer() };
        this.peers.set(info.peer, e);
        e.buf.push({ at: now, x: p.x, y: p.y, z: p.z, h: p.h, sp: p.sp });
      } else if (p.t !== e.p.t) e.buf.push({ at: now, x: p.x, y: p.y, z: p.z, h: p.h, sp: p.sp });
      e.p = p;
    }
    for (const k of [...this.peers.keys()]) if (!seen.has(k)) this.peers.delete(k);

    // Friends: my requests they accepted, names
    const { book, added } = reconcile(this.stored.book, this.code, this.profiles());
    if (book !== this.stored.book) {
      this.stored.book = book;
      this.save();
      for (const f of added) this.emit({ type: 'friend', name: f.name, code: f.code });
    }
    // Only profile-level changes reach React (and re-publish my req / acc)
    const sig = JSON.stringify([...this.peers].map(([k, { p }]) => [k, p.code, p.name, p.color, p.world, p.req, p.acc, p.b]).sort()) + this.stored.book.friends.length + this.stored.book.outgoing.join();
    if (sig !== this.profileSig) {
      this.announce();
      this.profileSig = sig;
      this.publish(true);
      this.refresh();
    }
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
    this.ride = r;
    if (!this.transport) return;
    const now = performance.now();
    const moving = Math.abs(r.sp) > 0.05 || r.rg === 1;
    if (now - this.lastSent >= (moving ? 83 : 1000)) this.publish(false);
  }

  private publish(profileChanged: boolean) {
    if (!this.transport) return;
    const now = performance.now();
    if (!profileChanged && now - this.lastSent < 60) return;
    this.lastSent = now;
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
    };
    this.transport.setPresence(p);
  }

  /** Riders of my world to draw at local time `now` (ms), smoothed. */
  remoteRides(now: number): RemoteRide[] {
    const friends = new Set(this.stored.book.friends.map((f) => f.code));
    const out: RemoteRide[] = [];
    for (const [key, { p, buf }] of this.peers) {
      if (p.world !== this.world) continue;
      const pose = buf.sample(now);
      if (pose) out.push({ key, name: p.name, color: p.color, friend: friends.has(p.code), pose, p });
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
      players.push({ key, code: p.code, name: p.name, color: p.color, world: p.world, friend: friendsSet.has(p.code), sameWorld: p.world === this.world, boardId: p.b });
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
      autoConnect: this.stored.auto,
    };
  }
}

export const mp = new MultiplayerService();
