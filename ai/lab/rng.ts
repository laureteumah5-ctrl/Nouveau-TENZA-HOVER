/** Small seeded generator (mulberry32): the same seed always gives the same scenario. */
export class Rng {
  private a: number;
  constructor(seed: number) {
    this.a = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ (seed >>> 13)) >>> 0;
  }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  int(a: number, b: number): number { return Math.floor(this.range(a, b + 1)); }
  pick<T>(l: readonly T[]): T { return l[Math.min(l.length - 1, Math.floor(this.next() * l.length))]; }
  chance(p: number): boolean { return this.next() < p; }
  sign(): 1 | -1 { return this.next() < 0.5 ? -1 : 1; }
}
