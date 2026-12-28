// Random numbers that only depend on a world's name and a number: every game in
// the same shared world draws the same ones (the weather, the temperatures).

/** Hash of the world's name (the seed of its draws). */
export function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Random number in [0, 1) that only depends on the slot and the world. */
export function draw(slot: number, seedHash: number): number {
  let h = (seedHash ^ Math.imul(slot | 0, 0x9e3779b1) ^ Math.imul(Math.floor(slot / 4294967296), 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
