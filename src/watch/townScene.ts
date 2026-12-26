// Meshes for the open-world town (see town.ts for the layout).
import { mat4Multiply, mat4RotationY, mat4RotationZ, mat4Translation } from '../engine/mat4';
import { addGarage, garageSite } from './garage';
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import { BAY, PIERS, PROMENADE } from './harbor';
import { BUILDINGS, LOTS, ROADS, SIDEWALK, TOWER_SITE as SITE, TOWN_BOUNDS, TREES, roadAt, roadEdgeDist, type Building, type Facing, type Lot } from './city';
import { newPlan } from './catalog';
import { WALL_H, allEdges, edgeKey, type Plan } from './plan';
import { buildHomeShell } from './scenes';
import { SEASON_PAL } from './seasonFx';
import type { Season } from './calendar';

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Rotation that turns a "door on the south wall" building so its door faces `f`. */
const SOUTH_DOOR_ROT: Record<Facing, number> = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
/** Rotation that turns a "front toward +y (north)" plan (the home editor's frame) so its front faces `f`. */
const NORTH_FRONT_ROT: Record<Facing, number> = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 };

function addBuilding(b: MeshBuilder, q: Building): void {
  // Built in its own frame (centre at the origin, door on the south wall) and turned to face its street.
  const ew = q.facing === 'e' || q.facing === 'w';
  const w = ew ? q.y1 - q.y0 : q.x1 - q.x0;
  const d = ew ? q.x1 - q.x0 : q.y1 - q.y0;
  b.setTransform(mat4Multiply(mat4Translation((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 0), mat4RotationZ(SOUTH_DOOR_ROT[q.facing])));
  const cx = 0;
  const cy = 0;
  const lq = { ...q, x0: -w / 2, x1: w / 2, y0: -d / 2, y1: d / 2 };
  addBuildingLocal(b, lq, w, d, cx, cy);
  b.setTransform(null);
}

function addBuildingLocal(b: MeshBuilder, q: Building, w: number, d: number, cx: number, cy: number): void {
  const c = hex(q.color);
  b.box(cx, cy, q.h / 2, w, d, q.h, c);
  b.box(cx, cy, q.h + 0.25, w + 0.8, d + 0.8, 0.5, shade(c, 0.6)); // roof slab
  // Door and a lit sign band above it, on the south wall.
  b.box(cx, q.y0 - 0.05, 1.2, 2.2, 0.25, 2.4, hex(0x2b2118));
  b.box(cx, q.y0 - 0.12, 2.9, Math.min(w - 1, 9), 0.2, 1.1, hex(0xf4efe0));
  if (q.kind === 'shop') {
    b.box(cx, q.y0 - 1.0, 3.7, w - 1, 2.2, 0.15, c); // awning
    for (let i = -3; i <= 3; i += 2) b.box(cx + i * (w / 8), q.y0 - 1.0, 3.72, w / 8, 2.2, 0.16, hex(0xf2f2f2));
    for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 - 1.8), q.y0 - 0.3, 1.6, 2.8, 0.1, 1.6, hex(0xbfe0f0)); // windows
  } else if (q.kind === 'stadium') {
    // Tiered bowl look: banded walls, flood-light towers and a big front arch.
    for (let i = 0; i < 4; i++) b.box(cx, cy, 4 + i * 3.4, w + 1.2 - i * 0.4, d + 1.2 - i * 0.4, 0.5, i % 2 ? hex(0xd7dae0) : hex(0x7c828d));
    for (const sx of [-1, 1]) for (const sy of [0, 1]) b.box(cx + sx * (w / 2 + 2), q.y0 + sy * d, 11, 1.2, 1.2, 22, hex(0x555a63));
    b.box(cx, q.y0 - 0.2, 7, 10, 0.5, 8, hex(0x3d424b));
    b.box(cx, q.y0 - 0.5, 6.5, 6.5, 0.4, 7, hex(0x15181c)); // the entrance
    for (let i = -2; i <= 2; i++) b.box(cx + i * 3.2, q.y0 - 0.2, 14.5, 1.4, 0.4, 1.4, i % 2 ? hex(0xffffff) : hex(0xe10600)); // flag blocks
  } else if (q.kind === 'park') {
    // A green gatehouse: stone pillars, a hanging sign and a flower bed so it reads as a park entrance, not a shop.
    for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 - 1), q.y0 - 0.4, 2.2, 1.6, 1.6, 4.4, hex(0x8a8f86));
    b.box(cx, q.y0 - 0.4, 4.6, w - 1, 1.2, 1.0, hex(0xf4efe0));
    b.box(cx, q.y0 - 0.5, 4.6, w - 3, 0.2, 0.6, hex(0x2c7a3c));
    b.box(cx, q.y0 - 0.5, 0.35, w - 5, 1.0, 0.7, hex(0xd8527a));
    for (let i = -2; i <= 2; i++) b.cone(cx + i * 2.6, cy, q.h, 1.5, 3.2, 8, hex(0x2f7a38));
  } else if (q.kind === 'arena') {
    for (let i = -3; i <= 3; i++) b.box(cx + i * (w / 7), q.y0 - 0.5, q.h / 2, 1.6, 1.6, q.h, hex(0xcfc6dd)); // columns
    b.box(cx, q.y0 - 0.5, q.h + 1.2, w - 2, 1.6, 1.6, hex(0xcfc6dd));
    b.box(cx, q.y0 - 0.55, 3, 5, 0.4, 6, hex(0x1a1224));
    for (const sx of [-1, 1]) b.box(cx + sx * 3.4, q.y0 - 1.2, 2.4, 0.9, 0.9, 4.8, hex(0xb08a2e)); // gate torches
    for (const sx of [-1, 1]) b.box(cx + sx * 3.4, q.y0 - 1.2, 5.1, 1.1, 1.1, 0.6, hex(0xff9a2a));
  } else if (q.kind === 'venue') {
    // A rounded-looking bowl: banded walls, light towers, a big arch and a sport badge on the front.
    for (let i = 0; i < 3; i++) b.box(cx, cy, 3 + i * 3, w + 1 - i * 0.5, d + 1 - i * 0.5, 0.5, i % 2 ? hex(0xe0e3e8) : shade(c, 0.7));
    for (const sx of [-1, 1]) for (const sy of [0, 1]) b.box(cx + sx * (w / 2 + 1.5), q.y0 + sy * d, 9, 1, 1, 18, hex(0x555a63));
    b.box(cx, q.y0 - 0.4, 3.4, 6.5, 0.5, 6.8, hex(0x15181c));
    b.box(cx, q.y0 - 0.2, q.h + 2.6, 10, 0.5, 2.6, hex(0xf4efe0)); // sign
    if (q.sport === 'basketball') b.box(cx, q.y0 - 0.6, q.h + 2.6, 1.8, 0.3, 1.8, hex(0xe8581c));
    else if (q.sport === 'soccer') b.box(cx, q.y0 - 0.6, q.h + 2.6, 1.8, 0.3, 1.8, hex(0xffffff));
    else if (q.sport === 'football') b.box(cx, q.y0 - 0.6, q.h + 2.6, 2.6, 0.3, 1.3, hex(0x7a3b12));
    else b.box(cx, q.y0 - 0.6, q.h + 2.6, 1.4, 0.3, 1.4, hex(0xffffff));
  } else if (q.kind === 'sports') {
    for (let i = 0; i < 3; i++) b.box(q.x0 + 5 + i * 6, q.y0 - 0.12, 3.6, 4.4, 0.15, 2.4, i === 1 ? hex(0x38d35a) : hex(0x1e90ff)); // screens
  } else if (q.kind === 'job') {
    for (let i = -4; i <= 4; i++) b.box(cx + i * 1.9, q.y0 - 0.15, 0.6, 1.0, 0.2, 1.2, i % 2 ? hex(0x111111) : hex(0xf2c230)); // hazard stripes
    if (q.id === 'construction') {
      b.box(cx + 5, cy, q.h + 6, 0.6, 0.6, 12, hex(0xe0a020)); // tower crane
      b.box(cx + 1, cy, q.h + 12, 12, 0.5, 0.5, hex(0xe0a020));
      b.box(cx - 4, cy, q.h + 11, 2.6, 1.2, 1.2, hex(0x555b66));
    } else {
      b.box(cx, q.y0 - 0.3, q.h + 1.4, 7, 0.3, 1.6, hex(0xf4efe0)); // name board
      b.box(cx, q.y0 - 0.5, q.h + 1.4, 5.6, 0.1, 0.9, hex(q.color));
    }
  } else if (q.kind === 'store') {
    b.box(cx, q.y0 - 1.0, 3.7, w - 1, 2.2, 0.15, hex(0xf2f2f2)); // awning
    for (let i = -3; i <= 3; i += 2) b.box(cx + i * (w / 8), q.y0 - 1.0, 3.72, w / 8, 2.2, 0.16, hex(0xc83a8a));
    for (const sx of [-1, 1]) {
      b.box(cx + sx * (w / 2 - 2.2), q.y0 - 0.3, 1.6, 3.2, 0.1, 1.8, hex(0xbfe0f0)); // windows
      b.box(cx + sx * (w / 2 - 2.2), q.y0 - 0.55, 1.0, 0.5, 0.35, 1.6, hex(sx < 0 ? 0x3a8fd8 : 0xe8b82a)); // mannequins
      b.ellipsoid([cx + sx * (w / 2 - 2.2), q.y0 - 0.55, 2.0], 0.2, 0.2, 0.22, 8, 6, () => hex(0xeeeeee));
    }
    b.box(cx, q.y0 - 0.4, 5.2, 1.8, 0.3, 1.2, hex(0xe8662a)); // giant shoebox on the roof
    b.box(cx, q.y0 - 0.4, 5.9, 1.9, 0.35, 0.2, hex(0xc04a1a));
  } else if (q.kind === 'realty') {
    b.box(cx - 3.5, q.y0 - 0.2, 2.2, 0.15, 0.15, 4.4, hex(0xe9e6df));
    b.box(cx - 3.5, q.y0 - 0.5, 3.6, 3.2, 0.6, 1.4, hex(0xf2c230)); // "for sale" board
  } else if (q.kind === 'place') {
    // a shop front: big windows either side of the door, a striped awning in the building's colour, a sign board, a roof edge
    const awn = hex(q.color);
    b.box(cx, q.y0 - 1.0, 3.5, w - 1, 2.2, 0.15, awn);
    for (let i = -3; i <= 3; i += 2) b.box(cx + i * (w / 8), q.y0 - 1.0, 3.52, w / 8, 2.2, 0.16, hex(0xf6f3ea));
    for (const sx of [-1, 1]) {
      b.box(cx + sx * (w / 2 - 2.2), q.y0 - 0.1, 1.5, Math.max(1.6, w / 4), 0.1, 1.7, hex(0xbfe0f0));
      b.box(cx + sx * (w / 2 - 2.2), q.y0 - 0.14, 0.45, Math.max(1.8, w / 4 + 0.2), 0.14, 0.5, shade(hex(q.color), 0.7));
    }
    b.box(cx, q.y0 - 0.2, q.h - 0.3, Math.min(w - 1, 8), 0.3, 0.9, hex(0xf8f4e8));
    b.box(cx, q.y0 - 0.36, q.h - 0.3, Math.min(w - 1.6, 6.4), 0.1, 0.5, awn);
  } else if (q.kind === 'apartments') {
    // a block of flats: rows of windows on every wall, balconies on the front, a canopy over the entrance
    const floors = Math.max(2, Math.floor(q.h / 3));
    const glass = hex(0xa9cde6);
    for (let f = 0; f < floors; f++) {
      const z = 1.6 + f * 3;
      if (z + 1 > q.h) break;
      for (let i = -3; i <= 3; i++) {
        if (f === 0 && i === 0) continue;
        b.box(cx + i * (w / 7.4), q.y0 - 0.06, z + 0.3, 1.4, 0.1, 1.4, glass);
        b.box(cx + i * (w / 7.4), q.y1 + 0.06, z + 0.3, 1.4, 0.1, 1.4, glass);
        if (f > 0 && i % 2 === 0) b.box(cx + i * (w / 7.4), q.y0 - 0.6, z - 0.4, 2.2, 1.2, 0.18, hex(0xe9e5dc)); // balcony
      }
      for (let j = -1; j <= 1; j++) for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 + 0.06), cy + j * (d / 3.4), z + 0.3, 0.1, 1.4, 1.4, glass);
    }
    b.box(cx, q.y0 - 1.2, 2.9, 5, 2.6, 0.2, hex(0x30343b)); // entrance canopy
    b.box(cx, q.y0 - 0.1, 1.2, 2.4, 0.2, 2.4, hex(0x1d2430)); // glass doors
    b.box(cx, cy, q.h + 0.9, w * 0.4, d * 0.4, 1.8, shade(hex(q.color), 0.55)); // roof plant room
  } else if (q.kind === 'motor') {
    // a motor business: a glass showroom front, a tall pole sign, and a few cars on the forecourt (or fuel pumps at the garage)
    b.box(cx, q.y0 - 0.1, 1.6, w - 3, 0.1, 2.6, hex(0xbfe0f0));
    b.box(cx, q.y0 - 0.2, q.h - 0.3, Math.min(w - 1, 9), 0.3, 1.0, hex(0xf8f4e8));
    b.box(cx, q.y0 - 0.36, q.h - 0.3, Math.min(w - 1.6, 7.4), 0.1, 0.6, hex(q.color));
    b.box(cx + w / 2 - 1, q.y0 - 3, 4.2, 0.25, 0.25, 8.4, hex(0x555b66));
    b.box(cx + w / 2 - 1, q.y0 - 3, 8.2, 2.2, 0.3, 1.5, hex(q.color));
    if (q.arch === 'service') {
      for (const sx of [-1, 1]) {
        b.box(cx + sx * 2.5, q.y0 - 3.2, 0.7, 0.7, 0.5, 1.4, hex(0xd8d8d8));
        b.box(cx + sx * 2.5, q.y0 - 3.2, 1.5, 0.8, 0.6, 0.25, hex(0xc4262e));
      }
      b.box(cx, q.y0 - 3.2, 3.8, 9, 4.5, 0.25, hex(0xe8e8e8)); // canopy
    } else {
      const cols = [0xc4262e, 0x2a5fb0, 0xeeeeee, 0xe0b020];
      for (let i = 0; i < 3; i++) {
        const px = cx - 5 + i * 5;
        b.box(px, q.y0 - 3.4, 0.55, 4.2, 1.9, 0.7, hex(cols[(i + q.id.length) % 4]));
        b.box(px, q.y0 - 3.4, 1.1, 2.4, 1.7, 0.5, hex(0x9fc4d8));
      }
    }
  } else if (q.kind === 'transit') {
    // a station front: a deep canopy on posts, a big destination board, a clock tower for the train station and a flag for the rest
    b.box(cx, q.y0 - 3.2, 3.9, w - 2, 5.2, 0.3, shade(hex(q.color), 0.7));
    for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 - 2), q.y0 - 5.4, 1.9, 0.35, 0.35, 3.8, hex(0x555b66));
    b.box(cx, q.y0 - 0.2, q.h - 0.4, Math.min(w - 1, 12), 0.3, 1.2, hex(0xf8f4e8));
    b.box(cx, q.y0 - 0.38, q.h - 0.4, Math.min(w - 1.6, 10), 0.1, 0.7, hex(q.color));
    b.box(cx, q.y0 - 0.1, 1.6, w - 3, 0.1, 2.4, hex(0xbfe0f0));
    if (q.arch === 'train') {
      b.box(cx + w / 2 - 2, cy, q.h + 4, 2.6, 2.6, 8, hex(0xd8c8a8));
      b.box(cx + w / 2 - 2, cy - 1.35, q.h + 6.2, 1.6, 0.1, 1.6, hex(0xffffff));
      b.box(cx, q.y1 + 4, 0.3, w - 2, 5, 0.3, hex(0x9a9a98)); // platform behind
    } else b.box(cx + w / 2 - 1.5, q.y0 - 2.5, 5, 0.2, 0.2, 10, hex(0xe8e8e8));
  } else if (q.kind === 'site') {
    // nothing here: the tower stands on this ground (buildTower)
  }
}

/** A ribbon along a road's centre line, from `inner` to `outer` metres to the left (negative = right). */
function ribbon(b: MeshBuilder, line: ReadonlyArray<[number, number]>, left: number, right: number, z: number, color: RGB): void {
  const nrm = (i: number): [number, number] => {
    const a = line[Math.max(0, i - 1)];
    const c = line[Math.min(line.length - 1, i + 1)];
    const dx = c[0] - a[0];
    const dy = c[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [-dy / l, dx / l];
  };
  for (let i = 0; i < line.length - 1; i++) {
    const n0 = nrm(i);
    const n1 = nrm(i + 1);
    const p = line[i];
    const q = line[i + 1];
    b.quad([p[0] + n0[0] * left, p[1] + n0[1] * left, z], [p[0] - n0[0] * right, p[1] - n0[1] * right, z], [q[0] - n1[0] * right, q[1] - n1[1] * right, z], [q[0] + n1[0] * left, q[1] + n1[1] * left, z], color, [0, 0, 1]);
  }
}

/** Ground, roads, buildings, trees and lamps: everything fixed. */
/** What lights up at night: lamp heads with a pool of light on the pavement, and the windows on every building's street wall. Drawn unlit, tinted by how dark it is. */
export function buildTownGlow(): MeshData {
  const b = new MeshBuilder();
  const white: RGB = [1, 1, 1];
  const pool: RGB = [0.55, 0.5, 0.32];
  for (const r of ROADS)
    for (let s = 14, k = 0; s < r.length - 8; s += 26, k++) {
      const a = roadAt(r, s);
      const side = k % 2 ? 1 : -1;
      const off = r.w / 2 + SIDEWALK - 0.5;
      const lx = a.x + a.nx * side * off;
      const ly = a.y + a.ny * side * off;
      if (roadEdgeDist(lx, ly, ROADS.filter((o) => o !== r)) < 0.5) continue;
      b.box(lx, ly, 4.3, 0.85, 0.85, 0.4, white);
      b.box(lx, ly, 0.075, 7, 7, 0.02, pool);
    }
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (const q of BUILDINGS) {
    const ew = q.facing === 'e' || q.facing === 'w';
    const w = ew ? q.y1 - q.y0 : q.x1 - q.x0;
    const d = ew ? q.x1 - q.x0 : q.y1 - q.y0;
    b.setTransform(mat4Multiply(mat4Translation((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 0), mat4RotationZ(SOUTH_DOOR_ROT[q.facing])));
    const floors = Math.max(1, Math.floor((q.h - 1) / 3.2));
    for (let f = 0; f < floors; f++)
      for (let x = -w / 2 + 2.2; x < w / 2 - 1.6; x += 3.2) {
        if (f === 0 && Math.abs(x) < 2.6) continue; // the door
        if (rnd() < 0.35) continue; // some are dark
        b.box(x, -d / 2 - 0.18, 1.9 + f * 3.2, 1.5, 0.06, 1.3, white);
      }
    b.setTransform(null);
  }
  return b.build();
}

/** The bay, the promenade, the piers with their posts, the slips' mooring posts and a few lamps. */
function harborFront(b: MeshBuilder): void {
  const mid = (r: { x0: number; x1: number; y0: number; y1: number }) => [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, r.x1 - r.x0, r.y1 - r.y0] as const;
  b.box(...[(BAY.x0 + BAY.x1) / 2, (BAY.y0 + BAY.y1) / 2] as const, 0.02, BAY.x1 - BAY.x0, BAY.y1 - BAY.y0, 0.1, hex(0x2a6a9a)); // water
  b.box((BAY.x0 + BAY.x1) / 2 + 40, (BAY.y0 + BAY.y1) / 2, -0.2, 140, BAY.y1 - BAY.y0 + 60, 0.5, hex(0x2a6a9a)); // water past the grass
  const [px, py, pw, pd] = mid(PROMENADE);
  b.box(px, py, 0.08, pw, pd, 0.3, hex(0xc4b8a0)); // promenade stones
  for (let x = PROMENADE.x0 + 8; x < PROMENADE.x1; x += 14) {
    b.box(x, PROMENADE.y1 - 0.8, 1.6, 0.18, 0.18, 3.2, hex(0x30343b)); // lamp posts
    b.box(x, PROMENADE.y1 - 0.8, 3.3, 0.7, 0.7, 0.3, hex(0xfff0b8));
    b.box(x, PROMENADE.y0 + 0.8, 1.6, 0.18, 0.18, 3.2, hex(0x30343b));
  }
  for (const p of PIERS) {
    const [cx, cy, w, d] = mid(p);
    b.box(cx, cy, 0.18, w, d, 0.3, hex(0x9a7a52)); // planks
    for (let y = p.y0 + 2; y < p.y1; y += 2) b.box(cx, y, 0.34, w, 0.05, 0.02, hex(0x7a5c3a)); // plank gaps
    for (let y = p.y0 + 4; y < p.y1; y += 8) for (const x of [p.x0 + 0.15, p.x1 - 0.15]) b.box(x, y, 0.55, 0.28, 0.28, 0.7, hex(0x5a4028)); // mooring posts
    b.box(cx, p.y1 + 0.1, 0.4, w + 0.4, 0.5, 0.3, hex(0x5a4028)); // the end of the pier
  }
}

export function buildTown(season: Season = 'summer'): MeshData {
  const b = new MeshBuilder();
  const { x0, y0, x1, y1 } = TOWN_BOUNDS;
  b.box((x0 + x1) / 2, (y0 + y1) / 2, -0.25, x1 - x0 + 60, y1 - y0 + 60, 0.5, hex(SEASON_PAL[season].grass)); // grass
  harborFront(b);
  const asphalt = hex(0x42454c);
  const pave = hex(0xb4b0a6);
  const kerb = hex(0x8f8c84);
  const mark = hex(0xf4efe0);
  const amber = hex(0xe0b030);
  for (const r of ROADS) ribbon(b, r.line, r.w / 2 + SIDEWALK, r.w / 2 + SIDEWALK, 0.03, pave);
  for (const r of ROADS) {
    ribbon(b, r.line, r.w / 2 + 0.25, r.w / 2 + 0.25, 0.04, kerb);
  }
  for (const r of ROADS) ribbon(b, r.line, r.w / 2, r.w / 2, 0.055, asphalt);
  for (const r of ROADS) {
    const others = ROADS.filter((o) => o !== r);
    // lane line: dashes down the middle (double amber on the wide roads), edge lines, none where another road crosses
    const wide = r.w >= 20;
    for (let s = 6; s < r.length - 8; s += 9) {
      const a = roadAt(r, s);
      const c = roadAt(r, s + 4.5);
      if (roadEdgeDist(a.x, a.y, others) < 1 || roadEdgeDist(c.x, c.y, others) < 1) continue;
      if (wide) {
        for (const o of [-0.25, 0.25]) b.quad([a.x + a.nx * o - a.nx * 0.07, a.y + a.ny * o - a.ny * 0.07, 0.07], [a.x + a.nx * o + a.nx * 0.07, a.y + a.ny * o + a.ny * 0.07, 0.07], [c.x + c.nx * o + c.nx * 0.07, c.y + c.ny * o + c.ny * 0.07, 0.07], [c.x + c.nx * o - c.nx * 0.07, c.y + c.ny * o - c.ny * 0.07, 0.07], amber, [0, 0, 1]);
      } else b.quad([a.x - a.nx * 0.1, a.y - a.ny * 0.1, 0.07], [a.x + a.nx * 0.1, a.y + a.ny * 0.1, 0.07], [c.x + c.nx * 0.1, c.y + c.ny * 0.1, 0.07], [c.x - c.nx * 0.1, c.y - c.ny * 0.1, 0.07], mark, [0, 0, 1]);
    }
  }
  for (const q of BUILDINGS) addBuilding(b, q);
  // Lamp posts along the pavements, alternating sides.
  for (const r of ROADS)
    for (let s = 14, k = 0; s < r.length - 8; s += 26, k++) {
      const a = roadAt(r, s);
      const side = k % 2 ? 1 : -1;
      const off = r.w / 2 + SIDEWALK - 0.5;
      const lx = a.x + a.nx * side * off;
      const ly = a.y + a.ny * side * off;
      if (roadEdgeDist(lx, ly, ROADS.filter((o) => o !== r)) < 0.5) continue;
      b.box(lx, ly, 2.1, 0.18, 0.18, 4.2, hex(0x30343b));
      b.box(lx, ly, 4.3, 0.7, 0.7, 0.3, hex(0xfff2c0));
    }
  for (const t of TREES) {
    b.box(t.x, t.y, 1.0, 0.45, 0.45, 2.0, hex(0x6b4a2a));
    b.box(t.x, t.y, 3.0, 2.8, 2.8, 2.4, hex(0x2f7d3a));
    b.box(t.x, t.y, 4.4, 1.8, 1.8, 1.4, hex(0x3b9447));
  }
  // The empty house lots: a grass plot, a path to the street and a For Sale sign. (Flats have no plot: the building is the lot.)
  for (const l of LOTS) {
    if (l.cls === 'U') continue;
    b.setTransform(mat4Multiply(mat4Translation((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, 0), mat4RotationZ(NORTH_FRONT_ROT[l.facing])));
    const { w, d } = lotLocal(l);
    b.box(0, 0, 0.04, w, d, 0.08, hex(0x76ad5f));
    b.box(0, d / 2 - 0.4, 0.09, 1.8, 1.8, 0.04, hex(0xcfc9bb)); // path to the pavement
    b.box(2.5, d / 2 - 0.3, 0.7, 0.1, 0.1, 1.4, hex(0xe9e6df));
    b.box(2.5, d / 2 - 0.3, 1.3, 1.1, 0.12, 0.7, hex(0xf2c230));
    b.setTransform(null);
  }
  return b.build();
}

/** A lot's size in its own frame: width across the street, depth away from it (front toward +y). */
function lotLocal(l: Lot): { w: number; d: number } {
  const ew = l.facing === 'e' || l.facing === 'w';
  return ew ? { w: l.y1 - l.y0, d: l.x1 - l.x0 } : { w: l.x1 - l.x0, d: l.y1 - l.y0 };
}

const FACADE: Record<string, number> = { cabin: 0x9a6b3e, loft: 0xa9aeb6, house: 0xe6d8bd, mansion: 0xf0e8dc, studio: 0xd8c9a8, flat: 0xc9ccd4 };

/** The pitched roof over a footprint: a ridge along the longer side, an overhang and gable ends. Local frame, z from `z`. */
function gableRoof(b: MeshBuilder, x0: number, y0: number, x1: number, y1: number, z: number, color: RGB, trim: RGB): void {
  const o = 0.55;
  const ax0 = x0 - o, ax1 = x1 + o, ay0 = y0 - o, ay1 = y1 + o;
  const alongX = x1 - x0 >= y1 - y0;
  const half = (alongX ? y1 - y0 : x1 - x0) / 2 + o;
  const rise = Math.min(3.2, Math.max(1.0, half * 0.55));
  if (alongX) {
    const my = (y0 + y1) / 2;
    b.quad([ax0, ay0, z], [ax1, ay0, z], [ax1, my, z + rise], [ax0, my, z + rise], color, [0, -0.5, 1]);
    b.quad([ax1, ay1, z], [ax0, ay1, z], [ax0, my, z + rise], [ax1, my, z + rise], color, [0, 0.5, 1]);
    b.quad([x0, y0, z], [x0, y1, z], [x0, my, z + rise - 0.35], [x0, my, z + rise - 0.35], trim, [-1, 0, 0]);
    b.quad([x1, y1, z], [x1, y0, z], [x1, my, z + rise - 0.35], [x1, my, z + rise - 0.35], trim, [1, 0, 0]);
  } else {
    const mx = (x0 + x1) / 2;
    b.quad([ax0, ay0, z], [ax0, ay1, z], [mx, ay1, z + rise], [mx, ay0, z + rise], color, [-0.5, 0, 1]);
    b.quad([ax1, ay1, z], [ax1, ay0, z], [mx, ay0, z + rise], [mx, ay1, z + rise], color, [0.5, 0, 1]);
    b.quad([x1, y0, z], [x0, y0, z], [mx, y0, z + rise - 0.35], [mx, y0, z + rise - 0.35], trim, [0, -1, 0]);
    b.quad([x0, y1, z], [x1, y1, z], [mx, y1, z + rise - 0.35], [mx, y1, z + rise - 0.35], trim, [0, 1, 0]);
  }
  // ridge cap and chimney
  if (alongX) b.box((x0 + x1) / 2, (y0 + y1) / 2, z + rise, ax1 - ax0, 0.3, 0.25, trim);
  else b.box((x0 + x1) / 2, (y0 + y1) / 2, z + rise, 0.3, ay1 - ay0, 0.25, trim);
  b.box(x0 + (x1 - x0) * 0.72, y0 + (y1 - y0) * 0.35, z + rise * 0.6, 0.7, 0.7, rise + 1.2, hex(0x8a5a48));
}

/**
 * A house standing on lot `index`: the walls, windows and front door of its real floor plan (the same plan you walk around inside),
 * with a roof on top, turned to face the street. The owner's current plan is sent with the lot, so rooms added later show up too (falls back to the type's starting plan).
 */
export function buildHouse(index: number, typeId: string, owned?: Plan, floors = 1, garage: 0 | 1 | 2 = 0): MeshData {
  const b = new MeshBuilder();
  const l = LOTS[index];
  let plan = owned ?? newPlan(typeId);
  // Which way does the front door face in the plan? The house is turned so that way faces the street.
  const door = allEdges(plan).find((e) => e.kind === 'door' && (!e.a || !e.b));
  let fx = 0;
  let fy = 1;
  let doorAt = { x: 0, y: 0 };
  if (door) {
    const out = door.axis === 'h' ? (door.b ? -1 : 1) : door.b ? -1 : 1; // the side with no room is outside
    if (door.axis === 'h') fy = out;
    else {
      fx = out;
      fy = 0;
    }
    doorAt = door.axis === 'h' ? { x: door.x + 0.5, y: door.y } : { x: door.x, y: door.y + 0.5 };
  }
  const turn = Math.PI / 2 - Math.atan2(fy, fx);
  // street-facing wall: a window on every other cell (the plan only has windows on its own sunny side)
  const edges = { ...plan.edges };
  for (const e of allEdges(plan)) {
    if (e.kind !== 'wall' || (e.a && e.b)) continue;
    const outDir = e.axis === 'h' ? [0, e.b ? -1 : 1] : [e.b ? -1 : 1, 0];
    if (outDir[0] === fx && outDir[1] === fy && (e.axis === 'h' ? e.x : e.y) % 2 === 0) edges[edgeKey(e.axis, e.x, e.y)] = 'window';
  }
  plan = { ...plan, edges };
  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  for (const r of plan.rooms) {
    px0 = Math.min(px0, r.x);
    py0 = Math.min(py0, r.y);
    px1 = Math.max(px1, r.x + r.w);
    py1 = Math.max(py1, r.y + r.d);
  }
  const cx = (px0 + px1) / 2;
  const cy = (py0 + py1) / 2;
  const quarter = Math.abs(Math.round(turn / (Math.PI / 2))) % 2 === 1;
  const hd = quarter ? px1 - px0 : py1 - py0;
  const { d } = lotLocal(l);
  const frontY = d / 2 - 4.5; // front wall this far back from the street edge of the lot
  const lotC = mat4Multiply(mat4Translation((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, 0), mat4RotationZ(NORTH_FRONT_ROT[l.facing]));
  const house = mat4Multiply(mat4Translation(0, frontY - hd / 2, 0), mat4Multiply(mat4RotationZ(turn), mat4Translation(-cx, -cy, 0)));
  const houseM = mat4Multiply(lotC, house);
  b.setTransform(houseM);
  const facade = FACADE[typeId] ?? 0xd8c9a8;
  const { shell } = buildHomeShell(plan, { garden: false, outside: facade });
  b.add(shell);
  // more storeys: the same walls again, one floor higher each (outside doors become windows up there) with a slab between
  const storeys = Math.max(1, Math.min(4, Math.floor(floors) || 1));
  if (storeys > 1) {
    const upEdges = { ...plan.edges };
    for (const e of allEdges(plan)) if (e.kind === 'door' && (!e.a || !e.b)) upEdges[edgeKey(e.axis, e.x, e.y)] = 'window';
    const { shell: upShell } = buildHomeShell({ ...plan, edges: upEdges }, { garden: false, outside: facade });
    for (let k = 1; k < storeys; k++) {
      b.box(cx, cy, k * WALL_H, px1 - px0 + 0.2, py1 - py0 + 0.2, 0.18, hex(0xb9b4a8)); // floor slab / string course
      b.setTransform(mat4Multiply(houseM, mat4Translation(0, 0, k * WALL_H)));
      b.add(upShell);
      b.setTransform(houseM);
    }
  }
  b.box(cx, cy, 0.05, px1 - px0 + 0.3, py1 - py0 + 0.3, 0.1, hex(0x7a756c)); // foundation slab (the floor you see through the windows)
  gableRoof(b, px0 - 0.06, py0 - 0.06, px1 + 0.06, py1 + 0.06, WALL_H * storeys, hex(typeId === 'cabin' ? 0x5a3a22 : typeId === 'mansion' ? 0x3a4a5a : 0x8b3a2f), hex(0xe9e5dc));
  // steps and a path from the front door to the pavement (in the lot's frame)
  b.setTransform(mat4Multiply(lotC, mat4Translation(0, 0, 0)));
  const ca = Math.cos(turn);
  const sa = Math.sin(turn);
  const u = (doorAt.x - cx) * ca - (doorAt.y - cy) * sa;
  const v = (doorAt.x - cx) * sa + (doorAt.y - cy) * ca;
  const doorY = frontY - hd / 2 + v;
  b.box(u, (doorY + d / 2) / 2 + 0.6, 0.06, 1.6, d / 2 - doorY + 1.2, 0.08, hex(0xcfc9bb));
  b.box(u, doorY + 0.45, 0.14, 2.2, 0.9, 0.16, hex(0xe0dcd0));
  b.setTransform(null);
  if (garage) {
    const site = garageSite(l, owned ?? newPlan(typeId));
    if (site) addGarage(b, l, site, garage);
  }
  return b.build();
}

/** The Harbor Tower that players build by delivering pallets with the forklift: one floor per 4 pallets, 20 floors, then a golden roof. */
export const TOWER_SITE = SITE;
export function buildTower(floors: number): MeshData {
  const b = new MeshBuilder();
  const { x, y, w, d } = TOWER_SITE;
  b.box(x, y, 0.1, w + 2, d + 2, 0.2, hex(0x8a8a86)); // foundation slab
  const glass = hex(0x6a9ac0);
  for (let f = 0; f < floors; f++) {
    const z = 0.2 + f * 3.2;
    b.box(x, y, z + 1.6, w, d, 3.2, hex(f % 2 ? 0xd7d3c8 : 0xc9c4b8));
    for (let i = -2; i <= 2; i++) {
      b.box(x + i * 2.3, y - d / 2 - 0.04, z + 1.7, 1.5, 0.08, 1.3, glass);
      b.box(x + i * 2.3, y + d / 2 + 0.04, z + 1.7, 1.5, 0.08, 1.3, glass);
    }
  }
  const top = 0.2 + floors * 3.2;
  if (floors >= 20) {
    b.box(x, y, top + 0.3, w + 0.6, d + 0.6, 0.6, hex(0xe8b82a)); // finished: golden roof
    b.cylinderZ(x, y, top + 0.6, 0.15, 5, 8, hex(0xe8e8e8));
  } else {
    // scaffold posts, a crane and a pile of bricks
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(x + sx * (w / 2 + 0.3), y + sy * (d / 2 + 0.3), top / 2 + 1, 0.2, 0.2, top + 2, hex(0xb08a3a));
    b.box(x + w / 2 + 2.5, y, top + 6, 0.5, 0.5, 12, hex(0xe0a020));
    b.box(x + w / 2 - 2, y, top + 12, 10, 0.4, 0.4, hex(0xe0a020));
    b.box(x + w / 2 + 2, y, top + 11.2, 0.15, 0.15, 1.4, hex(0x333333));
    b.box(x + w / 2 + 2, y, top + 10.4, 1.4, 1.0, 0.6, hex(0xb5502f));
  }
  return b.build();
}


// ---------------------------------------------------------------- holiday decorations
interface Theme {
  a: number;
  b: number;
  lights: number[];
  prop: 'present' | 'pumpkin' | 'heart' | 'star' | 'flag' | 'bloom' | 'sun';
}
const THEMES: Record<string, Theme> = {
  winter: { a: 0xc8202a, b: 0x1f7a3a, lights: [0xff3030, 0x30e060, 0xffd040, 0x4090ff], prop: 'present' },
  newyear: { a: 0xd8a820, b: 0xc8ccd8, lights: [0xffd040, 0xffffff, 0xffe9a0], prop: 'star' },
  nye: { a: 0xd8a820, b: 0xc8ccd8, lights: [0xffd040, 0xffffff, 0xffe9a0], prop: 'star' },
  valentine: { a: 0xe8407a, b: 0xffc0d8, lights: [0xff5a9a, 0xff2a4a, 0xffc0d8], prop: 'heart' },
  spring: { a: 0xf4a8c8, b: 0xffe070, lights: [0xffb0d0, 0xfff090, 0xb0ffb0], prop: 'bloom' },
  midsummer: { a: 0xffd23a, b: 0x3ab0e0, lights: [0xffe060, 0x60d0ff], prop: 'sun' },
  summerfest: { a: 0xd8202a, b: 0x2a4ab0, lights: [0xff3030, 0xffffff, 0x4080ff], prop: 'flag' },
  harvest: { a: 0xd08a2a, b: 0x8a5a22, lights: [0xffb040, 0xff8a20], prop: 'pumpkin' },
  halloween: { a: 0xf07a1a, b: 0x6a2a8a, lights: [0xff8a10, 0xb050ff, 0x70ff40], prop: 'pumpkin' },
  thanks: { a: 0xb85a1a, b: 0xe0a030, lights: [0xffa030, 0xffd070], prop: 'pumpkin' },
};

/** Festive extras for a holiday: ornaments on the lamp posts and trees, a wreath and props at every door, and (on the day) a red SALE sign over the doors of shops that mark things down. `lightsA` and `lightsB` twinkle in turn. */
export function buildHolidayDecor(id: string, saleIds: ReadonlySet<string>): { solid: MeshData; lightsA: MeshData; lightsB: MeshData } {
  const th = THEMES[id] ?? THEMES.winter;
  const solid = new MeshBuilder();
  const la = new MeshBuilder();
  const lb = new MeshBuilder();
  const A = hex(th.a), B = hex(th.b), GREEN = hex(0x2a7a3a), WHITE = hex(0xf6f6f0);
  let li = 0;
  const bulb = (x: number, y: number, z: number): void => {
    const c = hex(th.lights[li % th.lights.length]);
    (li++ % 2 ? lb : la).box(x, y, z, 0.2, 0.2, 0.2, c);
  };
  // lamp posts
  for (const r of ROADS)
    for (let s = 14, k = 0; s < r.length - 8; s += 26, k++) {
      const a = roadAt(r, s);
      const side = k % 2 ? 1 : -1;
      const off = r.w / 2 + SIDEWALK - 0.5;
      const lx = a.x + a.nx * side * off;
      const ly = a.y + a.ny * side * off;
      if (roadEdgeDist(lx, ly, ROADS.filter((o) => o !== r)) < 0.5) continue;
      solid.box(lx, ly, 3.1, 0.07, 0.9, 1.5, A);
      solid.box(lx, ly, 3.1, 0.9, 0.07, 1.5, A);
      solid.box(lx, ly, 3.1, 0.09, 0.5, 0.9, B);
      solid.box(lx, ly, 3.1, 0.5, 0.09, 0.9, B);
      for (let i = 0; i < 6; i++) bulb(lx + Math.cos((i / 6) * Math.PI * 2) * 0.55, ly + Math.sin((i / 6) * Math.PI * 2) * 0.55, 4.55);
      themeProp(solid, th.prop, lx - a.nx * side * 0.9, ly - a.ny * side * 0.9, 0.7, A, B, GREEN, WHITE);
    }
  for (const t of TREES) for (let i = 0; i < 9; i++) bulb(t.x + Math.cos(i * 0.7) * 1.45, t.y + Math.sin(i * 0.7) * 1.45, 2.2 + (i % 3) * 0.9);
  // doors
  for (const q of BUILDINGS) {
    const ew = q.facing === 'e' || q.facing === 'w';
    const yaw = q.facing === 'n' ? Math.PI / 2 : q.facing === 's' ? -Math.PI / 2 : q.facing === 'e' ? 0 : Math.PI;
    const nx = Math.cos(yaw), ny = Math.sin(yaw); // out of the door
    const tx = -ny, ty = nx; // along the wall
    const wx = q.door.x - nx * 1.1, wy = q.door.y - ny * 1.1; // the wall at the door
    // a wreath over the door
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2;
      solid.box(wx + nx * 0.12 + tx * Math.cos(ang) * 0.5, wy + ny * 0.12 + ty * Math.cos(ang) * 0.5, 2.9 + Math.sin(ang) * 0.5, 0.2, 0.2, 0.2, i % 3 === 0 ? B : GREEN);
    }
    solid.box(wx + nx * 0.2, wy + ny * 0.2, 2.4, 0.3, 0.3, 0.3, A);
    // lights along the top of the door
    for (let i = -3; i <= 3; i++) bulb(wx + nx * 0.2 + tx * i * 0.5, wy + ny * 0.2 + ty * i * 0.5, 3.55);
    for (const sd of [-1, 1]) themeProp(solid, th.prop, q.door.x + tx * sd * 2.1, q.door.y + ty * sd * 2.1, 0, A, B, GREEN, WHITE);
    if (saleIds.has(q.id)) {
      const sw = 4.2;
      const sx = ew ? 0.16 : sw, sy = ew ? sw : 0.16;
      const cx = wx + nx * 0.25, cy = wy + ny * 0.25;
      solid.box(cx, cy, 4.6, sx, sy, 1.15, hex(0xd8202a));
      for (let i = -1; i <= 1; i++) solid.box(cx + nx * 0.1 + tx * i * 1.1, cy + ny * 0.1 + ty * i * 1.1, 4.6, ew ? 0.1 : 0.7, ew ? 0.7 : 0.1, 0.6, WHITE);
      solid.box(cx + nx * 0.12 - tx * 1.9, cy + ny * 0.12 - ty * 1.9, 4.6, 0.3, 0.3, 0.3, hex(0xffd23a));
      solid.box(cx + nx * 0.12 + tx * 1.9, cy + ny * 0.12 + ty * 1.9, 4.6, 0.3, 0.3, 0.3, hex(0xffd23a));
    }
  }
  return { solid: solid.build(), lightsA: la.build(), lightsB: lb.build() };
}

function themeProp(b: MeshBuilder, prop: Theme['prop'], x: number, y: number, z: number, A: RGB, B: RGB, GREEN: RGB, WHITE: RGB): void {
  if (prop === 'present') {
    b.box(x, y, z + 0.3, 0.7, 0.7, 0.6, A);
    b.box(x, y, z + 0.3, 0.74, 0.14, 0.64, WHITE);
    b.box(x, y, z + 0.3, 0.14, 0.74, 0.64, WHITE);
    b.box(x + 0.3, y + 0.3, z + 0.95, 0.5, 0.5, 0.5, B);
    b.box(x + 0.3, y + 0.3, z + 0.95, 0.54, 0.1, 0.54, WHITE);
  } else if (prop === 'pumpkin') {
    b.ellipsoid([x, y, z + 0.4], 0.5, 0.5, 0.4, 10, 7, (nz) => [A[0] * (0.8 + 0.25 * nz), A[1] * (0.8 + 0.25 * nz), A[2] * (0.8 + 0.25 * nz)]);
    b.cylinderZ(x, y, z + 0.75, 0.07, 0.25, 6, GREEN);
  } else if (prop === 'heart') {
    b.cylinderZ(x, y, z, 0.03, 0.9, 5, WHITE);
    for (const sx of [-0.18, 0.18]) b.ellipsoid([x + sx, y, z + 1.3], 0.2, 0.15, 0.22, 8, 6, () => A);
    b.ellipsoid([x, y, z + 1.15], 0.22, 0.15, 0.25, 8, 6, () => A);
  } else if (prop === 'star') {
    b.cylinderZ(x, y, z, 0.05, 1.3, 5, B);
    b.ellipsoid([x, y, z + 1.45], 0.3, 0.3, 0.3, 8, 6, () => A);
    for (let i = 0; i < 4; i++) {
      b.setTransform(mat4Multiply(mat4Translation(x, y, z + 1.45), mat4RotationY((i * Math.PI) / 4)));
      b.box(0, 0, 0, 1.0, 0.08, 0.08, A);
    }
    b.setTransform(null);
  } else if (prop === 'flag') {
    b.cylinderZ(x, y, z, 0.05, 2.2, 5, B);
    b.box(x + 0.45, y, z + 1.9, 0.9, 0.05, 0.55, A);
    b.box(x + 0.45, y, z + 1.78, 0.9, 0.06, 0.12, WHITE);
  } else if (prop === 'bloom') {
    b.cylinderZ(x, y, z, 0.3, 0.4, 8, A);
    for (let i = 0; i < 5; i++) b.ellipsoid([x + Math.cos(i * 1.26) * 0.2, y + Math.sin(i * 1.26) * 0.2, z + 0.55 + (i % 2) * 0.1], 0.14, 0.14, 0.14, 6, 5, () => (i % 2 ? B : WHITE));
  } else {
    b.cylinderZ(x, y, z, 0.04, 1.3, 5, GREEN);
    b.ellipsoid([x, y, z + 1.4], 0.32, 0.12, 0.32, 8, 6, () => A);
  }
}
