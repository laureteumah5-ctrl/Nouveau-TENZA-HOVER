// Multiplayer protocol: what each player shares with the others.
//
// Every player publishes ONE object, its presence, kept current (absolute
// state, never deltas): who it is (friend code, pseudo, colour, world), how
// it rides (position, heading, speed, board, lights…), its friend requests /
// acceptances, its last chat lines and, for the player hosting the world,
// the shared traffic and NPCs (see worldSync.ts). The transports (claude.ai
// room, the game server's WebSocket relay, other tabs of this browser) only
// carry that object; what arrives from others is untrusted and goes through
// `sanitizePresence`.

import { HORN_ID_RE } from '../data/horns';
import { cleanGear } from '../data/boardGear';

export const PROTOCOL_VERSION = 1;
export const PUBLIC_WORLD = 'public';

export interface PlayerPresence {
  v: number;
  /** Friend code (derived from the player's durable id). */
  code: string;
  name: string;
  color: string;
  /** World played in: 'public' or a private game code. */
  world: string;
  // Ride state
  x: number;
  y: number;
  z: number;
  /** Heading (rad), speed along it (m/s). */
  h: number;
  sp: number;
  /** Board id, LED colour, decal. */
  b: number;
  led: string;
  dc: string;
  /** Flags: mounted, fallen, powered, headlight, overdrive, ultimate board. */
  m: 0 | 1;
  rg: 0 | 1;
  pw: 0 | 1;
  hl: 0 | 1;
  od: 0 | 1;
  ult: 0 | 1;
  /** Steer, board pitch / roll (for the pose). */
  st: number;
  pi: number;
  ro: number;
  /** Sender's clock (ms): a new ride sample when it changes. */
  t: number;
  /** Friend codes this player asked to be friends with / accepted. */
  req: string[];
  acc: string[];
  /** Playing right now (page visible): may host the shared world. */
  act: 0 | 1;
  /** When this player entered its world (its clock, ms): the earliest one hosts. */
  since: number;
  /** Last lines said (newest last, at most CHAT_KEEP, none older than CHAT_TTL). */
  chat: ChatLine[];
  /** Shared traffic and NPCs, from the player hosting the world (see worldSync.ts). */
  ws?: WorldState;
  /** Music coming out of this player's board: track (game soundtrack or radio preset) and position (s). */
  mu?: string;
  mt?: number;
  /** The rider's looks (data/character encodeLook: 8 colours). */
  lk?: string;
  /** The objects screwed on their board (data/boardGear: their code). */
  gr?: string;
  /** Horn of the board (data/horns id) and how many times it honked (a new honk when it grows); 1 while held down (it sounds until let go). */
  hk?: string;
  hn?: number;
  hh?: 0 | 1;
  /** Gifts just sent ("CODE.n": recipient code, number): the recipient picks them up at once. */
  gt?: string[];
  /** The phone is out, in the rider's hand (the others see it). */
  ph?: 0 | 1;
  /** The board while the rider is off it (parked, or flying back to them): x, y, z, yaw (rad), scale. */
  bd?: number[];
  /** The home this player owns (HoverHome id) and whether its door is locked (1) to the others. */
  hm?: [number, 0 | 1];
  /** Their home TV while it is on: YouTube video id, position (s) when this presence was sent, playing (1) or paused. */
  tv?: { i: string; p: number; s: 0 | 1 };
  /** Doorbells just rung ("owner's code.home id.n": a new ring each time). */
  bl?: string[];
  /** Shows the SUPPORTER badge (their game says so: decoration only, nothing depends on it). */
  sb?: 1;
  /** Stars this player is wanted for (1-5). */
  wl?: number;
  /** The police cars after them that no one else runs (following a world): records of CHASE_FIELDS numbers: id, x, z (dm), heading (mrad), speed (dm/s), siren. */
  pc?: number[];
  /** Police cars of the host's traffic that took up their chase (now in `pc`): the host lets them go. */
  pt?: number[];
  /** The police officer on foot after them: x, y, z, heading (rad), speed (m/s), holding them (1) or not, time into the arrest (s, -1 before it). */
  of?: number[];
}

/** A doorbell ping in a presence: the owner's code, the home's id and a number (a new ring each time). */
export const BELL_PING_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}\.[0-9]{1,4}\.[0-9a-z]{1,10}$/;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** A gift ping in a presence: the recipient's code and a number (a new ping each gift). */
export const GIFT_PING_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}\.[0-9a-z]{1,10}$/;

export interface ChatLine {
  /** Line id (unique per sender). */
  i: string;
  /** Text (cleaned, CHAT_MAX characters at most). */
  x: string;
  /** Sender's clock (ms). */
  t: number;
}

/**
 * Shared world snapshot: sequence number, clock of the traffic lights (s),
 * flat number lists (see worldSync.ts) and the sky of the host: hour (0-24),
 * weather (WEATHER_CODES in GameEngine: 0 clear, 1 rain, 2 fog…), day / night
 * cycle running (1) or not, day of the game (the temperature goes by it).
 */
export interface WorldState {
  s: number;
  k: number;
  c: number[];
  p: number[];
  h?: number;
  e?: number;
  a?: 0 | 1;
  d?: number;
  /** TENZA car parks: the bays whose car drove off (car park index × 100 + bay). */
  pk?: number[];
}

/** Tracks another player can hear (the game soundtrack and the radio presets; imported MP3s stay on their device). */
export const SHARED_TRACK_RE = /^(ost_[a-z0-9_]{1,40}|radio_preset_[0-9])$/;

export const CHAT_MAX = 120;
export const CHAT_KEEP = 4;
/** A line stays in the sender's presence this long (ms). */
export const CHAT_TTL = 30000;
/** Numbers per car / per NPC in a world snapshot, and the most of each. */
export const CAR_FIELDS = 8;
/** Positions accepted from other players (m): the city, the highways, Les Érables, the Quartier des Cèdres, the mountain, with some margin. */
export const POS_MIN = -30000;
export const POS_MAX = 30000;
/** Heights accepted (m): up to the mountain's summit. */
export const ALT_MAX = 3000;
export const PED_FIELDS = 12;
export const CHASE_FIELDS = 6;
export const MAX_SHARED_CHASE = 16;
/** The officer on foot is at most this far from the player they are after (m). */
const OFFICER_RANGE = 120;
export const MAX_SHARED_CARS = 90;
export const MAX_SHARED_PEDS = 80;

const CODE_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const WORLD_RE = /^(public|p-[a-z0-9]{4,12})$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DECALS = ['standard', 'cyber_stripes', 'world_cup_gold', 'matrix_grid', 'tron_light', 'dragon_celestial', 'titan_diamond', 'plasma_4d', 'supporter_neon'];

export const isFriendCode = (c: unknown): c is string => typeof c === 'string' && CODE_RE.test(c);
export const isWorld = (w: unknown): w is string => typeof w === 'string' && WORLD_RE.test(w);

/** Short, readable friend code from a durable id (FNV-1a → 8 characters, no 0/O/1/I). */
export function friendCode(id: string): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < id.length; i++) {
    const c = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x5bd1e995) >>> 0;
  }
  let out = '';
  for (let i = 0; i < 8; i++) {
    const v = i < 4 ? h1 >>> (i * 5) : h2 >>> ((i - 4) * 5);
    out += alphabet[v & 31];
    if (i === 3) out += '-';
  }
  return out;
}

/** Chat line as typed: one line, no control or invisible characters, CHAT_MAX characters at most. */
export function cleanChat(text: unknown): string {
  if (typeof text !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
}

/** Pseudo as typed: trimmed, no control or invisible characters, 20 characters at most. */
export function cleanName(name: unknown): string {
  if (typeof name !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿]/g, '').trim().slice(0, 20);
}

const num = (v: unknown, min: number, max: number, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def);
const flag = (v: unknown): 0 | 1 => (v === 1 || v === true ? 1 : 0);
const codes = (v: unknown, max: number) => (Array.isArray(v) ? v.filter(isFriendCode).slice(0, max) : []);

function chatLines(v: unknown): ChatLine[] {
  if (!Array.isArray(v)) return [];
  const out: ChatLine[] = [];
  for (const l of v.slice(-CHAT_KEEP)) {
    if (!l || typeof l !== 'object') continue;
    const r = l as Record<string, unknown>;
    const x = cleanChat(r.x);
    if (!x || typeof r.i !== 'string' || !/^[a-z0-9]{1,12}$/.test(r.i)) continue;
    out.push({ i: r.i, x, t: num(r.t, 0, 1e15) });
  }
  return out;
}

/** Flat list of finite numbers, whole records of `fields` numbers, `max` records at most. */
function records(v: unknown, fields: number, max: number): number[] | null {
  if (!Array.isArray(v) || v.length % fields !== 0 || v.length > fields * max) return null;
  for (const n of v) if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e7) return null;
  return v as number[];
}

function worldState(v: unknown): WorldState | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const c = records(r.c, CAR_FIELDS, MAX_SHARED_CARS);
  const p = records(r.p, PED_FIELDS, MAX_SHARED_PEDS);
  if (!c || !p || typeof r.s !== 'number' || !Number.isFinite(r.s) || typeof r.k !== 'number' || !Number.isFinite(r.k)) return undefined;
  const w: WorldState = { s: r.s, k: r.k, c, p };
  if (typeof r.h === 'number' && Number.isFinite(r.h)) w.h = Math.max(0, Math.min(24, r.h)) % 24;
  if (typeof r.e === 'number' && Number.isInteger(r.e) && r.e >= 0 && r.e < 6) w.e = r.e;
  if (typeof r.d === 'number' && Number.isInteger(r.d) && r.d >= 1 && r.d < 1e6) w.d = r.d;
  if (r.a === 0 || r.a === 1) w.a = r.a;
  if (Array.isArray(r.pk) && r.pk.length <= 200 && r.pk.every((n) => Number.isInteger(n) && n >= 0 && n < 10000)) w.pk = r.pk as number[];
  return w;
}

/** A world frame from another player, checked and bounded (undefined when malformed). */
export const sanitizeWorld = worldState;

/** Presence from another player, checked and bounded (null when not a TENZA HOVER player). */
export function sanitizePresence(raw: unknown): PlayerPresence | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== PROTOCOL_VERSION || !isFriendCode(r.code)) return null;
  return {
    v: PROTOCOL_VERSION,
    code: r.code,
    name: cleanName(r.name) || 'Rider',
    color: typeof r.color === 'string' && COLOR_RE.test(r.color) ? r.color : '#5eead4',
    world: isWorld(r.world) ? r.world : PUBLIC_WORLD,
    x: num(r.x, POS_MIN, POS_MAX), y: num(r.y, -50, ALT_MAX), z: num(r.z, POS_MIN, POS_MAX),
    h: num(r.h, -100, 100), sp: num(r.sp, -60, 120),
    b: Math.round(num(r.b, 0, 99)),
    led: typeof r.led === 'string' && COLOR_RE.test(r.led) ? r.led : '#00e0ff',
    dc: typeof r.dc === 'string' && DECALS.includes(r.dc) ? r.dc : 'standard',
    m: flag(r.m), rg: flag(r.rg), pw: flag(r.pw), hl: flag(r.hl), od: flag(r.od), ult: flag(r.ult),
    st: num(r.st, -1, 1), pi: num(r.pi, -1.5, 1.5), ro: num(r.ro, -1.5, 1.5),
    t: num(r.t, 0, 1e15),
    req: codes(r.req, 16),
    acc: codes(r.acc, 32),
    act: r.act === undefined ? 1 : flag(r.act),
    since: num(r.since, 0, 1e15, 0),
    chat: chatLines(r.chat),
    ws: worldState(r.ws),
    ...(typeof r.mu === 'string' && SHARED_TRACK_RE.test(r.mu) ? { mu: r.mu, mt: num(r.mt, 0, 36000, 0) } : {}),
    ...(typeof r.hk === 'string' && HORN_ID_RE.test(r.hk) && typeof r.hn === 'number' ? { hk: r.hk, hn: Math.round(num(r.hn, 0, 1e9)), hh: flag(r.hh) } : {}),
    ...(typeof r.lk === 'string' && /^([0-9a-fA-F]{6}){8}$/.test(r.lk) ? { lk: r.lk } : {}),
    ...(gearCode(r.gr) ?? {}),
    ...(Array.isArray(r.gt) ? { gt: r.gt.filter((x): x is string => typeof x === 'string' && GIFT_PING_RE.test(x)).slice(0, 8) } : {}),
    ...(r.ph === 1 ? { ph: 1 as const } : {}),
    ...(r.sb === 1 ? { sb: 1 as const } : {}),
    ...(typeof r.wl === 'number' && Number.isInteger(r.wl) && r.wl >= 1 && r.wl <= 5 ? { wl: r.wl } : {}),
    ...(chaseCars(r.pc) ?? {}),
    ...(Array.isArray(r.pt) ? { pt: r.pt.filter((n): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) < 1e7).slice(0, MAX_SHARED_CHASE) } : {}),
    ...(officerPose(r.of, num(r.x, POS_MIN, POS_MAX), num(r.z, POS_MIN, POS_MAX)) ?? {}),
    ...(boardPose(r.bd) ?? {}),
    ...(homeOf(r.hm) ?? {}),
    ...(tvOf(r.tv) ?? {}),
    ...(Array.isArray(r.bl) ? { bl: r.bl.filter((x): x is string => typeof x === 'string' && BELL_PING_RE.test(x)).slice(0, 4) } : {}),
  };
}

/** The objects on a player's board, checked: known ones, in their places, not too many. */
function gearCode(v: unknown): { gr: string } | null {
  const gr = v === undefined ? undefined : cleanGear(v);
  return gr ? { gr } : null;
}

/** Police cars after a player, checked (on the map, at a speed a car may have). */
function chaseCars(v: unknown): { pc: number[] } | null {
  const pc = records(v, CHASE_FIELDS, MAX_SHARED_CHASE);
  if (!pc?.length) return null;
  for (let i = 0; i < pc.length; i += CHASE_FIELDS) {
    if (Math.min(pc[i + 1], pc[i + 2]) < POS_MIN * 10 || Math.max(pc[i + 1], pc[i + 2]) > POS_MAX * 10 || pc[i + 4] < 0 || pc[i + 4] > 1000) return null;
  }
  return { pc };
}

/** The police officer after a player at (x, z), checked: near them, at a runner's speed. */
function officerPose(v: unknown, x: number, z: number): { of: number[] } | null {
  if (!Array.isArray(v) || v.length !== 7 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [ox, oy, oz, h, sp, held, t] = v as number[];
  if (Math.hypot(ox - x, oz - z) > OFFICER_RANGE) return null;
  return { of: [ox, Math.max(-50, Math.min(ALT_MAX, oy)), oz, Math.max(-100, Math.min(100, h)), Math.max(0, Math.min(8, sp)), flag(held), t < 0 ? -1 : Math.min(10, t)] };
}

/** The home owned (id, locked), checked. */
function homeOf(v: unknown): { hm: [number, 0 | 1] } | null {
  if (!Array.isArray(v) || v.length !== 2 || !Number.isInteger(v[0]) || v[0] < 0 || v[0] > 9999) return null;
  return { hm: [v[0] as number, flag(v[1])] };
}

/** The home TV playing (video id, position, playing), checked. */
function tvOf(v: unknown): { tv: { i: string; p: number; s: 0 | 1 } } | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (typeof r.i !== 'string' || !VIDEO_ID_RE.test(r.i)) return null;
  return { tv: { i: r.i, p: num(r.p, 0, 360000), s: flag(r.s) } };
}

/** The pose of a board left by its rider (x, y, z, yaw, scale), checked and bounded. */
function boardPose(v: unknown): { bd: number[] } | null {
  if (!Array.isArray(v) || v.length !== 5 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  const [x, y, z, h, k] = v as number[];
  return { bd: [Math.max(POS_MIN, Math.min(POS_MAX, x)), Math.max(-50, Math.min(ALT_MAX, y)), Math.max(POS_MIN, Math.min(POS_MAX, z)), Math.max(-100, Math.min(100, h)), Math.max(0, Math.min(2, k))] };
}

/** Random code of a private game ("p-" + 6 characters). */
export function newPrivateWorld(rnd: () => number = Math.random): string {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = 'p-';
  for (let i = 0; i < 6; i++) s += a[Math.floor(rnd() * a.length)];
  return s;
}

/** Position rounded for the wire (cm, mrad): keeps presence small. */
export const r2 = (v: number) => Math.round(v * 100) / 100;
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
