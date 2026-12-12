// A .glb from public/ as bytes: fetched, or, where .glb files are not served
// (the online preview), the same bytes from `<file>.js` (base64 in a module).
const isGlb = (b: ArrayBuffer) => b.byteLength > 12 && new Uint32Array(b, 0, 1)[0] === 0x46546c67;

/** The file's bytes (null if it is missing or is not a .glb). */
export async function readGlb(file: string): Promise<ArrayBuffer | null> {
  if (typeof document === 'undefined') return null;
  try {
    const r = await fetch(new URL(file, document.baseURI).href);
    const b = r.ok ? await r.arrayBuffer() : null;
    if (b && isGlb(b)) return b;
  } catch {
    // (no network: the script below)
  }
  try {
    const m = (await import(/* @vite-ignore */ new URL(`${file}.js`, document.baseURI).href)) as { default: string };
    const bin = atob(m.default);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return isGlb(u8.buffer) ? u8.buffer : null;
  } catch {
    return null;
  }
}
