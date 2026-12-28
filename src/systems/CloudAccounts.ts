// Online accounts (see server/accounts.ts): the same pilot account and its
// progression on every device and every copy of the game (the public site,
// the claude.ai page…). The game's own server is used when it keeps accounts,
// else the public one. Each device keeps its link to the online account (a
// token) and the version of the online save it last saw: a save goes up only
// on top of that version, and a newer one played elsewhere comes back down.
// Without a reachable server the accounts simply stay on this device.
import type { PlayerComment } from '../data/comments';
import { PUBLIC_SITE_URL } from '../multiplayer/transports';
import { getSaveKey } from './SaveSystem';
import type { Step } from './saveLineage';
import type { SupporterStatus } from '../data/supporter';

const LINKS_KEY = 'TENZA_CLOUD_V1';
/** A sleeping free server takes up to about a minute to answer. */
const WAKE_WAIT = 65000;

export interface CloudLink {
  username: string;
  base: string;
  token: string;
  /** Server time of the online save this device last saw (0: none). */
  seen: number;
  /** The saves this device sent and received (see saveLineage). */
  trail?: Step[];
}

export type CloudError = 'offline' | 'unknown' | 'password' | 'taken' | 'invalid' | 'busy' | 'token' | 'recovery' | 'server'
  /** All the account's devices are taken (see `devices`) / this device is not (or no longer) one of them. */
  | 'devices' | 'device'
  /** The account was taken out (duplicate, or by the administrators). */
  | 'deleted'
  /** HoverHome: another player has this home. */
  | 'sold';
/** `value` when ok, else `error` (and the account's devices when they are all taken). */
export interface CloudResult<T> {
  ok: boolean;
  value?: T;
  error?: CloudError;
  devices?: DeviceInfo[];
}

/** A device an account is used on (at most 3). */
export interface DeviceInfo {
  id: string;
  name: string;
  lastSeen: number;
  current?: boolean;
}

// --- this device --------------------------------------------------------------
const DEVICE_KEY = 'TENZA_DEVICE_ID';
let sessionDevice = '';
export const randomId = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
/** Id of this copy of the game on this device (kept; an account takes at most 3). */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,100}$/.test(id)) {
      id = randomId();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return (sessionDevice ||= randomId());
  }
}
/** "Windows · Chrome", "iPhone · Safari (claude.ai)"… shown in the account's list. */
export function deviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '?';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const where = typeof window !== 'undefined' && 'claude' in window ? ' (claude.ai)' : '';
  return `${os}${br ? ` · ${br}` : ''}${where}`;
}

export interface SavePayload {
  version: number;
  savedAt: number;
  state: unknown;
  /** Online: the numbers of the saves it was built on, its own last, and the device it was played on. */
  trail?: string[];
  device?: string;
}

// --- links kept on this device ----------------------------------------------
function readLinks(): Record<string, CloudLink> {
  try {
    const raw = JSON.parse(localStorage.getItem(LINKS_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function writeLinks(l: Record<string, CloudLink>) {
  try {
    localStorage.setItem(LINKS_KEY, JSON.stringify(l));
  } catch {
    // storage full or blocked: linked for this session only
  }
}
export function getLink(username: string | null | undefined): CloudLink | null {
  return username ? readLinks()[username.toLowerCase()] ?? null : null;
}
export function setLink(link: CloudLink) {
  const l = readLinks();
  l[link.username.toLowerCase()] = link;
  writeLinks(l);
}
export function dropLink(username: string) {
  const l = readLinks();
  delete l[username.toLowerCase()];
  writeLinks(l);
}

// --- local save slot --------------------------------------------------------
export function readLocalSave(username: string): SavePayload | null {
  try {
    const raw = JSON.parse(localStorage.getItem(getSaveKey(username)) || 'null');
    return raw && typeof raw === 'object' ? (raw as SavePayload) : null;
  } catch {
    return null;
  }
}
export function writeLocalSave(username: string, save: unknown) {
  try {
    localStorage.setItem(getSaveKey(username), JSON.stringify(save));
  } catch {
    // storage full: the online copy stays the reference
  }
}

// --- which server -----------------------------------------------------------
let serverSearch: Promise<string | null> | null = null;
let waking: (() => void) | null = null;

async function hasAccounts(base: string, wait: number): Promise<boolean> {
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), wait);
  const slow = setTimeout(() => waking?.(), 3000);
  try {
    const r = await fetch(`${base}/api/accounts/status`, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return false;
    const j = (await r.json()) as { enabled?: boolean };
    return j?.enabled === true;
  } catch {
    return false;
  } finally {
    clearTimeout(stop);
    clearTimeout(slow);
  }
}

function publicSite(): string | null {
  try {
    const saved = localStorage.getItem('TENZA_CLOUD_URL');
    if (saved !== null) return /^https?:\/\//.test(saved) ? saved.replace(/\/$/, '') : null;
  } catch {
    // default server
  }
  return PUBLIC_SITE_URL;
}

/**
 * The accounts server ('' = this page's own server), or null when none can be
 * reached (then asked again next time). `onWaking`: the answer is slow.
 */
export function cloudServer(onWaking?: () => void): Promise<string | null> {
  waking = onWaking ?? null;
  if (!serverSearch) {
    serverSearch = (async () => {
      const onClaude = typeof window !== 'undefined' && 'claude' in window;
      const http = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
      if (!onClaude && http && (await hasAccounts('', 4000))) return '';
      const pub = publicSite();
      if (pub && !(http && location.origin === pub) && (await hasAccounts(pub, WAKE_WAIT))) return pub;
      return null;
    })();
    serverSearch.then((b) => {
      if (b === null) serverSearch = null;
    });
  }
  return serverSearch;
}

/** Look for the server again next time (it went away, or another one is wanted). */
export function forgetCloudServer() {
  serverSearch = null;
}

async function call<T>(base: string, path: string, init: RequestInit & { token?: string; body?: string } = {}): Promise<CloudResult<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Tenza-Device': deviceId() };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  try {
    const r = await fetch(`${base}/api/accounts${path}`, { ...init, headers, cache: 'no-store' });
    const j = (await r.json().catch(() => ({}))) as { error?: CloudError; devices?: DeviceInfo[] } & T;
    if (r.ok) return { ok: true, value: j };
    if (r.status === 409 && (j.error as string) === 'newer') return { ok: true, value: j };
    return { ok: false, error: j.error ?? 'server', devices: Array.isArray(j.devices) ? j.devices : undefined };
  } catch {
    forgetCloudServer();
    return { ok: false, error: 'offline' };
  }
}

interface Session {
  username: string;
  token: string;
  save: SavePayload | null;
  savedAt: number;
}

async function open(kind: 'login' | 'register', username: string, password: string, onWaking?: () => void, evict?: string): Promise<CloudResult<{ link: CloudLink; save: SavePayload | null }>> {
  const base = await cloudServer(onWaking);
  if (base === null) return { ok: false, error: 'offline' };
  const r = await call<Session>(base, `/${kind}`, { method: 'POST', body: JSON.stringify({ username, password, device: deviceId(), deviceName: deviceLabel(), evict }) });
  if (!r.ok) return { ok: false, error: r.error, devices: r.devices };
  const link: CloudLink = { username: r.value.username, base, token: r.value.token, seen: r.value.savedAt };
  return { ok: true, value: { link, save: r.value.save } };
}

// A fresh link has seen nothing yet (seen 0): the game then keeps the
// one that continues the other, or asks the player (see cloudSync).

/**
 * Logs in online; the link is kept on this device. `evict`: one of the
 * account's devices to let go (all of them were taken).
 */
export async function cloudLogin(username: string, password: string, onWaking?: () => void, evict?: string) {
  const r = await open('login', username, password, onWaking, evict);
  if (r.ok) setLink({ ...r.value.link, seen: 0 });
  return r;
}

/** Creates the account online (the name is then taken everywhere). */
export async function cloudRegister(username: string, password: string, onWaking?: () => void) {
  const r = await open('register', username, password, onWaking);
  if (r.ok) setLink({ ...r.value.link, seen: 0 });
  return r;
}

/** Online save of a linked account. */
export async function cloudPull(link: CloudLink): Promise<CloudResult<{ save: SavePayload | null; savedAt: number }>> {
  return call(link.base, '/save', { token: link.token });
}

/** Money given by the administrators to this account (handed out once). */
export interface CloudGrant { id: string; amount: number; note: string; at: number }
export async function cloudClaimGrants(link: CloudLink): Promise<CloudResult<{ grants: CloudGrant[] }>> {
  return call(link.base, '/grants/claim', { method: 'POST', token: link.token, body: '{}' });
}

// --- The administrators' tools (the phone's « Admin » app, administrator accounts only) ---------
export interface AdminAccount { username: string; createdAt: number; savedAt: number; devices: { name: string; lastSeen: number }[]; grants: number; admin: boolean }
async function adminCall<T>(link: CloudLink, path: string, body?: unknown): Promise<CloudResult<T>> {
  try {
    const r = await fetch(`${link.base}/api/admin${path}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${link.token}`, 'X-Tenza-Device': deviceId() },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = (await r.json().catch(() => ({}))) as T & { error?: CloudError };
    return r.ok ? { ok: true, value: j } : { ok: false, error: (j.error as CloudError) ?? 'server' };
  } catch {
    return { ok: false, error: 'offline' };
  }
}
export const adminAccounts = (link: CloudLink) => adminCall<{ accounts: AdminAccount[]; archived: { username: string; at: number; reason: string }[] }>(link, '/accounts');
export const adminGrant = (link: CloudLink, username: string, amount: number, note: string) => adminCall<{ ok: boolean }>(link, '/accounts/grant', { username, amount, note });
export const adminDelete = (link: CloudLink, username: string) => adminCall<{ ok: boolean }>(link, '/accounts/delete', { username });

/** The players' comments (server/comments.ts), read, ticked off, deleted. */
export const adminComments = (link: CloudLink) => adminCall<{ comments: PlayerComment[]; total: number; todo: number }>(link, '/comments');
export const adminCommentDone = (link: CloudLink, id: string, done: boolean) => adminCall<{ ok: boolean }>(link, '/comments/done', { id, done });
export const adminCommentDelete = (link: CloudLink, id: string) => adminCall<{ ok: boolean }>(link, '/comments/delete', { id });

/**
 * Sends this device's save on top of the version it last saw. `newer`: the
 * online one changed elsewhere in between (it is returned instead).
 */
export async function cloudPush(link: CloudLink, save: SavePayload, keepalive = false): Promise<CloudResult<{ savedAt: number; newer?: SavePayload }>> {
  const r = await call<{ savedAt: number; save?: SavePayload; error?: string }>(link.base, '/save', {
    method: 'PUT', token: link.token, keepalive, body: JSON.stringify({ base: link.seen, save }),
  });
  if (!r.ok) return { ok: false, error: r.error };
  if (r.value.error === 'newer') return { ok: true, value: { savedAt: r.value.savedAt, newer: r.value.save } };
  setLink({ ...link, seen: r.value.savedAt });
  return { ok: true, value: { savedAt: r.value.savedAt } };
}

/** New password online; `old` may be left out (the session of this device is enough). */
export async function cloudChangePassword(link: CloudLink, old: string | null, password: string): Promise<CloudResult<{ token: string }>> {
  const r = await call<{ token: string }>(link.base, '/password', { method: 'POST', token: link.token, body: JSON.stringify(old ? { old, password } : { password }) });
  if (r.ok) setLink({ ...link, token: r.value.token });
  return r;
}

/** Recovery key for a transfer code (the password is asked again). */
export async function cloudRecoveryKey(link: CloudLink, password: string): Promise<CloudResult<{ recovery: string }>> {
  return call<{ recovery: string }>(link.base, '/recovery', { method: 'POST', token: link.token, body: JSON.stringify({ password }) });
}

/** Forgotten password: the recovery key of a transfer code sets a new one online (once). */
export async function cloudReset(username: string, recovery: string, password: string, onWaking?: () => void): Promise<CloudResult<{ link: CloudLink; save: SavePayload | null }>> {
  const base = await cloudServer(onWaking);
  if (base === null) return { ok: false, error: 'offline' };
  const r = await call<Session>(base, '/reset', { method: 'POST', body: JSON.stringify({ username, recovery, password, device: deviceId(), deviceName: deviceLabel() }) });
  if (!r.ok) return { ok: false, error: r.error };
  const link: CloudLink = { username: r.value.username, base, token: r.value.token, seen: 0 };
  setLink(link);
  return { ok: true, value: { link, save: r.value.save } };
}

/** The devices the account is used on (this one marked). */
export async function cloudDevices(link: CloudLink): Promise<CloudResult<{ max: number; devices: DeviceInfo[] }>> {
  return call(link.base, '/devices', { token: link.token });
}
/** Lets one of the account's devices go (it has to log in again, if there is room). */
export async function cloudRemoveDevice(link: CloudLink, id: string): Promise<CloudResult<{ max: number; devices: DeviceInfo[] }>> {
  return call(link.base, '/devices/remove', { method: 'POST', token: link.token, body: JSON.stringify({ id }) });
}
/** Logging out here frees this device's place on the account. */
export async function cloudLogout(link: CloudLink): Promise<CloudResult<unknown>> {
  const r = await call(link.base, '/logout', { method: 'POST', token: link.token, body: '{}' });
  dropLink(link.username);
  return r;
}

export async function cloudDelete(link: CloudLink): Promise<CloudResult<unknown>> {
  const r = await call(link.base, '/delete', { method: 'POST', token: link.token, body: '{}' });
  if (r.ok) dropLink(link.username);
  return r;
}

// --- transfer code (moving an account without any server) -------------------
const CODE_PREFIX = 'TZ1:';

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const toB64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface TransferBundle {
  username: string;
  passwordHash?: string;
  save: SavePayload | null;
  /** Recovery key of the online account (forgotten password), when it was online. */
  recovery?: string;
}

/** The account (name, hashed password, progression) as one text to paste elsewhere. */
export async function makeTransferCode(b: TransferBundle): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ u: b.username, h: b.passwordHash, s: b.save, r: b.recovery }));
  if (typeof CompressionStream === 'function') return `${CODE_PREFIX}z${toB64(await pipe(json, new CompressionStream('gzip')))}`;
  return `${CODE_PREFIX}j${toB64(json)}`;
}

export async function readTransferCode(code: string): Promise<TransferBundle | null> {
  const c = code.replace(/\s+/g, '');
  if (!c.startsWith(CODE_PREFIX)) return null;
  try {
    const kind = c[CODE_PREFIX.length];
    let bytes = fromB64(c.slice(CODE_PREFIX.length + 1));
    if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('gzip'));
    else if (kind !== 'j') return null;
    const o = JSON.parse(new TextDecoder().decode(bytes)) as { u?: unknown; h?: unknown; s?: unknown; r?: unknown };
    if (typeof o.u !== 'string') return null;
    return {
      username: o.u,
      passwordHash: typeof o.h === 'string' ? o.h : undefined,
      save: o.s && typeof o.s === 'object' ? (o.s as SavePayload) : null,
      recovery: typeof o.r === 'string' ? o.r : undefined,
    };
  } catch {
    return null;
  }
}

// --- Supporter Pack (server/supporter.ts) ---------------------------------
/** The pack of the account, as the server knows it. */
export async function cloudSupporterStatus(link: CloudLink): Promise<CloudResult<SupporterStatus>> {
  return call(link.base, '/supporter/status', { token: link.token });
}
/** Activates a code bought for the pack (error: invalid, used, expired, already, busy…). */
export async function cloudSupporterRedeem(link: CloudLink, code: string): Promise<CloudResult<{ status: SupporterStatus }>> {
  return call(link.base, '/supporter/redeem', { method: 'POST', token: link.token, body: JSON.stringify({ code }) });
}
/** Takes the pack's customisation credit (handed out once; 0 afterwards). */
export async function cloudSupporterClaim(link: CloudLink): Promise<CloudResult<{ credit: number }>> {
  return call(link.base, '/supporter/claim', { method: 'POST', token: link.token, body: '{}' });
}
export interface SupporterConfig {
  /** The payment page ('' while none is set on the server). */
  paymentUrl: string;
  price: string;
  enabled: boolean;
}
/** The shop card's payment link and price (null when no server answers). */
export async function cloudSupporterConfig(): Promise<SupporterConfig | null> {
  const base = await cloudServer();
  if (base === null) return null;
  try {
    const r = await fetch(`${base}/api/supporter/config`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as Partial<SupporterConfig>;
    const url = typeof j.paymentUrl === 'string' && /^https:\/\//.test(j.paymentUrl) ? j.paymentUrl : '';
    return { paymentUrl: url, price: typeof j.price === 'string' ? j.price.slice(0, 40) : '', enabled: j.enabled === true };
  } catch {
    return null;
  }
}

// --- HoverHome's register (server/homes.ts) ---------------------------------
/** The homes taken by the players (their numbers only; no account needed). */
export async function cloudHomesTaken(base: string): Promise<CloudResult<{ taken: number[] }>> {
  return call(base, '/homes');
}
/** The home this account's game has: entered, or `refused` (another player has it). */
export async function cloudHomeSync(link: CloudLink, home: number | null): Promise<CloudResult<{ taken: number[]; mine: number | null; refused: boolean }>> {
  return call(link.base, '/homes/sync', { method: 'POST', token: link.token, body: JSON.stringify({ home }) });
}
export async function cloudHomeClaim(link: CloudLink, home: number): Promise<CloudResult<{ taken: number[] }>> {
  return call(link.base, '/homes/claim', { method: 'POST', token: link.token, body: JSON.stringify({ home }) });
}
export async function cloudHomeRelease(link: CloudLink, home: number): Promise<CloudResult<{ taken: number[] }>> {
  return call(link.base, '/homes/release', { method: 'POST', token: link.token, body: JSON.stringify({ home }) });
}
