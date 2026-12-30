// Meshes for the trains, ferries and planes. Each is built once, pointing along +x with its origin on the track / waterline / wheels, and is
// drawn at the position the timetable (transit.ts) gives it.
import { MeshBuilder, hex, type MeshData, type V3 } from '../engine/mesh';
import type { VKind } from './transit';

const cache = new Map<VKind, MeshData>();
export const TRAIN_LEN = 86;

export function vehicleMesh(kind: VKind): MeshData {
  const hit = cache.get(kind);
  if (hit) return hit;
  const b = new MeshBuilder();
  if (kind === 'train') train(b);
  else if (kind === 'ferry') ferry(b);
  else plane(b);
  const m = b.build();
  cache.set(kind, m);
  return m;
}

function train(b: MeshBuilder): void {
  const body = hex(0xc9ccd2), stripe = hex(0x1c5fa8), roof = hex(0x7d838c), dark = hex(0x20242a), glass = hex(0x233b52), yellow = hex(0xe8c020);
  const car = (x0: number, len: number, loco: boolean): void => {
    const cx = x0 + len / 2;
    b.box(cx, 0, 0.9, len - 0.6, 3.0, 0.6, dark); // underframe
    b.box(cx, 0, 2.6, len, 3.1, 2.8, body);
    b.box(cx, 0, 2.2, len + 0.02, 3.14, 0.55, stripe);
    b.box(cx, 0, 4.1, len - 1, 2.6, 0.35, roof);
    for (let k = x0 + 2.5; k < x0 + len - 2; k += 3.2) { b.box(k, 1.56, 3.2, 1.9, 0.08, 1.0, glass); b.box(k, -1.56, 3.2, 1.9, 0.08, 1.0, glass); }
    for (const bx of [x0 + 3.5, x0 + len - 3.5]) { b.box(bx, 0, 0.55, 4.2, 2.6, 0.7, dark); for (const wx of [-1.2, 1.2]) for (const sy of [-1.2, 1.2]) b.box(bx + wx, sy, 0.45, 0.9, 0.18, 0.9, hex(0x101114)); }
    if (loco) b.box(x0 + len - 0.05, 0, 2.5, 0.12, 2.4, 1.3, glass);
  };
  // lead car (a driving car, nose forward) then three coaches and a rear driving car
  car(-TRAIN_LEN / 2, 22, false);
  car(-TRAIN_LEN / 2 + 21, 21, false);
  car(-TRAIN_LEN / 2 + 41, 21, false);
  car(-TRAIN_LEN / 2 + 61, 25, true);
  b.box(TRAIN_LEN / 2 + 0.05, 0, 1.5, 0.2, 3.0, 0.8, yellow);
  b.box(TRAIN_LEN / 2 - 1, 0.9, 1.1, 0.3, 0.4, 0.4, hex(0xfff4c0));
  b.box(TRAIN_LEN / 2 - 1, -0.9, 1.1, 0.3, 0.4, 0.4, hex(0xfff4c0));
}

function ferry(b: MeshBuilder): void {
  const hull = hex(0x1f2d4d), white = hex(0xeeeeee), red = hex(0xb02a20), glass = hex(0x233b52), deck = hex(0x9c8c70);
  const L = 70, W = 15;
  // hull: wide amidships, pointed bow (+x), flat stern
  const loop = (x0: number, x1: number, w0: number, w1: number, z0: number, z1: number): void => {
    const c: V3[] = [[x0, -w0, z0], [x1, -w1, z0], [x1, w1, z0], [x0, w0, z0], [x0, -w0, z1], [x1, -w1, z1], [x1, w1, z1], [x0, w0, z1]];
    b.hexa(c, hull);
  };
  loop(-L / 2, 12, W / 2, W / 2, -2.5, 3.2);
  loop(12, L / 2, W / 2, 1.2, -2.5, 3.2);
  b.box(-L / 2 + 22, 0, 3.4, 42, W - 1.4, 0.3, deck);
  b.box(-6, 0, 6, 38, W - 3, 5, white);
  b.box(-6, 0, 5.3, 38.2, W - 2.9, 0.7, red);
  b.box(-4, 0, 9.4, 20, W - 5, 3.2, white);
  b.box(6.2, 0, 9.6, 0.2, W - 6, 1.4, glass);
  for (let k = -24; k < 12; k += 4) { b.box(k, (W - 3) / 2 + 0.05, 6.4, 2.6, 0.1, 1.2, glass); b.box(k, -(W - 3) / 2 - 0.05, 6.4, 2.6, 0.1, 1.2, glass); }
  b.box(-12, 0, 12.4, 5, 4, 5, red);
  b.box(-12, 0, 15.6, 5.2, 4.2, 1.2, hex(0x15171c));
}

function plane(b: MeshBuilder): void {
  const body = hex(0xf0f0f2), stripe = hex(0x2a5db0), dark = hex(0x20242a), glass = hex(0x233b52), tail = hex(0xc8321e);
  const R = 2.0;
  // fuselage: a long box with a tapered nose and tail
  const sec = (x: number, r: number, zc: number): V3[] => [[x, -r, zc - r], [x, r, zc - r], [x, r, zc + r], [x, -r, zc + r]];
  const join = (a: V3[], c: V3[]): void => void b.hexa([a[0], c[0], c[1], a[1], a[3], c[3], c[2], a[2]], body);
  join(sec(-17, R, 3.2), sec(12, R, 3.2));
  join(sec(12, R, 3.2), sec(18, 0.9, 3.0));
  join(sec(-17, R, 3.2), sec(-26, 0.6, 4.2));
  b.box(0, 0, 3.2 - 0.2, 40, R * 2 + 0.05, 0.4, stripe);
  b.box(15, 0, 4.0, 2.4, 3.2, 0.9, glass);
  // wings and tail
  b.box(-1, 0, 2.6, 8, 34, 0.35, body);
  for (const y of [-7, 7]) { b.box(-0.5, y, 1.6, 6.5, 2.2, 2.2, dark); b.box(-0.5, y, 1.6, 6.6, 1.9, 1.9, hex(0x707680)); }
  b.box(-23, 0, 5.2, 4, 12, 0.3, body);
  b.box(-23.5, 0, 8.2, 5.5, 0.4, 6.4, tail);
  // wheels
  for (const [x, y] of [[9, 0], [-2, 3.5], [-2, -3.5]] as const) b.box(x, y, 0.55, 1.1, 0.5, 1.1, hex(0x101114));
}
