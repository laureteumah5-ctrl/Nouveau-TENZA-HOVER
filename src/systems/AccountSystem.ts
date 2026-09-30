// Local pilot accounts (profiles stored in localStorage).
//
// Rebuild notes:
// - passwords are no longer stored in clear text: salted SHA-256 hash;
//   legacy plaintext passwords are upgraded on the next successful login;
// - an account that has a password always requires it;
// - the progression lives only in the save slot TENZA_HOVER_SAVE_V1_<USERNAME>
//   (the account DB keeps the profile), old `savedGameState` copies are migrated.
import type { UserAccount } from '../types';

export const ACCOUNTS_DB_KEY = 'TENZA_ACCOUNTS_DB';
export const CURRENT_USER_KEY = 'TENZA_CURRENT_USER';

export function getStoredAccounts(): Record<string, UserAccount> {
  try {
    const raw = localStorage.getItem(ACCOUNTS_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // corrupted DB: behave as empty
  }
  return {};
}

function writeAccounts(accounts: Record<string, UserAccount>) {
  try {
    localStorage.setItem(ACCOUNTS_DB_KEY, JSON.stringify(accounts));
  } catch {
    // quota errors ignored
  }
}

export function getAccount(username: string): UserAccount | undefined {
  return getStoredAccounts()[username.toLowerCase()];
}

/** The name as compared for "the same name": no capitals, no accents ("Léa" = "lea"). */
export const nameNorm = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** The account of this name on this device, whatever its accents or capitals. */
export function findAccountByName(username: string): UserAccount | undefined {
  const exact = getAccount(username);
  if (exact) return exact;
  const n = nameNorm(username);
  return Object.values(getStoredAccounts()).find((a) => nameNorm(a.username) === n);
}

/**
 * Accounts made twice on this device under the same name (accents or
 * capitals aside): one stays — the one logged in, else the one linked online
 * (`linked`), else the most recently played (`playedAt`) — the others are
 * removed with their progression (`removeSave`). Returns the names removed.
 */
export function removeDuplicateLocalAccounts(opts: { linked: (name: string) => boolean; playedAt: (name: string) => number; removeSave: (name: string) => void }): string[] {
  const accounts = getStoredAccounts();
  const current = getStoredCurrentUser()?.toLowerCase();
  const groups = new Map<string, string[]>();
  for (const [key, acc] of Object.entries(accounts)) {
    const n = nameNorm(acc.username || key);
    groups.set(n, [...(groups.get(n) ?? []), key]);
  }
  const removed: string[] = [];
  for (const keys of groups.values()) {
    if (keys.length < 2) continue;
    const score = (k: string) => (k === current ? 4e15 : 0) + (opts.linked(accounts[k].username) ? 2e15 : 0) + opts.playedAt(accounts[k].username);
    keys.sort((a, b) => score(b) - score(a) || Number(new Date(accounts[a].createdAt || 0)) - Number(new Date(accounts[b].createdAt || 0)));
    for (const k of keys.slice(1)) {
      removed.push(accounts[k].username);
      opts.removeSave(accounts[k].username);
      delete accounts[k];
    }
  }
  if (removed.length) {
    writeAccounts(accounts);
    noteRemoved(removed);
  }
  return removed;
}

// Accounts taken out on this device (duplicates): logging in to one says so
const REMOVED_KEY = 'TENZA_REMOVED_ACCOUNTS';
export function noteRemoved(names: string[]) {
  try {
    const list = new Set<string>(JSON.parse(localStorage.getItem(REMOVED_KEY) || '[]'));
    names.forEach((n) => list.add(n.toLowerCase()));
    localStorage.setItem(REMOVED_KEY, JSON.stringify([...list].slice(-50)));
  } catch {
    // storage blocked: nothing kept
  }
}
export function wasRemovedHere(name: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(REMOVED_KEY) || '[]') as string[]).includes(name.toLowerCase());
  } catch {
    return false;
  }
}

export function saveUserAccount(account: UserAccount) {
  const accounts = getStoredAccounts();
  accounts[account.username.toLowerCase()] = account;
  writeAccounts(accounts);
}

export function deleteUserAccount(username: string) {
  const accounts = getStoredAccounts();
  delete accounts[username.toLowerCase()];
  writeAccounts(accounts);
  if (getStoredCurrentUser()?.toLowerCase() === username.toLowerCase()) setStoredCurrentUser(null);
}

export function getStoredCurrentUser(): string | null {
  try {
    return localStorage.getItem(CURRENT_USER_KEY);
  } catch {
    return null;
  }
}

export function setStoredCurrentUser(username: string | null) {
  try {
    if (username) localStorage.setItem(CURRENT_USER_KEY, username);
    else localStorage.removeItem(CURRENT_USER_KEY);
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// SHA-256 (synchronous, works in insecure contexts where crypto.subtle is absent)
// ---------------------------------------------------------------------------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const total = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 4, bitLen >>> 0);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000));
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [A, B, C, D, E, F, G, H] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7));
      const ch = (E & F) ^ (~E & G);
      const t1 = (H + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10));
      const maj = (A & B) ^ (A & C) ^ (B & C);
      const t2 = (S0 + maj) >>> 0;
      H = G; G = F; F = E; E = (D + t1) >>> 0; D = C; C = B; B = A; A = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + A) >>> 0; h[1] = (h[1] + B) >>> 0; h[2] = (h[2] + C) >>> 0; h[3] = (h[3] + D) >>> 0;
    h[4] = (h[4] + E) >>> 0; h[5] = (h[5] + F) >>> 0; h[6] = (h[6] + G) >>> 0; h[7] = (h[7] + H) >>> 0;
  }
  return Array.from(h).map((x) => x.toString(16).padStart(8, '0')).join('');
}

const HASH_PREFIX = 'sha256$';

export function hashPassword(username: string, password: string): string {
  return `${HASH_PREFIX}${sha256Hex(`tenza-hover::${username.toLowerCase()}::${password}`)}`;
}

export function accountHasPassword(acc: UserAccount): boolean {
  return Boolean(acc.passwordHash || acc.password);
}

/** Checks a password and upgrades legacy plaintext storage when it matches. */
export function verifyPassword(acc: UserAccount, password: string): boolean {
  if (!accountHasPassword(acc)) return true;
  if (acc.passwordHash && acc.passwordHash.startsWith(HASH_PREFIX)) {
    return acc.passwordHash === hashPassword(acc.username, password);
  }
  // Legacy: plaintext stored in `password` / `passwordHash`.
  const legacy = acc.password || acc.passwordHash;
  if (legacy === password) {
    saveUserAccount({ ...acc, password: undefined, passwordHash: hashPassword(acc.username, password) });
    return true;
  }
  return false;
}

export function createAccount(username: string, password: string, extra: Partial<UserAccount> = {}): UserAccount {
  const acc: UserAccount = {
    ...extra,
    username,
    passwordHash: password ? hashPassword(username, password) : undefined,
    password: undefined,
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
  };
  delete acc.gameState;
  delete acc.savedGameState;
  saveUserAccount(acc);
  return acc;
}

/** `oldPassword` null: no check (the player is logged in on this device). */
export function changePassword(username: string, oldPassword: string | null, newPassword: string): boolean {
  const acc = getAccount(username);
  if (!acc || (oldPassword !== null && !verifyPassword(acc, oldPassword))) return false;
  const fresh = getAccount(username) || acc;
  saveUserAccount({ ...fresh, password: undefined, passwordHash: newPassword ? hashPassword(username, newPassword) : undefined });
  return true;
}

/** Legacy accounts kept a copy of the progression; hand it to the save system once. */
export function takeLegacyAccountSave(username: string): unknown {
  const acc = getAccount(username);
  if (!acc) return undefined;
  const legacy = acc.savedGameState || acc.gameState;
  if (!legacy) return undefined;
  const cleaned = { ...acc };
  delete cleaned.savedGameState;
  delete cleaned.gameState;
  saveUserAccount(cleaned);
  return legacy;
}

export function isValidUsername(name: string): boolean {
  return /^[A-Za-z0-9_\-À-ſ]{3,20}$/.test(name);
}
