// The ground of the country: a height field (sea, plains, mountain ranges), rivers that run downhill to the sea, and the places where
// roads, rails and towns reshape it. Everything is computed from one seed. Units are metres; x east, y north, z up, sea level 0.
import { Heap, clamp, fbm, lerp, ridged, smoothstep } from './rng';

export const WORLD_W = 120_000;
export const WORLD_H = 80_000;
export const CELL = 250;
export const NX = WORLD_W / CELL; // 480 cells, 481 vertices
export const NY = WORLD_H / CELL; // 320 cells, 321 vertices
export const VX = NX + 1;
export const VY = NY + 1;
/** Peaks above this are too high for the airliners' cruising level. */
export const CRUISE = 800;
export const NO_FLY = 650;

export interface River {
  id: number;
  pts: Array<[number, number]>;
  /** Width of the water at each point, and the water surface level. */
  w: number[];
  z: number[];
  /** Cumulative catchment (in cells) at the mouth end: bigger means a bigger river. */
  size: number;
}
/** A piece of road or rail laid on the ground: the terrain is levelled under it. */
export interface Graded {
  x0: number; y0: number; x1: number; y1: number;
  z0: number; z1: number;
  /** Half the width of the flat bed. */
  hw: number;
}
export interface Plateau { x: number; y: number; r: number; blend: number; z: number }

const BIN = 1000;
const binKey = (bx: number, by: number): number => bx * 1000 + by;

export class Terrain {
  readonly seed: number;
  /** Vertex heights before rivers, roads and towns reshape the ground. */
  readonly base: Float32Array;
  rivers: River[] = [];
  private segs: Array<{ r: number; i: number }> = [];
  private riverBins = new Map<number, number[]>();
  private graded: Graded[] = [];
  private gradedBins = new Map<number, number[]>();
  private plateaus: Plateau[] = [];
  /** Filled heights (depressions raised to their spill point) used to route water. */
  private filled: Float32Array = new Float32Array(0);

  constructor(seed = 20261228) {
    this.seed = seed;
    this.base = new Float32Array(VX * VY);
    for (let j = 0; j < VY; j++) for (let i = 0; i < VX; i++) this.base[j * VX + i] = this.raw(i * CELL, j * CELL);
    this.makeRivers();
    this.indexRivers();
  }

  /** The natural height of the land at a point: sea below 0, plains, and mountain ranges, mostly in the north. */
  private raw(x: number, y: number): number {
    const s = this.seed;
    const u = x / WORLD_W;
    const v = y / WORLD_H;
    const edge = Math.max(Math.abs(2 * u - 1), Math.abs(2 * v - 1));
    const cont = fbm(s, x / 42000, y / 42000, 4);
    const bays = fbm(s + 3, x / 14000, y / 14000, 3);
    // the west and south are open sea with a ragged coast; the rest of the edge is a sea margin
    const westSea = smoothstep(0.3, 0.0, u) * 0.42 + smoothstep(0.12, 0.0, v) * 0.3;
    let score = cont * 1.1 + (bays - 0.5) * 0.22 - 0.36 - 1.2 * smoothstep(0.78, 1.0, edge) - westSea;
    // a big gulf in the middle west for ferries, and a large island off the south coast
    score -= 0.5 * smoothstep(9000, 0, Math.hypot(x - 33000, y - 40000));
    const island = smoothstep(11000, 3000, Math.hypot(x - 52000, y - 8500)) * 0.7;
    score = Math.max(score, island - 0.18);
    if (score <= 0) return clamp(score * 900, -400, -2);
    const lowland = 18 + 160 * fbm(s + 11, x / 9000, y / 9000, 4);
    const weight = clamp(smoothstep(0.38, 0.62, fbm(s + 7, x / 30000, y / 30000, 3)) * 0.85 + smoothstep(0.4, 0.95, v) * 0.5, 0, 1);
    const peaks = ridged(s + 19, x / 12000, y / 12000, 5) * 2300;
    const hills = fbm(s + 23, x / 3500, y / 3500, 3) * 120 * (0.4 + weight);
    const h = lowland + hills + peaks * weight * Math.sqrt(weight) * smoothstep(0.02, 0.2, score);
    return Math.max(1.5, h * smoothstep(0.0, 0.05, score) + 0.0);
  }

  /** Bilinear height of the natural ground (no rivers, roads or towns), with a little fine detail on top. */
  baseHeight(x: number, y: number): number {
    const gx = clamp(x / CELL, 0, NX - 0.001);
    const gy = clamp(y / CELL, 0, NY - 0.001);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const fx = gx - i;
    const fy = gy - j;
    const b = this.base;
    const a = b[j * VX + i];
    const c = b[j * VX + i + 1];
    const d = b[(j + 1) * VX + i];
    const e = b[(j + 1) * VX + i + 1];
    const h = a + (c - a) * fx + (d - a) * fy + (a - c - d + e) * fx * fy;
    if (h <= 0) return h;
    return h + (fbm(this.seed + 31, x / 220, y / 220, 2) - 0.5) * Math.min(14, h * 0.35);
  }
  /** Is this point sea (by the natural ground)? */
  isSea(x: number, y: number): boolean {
    return this.baseHeight(x, y) <= 0;
  }

  // ---------------------------------------------------------------- rivers
  private makeRivers(): void {
    const n = VX * VY;
    const h = this.base;
    const filled = new Float32Array(n);
    const parent = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const order: number[] = [];
    const heap = new Heap<number>();
    const eps = 0.02;
    // priority flood from the sea and the map edge
    for (let j = 0; j < VY; j++) for (let i = 0; i < VX; i++) {
      const k = j * VX + i;
      if (h[k] <= 0 || i === 0 || j === 0 || i === VX - 1 || j === VY - 1) { filled[k] = Math.max(h[k], 0); done[k] = 1; heap.push(filled[k], k); }
    }
    const dx = [1, -1, 0, 0, 1, 1, -1, -1];
    const dy = [0, 0, 1, -1, 1, -1, 1, -1];
    for (;;) {
      const k = heap.pop();
      if (k === undefined) break;
      order.push(k);
      const i = k % VX, j = (k - i) / VX;
      for (let d = 0; d < 8; d++) {
        const ni = i + dx[d], nj = j + dy[d];
        if (ni < 0 || nj < 0 || ni >= VX || nj >= VY) continue;
        const nk = nj * VX + ni;
        if (done[nk]) continue;
        done[nk] = 1;
        filled[nk] = Math.max(h[nk], filled[k] + eps);
        parent[nk] = k;
        heap.push(filled[nk], nk);
      }
    }
    this.filled = filled;
    const acc = new Float32Array(n).fill(1);
    for (let t = order.length - 1; t >= 0; t--) {
      const k = order[t];
      const p = parent[k];
      if (p >= 0) acc[p] += acc[k];
    }
    const T = 380;
    const isRiver = (k: number): boolean => acc[k] >= T && h[k] > 0 && parent[k] >= 0;
    // river segments: from every river cell that has no river cell flowing into it, follow downstream until the sea or a river that is already traced
    const hasUp = new Uint8Array(n);
    for (let k = 0; k < n; k++) if (isRiver(k)) { const p = parent[k]; if (p >= 0 && isRiver(p)) hasUp[p] = 1; }
    const used = new Uint8Array(n);
    let id = 0;
    const starts: number[] = [];
    for (let k = 0; k < n; k++) if (isRiver(k) && !hasUp[k]) starts.push(k);
    // longest catchments first so a trunk river keeps its own line and the smaller ones end where they join
    starts.sort((a, b) => acc[b] - acc[a]);
    const trunkOf = (k: number): number => { let m = 0; let c = k; let g = 0; while (c >= 0 && isRiver(c) && g++ < 2000) { m = Math.max(m, acc[c]); c = parent[c]; } return m; };
    starts.sort((a, b) => trunkOf(b) - trunkOf(a));
    for (const s of starts) {
      const cells: number[] = [];
      let k = s;
      let guard = 0;
      while (k >= 0 && guard++ < 4000) {
        cells.push(k);
        if (!isRiver(k)) break;
        if (used[k] && cells.length > 1) break;
        used[k] = 1;
        k = parent[k];
      }
      // end the line in the sea (or on the river it joins)
      if (cells.length < 14) continue;
      const pts: Array<[number, number]> = cells.map((c) => [(c % VX) * CELL, Math.floor(c / VX) * CELL] as [number, number]);
      const ws = cells.map((c) => clamp(14 + 7 * Math.sqrt(acc[c] / T), 14, 110));
      const zs = cells.map((c) => Math.max(0.6, filled[c] - 1.5));
      // make the surface only ever fall downstream
      for (let q = 1; q < zs.length; q++) zs[q] = Math.min(zs[q], zs[q - 1]);
      this.rivers.push({ id: id++, ...smoothLine(pts, ws, zs), size: acc[cells[cells.length - 1]] });
    }
  }
  private indexRivers(): void {
    this.segs = [];
    this.riverBins.clear();
    this.rivers.forEach((r, ri) => {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const idx = this.segs.push({ r: ri, i }) - 1;
        const [x0, y0] = r.pts[i], [x1, y1] = r.pts[i + 1];
        const pad = Math.max(r.w[i], r.w[i + 1]) * 3.2;
        for (let bx = Math.floor((Math.min(x0, x1) - pad) / BIN); bx <= Math.floor((Math.max(x0, x1) + pad) / BIN); bx++)
          for (let by = Math.floor((Math.min(y0, y1) - pad) / BIN); by <= Math.floor((Math.max(y0, y1) + pad) / BIN); by++) {
            const key = binKey(bx, by);
            let l = this.riverBins.get(key);
            if (!l) this.riverBins.set(key, (l = []));
            l.push(idx);
          }
      }
    });
  }
  /** The nearest river to a point: distance to its middle, its width and water level there. */
  riverAt(x: number, y: number): { d: number; w: number; z: number; river: number } | null {
    const l = this.riverBins.get(binKey(Math.floor(x / BIN), Math.floor(y / BIN)));
    if (!l) return null;
    let best: { d: number; w: number; z: number; river: number } | null = null;
    for (const si of l) {
      const sg = this.segs[si];
      const r = this.rivers[sg.r];
      const [x0, y0] = r.pts[sg.i], [x1, y1] = r.pts[sg.i + 1];
      const vx = x1 - x0, vy = y1 - y0;
      const len2 = vx * vx + vy * vy || 1;
      const t = clamp(((x - x0) * vx + (y - y0) * vy) / len2, 0, 1);
      const d = Math.hypot(x - (x0 + vx * t), y - (y0 + vy * t));
      if (!best || d < best.d) best = { d, w: lerp(r.w[sg.i], r.w[sg.i + 1], t), z: lerp(r.z[sg.i], r.z[sg.i + 1], t), river: r.id };
    }
    return best;
  }

  // ---------------------------------------------------------------- reshaping the ground
  addPlateau(p: Plateau): void { this.plateaus.push(p); }
  addGraded(list: Graded[]): void {
    for (const g of list) {
      const idx = this.graded.push(g) - 1;
      const pad = g.hw + 24;
      for (let bx = Math.floor((Math.min(g.x0, g.x1) - pad) / BIN); bx <= Math.floor((Math.max(g.x0, g.x1) + pad) / BIN); bx++)
        for (let by = Math.floor((Math.min(g.y0, g.y1) - pad) / BIN); by <= Math.floor((Math.max(g.y0, g.y1) + pad) / BIN); by++) {
          const key = binKey(bx, by);
          let l = this.gradedBins.get(key);
          if (!l) this.gradedBins.set(key, (l = []));
          l.push(idx);
        }
    }
  }
  /** The ground as you walk or drive on it: natural height, levelled for towns, cut into a valley at rivers, and graded under roads. */
  height(x: number, y: number): number {
    let h = this.baseHeight(x, y);
    for (const p of this.plateaus) {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < p.r + p.blend) h = lerp(p.z, h, smoothstep(p.r, p.r + p.blend, d));
    }
    if (h > 0 || this.riverBins.size) {
      const r = this.riverAt(x, y);
      if (r && h > -1) {
        const reach = r.w * 3;
        if (r.d < reach) {
          const bed = r.z - 3;
          const t = 1 - smoothstep(r.w * 0.5, reach, r.d);
          h = lerp(h, bed, t);
        }
      }
    }
    const gl = this.gradedBins.get(binKey(Math.floor(x / BIN), Math.floor(y / BIN)));
    if (gl) {
      for (const gi of gl) {
        const g = this.graded[gi];
        const vx = g.x1 - g.x0, vy = g.y1 - g.y0;
        const len2 = vx * vx + vy * vy || 1;
        const t = clamp(((x - g.x0) * vx + (y - g.y0) * vy) / len2, 0, 1);
        const d = Math.hypot(x - (g.x0 + vx * t), y - (g.y0 + vy * t));
        if (d < g.hw + 24) h = lerp(lerp(g.z0, g.z1, t), h, smoothstep(g.hw, g.hw + 24, d));
      }
    }
    return h;
  }
  /** What water, if any, is at this point: the sea, or a river (by the rivers' own width). */
  waterAt(x: number, y: number): 'sea' | 'river' | null {
    if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return 'sea';
    if (this.baseHeight(x, y) <= 0) return 'sea';
    const r = this.riverAt(x, y);
    return r && r.d <= r.w * 0.5 ? 'river' : null;
  }
  /** Steepness of the natural ground (rise over run) across about `s` metres. */
  slope(x: number, y: number, s = 60): number {
    const a = this.baseHeight(x - s, y), b = this.baseHeight(x + s, y), c = this.baseHeight(x, y - s), d = this.baseHeight(x, y + s);
    return Math.hypot(b - a, d - c) / (2 * s);
  }
  /** The highest natural ground within a square of half-size r around a point (for flight paths). */
  maxHeight(x: number, y: number, r: number, step = 250): number {
    let m = -1e9;
    for (let yy = y - r; yy <= y + r; yy += step) for (let xx = x - r; xx <= x + r; xx += step) m = Math.max(m, this.baseHeight(xx, yy));
    return m;
  }
  vertex(i: number, j: number): number { return this.base[j * VX + i]; }
  get filledHeights(): Float32Array { return this.filled; }
}

/** Round the corners of a polyline (Chaikin), carrying the widths and levels along. */
function smoothLine(pts: Array<[number, number]>, w: number[], z: number[]): { pts: Array<[number, number]>; w: number[]; z: number[] } {
  let P = pts, W = w, Z = z;
  for (let it = 0; it < 2; it++) {
    const np: Array<[number, number]> = [P[0]];
    const nw = [W[0]], nz = [Z[0]];
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, ay] = P[i], [bx, by] = P[i + 1];
      np.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
      nw.push(W[i] * 0.75 + W[i + 1] * 0.25, W[i] * 0.25 + W[i + 1] * 0.75);
      nz.push(Z[i] * 0.75 + Z[i + 1] * 0.25, Z[i] * 0.25 + Z[i + 1] * 0.75);
    }
    np.push(P[P.length - 1]); nw.push(W[W.length - 1]); nz.push(Z[Z.length - 1]);
    P = np; W = nw; Z = nz;
  }
  return { pts: P, w: W, z: Z };
}
