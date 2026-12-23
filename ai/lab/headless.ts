// The little of a browser that the world builders ask for (labels drawn on
// canvases, saved settings), so the lab runs in Node. Import it first.
const g = globalThis as unknown as Record<string, unknown>;
if (typeof g.document === 'undefined') {
  const ctx: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx), set: () => true });
  const el = () => ({ width: 1, height: 1, getContext: () => ctx, style: {}, addEventListener: () => {}, removeEventListener: () => {}, setAttribute: () => {} });
  g.document = { createElement: el, createElementNS: el, baseURI: 'http://localhost/' };
}
if (typeof g.localStorage === 'undefined') {
  const m = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
  };
}
export {};
