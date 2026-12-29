// Spatial lookups over the country's roads and rails, shared by the mesh builders (what is in this chunk) and the driving physics
// (what am I on). Segments are put in 250 m bins once, on first use.
import type { Route, World } from './world';
import { clamp, lerp } from './rng';

export const BIN = 250;
export interface Seg { route: Route; rail: boolean; i: number }
export interface RoadHit { route: Route; rail: boolean; i: number; t: number; d: number; z: number; bridge: boolean }

const cache = new WeakMap<World, RoadIndex>();
export function roadIndex(w: World): RoadIndex {
  let r = cache.get(w);
  if (!r) cache.set(w, (r = new RoadIndex(w)));
  return r;
}

export class RoadIndex {
  private bins = new Map<number, Seg[]>();
  /** Per route: for each point index, whether the segment starting there is on a bridge. */
  private bridgeAt = new Map<Route, Uint8Array>();
  constructor(readonly w: World) {
    for (const rail of [false, true]) {
      for (const route of rail ? w.rails : w.roads) {
        const flags = new Uint8Array(route.pts.length);
        for (const b of route.bridges) for (let i = b.i0; i < b.i1 && i < flags.length; i++) flags[i] = 1;
        this.bridgeAt.set(route, flags);
        for (let i = 0; i + 1 < route.pts.length; i++) {
          const [x0, y0] = route.pts[i], [x1, y1] = route.pts[i + 1];
          const pad = route.width / 2 + 4;
          for (let bx = Math.floor((Math.min(x0, x1) - pad) / BIN); bx <= Math.floor((Math.max(x0, x1) + pad) / BIN); bx++)
            for (let by = Math.floor((Math.min(y0, y1) - pad) / BIN); by <= Math.floor((Math.max(y0, y1) + pad) / BIN); by++) {
              const k = bx * 4096 + by;
              let l = this.bins.get(k);
              if (!l) this.bins.set(k, (l = []));
              l.push({ route, rail, i });
            }
        }
      }
    }
  }
  isBridge(route: Route, i: number): boolean { return this.bridgeAt.get(route)![i] === 1; }
  /** Every segment touching the square [x0,x1] x [y0,y1] (may repeat across bins: callers de-duplicate). */
  inBox(x0: number, y0: number, x1: number, y1: number): Seg[] {
    const out = new Set<Seg>();
    for (let bx = Math.floor(x0 / BIN); bx <= Math.floor(x1 / BIN); bx++)
      for (let by = Math.floor(y0 / BIN); by <= Math.floor(y1 / BIN); by++) for (const s of this.bins.get(bx * 4096 + by) ?? []) out.add(s);
    return [...out];
  }
  /** The nearest road (or rail) surface within `reach` metres of the line's edge, with its height. */
  nearest(x: number, y: number, reach = 0, rails = false): RoadHit | null {
    const l = this.bins.get(Math.floor(x / BIN) * 4096 + Math.floor(y / BIN));
    if (!l) return null;
    let best: RoadHit | null = null;
    for (const sg of l) {
      if (sg.rail && !rails) continue;
      const [x0, y0] = sg.route.pts[sg.i], [x1, y1] = sg.route.pts[sg.i + 1];
      const vx = x1 - x0, vy = y1 - y0;
      const len2 = vx * vx + vy * vy || 1;
      const t = clamp(((x - x0) * vx + (y - y0) * vy) / len2, 0, 1);
      const d = Math.hypot(x - (x0 + vx * t), y - (y0 + vy * t)) - sg.route.width / 2;
      if (d > reach) continue;
      if (!best || d < best.d) best = { route: sg.route, rail: sg.rail, i: sg.i, t, d, z: lerp(sg.route.z[sg.i], sg.route.z[sg.i + 1], t), bridge: this.bridgeAt.get(sg.route)![sg.i] === 1 };
    }
    return best;
  }
}
