// First: the browser's install offer can come early (kept for the « Installer » button)
import './pwa/install';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { registerSW } from './pwa/registerSW';

// Private windows or sandboxed frames can block localStorage (the accessor
// throws). Fall back to an in-memory store so the game still starts; progress
// then lasts only for the session.
try {
  const k = '__tenza_probe__';
  window.localStorage.setItem(k, '1');
  window.localStorage.removeItem(k);
} catch {
  const mem = new Map<string, string>();
  const fallback: Storage = {
    get length() { return mem.size; },
    clear: () => mem.clear(),
    getItem: (key) => (mem.has(key) ? mem.get(key)! : null),
    key: (i) => [...mem.keys()][i] ?? null,
    removeItem: (key) => { mem.delete(key); },
    setItem: (key, value) => { mem.set(key, String(value)); },
  };
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: fallback });
  } catch {
    // leave the original accessor; individual reads are guarded
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
// The service worker, once the page has loaded (offline play, clean updates)
registerSW();
