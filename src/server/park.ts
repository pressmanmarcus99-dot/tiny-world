// Riverside Park, server side: the balls and the three games. Everyone in the park shares the same four balls (a soft ball for catch, a football,
// a baseball and a basketball); this module moves them, decides who catches or picks them up, and keeps the rules and the score of football,
// baseball and basketball. The clients send only what the player did (throw here, swing, join a team); where the ball goes is decided here,
// so every player sees the same ball and the same score. Positions of the players come from the world's presence (they walk on their own).
import { BATS } from '../watch/wardrobe';
import { BALL_KINDS, FILL_OK, CROSSBAR, DIVE, GOALPOST, NEUTRAL, POST_HALF, TEAM_SIZE, dirOf, fbLegal, BALL_R, BASES, BATTER_BOX, BASKET_TIME, BASKET_WIN, COURT, DIA, FOOT, FOOT_MID, FOOT_TIME, FOOT_WIN, HOOPS, MOUND, PARK, SPAWN, SPORTS, SPORT_NAME, TEAM_NAME, THREE, isFair, launch, newBall, resting, shotTo, stepBall, type Ball, type BallKind, type Sport, type Team } from '../watch/parkGames';

export interface ParkPerson {
  id: number;
  name: string;
  x: number;
  y: number;
  yaw: number;
}
type Send = (id: number, m: Record<string, unknown>) => void;
const other = (t: Team): Team => (t === 'A' ? 'B' : 'A');
const r2 = (n: number): number => Math.round(n * 100) / 100;
const CATCH_R = 1.25;
const PICK_R = 1.05;

interface Football {
  st: 'lobby' | 'play' | 'over';
  a: number;
  b: number;
  poss: Team;
  down: number;
  fd: number;
  los: { x: number; y: number };
  clock: number;
  live: boolean;
  air: boolean;
  cool: number;
  /** pre: lining up (the centre snaps with Space), snap: the ball is on its way to the QB, live: the play, dead: between plays, kick: a punt or a field goal in the air. */
  phase: 'pre' | 'snap' | 'live' | 'dead' | 'kick';
  qb: number;
  ctr: number;
  preT: number;
  snapT: number;
  hike: boolean;
  kick: { type: 'punt' | 'fg'; team: Team; spot: number; prevX: number; t: number } | null;
}
interface Runner {
  id: number;
  last: number; // 0 = not yet at first, 1..3 = the base it holds, 4 = scored
  forced: boolean;
}
interface Baseball {
  st: 'lobby' | 'play' | 'over';
  a: number;
  b: number;
  inning: number;
  top: boolean;
  outs: number;
  balls: number;
  strikes: number;
  phase: 'wait' | 'pitch' | 'live';
  batter: number;
  pitcher: number;
  runners: Runner[];
  order: Record<Team, number>;
  swingT: number;
  swung: boolean;
  flight: 'none' | 'air';
  liveT: number;
}
interface Basket {
  st: 'lobby' | 'play' | 'over';
  a: number;
  b: number;
  clock: number;
  restrict: Team | null;
  restrictT: number;
}
const nearestHoop = (x: number, y: number): Team => (Math.hypot(x - HOOPS.A.x, y - HOOPS.A.y) < Math.hypot(x - HOOPS.B.x, y - HOOPS.B.y) ? 'A' : 'B');

export interface Bot extends ParkPerson {
  home: { x: number; y: number };
  wait: number;
  aim: number;
  /** Team bots (the ones that fill a side) have a sport and a team; Sam has neither. */
  sport?: Sport;
  team?: Team;
  /** Seconds left diving, and lying on the ground after a dive. */
  dive?: number;
  lie?: number;
  /** What the bot is doing this play (a route number, a rush ...). */
  slot?: number;
}
const ORD = ['', '1st', '2nd', '3rd', '4th'];
/** The sports whose bots are written (more are switched on as their games get bots). */
export { FILL_OK };
const JUMP_T = 0.8;

export class ParkSim {
  readonly balls: Record<BallKind, Ball> = { catch: newBall('catch'), football: newBall('football'), baseball: newBall('baseball'), basket: newBall('basket') };
  readonly members = new Set<number>();
  readonly roster: Record<Sport, Map<number, Team>> = { football: new Map(), baseball: new Map(), basket: new Map() };
  fb: Football = this.newFootball();
  bb: Baseball = this.newBaseball();
  bk: Basket = this.newBasket();
  clock = 0;
  private snapT = 0;
  private cd = new Map<string, number>();
  private idle: Record<BallKind, number> = { catch: 0, football: 0, baseball: 0, basket: 0 };
  private msgs: Record<Sport, string> = { football: '', baseball: '', basket: '' };
  private shots = new Map<number, number>();
  /** Jumps in progress (J): the height follows a parabola over JUMP_T seconds. */
  private jumps = new Map<number, { t0: number; peak: number }>();
  jumpH(id: number): number {
    const j = this.jumps.get(id);
    if (!j) return 0;
    const u = (this.clock - j.t0) / JUMP_T;
    return u < 0 || u > 1 ? 0 : j.peak * 4 * u * (1 - u);
  }
  private doJump(id: number, boost: number): void {
    if (!this.cool(`jp${id}`, JUMP_T + 0.15)) return;
    const b = Math.max(1, Math.min(1.6, Number.isFinite(boost) ? boost : 1));
    this.jumps.set(id, { t0: this.clock, peak: 0.6 * b });
    this.event('jump', id, { peak: Math.round(0.6 * b * 100) / 100 });
  }
  private freeSwing: { id: number; t: number } | null = null;
  private dives = new Map<number, { until: number; hit: boolean }>();
  /** Which sports have the bots filling the teams (the panel's switch). */
  readonly fill: Record<Sport, boolean> = { football: false, baseball: false, basket: false };
  private nextBot = -10;
  /** A test seam: when set, this team wins the coin toss. */
  coinWinner: Team | null = null;

  constructor(
    private readonly send: Send,
    private readonly who: (id: number) => ParkPerson | null,
    private readonly rng: () => number = Math.random,
    private readonly placePlayer: (id: number, x: number, y: number, yaw: number) => void = () => {},
  ) {}

  /** A person in the park: a real player (their position comes from the world) or Sam, the park regular who plays catch with you. */
  private person(id: number): ParkPerson | null {
    if (id < 0) return this.bots.find((b) => b.id === id) ?? null;
    return this.who(id);
  }
  private everyone(): number[] {
    return [...this.members, ...this.bots.map((b) => b.id)];
  }
  readonly bots: Bot[] = [
    { id: -1, name: 'Sam', x: 6, y: 4, yaw: 0, home: { x: 6, y: 4 }, wait: 0, aim: 0 },
    { id: -2, name: 'Dave', x: -2, y: 6, yaw: Math.PI, home: { x: -2, y: 6 }, wait: 0.7, aim: 0 },
  ];

  private newFootball(): Football {
    return { st: 'lobby', a: 0, b: 0, poss: 'A', down: 1, fd: FOOT_MID.x + 12, los: { ...FOOT_MID }, clock: FOOT_TIME, live: false, air: false, cool: 0, phase: 'pre', qb: 0, ctr: 0, preT: 0, snapT: 0, hike: false, kick: null };
  }
  private newBaseball(): Baseball {
    return { st: 'lobby', a: 0, b: 0, inning: 1, top: true, outs: 0, balls: 0, strikes: 0, phase: 'wait', batter: 0, pitcher: 0, runners: [], order: { A: 0, B: 0 }, swingT: 0, swung: false, flight: 'none', liveT: 0 };
  }
  private newBasket(): Basket {
    return { st: 'lobby', a: 0, b: 0, clock: BASKET_TIME, restrict: null, restrictT: 0 };
  }

  // ------------------------------------------------------------------ people
  join(id: number): void {
    this.members.add(id);
    this.snapshot(id);
  }
  /** Players who told Sam they want to play catch. He only throws to (and chases for) these. */
  readonly samWith = new Set<number>();
  /** Same for Dave, Sam's friend (separate yes/no). */
  readonly daveWith = new Set<number>();
  private withOf(bot: Bot): Set<number> {
    return bot.id === -2 ? this.daveWith : this.samWith;
  }
  leave(id: number): void {
    this.members.delete(id);
    this.samWith.delete(id);
    this.daveWith.delete(id);
    for (const b of Object.values(this.balls)) if (b.h === id) this.release(b);
    for (const s of SPORTS) if (this.roster[s].delete(id)) this.rosterChanged(s);
    if (!this.members.size) {
      for (const k of BALL_KINDS) this.put(this.balls[k], SPAWN[k].x, SPAWN[k].y);
      for (const b of this.bots) (b.x = b.home.x), (b.y = b.home.y);
    }
  }
  private say(text: string, sport?: Sport): void {
    if (sport) this.msgs[sport] = text;
    for (const id of this.members) this.send(id, { type: 'pkEv', e: 'say', text, ...(sport ? { sport } : {}) });
  }
  private event(e: string, id: number, extra: Record<string, unknown> = {}): void {
    for (const m of this.members) this.send(m, { type: 'pkEv', e, id, ...extra });
  }
  private team(id: number, sport: Sport): Team | null {
    return this.roster[sport].get(id) ?? null;
  }
  private sportOf(b: Ball): Sport | null {
    return b.k === 'catch' ? null : b.k === 'basket' ? 'basket' : b.k;
  }
  private teamOf(id: number, b: Ball): Team | null {
    const s = this.sportOf(b);
    return s ? this.team(id, s) : null;
  }
  private inPlay(s: Sport): boolean {
    return this.stage(s) === 'play';
  }
  private heldBy(id: number): Ball | null {
    for (const b of Object.values(this.balls)) if (b.h === id) return b;
    return null;
  }
  private release(b: Ball): void {
    const p = this.person(b.h);
    b.h = 0;
    if (p) {
      b.x = p.x + Math.cos(p.yaw) * 0.4;
      b.y = p.y + Math.sin(p.yaw) * 0.4;
      b.z = 0.9;
    }
    b.vx = b.vy = b.vz = 0;
  }
  private put(b: Ball, x: number, y: number): void {
    b.h = 0;
    b.x = x;
    b.y = y;
    b.z = BALL_R[b.k];
    b.vx = b.vy = b.vz = 0;
    b.bounces = 0;
    b.by = 0;
  }
  private take(id: number, b: Ball): void {
    b.h = id;
    b.vx = b.vy = b.vz = 0;
    b.bounces = 0;
    this.idle[b.k] = 0;
  }

  // ------------------------------------------------------------------ messages from players
  msg(id: number, m: Record<string, unknown>): void {
    if (!this.members.has(id)) return;
    const p = this.person(id);
    if (!p) return;
    const sport = SPORTS.includes(m.sport as Sport) ? (m.sport as Sport) : null;
    switch (m.a) {
      case 'team': {
        if (!sport || (m.team !== 'A' && m.team !== 'B')) return;
        if (this.stage(sport) === 'play' && !this.roster[sport].has(id)) return void this.send(id, { type: 'pkEv', e: 'say', text: `A ${SPORT_NAME[sport]} game is under way. Wait for it to finish.` });
        for (const s of SPORTS) if (s !== sport && this.roster[s].delete(id)) this.rosterChanged(s);
        this.roster[sport].set(id, m.team);
        if (!this.roles[sport].has(id)) {
          const defaultRole: Record<Sport, string> = { football: 'QB', baseball: 'First Base', basket: 'Point Guard' };
          this.roles[sport].set(id, defaultRole[sport]);
        }
        this.placeInRole(id, sport);
        this.rosterChanged(sport);
        break;
      }
      case 'leave':
        if (sport && this.roster[sport].delete(id)) this.rosterChanged(sport);
        break;
      case 'start':
        if (sport) this.start(id, sport);
        break;
      case 'sam': {
        const dave = m.who === 'dave';
        const set = dave ? this.daveWith : this.samWith;
        const nm = dave ? 'Dave' : 'Sam';
        if (m.play) {
          set.add(id);
          this.send(id, { type: 'pkEv', e: 'say', text: `${nm}: ${dave ? 'Yeah, throw it here!' : "Sure, let's play catch!"}` });
        } else {
          set.delete(id);
          this.send(id, { type: 'pkEv', e: 'say', text: `${nm}: No problem. I'll be around.` });
        }
        break;
      }
      case 'fill':
        // the panel's "bots fill the teams" switch (only between games)
        if (sport && FILL_OK[sport] && this.stage(sport) !== 'play') {
          this.fill[sport] = !!m.on;
          this.say(`${SPORT_NAME[sport]}: ${this.fill[sport] ? `bots will fill the teams (${TEAM_SIZE[sport]} a side)` : 'bots will not fill the teams'}.`, sport);
        }
        break;
      case 'reset':
        if (sport && this.roster[sport].has(id)) this.resetGame(sport);
        break;
      case 'act':
        this.act(id, p, m);
        break;
    }
  }
  stage(s: Sport): 'lobby' | 'play' | 'over' {
    return s === 'football' ? this.fb.st : s === 'baseball' ? this.bb.st : this.bk.st;
  }
  private rosterChanged(s: Sport): void {
    const n = (t: Team): number => [...this.roster[s]].filter(([id, x]) => x === t && id > 0).length;
    const nb = (t: Team): number => [...this.roster[s].values()].filter((x) => x === t).length;
    if (this.stage(s) === 'play' && (nb('A') === 0 || nb('B') === 0 || (n('A') === 0 && n('B') === 0))) {
      this.say(`${SPORT_NAME[s]}: a team has no players left. Game over.`, s);
      this.setStage(s, 'over');
    }
    if (s === 'baseball' && this.bb.st === 'play') this.bbRoles();
  }
  private setStage(s: Sport, st: 'lobby' | 'play' | 'over'): void {
    if (s === 'football') this.fb.st = st;
    else if (s === 'baseball') this.bb.st = st;
    else this.bk.st = st;
  }
  private ballOf(s: Sport): Ball {
    return this.balls[s];
  }
  /** Take the bots that were filling a game's teams back out of the park. */
  private clearTeamBots(s: Sport): void {
    for (const b of [...this.bots]) {
      if (b.sport !== s) continue;
      const h = this.heldBy(b.id);
      if (h) this.release(h);
      this.roster[s].delete(b.id);
      this.bots.splice(this.bots.indexOf(b), 1);
    }
  }
  /** Bots fill every team up to its size (when the panel's switch is on). */
  private fillTeams(s: Sport): void {
    if (!this.fill[s]) return;
    for (const t of ['A', 'B'] as Team[]) {
      let have = [...this.roster[s].values()].filter((x) => x === t).length;
      while (have < TEAM_SIZE[s]) {
        const id = this.nextBot--;
        const n = ++have;
        const sp = SPAWN[s === 'football' ? 'football' : s === 'baseball' ? 'baseball' : 'basket'];
        this.bots.push({ id, name: `${TEAM_NAME[t]} bot ${n}`, x: sp.x, y: sp.y, yaw: 0, home: { x: sp.x, y: sp.y }, wait: 0, aim: 0, sport: s, team: t });
        this.roster[s].set(id, t);
      }
    }
  }
  private resetGame(s: Sport): void {
    this.clearTeamBots(s);
    if (s === 'football') this.fb = this.newFootball();
    else if (s === 'baseball') this.bb = this.newBaseball();
    else this.bk = this.newBasket();
    const b = this.ballOf(s);
    this.put(b, SPAWN[b.k].x, SPAWN[b.k].y);
    this.say(`${SPORT_NAME[s]}: ready for a new game. Pick teams and start.`, s);
  }
  private start(id: number, s: Sport): void {
    if (this.stage(s) === 'play') return;
    const teams = [...this.roster[s].values()];
    if (!this.roster[s].has(id)) return void this.send(id, { type: 'pkEv', e: 'say', text: 'Join a team first.' });
    if (!this.fill[s] && (!teams.includes('A') || !teams.includes('B'))) return void this.send(id, { type: 'pkEv', e: 'say', text: 'Both teams need at least one player (or switch on the bots).' });
    this.resetGame(s);
    this.fillTeams(s);
    this.setStage(s, 'play');
    if (s === 'football') {
      this.fbCoin();
      this.fbSetup();
    } else if (s === 'baseball') {
      this.bbNextBatter();
      this.positionRoster('baseball');
      this.say(`Baseball: ${DIA.innings} innings. Red bats first.`, s);
    } else {
      this.positionRoster('basket');
      this.put(this.balls.basket, COURT.x0 + (COURT.x1 - COURT.x0) / 2, 32);
      this.bk.restrict = 'A';
      this.bk.restrictT = 12;
      this.say(`Basketball: first to ${BASKET_WIN} or the best score in ${Math.round(BASKET_TIME / 60)} minutes. Red takes the ball.`, s);
    }
  }

  // ------------------------------------------------------------------ what a player does
  private cool(key: string, t: number): boolean {
    if ((this.cd.get(key) ?? 0) > this.clock) return false;
    this.cd.set(key, this.clock + t);
    return true;
  }
  private gauss(sd: number): number {
    return (this.rng() + this.rng() + this.rng() - 1.5) * 1.6 * sd;
  }
  private act(id: number, p: ParkPerson, m: Record<string, unknown>): void {
    const mine = this.heldBy(id);
    const power = Math.max(0, Math.min(1, Number(m.power) || 0));
    let tx = Number(m.tx), ty = Number(m.ty);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) (tx = p.x + Math.cos(p.yaw) * (6 + 28 * power)), (ty = p.y + Math.sin(p.yaw) * (6 + 28 * power));
    const d0 = Math.hypot(tx - p.x, ty - p.y);
    if (d0 > 48) (tx = p.x + ((tx - p.x) / d0) * 48), (ty = p.y + ((ty - p.y) / d0) * 48);
    tx = Math.max(PARK.x0 + 1, Math.min(PARK.x1 - 1, tx));
    ty = Math.max(PARK.y0 + 1, Math.min(PARK.y1 - 1, ty));
    if (m.mode === 'jump') return void this.doJump(id, Number(m.boost));
    if (m.mode === 'dive') return void this.doDive(id);
    if (m.mode === 'swat') return void this.doSwat(id, p);
    if (m.mode === 'fg' || m.mode === 'punt') return void this.fbKick(id, m.mode);
    if (m.mode === 'snap') return void this.fbSnapKey(id);
    if (!mine) {
      if (m.mode === 'swing') return void this.swing(id, p, m.side === 'pull' ? 1 : m.side === 'oppo' ? -1 : 0, Number(m.bat));
      return void this.steal(id, p);
    }
    if (!this.cool(`t${id}`, 0.35)) return;
    const b = mine;
    const t0 = this.team(id, 'baseball');
    const hand = { x: p.x + Math.cos(p.yaw) * 0.35, y: p.y + Math.sin(p.yaw) * 0.35, z: 1.45 };
    const dist = Math.hypot(tx - hand.x, ty - hand.y);
    if (b.k === 'baseball' && this.bb.st === 'play' && this.bb.phase === 'wait' && t0 === (this.bb.top ? 'B' : 'A') && Math.hypot(p.x - MOUND.x, p.y - MOUND.y) < 3.2) return void this.pitch(id, b, hand, power, Number(m.px), Number(m.pz));
    b.h = 0;
    b.x = hand.x;
    b.y = hand.y;
    b.z = hand.z;
    b.by = id;
    b.at = this.clock;
    b.bounces = 0;
    if (b.k === 'basket' && m.mode === 'shoot') {
      const team = this.team(id, 'basket');
      const hoop = HOOPS[this.bk.st === 'play' && team ? team : nearestHoop(p.x, p.y)];
      const sd = Math.hypot(hoop.x - hand.x, hoop.y - hand.y);
      // a jump shot is released higher and a bit truer, and only a jumping defender can get a hand on it
      const jh = this.jumpH(id);
      const up = jh > 0.12;
      const rz = 2.1 + (up ? jh : 0);
      const s = shotTo({ x: hand.x, y: hand.y, z: rz }, { x: hoop.x, y: hoop.y });
      b.z = rz;
      const err = (0.035 + 0.013 * sd + 0.14 * Math.abs(power - 0.55)) * (up ? 0.8 : 1);
      if (up) this.event('jumpshot', id);
      b.vx = s.vx + this.gauss(err) / s.t;
      b.vy = s.vy + this.gauss(err) / s.t;
      b.vz = s.vz;
      this.shots.set(id, sd);
      this.event('throw', id, { k: b.k, shot: 1 });
      return;
    }
    const speed = b.k === 'football' ? 17 : b.k === 'baseball' ? 24 : b.k === 'basket' ? 13 : 15;
    const t = Math.max(0.35, Math.min(2.8, dist / speed));
    const err = (b.k === 'baseball' ? 0.18 : 0.12) + 0.01 * dist;
    const v = launch(hand, { x: tx + this.gauss(err), y: ty + this.gauss(err), z: 1.35 }, t);
    b.vx = v.vx;
    b.vy = v.vy;
    b.vz = v.vz;
    if (b.k === 'football' && this.fb.st === 'play' && this.fb.live) this.fb.air = true;
    this.event('throw', id, { k: b.k });
  }

  private steal(id: number, p: ParkPerson): void {
    if (!this.cool(`s${id}`, 1.1)) return;
    for (const b of Object.values(this.balls)) {
      if (!b.h || b.h === id || b.k !== 'basket') continue;
      const h = this.person(b.h);
      if (!h || Math.hypot(h.x - p.x, h.y - p.y) > 1.15) continue;
      if (this.inPlay('basket') && (this.teamOf(id, b) === null || this.teamOf(id, b) === this.teamOf(b.h, b))) continue;
      if ((this.cd.get(`g${b.h}`) ?? 0) > this.clock) continue;
      if (this.rng() < 0.6) {
        this.take(id, b);
        this.cd.set(`g${id}`, this.clock + 0.9);
        this.event('steal', id, { from: h.id });
        this.say(`${p.name} steals the ball from ${h.name}!`, 'basket');
      } else this.event('miss', id);
      return;
    }
    this.event('miss', id);
  }

  /** Whoever stands on the mound on the fielding team can pitch. px: -1..1 across the plate (left..right), pz: 0..1 low..high. Harder throws are faster but wilder. */
  private pitch(id: number, b: Ball, hand: { x: number; y: number; z: number }, power: number, px = 0, pz = 0.5): void {
    const bb = this.bb;
    bb.pitcher = id;
    const zx = Number.isFinite(px) ? Math.max(-1.4, Math.min(1.4, px)) : 0;
    const zz = Number.isFinite(pz) ? Math.max(-0.3, Math.min(1.3, pz)) : 0.5;
    b.h = 0;
    b.x = hand.x;
    b.y = hand.y;
    b.z = 1.5;
    b.by = id;
    b.at = this.clock;
    b.bounces = 0;
    const wild = 0.12 + 0.32 * power * power;
    const aim = { x: DIA.hx + zx * 0.6 + this.gauss(wild), y: DIA.hy + 0.3, z: 0.3 + zz * 1.1 + this.gauss(wild * 0.9) };
    const v = launch(b, aim, 0.95 - power * 0.35);
    b.vx = v.vx;
    b.vy = v.vy;
    b.vz = v.vz;
    bb.phase = 'pitch';
    bb.swung = false;
    this.event('throw', id, { k: 'baseball', pitch: 1 });
  }
  private swing(id: number, p: ParkPerson, side = 0, bat = 0): void {
    this.swingSide = side;
    this.swingBat = Number.isFinite(bat) ? Math.max(0, Math.min(BATS.length - 1, Math.floor(bat))) : 0;
    this.swingAt = this.clock;
    const bb = this.bb;
    if (bb.st !== 'play') {
      // free batting: anyone at the plate may swing at a ball that comes by
      if (Math.hypot(p.x - BATTER_BOX.x, p.y - BATTER_BOX.y) > 2.6 || !this.cool(`w${id}`, 0.7)) return;
      this.freeSwing = { id, t: 0.55 };
      this.event('swing', id);
      return;
    }
    if (bb.batter !== id || !this.cool(`w${id}`, 0.6)) return;
    bb.swingT = 0.55;
    this.event('swing', id);
  }

  // ------------------------------------------------------------------ the clock
  tick(dt: number): void {
    if (!this.members.size) return;
    // A delayed server frame must never fast-forward the match or teleport the bots.
    dt = Math.max(0, Math.min(dt, 0.1));
    this.clock += dt;
    const bb = this.bb;
    if (bb.swingT > 0) bb.swingT -= dt;
    if (this.freeSwing && (this.freeSwing.t -= dt) <= 0) this.freeSwing = null;
    if (this.fb.cool > 0) this.fb.cool -= dt;
    if (this.bk.restrictT > 0 && (this.bk.restrictT -= dt) <= 0) this.bk.restrict = null;
    for (const b of this.bots) {
      if ((b.dive ?? 0) > 0) {
        if ((b.dive = (b.dive ?? 0) - dt) <= 0) b.lie = DIVE.prone;
      } else if ((b.lie ?? 0) > 0) b.lie = (b.lie ?? 0) - dt;
    }
    this.botsTick(dt);
    this.fbBots(dt);
    this.bbBots(dt);
    this.bkBots(dt);
    for (const b of Object.values(this.balls)) this.stepOne(b, dt);
    const fs = this.freeSwing;
    const bl = this.balls.baseball;
    if (fs && this.bb.st !== 'play' && !bl.h && Math.abs(bl.x - DIA.hx) < 1.2 && Math.abs(bl.y - (DIA.hy + 0.3)) < 1.4 && bl.z > 0.2 && bl.z < 2 && bl.vy < 0) {
      this.freeSwing = null;
      this.bat(fs.id, bl);
      this.event('hit', fs.id, { k: 'baseball' });
    }
    if (this.fb.st === 'play') this.footballTick(dt);
    if (this.bb.st === 'play') this.baseballTick(dt);
    if (this.bk.st === 'play') {
      this.bk.clock -= dt;
      if (this.bk.clock <= 0 || this.bk.a >= BASKET_WIN || this.bk.b >= BASKET_WIN) this.finish('basket', this.bk.a, this.bk.b);
    }
    this.snapT += dt;
    if (this.snapT >= 0.066) {
      this.snapT = 0;
      for (const id of this.members) this.snapshot(id);
    }
  }
  private finish(s: Sport, a: number, b: number): void {
    this.setStage(s, 'over');
    this.clearTeamBots(s);
    this.say(`${SPORT_NAME[s]} final: Red ${a}, Blue ${b}. ${a === b ? 'A tie.' : `${a > b ? 'Red' : 'Blue'} wins!`}`, s);
    this.event('end', 0, { sport: s, a, b });
  }

  private stepOne(b: Ball, dt: number): void {
    if (b.h) {
      const p = this.person(b.h);
      if (!p || (b.h > 0 && !this.members.has(b.h))) return void this.release(b);
      b.x = p.x + Math.cos(p.yaw) * 0.45;
      b.y = p.y + Math.sin(p.yaw) * 0.45;
      b.z = b.k === 'basket' ? 0.4 + 0.5 * Math.abs(Math.cos(this.clock * 7)) : 1.05;
      return;
    }
    const ev = stepBall(b, dt);
    if (b.k === 'basket') this.blockCheck(b);
    if (ev.swish) this.swish(b, ev.swish);
    if (this.catchChecks(b)) return;
    if (resting(b)) this.idle[b.k] += dt;
    else this.idle[b.k] = 0;
    const s = this.sportOf(b);
    if (this.idle[b.k] > 120 && !(s && this.inPlay(s))) {
      this.put(b, SPAWN[b.k].x, SPAWN[b.k].y);
      this.idle[b.k] = 0;
    }
  }

  /** A defender who jumps next to the shooter can swat the shot away. */
  private blockCheck(b: Ball): void {
    if (b.h || !b.by || this.clock - b.at > 0.8 || b.vz === undefined) return;
    const by = this.person(b.by);
    if (!by) return;
    const st = this.team(b.by, 'basket');
    for (const id of this.everyone()) {
      if (id === b.by) continue;
      if (this.bk.st === 'play' && (this.team(id, 'basket') === null || this.team(id, 'basket') === st)) continue;
      const jh = this.jumpH(id);
      if (jh < 0.22) continue;
      const p = this.person(id);
      if (!p || Math.hypot(p.x - b.x, p.y - b.y) > 1.25 || b.z > 2.35 + jh || b.z < 1.3) continue;
      const away = Math.atan2(b.y - p.y, b.x - p.x) + (this.rng() - 0.5);
      b.vx = Math.cos(away) * 5;
      b.vy = Math.sin(away) * 5;
      b.vz = -1;
      const from = b.by;
      b.by = id;
      b.at = this.clock - 1;
      this.say(`${p.name} blocks ${by.name}'s shot!`, 'basket');
      this.event('block', id, { from });
      return;
    }
  }

  /** Does anyone catch or pick up this loose ball? Returns true if somebody now holds it. */
  private catchChecks(b: Ball): boolean {
    const air = b.z > 0.45;
    let best: ParkPerson | null = null;
    let bd = 1e9;
    for (const id of this.everyone()) {
      if (this.heldBy(id)) continue;
      const p = this.person(id);
      if (!p) continue;
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      if (d > (air ? (this.dives.has(id) ? CATCH_R * 1.7 : CATCH_R) : PICK_R) || d >= bd) continue;
      if (air && (b.z < 0.25 || b.z > 2.35)) continue;
      if (b.by === id && this.clock - b.at < 0.55) continue;
      if (!this.allowed(id, b)) continue;
      best = p;
      bd = d;
    }
    if (!best) return false;
    this.take(best.id, b);
    this.onCatch(best.id, b, air);
    return true;
  }
  /** Who may take this ball right now (the rules of a game that is under way). */
  private allowed(id: number, b: Ball): boolean {
    const s = this.sportOf(b);
    if (!s || !this.inPlay(s)) return true;
    const t = this.team(id, s);
    if (t === null) return false; // spectators keep out of a game
    if (b.k === 'football') {
      const f = this.fb;
      if (f.phase === 'snap') return id === f.qb;
      if (f.phase === 'kick') return f.kick?.type === 'punt' && t !== f.kick.team;
      return f.phase === 'live';
    }
    if (b.k === 'basket') return !(this.bk.restrict && t !== this.bk.restrict);
    // baseball: only the fielding team handles the ball, and only once it is in play (the pitcher takes it at the mound)
    const fielding = this.bb.top ? 'B' : 'A';
    if (t !== fielding) return false;
    if (this.bb.phase === 'pitch') return false;
    if (this.bb.phase === 'wait') {
      const pp = this.person(id);
      return !!pp && Math.hypot(pp.x - MOUND.x, pp.y - MOUND.y) < 4;
    }
    return true;
  }
  private onCatch(id: number, b: Ball, caught: boolean): void {
    const p = this.person(id)!;
    this.event(caught ? 'catch' : 'pick', id, { k: b.k });
    const s = this.sportOf(b);
    if (!s || !this.inPlay(s)) return;
    const t = this.team(id, s)!;
    if (b.k === 'football') {
      const f = this.fb;
      if (f.phase === 'snap') {
        f.phase = 'live';
        f.live = true;
        f.air = false;
        return;
      }
      if (f.phase === 'kick') return void this.fbPuntCaught(id, t, b);
      f.live = true;
      f.air = false;
      if (t !== f.poss) {
        // a pass caught by the defence, or a loose ball they fall on: it is their ball
        f.poss = t;
        f.down = 1;
        f.los = { x: r2(b.x), y: r2(b.y) };
        f.fd = b.x + dirOf(t) * 12;
        this.say(`${caught ? 'Intercepted' : 'Fumble recovered'} by ${p.name}! ${TEAM_NAME[t]} takes over.`, s);
      }
    } else if (b.k === 'basket') this.bk.restrict = null;
    else if (b.k === 'baseball') this.bbCaught(id, b, caught);
  }

  private swish(b: Ball, hoop: Team): void {
    const by = b.by;
    const sd = this.shots.get(by) ?? 5;
    const who = this.person(by);
    if (this.bk.st === 'play' && this.team(by, 'basket')) {
      const pts = sd > THREE ? 3 : 2;
      if (hoop === 'A') this.bk.a += pts;
      else this.bk.b += pts;
      this.say(`${who?.name ?? 'Someone'} scores ${pts} for ${TEAM_NAME[hoop]}! Red ${this.bk.a}, Blue ${this.bk.b}.`, 'basket');
      this.event('score', by, { sport: 'basket', team: hoop, pts });
      this.put(b, COURT.x0 + (COURT.x1 - COURT.x0) / 2, 32);
      this.bk.restrict = other(hoop);
      this.bk.restrictT = 10;
    } else {
      this.event('score', by, { sport: 'basket', casual: 1 });
      this.say(`${who?.name ?? 'Someone'} sinks it!`);
    }
  }

  // ------------------------------------------------------------------ football
  /** The players of a team in order: people first (lowest id first), then bots. The first is the QB, the second the centre who snaps. */
  private fbIds(t: Team): number[] {
    const ids = [...this.roster.football].filter(([, x]) => x === t).map(([id]) => id);
    return ids.sort((a, b) => (a < 0 ? 1 : 0) - (b < 0 ? 1 : 0) || Math.abs(a) - Math.abs(b));
  }
  private nameOf(id: number): string {
    return this.person(id)?.name ?? 'Someone';
  }
  /** Spot the ball and line up for the next down. */
  private fbSetup(): void {
    const f = this.fb;
    const d = dirOf(f.poss);
    f.phase = 'pre';
    f.live = false;
    f.air = false;
    f.preT = 0;
    f.snapT = 0;
    f.hike = false;
    f.kick = null;
    f.los.y = Math.max(FOOT.y0 + 5, Math.min(FOOT.y1 - 5, f.los.y));
    const o = this.fbIds(f.poss);
    f.qb = o[0] ?? 0;
    f.ctr = o[1] ?? o[0] ?? 0;
    this.put(this.balls.football, f.los.x, f.los.y);
    const togo = Math.max(1, Math.round(d * (f.fd - f.los.x)));
    const who = f.qb === f.ctr ? `${this.nameOf(f.qb)} snaps (Space) and plays QB.` : `${this.nameOf(f.ctr)} snaps to ${this.nameOf(f.qb)}.`;
    this.say(`${TEAM_NAME[f.poss]} ball, ${ORD[Math.min(4, f.down)]} and ${togo}. ${who}${f.down === 4 ? ' 4th down: K field goal, J punt.' : ''}`, 'football');
  }
  private fbCoin(): void {
    const f = this.fb;
    const heads = this.coinWinner ? this.coinWinner === 'A' : this.rng() < 0.5;
    const winner: Team = heads ? 'A' : 'B';
    f.poss = winner;
    f.los = { x: winner === 'A' ? -46 : -32, y: FOOT_MID.y };
    f.fd = f.los.x + dirOf(winner) * 12;
    this.event('coin', 0, { result: heads ? 'heads' : 'tails', winner });
    this.say(`Coin flip: ${heads ? 'heads' : 'tails'}. ${TEAM_NAME[winner]} wins the toss and takes the ball.`, 'football');
  }

  /** Space before the snap: the centre snaps; the QB calls for the ball when a bot is the centre. */
  private fbSnapKey(id: number): void {
    const f = this.fb;
    if (f.phase !== 'pre' || this.team(id, 'football') !== f.poss) return;
    if (id === f.qb && id !== f.ctr) {
      if (f.ctr < 0) f.hike = true;
      else this.send(id, { type: 'pkEv', e: 'say', text: 'Your centre has to snap it: wait for the hike.' });
      return;
    }
    if (id !== f.ctr) return;
    const p = this.person(id);
    const ball = this.balls.football;
    if (!p || Math.hypot(p.x - ball.x, p.y - ball.y) > 2.8) return void this.send(id, { type: 'pkEv', e: 'say', text: 'Stand over the ball to snap it.' });
    this.fbDoSnap();
  }
  private fbDoSnap(): void {
    const f = this.fb;
    const ball = this.balls.football;
    const c = this.person(f.ctr);
    const q = this.person(f.qb);
    if (!c || !q) return;
    f.phase = 'snap';
    f.snapT = 0;
    f.preT = 0;
    this.event('snap', f.ctr);
    if (f.ctr === f.qb) {
      this.take(f.qb, ball);
      f.phase = 'live';
      f.live = true;
      return;
    }
    ball.h = 0;
    ball.x = c.x;
    ball.y = c.y;
    ball.z = 0.7;
    ball.by = f.ctr;
    ball.at = this.clock;
    ball.bounces = 0;
    const dd = Math.hypot(q.x - c.x, q.y - c.y);
    const v = launch(ball, { x: q.x, y: q.y, z: 1.15 }, Math.max(0.35, Math.min(0.9, dd / 9)));
    ball.vx = v.vx;
    ball.vy = v.vy;
    ball.vz = v.vz;
  }

  /** The kick on 4th down: K is a field goal try, J a punt. */
  private fbKick(id: number, type: 'punt' | 'fg'): void {
    const f = this.fb;
    if (f.phase !== 'pre' || id !== f.qb || f.down < 4 || this.team(id, 'football') !== f.poss) return;
    const d = dirOf(f.poss);
    const spot = f.los.x - d * 7;
    const ball = this.balls.football;
    this.put(ball, spot, f.los.y);
    ball.z = 0.35;
    ball.by = id;
    ball.at = this.clock;
    let aim: { x: number; y: number; z: number };
    let t: number;
    if (type === 'fg') {
      const post = GOALPOST[f.poss];
      const dist = Math.abs(post.x - spot);
      const err = 0.3 + 0.05 * dist;
      aim = { x: post.x, y: post.y + this.gauss(err), z: 5 + this.gauss(0.5) - Math.max(0, dist - 48) * 0.45 };
      t = Math.max(0.9, Math.min(3, dist / 17));
      this.say(`${this.nameOf(id)} lines up a ${Math.round(dist * 1.09)}-yard field goal...`, 'football');
    } else {
      aim = { x: spot + d * (28 + this.gauss(5)), y: f.los.y + this.gauss(3), z: 0.3 };
      t = 1.9;
      this.say(`${this.nameOf(id)} punts!`, 'football');
    }
    const v = launch(ball, aim, t);
    ball.vx = v.vx;
    ball.vy = v.vy;
    ball.vz = v.vz;
    f.phase = 'kick';
    f.kick = { type, team: f.poss, spot, prevX: spot, t: 0 };
    this.event('throw', id, { k: 'football', kick: 1 });
  }

  private doDive(id: number): void {
    if (!this.inPlay('football') || this.team(id, 'football') === null || !this.cool(`dv${id}`, DIVE.cool)) return;
    this.dives.set(id, { until: this.clock + DIVE.time + 0.1, hit: false });
    const b = this.bots.find((x) => x.id === id);
    if (b) (b.dive = DIVE.time), (b.lie = 0);
    this.event('dive', id);
  }
  /** Z on defence: knock a pass down, or smack the ball out of a runner's hands. */
  private doSwat(id: number, p: ParkPerson): void {
    const f = this.fb;
    const t = this.team(id, 'football');
    if (!this.inPlay('football') || t === null || t === f.poss || f.phase !== 'live' || !this.cool(`sw${id}`, 1.2)) return;
    const ball = this.balls.football;
    this.event('swat', id);
    if (ball.h) {
      const h = this.person(ball.h);
      if (!h || Math.hypot(h.x - p.x, h.y - p.y) > 1.45) return;
      if (this.rng() < 0.4) {
        const was = ball.h;
        this.release(ball);
        ball.vx = (this.rng() - 0.5) * 5;
        ball.vy = (this.rng() - 0.5) * 5;
        ball.vz = 2.2;
        ball.by = was;
        ball.at = this.clock;
        this.say(`${p.name} smacks the ball out of ${h.name}'s hands! Loose ball!`, 'football');
        this.event('fumble', id, { from: was });
      }
      return;
    }
    if (f.air && ball.z > 0.7 && ball.z < 3.4 && Math.hypot(ball.x - p.x, ball.y - p.y) < 2.7 && this.rng() < 0.75) {
      ball.vx = (this.rng() - 0.5) * 6;
      ball.vy = (this.rng() - 0.5) * 6;
      ball.vz = Math.max(ball.vz * 0.2, 1.2);
      ball.by = id;
      ball.at = this.clock;
      this.say(`${p.name} knocks the pass down!`, 'football');
    }
  }

  private footballTick(dt: number): void {
    const f = this.fb;
    const ball = this.balls.football;
    f.clock -= dt;
    if (f.clock <= 0 || f.a >= FOOT_WIN || f.b >= FOOT_WIN) return void this.finish('football', f.a, f.b);
    for (const [id, dv] of this.dives) if (dv.until < this.clock) this.dives.delete(id);
    if (f.phase === 'dead') {
      if (f.cool <= 0) this.fbSetup();
      return;
    }
    if (f.phase === 'pre') return void this.fbPre(dt);
    if (f.phase === 'snap') {
      f.snapT += dt;
      if (!ball.h && f.snapT > 2.4) (f.phase = 'live'), (f.live = true);
      return;
    }
    if (f.phase === 'kick') return void this.fbKickTick(dt);
    // a live play
    if (ball.h) {
      const holder = this.person(ball.h);
      const t = this.team(ball.h, 'football');
      if (!t || !holder) return;
      if ((t === 'A' && holder.x > FOOT.goalRed) || (t === 'B' && holder.x < FOOT.goalBlue)) return void this.touchdown(ball.h, t);
      if (holder.y < FOOT.y0 || holder.y > FOOT.y1 || holder.x < FOOT.x0 || holder.x > FOOT.x1) return void this.endDown(ball, holder, 'steps out of bounds');
      for (const [id, ot] of this.roster.football) {
        if (ot === t) continue;
        const o = this.person(id);
        if (!o) continue;
        const reach = this.dives.has(id) ? 1.25 : 0.95;
        if (Math.hypot(o.x - holder.x, o.y - holder.y) < reach) return void this.endDown(ball, holder, this.dives.has(id) ? `is brought down by ${o.name}'s dive` : `is tagged by ${o.name}`);
      }
    } else if (f.air && (ball.bounces > 0 || resting(ball))) {
      f.air = false;
      this.say('Incomplete pass.', 'football');
      return void this.endDown(ball, { id: 0, name: '', x: f.los.x, y: f.los.y }, null);
    }
    // diving at a player who does not have the ball is pass interference, whatever the play
    for (const [id, dv] of this.dives) {
      if (dv.hit || this.team(id, 'football') === f.poss) continue;
      const p = this.person(id);
      if (!p) continue;
      for (const [oid, ot] of this.roster.football) {
        if (ot !== f.poss || oid === ball.h) continue;
        const o = this.person(oid);
        if (!o || Math.hypot(o.x - p.x, o.y - p.y) > 1.05) continue;
        dv.hit = true;
        return void this.fbPenalty(`Pass interference on ${p.name}! Automatic first down.`, o.x);
      }
    }
  }

  /** Before the snap: keep everybody onside, run the play clock, and let the bots line up and hike. */
  private fbPre(dt: number): void {
    const f = this.fb;
    f.preT += dt;
    const ids = this.fbIds(f.poss);
    if (!ids.includes(f.qb) || !ids.includes(f.ctr)) {
      f.qb = ids[0] ?? 0;
      f.ctr = ids[1] ?? ids[0] ?? 0;
    }
    for (const [id, t] of this.roster.football) {
      const p = this.person(id);
      if (!p) continue;
      const ok = fbLegal(f.poss, f.los.x, t === f.poss, p.x, p.y);
      if (Math.abs(ok.x - p.x) < 0.05) continue;
      const bot = this.bots.find((b) => b.id === id);
      if (bot) (bot.x = ok.x), (bot.y = ok.y);
      else if (this.cool(`pl${id}`, 0.25)) this.send(id, { type: 'pkEv', e: 'place', id, x: r2(ok.x), y: r2(ok.y) });
    }
    if (f.preT > 25) {
      f.los.x -= dirOf(f.poss) * 3;
      f.fd -= dirOf(f.poss) * 3;
      f.preT = 0;
      this.put(this.balls.football, f.los.x, f.los.y);
      this.say('Delay of game: five yards back.', 'football');
    }
    if (f.hike && !this.bots.find((b) => b.id === f.ctr && (b.lie ?? 0) > 0)) {
      const c = this.person(f.ctr);
      const ball = this.balls.football;
      if (c && Math.hypot(c.x - ball.x, c.y - ball.y) < 1.6) this.fbDoSnap();
    }
  }

  private fbKickTick(dt: number): void {
    const f = this.fb;
    const k = f.kick;
    const ball = this.balls.football;
    if (!k) return void this.fbSetupAfter(null);
    k.t += dt;
    if (k.type === 'fg') {
      const post = GOALPOST[k.team];
      const crossed = (k.prevX - post.x) * (ball.x - post.x) <= 0 && k.prevX !== ball.x;
      if (crossed) {
        const good = ball.z > CROSSBAR + 0.1 && Math.abs(ball.y - post.y) < POST_HALF;
        return void this.fbFieldGoal(k.team, good, k.spot);
      }
      k.prevX = ball.x;
      if (ball.bounces > 0 || resting(ball) || k.t > 6) this.fbFieldGoal(k.team, false, k.spot);
      return;
    }
    // a punt: the receiving team catches it (see onCatch), otherwise it is downed where it stops
    const rx = ball.x, ry = ball.y;
    const out = ry < FOOT.y0 || ry > FOOT.y1 || rx < FOOT.x0 || rx > FOOT.x1;
    if (out || (resting(ball) && ball.bounces > 0) || k.t > 8) {
      const r = other(k.team);
      const d = dirOf(r);
      const deep = rx < FOOT.x0 || rx > FOOT.x1 || (k.team === 'A' ? rx > FOOT.goalRed : rx < FOOT.goalBlue);
      f.poss = r;
      f.down = 1;
      f.los = { x: Math.max(FOOT.x0 + 2, Math.min(FOOT.x1 - 2, rx)), y: Math.max(FOOT.y0 + 1, Math.min(FOOT.y1 - 1, ry)) };
      if (deep) f.los = { x: k.team === 'A' ? FOOT.goalRed - 16 : FOOT.goalBlue + 16, y: FOOT_MID.y };
      f.fd = f.los.x + d * 12;
      this.say(deep ? `Touchback. ${TEAM_NAME[r]} ball at their own 16.` : `The punt is downed. ${TEAM_NAME[r]} ball.`, 'football');
      this.fbSetupAfter(null);
    }
  }
  private fbPuntCaught(id: number, t: Team, b: Ball): void {
    const f = this.fb;
    f.poss = t;
    f.down = 1;
    f.los = { x: r2(Math.max(FOOT.x0 + 1, Math.min(FOOT.x1 - 1, b.x))), y: r2(Math.max(FOOT.y0 + 1, Math.min(FOOT.y1 - 1, b.y))) };
    f.fd = f.los.x + dirOf(t) * 12;
    f.phase = 'live';
    f.live = true;
    f.kick = null;
    this.say(`${this.nameOf(id)} fields the punt and runs it back!`, 'football');
  }
  private fbFieldGoal(team: Team, good: boolean, spot: number): void {
    const f = this.fb;
    const ball = this.balls.football;
    f.kick = null;
    if (good) {
      if (team === 'A') f.a += 3;
      else f.b += 3;
      this.say(`FIELD GOAL IS GOOD! ${TEAM_NAME[team]} +3. Red ${f.a}, Blue ${f.b}.`, 'football');
      this.event('score', this.fb.qb, { sport: 'football', team, pts: 3, fg: 1 });
      this.fbRestart(other(team));
    } else {
      this.say('The kick is no good.', 'football');
      f.poss = other(team);
      f.down = 1;
      f.los = { x: Math.max(FOOT.x0 + 2, Math.min(FOOT.x1 - 2, spot)), y: f.los.y };
      f.fd = f.los.x + dirOf(f.poss) * 12;
      this.event('miss', f.qb);
      this.fbSetupAfter(ball);
    }
  }
  /** After a score: the other team starts from its own end. */
  private fbRestart(t: Team): void {
    const f = this.fb;
    f.poss = t;
    f.down = 1;
    f.los = { x: t === 'A' ? -46 : -32, y: FOOT_MID.y };
    f.fd = f.los.x + dirOf(t) * 12;
    this.fbSetupAfter(null);
  }
  /** The ball is dead: a pause, then line up (fbSetup) from f.los with whoever has `f.poss`. */
  private fbSetupAfter(_ball: Ball | null): void {
    const f = this.fb;
    f.phase = 'dead';
    f.live = false;
    f.air = false;
    f.kick = null;
    f.cool = Math.max(f.cool, 1.8);
    this.put(this.balls.football, f.los.x, f.los.y);
  }
  private fbPenalty(text: string, x: number): void {
    const f = this.fb;
    const d = dirOf(f.poss);
    const spot = d > 0 ? Math.max(f.los.x, Math.min(x, FOOT.goalRed - 0.5)) : Math.min(f.los.x, Math.max(x, FOOT.goalBlue + 0.5));
    f.down = 1;
    f.los = { x: r2(spot), y: f.los.y };
    f.fd = f.los.x + d * 12;
    this.say(text, 'football');
    this.event('down', 0, { pen: 1 });
    this.fbSetupAfter(null);
  }

  private touchdown(id: number, t: Team): void {
    const f = this.fb;
    const p = this.person(id)!;
    if (t === 'A') f.a += 6;
    else f.b += 6;
    this.say(`TOUCHDOWN! ${p.name} scores for ${TEAM_NAME[t]}. Red ${f.a}, Blue ${f.b}.`, 'football');
    this.event('score', id, { sport: 'football', team: t, pts: 6 });
    if (f.a >= FOOT_WIN || f.b >= FOOT_WIN) return;
    f.cool = 1.5;
    this.fbRestart(other(t));
  }
  private endDown(ball: Ball, at: { id: number; name: string; x: number; y: number }, why: string | null): void {
    const f = this.fb;
    const dir = dirOf(f.poss);
    const x = Math.max(FOOT.x0 + 0.5, Math.min(FOOT.x1 - 0.5, at.x));
    const y = Math.max(FOOT.y0 + 0.5, Math.min(FOOT.y1 - 0.5, at.y));
    f.cool = 1.5;
    let text = why && at.name ? `${at.name} ${why}.` : '';
    if (dir * (x - f.fd) >= 0) {
      f.down = 1;
      f.fd = x + dir * 12;
      text += ' First down!';
    } else if (++f.down > 4) {
      f.poss = other(f.poss);
      f.down = 1;
      f.fd = x + dirOf(f.poss) * 12;
      text += ' Turnover on downs.';
    }
    f.los = { x, y };
    this.say(`${text} ${TEAM_NAME[f.poss]} ball, down ${f.down}.`.trim(), 'football');
    this.event('down', at.id);
    this.fbSetupAfter(ball);
  }

  // ------------------------------------------------------------------ baseball
  /** Batting order is the order players joined the team, never their fielding position. */
  private idsOf(t: Team): number[] {
    return [...this.roster.baseball].filter(([, x]) => x === t).map(([id]) => id).sort((a, b) => a - b);
  }
  private bbRoles(): void {
    const bb = this.bb;
    const batTeam: Team = bb.top ? 'A' : 'B';
    const fld = this.idsOf(other(batTeam));
    if (!fld.includes(bb.pitcher)) bb.pitcher = fld[0] ?? 0;
    const bat = this.idsOf(batTeam);
    if (bb.batter && !bat.includes(bb.batter) && !bb.runners.some((r) => r.id === bb.batter)) bb.batter = 0;
    if (!bb.batter && bb.phase === 'wait' && bat.length) this.bbNextBatter();
  }
  private bbNextBatter(): void {
    const bb = this.bb;
    const t: Team = bb.top ? 'A' : 'B';
    const bat = this.idsOf(t);
    const free = bat.filter((id) => !bb.runners.some((r) => r.id === id));
    const pool = free.length ? free : bat;
    bb.batter = pool.length ? pool[bb.order[t]++ % pool.length] : 0;
    bb.balls = 0;
    bb.strikes = 0;
    bb.phase = 'wait';
    bb.flight = 'none';
    const fld = this.idsOf(other(t));
    if (!fld.includes(bb.pitcher)) bb.pitcher = fld[0] ?? 0;
    this.put(this.balls.baseball, MOUND.x, MOUND.y);
    this.positionRoster('baseball');
    const b = this.person(bb.batter);
    if (b) this.say(`${TEAM_NAME[t]} up: ${b.name} at bat. Pitcher: stand on the mound and throw. Batter: stand at the plate and swing (Space).`, 'baseball');
  }
  /** Records an out. True if that was the third and the teams changed places. */
  private bbOut(why: string): boolean {
    const bb = this.bb;
    bb.outs++;
    this.say(`${why} ${bb.outs} out${bb.outs === 1 ? '' : 's'}.`, 'baseball');
    this.event('out', bb.batter);
    if (bb.outs >= 3) {
      this.bbSwitch();
      return true;
    }
    return false;
  }
  private bbSwitch(): void {
    const bb = this.bb;
    bb.outs = 0;
    bb.runners = [];
    if (!bb.top) {
      if (bb.inning >= DIA.innings && bb.a !== bb.b) return void this.finish('baseball', bb.a, bb.b);
      bb.inning++;
    } else if (bb.inning >= DIA.innings && bb.b > bb.a) return void this.finish('baseball', bb.a, bb.b);
    bb.top = !bb.top;
    bb.batter = 0;
    bb.phase = 'wait';
    this.say(`${bb.top ? 'Top' : 'Bottom'} of inning ${bb.inning}: ${TEAM_NAME[bb.top ? 'A' : 'B']} bats. Red ${bb.a}, Blue ${bb.b}.`, 'baseball');
    this.bbNextBatter();
  }
  private bbScore(n: number): void {
    const bb = this.bb;
    if (bb.top) bb.a += n;
    else bb.b += n;
    if (n) {
      this.say(`${n === 1 ? 'A run scores' : `${n} runs score`}! Red ${bb.a}, Blue ${bb.b}.`, 'baseball');
      this.event('score', bb.batter, { sport: 'baseball', pts: n });
    }
    // a walk-off: the home team goes ahead in the last inning
    if (!bb.top && bb.inning >= DIA.innings && bb.b > bb.a) this.finish('baseball', bb.a, bb.b);
  }
  private bbEndPlay(): void {
    const bb = this.bb;
    bb.runners = bb.runners.filter((r) => r.last < 4);
    bb.flight = 'none';
    bb.phase = 'wait';
    if (bb.st === 'play') this.bbNextBatter();
  }
  private bbCaught(id: number, b: Ball, air: boolean): void {
    const bb = this.bb;
    if (bb.phase === 'live' && air && b.bounces === 0 && bb.flight === 'air') {
      bb.flight = 'none';
      bb.runners = bb.runners.filter((r) => !(r.id === bb.batter && r.last === 0));
      this.say(`Caught in the air by ${this.person(id)?.name}! The batter is out.`, 'baseball');
      this.bbOut('Fly out.');
      for (const r of bb.runners) r.forced = false;
    }
  }
  private baseballTick(dt: number): void {
    const bb = this.bb;
    const ball = this.balls.baseball;
    if (bb.phase === 'wait' && !bb.batter) this.bbRoles();
    if (bb.phase === 'pitch' && !ball.h) {
      const crossed = ball.y <= DIA.hy + 0.3;
      if (crossed && bb.swingT > 0 && Math.abs(ball.x - DIA.hx) < 1.1 * BATS[this.swingBat].sweet && ball.z > 0.2 && ball.z < 1.95 && !bb.swung) {
        bb.swung = true;
        this.hit(bb.batter, ball, Math.max(-1, Math.min(1, (this.swingAt + 0.25 - this.clock) / 0.3)));
      } else if (crossed && !bb.swung) {
        const strike = Math.abs(ball.x - DIA.hx) <= 0.6 && ball.z >= 0.3 && ball.z <= 1.4;
        bb.swung = true; // judged once
        if (strike) bb.strikes++;
        else bb.balls++;
        this.say(`${strike ? 'Strike' : 'Ball'} ${strike ? bb.strikes : bb.balls}.  Count ${bb.balls}-${bb.strikes}`, 'baseball');
        this.event(strike ? 'strike' : 'ball', bb.batter);
        if (bb.strikes >= 3) {
          if (!this.bbOut('Strike three!') && bb.st === 'play') this.bbNextBatter();
        } else if (bb.balls >= 4) this.bbWalk();
        else {
          bb.phase = 'wait';
          this.put(ball, MOUND.x, MOUND.y);
        }
      } else if (ball.bounces > 0) {
        // a pitch in the dirt
        bb.phase = 'wait';
        this.put(ball, MOUND.x, MOUND.y);
      }
    } else if (bb.phase === 'live') {
      bb.liveT += dt;
      this.baseballLive(ball);
    }
    // a ball that has gone astray comes back to the mound
    if (bb.phase === 'wait' && !ball.h && (ball.bounces > 0 || resting(ball)) && Math.hypot(ball.x - MOUND.x, ball.y - MOUND.y) > 4 && this.clock - ball.at > 4) this.put(ball, MOUND.x, MOUND.y);
  }
  private bbWalk(): void {
    const bb = this.bb;
    this.say('Ball four: a walk.', 'baseball');
    const at = (n: number): Runner | undefined => bb.runners.find((r) => r.last === n);
    let scored = 0;
    if (at(1)) {
      if (at(2)) {
        if (at(3)) {
          at(3)!.last = 4;
          scored++;
        }
        at(2)!.last = 3;
      }
      at(1)!.last = 2;
    }
    bb.runners.push({ id: bb.batter, last: 1, forced: false });
    bb.runners = bb.runners.filter((r) => r.last < 4);
    this.bbScore(scored);
    if (this.bb.st === 'play') this.bbNextBatter();
  }
  /** Send the ball off the bat. Where it goes depends on when and where it met the bat. */
  /** The batter's choice for the swing in progress: 1 pulls the ball (to third), -1 goes the other way, 0 up the middle. */
  private swingSide = 0;
  /** The bat the batter reports (a tier from the sports store). Power and the sweet spot scale with it. */
  private swingBat = 0;
  private swingAt = -9;
  /** timing: +1 very early .. -1 very late (the bat is at its fastest 0.25 s after the swing starts). */
  private bat(id: number, ball: Ball, when?: number): void {
    const dy = ball.y - (DIA.hy + 0.3);
    const dx = ball.x - DIA.hx;
    const timing = when ?? Math.max(-1, Math.min(1, dy / 0.9));
    // early swings pull the ball, late ones go the other way; the batter can lean into either. Bad timing or contact takes the power off.
    const ang = Math.PI / 2 + timing * 0.6 + this.swingSide * 0.5 - dx * 0.25 + this.gauss(0.1);
    const q = (1 - Math.abs(timing)) * (1 - 0.6 * Math.min(1, Math.abs(dx) / 1.1));
    const sp = (8 + 15 * q * q + this.rng() * 2) * BATS[this.swingBat].power;
    const elev = Math.max(0.05, 0.05 + ((ball.z - 0.3) / 1.4) * 0.85 + this.gauss(0.1));
    ball.vx = Math.cos(ang) * Math.cos(elev) * sp;
    ball.vy = Math.sin(ang) * Math.cos(elev) * sp;
    ball.vz = Math.sin(elev) * sp;
    ball.by = id;
    ball.at = this.clock;
    ball.bounces = 0;
  }
  private hit(id: number, ball: Ball, when?: number): void {
    const bb = this.bb;
    this.bat(id, ball, when);
    bb.phase = 'live';
    bb.flight = 'air';
    bb.liveT = 0;
    this.event('hit', id, { k: 'baseball' });
    this.say('CRACK! In play.', 'baseball');
    const chain = (n: number): boolean => {
      for (let i = 1; i <= n; i++) if (!bb.runners.some((r) => r.last === i)) return false;
      return true;
    };
    for (const r of bb.runners) r.forced = chain(r.last);
    bb.runners.push({ id, last: 0, forced: true });
  }
  private baseballLive(ball: Ball): void {
    const bb = this.bb;
    // the first time the ball touches down: fair, foul or over the fence
    if (bb.flight === 'air' && !ball.h && ball.bounces > 0) {
      bb.flight = 'none';
      if (!isFair(ball.x, ball.y)) {
        bb.runners = bb.runners.filter((r) => !(r.id === bb.batter && r.last === 0));
        if (bb.strikes < 2) bb.strikes++;
        this.say(`Foul ball. Count ${bb.balls}-${bb.strikes}`, 'baseball');
        this.event('foul', bb.batter);
        bb.phase = 'wait';
        bb.runners.forEach((r) => (r.forced = false));
        this.put(ball, MOUND.x, MOUND.y);
        return;
      }
      if (Math.hypot(ball.x - DIA.hx, ball.y - DIA.hy) > DIA.fence) {
        const n = bb.runners.length;
        bb.runners = [];
        this.say('HOME RUN!', 'baseball');
        this.event('homerun', bb.batter);
        this.bbScore(n);
        this.put(ball, MOUND.x, MOUND.y);
        if (bb.st === 'play') this.bbNextBatter();
        return;
      }
    }
    // runners touch bases
    for (const r of [...bb.runners]) {
      const p = this.person(r.id);
      if (!p || r.last >= 4) continue;
      const next = BASES[r.last];
      if (Math.hypot(p.x - next.x, p.y - next.y) < 1.4) {
        r.last++;
        r.forced = false;
        if (r.last === 4) {
          bb.runners = bb.runners.filter((x) => x !== r);
          this.bbScore(1);
        } else this.event('base', r.id, { base: r.last });
      }
    }
    // outs: a fielder holding the ball tags a runner that is off its base, or stands on the base a forced runner is heading for
    if (ball.h && this.team(ball.h, 'baseball') === (bb.top ? 'B' : 'A')) {
      const f = this.person(ball.h);
      if (f)
        for (const r of [...bb.runners]) {
          const p = this.person(r.id);
          if (!p) continue;
          const nextBase = BASES[Math.min(3, r.last)];
          const onBase = r.last > 0 && r.last < 4 && Math.hypot(p.x - BASES[r.last - 1].x, p.y - BASES[r.last - 1].y) < 1.4;
          let out = '';
          if (r.forced && Math.hypot(f.x - nextBase.x, f.y - nextBase.y) < 1.3) out = `${p.name} is forced out.`;
          else if (!onBase && Math.hypot(f.x - p.x, f.y - p.y) < 1.0) out = `${p.name} is tagged out.`;
          if (out) {
            bb.runners = bb.runners.filter((x) => x !== r);
            this.say(out, 'baseball');
            this.event('out', r.id);
            bb.outs++;
            if (bb.outs >= 3) return void this.bbSwitch();
          }
        }
    }
    // the play is over when the ball is back with the pitcher and nobody is running, or after a long while
    const holder = ball.h ? this.person(ball.h) : null;
    const back = !!holder && this.team(ball.h, 'baseball') === (bb.top ? 'B' : 'A') && Math.hypot(holder.x - MOUND.x, holder.y - MOUND.y) < 3.2;
    if (back) bb.pitcher = ball.h;
    if ((back && bb.liveT > 2) || bb.liveT > 45) this.bbEndPlay();
  }

  // ------------------------------------------------------------------ Sam: someone to play catch with
  /** Where a loose ball will first come down. */
  private landing(b: Ball): { x: number; y: number; t: number } {
    const r = BALL_R[b.k];
    const disc = b.vz * b.vz + 2 * 9.8 * (b.z - r);
    const t = Math.max(0, (b.vz + Math.sqrt(Math.max(0, disc))) / 9.8);
    return { x: b.x + b.vx * t * 0.93, y: b.y + b.vy * t * 0.93, t };
  }
  private botsTick(dt: number): void {
    const friends = this.bots.filter((b) => !b.sport);
    for (const bot of friends) {
      const humans: ParkPerson[] = [...this.members].filter((id) => this.withOf(bot).has(id)).map((id) => this.who(id)).filter((p): p is ParkPerson => !!p);
      const mate = friends.find((o) => o !== bot);
      // Sam and Dave also play catch with each other when someone is playing with either of them
      const anyHuman = friends.some((f) => [...this.members].some((id) => this.withOf(f).has(id)));
      if (mate && anyHuman && humans.length === 0) humans.push(mate as unknown as ParkPerson);
      else if (mate && humans.length && this.balls.catch.h === bot.id && bot.aim % 2 === 1) humans.splice(0, humans.length, mate as unknown as ParkPerson);
      const ball = this.balls.catch;
      const goTo = (x: number, y: number, speed: number): number => {
        const dx = x - bot.x, dy = y - bot.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.15) {
          const k = Math.min(1, (speed * dt) / d);
          bot.x += dx * k;
          bot.y += dy * k;
          bot.yaw = Math.atan2(dy, dx);
        }
        return d;
      };
      const face = (x: number, y: number): void => void (bot.yaw = Math.atan2(y - bot.y, x - bot.x));
      bot.wait -= dt;
      if (!humans.length) {
        // nobody wants to play: put the ball down and go back to his spot
        if (ball.h === bot.id) this.release(ball);
        if (Math.hypot(bot.home.x - bot.x, bot.home.y - bot.y) > 1) goTo(bot.home.x, bot.home.y, 2.4);
        continue;
      }
      const nearest = humans.reduce((a, b) => (Math.hypot(a.x - bot.x, a.y - bot.y) < Math.hypot(b.x - bot.x, b.y - bot.y) ? a : b));
      if (ball.h === bot.id) {
        // throw it back to the nearest person, once there is a good gap between us
        const d = Math.hypot(nearest.x - bot.x, nearest.y - bot.y);
        if (d < 9) goTo(bot.x - (nearest.x - bot.x), bot.y - (nearest.y - bot.y), 3.2);
        else face(nearest.x, nearest.y);
        if (d >= 8 && bot.wait <= 0) {
          bot.wait = 0.8;
          bot.aim += 1;
          const lead = 0.5;
          this.act(bot.id, bot, { a: 'act', power: 0.5, tx: nearest.x + (Math.cos(nearest.yaw) * (nearest.x === bot.x ? 0 : 0) + 0) * lead, ty: nearest.y });
          bot.wait = 2.2;
        }
        continue;
      }
      if (ball.h) {
        // someone else has the ball: stand a good throw away from them, facing them, ready to catch
        const holder = this.person(ball.h);
        if (holder) {
          const dx = bot.x - holder.x, dy = bot.y - holder.y;
          const d = Math.hypot(dx, dy) || 1;
          const want = 11;
          if (Math.abs(d - want) > 2.5) goTo(holder.x + (dx / d) * want, holder.y + (dy / d) * want, 3.5);
          face(holder.x, holder.y);
        }
        continue;
      }
      // the ball is loose: go and get it (to where it will come down, if it is in the air)
      const speed = Math.hypot(ball.vx, ball.vy);
      const inFlight = ball.z > 0.4 || speed > 1.5;
      const t = inFlight ? this.landing(ball) : { x: ball.x, y: ball.y, t: 0 };
      const dist = Math.hypot(t.x - bot.x, t.y - bot.y);
      // only chase what is coming down on the lawn side of the park, and what is within reach
      if (dist < 30 && bot.wait <= 0) goTo(t.x, t.y, 5.2);
      else if (Math.hypot(bot.home.x - bot.x, bot.home.y - bot.y) > 3) goTo(bot.home.x, bot.home.y, 2.4);
    }
  }


  // ------------------------------------------------------------------ team bots: football
  private botMove(b: Bot, x: number, y: number, speed: number, dt: number): number {
    const dx = x - b.x, dy = y - b.y;
    const d = Math.hypot(dx, dy);
    if ((b.lie ?? 0) > 0) return d;
    if ((b.dive ?? 0) > 0) {
      b.x += Math.cos(b.yaw) * DIVE.speed * dt;
      b.y += Math.sin(b.yaw) * DIVE.speed * dt;
      return d;
    }
    if (d > 0.12) {
      const k = Math.min(1, (speed * dt) / d);
      b.x += dx * k;
      b.y += dy * k;
      b.yaw = Math.atan2(dy, dx);
    }
    b.x = Math.max(PARK.x0 + 1, Math.min(PARK.x1 - 1, b.x));
    b.y = Math.max(PARK.y0 + 1, Math.min(PARK.y1 - 1, b.y));
    return d;
  }
  /** Bots on a baseball team: the pitcher pitches (after giving a human a few seconds to take the mound), the batter swings, runners run, fielders chase and tag. */
  private botWait = 0;
  private bbBots(dt: number): void {
    const bb = this.bb;
    if (bb.st !== 'play') return;
    const bots = this.bots.filter((b) => b.sport === 'baseball');
    if (!bots.length) return;
    const ball = this.balls.baseball;
    const batTeam: Team = bb.top ? 'A' : 'B';
    const fieldTeam = other(batTeam);
    const idle = [
      { x: MOUND.x, y: MOUND.y }, { x: BASES[0].x + 1.5, y: BASES[0].y + 2 }, { x: BASES[1].x, y: BASES[1].y + 2.5 },
      { x: BASES[2].x - 1.5, y: BASES[2].y + 2 }, { x: DIA.hx + 4, y: DIA.hy + 26 },
    ];
    const fielders = bots.filter((b) => b.team === fieldTeam);
    this.botWait = bb.phase === 'wait' ? this.botWait + dt : 0;
    const humansAtMound = this.idsOf(fieldTeam).some((i) => i > 0 && (() => { const p = this.person(i); return !!p && Math.hypot(p.x - MOUND.x, p.y - MOUND.y) < 4; })());
    const holder = ball.h ? this.person(ball.h) : null;
    // the fielder who goes after the ball
    let chaser: Bot | null = null;
    if (!ball.h || (holder && ball.h < 0 && !fielders.some((f) => f.id === ball.h))) {
      const tgt = ball.z > 0.4 || Math.hypot(ball.vx, ball.vy) > 1.5 ? this.landing(ball) : { x: ball.x, y: ball.y };
      let bd = 1e9;
      for (const f of fielders) {
        const d = Math.hypot(f.x - tgt.x, f.y - tgt.y);
        if (d < bd) (bd = d), (chaser = f);
      }
      if (bb.phase === 'live' && chaser && bb.liveT > 1.1) this.botMove(chaser, tgt.x, tgt.y, 3.5, dt);
    }
    fielders.forEach((f, i) => {
      if (f === chaser && bb.phase === 'live') return;
      const spot = idle[i % idle.length];
      if (ball.h === f.id) {
        if (bb.phase === 'wait') {
          // the pitcher: wait on the mound, pitch after a pause
          if (Math.hypot(f.x - MOUND.x, f.y - MOUND.y) > 1) return void this.botMove(f, MOUND.x, MOUND.y, 4, dt);
          f.yaw = Math.atan2(DIA.hy - f.y, DIA.hx - f.x);
          const batter = this.person(bb.batter);
          const ready = batter && Math.hypot(batter.x - BATTER_BOX.x, batter.y - BATTER_BOX.y) < 3;
          if (this.botWait > 2.2 && ready && !humansAtMound) {
            this.act(f.id, f, { a: 'act', power: 0.25 + this.rng() * 0.2, px: (this.rng() - 0.5) * 1.5, pz: 0.25 + this.rng() * 0.6 });
            this.botWait = 0;
          }
          return;
        }
        // in play: go and stand on the base a forced runner is heading for, or tag the nearest runner; otherwise take it back to the mound
        const run = bb.runners.filter((r) => r.last < 4);
        const forced = run.filter((r) => r.forced).sort((a, b) => b.last - a.last)[0];
        if (forced) return void this.botMove(f, BASES[Math.min(3, forced.last)].x, BASES[Math.min(3, forced.last)].y, 3.2, dt);
        const loose = run.map((r) => ({ r, p: this.person(r.id) })).filter((o) => o.p && !(o.r.last > 0 && Math.hypot(o.p.x - BASES[o.r.last - 1].x, o.p.y - BASES[o.r.last - 1].y) < 1.4));
        if (loose.length) {
          const o = loose[0].p!;
          return void this.botMove(f, o.x, o.y, 3.3, dt);
        }
        return void this.botMove(f, MOUND.x, MOUND.y, 4, dt);
      }
      if (bb.phase === 'wait' && i === 0 && !ball.h && !humansAtMound) return void this.botMove(f, ball.x, ball.y, 4.5, dt);
      if (Math.hypot(f.x - spot.x, f.y - spot.y) > 1.2) this.botMove(f, spot.x, spot.y, 4, dt);
    });
    // batting side: the batter steps in and swings, runners run, the rest wait beside the plate
    for (const b of bots.filter((x) => x.team === batTeam)) {
      const run = bb.runners.find((r) => r.id === b.id);
      if (run && bb.phase === 'live') {
        const nb = BASES[Math.min(3, run.last)];
        const hold = !run.forced && run.last > 0 && fielders.some((f) => ball.h === f.id && Math.hypot(f.x - nb.x, f.y - nb.y) < 9);
        if (!hold && run.last < 4) this.botMove(b, nb.x, nb.y, 4.4, dt);
        continue;
      }
      if (bb.batter === b.id && !run) {
        if (Math.hypot(b.x - BATTER_BOX.x, b.y - BATTER_BOX.y) > 0.6) this.botMove(b, BATTER_BOX.x, BATTER_BOX.y, 4, dt);
        else {
          b.yaw = Math.PI / 2;
          if (bb.phase === 'pitch' && !bb.swung && !ball.h && ball.vy < -1) {
            const eta = (ball.y - (DIA.hy + 0.3)) / -ball.vy;
            if (eta < 0.27 && eta > 0.05) this.swing(b.id, b, this.rng() < 0.3 ? 1 : this.rng() < 0.2 ? -1 : 0);
          }
        }
        continue;
      }
      if (!run) {
        const home = { x: DIA.hx + 5 + (b.id % 3), y: DIA.hy - 3 };
        if (Math.hypot(b.x - home.x, b.y - home.y) > 1.2) this.botMove(b, home.x, home.y, 3.5, dt);
      }
    }
  }
  /** Bots on a basketball team: the ball carrier drives and shoots (with a jump shot when guarded), the rest spread out, or defend, steal and jump to block. */
  private bkBots(dt: number): void {
    const bk = this.bk;
    if (bk.st !== 'play') return;
    const bots = this.bots.filter((b) => b.sport === 'basket');
    if (!bots.length) return;
    const ball = this.balls.basket;
    const ids = (t: Team) => [...this.roster.basket].filter(([, x]) => x === t).map(([i]) => i);
    const carrier = ball.h ? this.person(ball.h) : null;
    const ct = ball.h ? this.team(ball.h, 'basket') : null;
    // who goes for a loose ball: the nearest player of the team allowed to take it
    let chaser: Bot | null = null;
    if (!ball.h) {
      let bd = 1e9;
      for (const b of bots) {
        if (bk.restrict && b.team !== bk.restrict) continue;
        const d = Math.hypot(b.x - ball.x, b.y - ball.y);
        if (d < bd) (bd = d), (chaser = b);
      }
    }
    bots.forEach((b, i) => {
      const me = b.team!;
      const hoop = HOOPS[me];
      const own = HOOPS[other(me)];
      if ((b.lie ?? 0) > 0) return;
      if (b === chaser) return void this.botMove(b, ball.x, ball.y, 4.4, dt);
      if (ball.h === b.id) {
        const d = Math.hypot(hoop.x - b.x, hoop.y - b.y);
        const guarded = ids(other(me)).some((id) => { const o = this.person(id); return !!o && Math.hypot(o.x - b.x, o.y - b.y) < 2; });
        b.yaw = Math.atan2(hoop.y - b.y, hoop.x - b.x);
        if (d > 9.5) return void this.botMove(b, hoop.x, hoop.y, 3.6, dt);
        if (guarded && this.jumpH(b.id) <= 0 && this.cool(`bj${b.id}`, 1.2)) this.doJump(b.id, 1);
        if (!guarded || this.jumpH(b.id) > 0.3) {
          if (bk.restrict && bk.restrict !== me) return;
          this.act(b.id, b, { a: 'act', mode: 'shoot', power: 0.5 + (this.rng() - 0.5) * 0.12 });
        }
        return;
      }
      if (ct === me) {
        // support: spread around the hoop outside the lane
        const a = ((i + 1) / (bots.length + 1)) * Math.PI - Math.PI / 2;
        const dir = Math.sign((COURT.x0 + COURT.x1) / 2 - hoop.x);
        const sx = hoop.x + dir * (6.5 * Math.cos(a)), sy = hoop.y + 6.5 * Math.sin(a);
        if (Math.hypot(b.x - sx, b.y - sy) > 1) this.botMove(b, sx, sy, 3.6, dt);
      } else if (ct && carrier) {
        // defence: the nearest bot pressures the ball carrier (steals, jumps at a shot), the rest sit between their man and the hoop
        const mine = bots.filter((x) => x.team === me).sort((p, q) => Math.hypot(p.x - carrier.x, p.y - carrier.y) - Math.hypot(q.x - carrier.x, q.y - carrier.y));
        if (mine[0] === b) {
          this.botMove(b, carrier.x, carrier.y, 3.9, dt);
          if (Math.hypot(carrier.x - b.x, carrier.y - b.y) < 1.1 && this.rng() < dt * 1.2) this.act(b.id, b, { a: 'act', mode: 'steal' });
        } else {
          const gx = (carrier.x + own.x) / 2, gy = (carrier.y + own.y) / 2 + (i % 2 ? 2 : -2);
          if (Math.hypot(b.x - gx, b.y - gy) > 1) this.botMove(b, gx, gy, 3.4, dt);
        }
      } else if (Math.hypot(b.x - (COURT.x0 + COURT.x1) / 2, b.y - 32) > 8) this.botMove(b, (COURT.x0 + COURT.x1) / 2, 32, 3, dt);
    });
    // a shot in the air by the other team: the closest bot defender jumps
    if (!ball.h && ball.z > 1.5 && this.clock - ball.at < 0.6) {
      const st = this.team(ball.by, 'basket');
      for (const b of bots) if (st && b.team !== st && Math.hypot(b.x - ball.x, b.y - ball.y) < 2.2 && this.rng() < 0.4) this.doJump(b.id, 1);
    }
  }
  private fbBots(dt: number): void {
    const f = this.fb;
    if (f.st !== 'play') return;
    const bots = this.bots.filter((b) => b.sport === 'football');
    if (!bots.length) return;
    const d = dirOf(f.poss);
    const ball = this.balls.football;
    const holder = ball.h ? this.person(ball.h) : null;
    const off = this.fbIds(f.poss);
    const def = this.fbIds(other(f.poss));
    const recv = off.filter((i) => i !== f.qb && i !== f.ctr);
    const at = (id: number): ParkPerson | null => this.person(id);
    if (f.phase === 'pre' && f.qb < 0 && f.preT > 2.8 && !f.hike && f.ctr < 0) f.hike = true; // an all-bot offence hikes itself (a human centre snaps)
    for (const b of bots) {
      const mine = b.team === f.poss;
      if (f.phase === 'pre') {
        let tx: number, ty: number;
        if (mine) {
          if (b.id === f.ctr) (tx = f.los.x - d * 0.8), (ty = f.los.y);
          else if (b.id === f.qb) (tx = f.los.x - d * 4.5), (ty = f.los.y);
          else {
            const k = recv.indexOf(b.id);
            (tx = f.los.x - d * 0.8), (ty = f.los.y + (k % 2 ? -1 : 1) * (7 + 3 * Math.floor(k / 2)));
          }
        } else {
          const k = Math.max(0, def.indexOf(b.id));
          (tx = f.los.x + d * (NEUTRAL + 1 + (k > 0 ? 1.2 : 0))), (ty = f.los.y + [0, -5, 5, -9, 9][k % 5]);
        }
        const dd = this.botMove(b, tx, ty, 5.2, dt);
        if (dd < 0.4) b.yaw = mine ? (d > 0 ? 0 : Math.PI) : d > 0 ? Math.PI : 0;
        b.aim = 0;
        b.slot = 0;
        continue;
      }
      if (f.phase === 'kick') {
        if (f.kick?.type === 'punt' && b.team !== f.kick.team) {
          const l = this.landing(ball);
          this.botMove(b, l.x, l.y, 5, dt);
        }
        continue;
      }
      if (f.phase !== 'live' && f.phase !== 'snap') continue;
      const myHold = ball.h === b.id;
      const nearestOf = (ids: number[]): { p: ParkPerson; dist: number } | null => {
        let best: { p: ParkPerson; dist: number } | null = null;
        for (const i of ids) {
          const p = at(i);
          if (!p) continue;
          const dist = Math.hypot(p.x - b.x, p.y - b.y);
          if (!best || dist < best.dist) best = { p, dist };
        }
        return best;
      };
      const foes = mine ? def : off;
      const foe = nearestOf(foes);
      if (mine) {
        if (myHold) {
          b.aim += dt;
          const isQb = b.id === f.qb && b.slot !== 1;
          if (isQb) {
            if (b.aim < 1.1) this.botMove(b, f.los.x - d * 8, f.los.y, 3.2, dt);
            else {
              // find a receiver who is open and downfield, otherwise run
              let pick: ParkPerson | null = null;
              let bs = 0;
              for (const i of recv) {
                const r = at(i);
                if (!r) continue;
                const ahead = d * (r.x - b.x);
                const gap = def.map(at).reduce((m, o) => (o ? Math.min(m, Math.hypot(o.x - r.x, o.y - r.y)) : m), 99);
                const sc = ahead > 4 && gap > 3 ? gap + ahead * 0.2 : 0;
                if (sc > bs) (bs = sc), (pick = r);
              }
              if (pick && b.wait <= 0) {
                const dist = Math.hypot(pick.x - b.x, pick.y - b.y);
                this.act(b.id, b, { a: 'act', power: 0.6, tx: pick.x + d * Math.min(6, dist / 4), ty: pick.y });
                b.wait = 1;
              } else if (b.aim > 3.6 || (foe && foe.dist < 3)) b.slot = 1;
              else this.botMove(b, b.x, b.y, 0, dt);
            }
          } else {
            const goal = d > 0 ? FOOT.goalRed + 4 : FOOT.goalBlue - 4;
            let ty = f.los.y;
            if (foe && foe.dist < 6) ty = b.y + (b.y >= foe.p.y ? 1 : -1) * 5;
            this.botMove(b, goal, Math.max(FOOT.y0 + 1.5, Math.min(FOOT.y1 - 1.5, ty)), 4.6, dt);
            if (foe && foe.dist < 2.3) this.doDive(b.id);
          }
          b.wait -= dt;
          continue;
        }
        if (ball.h && this.team(ball.h, 'football') === b.team) {
          // block for the runner
          if (b.id !== f.ctr && foe) this.botMove(b, foe.p.x, foe.p.y, 4.3, dt);
          continue;
        }
        if (!ball.h && f.air) {
          const l = this.landing(ball);
          if (b.id !== f.ctr && recv.includes(b.id) && Math.hypot(l.x - b.x, l.y - b.y) < 14) this.botMove(b, l.x, l.y, 5.2, dt);
          continue;
        }
        if (!ball.h && (f.phase === 'live') && !f.air) {
          if (b.id !== f.ctr) this.botMove(b, ball.x, ball.y, 5, dt);
          continue;
        }
        if (b.id === f.ctr) continue;
        if (recv.includes(b.id)) {
          const k = recv.indexOf(b.id);
          const lat = (k % 2 ? -1 : 1) * (7 + 3 * Math.floor(k / 2));
          const run = d * (b.x - f.los.x);
          this.botMove(b, f.los.x + d * 15, f.los.y + (run > 9 ? lat * 0.4 : lat), 5, dt);
        }
        continue;
      }
      // defence
      if (!ball.h) {
        if (f.air) {
          const l = this.landing(ball);
          const nearest = def.map((i) => at(i)).filter((p): p is ParkPerson => !!p).reduce((m, p) => (Math.hypot(p.x - l.x, p.y - l.y) < Math.hypot(m.x - l.x, m.y - l.y) ? p : m));
          if (nearest.id === b.id) {
            this.botMove(b, l.x, l.y, 5, dt);
            if (Math.hypot(ball.x - b.x, ball.y - b.y) < 2.2 && ball.z > 0.8 && ball.z < 3.2) this.doSwat(b.id, b);
          } else {
            const k = Math.max(0, def.indexOf(b.id));
            const r = at(recv[k % Math.max(1, recv.length)]);
            if (r) this.botMove(b, r.x + d * 2, r.y, 4.8, dt);
          }
        } else this.botMove(b, ball.x, ball.y, 5, dt);
        continue;
      }
      if (!holder) continue;
      const hold = holder;
      if (hold.id === f.qb && b.slot !== 2 && !f.air) {
        const k = Math.max(0, def.indexOf(b.id));
        if (k === 0 || Math.hypot(hold.x - b.x, hold.y - b.y) < 6) this.botMove(b, hold.x, hold.y, 4.9, dt);
        else {
          const r = at(recv[(k - 1) % Math.max(1, recv.length)]);
          if (r) this.botMove(b, r.x + d * 2, r.y, 4.8, dt);
        }
      } else this.botMove(b, hold.x + d * 1.0, hold.y, 4.9, dt);
      const dist = Math.hypot(hold.x - b.x, hold.y - b.y);
      if (dist < 2.4 && dist > 1) this.doDive(b.id);
    }
  }

  // ------------------------------------------------------------------ snapshots for the clients
  snapshot(id: number): void {
    const n = (v: number): number => Math.round(v * 100) / 100;
    this.send(id, {
      type: 'pk',
      t: n(this.clock),
      balls: BALL_KINDS.map((k) => {
        const b = this.balls[k];
        return [n(b.x), n(b.y), n(b.z), n(b.vx), n(b.vy), n(b.vz), b.h];
      }),
      bots: this.bots.map((b) => [b.id, b.name, n(b.x), n(b.y), n(b.yaw), (b.lie ?? 0) > 0 ? 1 : 0]),
      fill: this.fill,
      sam: this.samWith.has(id) ? 1 : 0,
      dave: this.daveWith.has(id) ? 1 : 0,
      roster: Object.fromEntries(SPORTS.map((s) => [s, [...this.roster[s]]])),
      football: { st: this.fb.st, a: this.fb.a, b: this.fb.b, poss: this.fb.poss, down: this.fb.down, fd: n(this.fb.fd), clock: Math.max(0, Math.ceil(this.fb.clock)), live: this.fb.live, ph: this.fb.phase, qb: this.fb.qb, ctr: this.fb.ctr, lx: n(this.fb.los.x), ly: n(this.fb.los.y), hike: this.fb.hike, msg: this.msgs.football },
      baseball: { st: this.bb.st, a: this.bb.a, b: this.bb.b, inning: this.bb.inning, top: this.bb.top, outs: this.bb.outs, balls: this.bb.balls, strikes: this.bb.strikes, phase: this.bb.phase, batter: this.bb.batter, pitcher: this.bb.pitcher, runners: this.bb.runners.map((r) => [r.id, r.last]), msg: this.msgs.baseball },
      basket: { st: this.bk.st, a: this.bk.a, b: this.bk.b, clock: Math.max(0, Math.ceil(this.bk.clock)), restrict: this.bk.restrict, msg: this.msgs.basket },
    });
  }
}
