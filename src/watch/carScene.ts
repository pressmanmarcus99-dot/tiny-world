// What a car looks like: a body, a cabin, wheels and lights built from boxes, shaped a little by the body style. The mesh sits at the
// origin facing +x (nose forward), so the game moves it with a yaw and a position.
import { MeshBuilder, hex, type MeshData } from '../engine/mesh';
import type { Body } from './cars';
import type { Mods } from './mods';

interface Shape {
  len: number;
  wid: number;
  body: number;
  cab: number;
  cabLen: number;
  cabX: number;
  lift: number;
}
const SHAPES: Record<Exclude<Body, 'bike' | 'boat'>, Shape> = {
  hatch: { len: 3.7, wid: 1.7, body: 0.7, cab: 0.6, cabLen: 2.2, cabX: -0.1, lift: 0.3 },
  sedan: { len: 4.5, wid: 1.8, body: 0.7, cab: 0.55, cabLen: 2.3, cabX: -0.15, lift: 0.3 },
  suv: { len: 4.6, wid: 1.95, body: 0.95, cab: 0.7, cabLen: 3.0, cabX: -0.2, lift: 0.45 },
  pickup: { len: 5.2, wid: 1.95, body: 0.95, cab: 0.7, cabLen: 1.7, cabX: 0.6, lift: 0.45 },
  coupe: { len: 4.4, wid: 1.8, body: 0.62, cab: 0.5, cabLen: 1.9, cabX: -0.25, lift: 0.22 },
  sports: { len: 4.3, wid: 1.9, body: 0.55, cab: 0.45, cabLen: 1.7, cabX: -0.2, lift: 0.15 },
  super: { len: 4.5, wid: 2.0, body: 0.5, cab: 0.4, cabLen: 1.6, cabX: -0.3, lift: 0.12 },
};
export const carLength = (body: Body): number => (body === 'bike' ? 2.2 : body === 'boat' ? 4.6 : SHAPES[body].len);

/** A motorcycle: two wheels, a frame, a tank, a seat and handlebars. */
function bikeMesh(color: number, m?: Mods): MeshData {
  const b = new MeshBuilder();
  const paint = hex(color);
  const dark = hex(0x15181c);
  const big = m?.wheels === 'monster';
  const r = big ? 0.62 : 0.36;
  const rim = m?.wheels === 'gold' ? 0xd4a82a : m?.wheels === 'chrome' ? 0xd8dce2 : m?.wheels === 'sport' ? 0x9aa0a8 : 0x15181c;
  for (const x of [-0.85, 0.85]) {
    b.box(x, 0, r, r * 1.5, 0.22, r * 2, dark);
    if (rim !== 0x15181c) b.box(x, 0.0, r, r * 1.1, 0.24, r * 1.4, hex(rim));
  }
  const z = r * 2 + 0.05;
  b.box(0, 0, z + 0.1, 1.5, 0.3, 0.3, paint); // frame + engine
  b.box(0.3, 0, z + 0.5, 0.7, 0.34, 0.32, paint); // tank
  b.box(-0.4, 0, z + 0.45, 0.7, 0.32, 0.14, dark); // seat
  b.box(0.75, 0, z + 0.7, 0.12, 0.9, 0.08, dark); // handlebars
  b.box(0.82, 0, z + 0.3, 0.1, 0.1, 0.8, hex(0xaab0b8)); // fork
  b.box(0.95, 0, z + 0.62, 0.08, 0.3, 0.2, hex(0xfff2b0)); // headlight
  b.box(-0.9, 0, z + 0.45, 0.06, 0.24, 0.1, hex(0xc4262e)); // tail light
  if (m?.spoiler) b.box(-0.8, 0, z + 0.75, 0.3, 0.3, 0.2, paint);
  if (m?.glow) b.box(0, 0, 0.05, 1.7, 0.5, 0.04, hex(m.glow));
  return b.build();
}

/** A boat on the water: hull, cabin and a windscreen. It sits at the origin facing +x with its keel at z = 0 (the game puts it on the water). */
function boatMesh(color: number, big: number): MeshData {
  const b = new MeshBuilder();
  const paint = hex(color);
  const L = 3.4 + big * 1.4;
  const W = 1.5 + big * 0.5;
  b.box(0, 0, 0.35, L, W, 0.7, paint); // hull
  b.box(L / 2 - 0.1, 0, 0.45, 0.5, W * 0.6, 0.55, paint); // bow
  b.box(0, 0, 0.72, L - 0.3, W - 0.1, 0.06, hex(0xc9b48a)); // deck
  if (big >= 1) {
    b.box(-0.3, 0, 1.3, L * 0.45, W - 0.3, 1.0, hex(0xeeeeee)); // cabin
    b.box(-0.3, 0, 1.45, L * 0.45 + 0.02, W - 0.28, 0.4, hex(0x6f93a8));
  } else {
    b.box(0.5, 0, 1.0, 0.08, W - 0.2, 0.5, hex(0x6f93a8)); // windscreen
    b.box(-L / 2 + 0.3, 0, 0.75, 0.3, 0.3, 0.5, hex(0x222a30)); // outboard
  }
  b.box(0, 0, 0.1, L - 0.4, W + 0.04, 0.12, hex(0x203060)); // waterline stripe
  return b.build();
}

export function carMesh(body: Body, color: number, mods?: Mods, model = ''): MeshData {
  if (body === 'bike') return bikeMesh(color, mods);
  if (body === 'boat') return boatMesh(color, model === 'yacht' ? 2 : model === 'angler' ? 1 : 0);
  const s = SHAPES[body];
  const b = new MeshBuilder();
  const paint = hex(color);
  const dark = hex(0x15181c);
  const glass = hex(mods?.tint ? 0x182028 : 0x6f93a8);
  const big = mods?.wheels === 'monster';
  const rr = big ? 0.95 : 0.33; // wheel radius
  const lift = s.lift + (big ? 0.85 : mods?.susp === 'lift' ? 0.3 : mods?.susp === 'low' ? -0.1 : 0);
  const rim = mods?.wheels === 'gold' ? 0xd4a82a : mods?.wheels === 'chrome' ? 0xd8dce2 : mods?.wheels === 'sport' ? 0x9aa0a8 : 0;
  b.box(0, 0, lift + s.body / 2 + 0.15, s.len, s.wid, s.body, paint);
  b.box(s.cabX, 0, lift + s.body + 0.15 + s.cab / 2, s.cabLen, s.wid - 0.2, s.cab, glass);
  b.box(s.cabX, 0, lift + s.body + 0.15 + s.cab + 0.04, s.cabLen + 0.1, s.wid - 0.1, 0.08, paint); // roof
  if (body === 'pickup') b.box(-s.len / 2 + 1.1, 0, lift + s.body + 0.3, 2.0, s.wid - 0.1, 0.3, paint); // the load bed rim
  if (mods?.stripe) {
    b.box(0, 0, lift + s.body + 0.16, s.len + 0.02, 0.4, 0.03, hex(mods.stripe)); // a racing stripe over the bonnet, roof and boot
    b.box(s.cabX, 0, lift + s.body + 0.15 + s.cab + 0.09, s.cabLen + 0.12, 0.4, 0.03, hex(mods.stripe));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    b.box(sx * s.len * 0.32, sy * (s.wid / 2 - 0.05), rr, rr * 2.1, 0.28 + (big ? 0.3 : 0), rr * 2, dark); // wheels
    if (rim) b.box(sx * s.len * 0.32, sy * (s.wid / 2 + 0.1 + (big ? 0.15 : 0)), rr, rr * 1.2, 0.06, rr * 1.2, hex(rim));
  }
  if (big) for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.box(sx * s.len * 0.32, sy * (s.wid / 2 - 0.4), 0.9, 0.2, 0.2, 1.0, hex(0x888c94)); // lifted axles
  for (const sy of [-1, 1]) {
    b.box(s.len / 2 + 0.01, sy * (s.wid / 2 - 0.3), lift + s.body * 0.7, 0.05, 0.35, 0.16, hex(0xfff2b0)); // headlights
    b.box(-s.len / 2 - 0.01, sy * (s.wid / 2 - 0.3), lift + s.body * 0.7, 0.05, 0.35, 0.16, hex(0xc4262e)); // tail lights
  }
  if (body === 'sports' || body === 'super' || mods?.spoiler) {
    const tall = mods?.spoiler === 2 ? 0.75 : 0.45;
    b.box(-s.len / 2 + 0.2, 0, lift + s.body + tall, 0.5, s.wid - 0.3, 0.07, dark); // spoiler wing
    if (mods?.spoiler) for (const sy of [-1, 1]) b.box(-s.len / 2 + 0.2, sy * (s.wid / 2 - 0.4), lift + s.body + tall / 2 + 0.1, 0.1, 0.08, tall, dark);
  }
  if (mods?.glow) b.box(0, 0, 0.06, s.len - 0.4, s.wid - 0.1, 0.04, hex(mods.glow)); // underglow
  return b.build();
}
