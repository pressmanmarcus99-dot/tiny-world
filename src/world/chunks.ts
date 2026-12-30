// Turns a 1 km square of the country into meshes: ground, water, roads and rails (with bridges), trees, and the stand-in towns.
// Pure (returns MeshData), so it is testable without a GPU. The streamer in watch/countryMode.ts uploads and caches them.
import { pierOf } from './transit';
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import { WORLD_H, WORLD_W } from './terrain';
import type { Route, Settlement, World } from './world';
import { roadIndex } from './index';
import { clamp, hash2, noise2 } from './rng';
import { PITCH, STREET, axesOf, blockBoxes, cellRange, facilityBoxes, type Box } from './town';

import { mat4Multiply, mat4RotationZ, mat4Translation, type Mat4 } from '../engine/mat4';
const pose = (x: number, y: number, z: number, yaw: number): Mat4 => mat4Multiply(mat4Translation(x, y, z), mat4RotationZ(yaw));
export const CH = 1000;
export const CHUNKS_X = WORLD_W / CH;
export const CHUNKS_Y = WORLD_H / CH;

/** Interleaved vertex writer for big regular meshes (the MeshBuilder is too slow for tens of thousands of terrain vertices). */
class Raw {
  v: number[] = [];
  i: number[] = [];
  n = 0;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB): number {
    this.v.push(x, y, z, nx, ny, nz, c[0], c[1], c[2]);
    return this.n++;
  }
  tri(a: number, b: number, c: number): void { this.i.push(a, b, c); }
  build(): MeshData { return { vertices: new Float32Array(this.v), indices: new Uint32Array(this.i) }; }
}
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgb = (h: number): RGB => hex(h);
const GRASS: RGB = rgb(0x5d8f48), MEADOW: RGB = rgb(0x7aa04f), FOREST: RGB = rgb(0x3f6f3a), SAND: RGB = rgb(0xd2c48f), ROCK: RGB = rgb(0x7d776b), SCREE: RGB = rgb(0x9a9283), SNOW: RGB = rgb(0xeef1f5), TUNDRA: RGB = rgb(0x8c9486), DRY: RGB = rgb(0xb7a56a), SEABED: RGB = rgb(0x2c5a72);

export interface Biome { forest: number; dry: number; arctic: number }
/** How wooded / dry / frozen the ground is at a point: from the state's biome, softened by local noise. */
export function climateAt(w: World, x: number, y: number): Biome {
  const st = w.states[w.stateAt(x, y)];
  const b = st?.biome ?? 'plains';
  const v = y / WORLD_H;
  const n = noise2(w.seed + 31, x / 2400, y / 2400);
  const base = { arctic: [0.2, 0, 1], forest: [0.65, 0, 0], plains: [0.1, 0, 0], coast: [0.25, 0, 0], mountain: [0.3, 0, 0], dry: [0.03, 1, 0] }[b] ?? [0.1, 0, 0];
  return { forest: clamp(base[0] * (0.5 + n * 1.1), 0, 0.9), dry: base[1], arctic: v > 0.84 ? 1 : base[2] };
}
export function groundColour(w: World, x: number, y: number, h: number, slope: number): RGB {
  const cl = climateAt(w, x, y);
  const n = noise2(w.seed + 9, x / 90, y / 90), m = noise2(w.seed + 10, x / 700, y / 700);
  if (h < 0) return mix(SAND, SEABED, clamp(-h / 25, 0, 1));
  let c = mix(MEADOW, GRASS, m);
  c = mix(c, FOREST, clamp(cl.forest * 0.9, 0, 0.8) * (0.6 + n * 0.5));
  c = mix(c, DRY, cl.dry * (0.55 + 0.3 * n));
  if (cl.arctic) c = mix(c, TUNDRA, 0.75);
  if (h < 5) c = mix(SAND, c, clamp((h - 0.5) / 4.5, 0, 1));
  if (h > 650) c = mix(c, ROCK, clamp((h - 650) / 350, 0, 1));
  if (slope > 0.5) c = mix(c, ROCK, clamp((slope - 0.5) / 0.35, 0, 1));
  else if (slope > 0.3 && h > 300) c = mix(c, SCREE, clamp((slope - 0.3) / 0.3, 0, 0.6));
  const snowLine = cl.arctic ? 90 : 1350 - n * 120;
  if (h > snowLine && slope < 0.9) c = mix(c, SNOW, clamp((h - snowLine) / 150, 0, 1) * (slope > 0.6 ? 0.5 : 1));
  const g = 0.94 + n * 0.1;
  return [c[0] * g, c[1] * g, c[2] * g];
}

/** The ground of one chunk at a given vertex spacing, with skirts so neighbouring detail levels never show a crack. */
export function terrainChunk(w: World, cx: number, cy: number, step: number): MeshData {
  const t = w.terrain, n = CH / step, ox = cx * CH, oy = cy * CH;
  const h = new Float32Array((n + 3) * (n + 3)); // one extra ring so edge normals match across chunks
  const at = (i: number, j: number): number => h[(j + 1) * (n + 3) + (i + 1)];
  for (let j = -1; j <= n + 1; j++) for (let i = -1; i <= n + 1; i++) h[(j + 1) * (n + 3) + (i + 1)] = t.height(ox + i * step, oy + j * step);
  const r = new Raw();
  const idx = new Int32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step), dy = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
    const l = Math.hypot(dx, dy, 1);
    const x = ox + i * step, y = oy + j * step, z = at(i, j);
    idx[j * (n + 1) + i] = r.vert(x, y, z, -dx / l, -dy / l, 1 / l, groundColour(w, x, y, z, Math.hypot(dx, dy)));
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = idx[j * (n + 1) + i], b = idx[j * (n + 1) + i + 1], c = idx[(j + 1) * (n + 1) + i + 1], d = idx[(j + 1) * (n + 1) + i];
    r.tri(a, b, c);
    r.tri(a, c, d);
  }
  // skirts
  const depth = Math.max(18, step * 0.9);
  const skirt = (ids: number[]): void => {
    const lo: number[] = [];
    for (const a of ids) {
      const o = a * 9;
      lo.push(r.vert(r.v[o], r.v[o + 1], r.v[o + 2] - depth, 0, 0, 1, [r.v[o + 6], r.v[o + 7], r.v[o + 8]]));
    }
    for (let k = 0; k + 1 < ids.length; k++) {
      r.tri(ids[k], ids[k + 1], lo[k + 1]);
      r.tri(ids[k], lo[k + 1], lo[k]);
    }
  };
  const col = (i: number): number[] => Array.from({ length: n + 1 }, (_, j) => idx[j * (n + 1) + i]);
  const row = (j: number): number[] => Array.from({ length: n + 1 }, (_, i) => idx[j * (n + 1) + i]);
  skirt(row(0)); skirt(row(n)); skirt(col(0)); skirt(col(n));
  return r.build();
}

/** Sea and river water in a chunk: a flat sheet where the sea is, a ribbon along each river. */
export function waterChunk(w: World, cx: number, cy: number): MeshData | null {
  const t = w.terrain, ox = cx * CH, oy = cy * CH;
  const r = new Raw();
  const SEA: RGB = rgb(0x2f7fae), RIV: RGB = rgb(0x4a93b8);
  const step = 100, n = CH / step;
  let any = false;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = ox + i * step, y = oy + j * step;
    let wet = false;
    for (const [dx, dy] of [[0, 0], [step, 0], [0, step], [step, step], [step / 2, step / 2]]) if (t.baseHeight(x + dx, y + dy) < 0.4) wet = true;
    if (!wet) continue;
    any = true;
    const a = r.vert(x, y, -0.25, 0, 0, 1, SEA), b = r.vert(x + step, y, -0.25, 0, 0, 1, SEA), c = r.vert(x + step, y + step, -0.25, 0, 0, 1, SEA), d = r.vert(x, y + step, -0.25, 0, 0, 1, SEA);
    r.tri(a, b, c); r.tri(a, c, d);
  }
  for (const rv of t.rivers) {
    for (let k = 0; k + 1 < rv.pts.length; k++) {
      const [x0, y0] = rv.pts[k], [x1, y1] = rv.pts[k + 1];
      if (Math.max(x0, x1) + rv.w[k] < ox || Math.min(x0, x1) - rv.w[k] > ox + CH || Math.max(y0, y1) + rv.w[k] < oy || Math.min(y0, y1) - rv.w[k] > oy + CH) continue;
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      const w0 = rv.w[k] * 0.5, w1 = rv.w[k + 1] * 0.5;
      const a = r.vert(x0 + nx * w0, y0 + ny * w0, rv.z[k] - 0.2, 0, 0, 1, RIV), b = r.vert(x0 - nx * w0, y0 - ny * w0, rv.z[k] - 0.2, 0, 0, 1, RIV);
      const c = r.vert(x1 - nx * w1, y1 - ny * w1, rv.z[k + 1] - 0.2, 0, 0, 1, RIV), d = r.vert(x1 + nx * w1, y1 + ny * w1, rv.z[k + 1] - 0.2, 0, 0, 1, RIV);
      r.tri(a, b, c); r.tri(a, c, d);
      any = true;
    }
  }
  return any ? r.build() : null;
}

// ------------------------------------------------------------------ roads
const ASPHALT = hex(0x3a3b3f), ASPHALT_OLD = hex(0x4a4a4c), YELLOW = hex(0xe6b422), WHITE = hex(0xe8e8e8), CONCRETE = hex(0x9a9a96), BALLAST = hex(0x7b7468), STEEL = hex(0x35383d), GUARD = hex(0xb9bcc0);
/** A flat ribbon along a polyline piece, offset sideways, at the route's own heights. */
function ribbon(b: MeshBuilder, pts: Array<[number, number]>, z: number[], i0: number, i1: number, off: number, halfW: number, lift: number, c: RGB): void {
  const side = (i: number): [number, number] => {
    const a = pts[Math.max(0, i - 1)], d = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1;
    return [-(d[1] - a[1]) / l, (d[0] - a[0]) / l];
  };
  for (let i = i0; i < i1; i++) {
    const [ax, ay] = side(i), [bx, by] = side(i + 1);
    const p0: [number, number, number] = [pts[i][0] + ax * (off + halfW), pts[i][1] + ay * (off + halfW), z[i] + lift];
    const p1: [number, number, number] = [pts[i][0] + ax * (off - halfW), pts[i][1] + ay * (off - halfW), z[i] + lift];
    const p2: [number, number, number] = [pts[i + 1][0] + bx * (off - halfW), pts[i + 1][1] + by * (off - halfW), z[i + 1] + lift];
    const p3: [number, number, number] = [pts[i + 1][0] + bx * (off + halfW), pts[i + 1][1] + by * (off + halfW), z[i + 1] + lift];
    b.quad(p0, p1, p2, p3, c, [0, 0, 1]);
  }
}
export interface RoadMeshes { surface: MeshData | null; solid: MeshData | null }
/** Roads, rails and their bridges in one chunk. `surface` is drawn as a decal over the ground; `solid` is bridge decks, rails, piers. */
export function roadChunk(w: World, cx: number, cy: number): RoadMeshes {
  const ox = cx * CH, oy = cy * CH, pad = 30;
  const idx = roadIndex(w);
  const segs = idx.inBox(ox - pad, oy - pad, ox + CH + pad, oy + CH + pad);
  if (!segs.length) return { surface: null, solid: null };
  const surf = new MeshBuilder(), solid = new MeshBuilder();
  const piers = new Set<string>();
  for (const sg of segs) {
    const { route: r, i } = sg;
    const [x0, y0] = r.pts[i], [x1, y1] = r.pts[i + 1];
    if (Math.max(x0, x1) < ox - pad || Math.min(x0, x1) > ox + CH + pad || Math.max(y0, y1) < oy - pad || Math.min(y0, y1) > oy + CH + pad) continue;
    // segments belong to the chunk their start point is in, so nothing is drawn twice
    if (Math.floor(x0 / CH) !== cx || Math.floor(y0 / CH) !== cy) continue;
    const bridge = idx.isBridge(r, i);
    const hw = r.width / 2;
    if (sg.rail) {
      ribbon(surf, r.pts, r.z, i, i + 1, 0, hw + 0.6, 0.12, bridge ? STEEL : BALLAST);
      for (const o of [-0.72, 0.72]) ribbon(solid, r.pts, r.z, i, i + 1, o, 0.09, 0.28, STEEL);
    } else {
      ribbon(surf, r.pts, r.z, i, i + 1, 0, hw, 0.3, r.kind === 'highway' ? ASPHALT : ASPHALT_OLD);
      if (r.kind === 'highway') {
        ribbon(surf, r.pts, r.z, i, i + 1, 0, 0.14, 0.33, YELLOW);
        for (const o of [-(hw - 0.4), hw - 0.4]) ribbon(surf, r.pts, r.z, i, i + 1, o, 0.1, 0.33, WHITE);
      } else if (r.kind === 'road' && Math.floor(r.s[i] / 6) % 2 === 0) ribbon(surf, r.pts, r.z, i, i + 1, 0, 0.1, 0.33, WHITE);
    }
    if (bridge) {
      // deck slab under the road, rails along both sides, and piers down to the ground or river bed
      const side = (k: number): [number, number] => {
        const a = r.pts[Math.max(0, k - 1)], d = r.pts[Math.min(r.pts.length - 1, k + 1)];
        const l = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1;
        return [-(d[1] - a[1]) / l, (d[0] - a[0]) / l];
      };
      const [ax, ay] = side(i), [bx, by] = side(i + 1);
      const e = hw + (sg.rail ? 0.9 : 0.5);
      const top0 = r.z[i] + 0.1, top1 = r.z[i + 1] + 0.1, dk = 1.3;
      // underside and the two fascias
      solid.quad([x0 + ax * e, y0 + ay * e, top0 - dk], [x0 - ax * e, y0 - ay * e, top0 - dk], [x1 - bx * e, y1 - by * e, top1 - dk], [x1 + bx * e, y1 + by * e, top1 - dk], CONCRETE, [0, 0, -1]);
      for (const sgn of [1, -1]) {
        solid.quad([x0 + sgn * ax * e, y0 + sgn * ay * e, top0], [x0 + sgn * ax * e, y0 + sgn * ay * e, top0 - dk], [x1 + sgn * bx * e, y1 + sgn * by * e, top1 - dk], [x1 + sgn * bx * e, y1 + sgn * by * e, top1], CONCRETE, [sgn * ax, sgn * ay, 0]);
        // guard rail: a low wall along the edge
        const rl = [x0 + sgn * ax * (e - 0.15), y0 + sgn * ay * (e - 0.15)], rl1 = [x1 + sgn * bx * (e - 0.15), y1 + sgn * by * (e - 0.15)];
        solid.quad([rl[0], rl[1], top0], [rl[0], rl[1], top0 + 1.0], [rl1[0], rl1[1], top1 + 1.0], [rl1[0], rl1[1], top1], GUARD, [-sgn * ax, -sgn * ay, 0]);
        solid.quad([rl[0], rl[1], top0 + 1.0], [rl[0], rl[1], top0], [rl1[0], rl1[1], top1], [rl1[0], rl1[1], top1 + 1.0], GUARD, [sgn * ax, sgn * ay, 0]);
      }
      if (i % 2 === 0) {
        const key = `${r.id}:${i}`;
        if (!piers.has(key)) {
          piers.add(key);
          const g = Math.min(w.terrain.height(x0, y0), w.terrain.height(x0 + ax * hw, y0 + ay * hw), w.terrain.height(x0 - ax * hw, y0 - ay * hw));
          const bot = Math.min(g, ...(w.terrain.riverAt(x0, y0) ? [w.terrain.riverAt(x0, y0)!.z - 3] : [g]));
          if (top0 - dk - bot > 2.5) solid.box(x0, y0, (top0 - dk + bot) / 2, 2.2, 2.2, top0 - dk - bot, CONCRETE);
        }
      }
    }
  }
  const sm = surf.build(), so = solid.build();
  return { surface: sm.indices.length ? sm : null, solid: so.indices.length ? so : null };
}

// ------------------------------------------------------------------ trees
/** Trees for one chunk (only built for nearby chunks). Cones and trunks, coloured by the state's climate. */
export function treeChunk(w: World, cx: number, cy: number): MeshData | null {
  const t = w.terrain, ox = cx * CH, oy = cy * CH, spacing = 26;
  const idx = roadIndex(w);
  const b = new MeshBuilder();
  let count = 0;
  const n = Math.floor(CH / spacing);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const hx = hash2(w.seed + 40, cx * 64 + i, cy * 64 + j), hy = hash2(w.seed + 41, cx * 64 + i, cy * 64 + j), hp = hash2(w.seed + 42, cx * 64 + i, cy * 64 + j);
    const x = ox + (i + hx) * spacing, y = oy + (j + hy) * spacing;
    const cl = climateAt(w, x, y);
    const grove = noise2(w.seed + 50, x / 260, y / 260);
    const dens = cl.forest * 1.2 * (0.35 + grove) + (cl.arctic ? 0.15 : 0);
    if (hp > dens) continue;
    const base = t.baseHeight(x, y);
    if (base < 3 || base > (cl.arctic ? 200 : 950) || t.slope(x, y, 20) > 0.55) continue;
    if (t.waterAt(x, y) || t.riverAt(x, y)?.d! < (t.riverAt(x, y)?.w ?? 0) * 0.5 + 6) continue;
    if (idx.nearest(x, y, 9, true)) continue;
    const s = w.settlementAt(x, y, 40);
    if (s) continue;
    const z = t.height(x, y), hgt = 7 + hash2(w.seed + 43, i, j + cx * 31 + cy * 7) * 7;
    const dark = 0.85 + hash2(w.seed + 44, j, i) * 0.3;
    const leaf: RGB = cl.arctic ? [0.2 * dark, 0.35 * dark, 0.27 * dark] : cl.dry ? [0.45 * dark, 0.5 * dark, 0.25 * dark] : [0.16 * dark, 0.38 * dark, 0.18 * dark];
    b.box(x, y, z + hgt * 0.18, 0.7, 0.7, hgt * 0.36, [0.36, 0.25, 0.16]);
    if (cl.dry || hp > dens * 0.5 && !cl.arctic && hash2(w.seed + 45, i, j) > 0.6) {
      b.box(x, y, z + hgt * 0.62, hgt * 0.5, hgt * 0.5, hgt * 0.5, leaf); // a rounder, broad tree
    } else {
      b.box(x, y, z + hgt * 0.42, hgt * 0.5, hgt * 0.5, hgt * 0.22, leaf);
      b.box(x, y, z + hgt * 0.62, hgt * 0.36, hgt * 0.36, hgt * 0.22, leaf);
      b.box(x, y, z + hgt * 0.82, hgt * 0.2, hgt * 0.2, hgt * 0.22, leaf);
    }
    count++;
  }
  return count ? b.build() : null;
}

// ------------------------------------------------------------------ settlements and their facilities
const PAVE = hex(0xa9a69c), PLAZA = hex(0x8a9a7a);
/** One building: walls and roof, and for a service a door, an awning and a roof sign in its own colour so you can tell what it is. */
function drawBuilding(b: MeshBuilder, bb: Box, z: number): void {
  const mx = (bb.x0 + bb.x1) / 2, my = (bb.y0 + bb.y1) / 2, w = bb.x1 - bb.x0, d = bb.y1 - bb.y0;
  b.box(mx, my, z + bb.h / 2, w, d, bb.h, hex(bb.color));
  b.box(mx, my, z + bb.h + 0.2, w + 0.6, d + 0.6, 0.4, hex(0x55524e));
  if (!bb.door) return;
  const c = Math.cos(bb.door.yaw), s = Math.sin(bb.door.yaw), along = Math.abs(c) > 0.5;
  const wx = bb.door.x + c * 1.8, wy = bb.door.y + s * 1.8; // the wall point of the door
  const sign = hex(bb.sign);
  b.box(wx - c * 0.1, wy - s * 0.1, z + 1.3, along ? 0.5 : 2.6, along ? 2.6 : 0.5, 2.6, hex(0x2a2220));
  b.box(wx - c * 0.9, wy - s * 0.9, z + 3.2, along ? 2.0 : 5.0, along ? 5.0 : 2.0, 0.35, sign);
  const sw = Math.min(bb.h > 9 ? 9 : 8, (along ? d : w) * 0.7);
  b.box(wx - c * 0.2, wy - s * 0.2, z + Math.min(bb.h - 0.6, 4.6), along ? 0.4 : sw, along ? sw : 0.4, 1.0, sign);
}
/** Block buildings, streets, runways, platforms and piers for every settlement that touches the chunk. */
export function townChunk(w: World, cx: number, cy: number): { solid: MeshData | null; flat: MeshData | null } {
  const ox = cx * CH, oy = cy * CH;
  const solid = new MeshBuilder(), flat = new MeshBuilder();
  let any = false;
  for (const s of w.settlements) {
    const touch = !(s.x + s.r < ox || s.x - s.r > ox + CH || s.y + s.r < oy || s.y - s.r > oy + CH);
    if (touch) any = true;
    const [i0, i1] = cellRange(s, ox, ox + CH - 0.001);
    const [jj0, jj1] = cellRange({ ...s, x: s.y, y: s.x } as Settlement, oy, oy + CH - 0.001);
    if (touch) for (let j = jj0; j <= jj1; j++) for (let i = i0; i <= i1; i++) {
      const bx = s.x - s.r + i * PITCH, by = s.y - s.r + j * PITCH;
      if (Math.floor((bx + PITCH / 2) / CH) !== cx || Math.floor((by + PITCH / 2) / CH) !== cy) continue;
      if (Math.hypot(bx + PITCH / 2 - s.x, by + PITCH / 2 - s.y) > s.r * 0.99) continue;
      const z = w.terrain.height(bx + PITCH / 2, by + PITCH / 2);
      const boxes = blockBoxes(w, s, i, j);
      flat.box(bx + PITCH / 2, by + PITCH / 2, z + 0.02, PITCH, PITCH, 0.2, ASPHALT_OLD);
      flat.box(bx + PITCH / 2, by + PITCH / 2, z + 0.12, PITCH - STREET, PITCH - STREET, 0.2, boxes.length ? PAVE : PLAZA);
      for (const bb of boxes) drawBuilding(solid, bb, z);
          }
    if (touch) for (const a of axesOf(w, s)) {
      const mx = (a.x0 + a.x1) / 2, my = (a.y0 + a.y1) / 2;
      if (Math.floor(mx / CH) !== cx || Math.floor(my / CH) !== cy) continue;
      const len = Math.hypot(a.x1 - a.x0, a.y1 - a.y0), yaw = Math.atan2(a.y1 - a.y0, a.x1 - a.x0);
      flat.setTransform(pose(mx, my, s.z, yaw));
      flat.box(0, 0, 0.3, len, 11, 0.3, ASPHALT);
      flat.setTransform(null);
    }
    if (s.airport && Math.floor(s.airport.x / CH) === cx && Math.floor(s.airport.y / CH) === cy) {
      any = true;
      const a = s.airport, yaw = a.yaw ?? 0, len = a.len ?? 1600, z = w.terrain.height(a.x, a.y);
      flat.setTransform(pose(a.x, a.y, z, yaw));
      flat.box(0, 0, 0.15, len, 40, 0.3, ASPHALT);
      for (let k = -len / 2 + 60; k < len / 2 - 60; k += 50) flat.box(k, 0, 0.35, 24, 1, 0.1, WHITE);
      flat.setTransform(null);
    }
    if (s.station && Math.floor(s.station.x / CH) === cx && Math.floor(s.station.y / CH) === cy) {
      any = true;
      const a = s.station, z = w.terrain.height(a.x, a.y), yaw = a.yaw ?? 0;
      solid.setTransform(pose(a.x, a.y, z, yaw));
      solid.box(0, 0, 0.5, 80, 7, 1.0, CONCRETE);
      solid.box(0, 0, 4.2, 70, 9, 0.5, hex(0x8a3b32));
      for (const k of [-30, -10, 10, 30]) solid.box(k, 0, 2.2, 0.6, 0.6, 4, STEEL);
      solid.setTransform(null);
    }
    if (s.dock && Math.floor(s.dock.x / CH) === cx && Math.floor(s.dock.y / CH) === cy) {
      any = true;
      const a = s.dock, pr = pierOf(w, s.id), yaw = pr?.yaw ?? a.yaw ?? 0, len = pr?.len ?? a.len ?? 70;
      solid.setTransform(pose(a.x, a.y, 0, yaw));
      solid.box(len / 2, 0, 1.0, len, 8, 0.6, hex(0x8a6a45));
      for (let k = 4; k < len; k += 10) { solid.box(k, 3.4, -0.5, 0.6, 0.6, 3, hex(0x4a3a2a)); solid.box(k, -3.4, -0.5, 0.6, 0.6, 3, hex(0x4a3a2a)); }
      solid.setTransform(null);
    }
  }
  for (const fb of facilityBoxes(w)) {
    const mx = (fb.x0 + fb.x1) / 2, my = (fb.y0 + fb.y1) / 2;
    if (Math.floor(mx / CH) !== cx || Math.floor(my / CH) !== cy) continue;
    any = true;
    drawBuilding(solid, fb, w.terrain.height(mx, my));
  }
  if (!any) return { solid: null, flat: null };
  const so = solid.build(), fl = flat.build();
  return { solid: so.indices.length ? so : null, flat: fl.indices.length ? fl : null };
}
export const routeLabel = (r: Route): string => `${r.kind} ${r.name}`;
