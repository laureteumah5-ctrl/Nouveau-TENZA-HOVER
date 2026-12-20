// Sonix: the music links added by the player (kept in this browser) and the
// one playing now in the mini player (it goes on once Sonix is closed).
import { musicLink, type MusicLink } from './musicLinks';

export interface SavedLink {
  id: string;
  url: string;
  title: string;
}

const KEY = 'tenza-sonix-links';
export const MAX_LINKS = 60;

function read(): SavedLink[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((v) => (typeof v?.url === 'string' && musicLink(v.url)
      ? [{ id: typeof v.id === 'string' ? v.id : v.url, url: v.url, title: typeof v.title === 'string' ? v.title.slice(0, 80) : '' }]
      : [])).slice(0, MAX_LINKS);
  } catch {
    return [];
  }
}
function write(list: SavedLink[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // (private window, storage full: kept for this session only)
  }
}

let links: SavedLink[] | null = null;
let current: { saved: SavedLink; link: MusicLink } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const all = () => (links ??= read());

export const linkMusic = {
  get links(): SavedLink[] {
    return all();
  },
  /** The link playing in the mini player (null: none). */
  get current() {
    return current;
  },
  /** Adds a link (first in the list); null if it is not a web link. Already there: moved first, its title kept. */
  add(url: string, title = ''): SavedLink | null {
    const link = musicLink(url);
    if (!link) return null;
    const had = all().find((s) => s.url === link.url);
    const saved: SavedLink = had ?? { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, url: link.url, title: title.trim().slice(0, 80) };
    if (had && title.trim()) saved.title = title.trim().slice(0, 80);
    links = [saved, ...all().filter((s) => s !== had)].slice(0, MAX_LINKS);
    write(links);
    emit();
    return saved;
  },
  remove(id: string) {
    links = all().filter((s) => s.id !== id);
    write(links);
    if (current?.saved.id === id) current = null;
    emit();
  },
  /** Plays a saved link in the mini player (an "open only" link: false, the caller opens it). */
  play(id: string): boolean {
    const saved = all().find((s) => s.id === id);
    const link = saved && musicLink(saved.url);
    if (!saved || !link || link.kind === 'open') return false;
    current = { saved, link };
    emit();
    return true;
  },
  stop() {
    if (!current) return;
    current = null;
    emit();
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** (tests) */
  _reset() {
    links = null;
    current = null;
  },
};
