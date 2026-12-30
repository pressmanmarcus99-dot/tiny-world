// Trains, ferries and planes as real vehicles. Every rail line, ferry lane and air route has two vehicles that shuttle end to end on a fixed
// timetable computed from the clock alone, so every player (and the tests) sees the same vehicle in the same place. Pure data, no rendering.
import { CRUISE } from './terrain';
import { hash2 } from './rng';
import type { Lane, Route, Settlement, World } from './world';
import type { XY } from './paths';

export type VKind = 'train' | 'ferry' | 'plane';
export interface Service {
  id: string;
  kind: VKind;
  /** "Line 4", "Harborview ferry", "Flight" etc. */
  name: string;
  a: number;
  b: number;
  pts: XY[];
  s: number[];
  length: number;
  vmax: number;
  accel: number;
  dwell: number;
  /** Seconds to go end to end. */
  travel: number;
  /** Seconds for the whole there-and-back cycle. */
  cycle: number;
  fare: number;
  /** Height of the track / sea / runway at each point of `pts`. */
  gz: number[];
}
export interface VState {
  key: string;
  service: Service;
  /** Metres from end A along the route. */
  s: number;
  dir: 1 | -1;
  v: number;
  /** Settlement id while stopped at a terminal, else -1. */
  at: number;
  /** Seconds until it leaves (while stopped); 0 otherwise. */
  leaves: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

const SPEC: Record<VKind, { vmax: number; accel: number; dwell: number; rate: number }> = {
  train: { vmax: 70, accel: 0.9, dwell: 60, rate: 0.5 },
  ferry: { vmax: 40, accel: 0.25, dwell: 120, rate: 0.8 },
  plane: { vmax: 200, accel: 2.2, dwell: 150, rate: 1.8 },
};
export const GROUND_ROLL = 700;
export const CLIMB = 0.2;
export const NAMES: Record<VKind, string> = { train: 'train', ferry: 'ferry', plane: 'plane' };

function cum(p: XY[]): number[] {
  const s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  return s;
}
/** Seconds to cover `L` metres from rest to rest with a trapezoid speed profile. */
export function travelTime(L: number, vmax: number, a: number): number {
  const ramp = (vmax * vmax) / a;
  return L > ramp ? L / vmax + vmax / a : 2 * Math.sqrt(L / a);
}
/** Distance covered `t` seconds into a rest-to-rest trip of length L. */
export function trip(L: number, vmax: number, a: number, t: number): { s: number; v: number } {
  const T = travelTime(L, vmax, a);
  t = Math.max(0, Math.min(T, t));
  const vp = Math.min(vmax, Math.sqrt(L * a)); // peak speed
  const ta = vp / a;
  if (t < ta) return { s: 0.5 * a * t * t, v: a * t };
  if (t > T - ta) {
    const r = T - t;
    return { s: L - 0.5 * a * r * r, v: a * r };
  }
  return { s: 0.5 * a * ta * ta + vp * (t - ta), v: vp };
}

function make(kind: VKind, id: string, name: string, a: number, b: number, pts: XY[], gz: number[], world: World): Service {
  const sp = SPEC[kind];
  const s = cum(pts);
  const length = s[s.length - 1];
  const travel = travelTime(length, sp.vmax, sp.accel);
  void world;
  return { id, kind, name, a, b, pts, s, length, vmax: sp.vmax, accel: sp.accel, dwell: sp.dwell, travel, cycle: 2 * (sp.dwell + travel), fare: Math.max(4, Math.round((length / 1000) * sp.rate)), gz };
}

const cache = new WeakMap<World, Service[]>();
/** Every service in the country. */
export function services(w: World): Service[] {
  const hit = cache.get(w);
  if (hit) return hit;
  const out: Service[] = [];
  for (const r of w.rails as Route[]) {
    if (r.a === null || r.b === null) continue;
    out.push(make('train', `t${r.id}`, r.name, r.a, r.b, r.pts, r.z, w));
  }
  for (const l of w.ferries as Lane[]) {
    const pts = berthed(w, l.pts);
    out.push(make('ferry', `f${l.id}`, 'Ferry', l.a, l.b, pts, pts.map(() => 0), w));
  }
  for (const l of w.flights as Lane[]) {
    const A = w.settlements[l.a].airport!, B = w.settlements[l.b].airport!;
    const pts = runwayed(l.pts, A, B);
    out.push(make('plane', `p${l.id}`, 'Flight', l.a, l.b, pts, pts.map(() => 0), w));
  }
  cache.set(w, out);
  return out;
}
/** A ferry waits just off the end of its pier, in the water, not on the shore point the dock is placed at. */
function berthed(w: World, lane: XY[]): XY[] {
  const cut = (p: XY[]): XY[] => {
    const q = cum(p);
    for (let d = 0; d < q[q.length - 1]; d += 4) {
      const [x, y] = at(p, q, d);
      if (w.terrain.height(x, y) < -2) {
        const e = at(p, q, Math.min(q[q.length - 1], d + 16));
        const out: XY[] = [e];
        for (let i = 0; i < p.length; i++) if (q[i] > d + 16) out.push(p[i]);
        return out;
      }
    }
    return p;
  };
  const front = cut(lane);
  const back = cut([...front].reverse()).reverse();
  return back;
}
function at(p: XY[], q: number[], d: number): XY {
  const i = Math.min(p.length - 2, locate(q, d));
  const f = Math.max(0, Math.min(1, (d - q[i]) / (q[i + 1] - q[i] || 1)));
  return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f];
}
/** Planes line up with the runway: they roll the length of it, lift off in line with it, and come in along it. */
function runwayed(lane: XY[], A: { x: number; y: number; yaw?: number }, B: { x: number; y: number; yaw?: number }): XY[] {
  const n = lane.length;
  const head = (p: XY, q: XY): number => Math.atan2(q[1] - p[1], q[0] - p[0]);
  const pick = (yaw: number, want: number): number => (Math.cos(yaw - want) >= 0 ? yaw : yaw + Math.PI);
  const ya = pick(A.yaw ?? 0, head(lane[0], lane[1])), yb = pick(B.yaw ?? 0, head(lane[n - 2], lane[n - 1]));
  const ca = Math.cos(ya), sa = Math.sin(ya), cb = Math.cos(yb), sb = Math.sin(yb);
  return [
    [A.x - ca * GROUND_ROLL, A.y - sa * GROUND_ROLL],
    [A.x + ca * 400, A.y + sa * 400],
    ...lane.slice(1, n - 1),
    [B.x - cb * 400, B.y - sb * 400],
    [B.x + cb * GROUND_ROLL, B.y + sb * GROUND_ROLL],
  ];
}
/** Where the pier of a ferry dock runs: from the dock point out to the berth of the first ferry that calls there. */
export function pierOf(w: World, sid: number): { yaw: number; len: number } | null {
  const sv = services(w).find((q) => q.kind === 'ferry' && (q.a === sid || q.b === sid));
  const d = w.settlements[sid].dock;
  if (!sv || !d) return null;
  const e = sv.a === sid ? sv.pts[0] : sv.pts[sv.pts.length - 1];
  return { yaw: Math.atan2(e[1] - d.y, e[0] - d.x), len: Math.max(20, Math.hypot(e[0] - d.x, e[1] - d.y) - 6) };
}
export function serviceById(w: World, id: string): Service | undefined {
  return services(w).find((s) => s.id === id);
}

/** Two vehicles per service, half a cycle apart, with a per-service offset so they do not all leave together. */
export function vehicleKeys(sv: Service): string[] {
  return [`${sv.id}.0`, `${sv.id}.1`];
}
function phase(sv: Service, idx: number): number {
  return Math.floor(hash2(7, sv.id.length * 131 + Number(sv.id.slice(1)) * 17 + sv.id.charCodeAt(0), 3) * sv.cycle) + (idx ? sv.cycle / 2 : 0);
}
/** Height of a plane above sea level at distance s along an air route. */
export function planeZ(sv: Service, s: number, za: number, zb: number): number {
  const L = sv.length;
  const up = za + Math.max(0, s - GROUND_ROLL) * CLIMB;
  const down = zb + Math.max(0, L - GROUND_ROLL - s) * CLIMB;
  return Math.min(up, down, Math.max(za, zb, CRUISE));
}
function groundZ(w: World, sv: Service, s: number): number {
  if (sv.kind === 'ferry') return 0;
  if (sv.kind === 'plane') { const A = w.settlements[sv.a].airport!, B = w.settlements[sv.b].airport!; return planeZ(sv, s, w.terrain.height(A.x, A.y), w.terrain.height(B.x, B.y)); }
  const r = w.rails.find((q) => `t${q.id}` === sv.id)!;
  // rail heights are stored per point of the route, parallel to its points
  const i = locate(r.s, s);
  const t = r.s[i + 1] > r.s[i] ? (s - r.s[i]) / (r.s[i + 1] - r.s[i]) : 0;
  return r.z[i] + (r.z[i + 1] - r.z[i]) * Math.max(0, Math.min(1, t));
}
function locate(s: number[], v: number): number {
  let lo = 0, hi = s.length - 2;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (s[m] <= v) lo = m;
    else hi = m - 1;
  }
  return lo;
}

/** Where a vehicle is, and what it is doing, at clock time `t` (seconds). */
export function stateOf(w: World, sv: Service, idx: 0 | 1, t: number): VState {
  const u = (((t + phase(sv, idx)) % sv.cycle) + sv.cycle) % sv.cycle;
  const D = sv.dwell, T = sv.travel;
  let s = 0, dir: 1 | -1 = 1, v = 0, at = -1, leaves = 0;
  if (u < D) { s = 0; dir = 1; at = sv.a; leaves = D - u; }
  else if (u < D + T) { const r = trip(sv.length, sv.vmax, sv.accel, u - D); s = r.s; v = r.v; dir = 1; }
  else if (u < 2 * D + T) { s = sv.length; dir = -1; at = sv.b; leaves = 2 * D + T - u; }
  else { const r = trip(sv.length, sv.vmax, sv.accel, u - 2 * D - T); s = sv.length - r.s; v = r.v; dir = -1; }
  const i = Math.min(sv.pts.length - 2, locate(sv.s, s));
  const seg = sv.s[i + 1] - sv.s[i] || 1;
  const f = Math.max(0, Math.min(1, (s - sv.s[i]) / seg));
  const x = sv.pts[i][0] + (sv.pts[i + 1][0] - sv.pts[i][0]) * f, y = sv.pts[i][1] + (sv.pts[i + 1][1] - sv.pts[i][1]) * f;
  // heading follows the first or last segment of the route, so a plane lifts off straight down the line, whatever the runway yaw
  let yaw = Math.atan2(sv.pts[i + 1][1] - sv.pts[i][1], sv.pts[i + 1][0] - sv.pts[i][0]);
  if (dir < 0) yaw += Math.PI;
  if (sv.kind === 'train') {
    // the last stretch into a station lines up with its platform
    for (const [end, d] of [[sv.a, s], [sv.b, sv.length - s]] as const) {
      const f = w.settlements[end].station;
      if (!f || d > 90 || f.yaw === undefined) continue;
      const k = 1 - d / 90;
      const want = Math.cos(f.yaw - yaw) >= 0 ? f.yaw : f.yaw + Math.PI;
      let dy = want - yaw;
      while (dy > Math.PI) dy -= 2 * Math.PI;
      while (dy < -Math.PI) dy += 2 * Math.PI;
      yaw += dy * k;
    }
  }
  const z = groundZ(w, sv, s);
  const z2 = groundZ(w, sv, Math.max(0, Math.min(sv.length, s + dir * 20)));
  const pitch = Math.atan2(z2 - z, 20) * (sv.kind === 'plane' ? 1 : 0.5);
  return { key: `${sv.id}.${idx}`, service: sv, s, dir, v, at, leaves, x, y, z, yaw, pitch };
}
export function allStates(w: World, t: number): VState[] {
  const out: VState[] = [];
  for (const sv of services(w)) { out.push(stateOf(w, sv, 0, t)); out.push(stateOf(w, sv, 1, t)); }
  return out;
}
export function stateByKey(w: World, key: string, t: number): VState | undefined {
  const [id, i] = key.split('.');
  const sv = serviceById(w, id);
  return sv && (i === '0' || i === '1') ? stateOf(w, sv, Number(i) as 0 | 1, t) : undefined;
}

export interface Departure {
  key: string;
  service: Service;
  from: number;
  to: number;
  /** Seconds until it leaves (0 if boarding right now it is the time left to board). */
  in: number;
  boarding: boolean;
  km: number;
  fare: number;
  minutes: number;
}
/** The next departures from a settlement's station, dock or airport, soonest first. */
export function departures(w: World, sid: number, kind: VKind, t: number): Departure[] {
  const out: Departure[] = [];
  for (const sv of services(w)) {
    if (sv.kind !== kind || (sv.a !== sid && sv.b !== sid)) continue;
    const fromA = sv.a === sid;
    for (const idx of [0, 1] as const) {
      const u = (((t + phase(sv, idx)) % sv.cycle) + sv.cycle) % sv.cycle;
      const dep = fromA ? sv.dwell : 2 * sv.dwell + sv.travel;
      let wait = (dep - u + sv.cycle) % sv.cycle;
      const boarding = (fromA ? u < sv.dwell : u >= sv.dwell + sv.travel && u < 2 * sv.dwell + sv.travel);
      if (!boarding && wait < 1e-6) wait = sv.cycle;
      out.push({ key: `${sv.id}.${idx}`, service: sv, from: sid, to: fromA ? sv.b : sv.a, in: wait, boarding, km: sv.length / 1000, fare: sv.fare, minutes: Math.round(sv.travel / 60) });
    }
  }
  return out.sort((p, q) => p.in - q.in);
}
export function facilityOf(s: Settlement, kind: VKind): { x: number; y: number } | undefined {
  return kind === 'train' ? s.station : kind === 'ferry' ? s.dock : s.airport;
}
/** Seconds added to the real clock (tests use it to bring a departure forward). Everyone reading the timetable goes through nowSeconds(). */
export const skew = { offset: 0 };
export const nowSeconds = (): number => Date.now() / 1000 + skew.offset;
export function clock(t: number): string {
  const m = Math.max(0, Math.round(t / 60));
  return m < 1 ? `${Math.max(0, Math.round(t))} s` : `${m} min`;
}

/** (Tests) The clock skew that puts vehicle `idx` of a service at its A terminal with `leaves` seconds of boarding left. */
export function skewFor(w: World, sv: Service, idx: 0 | 1, now: number, leaves: number): number {
  for (let d = 0; d < sv.cycle; d += 1) {
    const st = stateOf(w, sv, idx, now + d);
    if (st.at === sv.a && Math.abs(st.leaves - leaves) < 1) return d;
  }
  return 0;
}
