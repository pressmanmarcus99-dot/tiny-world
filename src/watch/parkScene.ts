// Riverside Park: the scenery (built once as one mesh), the scoreboards (7-segment digits, rebuilt when the score changes) and the balls.
import { MeshBuilder, hex, type MeshData, type RGB, scaleRGB } from '../engine/mesh';
import { SEASON_PAL, leafColors, pineColors } from './seasonFx';
import type { Season } from './calendar';
import { BASES, BENCHES, BOARD_X, COURT, COURT_C, DIA, FOOT, GATE, HOOPS, KIOSKS, MOUND, PARK, POND, RIM_R, RIM_Z, TREES, TEAM_COLOR, type BallKind, type Sport } from './parkGames';

let grass: RGB = hex(0x5fa845);
let LEAVES: RGB[] = leafColors('summer');
let PINES: RGB[] = pineColors('summer');
const white: RGB = hex(0xf4f4ee);

function strip(b: MeshBuilder, x0: number, y0: number, x1: number, y1: number, w: number, z: number, c: RGB): void {
  const dx = x1 - x0, dy = y1 - y0;
  const l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * (w / 2), ny = (dx / l) * (w / 2);
  b.quad([x0 + nx, y0 + ny, z], [x0 - nx, y0 - ny, z], [x1 - nx, y1 - ny, z], [x1 + nx, y1 + ny, z], c, [0, 0, 1]);
}
function ring(b: MeshBuilder, cx: number, cy: number, r: number, w: number, z: number, c: RGB, a0 = 0, a1 = Math.PI * 2, seg = 40): void {
  for (let i = 0; i < seg; i++) {
    const t0 = a0 + ((a1 - a0) * i) / seg, t1 = a0 + ((a1 - a0) * (i + 1)) / seg;
    strip(b, cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1), w, z, c);
  }
}
function rect(b: MeshBuilder, x0: number, y0: number, x1: number, y1: number, z: number, c: RGB): void {
  b.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], c, [0, 0, 1]);
}
function outline(b: MeshBuilder, x0: number, y0: number, x1: number, y1: number, w: number, z: number, c: RGB): void {
  strip(b, x0, y0, x1, y0, w, z, c);
  strip(b, x1, y0, x1, y1, w, z, c);
  strip(b, x1, y1, x0, y1, w, z, c);
  strip(b, x0, y1, x0, y0, w, z, c);
}

function tree(b: MeshBuilder, x: number, y: number, s: number, k: number): void {
  const pine = k % 3 === 0;
  const leaf = pine ? PINES[k % PINES.length] : LEAVES[k % LEAVES.length];
  b.cylinderZ(x, y, 0, 0.26 * s, 2.3 * s, 8, hex(0x6a4a2a));
  if (pine) {
    for (let i = 0; i < 3; i++) b.cone(x, y, (1.4 + i * 1.3) * s, (2.0 - i * 0.55) * s, 2.3 * s, 9, i % 2 ? scaleRGB(leaf, 0.9) : leaf); // a pine
  } else {
    b.ellipsoid([x, y, 3.6 * s], 1.9 * s, 1.9 * s, 1.7 * s, 10, 7, (nz) => scaleRGB(leaf, 0.82 + 0.25 * nz));
    b.ellipsoid([x + 0.9 * s, y + 0.4 * s, 3.1 * s], 1.2 * s, 1.2 * s, 1.1 * s, 8, 6, (nz) => scaleRGB(leaf, 0.75 + 0.25 * nz));
  }
}
function bench(b: MeshBuilder, x: number, y: number, yaw: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (u: number, v: number): [number, number] => [x + u * c - v * s, y + u * s + v * c];
  // the long axis runs along (c, s); the seat back is on the -v side (people face +v)
  for (const u of [-0.85, 0.85]) {
    const [px, py] = at(u, 0);
    b.box(px, py, 0.22, 0.12, 0.7, 0.44, hex(0x3a3a3a));
  }
  for (let i = 0; i < 4; i++) {
    const [px, py] = at(0, -0.15 + i * 0.12);
    b.setTransform(null);
    boxYaw(b, px, py, 0.46, 1.9, 0.09, 0.05, yaw, hex(0x9a6a3a));
  }
  for (let i = 0; i < 3; i++) {
    const [px, py] = at(0, -0.3);
    boxYaw(b, px, py, 0.62 + i * 0.15, 1.9, 0.05, 0.1, yaw, hex(0x9a6a3a));
  }
}
/** A box turned about z (the builder's boxes are axis-aligned, so build it from a transformed copy). */
function boxYaw(b: MeshBuilder, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, c: RGB): void {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const h = (u: number, v: number, w: number): [number, number, number] => [x + (u * sx) / 2 * cs - (v * sy) / 2 * sn, y + (u * sx) / 2 * sn + (v * sy) / 2 * cs, z + (w * sz) / 2];
  const P = [h(-1, -1, -1), h(1, -1, -1), h(1, 1, -1), h(-1, 1, -1), h(-1, -1, 1), h(1, -1, 1), h(1, 1, 1), h(-1, 1, 1)];
  const quads: Array<[number, number, number, number]> = [[4, 5, 6, 7], [0, 3, 2, 1], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const cen: [number, number, number] = [x, y, z];
  for (const q of quads) {
    const pts = q.map((i) => P[i]);
    const mid = [0, 1, 2].map((k) => (pts[0][k] + pts[1][k] + pts[2][k] + pts[3][k]) / 4) as [number, number, number];
    b.quad(pts[0], pts[1], pts[2], pts[3], c, [mid[0] - cen[0], mid[1] - cen[1], mid[2] - cen[2]]);
  }
}
function lamp(b: MeshBuilder, x: number, y: number): void {
  b.cylinderZ(x, y, 0, 0.07, 3.6, 6, hex(0x2c2f35));
  b.box(x, y, 3.7, 0.4, 0.4, 0.3, hex(0xfff2c0));
}

function football(b: MeshBuilder): void {
  const { x0, x1, y0, y1 } = FOOT;
  const stripe = 5;
  for (let i = 0; i < (x1 - x0) / stripe; i++) rect(b, x0 + i * stripe, y0, x0 + (i + 1) * stripe, y1, 0.01, i % 2 ? hex(0x58a040) : hex(0x6cb44c));
  rect(b, x1 - FOOT.zone, y0, x1, y1, 0.012, hex(0xc84a42)); // Red scores in the east end zone
  rect(b, x0, y0, x0 + FOOT.zone, y1, 0.012, hex(0x4a74c8));
  outline(b, x0, y0, x1, y1, 0.18, 0.02, white);
  for (let x = x0 + FOOT.zone; x <= x1 - FOOT.zone + 0.01; x += 5) {
    strip(b, x, y0, x, y1, x === x0 + FOOT.zone || x === x1 - FOOT.zone ? 0.22 : 0.12, 0.022, white);
    for (const yy of [y0 + 8, y1 - 8]) strip(b, x, yy - 0.4, x, yy + 0.4, 0.12, 0.022, white);
  }
  for (const sx of [x0, x1]) {
    const dir = sx === x0 ? 1 : -1;
    // goal posts behind each end line
    const px = sx - dir * 0.6;
    const my = (y0 + y1) / 2;
    b.cylinderZ(px, my, 0, 0.08, 3.2, 6, hex(0xf2c230));
    b.box(px, my, 3.2, 0.1, 5.6, 0.1, hex(0xf2c230));
    for (const sy of [-1, 1]) b.cylinderZ(px, my + sy * 2.8, 3.2, 0.06, 4.6, 6, hex(0xf2c230));
  }
}

function baseball(b: MeshBuilder): void {
  const { hx, hy } = DIA;
  // infield dirt: a diamond plus the circle around the mound, and the arc behind home
  b.quad([hx, hy - 3, 0.012], [hx + DIA.b + 3, hy + DIA.b, 0.012], [hx, hy + 2 * DIA.b + 3, 0.012], [hx - DIA.b - 3, hy + DIA.b, 0.012], hex(0xb88a58), [0, 0, 1]);
  b.discZ(hx, hy, 0.013, 4.2, 20, hex(0xb88a58));
  b.discZ(MOUND.x, MOUND.y, 0.014, 2.6, 18, hex(0xb88a58));
  b.cylinderZ(MOUND.x, MOUND.y, 0, 1.4, 0.2, 14, hex(0xa97848));
  b.discZ(MOUND.x, MOUND.y, 0.21, 1.4, 14, hex(0xa97848));
  b.box(MOUND.x, MOUND.y, 0.22, 0.6, 0.15, 0.04, white); // the rubber
  // the infield grass inside the base paths
  b.quad([hx, hy + 3.5, 0.018], [hx + DIA.b - 3, hy + DIA.b, 0.018], [hx, hy + 2 * DIA.b - 3, 0.018], [hx - DIA.b + 3, hy + DIA.b, 0.018], hex(0x62ac48), [0, 0, 1]);
  // foul lines to the fence and the batter's boxes
  const L = DIA.fence + 2;
  strip(b, hx, hy, hx + L * Math.SQRT1_2, hy + L * Math.SQRT1_2, 0.14, 0.024, white);
  strip(b, hx, hy, hx - L * Math.SQRT1_2, hy + L * Math.SQRT1_2, 0.14, 0.024, white);
  for (const sx of [-1, 1]) outline(b, hx + sx * 1.1 - 0.6, hy - 0.9, hx + sx * 1.1 + 0.6, hy + 0.9, 0.06, 0.03, white);
  for (const base of BASES.slice(0, 3)) b.box(base.x, base.y, 0.09, 0.45, 0.45, 0.1, white);
  b.box(hx, hy, 0.05, 0.5, 0.5, 0.06, white); // home plate
  // the outfield fence: a green wall with a yellow top, swinging from foul pole to foul pole
  const seg = 40;
  for (let i = 0; i < seg; i++) {
    const a0 = Math.PI / 4 + ((Math.PI / 2) * i) / seg, a1 = Math.PI / 4 + ((Math.PI / 2) * (i + 1)) / seg;
    const p0: [number, number] = [hx + DIA.fence * Math.cos(a0), hy + DIA.fence * Math.sin(a0)];
    const p1: [number, number] = [hx + DIA.fence * Math.cos(a1), hy + DIA.fence * Math.sin(a1)];
    const hz = 2.4;
    b.quad([p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], hz], [p0[0], p0[1], hz], hex(0x2f6a3a), [-Math.cos(a0), -Math.sin(a0), 0]);
    b.quad([p0[0], p0[1], hz], [p1[0], p1[1], hz], [p1[0], p1[1], hz + 0.12], [p0[0], p0[1], hz + 0.12], hex(0xf2c230), [-Math.cos(a0), -Math.sin(a0), 0]);
    b.quad([p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], hz], [p0[0], p0[1], hz], hex(0x254f2c), [Math.cos(a0), Math.sin(a0), 0]);
  }
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4]) b.cylinderZ(hx + DIA.fence * Math.cos(a), hy + DIA.fence * Math.sin(a), 0, 0.08, 7, 6, hex(0xf2c230)); // foul poles
  // the backstop behind home plate and the two dugouts
  for (let i = -4; i <= 4; i++) b.cylinderZ(hx + i * 1.5, hy - 5.5 + Math.abs(i) * 0.25, 0, 0.05, 4.2, 5, hex(0x888c92));
  for (let i = 0; i < 4; i++) strip(b, hx - 6, hy - 5.5 - 0.0 + (i * 0), hx + 6, hy - 5.5, 0.05, 1 + i * 1.0, hex(0x888c92));
  b.box(hx, hy - 5.5, 4.2, 12.5, 0.08, 0.08, hex(0x888c92));
  for (const sx of [-1, 1]) {
    b.box(hx + sx * 9.5, hy - 3, 0.5, 5, 1.1, 0.12, hex(0x7a5a3a));
    b.box(hx + sx * 9.5, hy - 3.5, 1.3, 5, 0.12, 1.2, hex(0x7a5a3a));
    b.box(hx + sx * 9.5, hy - 2.7, 2.6, 5.4, 1.8, 0.12, hex(0x3a4a6a)); // roof
  }
}

function court(b: MeshBuilder): void {
  const { x0, x1, y0, y1 } = COURT;
  rect(b, x0 - 2, y0 - 2, x1 + 2, y1 + 2, 0.01, hex(0x3a6a8a)); // the blue apron
  rect(b, x0, y0, x1, y1, 0.015, hex(0xc9955a)); // the wood floor
  for (let x = x0; x < x1; x += 1.2) strip(b, x, y0, x, y1, 0.015, 0.017, hex(0xbd8950));
  outline(b, x0, y0, x1, y1, 0.1, 0.03, white);
  strip(b, COURT_C.x, y0, COURT_C.x, y1, 0.1, 0.03, white);
  ring(b, COURT_C.x, COURT_C.y, 1.8, 0.1, 0.03, white);
  for (const t of ['A', 'B'] as const) {
    const h = HOOPS[t];
    const dir = t === 'A' ? -1 : 1;
    const baseX = t === 'A' ? x1 : x0;
    outline(b, baseX, COURT_C.y - 2.4, baseX + dir * 5.8, COURT_C.y + 2.4, 0.1, 0.03, white); // the key
    ring(b, baseX + dir * 5.8, COURT_C.y, 1.8, 0.1, 0.03, white, dir < 0 ? -Math.PI / 2 : -Math.PI / 2 + 0, dir < 0 ? Math.PI / 2 : Math.PI / 2, 16); // free throw circle (rough)
    ring(b, h.x, h.y, 7.0, 0.1, 0.03, white, dir < 0 ? Math.PI - 1.15 : -1.15, dir < 0 ? Math.PI + 1.15 : 1.15, 24); // the three-point arc
    // the stanchion, backboard, rim and net
    const bx = BOARD_X[t];
    const sgn = t === 'A' ? 1 : -1;
    b.cylinderZ(bx + sgn * 0.9, h.y, 0, 0.1, 3.2, 8, hex(0x6a6e76));
    b.box(bx + sgn * 0.45, h.y, 3.1, 0.9, 0.12, 0.12, hex(0x6a6e76));
    b.box(bx, h.y, 3.45, 0.06, 1.8, 1.05, hex(0xe8f0f4));
    b.box(bx - sgn * 0.035, h.y, 3.25, 0.02, 0.6, 0.45, hex(0xd8482c));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      b.box(h.x + RIM_R * Math.cos(a), h.y + RIM_R * Math.sin(a), RIM_Z, 0.07, 0.07, 0.05, hex(0xf05a1c));
    }
    b.box(bx - sgn * 0.12, h.y, RIM_Z, 0.22, 0.05, 0.05, hex(0xf05a1c));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r0 = RIM_R, r1 = 0.13;
      const n0: [number, number, number] = [h.x + r0 * Math.cos(a), h.y + r0 * Math.sin(a), RIM_Z - 0.02];
      const n1: [number, number, number] = [h.x + r1 * Math.cos(a + 0.4), h.y + r1 * Math.sin(a + 0.4), RIM_Z - 0.45];
      b.quad(n0, [n0[0] + 0.015, n0[1], n0[2]], [n1[0] + 0.015, n1[1], n1[2]], n1, hex(0xf0f0f0), [0, 0, 1]);
    }
  }
  // a low fence around the court with a gate at each corner
  for (let x = x0 - 2; x <= x1 + 2; x += 3) for (const y of [y0 - 2, y1 + 2]) b.cylinderZ(x, y, 0, 0.05, 1.3, 5, hex(0x44484f));
  for (let y = y0 - 2; y <= y1 + 2; y += 3) for (const x of [x0 - 2, x1 + 2]) b.cylinderZ(x, y, 0, 0.05, 1.3, 5, hex(0x44484f));
  for (const y of [y0 - 2, y1 + 2]) b.box((x0 + x1) / 2, y, 1.3, x1 - x0 + 4, 0.05, 0.05, hex(0x44484f));
  for (const x of [x0 - 2, x1 + 2]) b.box(x, (y0 + y1) / 2, 1.3, 0.05, y1 - y0 + 4, 0.05, hex(0x44484f));
}

/** The scenery, in one mesh. */
export function buildPark(season: Season = 'summer'): MeshData {
  const b = new MeshBuilder();
  const pal = SEASON_PAL[season];
  grass = hex(season === 'summer' ? 0x5fa845 : pal.grass);
  LEAVES = leafColors(season);
  PINES = pineColors(season);
  // the lawn, and the wider country beyond the park wall
  rect(b, PARK.x0 - 60, PARK.y0 - 60, PARK.x1 + 60, PARK.y1 + 60, -0.02, hex(season === 'summer' ? 0x6a9a4a : pal.grass));
  rect(b, PARK.x0, PARK.y0, PARK.x1, PARK.y1, 0, grass);
  // gravel paths: the entrance, the long spine and the two cross walks
  const path = hex(0xd8c9a2);
  rect(b, -2, PARK.y0, 2, 44, 0.008, path);
  rect(b, PARK.x0 + 2, -15.5, PARK.x1 - 2, -12.5, 0.008, path);
  rect(b, PARK.x0 + 2, 34.5, 32, 37.5, 0.008, path);
  b.discZ(0, -14, 0.009, 4, 24, path);
  // the pond
  b.discZ(POND.x, POND.y, 0.02, POND.r + 0.8, 36, hex(0x8a7a5a));
  b.discZ(POND.x, POND.y, 0.04, POND.r, 36, hex(0x3d86b8));
  b.discZ(POND.x - 2, POND.y + 1, 0.05, POND.r * 0.55, 30, hex(0x4d96c8));
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + (i % 2) * 0.1;
    b.ellipsoid([POND.x + (POND.r + 0.7) * Math.cos(a), POND.y + (POND.r + 0.7) * Math.sin(a), 0.2], 0.55, 0.45, 0.35, 6, 4, () => hex(i % 2 ? 0x8a8a86 : 0x777873));
  }
  for (let i = 0; i < 6; i++) b.cylinderZ(POND.x + 3 * Math.cos(i * 1.1), POND.y + 3 * Math.sin(i * 1.1), 0.04, 0.5, 0.03, 8, hex(0x3a9a4a)); // lily pads
  football(b);
  baseball(b);
  court(b);
  // the gate: two stone pillars and a sign
  for (const sx of [-1, 1]) {
    b.box(sx * 3.4, GATE.y - 2.2, 1.6, 1.2, 1.2, 3.2, hex(0x8a8a86));
    b.box(sx * 3.4, GATE.y - 2.2, 3.3, 1.5, 1.5, 0.2, hex(0x6a6a66));
  }
  b.box(0, GATE.y - 2.2, 3.4, 7.4, 0.3, 0.9, hex(0x1e5a32));
  // a low wall round the park, open at the gate
  const wall = hex(0x9a9a94);
  b.box(0, PARK.y1, 0.5, PARK.x1 - PARK.x0, 0.4, 1, wall);
  b.box(PARK.x0, 0, 0.5, 0.4, PARK.y1 - PARK.y0, 1, wall);
  b.box(PARK.x1, 0, 0.5, 0.4, PARK.y1 - PARK.y0, 1, wall);
  b.box(-34.5, PARK.y0, 0.5, 63, 0.4, 1, wall);
  b.box(34.5, PARK.y0, 0.5, 63, 0.4, 1, wall);
  TREES.forEach((t, i) => tree(b, t.x, t.y, t.s, i));
  for (const be of BENCHES) bench(b, be.x, be.y, be.yaw);
  for (let y = -44; y <= 40; y += 12) for (const sx of [-1, 1]) lamp(b, sx * 3.2, y);
  // flower beds beside the gate and a few picnic tables on the lawn
  for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) b.ellipsoid([sx * (6 + (i % 3) * 0.9), GATE.y + 1 + Math.floor(i / 3) * 1.1, 0.2], 0.4, 0.4, 0.25, 6, 4, () => hex([0xe0508a, 0xf0c030, 0xe0e0f0, 0xc060d0][(i + (sx > 0 ? 1 : 0)) % 4]));
  for (const [px, py, yaw] of [[-18, 30, 0], [-8, 32, 0], [12, 30, 0]] as const) {
    boxYaw(b, px, py, 0.76, 2.0, 0.9, 0.08, yaw, hex(0xa87a44));
    boxYaw(b, px, py - 0.85, 0.42, 2.0, 0.3, 0.06, yaw, hex(0xa87a44));
    boxYaw(b, px, py + 0.85, 0.42, 2.0, 0.3, 0.06, yaw, hex(0xa87a44));
    b.box(px - 0.8, py, 0.38, 0.1, 0.9, 0.76, hex(0x6a4a2a));
    b.box(px + 0.8, py, 0.38, 0.1, 0.9, 0.76, hex(0x6a4a2a));
  }
  // the scoreboard posts: a podium to read and press E at, with a board above (the digits are drawn live)
  for (const k of Object.values(KIOSKS)) {
    b.box(k.x, k.y, 0.55, 0.8, 0.8, 1.1, hex(0x3a3f4a));
    b.box(k.x, k.y - 0.02, 1.14, 0.9, 0.9, 0.08, hex(0xd8dde4));
    b.cylinderZ(k.x - 1.8, k.y + 0.2, 0, 0.09, 3.6, 6, hex(0x3a3f4a));
    b.cylinderZ(k.x + 1.8, k.y + 0.2, 0, 0.09, 3.6, 6, hex(0x3a3f4a));
    b.box(k.x, k.y + 0.2, 3.3, 4.2, 0.3, 1.9, hex(0x1b1f26));
  }
  return b.build();
}

const SEG: Record<string, number> = { '0': 0b1111110, '1': 0b0110000, '2': 0b1101101, '3': 0b1111001, '4': 0b0110011, '5': 0b1011011, '6': 0b1011111, '7': 0b1110000, '8': 0b1111111, '9': 0b1111011 };
function digit(b: MeshBuilder, cx: number, cz: number, d: string, c: RGB, y: number): void {
  const m = SEG[d] ?? 0;
  const on = (bit: number): boolean => !!(m & (1 << (6 - bit)));
  const t = 0.08, w = 0.42, h = 0.5;
  const seg = (bit: number, x: number, z: number, sx: number, sz: number): void => void (on(bit) && b.box(cx + x, y, cz + z, sx, 0.05, sz, c));
  seg(0, 0, h, w, t); // a: top
  seg(1, w / 2, h / 2, t, h); // b: upper right
  seg(2, w / 2, -h / 2, t, h); // c: lower right
  seg(3, 0, -h, w, t); // d: bottom
  seg(4, -w / 2, -h / 2, t, h); // e: lower left
  seg(5, -w / 2, h / 2, t, h); // f: upper left
  seg(6, 0, 0, w, t); // g: middle
}
/** A scoreboard face: Red's number on the left in red, Blue's on the right in blue, plus the lit label strip. Built facing south (−y, towards the viewer on the kiosk side), at the kiosk's board. */
export function scoreboardMesh(k: { x: number; y: number }, a: number, bScore: number): MeshData {
  const b = new MeshBuilder();
  const y = k.y - 0.2;
  const draw = (v: number, cx: number, c: RGB): void => {
    const s = String(Math.min(99, v)).padStart(2, '0');
    digit(b, cx - 0.4, 3.25, s[0], c, y);
    digit(b, cx + 0.4, 3.25, s[1], c, y);
  };
  b.box(k.x - 1.05, y, 3.95, 1.7, 0.05, 0.1, hex(TEAM_COLOR.A));
  b.box(k.x + 1.05, y, 3.95, 1.7, 0.05, 0.1, hex(TEAM_COLOR.B));
  draw(a, k.x - 1.05, hex(0xff5a4a));
  draw(bScore, k.x + 1.05, hex(0x6aa6ff));
  return b.build();
}

const ORANGE = hex(0xe8741c), TAN = hex(0x8a4b22);
export function ballMesh(k: BallKind): MeshData {
  const b = new MeshBuilder();
  if (k === 'basket') b.ellipsoid([0, 0, 0], 0.15, 0.15, 0.15, 14, 10, (nz) => (Math.abs(nz) < 0.09 ? hex(0x2a1608) : ORANGE));
  else if (k === 'catch') b.ellipsoid([0, 0, 0], 0.13, 0.13, 0.13, 12, 8, (nz) => (nz > 0 ? hex(0xe0443a) : hex(0xf0d030)));
  else if (k === 'baseball') b.ellipsoid([0, 0, 0], 0.1, 0.1, 0.1, 12, 8, (nz) => (Math.abs(nz) > 0.7 ? hex(0xd03030) : hex(0xf6f6f0)));
  else {
    // a football: a long egg lying along x, with a white band at each end and laces on top
    b.ellipsoid([0, 0, 0], 0.27, 0.15, 0.15, 14, 10, (nz) => (nz > 0.93 ? hex(0xf2f2ea) : TAN));
    b.box(0, 0, 0.145, 0.16, 0.025, 0.025, white);
  }
  return b.build();
}
export const armMesh = (): MeshData => {
  const b = new MeshBuilder();
  b.ellipsoid([0.52, 0, 1.18], 0.48, 0.085, 0.085, 10, 7, () => hex(0xd7a77e));
  b.ellipsoid([0.98, 0, 1.18], 0.13, 0.105, 0.09, 8, 6, () => hex(0xd7a77e));
  return b.build();
};
export const batMesh = (): MeshData => {
  const b = new MeshBuilder();
  b.box(0.42, 0, 0, 0.84, 0.07, 0.07, hex(0xd2a46a));
  b.box(0.1, 0, 0, 0.2, 0.04, 0.04, hex(0x2a2a2a));
  return b.build();
};
export const ringMesh = (c: RGB): MeshData => {
  const b = new MeshBuilder();
  ring(b, 0, 0, 0.42, 0.09, 0.03, c, 0, Math.PI * 2, 18);
  return b.build();
};
export const discMesh = (r: number, c: RGB): MeshData => new MeshBuilder().discZ(0, 0, 0.025, r, 14, c).build();
export type { Sport };
