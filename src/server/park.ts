// Riverside Park, server side: the balls and the three games. Everyone in the park shares the same four balls (a soft ball for catch, a football,
// a baseball and a basketball); this module moves them, decides who catches or picks them up, and keeps the rules and the score of football,
// baseball and basketball. The clients send only what the player did (throw here, swing, join a team); where the ball goes is decided here,
// so every player sees the same ball and the same score. Positions of the players come from the world's presence (they walk on their own).
import { BALL_KINDS, BALL_R, BASES, BATTER_BOX, COURT_C, BASKET_TIME, BASKET_WIN, COURT, DIA, FOOT, FOOT_MID, FOOT_TIME, FOOT_WIN, HOOPS, MOUND, PARK, SPAWN, SPORTS, SPORT_NAME, TEAM_NAME, THREE, isFair, launch, newBall, resting, shotTo, stepBall, type Ball, type BallKind, type Sport, type Team } from '../watch/parkGames';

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
  try: boolean;
  punt: boolean;
  kickoff: boolean;
  snapper: number;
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
}

export class ParkSim {
  readonly balls: Record<BallKind, Ball> = { catch: newBall('catch'), football: newBall('football'), baseball: newBall('baseball'), basket: newBall('basket') };
  readonly members = new Set<number>();
  readonly roster: Record<Sport, Map<number, Team>> = { football: new Map(), baseball: new Map(), basket: new Map() };
  readonly roles: Record<Sport, Map<number, string>> = { football: new Map(), baseball: new Map(), basket: new Map() };
  fb: Football = this.newFootball();
  bb: Baseball = this.newBaseball();
  bk: Basket = this.newBasket();
  clock = 0;
  private snapT = 0;
  private cd = new Map<string, number>();
  private idle: Record<BallKind, number> = { catch: 0, football: 0, baseball: 0, basket: 0 };
  private msgs: Record<Sport, string> = { football: '', baseball: '', basket: '' };
  private shots = new Map<number, number>();
  private freeSwing: { id: number; t: number } | null = null;
  private samPlayers = new Set<number>();
  private botFill: Record<Sport, boolean> = { football: false, baseball: false, basket: false };
  private sportBots: Bot[] = [];

  constructor(
    private readonly send: Send,
    private readonly who: (id: number) => ParkPerson | null,
    private readonly rng: () => number = Math.random,
    private readonly placePlayer: (id: number, x: number, y: number, yaw: number) => void = () => {},
  ) {}

  /** A person in the park: a real player (their position comes from the world) or Sam, the park regular who plays catch with you. */
  private person(id: number): ParkPerson | null {
    if (id >= 0) return this.who(id);
    return this.bots.find((b) => b.id === id) ?? this.sportBots.find((b) => b.id === id) ?? null;
  }
  private everyone(): number[] {
    return [...this.members, ...this.bots.map((b) => b.id), ...this.sportBots.map((b) => b.id)];
  }
  readonly bots: Bot[] = [{ id: -1, name: 'Sam', x: 6, y: 4, yaw: 0, home: { x: 6, y: 4 }, wait: 0, aim: 0 }];

  private newFootball(): Football {
    return { st: 'lobby', a: 0, b: 0, poss: 'A', down: 1, fd: FOOT_MID.x + 12, los: { ...FOOT_MID }, clock: FOOT_TIME, live: false, air: false, cool: 0, try: false, punt: false, kickoff: false, snapper: 0 };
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
  leave(id: number): void {
    this.members.delete(id);
    this.samPlayers.delete(id);
    if (!this.samPlayers.size && this.balls.catch.h === -1) this.put(this.balls.catch, this.bots[0].x, this.bots[0].y);
    for (const b of Object.values(this.balls)) if (b.h === id) this.release(b);
    for (const s of SPORTS) { this.roles[s].delete(id); if (this.roster[s].delete(id)) this.rosterChanged(s); }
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
      case 'reset':
        if (sport && this.roster[sport].has(id)) this.resetGame(sport);
        break;
      case 'sam':
        if (m.choice === 'yes') { this.samPlayers.add(id); this.say('Sam: Great! Let’s play catch. Throw me the ball and I’ll send it back.'); }
        else if (m.choice === 'stop' || m.choice === 'no') { this.samPlayers.delete(id); this.say(m.choice === 'stop' ? 'Sam: Okay, we’ll stop playing.' : 'Sam: No problem. Maybe another time.'); if (!this.samPlayers.size && this.balls.catch.h === -1) this.put(this.balls.catch, this.bots[0].x, this.bots[0].y); }
        else return;
        break;
      case 'role':
        if (sport && this.roster[sport].has(id) && typeof m.role === 'string') {
          const allowed: Record<Sport, string[]> = {
            football: ['QB','Center','RB','WR','LB','DB'],
            baseball: ['Batter','Pitcher','Catcher','First Base','Second Base','Shortstop','Outfield'],
            basket: ['Point Guard','Shooting Guard','Small Forward','Power Forward','Center'],
          };
          if (allowed[sport].includes(m.role)) {
            this.roles[sport].set(id, m.role);
            if (sport === 'baseball' && this.bb.st === 'play' && this.bb.phase === 'wait') {
              const batting: Team = this.bb.top ? 'A' : 'B';
              const team = this.team(id, sport);
              if (team === batting && m.role === 'Batter') this.bb.batter = id;
              else if (team === batting && this.bb.batter === id) this.bb.batter = 0;
              if (team !== batting && m.role === 'Pitcher') this.bb.pitcher = id;
            }
            this.placeInRole(id, sport);
            if (sport === 'baseball' && this.bb.st === 'play') this.bbRoles();
            this.say(`${this.person(id)?.name ?? 'Player'} assigned to ${m.role} and moved into position.`, sport);
          }
        }
        break;
      case 'botFill':
        if (sport) this.fillBots(sport, m.enabled !== false);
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
    const n = (t: Team): number => [...this.roster[s].values()].filter((x) => x === t).length;
    if (this.stage(s) === 'play' && (n('A') === 0 || n('B') === 0)) {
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
  /** Put a player or computer-controlled teammate at the real playing position for their selected role. */
  private placeInRole(id: number, sport: Sport): void {
    const p = this.person(id);
    const team = this.team(id, sport);
    if (!p || !team) return;
    let x = p.x, y = p.y, yaw = p.yaw;
    if (sport === 'football') {
      const dir = team === 'A' ? 1 : -1;
      const lane = (Math.abs(id) % 3) - 1;
      const los = this.fb.los;
      const role = this.roles.football.get(id) ?? '';
      if (role === 'Center') { x = los.x - dir * 0.7; y = los.y; }
      else if (role === 'QB') { x = los.x - dir * 4.2; y = los.y; }
      else if (role === 'RB') { x = los.x - dir * 2.2; y = los.y + 2.4; }
      else if (role === 'WR') { x = los.x + dir * 1.8; y = los.y + lane * 6; }
      else if (role === 'LB') { x = los.x + dir * 2.4; y = los.y + lane * 4; }
      else if (role === 'DB') { x = los.x + dir * 6; y = los.y + lane * 5; }
      yaw = dir > 0 ? 0 : Math.PI;
    } else if (sport === 'baseball') {
      const role = this.roles.baseball.get(id) ?? '';
      const batting: Team = this.bb.top ? 'A' : 'B';
      const runner = this.bb.runners.find((r) => r.id === id);
      if (runner) {
        const base = BASES[Math.min(3, runner.last)];
        x = base.x; y = base.y; yaw = -Math.PI / 2;
      } else if (id === this.bb.batter || (this.bb.st !== 'play' && role === 'Batter' && team === batting)) {
        x = BATTER_BOX.x; y = BATTER_BOX.y; yaw = Math.PI / 2;
      } else if (role === 'Pitcher') { x = MOUND.x; y = MOUND.y; yaw = -Math.PI / 2; }
      else if (role === 'Catcher') { x = DIA.hx; y = DIA.hy - 3.1; yaw = Math.PI / 2; }
      else if (role === 'First Base') { x = BASES[0].x; y = BASES[0].y; yaw = -Math.PI / 2; }
      else if (role === 'Second Base') { x = DIA.hx; y = DIA.hy + DIA.b * 2; yaw = -Math.PI / 2; }
      else if (role === 'Shortstop') { x = DIA.hx - 7; y = DIA.hy + DIA.b * 1.25; yaw = -Math.PI / 2; }
      else if (role === 'Outfield') { x = DIA.hx + (team === 'A' ? 17 : -17); y = DIA.hy + 25; yaw = -Math.PI / 2; }
      else { x = team === batting ? BATTER_BOX.x - 4 : BASES[0].x; y = team === batting ? BATTER_BOX.y - 3 : BASES[0].y; }
    } else {
      const role = this.roles.basket.get(id) ?? '';
      const hoop = HOOPS[team];
      const dir = team === 'A' ? 1 : -1;
      if (role === 'Point Guard') { x = COURT_C.x - dir * 5; y = COURT_C.y; }
      else if (role === 'Shooting Guard') { x = COURT_C.x - dir; y = COURT_C.y - 4.5; }
      else if (role === 'Small Forward') { x = COURT_C.x - dir; y = COURT_C.y + 4.5; }
      else if (role === 'Power Forward') { x = hoop.x - dir * 5; y = hoop.y + 3; }
      else { x = hoop.x - dir * 3.5; y = hoop.y; }
      yaw = team === 'A' ? 0 : Math.PI;
    }
    if (id < 0) { p.x = x; p.y = y; p.yaw = yaw; }
    else {
      this.placePlayer(id, x, y, yaw);
      this.event('position', id, { x, y, yaw });
    }
  }

  private positionRoster(sport: Sport): void {
    for (const [id] of this.roster[sport]) this.placeInRole(id, sport);
  }

  private prepareSnap(): void {
    const f = this.fb;
    const offense = [...this.roster.football].filter(([, team]) => team === f.poss).map(([id]) => id);
    f.snapper = offense.find((id) => this.roles.football.get(id) === 'Center') ?? offense[0] ?? 0;
    this.put(this.balls.football, f.los.x, f.los.y);
    const center = this.person(f.snapper);
    if (center) {
      center.x = f.los.x - (f.poss === 'A' ? 0.65 : -0.65);
      center.y = f.los.y;
      center.yaw = f.poss === 'A' ? 0 : Math.PI;
    }
    this.positionRoster('football');
  }
  private resetGame(s: Sport): void {
    if (s === 'football') this.fb = this.newFootball();
    else if (s === 'baseball') this.bb = this.newBaseball();
    else this.bk = this.newBasket();
    const b = this.ballOf(s);
    this.put(b, SPAWN[b.k].x, SPAWN[b.k].y);
    this.say(`${SPORT_NAME[s]}: ready for a new game. Pick teams and start.`, s);
  }
  private fillBots(s: Sport, enabled: boolean): void {
    if (this.stage(s) === 'play') { this.say('Bot fill can only be changed before the game starts.', s); return; }
    this.botFill[s] = enabled;
    for (const [pid] of [...this.roster[s]]) if (pid < -1) { this.roster[s].delete(pid); this.roles[s].delete(pid); }
    this.sportBots = this.sportBots.filter((b) => [...this.roster.football, ...this.roster.baseball, ...this.roster.basket].some(([id]) => id === b.id));
    if (enabled) {
      const names = ['Alex','Jordan','Riley','Casey','Taylor','Morgan'];
      for (let i=0;i<6;i++) {
        const id = (s === 'football' ? -10 : s === 'baseball' ? -20 : -30) - i;
        const team: Team = i < 3 ? 'A' : 'B';
        const bot: Bot = { id, name: names[i], x: s === 'football' ? FOOT_MID.x + (team === 'A' ? -7 : 7) : s === 'baseball' ? BASES[i % 3].x : COURT_C.x, y: s === 'football' ? FOOT_MID.y + (i%3-1)*4 : s === 'baseball' ? BASES[i%3].y : COURT_C.y + (i%3-1)*3, yaw: team === 'A' ? 0 : Math.PI, home: { x: 0, y: 0 }, wait: 0, aim: 0 };
        bot.home = { x: bot.x, y: bot.y }; this.sportBots.push(bot); this.roster[s].set(id, team);
        const defaults: Record<Sport, string[]> = { football: ['QB','Center','WR','QB','Center','DB'], baseball: ['Pitcher','Catcher','First Base','Pitcher','Second Base','Outfield'], basket: ['Point Guard','Center','Shooting Guard','Point Guard','Center','Small Forward'] };
        this.roles[s].set(id, defaults[s][i]);
      }
    }
    this.say(enabled ? `${SPORT_NAME[s]}: bot fill enabled. Six computer players joined.` : `${SPORT_NAME[s]}: bot fill disabled.`, s);
    this.rosterChanged(s);
  }
  private start(id: number, s: Sport): void {
    if (this.stage(s) === 'play') return;
    const teams = [...this.roster[s].values()];
    if (!this.roster[s].has(id)) return void this.send(id, { type: 'pkEv', e: 'say', text: 'Join a team first.' });
    // A solo player can start a casual game without bot fill or a second human.
    // If both teams are represented, keep the normal competitive game flow.
    this.resetGame(s);
    this.setStage(s, 'play');
    if (s === 'football') {
      this.positionRoster('football');
      const hasA = teams.includes('A'), hasB = teams.includes('B');
      const winner: Team = hasA && hasB ? (this.rng() <= 0.5 ? 'A' : 'B') : hasA ? 'A' : 'B';
      this.say(`Coin toss: ${TEAM_NAME[winner]} win and choose to receive. Kickoff!`, s);
      this.kickoff(winner);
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
    if (m.mode === 'swing' || m.mode === 'pull' || m.mode === 'opposite') return void this.swing(id, p, m.mode);
    if (m.mode === 'fieldGoal') return void this.fieldGoal(id, p);
    if (m.mode === 'punt') return void this.punt(id, p);
    if (m.mode === 'footballAction') return void this.footballAction(id, p, !!mine);
    if (m.mode === 'block') return void this.blockAttempt(id, p);
    if (m.mode === 'jumpBlock') return void this.blockAttempt(id, p, true);
    if (!mine) return void this.steal(id, p);
    if (!this.cool(`t${id}`, 0.35)) return;
    const b = mine;
    const hand = { x: p.x + Math.cos(p.yaw) * 0.35, y: p.y + Math.sin(p.yaw) * 0.35, z: 1.45 };
    if (b.k === 'football' && this.fb.st === 'play' && !this.fb.live && !this.fb.kickoff && this.fb.snapper === id && m.mode !== 'snap') return;
    if (b.k === 'football' && this.fb.st === 'play' && !this.fb.live && !this.fb.kickoff && this.fb.snapper === id && m.mode === 'snap') {
      const foul = this.checkSnapFouls();
      if (foul) {
        const dir = this.fb.poss === 'A' ? 1 : -1;
        this.fb.los.x -= dir * 5; this.fb.fd = this.fb.los.x + dir * 12; this.fb.down = 1;
        this.prepareSnap(); this.say(foul, 'football');
        this.event('penalty', id, { sport: 'football', kind: foul.startsWith('False') ? 'falseStart' : 'offside' }); return;
      }
      const teammates = [...this.roster.football].filter(([pid, team]) => team === this.fb.poss && pid !== id).map(([pid]) => this.person(pid)).filter((v): v is ParkPerson => !!v);
      const qbs = teammates.filter(v => this.roles.football.get(v.id) === 'QB').sort((a,b) => Number(b.id >= 0) - Number(a.id >= 0));
      const qb = qbs[0] ?? teammates.sort((a,b) => (this.fb.poss === 'A' ? b.x-a.x : a.x-b.x))[0];
      const target = qb ? { x: qb.x, y: qb.y, z: 1.05 } : { x: p.x - (this.fb.poss === 'A' ? 1 : -1) * 2.5, y: p.y, z: 1.05 };
      const distance = Math.hypot(target.x - hand.x, target.y - hand.y);
      const v = launch(hand, target, Math.max(0.18, Math.min(0.7, distance / (8 + 12 * power))));
      b.h = 0; b.x = hand.x; b.y = hand.y; b.z = hand.z; b.by = id; b.at = this.clock; b.vx = v.vx; b.vy = v.vy; b.vz = v.vz; b.bounces = 0;
      this.fb.live = true; this.fb.air = true; this.fb.snapper = 0;
      this.event('snap', id, { sport: 'football', to: qb?.id ?? 0 });
      this.say(`${p.name} snaps the ball!`, 'football');
      return;
    }
    const dist = Math.hypot(tx - hand.x, ty - hand.y);
    if (b.k === 'baseball' && this.bb.st === 'play' && this.bb.phase === 'wait' && this.bb.pitcher === id && Math.hypot(p.x - MOUND.x, p.y - MOUND.y) < 3.2) return void this.pitch(id, b, hand, power);
    b.h = 0;
    b.x = hand.x;
    b.y = hand.y;
    b.z = hand.z;
    b.by = id;
    b.at = this.clock;
    b.bounces = 0;
    if (b.k === 'basket' && (m.mode === 'shoot' || m.mode === 'jumpShoot')) {
      const team = this.team(id, 'basket');
      const hoop = HOOPS[this.bk.st === 'play' && team ? team : nearestHoop(p.x, p.y)];
      const sd = Math.hypot(hoop.x - hand.x, hoop.y - hand.y);
      const s = shotTo({ x: hand.x, y: hand.y, z: 2.1 }, { x: hoop.x, y: hoop.y });
      b.z = 2.1;
      const err = 0.035 + 0.013 * sd + 0.14 * Math.abs(power - 0.55) + (m.mode === 'jumpShoot' ? 0.015 : 0);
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

  private footballAction(id: number, p: ParkPerson, carrying: boolean): void {
    if (this.fb.st !== 'play' || !this.fb.live) return;
    const ball = this.balls.football;
    if (carrying && ball.h === id) {
      // Z while carrying is a forward dive; it gains a short burst but still ends on contact.
      const dir = this.fb.poss === 'A' ? 1 : -1;
      this.event('dive', id, { sport: 'football' });
      this.endDown(ball, { id, name: p.name, x: p.x + dir * 1.5, y: p.y }, 'dives forward');
      return;
    }
    const myTeam = this.team(id, 'football');
    if (!myTeam) return;
    const carrier = ball.h ? this.person(ball.h) : null;
    if (carrier && this.team(ball.h, 'football') !== myTeam) {
      const d = Math.hypot(carrier.x - p.x, carrier.y - p.y);
      if (d <= 2.0) { this.endDown(ball, carrier, `is tackled by ${p.name}`); return; }
    }
    const victim = [...this.roster.football].filter(([pid, team]) => team !== myTeam && pid !== ball.h).map(([pid]) => this.person(pid)).filter((v): v is ParkPerson => !!v).sort((a,b) => Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
    if (victim && Math.hypot(victim.x-p.x,victim.y-p.y) <= 2.0) {
      this.say(`Pass interference (PI)! ${p.name} tackled ${victim.name} without the ball. 15-yard penalty.`, 'football');
      const dir=this.fb.poss==='A'?1:-1; this.fb.los.x=Math.max(FOOT.x0+1,Math.min(FOOT.x1-1,this.fb.los.x+dir*15)); this.fb.fd=this.fb.los.x+dir*12; this.fb.down=1; this.fb.live=false; this.fb.air=false; this.put(ball,this.fb.los.x,this.fb.los.y); this.event('penalty',id,{sport:'football',kind:'PI'});
    } else this.event('miss', id, { sport: 'football' });
  }
  private blockAttempt(id: number, p: ParkPerson, jump = false): void {
    this.event('blockAttempt', id, { sport: this.fb.st === 'play' ? 'football' : 'basket' });
    if (this.fb.st === 'play' && this.fb.air && this.team(id, 'football') && this.team(id, 'football') !== this.fb.poss) {
      const ball = this.balls.football;
      const dBall = Math.hypot(ball.x - p.x, ball.y - p.y);
      const receiver = [...this.roster.football].filter(([, t]) => t === this.fb.poss).map(([pid]) => this.person(pid)).filter((v): v is ParkPerson => !!v).sort((a,b) => Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
      if (dBall < (jump ? 2.4 : 1.7) && ball.z > .3 && ball.z < 3.2) {
        this.take(id, ball); this.fb.poss = this.team(id, 'football')!; this.fb.live = true; this.fb.air = false; this.fb.down = 1; this.fb.los = { x: ball.x, y: ball.y }; this.fb.fd = ball.x + (this.fb.poss === 'A' ? 12 : -12);
        this.say(`${p.name} breaks up the pass${jump ? ' with a leap' : ''}! Possession changes.`, 'football'); this.event('block', id, { sport: 'football' }); return;
      }
      if (receiver && Math.hypot(receiver.x-p.x,receiver.y-p.y) < 1.7) { this.say(`Pass interference on ${p.name}! 15-yard penalty and automatic first down.`, 'football'); this.fb.los.x += this.fb.poss === 'A' ? 15 : -15; this.fb.fd = this.fb.los.x + (this.fb.poss === 'A' ? 12 : -12); this.fb.down = 1; this.fb.air = false; this.fb.live = false; this.put(ball,this.fb.los.x,this.fb.los.y); this.event('penalty',id,{sport:'football',kind:'PI'}); return; }
    }
    if (this.fb.st === 'play' && this.fb.live && this.team(id,'football') && this.team(id,'football') !== this.fb.poss) {
      const receiver=[...this.roster.football].filter(([,t])=>t===this.fb.poss).map(([pid])=>this.person(pid)).filter((v):v is ParkPerson=>!!v).sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
      if(receiver && Math.hypot(receiver.x-p.x,receiver.y-p.y)<1.6) {
        this.say(`Pass interference on ${p.name}! 15-yard penalty and automatic first down.`, 'football');
        const dir=this.fb.poss==='A'?1:-1;this.fb.los.x=Math.max(FOOT.x0+1,Math.min(FOOT.x1-1,this.fb.los.x+dir*15));this.fb.fd=this.fb.los.x+dir*12;this.fb.down=1;this.fb.live=false;this.fb.air=false;this.put(this.balls.football,this.fb.los.x,this.fb.los.y);this.event('penalty',id,{sport:'football',kind:'PI'});return;
      }
    }
    if (this.bk.st === 'play' && this.team(id,'basket')) {
      const ball=this.balls.basket; const carrier=ball.h ? this.person(ball.h) : null;
      if (carrier && this.team(carrier.id,'basket') !== this.team(id,'basket') && Math.hypot(carrier.x-p.x,carrier.y-p.y) < (jump?2.4:1.5)) { this.take(id,ball); this.event('block',id,{sport:'basket'}); this.say(`${p.name} blocks the shot!`,'basket'); return; }
      if (!carrier && ball.z > .55 && Math.hypot(ball.x-p.x,ball.y-p.y) < (jump?2.1:1.4)) { this.take(id,ball); this.event('block',id,{sport:'basket'}); this.say(`${p.name} swats the ball out of the air!`,'basket'); return; }
    }
    this.event('miss', id);
  }

  private pitch(id: number, b: Ball, hand: { x: number; y: number; z: number }, power: number): void {
    const bb = this.bb;
    b.h = 0;
    b.x = hand.x;
    b.y = hand.y;
    b.z = 1.5;
    b.by = id;
    b.at = this.clock;
    b.bounces = 0;
    const aim = { x: DIA.hx + this.gauss(0.5) + (power - 0.5) * 0.3, y: DIA.hy + 0.3, z: 0.85 + this.gauss(0.45) };
    const v = launch(b, aim, 0.75 + (1 - power) * 0.3);
    b.vx = v.vx;
    b.vy = v.vy;
    b.vz = v.vz;
    bb.phase = 'pitch';
    bb.swung = false;
    this.event('throw', id, { k: 'baseball', pitch: 1 });
  }
  private swing(id: number, p: ParkPerson, style: unknown = 'swing'): void {
    const bb = this.bb;
    if (bb.st !== 'play') {
      // free batting: anyone at the plate may swing at a ball that comes by
      if (Math.hypot(p.x - BATTER_BOX.x, p.y - BATTER_BOX.y) > 2.6 || !this.cool(`w${id}`, 0.7)) return;
      this.freeSwing = { id, t: 0.55 };
      this.event('swing', id);
      return;
    }
    if (bb.batter !== id || !this.cool(`w${id}`, 0.6)) return;
    bb.swingT = style === 'swing' ? 0.42 : 0.58;
    (bb as Baseball & { swingStyle?: string }).swingStyle = style === 'pull' || style === 'opposite' ? style : 'normal';
    this.event('swing', id, { style });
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
    this.botsTick(dt);
    this.sportBotsTick(dt);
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

  private checkSnapFouls(): string | null {
    const f=this.fb, dir=f.poss==='A'?1:-1;
    for(const [id,t] of this.roster.football){const p=this.person(id);if(!p)continue;const ahead=dir*(p.x-f.los.x);
      if(t===f.poss && ahead>1.0 && id!==f.snapper)return `False start! ${p.name} moved before the snap. Five-yard penalty.`;
      if(t!==f.poss && ahead < -1.0)return `Offside! ${p.name} crossed the line early. Five-yard penalty.`;
    }
    return null;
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
      if (d > (air ? CATCH_R : PICK_R) || d >= bd) continue;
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
      if (!this.fb.live && !this.fb.air) return t === this.fb.poss && id === this.fb.snapper && this.fb.cool <= 0;
      return true;
    }
    if (b.k === 'basket') return !(this.bk.restrict && t !== this.bk.restrict);
    // baseball: only the fielding team handles the ball, and only once it is in play (the pitcher takes it at the mound)
    const fielding = this.bb.top ? 'B' : 'A';
    if (t !== fielding) return false;
    if (this.bb.phase === 'pitch') return false;
    if (this.bb.phase === 'wait') return id === this.bb.pitcher;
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
      const wasKickoff = f.kickoff;
      const wasLive = f.live;
      f.live = wasKickoff || wasLive; f.punt = false; f.kickoff = false; f.air = false;
      if (wasKickoff || (caught && t !== f.poss)) {
        f.los = { x: r2(b.x), y: r2(b.y) }; f.fd = b.x + (t === 'A' ? 12 : -12);
      }
      if (caught && t !== f.poss) {
        f.poss = t; f.try = false; f.down = 1;
        f.los = { x: r2(b.x), y: r2(b.y) }; f.fd = b.x + (t === 'A' ? 12 : -12);
        this.say(`${wasKickoff ? 'Kickoff recovered' : 'Intercepted'} by ${p.name}! ${TEAM_NAME[t]} take over.`, s);
      } else if (wasKickoff) this.say(`${p.name} fields the kickoff for ${TEAM_NAME[t]}.`, s);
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
  private footballTick(dt: number): void {
    const f = this.fb;
    const ball = this.balls.football;
    f.clock -= dt;
    if (f.clock <= 0 || f.a >= FOOT_WIN || f.b >= FOOT_WIN) return void this.finish('football', f.a, f.b);
    if (ball.h) {
      const holder = this.person(ball.h);
      const t = this.team(ball.h, 'football');
      if (!t || !holder) return;
      if (f.try && ((t === 'A' && holder.x > FOOT.goalRed) || (t === 'B' && holder.x < FOOT.goalBlue))) return void this.conversion(ball.h, t);
      if ((t === 'A' && holder.x > FOOT.goalRed) || (t === 'B' && holder.x < FOOT.goalBlue)) return void this.touchdown(ball.h, t);
      if ((t === 'A' && holder.x < FOOT.goalBlue) || (t === 'B' && holder.x > FOOT.goalRed)) {
        const scoring = other(t); if (scoring === 'A') f.a += 2; else f.b += 2;
        this.say(`SAFETY! ${TEAM_NAME[scoring]} score 2 points.`, 'football'); this.event('score', ball.h, { sport: 'football', team: scoring, pts: 2, safety: 1 });
        this.say(`${TEAM_NAME[scoring]} receive the safety free kick.`, 'football'); this.kickoff(scoring); return;
      }
      if (holder.y < FOOT.y0 || holder.y > FOOT.y1 || holder.x < FOOT.x0 || holder.x > FOOT.x1) return void this.endDown(ball, holder, 'steps out of bounds');
      // Football tackles are explicit: a defender must press Z. Merely touching the carrier does not end the play.
    } else if (f.air && (ball.bounces > 0 || resting(ball))) {
      f.air = false;
      if (f.kickoff) {
        f.kickoff=false; f.air=false;
        const touchback=(f.poss==='A' && ball.x<FOOT.goalBlue)||(f.poss==='B' && ball.x>FOOT.goalRed);
        const x=touchback?(f.poss==='A'?FOOT.x0+10:FOOT.x1-10):Math.max(FOOT.x0+1,Math.min(FOOT.x1-1,ball.x));
        f.los={x,y:FOOT_MID.y}; f.fd=x+(f.poss==='A'?12:-12); this.prepareSnap();
        this.say(touchback?`Touchback. ${TEAM_NAME[f.poss]} start at the 20-yard line.`:`Kickoff returned. ${TEAM_NAME[f.poss]} start at the ${Math.round(Math.abs(x-(f.poss==='A'?FOOT.goalBlue:FOOT.goalRed)))}-yard line.`, 'football');
      } else if (f.punt) {
        f.punt = false; f.poss = other(f.poss); f.down = 1;
        const touchback = (f.poss === 'A' && ball.x < FOOT.goalBlue) || (f.poss === 'B' && ball.x > FOOT.goalRed);
        const x = touchback ? (f.poss === 'A' ? FOOT.x0 + 10 : FOOT.x1 - 10) : Math.max(FOOT.x0 + 1, Math.min(FOOT.x1 - 1, ball.x));
        f.los = { x, y: FOOT_MID.y }; f.fd = x + (f.poss === 'A' ? 12 : -12); this.prepareSnap();
        this.say(touchback ? `Touchback. ${TEAM_NAME[f.poss]} ball at the 20.` : `Punt downed. ${TEAM_NAME[f.poss]} take over at the spot.`, 'football');
      } else { this.say('Incomplete pass.', 'football'); this.endDown(ball, { id: 0, name: '', x: f.los.x, y: f.los.y }, null); }
    }
  }
  private kickoff(receiving: Team): void {
    const f=this.fb, ball=this.balls.football; f.poss=receiving; f.down=1; f.live=false; f.air=true; f.punt=false; f.kickoff=true; f.try=false; f.snapper=0;
    f.los={...FOOT_MID}; f.fd=FOOT_MID.x+(receiving==='A'?12:-12);
    ball.h=0; ball.x=FOOT_MID.x; ball.y=FOOT_MID.y; ball.z=1.5; ball.by=0; ball.at=this.clock; ball.bounces=0;
    const target={x:receiving==='A'?FOOT.x0+7:FOOT.x1-7,y:FOOT_MID.y,z:.16}; const v=launch(ball,target,2.0); ball.vx=v.vx; ball.vy=v.vy; ball.vz=v.vz;
  }
  private touchdown(id: number, t: Team): void {
    const f = this.fb;
    const p = this.person(id)!;
    if (t === 'A') f.a += 6;
    else f.b += 6;
    this.say(`TOUCHDOWN! ${p.name} scores for ${TEAM_NAME[t]}. Red ${f.a}, Blue ${f.b}.`, 'football');
    this.event('score', id, { sport: 'football', team: t, pts: 6 });
    if (f.a >= FOOT_WIN || f.b >= FOOT_WIN) return;
    f.try = true; f.poss = t; f.down = 1; f.live = false; f.air = false; f.punt = false; f.kickoff = false;
    f.los = { x: t === 'A' ? FOOT.goalRed - 2 : FOOT.goalBlue + 2, y: FOOT_MID.y };
    f.fd = f.los.x + (t === 'A' ? 12 : -12); this.put(this.balls.football, f.los.x, f.los.y);
    this.say('Choose the two-point conversion: carry or pass into the end zone. Z to dive.', 'football');
  }
  private conversion(id: number, t: Team): void {
    const f = this.fb; const p = this.person(id); if (!p) return;
    if (t === 'A') f.a += 2; else f.b += 2;
    this.say(`TWO-POINT CONVERSION! ${p.name} scores. Red ${f.a}, Blue ${f.b}.`, 'football');
    this.event('score', id, { sport: 'football', team: t, pts: 2, conversion: 1 });
    this.kickoff(other(t));
  }
  private fieldGoal(id: number, p: ParkPerson): void {
    const f=this.fb, ball=this.balls.football, team=this.team(id,'football');
    if (f.st!=='play' || !f.live || !team || team!==f.poss || ball.h!==id) return;
    const goal=team==='A'?FOOT.goalRed:FOOT.goalBlue, distance=Math.abs(goal-p.x)+8;
    if (distance>38) { this.say('Field goal out of range. Try a punt instead.','football'); return; }
    const chance=Math.max(.18,.92-distance/48); const good=this.rng()<chance;
    ball.h=0; f.live=false; f.air=false; f.punt=false;
    f.poss=other(team); f.down=1; f.try=false;
    if (good) { if(team==='A')f.a+=3;else f.b+=3; this.say(`FIELD GOAL! ${TEAM_NAME[team]} add 3 points.`, 'football'); this.event('score',id,{sport:'football',team,pts:3,fieldGoal:1}); this.kickoff(other(team)); }
    else { this.say('Field goal is no good! Turnover on downs.','football'); f.los={x:p.x,y:p.y}; f.fd=f.los.x+(f.poss==='A'?12:-12); this.prepareSnap(); }
  }
  private punt(id: number, p: ParkPerson): void {
    const f=this.fb, ball=this.balls.football, team=this.team(id,'football');
    if(f.st!=='play'||!f.live||!team||team!==f.poss||ball.h!==id)return;
    const dir=team==='A'?1:-1, hand={x:p.x+Math.cos(p.yaw)*.35,y:p.y+Math.sin(p.yaw)*.35,z:1.5};
    ball.h=0;ball.x=hand.x;ball.y=hand.y;ball.z=hand.z;ball.by=id;ball.at=this.clock;ball.bounces=0;
    const v=launch(hand,{x:hand.x+dir*30,y:FOOT_MID.y,z:.2},2.1);ball.vx=v.vx;ball.vy=v.vy;ball.vz=v.vz;
    f.air=true;f.punt=true;f.live=false;this.say(`${p.name} punts the ball!`, 'football');this.event('punt',id,{sport:'football'});
  }
  private endDown(ball: Ball, at: { id: number; name: string; x: number; y: number }, why: string | null): void {
    const f = this.fb;
    if (f.try) { const scoring=f.poss; f.try=false; f.poss=other(scoring); f.down=1; f.live=false; f.air=false; f.los={...FOOT_MID}; f.fd=FOOT_MID.x+(f.poss==='A'?12:-12); this.prepareSnap(); this.say('Conversion stopped. The other team takes over at midfield.','football'); return; }
    const dir = f.poss === 'A' ? 1 : -1;
    const x = Math.max(FOOT.x0 + 0.5, Math.min(FOOT.x1 - 0.5, at.x));
    const y = Math.max(FOOT.y0 + 0.5, Math.min(FOOT.y1 - 0.5, at.y));
    f.live = false;
    f.air = false;
    f.snapper = 0;
    f.cool = 1.5;
    let text = why && at.name ? `${at.name} ${why}.` : '';
    if (dir * (x - f.fd) >= 0) {
      f.down = 1;
      f.fd = x + dir * 12;
      text += ' First down!';
    } else if (++f.down > 4) {
      f.poss = other(f.poss);
      f.down = 1;
      f.fd = x + (f.poss === 'A' ? 12 : -12);
      text += ' Turnover on downs.';
    }
    f.los = { x, y };
    this.put(ball, x, y);
    this.prepareSnap();
    this.say(`${text} ${TEAM_NAME[f.poss]} ball, down ${f.down}.`.trim(), 'football');
    this.event('down', at.id);
  }

  // ------------------------------------------------------------------ baseball
  /** Batting order is the order players joined the team, never their fielding position. */
  private idsOf(t: Team): number[] {
    return [...this.roster.baseball].filter(([, x]) => x === t).map(([id]) => id);
  }
  private bbRoles(): void {
    const bb = this.bb;
    const batTeam: Team = bb.top ? 'A' : 'B';
    const fld = this.idsOf(other(batTeam));
    if (!fld.includes(bb.pitcher) || this.roles.baseball.get(bb.pitcher) !== 'Pitcher') {
      // In a no-bot solo game, let the same player pitch and bat rather than blocking the game.
      bb.pitcher = fld.find(id => this.roles.baseball.get(id) === 'Pitcher') ?? fld[0] ?? bb.batter;
    }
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
    if (!fld.includes(bb.pitcher) || this.roles.baseball.get(bb.pitcher) !== 'Pitcher') bb.pitcher = fld.find(id => this.roles.baseball.get(id) === 'Pitcher') ?? fld[0] ?? 0;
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
      if (bb.swingT > 0 && Math.abs(ball.x - DIA.hx) < 1.1 && Math.abs(ball.y - (DIA.hy + 0.3)) < 1.3 && ball.z > 0.2 && ball.z < 1.95 && !bb.swung) {
        bb.swung = true;
        this.hit(bb.batter, ball);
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
  private bat(id: number, ball: Ball): void {
    const dy = ball.y - (DIA.hy + 0.3);
    const dx = ball.x - DIA.hx;
    const timing = Math.max(-1, Math.min(1, dy / 0.9));
    const style = (this.bb as Baseball & { swingStyle?: string }).swingStyle ?? 'normal';
    const timingQuality = 1 - Math.min(1, Math.abs(timing));
    const baseAngle = Math.PI / 2 + (style === 'pull' ? -0.48 : style === 'opposite' ? 0.48 : 0);
    const ang = baseAngle + timing * 0.38 - dx * 0.18 + this.gauss(0.07);
    const sp = 9 + 17 * timingQuality * (1 - Math.min(1, Math.abs(dx) / 1.1)) + this.rng() * 2;
    const elev = Math.max(0.05, 0.05 + ((ball.z - 0.3) / 1.4) * 0.85 + this.gauss(0.1));
    ball.vx = Math.cos(ang) * Math.cos(elev) * sp;
    ball.vy = Math.sin(ang) * Math.cos(elev) * sp;
    ball.vz = Math.sin(elev) * sp;
    ball.by = id;
    ball.at = this.clock;
    ball.bounces = 0;
  }
  private hit(id: number, ball: Ball): void {
    const bb = this.bb;
    this.bat(id, ball);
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
    const pp = this.person(bb.pitcher);
    const back = !!pp && ball.h === bb.pitcher && Math.hypot(pp.x - MOUND.x, pp.y - MOUND.y) < 3.2;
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
    const humans = [...this.members].map((id) => this.who(id)).filter((p): p is ParkPerson => !!p);
    for (const bot of this.bots) {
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
      const willing = humans.filter((h) => this.samPlayers.has(h.id));
      if (!willing.length) { goTo(bot.home.x, bot.home.y, 2.4); continue; }
      const nearest = willing.reduce((a, b) => (Math.hypot(a.x - bot.x, a.y - bot.y) < Math.hypot(b.x - bot.x, b.y - bot.y) ? a : b));
      if (ball.h === bot.id) {
        // throw it back to the nearest person, once there is a good gap between us
        const d = Math.hypot(nearest.x - bot.x, nearest.y - bot.y);
        if (d < 9) goTo(bot.x - (nearest.x - bot.x), bot.y - (nearest.y - bot.y), 3.2);
        else face(nearest.x, nearest.y);
        if (d >= 8 && bot.wait <= 0) {
          bot.wait = 0.8;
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

  /** Role-aware bots chase live balls, cover positions, pass, tackle, pitch and field. */
  private sportBotsTick(dt: number): void {
    const move=(b:Bot,x:number,y:number,speed=2.5)=>{const dx=x-b.x,dy=y-b.y,d=Math.hypot(dx,dy);if(d>.14){const k=Math.min(1,speed*Math.min(dt,1/20)/d);b.x+=dx*k;b.y+=dy*k;b.yaw=Math.atan2(dy,dx);}};
    const landing=(v:Ball)=>{const disc=v.vz*v.vz+19.6*(v.z-BALL_R[v.k]);const t=Math.max(0,(v.vz+Math.sqrt(Math.max(0,disc)))/9.8);return{x:v.x+v.vx*t*.9,y:v.y+v.vy*t*.9};};
    for(const b of this.sportBots){
      const s=SPORTS.find(x=>this.roster[x].has(b.id));if(!s||this.stage(s)!=='play')continue;
      const team=this.team(b.id,s)!,ball=this.ballOf(s),holder=ball.h?this.person(ball.h):null,own=!!holder&&this.team(holder.id,s)===team;
      const aim=ball.z>.35||Math.hypot(ball.vx,ball.vy)>1.5?landing(ball):{x:ball.x,y:ball.y},role=this.roles[s].get(b.id)??'';
      if(s==='football'){
        const f=this.fb,dir=team==='A'?1:-1,off=team===f.poss;
        if(!f.live&&!f.air&&!f.kickoff){
          if(off&&b.id===f.snapper){move(b,ball.x,ball.y,2.8);if(ball.h===b.id&&this.cool('botsnap'+b.id,2.4))this.act(b.id,b,{a:'act',mode:'snap',power:.65});}
          else if(off&&role==='QB')move(b,f.los.x-dir*3.2,f.los.y);
          else{const lane=(Math.abs(b.id)%3)-1;move(b,f.los.x+(off?-dir*.3:dir*1.8),f.los.y+lane*(role==='WR'?8:4));}
        }else if(ball.h===b.id){
          if(f.live&&role==='QB'){
            const rec=[...this.roster.football].filter(([id,t])=>t===team&&id!==b.id&&['WR','RB','DB'].includes(this.roles.football.get(id)??'')).map(([id])=>this.person(id)).filter((p):p is ParkPerson=>!!p).sort((x,y)=>Math.hypot(x.x-b.x,x.y-b.y)-Math.hypot(y.x-b.x,y.y-b.y))[0];
            if(rec&&this.cool('botpass'+b.id,3.8))this.act(b.id,b,{a:'act',power:.68,tx:rec.x+dir*3,ty:rec.y});
            else move(b,team==='A'?FOOT.goalRed-1:FOOT.goalBlue+1,b.y,2.8);
          }else if(f.live)move(b,team==='A'?FOOT.goalRed-1:FOOT.goalBlue+1,b.y,2.8);
        }else if(holder&&!own){
          move(b,holder.x,holder.y,3.0);if(Math.hypot(holder.x-b.x,holder.y-b.y)<1.8&&this.cool('bottackle'+b.id,1.25))this.footballAction(b.id,b,false);
        }else if(holder&&own){const lane=(Math.abs(b.id)%3)-1;move(b,holder.x+dir*(role==='WR'?8:4.5),holder.y+lane*4);}
        else if(f.live||f.air||f.kickoff)move(b,aim.x,aim.y,3.0);
        else{const lane=(Math.abs(b.id)%3)-1;move(b,f.los.x+(off?-dir*2:dir*2),f.los.y+lane*4);}
      }else if(s==='basket'){
        if(ball.h===b.id){const hoop=HOOPS[team],d=Math.hypot(hoop.x-b.x,hoop.y-b.y);
          const mate=[...this.roster.basket].filter(([id,t])=>t===team&&id!==b.id).map(([id])=>this.person(id)).filter((p):p is ParkPerson=>!!p).sort((x,y)=>Math.hypot(hoop.x-x.x,hoop.y-x.y)-Math.hypot(hoop.x-y.x,hoop.y-y.y))[0];
          if(d<14&&this.cool('botshot'+b.id,3.2))this.act(b.id,b,{a:'act',mode:'shoot',power:.58,tx:hoop.x,ty:hoop.y});
          else if(mate&&d>18&&Math.hypot(hoop.x-mate.x,hoop.y-mate.y)+5<d&&this.cool('botpass'+b.id,4.2))this.act(b.id,b,{a:'act',power:.58,tx:mate.x,ty:mate.y});
          else move(b,hoop.x-(team==='A'?2:-2),hoop.y,2.6);
        }else if(!ball.h)move(b,aim.x,aim.y,2.9);
        else if(!own){move(b,holder!.x,holder!.y,2.8);if(Math.hypot(holder!.x-b.x,holder!.y-b.y)<1.4&&this.cool('botsteal'+b.id,1.7))this.steal(b.id,b);}
        else{const lane=(Math.abs(b.id)%3)-1;move(b,holder!.x+(team==='A'?1:-1)*5,holder!.y+lane*4.5);}
      }else{
        const batting:Team=this.bb.top?'A':'B',fielding=other(batting);
        if(this.bb.batter===b.id){move(b,BATTER_BOX.x,BATTER_BOX.y,2.6);if(this.bb.phase==='pitch'&&ball.z>.25&&ball.z<1.9&&ball.y>DIA.hy+.25&&ball.y<DIA.hy+2.4&&Math.abs(ball.x-DIA.hx)<1.3&&this.cool('botswing'+b.id,.8))this.swing(b.id,b,'swing');}
        else if(this.bb.pitcher===b.id&&this.bb.phase==='wait'){move(b,MOUND.x,MOUND.y,2.8);if(ball.h===b.id&&this.cool('botpitch'+b.id,2.8))this.pitch(b.id,ball,{x:b.x,y:b.y,z:1.5},.58);}
        else if(this.bb.runners.some(r=>r.id===b.id)){const r=this.bb.runners.find(r=>r.id===b.id)!,base=BASES[Math.min(3,r.last)];move(b,base.x,base.y,2.9);}
        else if(team===fielding){
          if(this.bb.phase==='live'&&ball.h===b.id){const r=this.bb.runners.filter(r=>r.forced).sort((x,y)=>y.last-x.last)[0]??this.bb.runners[0],base=r?BASES[Math.min(3,r.last)]:MOUND;if(this.cool('botfieldthrow'+b.id,2.5))this.act(b.id,b,{a:'act',power:.62,tx:base.x,ty:base.y});}
          else{const fs=[...this.roster.baseball].filter(([,t])=>t===team).map(([id])=>this.person(id)).filter((p):p is ParkPerson=>!!p),chaser=fs.slice().sort((x,y)=>Math.hypot(x.x-aim.x,x.y-aim.y)-Math.hypot(y.x-aim.x,y.y-aim.y))[0];
            const spots:Record<string,{x:number;y:number}>={Pitcher:MOUND,Catcher:{x:DIA.hx,y:DIA.hy-3},'First Base':BASES[0],'Second Base':{x:(BASES[1].x+BASES[2].x)/2,y:(BASES[1].y+BASES[2].y)/2},Shortstop:{x:DIA.hx-7,y:DIA.hy+13},Outfield:{x:DIA.hx+(Math.abs(b.id)%2?17:-17),y:DIA.hy+25}},spot=spots[role]??spots['First Base'];
            if(this.bb.phase==='live'&&!ball.h&&chaser?.id===b.id)move(b,aim.x,aim.y,3.0);else move(b,spot.x,spot.y,2.2);}
        }else move(b,b.home.x,b.home.y,2.8);
      }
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
      bots: [...this.bots, ...this.sportBots].map((b) => [b.id, b.name, n(b.x), n(b.y), n(b.yaw)]),
      sam: [...this.samPlayers],
      botFill: { ...this.botFill },
      roster: Object.fromEntries(SPORTS.map((s) => [s, [...this.roster[s]]])),
      roles: Object.fromEntries(SPORTS.map((s) => [s, [...this.roles[s]]])),
      football: { st: this.fb.st, a: this.fb.a, b: this.fb.b, poss: this.fb.poss, down: this.fb.down, fd: n(this.fb.fd), clock: Math.max(0, Math.ceil(this.fb.clock)), live: this.fb.live, try: this.fb.try, kickoff: this.fb.kickoff, snapper: this.fb.snapper, msg: this.msgs.football },
      baseball: { st: this.bb.st, a: this.bb.a, b: this.bb.b, inning: this.bb.inning, top: this.bb.top, outs: this.bb.outs, balls: this.bb.balls, strikes: this.bb.strikes, phase: this.bb.phase, batter: this.bb.batter, pitcher: this.bb.pitcher, battingOrder: { A: this.idsOf('A'), B: this.idsOf('B') }, runners: this.bb.runners.map((r) => [r.id, r.last]), msg: this.msgs.baseball },
      basket: { st: this.bk.st, a: this.bk.a, b: this.bk.b, clock: Math.max(0, Math.ceil(this.bk.clock)), restrict: this.bk.restrict, msg: this.msgs.basket },
    });
  }
}
