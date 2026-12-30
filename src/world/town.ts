// What stands in a town, suburb or city: a street grid of blocks, a main street from each highway to the centre, and on each block either
// houses or one named service building (diner, hotel, job centre, car dealer...) with a door. The same layout drives the meshes, the walking
// and driving collisions, and the doors you can enter, so they always agree. Every service maps to an interior that already exists in the
// game (the plaza shops and Harborview's businesses): see INTERIOR. Pure functions of the world.
import type { Facility, Settlement, World } from './world';
import { roadIndex } from './index';
import { clamp, hash2 } from './rng';

export const PITCH = 64;
export const STREET = 12;
export type BKind =
  | 'house' | 'apartments'
  | 'diner' | 'bakery' | 'market' | 'hardware' | 'bistro' | 'fine' | 'boutique' | 'hotel'
  | 'jobcentre' | 'realty' | 'hall'
  | 'dealer' | 'usedlot' | 'carservice' | 'modshop' | 'bikes' | 'boatshop' | 'tackle' | 'sportsstore'
  | 'station' | 'ferry' | 'airterm';
export interface Door { x: number; y: number; yaw: number }
export interface Box { x0: number; y0: number; x1: number; y1: number; h: number; color: number; kind: BKind; name: string; door: Door | null; sign: number }
export interface Axis { x0: number; y0: number; x1: number; y1: number }

/** Which room a door leads to: a plaza shop scape, or one of the business rooms (scape.ts BLDS). Houses and flats are scenery for now. */
export const INTERIOR: Record<BKind, { shop?: string; bld?: string } | null> = {
  house: null, apartments: null,
  diner: { shop: 'diner' }, bakery: { shop: 'bakery' }, market: { shop: 'market' }, hardware: { shop: 'hardware' }, bistro: { shop: 'bistro' }, fine: { shop: 'fine' }, boutique: { shop: 'boutique' }, hotel: { shop: 'hotel' },
  jobcentre: { bld: 'jobcentre' }, realty: { bld: 'realty' }, hall: { bld: 'hall' },
  dealer: { bld: 'dealer' }, usedlot: { bld: 'usedlot' }, carservice: { bld: 'carservice' }, modshop: { bld: 'modshop' }, bikes: { bld: 'bikes' }, boatshop: { bld: 'boatshop' }, tackle: { bld: 'tackle' }, sportsstore: { bld: 'sportsstore' },
  station: { bld: 'station' }, ferry: { bld: 'ferry' }, airterm: { bld: 'airterm' },
};
/** Wall colour and sign colour for each service, so you can tell a diner from a garage from a distance. */
const LOOK: Record<BKind, [number, number]> = {
  house: [0xcfc3b0, 0], apartments: [0xb5b5b0, 0],
  diner: [0xd9c27a, 0xc03a2a], bakery: [0xe2c9a0, 0x9a5a2a], market: [0xa9c08a, 0x3a8a3a], hardware: [0xb59a6a, 0xd08a20], bistro: [0xc9a0a0, 0x8a2a3a], fine: [0xd8d2c8, 0x222222], boutique: [0xd4b0c8, 0xaa3a8a], hotel: [0xc8b8a0, 0x2a4a8a],
  jobcentre: [0x9aa6ad, 0x2a7ab0], realty: [0xb0b8a0, 0x2aa07a], hall: [0xe0dccc, 0x6a2a8a],
  dealer: [0xb8c0c8, 0xd02a2a], usedlot: [0xa8a8a0, 0xd0a020], carservice: [0x8e9aa0, 0xe05a1a], modshop: [0x6a6a78, 0x9a2ad0], bikes: [0xa0b0b8, 0x20a0d0], boatshop: [0x9ab0c0, 0x1a6ab0], tackle: [0xa8b490, 0x2a8a6a], sportsstore: [0xc0a898, 0x3a6ad0],
  station: [0xb8a890, 0x8a3b32], ferry: [0x90a8b8, 0x1a5a9a], airterm: [0xc0c8d0, 0x2a4a6a],
};
const HEIGHT: Record<BKind, [number, number]> = {
  house: [4, 7], apartments: [12, 40],
  diner: [4.5, 6], bakery: [5, 7], market: [5, 7], hardware: [5, 7], bistro: [5.5, 8], fine: [6, 9], boutique: [5.5, 8], hotel: [12, 22],
  jobcentre: [6, 9], realty: [5, 7], hall: [11, 15],
  dealer: [6, 8], usedlot: [4.5, 6], carservice: [5.5, 7], modshop: [6, 8], bikes: [5, 7], boatshop: [5.5, 7], tackle: [4.5, 6], sportsstore: [6, 8],
  station: [7, 8], ferry: [6, 7], airterm: [8, 10],
};

// ------------------------------------------------------------------ names
const FIRST = ['Maple', 'Cedar', 'Willow', 'Harbor', 'Summit', 'Golden', 'Silver', 'Copper', 'Lantern', 'Anchor', 'Oak', 'Birch', 'Sunrise', 'Meadow', 'Ironwood', 'Blue Heron', 'Red Fox', 'Lucky', 'Old Mill', 'Corner'];
const PEOPLE = ['Joe', 'Maria', 'Sam', 'Nina', 'Tom', 'Rosa', 'Ben', 'Ada', 'Lou', 'Mae', 'Gus', 'Ivy', 'Hank', 'Pearl', 'Otis', 'June'];
const NAME_FORMS: Record<BKind, string[]> = {
  house: ['House'], apartments: ['Apartments'],
  diner: ["{p}'s Diner", 'The {f} Diner', '{t} Diner', 'Blue Plate Diner', '{f} Grill', 'The Hungry {p}', '{f} Street Diner', "{p} & Sons Diner", 'Last Stop Diner', '{t} Griddle'],
  bakery: ['{f} Bakery', "{p}'s Bakehouse", '{t} Bread Co.', 'The Daily Loaf', '{f} Café', 'Sweet {p}', '{f} Pastry Shop', 'The Rolling Pin'],
  market: ['{t} Market', '{f} Grocers', "{p}'s Corner Store", 'Fresh Basket', 'Town & Country Foods', '{f} Foods', 'Main Street Market', "{p}'s Pantry"],
  hardware: ['{t} Hardware', "{p}'s Tools & Supply", '{f} Lumber & Hardware', 'Fix-It Depot', 'Nail & Board', '{f} Supply Co.'],
  bistro: ['Bistro {f}', 'The {f} Table', 'Café {t}', "{p}'s Kitchen"],
  fine: ['The {t} Room', 'Maison {f}', 'The Gilded {f}', 'Le {f}'],
  boutique: ['{f} & Co.', 'Atelier {t}', 'The {f} Boutique', 'Maison {p}'],
  hotel: ['{t} Inn', 'The {f} Hotel', 'Grand {t} Hotel', '{f} Lodge', 'Hotel {t}'],
  jobcentre: ['{t} Job Centre', 'Work {t}', '{t} Employment Office'],
  realty: ['{t} Realty', '{f} Homes & Land', "{p}'s Estate Agents"],
  hall: ['{t} Town Hall', '{t} City Hall', 'Civic Centre of {t}'],
  dealer: ['{t} Motors', 'Prestige {f} Motors', '{f} Auto Sales', 'Premier {t} Cars'],
  usedlot: ["Honest {p}'s Used Cars", '{t} Pre-Owned', '{f} Car Lot', "{p}'s Bargain Motors"],
  carservice: ['{f} Garage', '{t} Service Station', 'Quick Fix {t}', "{p}'s Auto Repair"],
  modshop: ['{f} Customs', 'Chrome & {f}', '{t} Tuning', "{p}'s Mod Shop"],
  bikes: ['{t} Cycles', 'Two-Wheel {f}', "{p}'s Bike Shop"],
  boatshop: ['{t} Marine', '{f} Boats & Marine', "{p}'s Chandlery"],
  tackle: ['{f} Tackle', '{t} Bait & Tackle', "{p}'s Hook & Line"],
  sportsstore: ['{t} Sports', 'Home Team Sports', '{f} Athletics'],
  station: ['{t} Station'], ferry: ['{t} Ferry Terminal'], airterm: ['{t} Airport'],
};
export function nameOf(kind: BKind, s: Settlement, a: number, b: number): string {
  const forms = NAME_FORMS[kind];
  const f = forms[Math.floor(hash2(s.seed + 7, a, b) * forms.length)];
  return f.replace('{t}', s.name).replace('{f}', FIRST[Math.floor(hash2(s.seed + 8, a, b) * FIRST.length)]).replace('{p}', PEOPLE[Math.floor(hash2(s.seed + 9, a, b) * PEOPLE.length)]);
}

// ------------------------------------------------------------------ streets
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
/** A building keeps 12 m clear of every main street, road and railway. */
function clearOfRoads(w: World, s: Settlement, b: { x0: number; y0: number; x1: number; y1: number }): boolean {
  const pts: Array<[number, number]> = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], [(b.x0 + b.x1) / 2, b.y0], [(b.x0 + b.x1) / 2, b.y1], [b.x0, (b.y0 + b.y1) / 2], [b.x1, (b.y0 + b.y1) / 2]];
  const idx = roadIndex(w);
  for (const a of axesOf(w, s)) for (const [x, y] of pts) if (distToAxis(a, x, y) < 12) return false;
  for (const [x, y] of pts) if (idx.nearest(x, y, 12, true)) return false;
  // and out of rivers and the sea, including a doorstep's width around the building
  for (const [x, y] of [...pts, [b.x0 - 3, b.y0 - 3], [b.x1 + 3, b.y0 - 3], [b.x0 - 3, b.y1 + 3], [b.x1 + 3, b.y1 + 3], [(b.x0 + b.x1) / 2, b.y0 - 3], [(b.x0 + b.x1) / 2, b.y1 + 3], [b.x0 - 3, (b.y0 + b.y1) / 2], [b.x1 + 3, (b.y0 + b.y1) / 2]]) if (w.terrain.waterAt(x, y) !== null) return false;
  return true;
}

// ------------------------------------------------------------------ the plan: which blocks hold which service
const rankCache = new WeakMap<World, Map<number, Map<string, BKind>>>();
const cellCache = new WeakMap<World, Map<string, Box[]>>();
const cellsPerSide = (s: Settlement): number => Math.floor((2 * s.r) / PITCH);
function validCell(w: World, s: Settlement, i: number, j: number): boolean {
  const cx = s.x - s.r + i * PITCH + PITCH / 2, cy = s.y - s.r + j * PITCH + PITCH / 2;
  return Math.hypot(cx - s.x, cy - s.y) < s.r * 0.97 && w.terrain.waterAt(cx, cy) === null && w.terrain.height(cx, cy) > 1.5;
}
/** The services every settlement has, in the order they claim blocks nearest the centre. */
export function essentials(s: Settlement): BKind[] {
  const town: BKind[] = ['hall', 'diner', 'market', 'hotel', 'jobcentre', 'realty'];
  if (s.coastal) town.push('tackle');
  if (s.kind === 'town') return town;
  const sub: BKind[] = [...town, 'bakery', 'hardware', 'carservice', 'sportsstore', 'bikes', 'usedlot', 'bistro'];
  if (s.coastal) sub.push('boatshop');
  if (s.kind === 'suburb') return sub;
  return [...sub, 'dealer', 'modshop', 'boutique', 'fine', 'dealer', 'diner', 'market', 'hotel', 'carservice', 'bistro', 'bakery', 'diner', 'sportsstore'];
}
/** Extra shops scattered through busy blocks, by size of settlement. */
const FILLER: Record<Settlement['kind'], BKind[]> = {
  town: ['diner', 'market', 'bakery', 'hardware'],
  suburb: ['diner', 'market', 'bakery', 'hardware', 'bistro', 'boutique', 'sportsstore', 'carservice'],
  city: ['diner', 'market', 'bakery', 'hardware', 'bistro', 'boutique', 'sportsstore', 'carservice', 'fine', 'bikes'],
};

function serviceBox(w: World, s: Settlement, kind: BKind, i: number, j: number): Box | null {
  const bx = s.x - s.r + i * PITCH, by = s.y - s.r + j * PITCH;
  const inset = 4 + hash2(s.seed + 21, i, j) * 3;
  const wide = kind === 'dealer' || kind === 'hotel' || kind === 'hall' || kind === 'modshop' ? 4 : 8;
  const b = { x0: bx + STREET / 2 + inset - (4 - wide / 2 + 2), y0: by + STREET / 2 + inset - (4 - wide / 2 + 2), x1: bx + PITCH - STREET / 2 - inset + (4 - wide / 2 + 2), y1: by + PITCH - STREET / 2 - inset + (4 - wide / 2 + 2) };
  if (!clearOfRoads(w, s, b)) return null;
  const [lo, hi] = HEIGHT[kind];
  const [wall, sign] = LOOK[kind];
  const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, dx = s.x - mx, dy = s.y - my;
  // the door is on the side that faces the middle of town
  const door: Door = Math.abs(dx) >= Math.abs(dy)
    ? dx >= 0 ? { x: b.x1 + 1.8, y: my, yaw: Math.PI } : { x: b.x0 - 1.8, y: my, yaw: 0 }
    : dy >= 0 ? { x: mx, y: b.y1 + 1.8, yaw: -Math.PI / 2 } : { x: mx, y: b.y0 - 1.8, yaw: Math.PI / 2 };
  const core = 1 - Math.hypot(mx - s.x, my - s.y) / s.r;
  const h = kind === 'hotel' || kind === 'hall' ? lo + (hi - lo) * clamp(core + hash2(s.seed + 23, i, j) * 0.3, 0, 1) : lo + (hi - lo) * hash2(s.seed + 22, i, j);
  return { ...b, h, color: wall, kind, name: nameOf(kind, s, i, j), door, sign };
}
/** The block-by-block assignment of services, computed once per settlement. */
function planOf(w: World, s: Settlement): Map<string, BKind> {
  let m = rankCache.get(w);
  if (!m) rankCache.set(w, (m = new Map()));
  const got = m.get(s.id);
  if (got) return got;
  const plan = new Map<string, BKind>();
  const n = cellsPerSide(s);
  const cells: Array<{ i: number; j: number; d: number }> = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (!validCell(w, s, i, j)) continue;
    const cx = s.x - s.r + i * PITCH + PITCH / 2, cy = s.y - s.r + j * PITCH + PITCH / 2;
    cells.push({ i, j, d: Math.hypot(cx - s.x, cy - s.y) + hash2(s.seed + 30, i, j) * PITCH * 2.2 });
  }
  cells.sort((a, b) => a.d - b.d);
  let c = 0;
  for (const kind of essentials(s)) {
    while (c < cells.length) {
      const { i, j } = cells[c++];
      if (serviceBox(w, s, kind, i, j)) { plan.set(`${i}:${j}`, kind); break; }
    }
  }
  m.set(s.id, plan);
  return plan;
}

/** The buildings on one block of a settlement's street grid (i, j count from its south-west corner). */
export function blockBoxes(w: World, s: Settlement, i: number, j: number): Box[] {
  let m = cellCache.get(w);
  if (!m) cellCache.set(w, (m = new Map()));
  const key = `${s.id}:${i}:${j}`;
  const got = m.get(key);
  if (got) return got;
  let out: Box[] = [];
  if (validCell(w, s, i, j)) {
    const bx = s.x - s.r + i * PITCH, by = s.y - s.r + j * PITCH;
    const cx = bx + PITCH / 2, cy = by + PITCH / 2;
    const core = 1 - Math.hypot(cx - s.x, cy - s.y) / s.r;
    let kind: BKind | undefined = planOf(w, s).get(`${i}:${j}`);
    // busy blocks near the middle get more shops; the rest are homes
    if (!kind && hash2(s.seed + 31, i, j) < clamp(core * (s.kind === 'town' ? 0.5 : 0.9) - 0.12, 0, 0.7)) kind = FILLER[s.kind][Math.floor(hash2(s.seed + 32, i, j) * FILLER[s.kind].length)];
    const sb = kind ? serviceBox(w, s, kind, i, j) : null;
    if (sb) out = [sb];
    else {
      const flats = s.kind === 'city' && core > 0.25 && hash2(s.seed + 33, i, j) < 0.55;
      const n = flats ? 1 : s.kind === 'town' ? 2 : 1 + Math.floor(hash2(s.seed + 34, i, j) * 3.4);
      const x0 = bx + STREET / 2, y0 = by + STREET / 2, side = PITCH - STREET;
      const cols = n > 2 ? 2 : 1, rows = Math.ceil(n / cols);
      for (let k = 0; k < n; k++) {
        const c = k % cols, r = Math.floor(k / cols);
        const w0 = side / cols, h0 = side / rows;
        const inset = flats ? 7 : 3 + hash2(s.seed + 1, i * 7 + k, j) * 4;
        const bb = { x0: x0 + c * w0 + inset, y0: y0 + r * h0 + inset, x1: x0 + (c + 1) * w0 - inset, y1: y0 + (r + 1) * h0 - inset };
        if (!clearOfRoads(w, s, bb)) continue;
        const kindH: BKind = flats ? 'apartments' : 'house';
        const [lo, hi] = HEIGHT[kindH];
        const h = flats ? lo + (hi - lo) * clamp(core * 1.4, 0, 1) * (0.5 + hash2(s.seed + 2, i + k, j) * 0.8) : lo + (hi - lo) * hash2(s.seed + 2, i + k * 13, j);
        const palette = [0xcfc3b0, 0xb8a58c, 0xa86a52, 0xd9d2c4, 0x9aa6ad, 0xc9b27a, 0x8e9a7a, 0xb5b5b0];
        out.push({ ...bb, h, color: palette[Math.floor(hash2(s.seed + 3, i + k, j * 3) * palette.length)], kind: kindH, name: flats ? 'Apartments' : 'House', door: null, sign: 0 });
      }
    }
  }
  m.set(key, out);
  return out;
}

// ------------------------------------------------------------------ stations, ferry terminals and airport terminals
const facCache = new WeakMap<World, Box[]>();
function facilityBox(w: World, s: Settlement, f: Facility, kind: 'station' | 'ferry' | 'airterm'): Box | null {
  const yaw = f.yaw ?? 0, ux = Math.cos(yaw), uy = Math.sin(yaw), nx = -uy, ny = ux;
  // building centre: set back from the platform / pier / runway, facing it
  const back = kind === 'station' ? 11 : kind === 'ferry' ? 18 : 75;
  const [len, wid] = kind === 'station' ? [32, 10] : kind === 'ferry' ? [24, 12] : [40, 14];
  const sx = kind === 'ferry' ? -1 : 1;
  const cx = f.x + (kind === 'ferry' ? ux * -back : nx * back * sx), cy = f.y + (kind === 'ferry' ? uy * -back : ny * back * sx);
  const along = kind === 'ferry' ? [nx, ny] : [ux, uy];
  const ax = Math.abs(along[0]) > Math.abs(along[1]) ? 1 : 0;
  const hl = (ax ? len : wid) / 2, hw = (ax ? wid : len) / 2;
  const b = { x0: cx - hl, y0: cy - hw, x1: cx + hl, y1: cy + hw };
  if (w.terrain.height(cx, cy) < 1.5 || w.terrain.waterAt(cx, cy)) return null;
  const mx = cx, my = cy, tx = f.x, ty = f.y, dx = tx - mx, dy = ty - my;
  const door: Door = Math.abs(dx) >= Math.abs(dy)
    ? dx >= 0 ? { x: b.x1 + 1.8, y: my, yaw: Math.PI } : { x: b.x0 - 1.8, y: my, yaw: 0 }
    : dy >= 0 ? { x: mx, y: b.y1 + 1.8, yaw: -Math.PI / 2 } : { x: mx, y: b.y0 - 1.8, yaw: Math.PI / 2 };
  const [lo, hi] = HEIGHT[kind];
  return { ...b, h: (lo + hi) / 2, color: LOOK[kind][0], kind, name: nameOf(kind, s, 1, 1), door, sign: LOOK[kind][1] };
}
/** Station, ferry and airport terminals, with doors, for the whole world. */
export function facilityBoxes(w: World): Array<Box & { settlement: number }> {
  let l = facCache.get(w) as Array<Box & { settlement: number }> | undefined;
  if (l) return l;
  l = [];
  for (const s of w.settlements) {
    for (const [f, kind] of [[s.station, 'station'], [s.dock, 'ferry'], [s.airport, 'airterm']] as const) {
      if (!f) continue;
      const b = facilityBox(w, s, f, kind);
      if (b) l.push({ ...b, settlement: s.id });
    }
  }
  facCache.set(w, l);
  return l;
}

/** The building (house, shop or terminal) at a point, if any. */
export function solidAt(w: World, x: number, y: number): Box | null {
  const s = w.settlementAt(x, y);
  if (s) {
    const i = Math.floor((x - (s.x - s.r)) / PITCH), j = Math.floor((y - (s.y - s.r)) / PITCH);
    for (const b of blockBoxes(w, s, i, j)) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b;
  }
  for (const b of facilityBoxes(w)) if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return b;
  return null;
}
/** The nearest enterable door within `reach` metres of a point. */
export function doorNear(w: World, x: number, y: number, reach = 2.8): { box: Box; settlement: Settlement; d: number } | null {
  let best: { box: Box; settlement: Settlement; d: number } | null = null;
  const consider = (b: Box, s: Settlement): void => {
    if (!b.door || !INTERIOR[b.kind]) return;
    const d = Math.hypot(b.door.x - x, b.door.y - y);
    if (d <= reach && (!best || d < best.d)) best = { box: b, settlement: s, d };
  };
  const s = w.settlementAt(x, y, 20);
  if (s) {
    const i0 = Math.floor((x - 8 - (s.x - s.r)) / PITCH), i1 = Math.floor((x + 8 - (s.x - s.r)) / PITCH), j0 = Math.floor((y - 8 - (s.y - s.r)) / PITCH), j1 = Math.floor((y + 8 - (s.y - s.r)) / PITCH);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (i >= 0 && j >= 0 && i < cellsPerSide(s) && j < cellsPerSide(s)) for (const b of blockBoxes(w, s, i, j)) consider(b, s);
  }
  for (const b of facilityBoxes(w)) if (Math.abs(b.x0 - x) < 120 && Math.abs(b.y0 - y) < 120) consider(b, w.settlements[b.settlement]);
  return best;
}
export const cellRange = (s: Settlement, x0: number, x1: number): [number, number] => {
  const n = cellsPerSide(s);
  return [Math.max(0, Math.floor((x0 - (s.x - s.r)) / PITCH)), Math.min(n - 1, Math.floor((x1 - (s.x - s.r)) / PITCH))];
};
