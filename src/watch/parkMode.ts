// Riverside Park, the client. The park is a shared 3D place: the server (src/server/park.ts) owns the four balls, the rules of football,
// baseball and basketball and Sam the park regular; this file draws it, reads your keys and sends your actions. Everything you see about a
// ball (where it is, who holds it, whether a shot went in) comes from the server, so every player sees the same ball. Between snapshots
// (about 15 a second) the balls are flown locally with the same physics (parkGames.stepBall) so they move smoothly.
import type { Game } from '../game/game';
import type { GpuMesh } from '../engine/renderer';
import { hex } from '../engine/mesh';
import { mat4Multiply, mat4RotationY, mat4RotationZ, mat4Translation, type Mat4 } from '../engine/mat4';
import { projectPoint, type Pose } from './avatars';
import type { Walker } from './walker';

/** Your walker as the park sees it: the same person, but with the park's own coordinates (the park stands in town, shifted by PARK_ORIGIN). */
export class LocalWalker {
  constructor(private readonly w: Walker) {}
  get x(): number { return this.w.x - PARK_ORIGIN.x; }
  set x(v: number) { this.w.x = v + PARK_ORIGIN.x; }
  get y(): number { return this.w.y - PARK_ORIGIN.y; }
  set y(v: number) { this.w.y = v + PARK_ORIGIN.y; }
  get yaw(): number { return this.w.yaw; }
  set yaw(v: number) { this.w.yaw = v; }
  get z(): number { return this.w.z; }
  set z(v: number) { this.w.z = v; }
  get stride(): number { return this.w.stride; }
  get moving(): boolean { return this.w.moving; }
  set moving(v: boolean) { this.w.moving = v; }
  get speedMul(): number { return this.w.speedMul; }
  set speedMul(v: number) { this.w.speedMul = v; }
}
import { PARK_ORIGIN } from './city';
import type { WorldClient } from '../net/worldClient';
import {
  BALL_KINDS, BATTER_BOX, BENCHES, DIA, DIVE, FILL_OK, HOOPS, KIOSKS, MOUND, SPORTS, SPORT_NAME, TEAM_COLOR, TEAM_NAME, THREE, fbLegal, surfaceAt, newBall, parkBlocked, stepBall,
  type Ball, type BallKind, type Sport, type Team,
} from './parkGames';
import { shoeJump, shoeSpeedOn } from './wardrobe';
import type { Season } from './calendar';
import { ballMesh, batMesh, buildPark, discMesh, ringMesh, scoreboardMesh } from './parkScene';

type PanelSpec = { id: string; title: string; lines: string[]; side?: boolean; buttons: Array<{ id: string; label: string; cls?: 'go' | 'warn'; disabled?: boolean }> };

export interface ParkCtx {
  game: Game;
  walker: LocalWalker;
  avatarMesh(color: number, pose: Pose, id: number): GpuMesh;
  drawYou(m: Mat4, pose: Pose): void;
  panel(spec: PanelSpec): void;
  closePanel(): void;
  panelOpen(): boolean;
  toast(text: string, ms?: number): void;
  exit(): void;
  hud: HTMLElement;
  setTags(tags: Array<{ x: number; y: number; text: string }>): void;
  others(): Array<{ id: number; name: string; x: number; y: number; z: number; yaw: number; pose: Pose }>;
  net: WorldClient;
  /** The shoes you wear, and your best bat (0 = the park's wooden bat): from the sports store. */
  gear?: () => { shoes: string; bat: number };
  /** A natural break in a game you are playing (a score in football or baseball, or the end): the game may show a commercial. */
  onBreak?: () => void;
  season(): Season;
}

interface Sm {
  x: number;
  y: number;
  yaw: number;
  name: string;
  pose: Pose;
  seen: number;
}
type Anim = { kind: 'throw' | 'catch' | 'swing' | 'cheer' | 'hit' | 'miss'; t: number };
type Snap = Record<string, any>;

const CHARGE_TIME = 1.1;
const ORD = ['', '1st', '2nd', '3rd', '4th'];
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const JUMP_T = 0.8;
const angDiff = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export class ParkClient {
  active = false;
  prompt = '';
  /** Dev/test hooks: the latest authoritative data. */
  snap: Snap | null = null;
  readonly balls: Record<BallKind, Ball> = { catch: newBall('catch'), football: newBall('football'), baseball: newBall('baseball'), basket: newBall('basket') };
  private t = 0;
  private lastSnapAt = -1;
  private srvClock = 0;
  private seatAt: { x: number; y: number; yaw: number } | null = null;
  private sm = new Map<number, Sm>();
  private bots = new Map<number, { x: number; y: number; yaw: number; name: string; moving: boolean; lie?: boolean }>();
  private anim = new Map<number, Anim>();
  private charge: { t: number; held: BallKind } | null = null;
  private fireCool = 0;
  /** My own dive: dashing for DIVE.time, then lying for DIVE.prone. Others' dives (from the 'dive' event) are in `lies`. */
  private myDive: { t: number } | null = null;
  private lies = new Map<number, number>();
  private coinT = 0;
  private breakT = 0;
  /** Jumps in progress by everyone (J): id -> {t, peak}. */
  private jumps = new Map<number, { t: number; peak: number }>();
  /** Where the next pitch is aimed: px -1..1 across the plate, pz 0..1 low..high (keys 1-9 like a number pad). */
  zone = { px: 0, pz: 0.5 };
  private panelSport: Sport | null = null;
  private panelKey = '';
  private hudKey = '';
  private msgs: Record<Sport, string> = { football: '', baseball: '', basket: '' };
  private bannerT = 0;
  private banner = '';
  private box: HTMLElement | null = null;
  private power: HTMLElement | null = null;
  private meshes: { scene: GpuMesh; balls: Record<BallKind, GpuMesh>; bat: GpuMesh; ringA: GpuMesh; ringB: GpuMesh; mark: GpuMesh; shadow: GpuMesh; boards: Map<string, GpuMesh> } | null = null;
  private audio: AudioContext | null = null;
  private sceneSeason: Season | null = null;
  private lastPos = new Map<number, { x: number; y: number; t: number }>();
  private vel = new Map<number, { vx: number; vy: number }>();

  constructor(private readonly ctx: ParkCtx) {
    const s = document.createElement('style');
    s.textContent = `#w-park{position:absolute;inset:0;pointer-events:none;font:600 13px/1.35 system-ui,sans-serif;color:#fff}
#w-park .pk-top{position:absolute;left:12px;top:134px;background:#000b;border-radius:10px;padding:8px 12px;max-width:340px}#w-park .pk-top b{font-size:15px}
#w-park .pk-row{margin-top:4px;padding:3px 6px;border-radius:6px;background:#ffffff14}#w-park .pk-row.me{background:#4ad28a33;outline:1px solid #4ad28a}
#w-park .pk-row i{font-style:normal;opacity:.75;font-weight:500}
#w-park .pk-ban{position:absolute;left:50%;top:92px;transform:translateX(-50%);background:#000c;border-radius:12px;padding:10px 20px;font-size:20px;font-weight:800;letter-spacing:.03em;text-align:center;max-width:70%}
#w-park .pk-help{position:absolute;left:12px;bottom:12px;background:#0009;border-radius:8px;padding:6px 10px;opacity:.9;max-width:560px;font-weight:500}
#w-park .pk-pow{position:absolute;left:50%;bottom:86px;transform:translateX(-50%);width:240px;height:14px;border-radius:7px;background:#0008;overflow:hidden;display:none}#w-park .pk-pow i{display:block;height:100%;width:0;background:linear-gradient(90deg,#4ad28a,#f2d034,#e8452c)}`;
    document.head.append(s);
  }

  // ------------------------------------------------------------------ entering and leaving
  enter(): void {
    this.active = true;
    this.t = 0;
    this.snap = null;
    this.lastSnapAt = -1;
    this.sm.clear();
    this.bots.clear();
    this.anim.clear();
    this.lastPos.clear();
    this.vel.clear();
    this.charge = null;
    this.myDive = null;
    this.jumps.clear();
    this.lies.clear();
    this.seatAt = null;
    this.panelSport = null;
    this.hudKey = '';
    this.banner = '';
    this.msgs = { football: '', baseball: '', basket: '' };
    for (const k of BALL_KINDS) this.balls[k] = newBall(k);
    this.ctx.net.parkEvents = [];
    this.ctx.net.parkSnap = null;
    this.ctx.walker.z = 0;
    if (!this.box) {
      this.box = document.createElement('div');
      this.box.id = 'w-park';
      this.ctx.hud.append(this.box);
    }
    this.ctx.hud.classList.remove('hidden');
    this.box.style.display = '';
    this.ctx.toast('Riverside Park  ·  find a scoreboard (E) to join a team, or just pick up a ball and play catch', 4200);
  }

  leave(): void {
    this.active = false;
    this.charge = null;
    if (this.box) this.box.style.display = 'none';
    this.ctx.hud.classList.add('hidden');
    this.ctx.setTags([]);
    this.ctx.closePanel();
    this.panelSport = null;
  }

  get netPose(): Pose {
    return this.seatAt ? 'sit' : this.myDive ? 'lie' : 'stand';
  }
  get me(): number {
    return this.ctx.net.you.id;
  }
  /** The ball you are holding, if any. */
  holding(): Ball | null {
    for (const k of BALL_KINDS) if (this.balls[k].h === this.me) return this.balls[k];
    return null;
  }
  myTeam(sport: Sport): Team | null {
    const r = (this.snap?.roster?.[sport] ?? []) as Array<[number, Team]>;
    return r.find((x) => x[0] === this.me)?.[1] ?? null;
  }
  mySport(): Sport | null {
    for (const s of SPORTS) if (this.myTeam(s)) return s;
    return null;
  }

  // ------------------------------------------------------------------ keys
  /** Space and Q belong to the park. Returns true when the key was used. */
  onKeyDown(code: string): boolean {
    if (!this.active) return false;
    this.wake();
    if (code === 'Space') {
      if (this.charge) return true;
      const h = this.holding();
      if (h) return (this.charge = { t: 0, held: h.k }), true;
      // with no ball: snap it (football), swing at the plate, or take a ball off someone; elsewhere in the park Space is the town's
      if (!this.fbGame() && !this.atPlate() && !this.myTeamAny() && !this.ballNear(3)) return false;
      this.noBall();
      return true;
    }
    const dg = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (dg && this.onMound()) {
      const n = Number(dg[2]) - 1;
      this.zone = { px: -((n % 3) - 1) * 0.85, pz: 0.5 + (Math.floor(n / 3) - 1) * 0.42 };
      return true;
    }
    if ((code === 'KeyC' || code === 'KeyV') && this.atPlate()) return this.swingAt(code === 'KeyC' ? 'pull' : 'oppo'), true;
    if (code === 'KeyX') return this.fbGame() ? (this.dive(), true) : false;
    if (code === 'KeyZ') return this.fbGame() ? (this.football('swat'), true) : false;
    if (code === 'KeyK') return this.fbGame() ? (this.football('fg'), true) : false;
    if (code === 'KeyJ') return this.fbGame() ? (this.football('punt'), true) : (this.jump(), true);
    if (code === 'KeyQ') {
      const h = this.holding();
      if (!h) return false;
      this.fire(h, 0.45, true);
      return true;
    }
    return false;
  }
  private myTeamAny(): boolean {
    return SPORTS.some((s) => !!this.myTeam(s));
  }
  private ballNear(d: number): boolean {
    const wk = this.ctx.walker;
    return BALL_KINDS.some((k) => !this.balls[k].h && Math.hypot(this.balls[k].x - wk.x, this.balls[k].y - wk.y) < d) || BALL_KINDS.some((k) => this.balls[k].h && this.balls[k].h !== this.me && this.posOf(this.balls[k].h) && Math.hypot(this.posOf(this.balls[k].h)!.x - wk.x, this.posOf(this.balls[k].h)!.y - wk.y) < d);
  }
  onKeyUp(code: string): void {
    if (code !== 'Space' || !this.charge) return;
    const h = this.balls[this.charge.held];
    const power = Math.max(0.12, Math.min(1, this.charge.t / CHARGE_TIME));
    this.charge = null;
    if (h.h === this.me) this.fire(h, power, false);
  }
  private wake(): void {
    if (!this.audio && typeof AudioContext !== 'undefined') {
      try {
        this.audio = new AudioContext();
      } catch {
        this.audio = null;
      }
    }
    if (this.audio?.state === 'suspended') void this.audio.resume();
  }

  private onMound(): boolean {
    const h = this.holding();
    const wk = this.ctx.walker;
    return !!h && h.k === 'baseball' && Math.hypot(wk.x - MOUND.x, wk.y - MOUND.y) < 3.2;
  }
  private atPlate(): boolean {
    const wk = this.ctx.walker;
    return !this.holding() && Math.hypot(wk.x - BATTER_BOX.x, wk.y - BATTER_BOX.y) < 3.2;
  }
  /** C pulls the ball, V goes the other way (Space swings up the middle). */
  private swingAt(side: 'pull' | 'oppo'): void {
    if (this.fireCool > 0) return;
    this.fireCool = 0.25;
    this.ctx.net.sendPark({ a: 'act', mode: 'swing', side, bat: this.ctx.gear?.().bat ?? 0 });
  }
  private fbGame(): any {
    const g = this.snap?.football;
    return g && g.st === 'play' && this.myTeam('football') ? g : null;
  }
  /** X: dive (a catch or a stretch on offence, a dive tackle on defence). Never Space. */
  private dive(): void {
    if (!this.fbGame() || this.myDive || this.fireCool > 0 || this.seatAt) return;
    this.fireCool = 0.2;
    this.myDive = { t: 0 };
    this.ctx.net.sendPark({ a: 'act', mode: 'dive' });
  }
  /** J: jump. Basketball shoes (from the sports store) jump higher. Jump, then release a shot in the air for a jump shot; jump beside a shooter to block. */
  jumpBoost = (): number => 1;
  private jump(): void {
    if (this.seatAt || this.myDive || this.jumps.has(this.me) || this.fireCool > 0) return;
    this.fireCool = 0.15;
    const g = this.ctx.gear?.();
    const boost = Math.max(1, Math.min(1.6, g ? shoeJump(g.shoes) : this.jumpBoost()));
    this.jumps.set(this.me, { t: 0, peak: 0.6 * boost });
    this.ctx.net.sendPark({ a: 'act', mode: 'jump', boost });
    this.tone(260, 0.1, 'triangle', 0.06, 420);
  }
  private jumpZ(id: number): number {
    const j = this.jumps.get(id);
    if (!j) return 0;
    const u = j.t / JUMP_T;
    return u >= 1 ? 0 : j.peak * 4 * u * (1 - u);
  }
  private football(mode: 'swat' | 'fg' | 'punt'): void {
    if (!this.fbGame() || this.fireCool > 0) return;
    this.fireCool = 0.25;
    this.ctx.net.sendPark({ a: 'act', mode });
    if (mode === 'swat') this.anim.set(this.me, { kind: 'swing', t: 0 });
  }

  /** No ball in hand: snap it (football, before the play), swing the bat if you stand at the plate, otherwise try to take the ball off someone. */
  /** No ball in hand: swing the bat if you stand at the plate, otherwise try to take the ball off someone. */
  private noBall(): void {
    if (this.fireCool > 0) return;
    this.fireCool = 0.25;
    const wk = this.ctx.walker;
    const fg = this.fbGame();
    if (fg) {
      if (fg.ph === 'pre') this.ctx.net.sendPark({ a: 'act', mode: 'snap' });
      return;
    }
    if (Math.hypot(wk.x - BATTER_BOX.x, wk.y - BATTER_BOX.y) < 3.2) this.ctx.net.sendPark({ a: 'act', mode: 'swing', bat: this.ctx.gear?.().bat ?? 0 });
    else this.ctx.net.sendPark({ a: 'act', mode: 'steal' });
  }

  private people(): Array<{ id: number; name: string; x: number; y: number; yaw: number }> {
    const out: Array<{ id: number; name: string; x: number; y: number; yaw: number }> = [];
    for (const [id, p] of this.sm) out.push({ id, name: p.name, x: p.x, y: p.y, yaw: p.yaw });
    for (const [id, b] of this.bots) out.push({ id, name: b.name, x: b.x, y: b.y, yaw: b.yaw });
    return out;
  }

  /** Pick a target for a throw: the player you are facing (a teammate when a game is on), else a point on the ground. */
  aimTarget(power: number): { x: number; y: number; who: number } {
    const wk = this.ctx.walker;
    const h = this.holding();
    const sport: Sport | null = h && h.k !== 'catch' ? (h.k === 'basket' ? 'basket' : h.k) : null;
    const mine = sport ? this.myTeam(sport) : null;
    const live = sport && this.snap?.[sport]?.st === 'play';
    const roster = new Map<number, Team>((sport ? (this.snap?.roster?.[sport] ?? []) : []) as Array<[number, Team]>);
    let best: { x: number; y: number; who: number } | null = null;
    let bs = 1e9;
    for (const p of this.people()) {
      const d = Math.hypot(p.x - wk.x, p.y - wk.y);
      if (d < 2.5 || d > 46) continue;
      if (live && mine && roster.get(p.id) !== mine) continue;
      const a = angDiff(Math.atan2(p.y - wk.y, p.x - wk.x), wk.yaw);
      if (a > 0.5) continue;
      const score = a * 12 + d * 0.1;
      if (score < bs) {
        bs = score;
        const v = this.vel.get(p.id) ?? { vx: 0, vy: 0 };
        const lead = Math.min(1.4, d / 15);
        best = { x: p.x + v.vx * lead, y: p.y + v.vy * lead, who: p.id };
      }
    }
    if (best) return best;
    const d = 6 + 28 * power;
    return { x: wk.x + Math.cos(wk.yaw) * d, y: wk.y + Math.sin(wk.yaw) * d, who: 0 };
  }

  private fire(h: Ball, power: number, quick: boolean): void {
    if (this.fireCool > 0) return;
    this.fireCool = 0.35;
    const wk = this.ctx.walker;
    let mode: 'throw' | 'shoot' = 'throw';
    if (h.k === 'basket' && !quick) {
      const dA = Math.hypot(HOOPS.A.x - wk.x, HOOPS.A.y - wk.y);
      const dB = Math.hypot(HOOPS.B.x - wk.x, HOOPS.B.y - wk.y);
      if (Math.min(dA, dB) < 15.5) mode = 'shoot';
    }
    const tg = this.aimTarget(quick ? 0.3 : power);
    const pit = h.k === 'baseball' && this.onMound() ? { px: this.zone.px, pz: this.zone.pz } : {};
    this.ctx.net.sendPark({ a: 'act', mode, power, tx: Math.round(tg.x * 100) / 100, ty: Math.round(tg.y * 100) / 100, ...pit });
    this.anim.set(this.me, { kind: 'throw', t: 0 });
    this.tone(mode === 'shoot' ? 330 : 220, 0.12, 'triangle', 0.08, 520);
    this.seatAt = null;
  }

  // ------------------------------------------------------------------ interaction
  interact(): void {
    const k = this.kioskNear();
    const sm = this.samNear();
    if (sm && (!k || Math.hypot(sm.x - this.ctx.walker.x, sm.y - this.ctx.walker.y) < 2.6)) return this.openSam();
    if (k) return this.openBoard(k);
    this.ctx.toast('Walk up to a scoreboard to join a game. Anywhere else: pick up a ball and throw it to someone.', 2600);
  }
  private samNear(): { x: number; y: number; name: string } | null {
    const wk = this.ctx.walker;
    for (const b of this.bots.values()) if ((b.name === 'Sam' || b.name === 'Dave') && Math.hypot(b.x - wk.x, b.y - wk.y) < 3.2) return b;
    return null;
  }
  /** A short chat with Sam: do you want to play catch? He throws to you only after you say yes. */
  private samWho = 'Sam';
  private openSam(): void {
    this.panelSport = null;
    const who = this.samNear()?.name === 'Dave' ? 'Dave' : 'Sam';
    const on = !!(who === 'Dave' ? this.snap?.dave : this.snap?.sam);
    this.samWho = who;
    this.ctx.panel({
      id: 'pk:sam',
      title: `${who} · park regular`,
      lines: [on ? `${who}: "We're playing catch! Want to stop?"` : `${who}: "Hey! Want to play catch?"`, `He only throws to you once you say yes.${who === 'Dave' ? ' Dave is Sam\'s friend: they throw to each other too.' : ' His friend Dave is nearby.'}`],
      buttons: [on ? { id: 'no', label: 'Thanks, that\'s enough', cls: 'warn' } : { id: 'yes', label: 'Yes, let\'s play catch', cls: 'go' }, { id: 'close', label: 'Close' }],
    });
  }
  private kioskNear(): Sport | null {
    const wk = this.ctx.walker;
    let best: Sport | null = null;
    let bd = 3.6;
    for (const s of SPORTS) {
      const d = Math.hypot(KIOSKS[s].x - wk.x, KIOSKS[s].y - wk.y);
      if (d < bd) (bd = d), (best = s);
    }
    return best;
  }
  private benchNear(): { x: number; y: number; yaw: number } | null {
    const wk = this.ctx.walker;
    let best: (typeof BENCHES)[number] | null = null;
    let bd = 2.2;
    for (const b of BENCHES) {
      const d = Math.hypot(b.x - wk.x, b.y - wk.y);
      if (d < bd) (bd = d), (best = b);
    }
    return best;
  }
  toggleSeat(): void {
    const wk = this.ctx.walker;
    if (this.seatAt) return this.stand();
    const b = this.benchNear();
    if (!b) return void this.ctx.toast('Walk up to a bench to sit (F).', 1800);
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    this.seatAt = { x: b.x - s * -0.0, y: b.y + c * 0.0, yaw: b.yaw + Math.PI / 2 };
    wk.x = this.seatAt.x;
    wk.y = this.seatAt.y;
    wk.yaw = this.seatAt.yaw;
    wk.moving = false;
  }
  private stand(): void {
    if (!this.seatAt) return;
    const wk = this.ctx.walker;
    const f = this.seatAt.yaw;
    wk.x += Math.cos(f) * 0.95;
    wk.y += Math.sin(f) * 0.95;
    this.seatAt = null;
  }

  private names(): Map<number, string> {
    const m = new Map<number, string>();
    m.set(this.me, this.ctx.net.you.name || 'You');
    for (const p of this.ctx.net.crowd) m.set(p.id, p.name);
    for (const [id, b] of this.bots) m.set(id, b.name);
    return m;
  }

  private rulesFor(s: Sport): string[] {
    if (s === 'football') return ['Coin flip decides who gets the ball. Before each play the centre (second player on the team) stands over the ball and presses Space to snap it to the QB; nobody can be offside, you are kept behind the ball (offence) or past the neutral zone (defence). Hold Space to charge a pass, Q is a quick pass. X dives (offence: stretch for the catch or the line; defence: dive tackle). Z smacks the ball out of a runner\'s hands or knocks a pass down. Tackling someone who does not have the ball is pass interference: automatic first down. 4th down: K field goal, J punt. A tag ends the play. First to 21, or most points when the clock runs out.'];
    if (s === 'baseball') return ['Fielding team: anyone who steps on the mound can pitch: pick a spot in the strike zone with keys 1-9, hold Space and release (harder is faster but wilder). The rest field and tag runners or force them out. Batter: stand at the plate, Space swings, C pulls toward third, V goes the other way; swing as the ball arrives, because bad timing means weak hits. Three innings, three outs each half.'];
    return ['Dribble to move; hold Space to charge a shot (release in the middle of the bar for the best aim), Q to pass. J jumps: release a shot in the air for a higher, truer jump shot, or jump beside a shooter to block it. Inside the arc 2 points, outside 3. Walk into a ball carrier and press Space to steal. First to 11, or most points at 5:00.'];
  }

  openBoard(s: Sport): void {
    this.panelSport = s;
    this.panelKey = '';
    this.refreshPanel();
  }
  private refreshPanel(): void {
    const s = this.panelSport;
    if (!s || !this.snap) return;
    const g = this.snap[s];
    const roster = (this.snap.roster?.[s] ?? []) as Array<[number, Team]>;
    const names = this.names();
    const mine = this.myTeam(s);
    const key = JSON.stringify([g, roster, mine, this.snap.fill?.[s]]);
    if (key === this.panelKey) return;
    this.panelKey = key;
    const list = (t: Team): string => {
      const ns = roster.filter((r) => r[1] === t).map((r) => names.get(r[0]) ?? 'Player');
      return `${TEAM_NAME[t]} team: ${ns.length ? ns.join(', ') : 'nobody yet'}`;
    };
    const lines = [this.scoreText(s), list('A'), list('B'), ...(this.msgs[s] || g.msg ? [String(g.msg || this.msgs[s])] : []), ...this.rulesFor(s)];
    if (s === 'baseball' && g.st === 'play') lines.splice(3, 0, `At bat: ${names.get(g.batter) ?? '-'}  ·  Pitching: ${names.get(g.pitcher) ?? '-'}`);
    const fillOn = !!FILL_OK[s] && !!this.snap.fill?.[s];
    const both = fillOn ? roster.length > 0 : roster.some((r) => r[1] === 'A') && roster.some((r) => r[1] === 'B');
    const lobby = g.st !== 'play';
    this.ctx.panel({
      id: `pk:${s}`,
      title: `${SPORT_NAME[s]} · Riverside Park`,
      lines,
      buttons: [
        { id: 'A', label: mine === 'A' ? '✓ You are Red' : 'Join Red', cls: 'go', disabled: !lobby && !mine },
        { id: 'B', label: mine === 'B' ? '✓ You are Blue' : 'Join Blue', cls: 'go', disabled: !lobby && !mine },
        ...(FILL_OK[s] && mine ? [{ id: 'fill', label: this.snap.fill?.[s] ? '✓ Bots fill empty spots' : 'Fill empty spots with bots', disabled: !lobby }] : []),
        ...(mine ? [{ id: 'leave', label: 'Leave team' }] : []),
        { id: 'start', label: g.st === 'over' ? 'Play again' : 'Start game', cls: 'go' as const, disabled: !both || !lobby },
        ...(mine ? [{ id: 'reset', label: 'New game', cls: 'warn' as const }] : []),
        { id: 'close', label: 'Close' },
      ],
    });
  }
  onPanel(kind: string, id: string): void {
    if (kind === 'pk:sam') {
      if (id === 'yes' || id === 'no') this.ctx.net.sendPark({ a: 'sam', play: id === 'yes', who: this.samWho === 'Dave' ? 'dave' : 'sam' });
      return;
    }
    const s = kind.slice(3) as Sport;
    if (!SPORTS.includes(s)) return;
    const net = this.ctx.net;
    if (id === 'A' || id === 'B') net.sendPark({ a: 'team', sport: s, team: id });
    else if (id === 'fill') net.sendPark({ a: 'fill', sport: s, on: !this.snap?.fill?.[s] });
    else if (id === 'leave') net.sendPark({ a: 'leave', sport: s });
    else if (id === 'start') {
      // a game starts with everyone on a team standing where they are; make sure a fresh game begins from lobby/over
      net.sendPark({ a: 'start', sport: s });
    } else if (id === 'reset') net.sendPark({ a: 'reset', sport: s });
  }

  // ------------------------------------------------------------------ per frame
  /** True while the park (not the town's walking) moves your body: sitting on a bench or in a dive. */
  controlsBody(): boolean {
    return this.active && (!!this.seatAt || !!this.myDive);
  }
  /** Before the town steps your walker: sports shoes only help on their surface (cleats are slower anywhere else). */
  preStep(): void {
    const g = this.ctx.gear?.();
    const wk = this.ctx.walker;
    if (g) wk.speedMul = shoeSpeedOn(g.shoes, surfaceAt(wk.x, wk.y));
  }
  /** Is E meant for something in the park (a scoreboard or Sam and Dave)? */
  wantsInteract(): boolean {
    return this.active && (!!this.kioskNear() || !!this.samNear());
  }
  /** Is F meant for the park (a bench to sit on, or getting up from one)? */
  wantsSeat(): boolean {
    return this.active && (!!this.seatAt || !!this.benchNear());
  }
  update(dt: number, inp: { forward: number; strafe: number; turn: number; run: boolean }, blockedUi: boolean): void {
    if (!this.active) return;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    this.fireCool = Math.max(0, this.fireCool - dt);
    const wk = this.ctx.walker;
    const now = performance.now();
    this.ingest(now);
    if (this.seatAt) {
      wk.moving = false;
      if (!blockedUi && (inp.forward || inp.strafe)) this.stand();
    } else if (this.myDive) {
      const d = this.myDive;
      d.t += dt;
      wk.moving = false;
      if (d.t < DIVE.time) {
        const nx = wk.x + Math.cos(wk.yaw) * DIVE.speed * dt, ny = wk.y + Math.sin(wk.yaw) * DIVE.speed * dt;
        if (!parkBlocked(nx, ny)) (wk.x = nx), (wk.y = ny);
        wk.moving = true;
      }
      if (d.t > DIVE.time + DIVE.prone) this.myDive = null;
    }
    // before the snap nobody can be offside: the offence stays behind the ball, the defence beyond the neutral zone
    const fb = this.snap?.football;
    const ft = this.myTeam('football');
    if (fb && fb.st === 'play' && fb.ph === 'pre' && ft && !this.seatAt) {
      const ok = fbLegal(fb.poss as Team, Number(fb.lx), ft === fb.poss, wk.x, wk.y);
      wk.x = ok.x;
      wk.y = ok.y;
    }
    for (const [id, j] of this.jumps) if ((j.t += dt) >= JUMP_T) this.jumps.delete(id);
    wk.z = this.jumpZ(this.me);
    for (const [id, v] of this.lies) if ((this.lies.set(id, v - dt), v - dt <= 0)) this.lies.delete(id);
    if (this.coinT > 0) this.coinT -= dt;
    if (this.breakT > 0 && (this.breakT -= dt) <= 0) this.ctx.onBreak?.();
    if (this.charge) {
      this.charge.t += dt;
      if (this.balls[this.charge.held].h !== this.me) this.charge = null;
      else if (this.charge.t > CHARGE_TIME * 1.6) this.charge.t = CHARGE_TIME * 1.6;
    }
    // anything the server is not holding flies on its own between snapshots
    for (const k of BALL_KINDS) {
      const b = this.balls[k];
      if (b.h) continue;
      let left = dt;
      while (left > 0) {
        const s = Math.min(left, 1 / 60);
        stepBall(b, s);
        left -= s;
      }
    }
    for (const [id, a] of this.anim) {
      a.t += dt;
      if (a.t > 1) this.anim.delete(id);
    }
    if (this.bannerT > 0) this.bannerT -= dt;
    this.smoothPeople(dt);
    if (this.panelSport) {
      if (!this.ctx.panelOpen()) this.panelSport = null;
      else this.refreshPanel();
    }
    this.promptNow();
    this.drawHud();
  }

  private fbPrompt(): string {
    const g = this.snap!.football;
    const me = this.me;
    const mine = this.myTeam('football');
    const off = mine === g.poss;
    if (g.ph === 'pre') {
      if (off) {
        const dn = g.down >= 4 ? '  ·  4th down: K field goal, J punt' : '';
        if (g.ctr === me) return `SPACE · snap the ball to ${g.qb === me ? 'yourself' : 'your QB'}${dn}`;
        if (g.qb === me) return (g.ctr < 0 ? 'SPACE · call the hike' : 'You are the QB: wait for your centre to snap') + dn;
        return 'Line up behind the ball · wait for the snap';
      }
      return 'Line up past the neutral zone · wait for the snap';
    }
    return off ? 'X · dive  ·  find an open player and hold SPACE to throw' : 'X · dive tackle  ·  Z · smack the ball (not a tackle without it: that is interference)';
  }
  private promptNow(): void {
    const k = this.kioskNear();
    const h = this.holding();
    const b = this.benchNear();
    if (this.seatAt) this.prompt = 'F · stand up  ·  move to get up';
    else if (this.charge) this.prompt = 'Release SPACE to throw';
    else if (this.fbGame() && !h) this.prompt = this.fbPrompt();
    else if (this.onMound()) this.prompt = 'Pick a spot with 1-9 (number pad layout)  ·  hold SPACE to pitch: harder is faster but wilder';
    else if (this.atPlate()) this.prompt = 'SPACE swing  ·  C pull  ·  V opposite field  ·  time it as the ball arrives';
    else if (h) this.prompt = h.k === 'basket' ? 'Hold SPACE to shoot (release mid-bar) · Q pass' : h.k === 'baseball' ? 'Hold SPACE to throw / pitch · Q quick throw' : 'Hold SPACE to throw · Q quick pass';
    else if (this.samNear()) this.prompt = `E · talk to ${this.samNear()!.name} (play catch?)`;
    else if (k) this.prompt = `E · ${SPORT_NAME[k]} scoreboard (join a team)`;
    else if (b) this.prompt = 'F · sit on the bench';
    else this.prompt = '';
  }

  private ingest(now: number): void {
    const net = this.ctx.net;
    const s = net.parkSnap;
    if (s && s.at !== this.lastSnapAt) {
      this.lastSnapAt = s.at;
      this.snap = s;
      this.srvClock = Number(s.t) || 0;
      const arr = s.balls as number[][];
      BALL_KINDS.forEach((k, i) => {
        const r = arr[i];
        if (!r) return;
        const b = this.balls[k];
        const wasHeld = b.h !== 0;
        b.h = r[6];
        if (!b.h) {
          const d = Math.hypot(b.x - r[0], b.y - r[1]) + Math.abs(b.z - r[2]);
          if (wasHeld || d > 2.5) (b.x = r[0]), (b.y = r[1]), (b.z = r[2]);
          else (b.x += (r[0] - b.x) * 0.6), (b.y += (r[1] - b.y) * 0.6), (b.z += (r[2] - b.z) * 0.6);
          b.vx = r[3];
          b.vy = r[4];
          b.vz = r[5];
        }
      });
      const keep = new Set<number>();
      for (const r of (s.bots ?? []) as Array<[number, string, number, number, number, number?]>) {
        keep.add(r[0]);
        const o = this.bots.get(r[0]);
        if (o) {
          o.moving = Math.hypot(r[2] - o.x, r[3] - o.y) > 0.02;
          o.x += (r[2] - o.x) * 0.5;
          o.y += (r[3] - o.y) * 0.5;
          o.yaw = r[4];
          o.lie = !!r[5];
          this.vel.set(r[0], { vx: (r[2] - o.x) * 8, vy: (r[3] - o.y) * 8 });
        } else this.bots.set(r[0], { name: r[1], x: r[2], y: r[3], yaw: r[4], moving: false });
      }
      for (const id of [...this.bots.keys()]) if (!keep.has(id)) this.bots.delete(id);
      for (const sp of SPORTS) if (s[sp]?.msg) this.msgs[sp] = String(s[sp].msg);
    }
    const ev = net.parkEvents;
    if (ev.length) {
      net.parkEvents = [];
      for (const e of ev) this.onEvent(e);
    }
    void now;
  }

  private posOf(id: number): { x: number; y: number } | null {
    if (id === this.me) return this.ctx.walker;
    const p = this.sm.get(id);
    if (p) return p;
    const b = this.bots.get(id);
    return b ?? null;
  }

  private onEvent(e: Record<string, any>): void {
    const id = Number(e.id) || 0;
    const me = this.ctx.walker;
    const p = id ? this.posOf(id) : null;
    const near = p ? Math.max(0.1, 1 - Math.hypot(p.x - me.x, p.y - me.y) / 40) : 0.6;
    const v = 0.1 * near;
    switch (e.e) {
      case 'say':
        if (e.text) {
          this.ctx.toast(String(e.text), 3200);
          if (e.sport) this.msgs[e.sport as Sport] = String(e.text);
        }
        break;
      case 'throw':
        this.anim.set(id, { kind: 'throw', t: 0 });
        if (id !== this.me) this.tone(e.shot ? 330 : 220, 0.12, 'triangle', v, e.shot ? 520 : 140);
        break;
      case 'catch':
      case 'pick':
        this.anim.set(id, { kind: 'catch', t: 0 });
        this.tone(e.e === 'catch' ? 180 : 140, 0.08, 'square', v * 1.2);
        break;
      case 'swing':
        this.anim.set(id, { kind: 'swing', t: 0 });
        this.tone(260, 0.14, 'sawtooth', v, 90);
        break;
      case 'hit':
        this.anim.set(id, { kind: 'hit', t: 0 });
        this.tone(900, 0.06, 'square', v * 2.2, 300);
        break;
      case 'score': {
        this.anim.set(id, { kind: 'cheer', t: 0 });
        const pts = Number(e.pts) || 1;
        this.cheer(v * 4, pts);
        if (e.sport === 'basket') this.banner = pts === 3 ? 'THREE POINTER!' : e.casual ? 'SWISH!' : 'BASKET!';
        else if (e.sport === 'football') this.banner = e.fg ? 'FIELD GOAL!' : 'TOUCHDOWN!';
        else this.banner = pts >= 4 ? 'GRAND SLAM!' : `${pts} RUN${pts > 1 ? 'S' : ''} SCORE!`;
        this.bannerT = 2.6;
        if (e.sport !== 'basket' && this.myTeam(e.sport as Sport)) this.breakT = 3.2;
        break;
      }
      case 'homerun':
        this.banner = 'HOME RUN!';
        this.bannerT = 2.8;
        this.cheer(0.35, 4);
        break;
      case 'jump':
        if (id !== this.me) this.jumps.set(id, { t: 0, peak: Number(e.peak) || 0.6 });
        break;
      case 'block':
        this.banner = 'BLOCKED!';
        this.bannerT = 1.4;
        this.tone(120, 0.2, 'square', v * 3, 60);
        break;
      case 'jumpshot':
        this.anim.set(id, { kind: 'throw', t: 0 });
        break;
      case 'dive':
        if (id !== this.me) this.lies.set(id, DIVE.time + DIVE.prone);
        this.tone(170, 0.18, 'sawtooth', v * 2, 80);
        break;
      case 'swat':
        this.anim.set(id, { kind: 'swing', t: 0 });
        this.tone(480, 0.07, 'square', v * 2.4, 200);
        break;
      case 'fumble':
        this.banner = 'FUMBLE!';
        this.bannerT = 1.6;
        break;
      case 'place':
        if (id === this.me && !this.myDive) {
          this.ctx.walker.x = Number(e.x);
          this.ctx.walker.y = Number(e.y);
          this.ctx.toast('No offsides: line up behind the ball (offence) or past the neutral zone (defence).', 1600);
        }
        break;
      case 'coin':
        this.banner = `COIN FLIP: ${String(e.result).toUpperCase()}! ${e.winner === 'A' ? 'RED' : 'BLUE'} WINS THE TOSS`;
        this.bannerT = 3.4;
        this.coinT = 2.2;
        this.tone(1400, 0.25, 'triangle', 0.09, 900);
        break;
      case 'steal':
        this.anim.set(id, { kind: 'catch', t: 0 });
        this.tone(400, 0.1, 'square', v * 2, 200);
        break;
      case 'miss':
        this.anim.set(id, { kind: 'miss', t: 0 });
        break;
      case 'down':
        this.tone(150, 0.16, 'sawtooth', v * 2, 90);
        break;
      case 'out':
        this.banner = 'OUT!';
        this.bannerT = 1.6;
        this.tone(200, 0.3, 'sawtooth', 0.12, 80);
        break;
      case 'strike':
        this.banner = 'STRIKE!';
        this.bannerT = 1.2;
        this.tone(300, 0.12, 'square', 0.1);
        break;
      case 'ball':
        this.banner = 'BALL';
        this.bannerT = 1.0;
        break;
      case 'foul':
        this.banner = 'FOUL BALL';
        this.bannerT = 1.2;
        break;
      case 'base':
        this.tone(500, 0.08, 'triangle', 0.08);
        break;
      case 'end':
        this.banner = 'GAME OVER';
        this.bannerT = 3;
        if (SPORTS.some((s) => !!this.myTeam(s))) this.breakT = 3.5;
        this.cheer(0.3, 3);
        break;
    }
  }

  private smoothPeople(dt: number): void {
    const now = this.t;
    const seen = new Set<number>();
    for (const o of this.ctx.others()) {
      seen.add(o.id);
      const cur = this.sm.get(o.id);
      if (!cur) {
        this.sm.set(o.id, { x: o.x, y: o.y, yaw: o.yaw, name: o.name, pose: o.pose, seen: now });
        continue;
      }
      const k = Math.min(1, dt * 14);
      const dx = o.x - cur.x, dy = o.y - cur.y;
      if (Math.hypot(dx, dy) > 6) (cur.x = o.x), (cur.y = o.y);
      else (cur.x += dx * k), (cur.y += dy * k);
      let dyaw = Math.atan2(Math.sin(o.yaw - cur.yaw), Math.cos(o.yaw - cur.yaw));
      cur.yaw += dyaw * k;
      cur.name = o.name;
      cur.pose = o.pose;
      cur.seen = now;
      const lp = this.lastPos.get(o.id);
      if (!lp || now - lp.t > 0.12) {
        if (lp) this.vel.set(o.id, { vx: (o.x - lp.x) / (now - lp.t), vy: (o.y - lp.y) / (now - lp.t) });
        this.lastPos.set(o.id, { x: o.x, y: o.y, t: now });
      }
      void dyaw;
      dyaw = 0;
    }
    for (const id of [...this.sm.keys()]) if (!seen.has(id)) (this.sm.delete(id), this.lastPos.delete(id), this.vel.delete(id));
    // bots drift to their last reported spot, so Sam walks rather than jumps
    for (const b of this.bots.values()) void b;
  }

  // ------------------------------------------------------------------ HUD
  private scoreText(s: Sport): string {
    const g = this.snap?.[s];
    if (!g) return '';
    if (s === 'football') return g.st === 'lobby' ? 'Football: no game yet' : `Football  Red ${g.a} – ${g.b} Blue  ·  ${ORD[Math.min(4, g.down)]} down  ·  ${mmss(g.clock)}  ·  ${TEAM_NAME[g.poss as Team]} ball${g.st === 'play' && g.ph === 'pre' ? '  ·  lining up' : ''}${g.st === 'over' ? '  ·  FINAL' : ''}`;
    if (s === 'baseball') return g.st === 'lobby' ? 'Baseball: no game yet' : `Baseball  Red ${g.a} – ${g.b} Blue  ·  ${g.top ? 'Top' : 'Bottom'} ${g.inning}  ·  ${g.outs} out  ·  count ${g.balls}-${g.strikes}${g.st === 'over' ? '  ·  FINAL' : ''}`;
    return g.st === 'lobby' ? 'Basketball: no game yet' : `Basketball  Red ${g.a} – ${g.b} Blue  ·  ${mmss(g.clock)}${g.st === 'over' ? '  ·  FINAL' : ''}`;
  }

  private drawHud(): void {
    const box = this.box;
    if (!box || !this.snap) return;
    if (!box.firstChild) {
      box.innerHTML = '<div class="pk-top"></div><div class="pk-ban" style="display:none"></div><div class="pk-pow"><i></i></div>';
      this.power = box.querySelector('.pk-pow i');
    }
    const mine = this.mySport();
    const rows: string[] = [];
    for (const s of SPORTS) {
      const g = this.snap[s];
      if (!g) continue;
      const active = g.st !== 'lobby' || (this.snap.roster?.[s]?.length ?? 0) > 0;
      if (!active && s !== mine) continue;
      const t = this.myTeam(s);
      rows.push(`<div class="pk-row${mine === s ? ' me' : ''}">${esc(this.scoreText(s))}${t ? ` <i>· you are ${TEAM_NAME[t]}</i>` : ''}</div>`);
    }
    const names = this.names();
    const near = this.people().length;
    const key = rows.join('') + near;
    if (key !== this.hudKey) {
      this.hudKey = key;
      box.querySelector('.pk-top')!.innerHTML = `<b>${names.size} in the park</b>${rows.join('')}`;
    }
    const ban = box.querySelector('.pk-ban') as HTMLElement;
    const text = this.bannerT > 0 ? this.banner : '';
    if (ban.textContent !== text) ban.textContent = text;
    ban.style.display = text ? '' : 'none';
    let zn = box.querySelector('.pk-zone') as HTMLElement | null;
    if (!zn) {
      zn = document.createElement('div');
      zn.className = 'pk-zone';
      zn.style.cssText = 'position:absolute;right:16px;bottom:96px;display:none;grid-template-columns:repeat(3,26px);gap:3px;background:#0008;padding:6px;border-radius:8px';
      zn.innerHTML = Array.from({ length: 9 }, () => '<b style="height:26px;border-radius:4px;background:#ffffff22;text-align:center;line-height:26px;font-size:12px"></b>').join('');
      box.append(zn);
    }
    const showZ = this.onMound();
    zn.style.display = showZ ? 'grid' : 'none';
    if (showZ) {
      const sel = 1 - Math.round(this.zone.px / 0.85) + (Math.round((this.zone.pz - 0.5) / 0.42) + 1) * 3;
      [...zn.children].forEach((c, i) => ((c as HTMLElement).style.background = i === sel ? '#f2d034' : '#ffffff22', (c as HTMLElement).textContent = String(i + 1)));
    }
    const pw = box.querySelector('.pk-pow') as HTMLElement;
    if (this.charge) {
      pw.style.display = 'block';
      if (this.power) this.power.style.width = `${Math.min(100, (this.charge.t / CHARGE_TIME) * 100)}%`;
    } else pw.style.display = 'none';
  }

  // ------------------------------------------------------------------ sound
  private tone(f: number, dur: number, type: OscillatorType, vol: number, slide?: number): void {
    const a = this.audio;
    if (!a || a.state !== 'running' || vol <= 0.002) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, a.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, a.currentTime + dur);
    g.gain.setValueAtTime(Math.min(0.3, vol), a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur + 0.02);
  }
  private cheer(vol: number, pts: number): void {
    const a = this.audio;
    if (!a) return;
    const notes = [523, 659, 784, 1047];
    notes.slice(0, Math.min(4, 2 + pts)).forEach((f, i) => setTimeout(() => this.tone(f, 0.22, 'triangle', Math.min(0.2, vol)), i * 90));
  }

  // ------------------------------------------------------------------ drawing
  private ensure(): NonNullable<ParkClient['meshes']> {
    const season = this.ctx.season();
    if (this.meshes && this.sceneSeason !== season) {
      this.meshes.scene = this.ctx.game.renderer.createMesh(buildPark(season));
      this.sceneSeason = season;
    }
    if (!this.meshes) {
      const r = this.ctx.game.renderer;
      this.sceneSeason = season;
      this.meshes = {
        scene: r.createMesh(buildPark(season)),
        balls: { catch: r.createMesh(ballMesh('catch')), football: r.createMesh(ballMesh('football')), baseball: r.createMesh(ballMesh('baseball')), basket: r.createMesh(ballMesh('basket')) },
        bat: r.createMesh(batMesh()),
        ringA: r.createMesh(ringMesh(hex(TEAM_COLOR.A))),
        ringB: r.createMesh(ringMesh(hex(TEAM_COLOR.B))),
        mark: r.createMesh(ringMesh(hex(0xffe14a))),
        shadow: r.createMesh(discMesh(0.22, hex(0x2c4a1f))),
        boards: new Map(),
      };
    }
    return this.meshes;
  }

  private board(s: Sport, a: number, b: number): GpuMesh {
    const m = this.ensure();
    const key = `${s}:${a}:${b}`;
    let g = m.boards.get(key);
    if (!g) {
      if (m.boards.size > 120) m.boards.clear();
      g = this.ctx.game.renderer.createMesh(scoreboardMesh(KIOSKS[s], a, b));
      m.boards.set(key, g);
    }
    return g;
  }

  private heldPos(b: Ball): { x: number; y: number; z: number } | null {
    const p = b.h === this.me ? this.ctx.walker : this.posOf(b.h);
    if (!p) return null;
    const yaw = b.h === this.me ? this.ctx.walker.yaw : b.h < 0 ? (this.bots.get(b.h)?.yaw ?? 0) : (this.sm.get(b.h)?.yaw ?? 0);
    const clock = this.srvClock + (performance.now() - this.lastSnapAtMs()) / 1000;
    return { x: p.x + Math.cos(yaw) * 0.45, y: p.y + Math.sin(yaw) * 0.45, z: b.k === 'basket' ? 0.4 + 0.5 * Math.abs(Math.cos(clock * 7)) : 1.05 };
  }
  private lastSnapAtMs(): number {
    return this.lastSnapAt < 0 ? performance.now() : this.lastSnapAt;
  }

  /** Where a ball in the air will come down (a copy of it flown ahead with the same physics). */
  private landing(b: Ball): { x: number; y: number } | null {
    if (b.h || b.z < 0.5) return null;
    const c = { ...b };
    for (let i = 0; i < 240; i++) {
      stepBall(c, 1 / 60);
      if (c.z <= 0.2 || (c.bounces ?? 0) > 0) return { x: c.x, y: c.y };
    }
    return null;
  }

  /** Draws the park where it stands in town (the town has set the camera). Returns name tags for the town to show. */
  render(): Array<{ x: number; y: number; text: string; near: number }> {
    const g = this.ctx.game;
    const R = g.renderer;
    const OX = PARK_ORIGIN.x, OY = PARK_ORIGIN.y;
    const T = mat4Translation(OX, OY, 0);
    const r = { canvas: R.canvas, draw: (mesh: unknown, mat?: Float32Array, o?: unknown) => (R as any).draw(mesh, mat ? mat4Multiply(T, mat) : T, o) } as unknown as typeof R;
    const wk = this.ctx.walker;
    const m = this.ensure();
    const id4 = mat4Translation(0, 0, 0);
    r.draw(m.scene, id4, { doubleSided: true });
    if (!this.active) return [];
    // scoreboards
    for (const s of SPORTS) {
      const gs = this.snap?.[s];
      r.draw(this.board(s, gs?.a ?? 0, gs?.b ?? 0), id4, { doubleSided: true });
    }
    const tags: Array<{ x: number; y: number; text: string; near: number }> = [];
    const lv = g.lastView;
    const cv = r.canvas;
    const tag = (x: number, y: number, z: number, text: string): void => {
      if (!lv || !cv) return;
      const pt = projectPoint(lv.view, lv.proj, [x + OX, y + OY, z], cv.clientWidth, cv.clientHeight);
      if (pt && pt.depth < 36) tags.push({ x: pt.x, y: pt.y, text, near: pt.depth });
    };
    const roster = new Map<number, Team>();
    for (const s of SPORTS) for (const [pid, t] of (this.snap?.roster?.[s] ?? []) as Array<[number, Team]>) roster.set(pid, t);
    const body = (id: number, x: number, y: number, yaw: number, pose: Pose, color: number, moving: boolean, stride: number, you: boolean): void => {
      const an = this.anim.get(id);
      let z = this.jumpZ(id);
      let pitch = 0;
      if (moving && pose !== 'sit') z += Math.abs(Math.sin(stride * 2.6)) * 0.05;
      if (an) {
        const u = an.t;
        if (an.kind === 'throw') pitch = Math.sin(Math.min(1, u / 0.35) * Math.PI) * 0.35;
        else if (an.kind === 'catch') z += Math.sin(Math.min(1, u / 0.3) * Math.PI) * 0.22;
        else if (an.kind === 'cheer') z += Math.abs(Math.sin(u * 14)) * 0.25 * Math.max(0, 1 - u);
        else if (an.kind === 'swing') pitch = Math.sin(Math.min(1, u / 0.4) * Math.PI) * 0.18;
        else if (an.kind === 'hit') pitch = 0.1;
        else if (an.kind === 'miss') pitch = 0.2 * Math.sin(Math.min(1, u / 0.4) * Math.PI);
      }
      const t = roster.get(id);
      if (t && pose !== 'sit') r.draw(t === 'A' ? m.ringA : m.ringB, mat4Translation(x, y, 0.04));
      const mat = mat4Multiply(mat4Multiply(mat4Translation(x, y, z), mat4RotationZ(yaw)), mat4RotationY(pitch));
      if (you) this.ctx.drawYou(mat, pose);
      else r.draw(this.ctx.avatarMesh(color, pose, id), mat, { spec: 0.1 });
      if (an?.kind === 'swing') {
        const sw = -1.6 + Math.min(1, an.t / 0.4) * 3.2;
        r.draw(m.bat, mat4Multiply(mat4Translation(x, y, 1.05), mat4RotationZ(yaw + sw)));
      }
    };
    for (const [id, p] of this.sm) {
      body(id, p.x, p.y, p.yaw, this.lies.has(id) ? 'lie' : p.pose, 0x808890 + (id % 7) * 0x080808, false, 0, false);
      const t = roster.get(id);
      tag(p.x, p.y, p.pose === 'sit' ? 1.6 : 2.05, p.name + (t ? ` [${TEAM_NAME[t]}]` : ''));
    }
    for (const [id, b] of this.bots) {
      body(id, b.x, b.y, b.yaw, b.lie ? 'lie' : 'stand', 0x4a8ad0, b.moving, this.t * 2.2, false);
      tag(b.x, b.y, 2.05, b.name);
    }
    body(this.me, wk.x, wk.y, wk.yaw, this.seatAt ? 'sit' : this.myDive ? 'lie' : 'stand', 0, wk.moving, wk.stride, true);
    const mt = roster.get(this.me);
    tag(wk.x, wk.y, this.seatAt ? 1.6 : 2.05, `You${mt ? ` [${TEAM_NAME[mt]}]` : ''}`);
    // balls, their shadows and where the flying ones will land
    for (const k of BALL_KINDS) {
      const b = this.balls[k];
      let x = b.x, y = b.y, z = b.z;
      if (b.h) {
        const hp = this.heldPos(b);
        if (!hp) continue;
        (x = hp.x), (y = hp.y), (z = hp.z);
      } else {
        const land = this.landing(b);
        if (land && Math.hypot(land.x - wk.x, land.y - wk.y) < 40) r.draw(m.mark, mat4Translation(land.x, land.y, 0.06));
        if (z > 0.35) r.draw(m.shadow, mat4Translation(x, y, 0.05));
      }
      const spin = k === 'football' && !b.h ? Math.atan2(b.vy, b.vx) : 0;
      r.draw(m.balls[k], mat4Multiply(mat4Translation(x, y, z), mat4RotationZ(spin)), { spec: 0.2 });
    }
    if (this.charge && this.holding()?.k !== 'basket') {
      const tg = this.aimTarget(Math.min(1, this.charge.t / CHARGE_TIME));
      r.draw(m.mark, mat4Translation(tg.x, tg.y, 0.07));
    }
    // kiosk and hoop hints
    for (const s of SPORTS) {
      const k = KIOSKS[s];
      if (Math.hypot(k.x - wk.x, k.y - wk.y) < 14) tag(k.x, k.y, 2.5, `${SPORT_NAME[s]} · E`);
    }
    void THREE;
    void DIA;
    void MOUND;
    return tags;
  }
}
