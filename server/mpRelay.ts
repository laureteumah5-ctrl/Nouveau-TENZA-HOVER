// Multiplayer relay of the game server (WebSocket on /mp): every connected
// game publishes its presence object (see src/multiplayer/protocol.ts); the
// relay keeps the latest one per connection, hands them all to newcomers and
// forwards each update to the others. The player hosting a world also sends
// world frames (shared traffic and NPCs, several a second): forwarded as they
// come, never stored. The relay checks only sizes and rates: the games
// validate what they receive.
import type { Server } from 'http';
import { randomBytes } from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';

const MAX_BYTES = 16384; // one presence object or world frame
const MAX_PER_SECOND = 30; // messages per connection (extra ones dropped)
const MAX_BYTES_PER_SECOND = 96 * 1024; // per connection (extra messages dropped)
const MAX_CLIENTS = 200;

interface Client {
  id: string;
  presence: unknown;
  window: number;
  count: number;
  bytes: number;
  alive: boolean;
}

export function attachMpRelay(server: Server, path = '/mp') {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BYTES });
  const clients = new Map<WebSocket, Client>();

  const broadcast = (from: WebSocket | null, msg: object) => {
    const data = JSON.stringify(msg);
    for (const ws of clients.keys()) if (ws !== from && ws.readyState === WebSocket.OPEN) ws.send(data);
  };

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== path) {
      // Not ours: left to the other listeners (e.g. Vite HMR), closed when there are none
      if (server.listenerCount('upgrade') <= 1) socket.destroy();
      return;
    }
    if (clients.size >= MAX_CLIENTS) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws: WebSocket) => {
    const me: Client = { id: randomBytes(6).toString('hex'), presence: null, window: Date.now(), count: 0, bytes: 0, alive: true };
    clients.set(ws, me);
    ws.send(JSON.stringify({
      t: 'state',
      peers: [...clients.values()].filter((c) => c !== me && c.presence).map((c) => ({ peer: c.id, p: c.presence })),
    }));
    ws.on('pong', () => { me.alive = true; });
    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - me.window > 1000) {
        me.window = now;
        me.count = 0;
        me.bytes = 0;
      }
      const text = String(raw);
      me.bytes += text.length;
      if (++me.count > MAX_PER_SECOND || me.bytes > MAX_BYTES_PER_SECOND) return;
      let msg: { t?: string; p?: unknown; w?: unknown };
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      if (msg.t === 'w' && msg.w && typeof msg.w === 'object') {
        // World frame from the player hosting a world: passed on, not kept
        broadcast(ws, { t: 'w', peer: me.id, w: msg.w });
        return;
      }
      if (msg.t !== 'p' || !msg.p || typeof msg.p !== 'object') return;
      me.presence = msg.p;
      broadcast(ws, { t: 'p', peer: me.id, p: msg.p });
    });
    ws.on('close', () => {
      clients.delete(ws);
      if (me.presence) broadcast(null, { t: 'bye', peer: me.id });
    });
  });

  // Drop connections that stopped answering
  const beat = setInterval(() => {
    for (const [ws, c] of clients) {
      if (!c.alive) {
        ws.terminate();
        continue;
      }
      c.alive = false;
      ws.ping();
    }
  }, 20000);
  server.on('close', () => clearInterval(beat));
  return wss;
}
