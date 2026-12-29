// Driving across the country: what is under the wheels (road, bridge, grass, water...), what blocks the car, and a car step that follows
// the real ground height. The steering and engine model is the town's (watch/townCar.ts); this adds terrain, surfaces and slopes. Pure.
import { WORLD_H, WORLD_W } from './terrain';
import type { World } from './world';
import { roadIndex, type RoadHit } from './index';
import { solidAt } from './town';
import { step as stepFlat, newState, type CarState, type DriveInput } from '../watch/townCar';

export type Surface = 'road' | 'bridge' | 'town' | 'grass' | 'sand' | 'rock' | 'snow' | 'water';
export interface Ground { z: number; surface: Surface; road: RoadHit | null }
/** Top speed multiplier on each surface. */
export const GRIP: Record<Surface, number> = { road: 1, bridge: 1, town: 0.75, grass: 0.5, sand: 0.45, rock: 0.35, snow: 0.4, water: 0 };

export function groundAt(w: World, x: number, y: number): Ground {
  const road = roadIndex(w).nearest(x, y, 0.3, false);
  if (road) return { z: road.z + 0.3, surface: road.bridge ? 'bridge' : 'road', road };
  const t = w.terrain;
  const wet = t.waterAt(x, y);
  const z = t.height(x, y);
  if (wet) return { z: wet === 'river' ? (t.riverAt(x, y)?.z ?? z) - 0.2 : -0.25, surface: 'water', road: null };
  const s = w.settlementAt(x, y);
  if (s && Math.hypot(x - s.x, y - s.y) < s.r * 0.99) return { z: z + 0.2, surface: 'town', road: null };
  const sl = t.slope(x, y, 8);
  return { z, surface: z < 4 ? 'sand' : z > 1350 || (y / WORLD_H > 0.84 && z > 90) ? 'snow' : sl > 0.5 || z > 900 ? 'rock' : 'grass', road: null };
}
/** True when a car cannot be at this point: open water, sheer rock, a building, or off the edge of the map. */
export function blocked(w: World, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return true;
  const g = groundAt(w, x, y);
  if (g.surface === 'water') return true;
  if (g.road) return false;
  if (solidAt(w, x, y)) return true;
  const t = w.terrain;
  return Math.hypot(t.height(x + 2, y) - t.height(x - 2, y), t.height(x, y + 2) - t.height(x, y - 2)) / 4 > 0.85;
}

export interface CountryCar {
  s: CarState;
  z: number;
  pitch: number;
  roll: number;
  surface: Surface;
  /** Distance on the road network and off it, for the trip meter. */
  odo: number;
}
export function newCar(w: World, x: number, y: number, yaw: number): CountryCar {
  const g = groundAt(w, x, y);
  return { s: newState(x, y, yaw), z: g.z, pitch: 0, roll: 0, surface: g.surface, odo: 0 };
}
/** One step on the real ground. Returns the speed lost to a crash (0 if none). */
export function stepCountry(w: World, c: CountryCar, inp: DriveInput, perf: { top: number; accel: number }, dt: number): number {
  const g0 = groundAt(w, c.s.x, c.s.y);
  c.surface = g0.surface;
  const mul = GRIP[g0.surface === 'water' ? 'grass' : g0.surface];
  const top = perf.top * mul;
  const px = c.s.x, py = c.s.y;
  const lost = stepFlat(c.s, inp, { top, accel: perf.accel * (0.45 + 0.55 * mul) }, dt, (x, y) => blocked(w, x, y));
  // too fast for the surface (just left the tarmac): rough ground drags you down
  const over = Math.abs(c.s.v) - top;
  if (over > 0 && perf.top > 0) c.s.v -= Math.sign(c.s.v) * Math.min(over, (4 + over * 0.6) * dt);
  c.odo += Math.hypot(c.s.x - px, c.s.y - py);
  // follow the ground: height under the middle, tilt from the heights at the nose, tail and sides
  const cy = Math.cos(c.s.yaw), sy = Math.sin(c.s.yaw);
  const at = (l: number, s: number): number => groundAt(w, c.s.x + cy * l - sy * s, c.s.y + sy * l + cy * s).z;
  const mid = at(0, 0), fr = at(1.6, 0), rr = at(-1.6, 0), lf = at(0, 0.9), rt = at(0, -0.9);
  const k = Math.min(1, dt * 12);
  c.z += (mid - c.z) * Math.min(1, dt * 18);
  c.pitch += (Math.atan2(rr - fr, 3.2) - c.pitch) * k;
  c.roll += (Math.atan2(lf - rt, 1.8) - c.roll) * k;
  // hills slow you a little going up and pick you up going down
  c.s.v -= Math.sin(-c.pitch) * 9.8 * 0.35 * dt;
  return lost;
}
