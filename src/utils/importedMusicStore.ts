// The music the player imported (MP3, WAV, OGG…), kept in this browser's
// IndexedDB so it is still in the playlist at the next visit. Every call
// fails quietly (private browsing, storage refused): the music then lasts
// for the session only, as before.
export interface ImportedTrackRecord {
  id: string;
  title: string;
  artist: string;
  liked: boolean;
  /** When it was imported (ms): the playlist keeps that order. */
  added: number;
  blob: Blob;
}

const DB_NAME = 'tenza-music';
const STORE = 'imported';

let dbPromise: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | null> {
  return db().then(
    (d) =>
      new Promise<T | null>((resolve) => {
        if (!d) return resolve(null);
        try {
          const tx = d.transaction(STORE, mode);
          const req = fn(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req ? (req.result as T) : null);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export const importedMusic = {
  async all(): Promise<ImportedTrackRecord[]> {
    const rows = (await run<ImportedTrackRecord[]>('readonly', (s) => s.getAll())) ?? [];
    return rows.filter((r) => r && r.blob).sort((a, b) => a.added - b.added);
  },
  async put(rec: ImportedTrackRecord): Promise<void> {
    await run('readwrite', (s) => s.put(rec));
  },
  async remove(id: string): Promise<void> {
    await run('readwrite', (s) => s.delete(id));
  },
  async setLiked(id: string, liked: boolean): Promise<void> {
    const rec = await run<ImportedTrackRecord>('readonly', (s) => s.get(id));
    if (rec) await run('readwrite', (s) => s.put({ ...rec, liked }));
  },
};
