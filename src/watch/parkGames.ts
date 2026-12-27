// Riverside Park: the shared geometry and ball physics for catch, football, baseball and basketball. The server runs the balls and the games
// (src/server/park.ts); the client draws them (parkMode.ts) and uses the same numbers to place the scenery and to move its own walker.
// x is east, y north, z up, in metres. Yaw 0 faces east.

export const PARK = { x0: -68, x1: 68, y0: -50, y1: 50 };
export const GATE = { x: 0, y: -46.5, yaw: Math.PI / 2 };
export const G = 9.8;

export type BallKind = 'catch' | 'football' | 'baseball' | 'basket';
export type Sport = 'football' | 'baseball' | 'basket';
export type Team = 'A' | 'B';
export const SPORTS: Sport[] = ['football', 'baseball', 'basket'];
export const SPORT_NAME: Record<Sport, string> = { football: 'Football', baseball: 'Baseball', basket: 'Basketball' };
export const TEAM_NAME: Record<Team, string> = { A: 'Red', B: 'Blue' };
export const TEAM_COLOR: Record<Team, number> = { A: 0xd8382e, B: 0x2f6fd0 };

// ---- football: 50 m long, 26 m wide, 8 m end zones. Red attacks east (+x), Blue attacks west.
export const FOOT = { x0: -64, x1: -14, y0: -6, y1: 20, zone: 8, goalRed: -22, goalBlue: -56 };
export const FOOT_MID = { x: (FOOT.x0 + FOOT.x1) / 2, y: (FOOT.y0 + FOOT.y1) / 2 };
export const FOOT_WIN = 21;
/** How many play on a side when the bots fill a team. */
export const TEAM_SIZE: Record<Sport, number> = { football: 3, baseball: 5, basket: 3 };
/** The goal posts Red kicks at (east end) and Blue kicks at (west end): on the end line, 5.6 m between the uprights, crossbar 3.05 m. */
export const GOALPOST: Record<Team, { x: number; y: number }> = { A: { x: FOOT.x1, y: FOOT_MID.y }, B: { x: FOOT.x0, y: FOOT_MID.y } };
export const POST_HALF = 2.8;
export const CROSSBAR = 3.05;
/** The neutral zone: before the snap the defence stays this far from the ball, the offence behind it. */
export const NEUTRAL = 1.6;
export const dirOf = (t: Team): 1 | -1 => (t === 'A' ? 1 : -1);
/** Where a player may stand before the snap (no offsides on either team). The offence stays behind the ball, the defence beyond the neutral zone. */
export function fbLegal(poss: Team, losx: number, offense: boolean, x: number, y: number): { x: number; y: number } {
  const d = dirOf(poss);
  let nx = x;
  if (offense) nx = d > 0 ? Math.min(x, losx - 0.35) : Math.max(x, losx + 0.35);
  else nx = d > 0 ? Math.max(x, losx + NEUTRAL) : Math.min(x, losx - NEUTRAL);
  return { x: nx, y: Math.max(FOOT.y0 + 0.4, Math.min(FOOT.y1 - 0.4, y)) };
}
export const DIVE = { speed: 7.2, time: 0.45, prone: 0.9, cool: 2.4 };
export const FOOT_TIME = 360;

// ---- baseball: home plate, three bases 12.7 m along each side, the mound 8.5 m out, a fence 36 m from home.
export const DIA = { hx: 28, hy: -34, b: 12.7, mound: 8.5, fence: 36, innings: 3 };
export const BASES: Array<{ x: number; y: number }> = [
  { x: DIA.hx + DIA.b, y: DIA.hy + DIA.b },
  { x: DIA.hx, y: DIA.hy + 2 * DIA.b },
  { x: DIA.hx - DIA.b, y: DIA.hy + DIA.b },
  { x: DIA.hx, y: DIA.hy },
];
export const MOUND = { x: DIA.hx, y: DIA.hy + DIA.mound };
export const BATTER_BOX = { x: DIA.hx - 1.1, y: DIA.hy - 0.1 };
export const isFair = (x: number, y: number): boolean => y > DIA.hy - 0.2 && Math.abs(x - DIA.hx) <= y - DIA.hy + 0.35;

// ---- basketball: court 24 × 14 m, hoops at both ends, rim 3.05 m up.
export const COURT = { x0: 34, x1: 58, y0: 25, y1: 39 };
export const COURT_C = { x: 46, y: 32 };
export const HOOPS = { A: { x: 56.7, y: 32 }, B: { x: 35.3, y: 32 } };
export const RIM_Z = 3.05;
export const RIM_R = 0.23;
export const BOARD_X = { A: 57.25, B: 34.75 };
export const THREE = 7.0;
export const BASKET_WIN = 11;
export const BASKET_TIME = 300;

// ---- the park itself
export const LAWN = { x0: -10, x1: 14, y0: -10, y1: 24 };
export const KIOSKS: Record<Sport, { x: number; y: number }> = { football: { x: -39, y: 23.5 }, baseball: { x: 28, y: -43 }, basket: { x: 46, y: 22.5 } };
export const POND = { x: -42, y: -32, r: 9 };
export const SPAWN: Record<BallKind, { x: number; y: number }> = { catch: { x: 2, y: 8 }, football: FOOT_MID, baseball: MOUND, basket: COURT_C };
export const BALL_R: Record<BallKind, number> = { catch: 0.13, football: 0.16, baseball: 0.09, basket: 0.14 };
export const BALL_KINDS: BallKind[] = ['catch', 'football', 'baseball', 'basket'];
const BOUNCE: Record<BallKind, number> = { catch: 0.55, football: 0.42, baseball: 0.45, basket: 0.8 };
const ROLL: Record<BallKind, number> = { catch: 2.2, football: 3.2, baseball: 1.6, basket: 1.1 };

export interface Ball {
  k: BallKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Connection id of whoever holds it, or 0. */
  h: number;
  /** Who threw / shot / hit it last, and when (seconds of the park clock). */
  by: number;
  at: number;
  /** Bounces since it left a hand. */
  bounces: number;
}
export const newBall = (k: BallKind): Ball => ({ k, x: SPAWN[k].x, y: SPAWN[k].y, z: BALL_R[k], vx: 0, vy: 0, vz: 0, h: 0, by: 0, at: -99, bounces: 0 });

/** Trees: scattered over the grass, kept clear of the fields, courts, paths and the pond. Everyone gets the same ones. */
export const TREES: Array<{ x: number; y: number; s: number }> = (() => {
  const out: Array<{ x: number; y: number; s: number }> = [];
  let a = 20261225;
  const r = (): number => (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 400 && out.length < 70; i++) {
    const x = PARK.x0 + 2 + r() * (PARK.x1 - PARK.x0 - 4);
    const y = PARK.y0 + 2 + r() * (PARK.y1 - PARK.y0 - 4);
    const clear = (x0: number, x1: number, y0: number, y1: number, m: number): boolean => x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m;
    if (clear(FOOT.x0, FOOT.x1, FOOT.y0, FOOT.y1, 6)) continue;
    if (clear(COURT.x0, COURT.x1, COURT.y0, COURT.y1, 6)) continue;
    if (clear(LAWN.x0, LAWN.x1, LAWN.y0, LAWN.y1, 3)) continue;
    if (Math.hypot(x - DIA.hx, y - DIA.hy) < DIA.fence + 5 && y > DIA.hy - 6 && Math.abs(x - DIA.hx) < y - DIA.hy + 20) continue;
    if (Math.hypot(x - POND.x, y - POND.y) < POND.r + 3) continue;
    if (Math.abs(x) < 3 && y < 0) continue; // the entrance path
    if (Math.abs(y - 36) < 2 || Math.abs(y + 14) < 1.5) continue; // the cross paths
    if (out.some((t) => Math.hypot(t.x - x, t.y - y) < 6)) continue;
    out.push({ x, y, s: 0.85 + r() * 0.5 });
  }
  return out;
})();
export const BENCHES: Array<{ x: number; y: number; yaw: number }> = [
  { x: -3, y: -20, yaw: 0 }, { x: 3, y: -20, yaw: Math.PI }, { x: -3, y: -33, yaw: 0 }, { x: 3, y: -33, yaw: Math.PI },
  { x: -30, y: 25, yaw: -Math.PI / 2 }, { x: -48, y: 25, yaw: -Math.PI / 2 }, { x: -14, y: 3, yaw: 0 }, { x: 18, y: 12, yaw: Math.PI },
  { x: 46, y: 21, yaw: Math.PI / 2 }, { x: 36, y: 21, yaw: Math.PI / 2 }, { x: 56, y: 21, yaw: Math.PI / 2 }, { x: -42, y: -21, yaw: Math.PI / 2 },
  { x: -33, y: -29, yaw: 0 }, { x: 14, y: -42, yaw: Math.PI / 2 }, { x: 42, y: -42, yaw: Math.PI / 2 }, { x: 8, y: 38, yaw: -Math.PI / 2 },
];

/** Whether a person cannot stand at this point: outside the park, in the pond, in a tree trunk, on a bench or at a scoreboard post. */
export function parkBlocked(x: number, y: number): boolean {
  if (x < PARK.x0 + 0.5 || x > PARK.x1 - 0.5 || y < PARK.y0 + 0.5 || y > PARK.y1 - 0.5) return true;
  if (Math.hypot(x - POND.x, y - POND.y) < POND.r - 0.3) return true;
  for (const t of TREES) if (Math.hypot(x - t.x, y - t.y) < 0.55 * t.s + 0.25) return true;
  for (const b of BENCHES) {
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const dx = x - b.x, dy = y - b.y;
    if (Math.abs(dx * c + dy * s) < 1.0 && Math.abs(-dx * s + dy * c) < 0.4) return true;
  }
  for (const k of Object.values(KIOSKS)) if (Math.hypot(x - k.x, y - k.y) < 0.6) return true;
  return false;
}

/** A launch velocity that takes a ball from `a` to `b` in `t` seconds. */
export function launch(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, t: number): { vx: number; vy: number; vz: number } {
  return { vx: (b.x - a.x) / t, vy: (b.y - a.y) / t, vz: (b.z - a.z) / t + 0.5 * G * t };
}
/** A shot: up to an apex a little above the rim, then down through it. Returns the velocity and how long the ball is in the air until it reaches the rim height. */
export function shotTo(a: { x: number; y: number; z: number }, h: { x: number; y: number }): { vx: number; vy: number; vz: number; t: number } {
  const apex = Math.max(a.z, RIM_Z) + 1.15;
  const vz = Math.sqrt(2 * G * (apex - a.z));
  const t = vz / G + Math.sqrt((2 * (apex - RIM_Z)) / G);
  return { vx: (h.x - a.x) / t, vy: (h.y - a.y) / t, vz, t };
}

export interface BallEvents {
  /** The ball hit the ground (a bounce) at this speed. */
  bounce?: number;
  rim?: boolean;
  board?: boolean;
  /** Passed down through the hoop: which one. */
  swish?: Team;
}
/** One step of a loose ball: gravity, bounces, rolling, the park's edge, and the basketball rim and backboards. */
export function stepBall(b: Ball, dt: number): BallEvents {
  const ev: BallEvents = {};
  const r = BALL_R[b.k];
  const pz = b.z;
  const px = b.x;
  const py = b.y;
  const drag = b.k === 'basket' ? 0 : b.k === 'football' || b.k === 'baseball' ? 0.04 : 0.1;
  b.vx -= b.vx * drag * dt;
  b.vy -= b.vy * drag * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt - 0.5 * G * dt * dt;
  b.vz -= G * dt;
  if (b.k === 'basket') {
    for (const t of ['A', 'B'] as Team[]) {
      const h = HOOPS[t];
      const d = Math.hypot(b.x - h.x, b.y - h.y);
      if (pz > RIM_Z && b.z <= RIM_Z && b.vz < 0) {
        // where the ball was when it crossed the ring's height
        const f = (pz - RIM_Z) / (pz - b.z || 1);
        const cx = px + (b.x - px) * f, cy = py + (b.y - py) * f;
        if (Math.hypot(cx - h.x, cy - h.y) < RIM_R - r * 0.55) {
          ev.swish = t;
          continue;
        }
      }
      if (Math.abs(b.z - RIM_Z) < 0.1 && d > RIM_R - r * 0.55 && d < RIM_R + r) {
        const nx = (b.x - h.x) / (d || 1), ny = (b.y - h.y) / (d || 1);
        const vn = b.vx * nx + b.vy * ny;
        b.vx = (b.vx - 1.5 * vn * nx) * 0.7;
        b.vy = (b.vy - 1.5 * vn * ny) * 0.7;
        b.vz = Math.abs(b.vz) * 0.35 + 0.6;
        b.z = RIM_Z + 0.11;
        ev.rim = true;
      }
      const bx = BOARD_X[t];
      const side = t === 'A' ? 1 : -1; // the board stands behind the hoop
      if (Math.abs(b.y - h.y) < 0.95 && b.z > 2.85 && b.z < 4.0 && side * b.vx > 0 && side * (b.x - bx) > -r && side * (px - bx) <= -r) {
        b.x = bx - side * r;
        b.vx = -b.vx * 0.5;
        ev.board = true;
      }
    }
  }
  if (b.z <= r) {
    b.z = r;
    if (b.vz < -1.1) {
      ev.bounce = -b.vz;
      b.vz = -b.vz * BOUNCE[b.k];
      b.vx *= b.k === 'basket' ? 0.85 : 0.65;
      b.vy *= b.k === 'basket' ? 0.85 : 0.65;
      b.bounces++;
    } else {
      b.vz = 0;
      const sp = Math.hypot(b.vx, b.vy);
      const nsp = Math.max(0, sp - (ROLL[b.k] + sp * (b.k === 'basket' ? 0.3 : 0.9)) * dt);
      if (sp > 0) {
        b.vx *= nsp / sp;
        b.vy *= nsp / sp;
      }
    }
  }
  if (b.x < PARK.x0 + r) (b.x = PARK.x0 + r), (b.vx = Math.abs(b.vx) * 0.4);
  if (b.x > PARK.x1 - r) (b.x = PARK.x1 - r), (b.vx = -Math.abs(b.vx) * 0.4);
  if (b.y < PARK.y0 + r) (b.y = PARK.y0 + r), (b.vy = Math.abs(b.vy) * 0.4);
  if (b.y > PARK.y1 - r) (b.y = PARK.y1 - r), (b.vy = -Math.abs(b.vy) * 0.4);
  return ev;
}

export const speed2 = (b: Ball): number => Math.hypot(b.vx, b.vy);
export const resting = (b: Ball): boolean => b.z <= BALL_R[b.k] + 0.001 && Math.hypot(b.vx, b.vy) < 0.15 && Math.abs(b.vz) < 0.3;

/** What a player stands on: the football and baseball grounds count as fields, the court as the court. */
export function surfaceAt(x: number, y: number): 'field' | 'court' | 'other' {
  if (x >= COURT.x0 - 1 && x <= COURT.x1 + 1 && y >= COURT.y0 - 1 && y <= COURT.y1 + 1) return 'court';
  if (x >= FOOT.x0 && x <= FOOT.x1 && y >= FOOT.y0 && y <= FOOT.y1) return 'field';
  if (y <= DIA.hy + 2 * DIA.b + 8 && Math.hypot(x - DIA.hx, y - DIA.hy) <= DIA.fence + 2) return 'field';
  return 'other';
}
/** Which sports have bots that can fill the teams (the park panel's "Fill with bots" switch). */
export const FILL_OK: Record<Sport, boolean> = { football: true, baseball: true, basket: true };
