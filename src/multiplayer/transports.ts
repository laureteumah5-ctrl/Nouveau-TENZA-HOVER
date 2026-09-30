// Ways to reach the other players. All of them carry the same thing: each
// player's presence object (see protocol.ts), kept current, handed to
// newcomers and dropped when a player leaves.
// - public: the game's public server (tenza-hover.onrender.com): everyone who
//   plays online meets there, from the site or the claude.ai page, without
//   any account;
// - server: the WebSocket relay of the game's own server (npm run dev /
//   npm start), for every browser that opens the game on that server;
// - room: the claude.ai page's live room: everyone who has the page open,
//   signed in and admitted by claude.ai (when the public server is out of reach);
// - local: the other tabs of this browser (BroadcastChannel), always there.

export interface PeerInfo {
  /** One open game (a tab), stable while it stays open. */
  peer: string;
  /** Durable id vouched for by the platform (room only), else null. */
  by: string | null;
  isMe: boolean;
  presence: unknown;
}

export type TransportKind = 'public' | 'server' | 'room' | 'local';

/** The game's public site and its relay: everyone playing online meets there, no account needed. */
export const PUBLIC_SITE_URL = 'https://tenza-hover.onrender.com';
export const PUBLIC_RELAY_URL = 'wss://tenza-hover.onrender.com/mp';
/** A free server that has been asleep takes up to about a minute to wake up. */
const WAKE_TIMEOUT = 70000;

export interface Transport {
  readonly kind: TransportKind;
  /** This player's durable id when the transport knows it (claude.ai user id). */
  selfId(): Promise<string | null>;
  setPresence(p: object): void;
  onPeers(fn: (peers: PeerInfo[]) => void): () => void;
  onStatus(fn: (connected: boolean) => void): () => void;
  /**
   * World frames (shared traffic and NPCs from the player hosting a world),
   * sent to all the others as they come, never kept. Absent: the transport
   * only carries presence (the frame then rides in the host's presence).
   */
  sendWorld?(w: object): void;
  onWorld?(fn: (peer: string, w: unknown) => void): () => void;
  close(): void;
}

// ---------------------------------------------------------------------------
// claude.ai room
// ---------------------------------------------------------------------------
interface RoomApi {
  presence(p: Record<string, unknown>): Promise<void>;
  onPeers(h: (c: { peers: readonly { peer: string; by: string | null; isMe: boolean; sameTab: boolean; presence: unknown }[] }) => void, e?: (err: unknown) => void): () => void;
  onConnection(h: (c: boolean) => void, e?: (err: unknown) => void): () => void;
}
interface UserApi {
  id(): Promise<string | null>;
}

export class RoomTransport implements Transport {
  readonly kind = 'room' as const;
  private offs: (() => void)[] = [];
  constructor(private room: RoomApi, private user: UserApi | null) {}
  async selfId() {
    try {
      return this.user ? await this.user.id() : null;
    } catch {
      return null;
    }
  }
  setPresence(p: object) {
    this.room.presence(p as Record<string, unknown>).catch(() => undefined);
  }
  onPeers(fn: (peers: PeerInfo[]) => void) {
    const off = this.room.onPeers((c) => fn(c.peers.filter((p) => !(p.isMe && p.sameTab)).map((p) => ({ peer: p.peer, by: p.by, isMe: p.isMe, presence: p.presence }))), () => fn([]));
    this.offs.push(off);
    return off;
  }
  onStatus(fn: (connected: boolean) => void) {
    const off = this.room.onConnection(fn, () => fn(false));
    this.offs.push(off);
    return off;
  }
  close() {
    this.room.presence({ v: null, code: null }).catch(() => undefined);
    this.offs.forEach((f) => f());
    this.offs = [];
  }
}

// ---------------------------------------------------------------------------
// Game server relay (WebSocket /mp)
// ---------------------------------------------------------------------------
export interface OpenOptions {
  kind?: 'server' | 'public';
  /** Give up after this long (ms) without an answer. */
  timeout?: number;
  /** Called when the answer is slow (a sleeping server waking up). */
  onSlow?: () => void;
  /** A sleeping server may refuse while it wakes up: nudge it and try again until `timeout`. */
  wake?: boolean;
  signal?: AbortSignal;
}

/** https://host of a ws(s)://host/... address. */
const httpOrigin = (url: string) => url.replace(/^ws/, 'http').replace(/^(https?:\/\/[^/]+).*$/, '$1');

export class ServerTransport implements Transport {
  readonly kind: 'server' | 'public';
  private ws: WebSocket | null = null;
  private peers = new Map<string, unknown>();
  private peerFns = new Set<(p: PeerInfo[]) => void>();
  private statusFns = new Set<(c: boolean) => void>();
  private worldFns = new Set<(peer: string, w: unknown) => void>();
  private last: object | null = null;
  private closed = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private constructor(private url: string, kind: 'server' | 'public') {
    this.kind = kind;
  }

  /**
   * Connects, or rejects when there is no relay at `url`: refused, blocked by
   * the page's security policy, cancelled, or no answer within `timeout` ms.
   */
  static open(url: string, opts: OpenOptions = {}): Promise<ServerTransport> {
    const t = new ServerTransport(url, opts.kind ?? 'server');
    const origin = httpOrigin(url);
    const deadline = Date.now() + (opts.timeout ?? 2500);
    return new Promise((resolve, reject) => {
      let ws: WebSocket | null = null;
      let again: ReturnType<typeof setTimeout> | undefined;
      let slowSaid = false;
      let nudged = false;
      const saySlow = () => {
        if (slowSaid) return;
        slowSaid = true;
        opts.onSlow?.();
      };
      const drop = () => {
        if (!ws) return;
        ws.onopen = ws.onerror = ws.onclose = null;
        try {
          ws.close();
        } catch {
          // already closed
        }
        ws = null;
      };
      const cleanup = () => {
        clearTimeout(fail);
        clearTimeout(slow);
        clearTimeout(again);
        opts.signal?.removeEventListener('abort', onAbort);
        if (typeof document !== 'undefined') document.removeEventListener('securitypolicyviolation', onCsp);
      };
      const giveUp = (why: string) => {
        cleanup();
        drop();
        reject(new Error(why));
      };
      const onAbort = () => giveUp('cancelled');
      // The page may not be allowed to reach that server at all: no waiting then
      const onCsp = (e: SecurityPolicyViolationEvent) => {
        const blocked = (e.blockedURI || '').replace(/^ws/, 'http');
        if (blocked.startsWith(origin)) giveUp('blocked');
      };
      const attempt = () => {
        let cur: WebSocket;
        try {
          cur = new WebSocket(url);
        } catch {
          giveUp('no relay');
          return;
        }
        ws = cur;
        cur.onopen = () => {
          cleanup();
          cur.onerror = cur.onclose = null;
          t.attach(cur);
          resolve(t);
        };
        cur.onerror = () => {
          drop();
          if (!opts.wake || Date.now() + 3000 > deadline) {
            giveUp('no relay');
            return;
          }
          // Refused while it wakes up: wake it with a plain request, then try again
          saySlow();
          if (!nudged) {
            nudged = true;
            fetch(`${origin}/api/health`, { mode: 'no-cors', cache: 'no-store' }).catch(() => undefined);
          }
          again = setTimeout(attempt, 3000);
        };
      };
      const fail = setTimeout(() => giveUp('timeout'), opts.timeout ?? 2500);
      const slow = setTimeout(saySlow, 2500);
      if (opts.signal?.aborted) {
        giveUp('cancelled');
        return;
      }
      opts.signal?.addEventListener('abort', onAbort);
      if (typeof document !== 'undefined') document.addEventListener('securitypolicyviolation', onCsp);
      attempt();
    });
  }

  private attach(ws: WebSocket) {
    this.ws = ws;
    this.retry = 0;
    this.statusFns.forEach((f) => f(true));
    if (this.last) this.send({ t: 'p', p: this.last });
    ws.onmessage = (e) => {
      let msg: { t?: string; peer?: string; p?: unknown; w?: unknown; peers?: { peer: string; p: unknown }[] };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (msg.t === 'w' && typeof msg.peer === 'string') {
        for (const f of this.worldFns) f(msg.peer, msg.w);
        return;
      }
      if (msg.t === 'state' && Array.isArray(msg.peers)) {
        this.peers.clear();
        for (const x of msg.peers) if (typeof x.peer === 'string') this.peers.set(x.peer, x.p);
      } else if (msg.t === 'p' && typeof msg.peer === 'string') this.peers.set(msg.peer, msg.p);
      else if (msg.t === 'bye' && typeof msg.peer === 'string') this.peers.delete(msg.peer);
      else return;
      this.emitPeers();
    };
    ws.onclose = () => {
      this.ws = null;
      this.peers.clear();
      this.emitPeers();
      this.statusFns.forEach((f) => f(false));
      if (!this.closed) this.reconnect();
    };
  }

  private reconnect() {
    const delay = Math.min(15000, 1000 * 2 ** this.retry++);
    this.timer = setTimeout(() => {
      if (this.closed) return;
      const ws = new WebSocket(this.url);
      ws.onopen = () => this.attach(ws);
      ws.onerror = () => undefined;
      ws.onclose = () => {
        if (!this.closed && this.ws !== ws) this.reconnect();
      };
    }, delay);
  }

  private emitPeers() {
    const list: PeerInfo[] = [...this.peers].map(([peer, presence]) => ({ peer, by: null, isMe: false, presence }));
    this.peerFns.forEach((f) => f(list));
  }

  private send(m: object) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  async selfId() {
    return null;
  }
  setPresence(p: object) {
    this.last = p;
    this.send({ t: 'p', p });
  }
  sendWorld(w: object) {
    this.send({ t: 'w', w });
  }
  onWorld(fn: (peer: string, w: unknown) => void) {
    this.worldFns.add(fn);
    return () => this.worldFns.delete(fn);
  }
  onPeers(fn: (peers: PeerInfo[]) => void) {
    this.peerFns.add(fn);
    return () => this.peerFns.delete(fn);
  }
  onStatus(fn: (connected: boolean) => void) {
    this.statusFns.add(fn);
    fn(Boolean(this.ws));
    return () => this.statusFns.delete(fn);
  }
  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.peerFns.clear();
    this.statusFns.clear();
    this.worldFns.clear();
  }
}

// ---------------------------------------------------------------------------
// Other tabs of this browser
// ---------------------------------------------------------------------------
export class LocalTransport implements Transport {
  readonly kind = 'local' as const;
  private ch: BroadcastChannel;
  private id = Math.random().toString(36).slice(2, 10);
  private peers = new Map<string, { p: unknown; seen: number }>();
  private peerFns = new Set<(p: PeerInfo[]) => void>();
  private worldFns = new Set<(peer: string, w: unknown) => void>();
  private last: object | null = null;
  private beat: ReturnType<typeof setInterval>;

  constructor(name = 'tenza-hover-mp') {
    this.ch = new BroadcastChannel(name);
    this.ch.onmessage = (e) => {
      const m = e.data as { t?: string; peer?: string; p?: unknown; w?: unknown };
      if (!m || typeof m.peer !== 'string' || m.peer === this.id) return;
      if (m.t === 'w') {
        for (const f of this.worldFns) f(m.peer, m.w);
        return;
      }
      if (m.t === 'hi') {
        if (this.last) this.ch.postMessage({ t: 'p', peer: this.id, p: this.last });
        return;
      }
      if (m.t === 'p') this.peers.set(m.peer, { p: m.p, seen: Date.now() });
      else if (m.t === 'bye') this.peers.delete(m.peer);
      else return;
      this.emitPeers();
    };
    this.ch.postMessage({ t: 'hi', peer: this.id });
    // Keep-alive (presence re-sent) and pruning of closed tabs
    this.beat = setInterval(() => {
      if (this.last) this.ch.postMessage({ t: 'p', peer: this.id, p: this.last });
      const now = Date.now();
      let changed = false;
      for (const [k, v] of this.peers) if (now - v.seen > 4000) { this.peers.delete(k); changed = true; }
      if (changed) this.emitPeers();
    }, 1000);
    window.addEventListener('pagehide', this.bye);
  }

  private bye = () => this.ch.postMessage({ t: 'bye', peer: this.id });

  private emitPeers() {
    const list: PeerInfo[] = [...this.peers].map(([peer, v]) => ({ peer, by: null, isMe: false, presence: v.p }));
    this.peerFns.forEach((f) => f(list));
  }

  async selfId() {
    return null;
  }
  setPresence(p: object) {
    this.last = p;
    this.ch.postMessage({ t: 'p', peer: this.id, p });
  }
  sendWorld(w: object) {
    this.ch.postMessage({ t: 'w', peer: this.id, w });
  }
  onWorld(fn: (peer: string, w: unknown) => void) {
    this.worldFns.add(fn);
    return () => this.worldFns.delete(fn);
  }
  onPeers(fn: (peers: PeerInfo[]) => void) {
    this.peerFns.add(fn);
    return () => this.peerFns.delete(fn);
  }
  onStatus(fn: (connected: boolean) => void) {
    fn(true);
    return () => undefined;
  }
  close() {
    this.bye();
    clearInterval(this.beat);
    window.removeEventListener('pagehide', this.bye);
    this.ch.close();
    this.peerFns.clear();
    this.worldFns.clear();
  }
}

export interface TransportChoice {
  /** The public server is waking up (slow answer). */
  onWaking?: () => void;
  /** Stop waiting for the public server (go on with the next way). */
  signal?: AbortSignal;
  /** Public server to try (null: none); default PUBLIC_RELAY_URL, or the one saved under TENZA_MP_RELAY. */
  publicRelay?: string | null;
}

type ClaudeWindow = { claude?: { use?: (n: string) => Promise<unknown> } };

function publicRelayUrl(opt: string | null | undefined): string | null {
  if (opt !== undefined) return opt;
  try {
    const saved = localStorage.getItem('TENZA_MP_RELAY');
    if (saved !== null) return /^wss?:\/\//.test(saved) ? saved : null;
  } catch {
    // storage blocked: default server
  }
  return PUBLIC_RELAY_URL;
}

// When the public server could not be reached from this page (blocked, or no
// answer at all), the next tries wait less before going on without it.
const MISS_KEY = 'TENZA_MP_PUBLIC_MISS';
const MISS_MEMORY = 12 * 3600 * 1000;
const MISS_TIMEOUT = 12000;
function missedRecently(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(MISS_KEY) || 0) < MISS_MEMORY;
  } catch {
    return false;
  }
}
function rememberMiss(missed: boolean) {
  try {
    if (missed) localStorage.setItem(MISS_KEY, String(Date.now()));
    else localStorage.removeItem(MISS_KEY);
  } catch {
    // storage blocked: nothing remembered
  }
}

/** The claude.ai account id of the viewer (claude.ai page only), for a friend code that follows the account. */
export async function claudeUserId(): Promise<string | null> {
  const w = window as unknown as ClaudeWindow;
  if (!w.claude || typeof w.claude.use !== 'function') return null;
  try {
    const user = (await w.claude.use('user')) as UserApi | null;
    return user ? await user.id() : null;
  } catch {
    return null;
  }
}

/**
 * Best way to reach other players here:
 * 1. on the game's own server (npm run dev / npm start / the public site): its relay;
 * 2. elsewhere (claude.ai page, other copies): the public server, so that
 *    everyone meets, waiting for it to wake up if it sleeps;
 * 3. on the claude.ai page: its live room (signed-in viewers);
 * 4. the other tabs of this browser.
 */
export async function openTransport(choice: TransportChoice = {}): Promise<Transport> {
  const w = window as unknown as ClaudeWindow;
  const onClaude = Boolean(w.claude && typeof w.claude.use === 'function');
  const relay = publicRelayUrl(choice.publicRelay);
  const relayHost = relay ? relay.replace(/^wss?:\/\//, '').split('/')[0] : '';
  const http = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
  const wakeOpts = (timeout: number): OpenOptions => ({ kind: 'public', timeout, wake: true, onSlow: choice.onWaking, signal: choice.signal });
  if (!onClaude && http) {
    const own = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp`;
    try {
      return await ServerTransport.open(own, location.host === relayHost ? wakeOpts(WAKE_TIMEOUT) : { kind: 'server', timeout: 2500 });
    } catch {
      // no relay here (static hosting): go on
    }
  }
  if (relay && !(http && location.host === relayHost)) {
    try {
      const t = await ServerTransport.open(relay, wakeOpts(missedRecently() ? MISS_TIMEOUT : WAKE_TIMEOUT));
      rememberMiss(false);
      return t;
    } catch (e) {
      // out of reach (offline, blocked by the page) or waiting cancelled: go on
      if ((e as Error).message !== 'cancelled') rememberMiss(true);
    }
  }
  if (onClaude) {
    try {
      const room = (await w.claude!.use!('room')) as RoomApi | null;
      if (room) {
        const user = (await w.claude!.use!('user').catch(() => null)) as UserApi | null;
        return new RoomTransport(room, user);
      }
    } catch {
      // not available in this view: go on
    }
  }
  return new LocalTransport();
}
