// The mod shop: paint, wheels (up to monster truck wheels), suspension, spoilers, underglow, tinted windows, stripes and engine stages.
// Pure data and rules, so the shop panel, the car mesh and the physics agree on what a mod does.
import { modelOf, type Car } from './cars';

export interface Mods {
  wheels?: 'sport' | 'chrome' | 'gold' | 'monster';
  susp?: 'low' | 'lift';
  spoiler?: 1 | 2;
  glow?: number;
  tint?: boolean;
  stripe?: number;
  /** Engine tuning: 0..3. */
  stage?: number;
}

export const PAINTS: ReadonlyArray<{ name: string; hex: number }> = [
  { name: 'Red', hex: 0xc4262e }, { name: 'Blue', hex: 0x2a5fb0 }, { name: 'White', hex: 0xeeeeee }, { name: 'Black', hex: 0x22252b },
  { name: 'Silver', hex: 0xaab0b8 }, { name: 'Green', hex: 0x2a7a4a }, { name: 'Yellow', hex: 0xe0b020 }, { name: 'Orange', hex: 0xe0701a },
  { name: 'Hot pink', hex: 0xf0409a }, { name: 'Purple', hex: 0x6a2ab0 }, { name: 'Lime', hex: 0x8ae02a }, { name: 'Sky blue', hex: 0x4ab8e8 },
  { name: 'Teal', hex: 0x1a9a9a }, { name: 'Burgundy', hex: 0x6a1a2a }, { name: 'Navy', hex: 0x141e4a }, { name: 'Gold', hex: 0xd4a82a },
  { name: 'Chrome', hex: 0xd8dce2 }, { name: 'Copper', hex: 0xb8643a }, { name: 'Sand', hex: 0xd2bd8a }, { name: 'Mint', hex: 0x7ad8b0 },
  { name: 'Brown', hex: 0x5a3a22 }, { name: 'Midnight', hex: 0x0a0c18 }, { name: 'Neon yellow', hex: 0xf4f02a }, { name: 'Racing green', hex: 0x0e4a2a },
];
export const GLOWS: ReadonlyArray<{ name: string; hex: number }> = [
  { name: 'Blue', hex: 0x2a8aff }, { name: 'Pink', hex: 0xff3aa8 }, { name: 'Green', hex: 0x3aff6a }, { name: 'Red', hex: 0xff2a2a }, { name: 'White', hex: 0xf0f0ff }, { name: 'Purple', hex: 0xa040ff },
];

/** Prices are for a car worth about 15,000; dearer cars cost more to modify (a supercar's paint is not a hatchback's). */
export const priceScale = (c: Pick<Car, 'model'>): number => {
  const m = modelOf(c.model);
  return Math.max(0.35, Math.min(4, Math.sqrt((m?.price ?? 15000) / 15000)));
};
const BASE = {
  paint: 450,
  stripe: 300,
  wheels: { sport: 900, chrome: 1500, gold: 2600, monster: 6500 },
  susp: { low: 700, lift: 1400 },
  spoiler: { 1: 600, 2: 1300 },
  glow: 800,
  tint: 350,
  stage: [0, 1800, 4200, 9000],
};
export type ModKind = 'paint' | 'stripe' | 'wheels' | 'susp' | 'spoiler' | 'glow' | 'tint' | 'stage';
export const WHEEL_NAMES: Record<string, string> = { stock: 'Stock wheels', sport: 'Sport alloys', chrome: 'Chrome rims', gold: 'Gold rims', monster: 'MONSTER TRUCK WHEELS (huge, lifts the car, slower)' };

export function modPrice(c: Pick<Car, 'model'>, kind: ModKind, value: string | number): number {
  const k = priceScale(c);
  let base = 0;
  if (kind === 'paint') base = BASE.paint;
  else if (kind === 'stripe') base = BASE.stripe;
  else if (kind === 'wheels') base = value === 'stock' ? 0 : BASE.wheels[value as 'sport'] ?? 0;
  else if (kind === 'susp') base = value === 'stock' ? 0 : BASE.susp[value as 'low'] ?? 0;
  else if (kind === 'spoiler') base = value === 0 ? 0 : BASE.spoiler[value as 1] ?? 0;
  else if (kind === 'glow') base = value === 0 ? 0 : BASE.glow;
  else if (kind === 'tint') base = value ? BASE.tint : 0;
  else if (kind === 'stage') base = BASE.stage[Number(value)] ?? 0;
  return Math.round((base * k) / 10) * 10;
}

/** Top speed and acceleration factors from the mods (monster wheels are slow, tuning is quick, sport wheels help a little). */
export function modFactors(m: Mods | undefined): { top: number; accel: number } {
  if (!m) return { top: 1, accel: 1 };
  let top = 1 + 0.045 * (m.stage ?? 0);
  let accel = 1 + 0.08 * (m.stage ?? 0);
  if (m.wheels === 'sport') (top *= 1.02), (accel *= 1.03);
  if (m.wheels === 'monster') (top *= 0.82), (accel *= 0.9);
  if (m.susp === 'lift') top *= 0.95;
  if (m.spoiler === 2) top *= 1.01;
  return { top, accel };
}

/** A compact string of the visible mods, so other players can see them (carried with the car's colour). */
export function encodeMods(m: Mods | undefined): string {
  if (!m) return '';
  const parts: string[] = [];
  if (m.wheels) parts.push(`w${m.wheels[0]}`);
  if (m.susp) parts.push(`s${m.susp[0]}`);
  if (m.spoiler) parts.push(`p${m.spoiler}`);
  if (m.glow) parts.push(`g${m.glow.toString(16)}`);
  if (m.tint) parts.push('t');
  if (m.stripe) parts.push(`r${m.stripe.toString(16)}`);
  return parts.join('.');
}
export function decodeMods(s: string | undefined): Mods | undefined {
  if (!s) return undefined;
  const m: Mods = {};
  for (const p of s.split('.')) {
    const v = p.slice(1);
    if (p[0] === 'w') m.wheels = ({ s: 'sport', c: 'chrome', g: 'gold', m: 'monster' } as const)[v as 's'];
    else if (p[0] === 's') m.susp = v === 'l' ? 'low' : 'lift';
    else if (p[0] === 'p') m.spoiler = v === '2' ? 2 : 1;
    else if (p[0] === 'g' && /^[0-9a-f]{1,6}$/.test(v)) m.glow = parseInt(v, 16);
    else if (p[0] === 't') m.tint = true;
    else if (p[0] === 'r' && /^[0-9a-f]{1,6}$/.test(v)) m.stripe = parseInt(v, 16);
  }
  return m;
}
/** Make untrusted mods (from a save) safe. */
export function cleanMods(x: unknown): Mods | undefined {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return undefined;
  const m: Mods = {};
  if (o.wheels === 'sport' || o.wheels === 'chrome' || o.wheels === 'gold' || o.wheels === 'monster') m.wheels = o.wheels;
  if (o.susp === 'low' || o.susp === 'lift') m.susp = o.susp;
  if (o.spoiler === 1 || o.spoiler === 2) m.spoiler = o.spoiler;
  if (Number.isInteger(o.glow) && (o.glow as number) >= 0 && (o.glow as number) <= 0xffffff && o.glow) m.glow = o.glow as number;
  if (o.tint === true) m.tint = true;
  if (Number.isInteger(o.stripe) && (o.stripe as number) > 0 && (o.stripe as number) <= 0xffffff) m.stripe = o.stripe as number;
  if (Number.isInteger(o.stage) && (o.stage as number) >= 1 && (o.stage as number) <= 3) m.stage = o.stage as number;
  return Object.keys(m).length ? m : undefined;
}
