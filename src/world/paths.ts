// Path finding and line tidying for the transport networks: a grid A* with caller-supplied costs, then simplify, round off and resample.
import { Heap } from './rng';

export type XY = [number, number];
export interface Grid { nx: number; ny: number; cell: number }

/**
 * A* over a grid of vertices (nx by ny, spacing `cell` metres), eight ways. `step(from, to, dist)` returns the cost of moving between two
 * neighbouring vertices (indices j*nx+i), or Infinity if it is not allowed. `goalDist` ends the search when a vertex within that many cells of any goal is reached.
 */
export function astar(g: Grid, start: number, goals: Set<number>, step: (a: number, b: number, dist: number) => number, limit = 400_000): number[] | null {
  const n = g.nx * g.ny;
  const cost = new Float32Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const gl = [...goals].map((k) => [k % g.nx, Math.floor(k / g.nx)] as XY);
  const hz = (k: number): number => {
    const x = k % g.nx, y = Math.floor(k / g.nx);
    let m = Infinity;
    for (const [gx, gy] of gl) { const d = Math.hypot(gx - x, gy - y); if (d < m) m = d; }
    return m * g.cell;
  };
  const heap = new Heap<number>();
  cost[start] = 0;
  heap.push(hz(start), start);
  const dx = [1, -1, 0, 0, 1, 1, -1, -1];
  const dy = [0, 0, 1, -1, 1, -1, 1, -1];
  let pops = 0;
  for (;;) {
    const k = heap.pop();
    if (k === undefined || pops++ > limit) return null;
    if (closed[k]) continue;
    closed[k] = 1;
    if (goals.has(k)) {
      const out: number[] = [];
      for (let c = k; c >= 0; c = from[c]) out.push(c);
      return out.reverse();
    }
    const i = k % g.nx, j = (k - i) / g.nx;
    for (let d = 0; d < 8; d++) {
      const ni = i + dx[d], nj = j + dy[d];
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.ny) continue;
      const nk = nj * g.nx + ni;
      if (closed[nk]) continue;
      const dist = (d < 4 ? 1 : Math.SQRT2) * g.cell;
      const c = step(k, nk, dist);
      if (!(c < Infinity)) continue;
      const nc = cost[k] + c;
      if (nc < cost[nk]) {
        cost[nk] = nc;
        from[nk] = k;
        heap.push(nc + hz(nk), nk);
      }
    }
  }
}

/** Douglas-Peucker. */
export function simplify(p: XY[], tol: number): XY[] {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let m = 0, mi = -1;
    const [ax, ay] = p[a], [bx, by] = p[b];
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((p[i][0] - ax) * vx + (p[i][1] - ay) * vy) / l2));
      const d = Math.hypot(p[i][0] - (ax + vx * t), p[i][1] - (ay + vy * t));
      if (d > m) { m = d; mi = i; }
    }
    if (m > tol && mi >= 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
/** Round the corners with Chaikin cutting, keeping the end points. */
export function chaikin(p: XY[], iterations = 2): XY[] {
  let P = p;
  for (let it = 0; it < iterations; it++) {
    if (P.length < 3) return P;
    const np: XY[] = [P[0]];
    for (let i = 0; i < P.length - 1; i++) {
      const [ax, ay] = P[i], [bx, by] = P[i + 1];
      np.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    np.push(P[P.length - 1]);
    P = np;
  }
  return P;
}
/** Points about every `step` metres along a polyline (including both ends), and the distance along it of each. */
export function resample(p: XY[], step: number): { pts: XY[]; s: number[] } {
  const pts: XY[] = [p[0]];
  const s: number[] = [0];
  let acc = 0;
  let next = step;
  for (let i = 0; i < p.length - 1; i++) {
    const [ax, ay] = p[i], [bx, by] = p[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    while (next <= acc + len) {
      const t = (next - acc) / len;
      pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      s.push(next);
      next += step;
    }
    acc += len;
  }
  const last = p[p.length - 1];
  const lp = pts[pts.length - 1];
  if (Math.hypot(last[0] - lp[0], last[1] - lp[1]) > 1) { pts.push(last); s.push(acc); }
  return { pts, s };
}
export const polyLength = (p: XY[]): number => { let l = 0; for (let i = 0; i < p.length - 1; i++) l += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); return l; };
