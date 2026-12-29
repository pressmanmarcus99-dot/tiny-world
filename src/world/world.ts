// The whole country, generated from one seed: states, towns / suburbs / cities, the highways and rails between them (bridged over every
// river), ferry routes over open water, and airports with air routes that fly around the mountains. Pure data, shared by the server, the
// browser and the tests. See WORLD.md for the rules this keeps.
import { Terrain, CELL, NX, NY, VX, VY, WORLD_W, WORLD_H, NO_FLY, type Graded } from './terrain';
import { astar, chaikin, polyLength, resample, simplify, type XY } from './paths';
import { clamp, hash2, mulberry, noise2, type Rnd } from './rng';

export type Kind = 'town' | 'suburb' | 'city';
/** Half the side of the square a settlement occupies. A town is Harborview's size; a suburb about ten times its area, a city about fifty. */
export const HALF: Record<Kind, number> = { town: 380, suburb: 1200, city: 2650 };
export const SEED = 20261228;

export interface State {
  id: number;
  name: string;
  x: number;
  y: number;
  capital: number;
  biome: 'arctic' | 'forest' | 'plains' | 'coast' | 'mountain' | 'dry';
}
export interface Facility { x: number; y: number; yaw?: number; len?: number }
export interface Settlement {
  id: number;
  name: string;
  kind: Kind;
  x: number;
  y: number;
  /** Half-size of the square it fills, and the ground level it is levelled to. */
  r: number;
  z: number;
  state: number;
  coastal: boolean;
  seed: number;
  station?: Facility;
  dock?: Facility;
  airport?: Facility;
}
export interface Bridge { s0: number; s1: number; z0: number; z1: number; i0: number; i1: number }
export interface Route {
  id: number;
  kind: 'highway' | 'road' | 'rail' | 'spur';
  name: string;
  a: number | null;
  b: number | null;
  pts: XY[];
  z: number[];
  s: number[];
  width: number;
  bridges: Bridge[];
}
export interface Lane { id: number; kind: 'ferry' | 'flight'; a: number; b: number; pts: XY[]; length: number }
export interface World {
  seed: number;
  terrain: Terrain;
  states: State[];
  settlements: Settlement[];
  roads: Route[];
  rails: Route[];
  ferries: Lane[];
  flights: Lane[];
  stateAt(x: number, y: number): number;
  settlementAt(x: number, y: number, pad?: number): Settlement | null;
}

const SYL_A = ['Ash', 'Bran', 'Cal', 'Dun', 'Elm', 'Fen', 'Gar', 'Hol', 'Kir', 'Lin', 'Mor', 'Nor', 'Os', 'Pen', 'Rad', 'Stan', 'Tor', 'Wex', 'Alder', 'Bright', 'Cedar', 'Dray', 'Eden', 'Flint', 'Grey', 'Hazel', 'Iron', 'Jas', 'Kings', 'Lark', 'Maple', 'Oak', 'Pine', 'Quin', 'Rose', 'Silver', 'Thorn', 'Vale', 'West', 'York'];
const SYL_B = ['ford', 'ton', 'bury', 'field', 'haven', 'wick', 'stead', 'mere', 'gate', 'dale', 'port', 'bridge', 'wood', 'ville', 'burgh', 'ley', 'worth', 'cross', 'brook', 'hill'];

interface Ctx { t: Terrain; rnd: Rnd; w: World }

export function buildWorld(seed = SEED): World {
  const t = new Terrain(seed);
  const rnd = mulberry(seed ^ 0x51f15e);
  const w: World = { seed, terrain: t, states: [], settlements: [], roads: [], rails: [], ferries: [], flights: [], stateAt: () => -1, settlementAt: () => null };
  const c: Ctx = { t, rnd, w };
  makeStates(c);
  makeSettlements(c);
  w.stateAt = (x, y) => stateOf(w, x, y);
  w.settlementAt = (x, y, pad = 0) => w.settlements.find((s) => Math.abs(x - s.x) <= s.r + pad && Math.abs(y - s.y) <= s.r + pad) ?? null;
  for (const s of w.settlements) s.state = w.stateAt(s.x, s.y);
  assignCapitals(c);
  makeHighways(c);
  makeRails(c);
  makeFerries(c);
  makeAirports(c);
  return w;
}

// ------------------------------------------------------------------ states
function stateOf(w: World, x: number, y: number): number {
  if (w.terrain.baseHeight(x, y) <= 0) return -1;
  let best = -1, bd = Infinity;
  const warp = (noise2(w.seed + 5, x / 9000, y / 9000) - 0.5) * 5200;
  for (const s of w.states) {
    const d = Math.hypot(x - s.x, y - s.y) + warp * (1 + (s.id % 3) * 0.2) * (s.id % 2 ? 1 : -1);
    if (d < bd) { bd = d; best = s.id; }
  }
  return best;
}
function makeStates(c: Ctx): void {
  const { t, rnd, w } = c;
  const seeds: XY[] = [];
  const count = 12;
  while (seeds.length < count) {
    let best: XY | null = null, bd = -1;
    for (let k = 0; k < 60; k++) {
      const x = 4000 + rnd() * (WORLD_W - 8000), y = 4000 + rnd() * (WORLD_H - 8000);
      if (t.baseHeight(x, y) <= 8) continue;
      const d = seeds.length ? Math.min(...seeds.map((s) => Math.hypot(s[0] - x, s[1] - y))) : 1e9;
      if (d > bd) { bd = d; best = [x, y]; }
    }
    if (!best) break;
    seeds.push(best);
  }
  // The names were once shuffled with Array.sort and a random comparator, whose result depends on the JS engine. Fixed here (and the same 35 random
  // numbers burned) so the country is identical in every browser and on the server.
  const names = ['Fairhaven', 'Juniper', 'Kestrel', 'Galloway', 'Hollin', 'Lowmark', 'Northgate', 'Ironvale', 'Aurelia', 'Dunmere', 'Marrow', 'Brannock', 'Corvane', 'Eskwood'];
  for (let k = 0; k < 35; k++) rnd();
  seeds.forEach(([x, y], i) => {
    const h = t.baseHeight(x, y);
    const v = y / WORLD_H;
    const biome: State['biome'] = v > 0.82 ? 'arctic' : h > 650 ? 'mountain' : t.isSea(x - 4000, y) || t.isSea(x + 4000, y) || t.isSea(x, y - 4000) ? 'coast' : noise2(w.seed + 77, x / 30000, y / 30000) < 0.33 ? 'dry' : v > 0.55 ? 'forest' : 'plains';
    w.states.push({ id: i, name: names[i % names.length], x, y, capital: -1, biome });
  });
}

// ------------------------------------------------------------------ settlements
interface Site { x: number; y: number; z: number; coastal: boolean }
function siteFor(t: Terrain, x: number, y: number, R: number, relief: number): Site | null {
  const hs: number[] = [];
  const pts: XY[] = [[x, y]];
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; pts.push([x + Math.cos(a) * R * 0.5, y + Math.sin(a) * R * 0.5], [x + Math.cos(a) * R * 1.05, y + Math.sin(a) * R * 1.05]);
  }
  pts.push([x + R, y + R], [x - R, y + R], [x + R, y - R], [x - R, y - R]);
  for (const [px, py] of pts) {
    if (px < 3000 || py < 3000 || px > WORLD_W - 3000 || py > WORLD_H - 3000) return null;
    const h = t.baseHeight(px, py);
    if (h < 2 || h > 520) return null;
    const rv = t.riverAt(px, py);
    if (rv && rv.d < rv.w * 3 + 40) return null;
    hs.push(h);
  }
  const lo = Math.min(...hs), hi = Math.max(...hs);
  if (hi - lo > relief) return null;
  let coastal = false;
  const ring = R + 700;
  for (let k = 0; k < 16 && !coastal; k++) { const a = (k / 16) * Math.PI * 2; if (t.baseHeight(x + Math.cos(a) * ring, y + Math.sin(a) * ring) <= 0) coastal = true; }
  return { x, y, z: Math.round(hs.reduce((a, b) => a + b, 0) / hs.length), coastal };
}
function makeSettlements(c: Ctx): void {
  const { t, rnd, w } = c;
  const used = new Set<string>(['harborview']);
  const name = (): string => {
    for (let k = 0; k < 200; k++) {
      const n = SYL_A[Math.floor(rnd() * SYL_A.length)] + SYL_B[Math.floor(rnd() * SYL_B.length)];
      if (!used.has(n.toLowerCase())) { used.add(n.toLowerCase()); return n; }
    }
    return 'Newtown' + used.size;
  };
  const place = (kind: Kind, nm: string, near?: { x: number; y: number; min: number; max: number }, minGap = 0, filter?: (s: Site) => boolean): Settlement | null => {
    const R = HALF[kind];
    const relax = kind === 'city' ? 70 : kind === 'suburb' ? 34 : 22;
    let best = null as { s: Site; score: number } | null;
    const tryAt = (x: number, y: number): void => {
      // keep clear of every other settlement
      if (w.settlements.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + R + 1800 + minGap)) return;
      const site = siteFor(t, x, y, R, relax);
      if (!site || (filter && !filter(site))) return;
      const sc = -t.slope(x, y, 400) * 100 + rnd() * 2 + (site.coastal ? 0.8 : 0);
      if (!best || sc > best.score) best = { s: site, score: sc };
    };
    if (filter) {
      // a specific kind of site is rare: scan for it
      const x0 = near ? near.x - near.max : 5000, x1 = near ? near.x + near.max : WORLD_W - 5000;
      const y0 = near ? near.y - near.max : 5000, y1 = near ? near.y + near.max : WORLD_H - 5000;
      for (let y = y0; y <= y1; y += 400) for (let x = x0; x <= x1; x += 400) if (!near || Math.hypot(x - near.x, y - near.y) <= near.max) tryAt(x, y);
    } else {
      for (let k = 0; k < 4000; k++) {
        let x: number, y: number;
        if (near) { const a = rnd() * Math.PI * 2; const d = near.min + rnd() * (near.max - near.min); x = near.x + Math.cos(a) * d; y = near.y + Math.sin(a) * d; }
        else { x = 5000 + rnd() * (WORLD_W - 10000); y = 5000 + rnd() * (WORLD_H - 10000); }
        tryAt(x, y);
        if (k > 60 && best) break;
      }
    }
    if (!best) return null;
    const s: Settlement = { id: w.settlements.length, name: nm, kind, x: best.s.x, y: best.s.y, r: R, z: best.s.z, state: -1, coastal: best.s.coastal, seed: Math.floor(rnd() * 1e9) };
    w.settlements.push(s);
    t.addPlateau({ x: s.x, y: s.y, r: R * 1.08, blend: 450, z: s.z });
    return s;
  };
  // Harborview: a coastal town on the gulf
  const gulf = { x: 33000, y: 40000 };
  const hv = place('town', 'Harborview', { x: gulf.x, y: gulf.y, min: 9000, max: 16000 }, 0, (s) => s.coastal) ?? place('town', 'Harborview', undefined, 0, (s) => s.coastal);
  void hv;
  const cities: Settlement[] = [];
  for (let k = 0; k < 5; k++) {
    const s = place('city', name(), undefined, 12000, () => true);
    if (s) cities.push(s);
  }
  for (const city of cities) for (let k = 0; k < (city.id % 2 ? 2 : 1); k++) place('suburb', name(), { x: city.x, y: city.y, min: city.r + 3500, max: city.r + 9000 }, 0);
  for (let k = 0; k < 6; k++) place('suburb', name(), undefined, 5000);
  // harbours: more coastal places so the ferries have somewhere to go
  for (let k = 0; k < 8; k++) place(k < 2 ? 'suburb' : 'town', name(), undefined, 3000, (q) => q.coastal);
  let n = 0;
  while (n < 34) { if (!place('town', name(), undefined, 2000)) break; n++; }
  // every state needs somewhere to live: add a town in any state without one
  for (const s of w.settlements) s.state = stateOf(w, s.x, s.y);
  for (const st of w.states) {
    if (w.settlements.some((s) => stateOf(w, s.x, s.y) === st.id)) continue;
    // scan the whole state for a flat spot; a state with none (all mountain or marsh) is not a state
    place('town', name(), undefined, 0, (q) => stateOf(w, q.x, q.y) === st.id);
  }
  // drop states that are left empty, renumber, and repeat: renumbering moves the (id-dependent) borders a little
  for (let pass = 0; pass < 12; pass++) {
    for (let i = w.states.length - 1; i >= 0; i--) {
      if (!w.settlements.some((s) => stateOf(w, s.x, s.y) === w.states[i].id)) w.states.splice(i, 1);
    }
    w.states.forEach((s, i) => { s.id = i; });
    if (w.states.every((st) => w.settlements.some((s) => stateOf(w, s.x, s.y) === st.id))) break;
  }
}
function assignCapitals(c: Ctx): void {
  const { w } = c;
  const rank: Record<Kind, number> = { city: 3, suburb: 2, town: 1 };
  for (const s of w.settlements) s.state = w.stateAt(s.x, s.y);
  for (const st of w.states) {
    const mine = w.settlements.filter((s) => s.state === st.id).sort((a, b) => rank[b.kind] - rank[a.kind] || a.id - b.id);
    st.capital = mine[0]?.id ?? -1;
  }
}

// ------------------------------------------------------------------ roads and rails
const idx = (x: number, y: number): number => clamp(Math.round(y / CELL), 0, NY) * VX + clamp(Math.round(x / CELL), 0, NX);
const gridOf = { nx: VX, ny: VY, cell: CELL };
let riverFlag: Uint8Array | null = null;
let riverFlagOf: Terrain | null = null;
function flags(t: Terrain): Uint8Array {
  if (riverFlag && riverFlagOf === t) return riverFlag;
  const f = new Uint8Array(VX * VY);
  for (let j = 0; j < VY; j++) for (let i = 0; i < VX; i++) {
    const r = t.riverAt(i * CELL, j * CELL);
    if (r && r.d < r.w * 0.5 + 140) f[j * VX + i] = 1;
  }
  riverFlag = f; riverFlagOf = t;
  return f;
}

interface Layer { kind: Route['kind']; maxSlope: number; slopeK: number; bridge: number; width: number; hw: number }
const LAYER: Record<'highway' | 'rail' | 'spur', Layer> = {
  highway: { kind: 'highway', maxSlope: 0.12, slopeK: 40, bridge: 9, width: 14, hw: 9 },
  rail: { kind: 'rail', maxSlope: 0.032, slopeK: 900, bridge: 12, width: 6, hw: 5 },
  spur: { kind: 'spur', maxSlope: 0.14, slopeK: 30, bridge: 9, width: 9, hw: 7 },
};

/** Find a path between two points over land, as a smoothed polyline with ground levels and bridges. */
function lay(c: Ctx, what: keyof typeof LAYER, from: XY, to: XY, avoid: Settlement[], relax = 1): Route | null {
  const { t } = c;
  const L = LAYER[what];
  const rf = flags(t);
  const h = t.base;
  const blocked = (k: number): boolean => {
    const x = (k % VX) * CELL, y = Math.floor(k / VX) * CELL;
    for (const s of avoid) if (Math.abs(x - s.x) < s.r + 250 && Math.abs(y - s.y) < s.r + 250) return true;
    return false;
  };
  const a = idx(from[0], from[1]), b = idx(to[0], to[1]);
  const step = (p: number, q: number, dist: number): number => {
    if (h[q] <= 0.5 || h[p] <= 0.5) return Infinity;
    const sl = Math.abs(h[q] - h[p]) / dist;
    if (sl > L.maxSlope * relax) return Infinity;
    if (q !== b && blocked(q)) return Infinity;
    let cst = dist * (1 + L.slopeK * sl * sl);
    if (rf[q]) cst += L.bridge * dist;
    return cst;
  };
  const path = astar(gridOf, a, new Set([b]), step, 500_000);
  if (!path) return null;
  const raw: XY[] = path.map((k) => [(k % VX) * CELL, Math.floor(k / VX) * CELL] as XY);
  raw[0] = from; raw[raw.length - 1] = to;
  let line = chaikin(simplify(raw, CELL * 0.6), 3);
  const rs = resample(line, 20);
  line = rs.pts;
  if (line.some(([x, y]) => t.baseHeight(x, y) <= 0.3)) { // smoothing cut a corner into the sea: keep the raw cells
    line = resample(raw, 20).pts;
  }
  const rsx = resample(line, 20);
  return finishRoute(c, L, rsx.pts, rsx.s);
}
function finishRoute(c: Ctx, L: Layer, pts: XY[], s: number[]): Route {
  const { t, w } = c;
  const n = pts.length;
  const hz = pts.map(([x, y]) => t.baseHeight(x, y));
  // find water spans (rivers) on the centre line
  const wet = pts.map(([x, y]) => { const r = t.riverAt(x, y); return !!r && r.d < r.w * 0.5 + 10 ? r.z : null; });
  const bridges: Bridge[] = [];
  for (let i = 0; i < n; i++) {
    if (wet[i] === null) continue;
    let j = i;
    while (j + 1 < n && wet[j + 1] !== null) j++;
    const i0 = Math.max(0, i - 3), i1 = Math.min(n - 1, j + 3);
    bridges.push({ s0: s[i0], s1: s[i1], z0: 0, z1: 0, i0, i1 });
    i = j;
  }
  // smooth the ground profile, then lay each bridge as a straight deck above the water
  const z = hz.slice();
  const win = L.kind === 'rail' ? 10 : 6;
  const sm = z.map((_, i) => { let a = 0, m = 0; for (let k = Math.max(0, i - win); k <= Math.min(n - 1, i + win); k++) { a += z[k]; m++; } return a / m; });
  for (const b of bridges) {
    let wz = -1e9;
    for (let i = b.i0; i <= b.i1; i++) if (wet[i] !== null) wz = Math.max(wz, wet[i]!);
    b.z0 = Math.max(sm[b.i0], wz + 5);
    b.z1 = Math.max(sm[b.i1], wz + 5);
    for (let i = b.i0; i <= b.i1; i++) sm[i] = b.z0 + (b.z1 - b.z0) * ((i - b.i0) / Math.max(1, b.i1 - b.i0));
  }
  // embankments: raise the approach so the grade never exceeds the limit (decks only ever pull the road up)
  const g = (L.kind === 'rail' ? 0.022 : 0.07) * 20;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n; i++) sm[i] = Math.max(sm[i], sm[i - 1] - g);
    for (let i = n - 2; i >= 0; i--) sm[i] = Math.max(sm[i], sm[i + 1] - g);
  }
  for (const b of bridges) { b.z0 = sm[b.i0]; b.z1 = sm[b.i1]; }
  const id = w.roads.length + w.rails.length;
  return { id, kind: L.kind, name: '', a: null, b: null, pts, z: sm, s, width: L.width, bridges };
}
function grade(c: Ctx, r: Route, hw: number): void {
  const list: Graded[] = [];
  const inBridge = (i: number): boolean => r.bridges.some((b) => i >= b.i0 && i < b.i1);
  for (let i = 0; i < r.pts.length - 1; i++) {
    if (inBridge(i)) continue;
    list.push({ x0: r.pts[i][0], y0: r.pts[i][1], x1: r.pts[i + 1][0], y1: r.pts[i + 1][1], z0: r.z[i], z1: r.z[i + 1], hw });
  }
  c.t.addGraded(list);
}
function trimTo(r: Route, a: Settlement | null, b: Settlement | null): Route {
  // cut the line where it enters each settlement's square (the town's own streets take over from there)
  let i0 = 0, i1 = r.pts.length - 1;
  if (a) while (i0 < i1 && Math.abs(r.pts[i0][0] - a.x) < a.r && Math.abs(r.pts[i0][1] - a.y) < a.r) i0++;
  if (b) while (i1 > i0 && Math.abs(r.pts[i1][0] - b.x) < b.r && Math.abs(r.pts[i1][1] - b.y) < b.r) i1--;
  if (i0 > 0) i0--;
  if (i1 < r.pts.length - 1) i1++;
  const off = r.s[i0];
  const br = r.bridges.filter((q) => q.i0 >= i0 && q.i1 <= i1).map((q) => ({ ...q, i0: q.i0 - i0, i1: q.i1 - i0, s0: q.s0 - off, s1: q.s1 - off }));
  return { ...r, pts: r.pts.slice(i0, i1 + 1), z: r.z.slice(i0, i1 + 1), s: r.s.slice(i0, i1 + 1).map((v) => v - off), bridges: br };
}
/** Minimum spanning tree plus a few extra links, over the given settlements. */
function links(list: Settlement[], extra: number): Array<[Settlement, Settlement]> {
  const out: Array<[Settlement, Settlement]> = [];
  const inTree = new Set<number>([list[0]?.id]);
  const d = (a: Settlement, b: Settlement): number => Math.hypot(a.x - b.x, a.y - b.y);
  while (inTree.size < list.length) {
    let best: [Settlement, Settlement] | null = null, bd = Infinity;
    for (const a of list) if (inTree.has(a.id)) for (const b of list) if (!inTree.has(b.id) && d(a, b) < bd) { bd = d(a, b); best = [a, b]; }
    if (!best) break;
    inTree.add(best[1].id);
    out.push(best);
  }
  const has = (a: Settlement, b: Settlement): boolean => out.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
  for (const a of list) {
    const near = list.filter((b) => b !== a).sort((p, q) => d(a, p) - d(a, q)).slice(0, extra);
    for (const b of near) if (!has(a, b) && d(a, b) < 26000) out.push([a, b]);
  }
  return out;
}
function components(list: Settlement[], edges: Array<[number, number]>): Settlement[][] {
  const par = new Map<number, number>(list.map((s) => [s.id, s.id]));
  const f = (x: number): number => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x)!)!); x = par.get(x)!; } return x; };
  for (const [a, b] of edges) par.set(f(a), f(b));
  const g = new Map<number, Settlement[]>();
  for (const s of list) { const r = f(s.id); (g.get(r) ?? g.set(r, []).get(r)!).push(s); }
  return [...g.values()];
}
function makeHighways(c: Ctx): void {
  const { w, t } = c;
  const list = w.settlements;
  const done: Array<[number, number]> = [];
  const nameOf = (a: Settlement, b: Settlement): string => (a.kind === 'city' && b.kind === 'city' ? 'Interstate' : a.kind === 'town' || b.kind === 'town' ? 'County Road' : 'State Highway');
  let hn = 1;
  const connect = (a: Settlement, b: Settlement, relax: number): boolean => {
    const avoid = list.filter((s) => s !== a && s !== b);
    const r = lay(c, 'highway', [a.x, a.y], [b.x, b.y], avoid, relax);
    if (!r) return false;
    const tr = trimTo(r, a, b);
    tr.a = a.id; tr.b = b.id;
    tr.kind = nameOf(a, b) === 'County Road' ? 'road' : 'highway';
    tr.name = `${nameOf(a, b)} ${hn++}`;
    tr.id = w.roads.length;
    if (tr.kind === 'road') tr.width = 10;
    w.roads.push(tr);
    grade(c, tr, tr.kind === 'highway' ? 9 : 6.5);
    done.push([a.id, b.id]);
    return true;
  };
  for (const [a, b] of links(list, 2)) connect(a, b, 1);
  // make sure everything is joined: link the closest pair across any gap, relaxing the grade if need be
  for (let guard = 0; guard < 40; guard++) {
    const comps = components(list, done);
    if (comps.length <= 1) break;
    comps.sort((p, q) => q.length - p.length);
    const main = comps[0];
    let progressed = false;
    for (const other of comps.slice(1)) {
      const pairs: Array<[Settlement, Settlement, number]> = [];
      for (const a of other) for (const b of main) pairs.push([a, b, Math.hypot(a.x - b.x, a.y - b.y)]);
      pairs.sort((p, q) => p[2] - q[2]);
      for (const [a, b] of pairs.slice(0, 12)) { if (connect(a, b, 1) || connect(a, b, 1.8) || connect(a, b, 2.6)) { progressed = true; break; } }
    }
    if (!progressed) break;
  }
  void t;
}
function makeRails(c: Ctx): void {
  const { w } = c;
  const withStation = w.settlements.filter((s) => s.kind !== 'town' || hash2(w.seed + 9, s.id, 4) < 0.55);
  // a station sits inside its settlement, on the side facing its nearest neighbour with a station
  for (const s of withStation) {
    const nb = withStation.filter((o) => o !== s).sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y))[0];
    if (!nb) continue;
    const a = Math.atan2(nb.y - s.y, nb.x - s.x);
    s.station = { x: Math.round(s.x + Math.cos(a) * s.r * 0.55), y: Math.round(s.y + Math.sin(a) * s.r * 0.55), yaw: a };
  }
  const list = withStation.filter((s) => s.station);
  const done: Array<[number, number]> = [];
  let rn = 1;
  const connect = (a: Settlement, b: Settlement, relax: number): boolean => {
    const avoid = w.settlements.filter((s) => s !== a && s !== b);
    const r = lay(c, 'rail', [a.station!.x, a.station!.y], [b.station!.x, b.station!.y], avoid, relax);
    if (!r) return false;
    r.a = a.id; r.b = b.id; r.kind = 'rail'; r.name = `Line ${rn++}`; r.id = w.rails.length;
    w.rails.push(r);
    grade(c, r, 5.5);
    done.push([a.id, b.id]);
    return true;
  };
  for (const [a, b] of links(list, 1)) connect(a, b, 1);
  for (let guard = 0; guard < 40; guard++) {
    const comps = components(list, done);
    if (comps.length <= 1) break;
    comps.sort((p, q) => q.length - p.length);
    const main = comps[0];
    let progressed = false;
    for (const other of comps.slice(1)) {
      const pairs: Array<[Settlement, Settlement, number]> = [];
      for (const a of other) for (const b of main) pairs.push([a, b, Math.hypot(a.x - b.x, a.y - b.y)]);
      pairs.sort((p, q) => p[2] - q[2]);
      for (const [a, b] of pairs.slice(0, 10)) { if (connect(a, b, 1) || connect(a, b, 1.7) || connect(a, b, 2.6)) { progressed = true; break; } }
      if (!progressed) { for (const s of other) delete s.station; }
    }
    if (!progressed) break;
  }
  // a station that ended up with no line is no station
  for (const s of list) if (!done.some(([p, q]) => p === s.id || q === s.id)) delete s.station;
}

// ------------------------------------------------------------------ ferries
function makeFerries(c: Ctx): void {
  const { w, t } = c;
  const seaV = new Uint8Array(VX * VY);
  for (let k = 0; k < VX * VY; k++) seaV[k] = t.base[k] <= -6 ? 1 : 0;
  // label water bodies
  const body = new Int32Array(VX * VY).fill(-1);
  let nb = 0;
  for (let k0 = 0; k0 < VX * VY; k0++) {
    if (!seaV[k0] || body[k0] >= 0) continue;
    const st = [k0];
    body[k0] = nb;
    while (st.length) {
      const k = st.pop()!;
      const i = k % VX, j = (k - i) / VX;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= VX || nj >= VY) continue;
        const nk = nj * VX + ni;
        if (seaV[nk] && body[nk] < 0) { body[nk] = nb; st.push(nk); }
      }
    }
    nb++;
  }
  const open = (k: number): boolean => {
    // open water: this vertex and all its neighbours are sea
    const i = k % VX, j = (k - i) / VX;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= VX || nj >= VY || !seaV[nj * VX + ni]) return false;
    }
    return true;
  };
  interface Dock { s: Settlement; pt: XY; sea: number }
  const docks: Dock[] = [];
  for (const s of w.settlements) {
    if (!s.coastal) continue;
    // walk out from the centre in each direction and take the shortest way to the sea
    let bestD = Infinity, bestA = 0;
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      for (let d = s.r; d < s.r + 1600; d += 20) { if (t.baseHeight(s.x + Math.cos(a) * d, s.y + Math.sin(a) * d) <= 0) { if (d < bestD) { bestD = d; bestA = a; } break; } }
    }
    if (bestD === Infinity) continue;
    const shore: XY = [s.x + Math.cos(bestA) * (bestD - 30), s.y + Math.sin(bestA) * (bestD - 30)];
    // the nearest open-water vertex is where the ferry starts
    let sea = -1, sd = Infinity;
    const ci = Math.round(shore[0] / CELL), cj = Math.round(shore[1] / CELL);
    for (let dj = -14; dj <= 14; dj++) for (let di = -14; di <= 14; di++) {
      const i = ci + di, j = cj + dj;
      if (i < 1 || j < 1 || i >= NX || j >= NY) continue;
      const k = j * VX + i;
      if (!open(k)) continue;
      const dd = Math.hypot(di, dj);
      if (dd < sd) { sd = dd; sea = k; }
    }
    if (sea < 0) continue;
    docks.push({ s, pt: shore, sea });
  }
  // only keep docks that share a water body with another dock
  const byBody = new Map<number, Dock[]>();
  for (const d of docks) { const b = body[d.sea]; (byBody.get(b) ?? byBody.set(b, []).get(b)!).push(d); }
  const losSea = (a: XY, b: XY): boolean => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d <= len; d += 60) { const f = d / len; if (t.baseHeight(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f) > -5) return false; }
    return true;
  };
  let fid = 0;
  for (const group of byBody.values()) {
    if (group.length < 2) continue;
    for (const d of group) d.s.dock = { x: Math.round(d.pt[0]), y: Math.round(d.pt[1]) };
    const lst = group.map((d) => d.s);
    for (const [sa, sb] of links(lst, 1)) {
      const da = group.find((d) => d.s === sa)!, db = group.find((d) => d.s === sb)!;
      const stepSea = (p: number, q: number, dist: number): number => (seaV[q] && (open(q) || q === db.sea || q === da.sea) ? dist * (open(q) ? 1 : 3) : Infinity);
      const path = astar(gridOf, da.sea, new Set([db.sea]), stepSea, 300_000);
      if (!path) continue;
      const cells: XY[] = path.map((k) => [(k % VX) * CELL, Math.floor(k / VX) * CELL] as XY);
      // string-pull: keep only the corners needed to stay over deep water
      const pts: XY[] = [da.pt];
      const full: XY[] = [da.pt, ...cells, db.pt];
      let i = 0;
      while (i < full.length - 1) {
        let j = full.length - 1;
        while (j > i + 1 && !losSea(full[i], full[j])) j--;
        pts.push(full[j]);
        i = j;
      }
      const clean = pts.filter((p, q) => q === 0 || Math.hypot(p[0] - pts[q - 1][0], p[1] - pts[q - 1][1]) > 1);
      w.ferries.push({ id: fid++, kind: 'ferry', a: sa.id, b: sb.id, pts: clean, length: polyLength(clean) });
    }
  }
  // a dock whose routes could not be laid is no dock
  for (const s of w.settlements) if (s.dock && !w.ferries.some((f) => f.a === s.id || f.b === s.id)) delete s.dock;
}

// ------------------------------------------------------------------ airports and air routes
const FG = { nx: 121, ny: 81, cell: 1000 };
function makeAirports(c: Ctx): void {
  const { w, t, rnd } = c;
  const free = new Uint8Array(FG.nx * FG.ny);
  for (let j = 0; j < FG.ny; j++) for (let i = 0; i < FG.nx; i++) free[j * FG.nx + i] = t.maxHeight(i * 1000, j * 1000, 500, 250) < NO_FLY ? 1 : 0;
  const fi = (x: number, y: number): number => clamp(Math.round(y / 1000), 0, FG.ny - 1) * FG.nx + clamp(Math.round(x / 1000), 0, FG.nx - 1);
  const cand = w.settlements.filter((s) => s.kind !== 'town' || hash2(w.seed + 13, s.id, 2) < 0.4);
  const ports: Settlement[] = [];
  for (const s of cand) {
    // a flat strip 1.5-3 km out from the town
    let best: { x: number; y: number; yaw: number; sl: number } | null = null;
    for (let k = 0; k < 40; k++) {
      const a = rnd() * Math.PI * 2;
      const d = s.r + 1400 + rnd() * 1600;
      const x = s.x + Math.cos(a) * d, y = s.y + Math.sin(a) * d;
      if (x < 4000 || y < 4000 || x > WORLD_W - 4000 || y > WORLD_H - 4000) continue;
      if (w.settlements.some((o) => o !== s && Math.hypot(o.x - x, o.y - y) < o.r + 1500)) continue;
      const yaw = Math.round((rnd() * Math.PI) / 0.2618) * 0.2618;
      const ends: XY[] = [[x - Math.cos(yaw) * 800, y - Math.sin(yaw) * 800], [x + Math.cos(yaw) * 800, y + Math.sin(yaw) * 800], [x, y]];
      if (ends.some(([ex, ey]) => { const hh = t.baseHeight(ex, ey); const rv = t.riverAt(ex, ey); return hh < 4 || hh > 500 || (rv !== null && rv.d < rv.w * 3 + 60); })) continue;
      const hs = ends.map(([ex, ey]) => t.baseHeight(ex, ey));
      const sl = Math.max(...hs) - Math.min(...hs) + t.slope(x, y, 300) * 400;
      if (!best || sl < best.sl) best = { x, y, yaw, sl };
    }
    if (!best || best.sl > 40 || !free[fi(best.x, best.y)]) continue;
    s.airport = { x: Math.round(best.x), y: Math.round(best.y), yaw: best.yaw, len: 1600 };
    t.addPlateau({ x: best.x, y: best.y, r: 900, blend: 400, z: Math.round(t.baseHeight(best.x, best.y)) });
    ports.push(s);
  }
  // spur roads join each airport to its town
  for (const s of ports) {
    const r = lay(c, 'spur', [s.x, s.y], [s.airport!.x, s.airport!.y], w.settlements.filter((o) => o !== s), 1) ?? lay(c, 'spur', [s.x, s.y], [s.airport!.x, s.airport!.y], w.settlements.filter((o) => o !== s), 2);
    if (!r) { delete s.airport; continue; }
    const tr = trimTo(r, s, null);
    tr.a = s.id; tr.b = null; tr.name = `${s.name} Airport Road`; tr.id = w.roads.length;
    w.roads.push(tr);
    grade(c, tr, 7);
  }
  const live = ports.filter((s) => s.airport);
  const losAir = (a: XY, b: XY): boolean => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / (len || 1), ny = -(b[0] - a[0]) / (len || 1);
    for (let d = 0; d <= len; d += 200) {
      const f = d / len;
      const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      if (t.baseHeight(x, y) >= NO_FLY - 50 || t.baseHeight(x + nx * 500, y + ny * 500) >= NO_FLY || t.baseHeight(x - nx * 500, y - ny * 500) >= NO_FLY) return false;
    }
    return true;
  };
  let fid = 0;
  const flown: Array<[number, number]> = [];
  const fly = (a: Settlement, b: Settlement): boolean => {
    const A = a.airport!, B = b.airport!;
    const stepAir = (_p: number, q: number, dist: number): number => (free[q] ? dist : Infinity);
    const path = astar(FG, fi(A.x, A.y), new Set([fi(B.x, B.y)]), stepAir, 100_000);
    if (!path) return false;
    const cells: XY[] = path.map((k) => [(k % FG.nx) * 1000, Math.floor(k / FG.nx) * 1000] as XY);
    const full: XY[] = [[A.x, A.y], ...cells, [B.x, B.y]];
    const pts: XY[] = [full[0]];
    let i = 0;
    while (i < full.length - 1) {
      let j = full.length - 1;
      while (j > i + 1 && !losAir(full[i], full[j])) j--;
      pts.push(full[j]);
      i = j;
    }
    w.flights.push({ id: fid++, kind: 'flight', a: a.id, b: b.id, pts, length: polyLength(pts) });
    flown.push([a.id, b.id]);
    return true;
  };
  for (const [a, b] of links(live, 2)) fly(a, b);
  // long-haul routes between the big airports (these are the ones that have to go round ranges)
  const big = live.filter((s) => s.kind !== 'town');
  for (const a of big) for (const b of big) if (a.id < b.id && !flown.some(([p, q]) => (p === a.id && q === b.id) || (p === b.id && q === a.id))) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d > 25000 && d < 70000 && hash2(w.seed + 21, a.id, b.id) < 0.6) fly(a, b); }
  // every airport reaches every other: join any island of routes to the main network
  for (let guard = 0; guard < 20; guard++) {
    const comps = components(live, flown);
    if (comps.length <= 1) break;
    comps.sort((p, q) => q.length - p.length);
    let progressed = false;
    for (const other of comps.slice(1)) {
      const pairs: Array<[Settlement, Settlement, number]> = [];
      for (const a of other) for (const b of comps[0]) pairs.push([a, b, Math.hypot(a.x - b.x, a.y - b.y)]);
      pairs.sort((p, q) => p[2] - q[2]);
      for (const [a, b] of pairs.slice(0, 8)) if (fly(a, b)) { progressed = true; break; }
      if (!progressed) for (const s of other) delete s.airport;
    }
    if (!progressed) break;
  }
  for (const s of live) if (s.airport && !w.flights.some((f) => f.a === s.id || f.b === s.id)) delete s.airport;
}

let cached: World | null = null;
/** The country. Built the first time it is asked for. */
export function getWorld(): World {
  return (cached ??= buildWorld());
}
