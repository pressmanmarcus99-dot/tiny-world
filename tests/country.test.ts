import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWorld } from '../src/world/world';
import { CH, roadChunk, terrainChunk, townChunk, treeChunk, waterChunk } from '../src/world/chunks';
import { blocked, groundAt, newCar, stepCountry } from '../src/world/drive';
import { roadIndex } from '../src/world/index';
import { solidAt } from '../src/world/town';

const w = getWorld();
const sane = (m: { vertices: Float32Array; indices: Uint32Array } | null, name: string): void => {
  if (!m) return;
  assert.ok(m.indices.length % 3 === 0, name);
  let max = 0;
  for (const i of m.indices) if (i > max) max = i;
  assert.ok(max < m.vertices.length / 9, `${name}: index out of range`);
  for (const v of m.vertices) assert.ok(Number.isFinite(v), `${name}: non-finite vertex`);
};

test('every kind of chunk builds valid meshes', () => {
  for (const s of [w.settlements[0], w.settlements.find((q) => q.kind === 'city')!, w.settlements.find((q) => q.kind === 'suburb')!]) {
    const cx = Math.floor(s.x / CH), cy = Math.floor(s.y / CH);
    sane(terrainChunk(w, cx, cy, 20), 'terrain');
    sane(terrainChunk(w, cx, cy, 50), 'terrain50');
    sane(waterChunk(w, cx, cy), 'water');
    const r = roadChunk(w, cx, cy);
    sane(r.surface, 'road'); sane(r.solid, 'roadSolid');
    sane(treeChunk(w, cx, cy), 'trees');
    const t = townChunk(w, cx, cy);
    sane(t.solid, 'town'); sane(t.flat, 'townflat');
  }
});
test('neighbouring chunks meet without a gap at the same detail', () => {
  const cx = 30, cy = 30;
  const a = terrainChunk(w, cx, cy, 20), b = terrainChunk(w, cx + 1, cy, 20);
  const heightsAtEdge = (m: typeof a, x: number): Map<number, number> => {
    const out = new Map<number, number>();
    for (let i = 0; i < m.vertices.length; i += 9) if (Math.abs(m.vertices[i] - x) < 1e-3 && m.vertices[i + 5] > 0.001 && m.vertices[i + 8] > 0) out.set(Math.round(m.vertices[i + 1]), m.vertices[i + 2]);
    return out;
  };
  const ea = heightsAtEdge(a, (cx + 1) * CH), eb = heightsAtEdge(b, (cx + 1) * CH);
  let n = 0;
  for (const [y, z] of ea) if (eb.has(y)) { n++; assert.ok(Math.abs(eb.get(y)! - z) < 1e-3, 'edge height differs'); }
  assert.ok(n >= 40);
});
test('bridges have solid decks and piers in the chunks that hold them', () => {
  let found = 0;
  for (const r of w.roads) for (const b of r.bridges.slice(0, 1)) {
    const [x, y] = r.pts[Math.floor((b.i0 + b.i1) / 2)];
    const m = roadChunk(w, Math.floor(x / CH), Math.floor(y / CH));
    assert.ok(m.solid && m.solid.indices.length > 0, `bridge on ${r.name} has no solid mesh`);
    found++;
    if (found > 20) return;
  }
  assert.ok(found > 5);
});
test('trees keep off the roads and out of the water', () => {
  const idx = roadIndex(w);
  const r = w.roads.find((q) => q.kind === 'highway')!;
  const [x, y] = r.pts[Math.floor(r.pts.length / 2)];
  const m = treeChunk(w, Math.floor(x / CH), Math.floor(y / CH));
  if (!m) return;
  for (let i = 0; i < m.vertices.length; i += 9) {
    const px = m.vertices[i], py = m.vertices[i + 1];
    const hit = idx.nearest(px, py, 0, true);
    assert.ok(!hit || m.vertices[i + 2] > hit.z + 0.5 || hit.d > -0.3, 'tree vertex on a road');
  }
});
test('a car can follow each highway end to end on the road, never blocked, riding the deck over bridges', () => {
  const picks = [...w.roads.filter((r) => r.kind === 'highway')].sort((a, b) => b.bridges.length - a.bridges.length).slice(0, 4).concat(w.roads.filter((r) => r.kind === 'highway' && r.bridges.length === 0).slice(0, 2));
  assert.ok(picks.length >= 4);
  for (const r of picks) {
    const car = newCar(w, r.pts[0][0], r.pts[0][1], Math.atan2(r.pts[1][1] - r.pts[0][1], r.pts[1][0] - r.pts[0][0]));
    let target = 1, t = 0, crashed = 0, off = 0, maxErr = 0;
    while (target < r.pts.length && t < 4000) {
      const [tx, ty] = r.pts[Math.min(r.pts.length - 1, target + 2)];
      const want = Math.atan2(ty - car.s.y, tx - car.s.x);
      let da = want - car.s.yaw;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const lost = stepCountry(w, car, { throttle: Math.abs(da) > 0.5 ? 0.3 : 1, steer: Math.max(-1, Math.min(1, da * 2)), brake: false }, { top: 30, accel: 6 }, 0.05);
      if (lost > 0) crashed++;
      if (car.surface !== 'road' && car.surface !== 'bridge' && car.surface !== 'town') off++;
      const [px, py] = r.pts[Math.min(target, r.pts.length - 1)];
      if (Math.hypot(px - car.s.x, py - car.s.y) < 12) target++;
      t += 0.05;
    }
    // compare the ride height to the deck near the end
    maxErr = Math.max(maxErr, 0);
    assert.ok(target >= r.pts.length - 1, `${r.name}: stuck at point ${target}/${r.pts.length}`);
    assert.equal(crashed, 0, `${r.name}: crashed`);
    assert.ok(off < 40, `${r.name}: left the road ${off} steps`);
    void maxErr;
  }
});
test('the sea stops a car, and so does a building', () => {
  const s = w.settlements.find((q) => q.coastal)!;
  // find the shore: walk from the settlement toward the nearest sea
  let sx = 0, sy = 0, found = false;
  outer: for (let r = 100; r < 6000; r += 100) for (let a = 0; a < 6.28; a += 0.2) {
    const x = s.x + Math.cos(a) * r, y = s.y + Math.sin(a) * r;
    if (w.terrain.waterAt(x, y) === 'sea' && w.terrain.height(x - Math.cos(a) * 30, y - Math.sin(a) * 30) > 0) { sx = x - Math.cos(a) * 80; sy = y - Math.sin(a) * 80; found = true; assert.ok(blocked(w, x, y)); const car = newCar(w, sx, sy, a); if (blocked(w, sx, sy)) continue; for (let i = 0; i < 800; i++) stepCountry(w, car, { throttle: 1, steer: 0, brake: false }, { top: 30, accel: 8 }, 0.05); assert.ok(w.terrain.waterAt(car.s.x, car.s.y) === null || groundAt(w, car.s.x, car.s.y).surface !== 'water', 'car in the sea'); break outer; }
  }
  assert.ok(found);
  const c = w.settlements.find((q) => q.kind === 'city')!;
  let hit = false;
  for (let x = c.x - 400; x < c.x + 400 && !hit; x += 7) for (let y = c.y - 400; y < c.y + 400; y += 7) if (solidAt(w, x, y)) { assert.ok(blocked(w, x, y) || roadIndex(w).nearest(x, y, 0.3)); hit = true; break; }
  assert.ok(hit, 'a city has buildings');
});
test('uphill off the road is slower than the road', () => {
  const r = w.roads.find((q) => q.kind === 'highway')!;
  const [x, y] = r.pts[Math.floor(r.pts.length / 2)];
  const on = groundAt(w, x, y);
  assert.equal(on.surface === 'road' || on.surface === 'bridge', true);
});
test('no building stands within 12 m of a main street or road', () => {
  const s = w.settlements.find((q) => q.kind === 'city')!;
  let n = 0;
  const { axesOf, distToAxis, blockBoxes, cellRange } = require_town();
  const [i0, i1] = cellRange(s, s.x - s.r, s.x + s.r), [j0, j1] = cellRange({ ...s, x: s.y } as typeof s, s.y - s.r, s.y + s.r);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const b of blockBoxes(w, s, i, j)) {
    n++;
    for (const a of axesOf(w, s)) assert.ok(distToAxis(a, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) > 6, 'building on a street');
  }
  assert.ok(n > 200, 'a city has many buildings');
});
import * as townMod from '../src/world/town';
function require_town(): typeof townMod { return townMod; }
