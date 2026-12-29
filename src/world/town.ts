// Stage-2 stand-in for towns and cities: a street grid with simple block buildings, main streets from each highway to the centre, runways,
// station platforms and ferry piers. Stage 3 replaces the blocks with real Harborview-style buildings; the streets, solidity rules and
// facilities here stay the same. Everything is a pure function of the world, so the mesh and the physics always agree.
import type { Settlement, World } from './world';
import { roadIndex } from './index';
import { hash2 } from './rng';

export const PITCH = 64;
export const STREET = 12;
export interface Box { x0: number; y0: number; x1: number; y1: number; h: number; color: number }
export interface Axis { x0: number; y0: number; x1: number; y1: number }

const axesCache = new WeakMap<World, Map<number, Axis[]>>();
/** Main streets: from each road's end at the town edge to the centre. */
export function axesOf(w: World, s: Settlement): Axis[] {
  let m = axesCache.get(w);
  if (!m) axesCache.set(w, (m = new Map()));
  const got = m.get(s.id);
  if (got) return got;
  const out: Axis[] = [];
  for (const r of w.roads) {
    for (const k of [0, r.pts.length - 1]) {
      const [x, y] = r.pts[k];
      if (Math.abs(x - s.x) <= s.r + 60 && Math.abs(y - s.y) <= s.r + 60) out.push({ x0: x, y0: y, x1: s.x, y1: s.y });
    }
  }
  m.set(s.id, out);
  return out;
}
export function distToAxis(a: Axis, x: number, y: number): number {
  const vx = a.x1 - a.x0, vy = a.y1 - a.y0;
  const t = Math.max(0, Math.min(1, ((x - a.x0) * vx + (y - a.y0) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(x - (a.x0 + vx * t), y - (a.y0 + vy * t));
}

const cellCache = new WeakMap<World, Map<string, Box[]>>();
const PALETTE = [0xcfc3b0, 0xb8a58c, 0xa86a52, 0xd9d2c4, 0x9aa6ad, 0xc9b27a, 0x8e9a7a, 0xb5b5b0];
/** The buildings on one block of a settlement's street grid (i, j count from its south-west corner). */
export function blockBoxes(w: World, s: Settlement, i: number, j: number): Box[] {
  let m = cellCache.get(w);
  if (!m) cellCache.set(w, (m = new Map()));
  const key = `${s.id}:${i}:${j}`;
  const got = m.get(key);
  if (got) return got;
  const out: Box[] = [];
  const bx = s.x - s.r + i * PITCH, by = s.y - s.r + j * PITCH;
  const cx = bx + PITCH / 2, cy = by + PITCH / 2;
    let ok = Math.hypot(cx - s.x, cy - s.y) < s.r * 0.97 && w.terrain.waterAt(cx, cy) === null && w.terrain.height(cx, cy) > 1.5;
  if (ok) {
    const core = Math.max(0, 1 - Math.hypot(cx - s.x, cy - s.y) / s.r);
    const tall = s.kind === 'city' ? 10 + core * core * 90 : s.kind === 'suburb' ? 6 + core * 14 : 5 + core * 4;
    const n = s.kind === 'town' ? 2 : 1 + Math.floor(hash2(s.seed, i, j) * 3.4);
    const x0 = bx + STREET / 2, y0 = by + STREET / 2, side = PITCH - STREET;
    const cols = n > 2 ? 2 : 1, rows = Math.ceil(n / cols);
    for (let k = 0; k < n; k++) {
      const c = k % cols, r = Math.floor(k / cols);
      const w0 = side / cols, h0 = side / rows;
      const inset = 3 + hash2(s.seed + 1, i * 7 + k, j) * 4;
      const hh = Math.max(3.5, tall * (0.55 + hash2(s.seed + 2, i + k * 13, j) * 0.8)) * (s.kind === 'town' ? 1 : 1);
      const bb = { x0: x0 + c * w0 + inset, y0: y0 + r * h0 + inset, x1: x0 + (c + 1) * w0 - inset, y1: y0 + (r + 1) * h0 - inset, h: hh, color: PALETTE[Math.floor(hash2(s.seed + 3, i + k, j * 3) * PALETTE.length)] };
      if (clearOfRoads(w, s, bb)) out.push(bb);
    }
  }
  m.set(key, out);
  return out;
}
/** A building keeps 12 m clear of every main street, road and railway. */
function clearOfRoads(w: World, s: Settlement, b: Box): boolean {
  const pts: Array<[number, number]> = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], [(b.x0 + b.x1) / 2, b.y0], [(b.x0 + b.x1) / 2, b.y1], [b.x0, (b.y0 + b.y1) / 2], [b.x1, (b.y0 + b.y1) / 2]];
  const idx = roadIndex(w);
  for (const a of axesOf(w, s)) for (const [x, y] of pts) if (distToAxis(a, x, y) < 12) return false;
  for (const [x, y] of pts) if (idx.nearest(x, y, 12, true)) return false;
  return true;
}
/** True when a point is inside a block building of a settlement. */
export function solidAt(w: World, x: number, y: number): Box | null {
  const s = w.settlementAt(x, y);
  if (!s) return null;
  const i = Math.floor((x - (s.x - s.r)) / PITCH), j = Math.floor((y - (s.y - s.r)) / PITCH);
  for (const b of blockBoxes(w, s, i, j)) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b;
  return null;
}
export const cellRange = (s: Settlement, x0: number, x1: number): [number, number] => {
  const n = Math.floor((2 * s.r) / PITCH);
  return [Math.max(0, Math.floor((x0 - (s.x - s.r)) / PITCH)), Math.min(n - 1, Math.floor((x1 - (s.x - s.r)) / PITCH))];
};
