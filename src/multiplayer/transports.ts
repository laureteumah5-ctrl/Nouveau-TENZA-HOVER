// Ways to reach the other players. All three carry the same thing: each
// player's presence object (see protocol.ts), kept current, handed to
// newcomers and dropped when a player leaves.
// - room: the claude.ai page's live room (the published game): everyone who
//   has the page open, signed in and admitted by claude.ai;
// - server: the WebSocket relay of the game's own server (npm run dev /
//   npm start), for every browser that opens the game on that server;
// - local: the other tabs of this browser (BroadcastChannel), always there.

export interface PeerInfo {
  /** One open game (a tab), stable while it stays open. */
  peer: string;
  /** Durable id vouched for by the platform (room only), else null. */
  by: string | null;
  isMe: boolean;
  presence: unknown;
}

export type TransportKind = 'room' | 'server' | 'local';

export interface Transport {
  readonly kind: TransportKind;
  /** This player's durable id when the transport knows it (claude.ai user id). */
  selfId(): Promise<string | null>;
  setPresence(p: object): void;
  onPeers(fn: (peers: PeerInfo[]) => void): () => void;
  onStatus(fn: (connected: boolean) => void): () => void;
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
export class ServerTransport implements Transport {
  readonly kind = 'server' as const;
  private ws: WebSocket | null = null;
  private peers = new Map<string, unknown>();
  private peerFns = new Set<(p: PeerInfo[]) => void>();
  private statusFns = new Set<(c: boolean) => void>();
  private last: object | null = null;
  private closed = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private constructor(private url: string) {}

  /** Connects, or rejects when there is no relay at `url` within `timeout` ms. */
  static open(url: string, timeout = 2500): Promise<ServerTransport> {
    const t = new ServerTransport(url);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const fail = setTimeout(() => {
        ws.close();
        reject(new Error('timeout'));
      }, timeout);
      ws.onopen = () => {
        clearTimeout(fail);
        t.attach(ws);
        resolve(t);
      };
      ws.onerror = () => {
        clearTimeout(fail);
        reject(new Error('no relay'));
      };
    });
  }

  private attach(ws: WebSocket) {
    this.ws = ws;
    this.retry = 0;
    this.statusFns.forEach((f) => f(true));
    if (this.last) this.send({ t: 'p', p: this.last });
    ws.onmessage = (e) => {
      let msg: { t?: string; peer?: string; p?: unknown; peers?: { peer: string; p: unknown }[] };
      try {
        msg = JSON.parse(String(e.data));
      } catch {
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
  private last: object | null = null;
  private beat: ReturnType<typeof setInterval>;

  constructor(name = 'tenza-hover-mp') {
    this.ch = new BroadcastChannel(name);
    this.ch.onmessage = (e) => {
      const m = e.data as { t?: string; peer?: string; p?: unknown };
      if (!m || typeof m.peer !== 'string' || m.peer === this.id) return;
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
  }
}

/**
 * Best way to reach other players here: the claude.ai room when the game runs
 * as a published claude.ai page, else the game server's relay, else the other
 * tabs of this browser.
 */
export async function openTransport(): Promise<Transport> {
  const w = window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } };
  if (w.claude && typeof w.claude.use === 'function') {
    try {
      const room = (await w.claude.use('room')) as RoomApi | null;
      if (room) {
        const user = (await w.claude.use('user').catch(() => null)) as UserApi | null;
        return new RoomTransport(room, user);
      }
    } catch {
      // not available in this view: fall through
    }
  } else if (/^https?:$/.test(location.protocol)) {
    try {
      return await ServerTransport.open(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp`);
    } catch {
      // no relay (static hosting): fall through
    }
  }
  return new LocalTransport();
}
