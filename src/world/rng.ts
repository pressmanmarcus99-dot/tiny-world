// Seeded randomness and value noise for the generated country. Only + - * / and integer maths are used (no sin, cos, pow), so every
// machine that runs this builds exactly the same map.
export type Rnd = () => number;
export function mulberry(seed: number): Rnd {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A stable pseudo-random number in [0,1) for an integer lattice point. */
export function hash2(seed: number, x: number, y: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Value noise in [0,1], one feature per unit. */
export function noise2(seed: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const a = hash2(seed, xi, yi);
  const b = hash2(seed, xi + 1, yi);
  const c = hash2(seed, xi, yi + 1);
  const d = hash2(seed, xi + 1, yi + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Fractal noise in roughly [0,1]. */
export function fbm(seed: number, x: number, y: number, octaves = 4): number {
  let amp = 0.5;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(seed + i * 101, x * f, y * f);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}
/** Ridged noise: sharp crests, for mountain ranges. In [0,1]. */
export function ridged(seed: number, x: number, y: number, octaves = 4): number {
  let amp = 0.5;
  let f = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(seed + i * 57, x * f, y * f) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const smoothstep = (a: number, b: number, v: number): number => smooth(clamp((v - a) / (b - a), 0, 1));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A binary min-heap keyed by number, for path finding. */
export class Heap<T> {
  private k: number[] = [];
  private v: T[] = [];
  get size(): number { return this.k.length; }
  push(key: number, val: T): void {
    let i = this.k.length;
    this.k.push(key);
    this.v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= key) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p];
      i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop(): T | undefined {
    const n = this.k.length;
    if (!n) return undefined;
    const top = this.v[0];
    const lk = this.k.pop()!;
    const lv = this.v.pop()!;
    if (n > 1) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n - 1) break;
        if (c + 1 < n - 1 && this.k[c + 1] < this.k[c]) c++;
        if (this.k[c] >= lk) break;
        this.k[i] = this.k[c]; this.v[i] = this.v[c];
        i = c;
      }
      this.k[i] = lk; this.v[i] = lv;
    }
    return top;
  }
}
