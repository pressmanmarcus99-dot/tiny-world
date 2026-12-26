// Fishing: the species, what a catch is worth, the rules for selling / eating / keeping, the reeling mini game and the fish meshes.
import { MeshBuilder, type RGB } from '../engine/mesh';
import type { MeshData } from '../engine/mesh';

export type Rarity = 1 | 2 | 3 | 4 | 5;
export const RARITY_NAMES: Record<Rarity, string> = { 1: 'Common', 2: 'Uncommon', 3: 'Rare', 4: 'Epic', 5: 'Legendary' };
export type Shape = 'slim' | 'round' | 'flat' | 'long' | 'puffy' | 'shark';

export interface Species {
  id: string;
  name: string;
  rarity: Rarity;
  /** Weight range in kg. */
  kg: [number, number];
  /** Money per kg when sold. */
  perKg: number;
  /** Heaviest it can be to still be sold / smallest to eat (the shop takes only fish of a decent size). */
  sellMin: number;
  /** Fish you can eat: a smallest weight to be worth cooking, and what a meal gives. */
  eat?: { minKg: number; mood: number; fill: number };
  /** Length in cm of a 1 kg fish (it grows with the cube root of the weight). */
  len: number;
  shape: Shape;
  body: number;
  belly: number;
  fin: number;
  /** A pattern drawn on the side. */
  mark?: 'stripes' | 'spots' | 'band';
  markColor?: number;
  blurb: string;
}

export const SPECIES: ReadonlyArray<Species> = [
  { id: 'sprat', name: 'Silver sprat', rarity: 1, kg: [0.03, 0.12], perKg: 22, sellMin: 0.08, len: 22, shape: 'slim', body: 0x9db4c8, belly: 0xe8eef2, fin: 0x7a8fa0, blurb: 'Tiny and everywhere.' },
  { id: 'perch', name: 'Harbor perch', rarity: 1, kg: [0.2, 1.4], perKg: 14, sellMin: 0.3, eat: { minKg: 0.4, mood: 8, fill: 30 }, len: 30, shape: 'round', body: 0x6b8a4a, belly: 0xd8d29a, fin: 0xc8602a, mark: 'stripes', markColor: 0x3a4a2a, blurb: 'The harbor classic.' },
  { id: 'mackerel', name: 'Striped mackerel', rarity: 1, kg: [0.3, 1.8], perKg: 12, sellMin: 0.4, eat: { minKg: 0.5, mood: 10, fill: 34 }, len: 34, shape: 'slim', body: 0x2f5f7a, belly: 0xdfe9ee, fin: 0x25475a, mark: 'stripes', markColor: 0x15303d, blurb: 'Quick and oily; good grilled.' },
  { id: 'eel', name: 'Mud eel', rarity: 1, kg: [0.3, 1.6], perKg: 9, sellMin: 0.5, len: 55, shape: 'long', body: 0x5a5236, belly: 0x8a8460, fin: 0x4a432a, blurb: 'Slippery and not very tasty.' },
  { id: 'bass', name: 'Pier bass', rarity: 2, kg: [0.6, 4], perKg: 20, sellMin: 0.8, eat: { minKg: 0.8, mood: 14, fill: 42 }, len: 36, shape: 'round', body: 0x4f7a5c, belly: 0xcfe0b8, fin: 0x3a5a44, mark: 'spots', markColor: 0x25402e, blurb: 'A proper fight on a light line.' },
  { id: 'flounder', name: 'Sand flounder', rarity: 2, kg: [0.4, 3], perKg: 24, sellMin: 0.7, eat: { minKg: 0.7, mood: 16, fill: 40 }, len: 38, shape: 'flat', body: 0xb59a6a, belly: 0xefe6d0, fin: 0x9a8352, mark: 'spots', markColor: 0x7a5f33, blurb: 'Lies flat on the bottom.' },
  { id: 'trout', name: 'Rainbow trout', rarity: 2, kg: [0.5, 3.5], perKg: 26, sellMin: 0.8, eat: { minKg: 0.7, mood: 18, fill: 40 }, len: 38, shape: 'slim', body: 0x8fb3a0, belly: 0xf4e6e2, fin: 0xd88a8a, mark: 'band', markColor: 0xd6606a, blurb: 'A pink stripe like a sunrise.' },
  { id: 'puffer', name: 'Grumpy puffer', rarity: 3, kg: [0.2, 1.5], perKg: 55, sellMin: 0.3, len: 24, shape: 'puffy', body: 0xd8c27a, belly: 0xfff4cf, fin: 0xb59a4a, mark: 'spots', markColor: 0x7a6a2a, blurb: 'Puffs up when annoyed. Not for eating.' },
  { id: 'clown', name: 'Reef clownfish', rarity: 3, kg: [0.05, 0.4], perKg: 160, sellMin: 0.05, len: 16, shape: 'round', body: 0xf07a1a, belly: 0xf5a24a, fin: 0xd8620f, mark: 'band', markColor: 0xffffff, blurb: 'Orange with white bands. Tiny but pricey.' },
  { id: 'lantern', name: 'Lantern angler', rarity: 3, kg: [0.5, 3], perKg: 70, sellMin: 0.6, len: 30, shape: 'puffy', body: 0x2a2440, belly: 0x4a3f6a, fin: 0x6a5a9a, mark: 'spots', markColor: 0x9ad8ff, blurb: 'Carries its own little light.' },
  { id: 'swordfish', name: 'Blue swordfish', rarity: 4, kg: [8, 40], perKg: 22, sellMin: 10, eat: { minKg: 10, mood: 30, fill: 70 }, len: 85, shape: 'long', body: 0x2a4f8a, belly: 0xdfe8f4, fin: 0x1f3a66, mark: 'stripes', markColor: 0x6aa0d8, blurb: 'Needs a strong rod and a stronger arm.' },
  { id: 'koi', name: 'Golden koi', rarity: 4, kg: [1, 6], perKg: 90, sellMin: 1.2, len: 40, shape: 'round', body: 0xf2b035, belly: 0xfff0c0, fin: 0xe08a1a, mark: 'spots', markColor: 0xffffff, blurb: 'Said to bring luck.' },
  { id: 'ray', name: 'Moonlight ray', rarity: 4, kg: [3, 20], perKg: 38, sellMin: 4, len: 60, shape: 'flat', body: 0x6a7ab0, belly: 0xe6e9f5, fin: 0x4a5a90, mark: 'spots', markColor: 0xdfe6ff, blurb: 'Glides like a kite.' },
  { id: 'shark', name: 'Harbor reef shark', rarity: 5, kg: [20, 90], perKg: 30, sellMin: 25, len: 130, shape: 'shark', body: 0x7d8a96, belly: 0xeef1f3, fin: 0x5f6b76, blurb: 'Bigger than your boat feels.' },
  { id: 'dragon', name: 'Ember dragonfish', rarity: 5, kg: [2, 12], perKg: 400, sellMin: 2.5, len: 48, shape: 'long', body: 0xc8341a, belly: 0xffb347, fin: 0xff7a1a, mark: 'stripes', markColor: 0xffd24a, blurb: 'Glows like coals. Collectors pay a fortune.' },
  { id: 'ghost', name: 'Ghost carp', rarity: 5, kg: [3, 16], perKg: 260, sellMin: 3.5, len: 52, shape: 'round', body: 0xeef4f6, belly: 0xffffff, fin: 0xc8e8f4, mark: 'band', markColor: 0x9fd8ee, blurb: 'Pale as moonlight; nobody knows where it lives.' },
];
export const speciesOf = (id: string): Species | undefined => SPECIES.find((s) => s.id === id);

export interface Fish {
  id: string;
  sp: string;
  kg: number;
  cm: number;
}
export const MAX_BAG = 10;
export const RODS = [
  { name: 'Hand line', price: 0, blurb: 'A string and a hook. Free, and slow to land anything big.' },
  { name: 'Fiberglass rod', price: 120, blurb: 'A wider sweet spot and quicker bites.' },
  { name: 'Carbon pro rod', price: 650, blurb: 'Lands the big ones, and finds rare fish more often.' },
  { name: 'Master angler rod', price: 3200, blurb: 'The best there is.' },
] as const;
export const BAITS = [
  { name: 'Worms', price: 3, grade: 1, blurb: 'Cheap and cheerful.' },
  { name: 'Shrimp', price: 12, grade: 2, blurb: 'Better odds on uncommon fish.' },
  { name: 'Glow lure', price: 45, grade: 3, blurb: 'Rare fish cannot resist it.' },
] as const;

const cbrt = (x: number) => Math.cbrt(x);
export const lengthOf = (sp: Species, kg: number): number => Math.round(sp.len * cbrt(kg));

/** What a fish fetches at the tackle shop, or 0 if it is too small for them to take. */
export function sellValue(f: Fish): number {
  const sp = speciesOf(f.sp);
  if (!sp || f.kg < sp.sellMin) return 0;
  return Math.max(1, Math.round(f.kg * sp.perKg));
}
/** A meal, if the fish is an edible kind and big enough. */
export function eatValue(f: Fish): { mood: number; fill: number } | null {
  const sp = speciesOf(f.sp);
  if (!sp?.eat || f.kg < sp.eat.minKg) return null;
  const k = Math.min(1.6, 0.8 + f.kg / (sp.eat.minKg * 4));
  return { mood: Math.round(sp.eat.mood * k), fill: Math.min(80, Math.round(sp.eat.fill * k)) };
}
/** Only fish that fit in a home tank can be kept (under 70 cm), and sharks are not pets. */
export function keepable(f: Fish): boolean {
  const sp = speciesOf(f.sp);
  return !!sp && f.cm <= 70 && sp.shape !== 'shark';
}
export type Fate = 'sell' | 'eat' | 'keep' | 'release';
export function options(f: Fish): Fate[] {
  const o: Fate[] = [];
  if (sellValue(f) > 0) o.push('sell');
  if (eatValue(f)) o.push('eat');
  if (keepable(f)) o.push('keep');
  o.push('release');
  return o;
}
export const fishLine = (f: Fish): string => {
  const sp = speciesOf(f.sp);
  return `${sp?.name ?? '?'}  ·  ${f.kg.toFixed(2)} kg  ·  ${f.cm} cm  ·  ${RARITY_NAMES[sp?.rarity ?? 1]}`;
};

/** Pick what bites: better rods and bait make rare fish likelier. */
export function rollFish(rng: () => number, rod: number, baitGrade: number, id: string): Fish {
  const w: Record<Rarity, number> = { 1: 56, 2: 26, 3: 11, 4: 5, 5: 1.6 };
  const boost = rod * 0.25 + baitGrade * 0.35;
  w[2] *= 1 + boost * 0.6;
  w[3] *= 1 + boost * 1.4;
  w[4] *= 1 + boost * 2.2 + (rod >= 2 ? 0.5 : 0);
  w[5] *= 1 + boost * 2.8 + (rod >= 3 ? 1 : 0);
  // a hand line cannot hold the really big ones
  const cand = SPECIES.filter((s) => rod >= 1 || s.rarity < 4);
  const total = cand.reduce((a, s) => a + w[s.rarity], 0);
  let r = rng() * total;
  let pick = cand[0];
  for (const s of cand) {
    r -= w[s.rarity];
    if (r <= 0) {
      pick = s;
      break;
    }
  }
  // weights lean small: most catches are modest, the occasional whopper
  const t = Math.pow(rng(), 1.8);
  const kg = Math.round((pick.kg[0] + (pick.kg[1] - pick.kg[0]) * t) * 100) / 100;
  return { id, sp: pick.id, kg, cm: lengthOf(pick, kg) };
}

// ---------------------------------------------------------------------------------------------------- the mini game
export type Phase = 'idle' | 'wait' | 'bite' | 'reel' | 'caught' | 'lost';
export class Fishing {
  phase: Phase = 'idle';
  /** Seconds left (waiting for a bite, or in the window to hook it). */
  timer = 0;
  /** 0..1 up the bar: the fish's sweet spot, your cursor and how far the catch has come. */
  zone = 0.5;
  cursor = 0.5;
  progress = 0.3;
  fish: Fish | null = null;
  reason = '';
  private target = 0.5;
  private retarget = 0;
  private vel = 0;
  constructor(private rng: () => number, public rod: number, public bait: number, private nextId: () => string) {}

  cast(): void {
    this.phase = 'wait';
    this.fish = null;
    this.reason = '';
    const speed = 1 + this.rod * 0.18 + (this.bait ? 0.3 : 0);
    this.timer = (3 + this.rng() * 6) / speed;
  }
  /** The fish is on: work out which one, and how hard it fights. */
  private bitten(): void {
    this.fish = rollFish(this.rng, this.rod, this.bait, this.nextId());
    this.phase = 'bite';
    this.timer = 1.4;
  }
  /** Press the action key: set the hook in the bite window, or start over after a catch. */
  hook(): boolean {
    if (this.phase !== 'bite') return false;
    this.phase = 'reel';
    this.zone = 0.5;
    this.cursor = 0.4;
    this.progress = 0.3;
    this.vel = 0;
    this.target = 0.5;
    this.retarget = 0;
    return true;
  }
  /** How hard the hooked fish fights, 0..1. */
  get fight(): number {
    const sp = this.fish && speciesOf(this.fish.sp);
    if (!sp || !this.fish) return 0;
    return Math.min(1, 0.15 + sp.rarity * 0.14 + Math.min(0.2, this.fish.kg / 120));
  }
  /** Half the height of the sweet spot. */
  get halfWidth(): number {
    return Math.max(0.07, 0.17 + this.rod * 0.035 - this.fight * 0.09);
  }
  update(dt: number, hold: boolean): void {
    if (this.phase === 'wait') {
      this.timer -= dt;
      if (this.timer <= 0) this.bitten();
    } else if (this.phase === 'bite') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.phase = 'lost';
        this.reason = 'It got away: too slow to hook it.';
      }
    } else if (this.phase === 'reel') {
      // the fish darts about
      this.retarget -= dt;
      if (this.retarget <= 0) {
        const lo = this.halfWidth + 0.12;
        const hi = 1 - this.halfWidth - 0.12;
        this.target = lo + this.rng() * Math.max(0.05, hi - lo); // never so low or so high that doing nothing (or holding forever) wins
        this.retarget = 0.5 + this.rng() * (1.6 - this.fight);
      }
      const pull = 0.6 + this.fight * 1.7;
      this.zone += Math.sign(this.target - this.zone) * Math.min(Math.abs(this.target - this.zone), pull * dt * 0.5);
      // the cursor rises while you hold, with a little inertia
      const accel = hold ? 2.6 : -2.2;
      this.vel += accel * dt;
      this.vel *= Math.pow(0.04, dt);
      this.cursor = Math.max(0, Math.min(1, this.cursor + this.vel * dt * 1.3));
      if (this.cursor <= 0 || this.cursor >= 1) this.vel = 0;
      const inside = Math.abs(this.cursor - this.zone) <= this.halfWidth;
      this.progress += (inside ? 0.26 + this.rod * 0.03 : -0.17 - this.fight * 0.12) * dt;
      if (this.progress >= 1) {
        this.phase = 'caught';
      } else if (this.progress <= 0) {
        this.phase = 'lost';
        this.reason = 'The line snapped: the fish got away.';
      }
    }
  }
  reset(): void {
    this.phase = 'idle';
    this.fish = null;
  }
}

// ---------------------------------------------------------------------------------------------------- meshes
const rgb = (h: number): RGB => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A fish about 1 unit long, nose towards +x, standing upright (z up). Scale it to the real size when drawing. */
export function fishMesh(sp: Species): MeshData {
  const b = new MeshBuilder();
  const body = rgb(sp.body);
  const belly = rgb(sp.belly);
  const fin = rgb(sp.fin);
  // proportions by shape: [half length, half height, half width]
  const dims: Record<Shape, [number, number, number]> = { slim: [0.5, 0.11, 0.08], round: [0.4, 0.22, 0.1], flat: [0.42, 0.06, 0.28], long: [0.5, 0.07, 0.07], puffy: [0.34, 0.26, 0.24], shark: [0.5, 0.1, 0.1] };
  const [rx, rz, ry] = dims[sp.shape];
  const cx = sp.shape === 'puffy' ? 0.05 : 0;
  b.ellipsoid([cx, 0, 0], rx, ry, rz, 14, 10, (nz) => mix(belly, body, Math.max(0, Math.min(1, nz * 0.5 + 0.55))));
  // tail
  const tx = cx - rx;
  const tailH = sp.shape === 'flat' ? 0.05 : rz * 1.7;
  b.box(tx - 0.07, 0, 0, 0.16, 0.02, tailH * 1.4, fin);
  b.box(tx - 0.14, 0, 0, 0.06, 0.02, tailH * 2.1, fin);
  // fins
  if (sp.shape === 'shark') {
    b.cone(0.05, 0, rz * 0.9, 0.1, 0.22, 6, fin);
    b.box(0, ry + 0.06, -rz * 0.4, 0.2, 0.18, 0.02, fin);
    b.box(0, -ry - 0.06, -rz * 0.4, 0.2, 0.18, 0.02, fin);
  } else if (sp.shape === 'flat') {
    b.box(cx, 0, 0, rx * 1.3, ry * 2.2, 0.02, mix(body, fin, 0.5));
  } else {
    b.box(cx - 0.02, 0, rz + 0.05, rx * 0.7, 0.02, 0.12, fin);
    b.box(cx + rx * 0.2, 0, -rz - 0.03, rx * 0.4, 0.02, 0.08, fin);
    b.box(cx - rx * 0.1, ry + 0.03, -0.02, 0.14, 0.02, 0.1, fin);
  }
  if (sp.id === 'swordfish') b.box(rx + 0.2, 0, 0.0, 0.4, 0.02, 0.03, rgb(0xc8d2dc));
  if (sp.id === 'lantern') b.cylinderZ(rx * 0.6, 0, rz, 0.012, 0.22, 4, belly), b.ellipsoid([rx * 0.6, 0, rz + 0.24], 0.04, 0.04, 0.04, 6, 4, () => rgb(0x9ad8ff));
  // marks on the sides
  if (sp.mark) {
    const mc = rgb(sp.markColor ?? 0x000000);
    for (const side of [-1, 1]) {
      if (sp.mark === 'stripes') for (let i = 0; i < 4; i++) b.box(cx - rx * 0.4 + i * rx * 0.3, side * (ry * 0.95), rz * 0.35, 0.03, 0.01, rz * 1.1, mc);
      else if (sp.mark === 'band') for (const k of [0.15, -0.25]) b.box(cx + rx * k, side * (ry * 0.97), 0, 0.06, 0.012, rz * 1.7, mc);
      else for (let i = 0; i < 6; i++) b.box(cx - rx * 0.5 + i * rx * 0.2, side * (ry * 0.9), ((i * 37) % 10) / 10 * rz - rz * 0.4, 0.035, 0.012, 0.035, mc);
    }
  }
  // eyes
  for (const side of [-1, 1]) b.ellipsoid([cx + rx * 0.62, side * ry * 0.78, rz * 0.25], 0.026, 0.02, 0.026, 6, 4, () => rgb(0x101010));
  return b.build();
}
