// Lucky Strike Casino, server side: every table is shared by everybody in the building. The server shuffles, deals, runs the clocks and
// pays out; clients only say what they do (sit, bet, hit, fold...). Chips at a table are the player's buy-in; they take what is left
// when they stand up. House players (bots) keep hold'em tables playable when you are alone.
import { freshDeck, handValue, isBlackjack, roulettePay, spinWheel, type BjResult, type Card, type Rnd, type RouletteBet } from '../watch/casino';
import { TABLES, tableById, type TableDef } from '../watch/casinoTables';
import { bestScore, categoryOf, holdemAct, holdemStart, legal, pot, type Hand } from '../watch/holdem';

type Send = (id: number, m: Record<string, unknown>) => void;
const BOT_NAMES = ['Rico', 'Mei', 'Otto', 'Priya', 'Gus', 'Noor'];
const BET_TIME = 12;
const TURN_TIME = 15;
const HOLD_TIME = 25;

interface Seat {
  id: number;
  name: string;
  stack: number;
  bot: boolean;
  leaving: boolean;
  // blackjack
  bet: number;
  last: number;
  cards: Card[];
  st: 'idle' | 'wait' | 'play' | 'stand' | 'bust' | 'bj' | 'done';
  doubled: boolean;
  res?: BjResult;
  pay: number;
  // roulette
  bets: RouletteBet[];
  back: number;
  // hold'em
  think: number;
}
const newSeat = (id: number, name: string, stack: number, bot = false): Seat => ({ id, name, stack, bot, leaving: false, bet: 0, last: 0, cards: [], st: 'idle', doubled: false, pay: 0, bets: [], back: 0, think: 0 });

abstract class Table {
  seats: Array<Seat | null>;
  constructor(readonly def: TableDef, protected rnd: Rnd, protected emit: (m: Record<string, unknown>) => void, protected to: (id: number, m: Record<string, unknown>) => void) {
    this.seats = Array.from({ length: def.seats }, () => null);
  }
  humans(): Seat[] { return this.seats.filter((s): s is Seat => !!s && !s.bot); }
  seatOf(id: number): number { return this.seats.findIndex((s) => s?.id === id); }
  log(text: string): void { this.emit({ k: 'log', t: this.def.id, text }); }
  abstract snap(): Record<string, unknown>;
  abstract tick(dt: number): void;
  abstract stand(id: number): void;
  abstract busy(): boolean;
  /** Chips changed for a seated person: tell their client. */
  sync(s: Seat): void { if (!s.bot) this.to(s.id, { k: 'stack', t: this.def.id, stack: Math.floor(s.stack) }); }
  push(): void { this.emit(this.snap()); }
  sit(id: number, name: string, k: number, buy: number): string {
    const d = this.def;
    if (!Number.isInteger(k) || k < 0 || k >= d.seats) return 'No such seat.';
    if (this.seatOf(id) >= 0) return 'You are already seated here.';
    if (!Number.isFinite(buy) || buy < d.buyMin || buy > d.buyMax) return `Buy in for between $${d.buyMin.toLocaleString('en-US')} and $${d.buyMax.toLocaleString('en-US')}.`;
    const there = this.seats[k];
    if (there && !(there.bot && !this.busy())) return there.bot ? 'Wait for the hand to finish.' : 'That seat is taken.';
    this.seats[k] = newSeat(id, name, Math.floor(buy));
    this.after(k);
    this.push();
    return '';
  }
  after(_k: number): void {}
  top(id: number, add: number): string {
    const s = this.seats[this.seatOf(id)];
    if (!s) return 'You are not seated.';
    if (this.busy() && this.inPlay(s)) return 'Wait until the hand is over.';
    if (!Number.isFinite(add) || add <= 0 || s.stack + add > this.def.buyMax) return `The most you can have here is $${this.def.buyMax.toLocaleString('en-US')}.`;
    s.stack += Math.floor(add);
    this.sync(s);
    this.push();
    return '';
  }
  abstract inPlay(s: Seat): boolean;
  /** Remove a seat now and hand back the chips. */
  remove(k: number): void {
    const s = this.seats[k];
    if (!s) return;
    this.seats[k] = null;
    if (!s.bot) this.to(s.id, { k: 'cash', t: this.def.id, amount: Math.floor(s.stack) });
  }
}

// ------------------------------------------------------------------ blackjack
class Blackjack extends Table {
  ph: 'bet' | 'play' | 'dealer' | 'pay' = 'bet';
  left = -1;
  shoe: Card[] = [];
  dealer: Card[] = [];
  turn = -1;
  hidden = true;
  wait = 0;
  snap(): Record<string, unknown> {
    return {
      type: 'cas', k: 't', t: this.def.id, g: 'bj', ph: this.ph, left: this.left < 0 ? null : Math.ceil(this.left), turn: this.turn,
      dealer: this.dealer.map((c, i) => (this.hidden && i === 1 ? null : c)),
      dv: this.hidden ? (this.dealer.length ? handValue([this.dealer[0]]).total : 0) : handValue(this.dealer).total,
      seats: this.seats.map((s) => (s ? { id: s.id, name: s.name, stack: Math.floor(s.stack), bet: s.bet, last: s.last, cards: s.cards, v: s.cards.length ? handValue(s.cards).total : 0, st: s.st, res: s.res, pay: s.pay } : null)),
    };
  }
  busy(): boolean { return this.ph !== 'bet'; }
  inPlay(s: Seat): boolean { return s.bet > 0 && s.st !== 'idle'; }
  bet(id: number, amt: number): string {
    const k = this.seatOf(id);
    const s = this.seats[k];
    if (!s) return 'You are not seated.';
    if (this.ph !== 'bet') return 'Wait for the next hand.';
    if (!Number.isFinite(amt) || amt < 0) return 'Bad bet.';
    amt = Math.floor(amt);
    if (amt !== 0 && (amt < this.def.min || amt > this.def.max)) return `Bets here run from $${this.def.min.toLocaleString('en-US')} to $${this.def.max.toLocaleString('en-US')}.`;
    if (amt - s.bet > s.stack) return 'You do not have the chips.';
    s.stack -= amt - s.bet;
    s.bet = amt;
    if (amt) s.last = amt;
    if (amt && this.left < 0) this.left = BET_TIME;
    if (!this.seats.some((q) => q && q.bet > 0)) this.left = -1;
    this.sync(s);
    this.push();
    return '';
  }
  act(id: number, m: string): string {
    const k = this.seatOf(id);
    const s = this.seats[k];
    if (!s || this.ph !== 'play' || this.turn !== k) return 'Not your turn.';
    if (m === 'hit') {
      s.cards.push(this.shoe.pop()!);
      const v = handValue(s.cards).total;
      if (v > 21) s.st = 'bust';
      else if (v === 21) s.st = 'stand';
    } else if (m === 'stand') s.st = 'stand';
    else if (m === 'double') {
      if (s.cards.length !== 2 || s.stack < s.bet) return 'You cannot double now.';
      s.stack -= s.bet;
      s.bet *= 2;
      s.doubled = true;
      s.cards.push(this.shoe.pop()!);
      s.st = handValue(s.cards).total > 21 ? 'bust' : 'stand';
      this.sync(s);
    } else return 'Hit, stand or double.';
    this.left = TURN_TIME;
    this.next();
    this.push();
    return '';
  }
  private deal(): void {
    if (this.shoe.length < 80) {
      this.shoe = [];
      for (let i = 0; i < 6; i++) this.shoe.push(...freshDeck(this.rnd));
      for (let i = this.shoe.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.shoe[i], this.shoe[j]] = [this.shoe[j], this.shoe[i]]; }
    }
    this.dealer = [];
    this.hidden = true;
    for (const s of this.seats) if (s) { s.cards = []; s.res = undefined; s.pay = 0; s.doubled = false; s.st = s.bet > 0 ? 'wait' : 'idle'; }
    for (let r = 0; r < 2; r++) {
      for (const s of this.seats) if (s && s.bet > 0) s.cards.push(this.shoe.pop()!);
      this.dealer.push(this.shoe.pop()!);
    }
    for (const s of this.seats) if (s && s.bet > 0 && isBlackjack(s.cards)) s.st = 'bj';
    this.ph = 'play';
    this.turn = -1;
    if (isBlackjack(this.dealer)) { this.hidden = false; return this.settle(); }
    this.next();
  }
  private next(): void {
    for (let k = this.turn + 1; k < this.seats.length; k++) {
      const s = this.seats[k];
      if (s && (s.st === 'wait' || s.st === 'play')) {
        s.st = 'play';
        this.turn = k;
        this.left = TURN_TIME;
        if (s.leaving) { s.st = 'stand'; continue; }
        return;
      }
    }
    this.turn = -1;
    this.ph = 'dealer';
    this.hidden = false;
    this.wait = 1;
    this.left = -1;
  }
  private settle(): void {
    const d = handValue(this.dealer).total;
    const dBj = isBlackjack(this.dealer);
    for (const s of this.seats) {
      if (!s || s.bet <= 0 || s.st === 'idle') continue;
      const p = handValue(s.cards).total;
      let res: BjResult;
      if (s.st === 'bj') res = dBj ? 'push' : 'blackjack';
      else if (dBj) res = 'lose';
      else if (p > 21) res = 'bust';
      else res = d > 21 || p > d ? 'win' : p === d ? 'push' : 'lose';
      s.res = res;
      s.pay = res === 'blackjack' ? Math.floor(s.bet * 2.5) : res === 'win' ? s.bet * 2 : res === 'push' ? s.bet : 0;
      s.stack += s.pay;
      this.sync(s);
    }
    this.ph = 'pay';
    this.wait = 6;
    this.left = -1;
    this.push();
  }
  tick(dt: number): void {
    if (this.ph === 'bet' && this.left >= 0) {
      this.left -= dt;
      if (this.left <= 0) {
        this.left = -1;
        this.deal();
        this.push();
      }
    } else if (this.ph === 'play') {
      this.left -= dt;
      if (this.left <= 0 && this.turn >= 0) {
        const s = this.seats[this.turn];
        if (s) s.st = 'stand';
        this.next();
        this.push();
      }
    } else if (this.ph === 'dealer') {
      this.wait -= dt;
      if (this.wait <= 0) {
        const live = this.seats.some((s) => s && s.bet > 0 && (s.st === 'stand' || s.st === 'play') );
        if (live && handValue(this.dealer).total < 17) { this.dealer.push(this.shoe.pop()!); this.wait = 0.9; this.push(); }
        else this.settle();
      }
    } else if (this.ph === 'pay') {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.ph = 'bet';
        this.left = -1;
        this.dealer = [];
        this.hidden = true;
        for (let k = 0; k < this.seats.length; k++) {
          const s = this.seats[k];
          if (!s) continue;
          s.cards = []; s.bet = 0; s.st = 'idle'; s.res = undefined; s.pay = 0;
          if (s.leaving) this.remove(k);
        }
        this.push();
      }
    }
  }
  stand(id: number): void {
    const k = this.seatOf(id);
    const s = this.seats[k];
    if (!s) return;
    if (this.ph === 'bet') { s.stack += s.bet; s.bet = 0; this.remove(k); if (!this.seats.some((q) => q && q.bet > 0)) this.left = -1; this.push(); return; }
    if (s.bet === 0) { this.remove(k); this.push(); return; }
    s.leaving = true;
    if (this.ph === 'play' && this.turn === k) { s.st = 'stand'; this.next(); }
    this.push();
  }
}

// ------------------------------------------------------------------ roulette
class Roulette extends Table {
  ph: 'bet' | 'spin' | 'pay' = 'bet';
  left = -1;
  n = -1;
  hist: number[] = [];
  wait = 0;
  snap(): Record<string, unknown> {
    return {
      type: 'cas', k: 't', t: this.def.id, g: 'rl', ph: this.ph, left: this.left < 0 ? null : Math.ceil(this.left), n: this.ph === 'bet' ? -1 : this.n, hist: this.hist,
      seats: this.seats.map((s) => (s ? { id: s.id, name: s.name, stack: Math.floor(s.stack), bets: s.bets, back: s.back } : null)),
    };
  }
  busy(): boolean { return this.ph !== 'bet'; }
  inPlay(s: Seat): boolean { return s.bets.length > 0; }
  private staked(s: Seat): number { return s.bets.reduce((a, b) => a + b.chip, 0); }
  bet(id: number, b: unknown): string {
    const s = this.seats[this.seatOf(id)];
    if (!s) return 'You are not seated.';
    if (this.ph !== 'bet') return 'Wait for the next spin.';
    const x = b as { t?: string; n?: number; chip?: number };
    if (!x || typeof x.chip !== 'number' || !this.def.chips.includes(x.chip)) return 'Pick a chip.';
    let bet: RouletteBet;
    if (x.t === 'num' && Number.isInteger(x.n) && x.n! >= 0 && x.n! <= 36) bet = { t: 'num', n: x.n!, chip: x.chip };
    else if ((x.t === 'dozen' || x.t === 'col') && (x.n === 1 || x.n === 2 || x.n === 3)) bet = { t: x.t, n: x.n, chip: x.chip };
    else if (x.t === 'red' || x.t === 'black' || x.t === 'odd' || x.t === 'even' || x.t === 'low' || x.t === 'high') bet = { t: x.t, chip: x.chip };
    else return 'Bad bet.';
    if (this.staked(s) + bet.chip > s.stack + this.staked(s)) return 'You do not have the chips.';
    if (bet.chip > s.stack) return 'You do not have the chips.';
    const same = s.bets.find((q) => q.t === bet.t && (q as { n?: number }).n === (bet as { n?: number }).n);
    if ((same?.chip ?? 0) + bet.chip > this.def.max) return `The most on one bet is $${this.def.max.toLocaleString('en-US')}.`;
    s.stack -= bet.chip;
    if (same) same.chip += bet.chip; else s.bets.push(bet);
    if (this.left < 0) this.left = 20;
    this.sync(s);
    this.push();
    return '';
  }
  clear(id: number): string {
    const s = this.seats[this.seatOf(id)];
    if (!s || this.ph !== 'bet') return 'Too late.';
    s.stack += this.staked(s);
    s.bets = [];
    if (!this.seats.some((q) => q && q.bets.length)) this.left = -1;
    this.sync(s);
    this.push();
    return '';
  }
  tick(dt: number): void {
    if (this.ph === 'bet' && this.left >= 0) {
      this.left -= dt;
      if (this.left <= 0) {
        this.left = -1;
        if (!this.seats.some((s) => s && s.bets.length)) return;
        this.n = spinWheel(this.rnd);
        this.ph = 'spin';
        this.wait = 7;
        this.push();
      }
    } else if (this.ph === 'spin') {
      this.wait -= dt;
      if (this.wait <= 0) {
        for (const s of this.seats) if (s) {
          s.back = s.bets.reduce((a, b) => a + roulettePay(b, this.n), 0);
          s.stack += s.back;
          this.sync(s);
        }
        this.hist = [this.n, ...this.hist].slice(0, 10);
        this.ph = 'pay';
        this.wait = 6;
        this.push();
      }
    } else if (this.ph === 'pay') {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.ph = 'bet';
        for (let k = 0; k < this.seats.length; k++) {
          const s = this.seats[k];
          if (!s) continue;
          s.bets = []; s.back = 0;
          if (s.leaving) this.remove(k);
        }
        this.push();
      }
    }
  }
  stand(id: number): void {
    const k = this.seatOf(id);
    const s = this.seats[k];
    if (!s) return;
    if (this.ph === 'bet') { s.stack += this.staked(s); s.bets = []; this.remove(k); this.push(); return; }
    s.leaving = true;
    this.push();
  }
}

// ------------------------------------------------------------------ texas hold'em
class Holdem extends Table {
  ph: 'wait' | 'hand' | 'show' = 'wait';
  hand: Hand | null = null;
  /** Hand player index -> table seat is in hand.players[i].seat. */
  button = -1;
  timer = 0;
  left = 0;
  holes = new Map<number, Card[]>();
  nextBot = -1;
  snap(): Record<string, unknown> {
    const h = this.hand;
    const dealt = new Map<number, number>();
    h?.players.forEach((p, i) => dealt.set(p.seat, i));
    const L = h ? legal(h) : null;
    const shown = h?.result?.shown ?? [];
    return {
      type: 'cas', k: 't', t: this.def.id, g: 'hold', ph: this.ph, left: this.ph === 'hand' ? Math.ceil(this.left) : null, street: h?.street ?? null,
      board: h?.board ?? [], pot: h ? pot(h) : 0, button: h ? h.players[h.button].seat : this.button, toAct: h && h.toAct >= 0 ? h.players[h.toAct].seat : -1,
      cur: h?.currentBet ?? 0, legal: L, result: h?.result ?? null,
      seats: this.seats.map((s, k) => {
        if (!s) return null;
        const p = h && dealt.has(k) ? h.players[dealt.get(k)!] : null;
        const sh = shown.find((x) => x.seat === k);
        return { id: s.id, name: s.name, bot: s.bot, stack: Math.floor(p ? p.stack : s.stack), bet: p?.bet ?? 0, folded: p?.folded ?? false, allIn: p?.allIn ?? false, in: !!p, cards: sh ? sh.cards : null, hand: sh?.name ?? null };
      }),
    };
  }
  busy(): boolean { return this.ph === 'hand'; }
  inPlay(s: Seat): boolean { return !!this.hand && this.ph === 'hand' && this.hand.players.some((p) => p.seat === this.seats.indexOf(s)); }
  after(k: number): void {
    // a person sitting down: make sure there is somebody to play against
    if (this.ph === 'wait') this.timer = Math.min(this.timer || 4, 4);
    void k;
  }
  private funded(): number[] {
    return this.seats.map((s, k) => (s && s.stack >= this.def.blinds![1] ? k : -1)).filter((k) => k >= 0);
  }
  private manageBots(): void {
    const humans = this.humans().filter((s) => !s.leaving).length;
    const bots = this.seats.map((s, k) => (s?.bot ? k : -1)).filter((k) => k >= 0);
    const want = humans > 0 ? Math.max(0, 3 - humans) : 0;
    for (let i = bots.length - 1; i >= want && i >= 0; i--) this.seats[bots[i]] = null;
    let have = this.seats.filter((s) => s?.bot).length;
    for (let k = this.seats.length - 1; k >= 0 && have < want; k--) {
      if (this.seats[k]) continue;
      const name = BOT_NAMES.find((n) => !this.seats.some((s) => s?.name === n)) ?? 'House';
      this.seats[k] = newSeat(this.nextBot--, name, this.def.buyMin, true);
      have++;
    }
    for (const s of this.seats) if (s?.bot && s.stack < this.def.blinds![1] * 12) s.stack = this.def.buyMin;
  }
  private start(): void {
    this.manageBots();
    const ks = this.funded();
    if (ks.length < 2) { this.ph = 'wait'; this.timer = 3; this.hand = null; if (this.seats.some((q) => q && !q.bot)) this.push(); return; }
    // the button moves to the next funded seat
    let b = ks.find((k) => k > this.button);
    if (b === undefined) b = ks[0];
    this.button = b;
    this.hand = holdemStart(ks.map((k) => ({ seat: k, stack: Math.floor(this.seats[k]!.stack) })), ks.indexOf(b), this.def.blinds![0], this.def.blinds![1], this.rnd);
    for (const p of this.hand.players) { this.holes.set(p.seat, p.cards); const s = this.seats[p.seat]!; if (!s.bot) this.to(s.id, { type: 'cas', k: 'hole', t: this.def.id, cards: p.cards }); }
    this.ph = 'hand';
    this.arm();
    this.syncAll();
    this.log(`New hand. ${this.seats[b]!.name} has the button.`);
    this.push();
  }
  private arm(): void {
    const h = this.hand!;
    const s = h.toAct >= 0 ? this.seats[h.players[h.toAct].seat] : null;
    this.left = s?.bot ? 99 : HOLD_TIME;
    if (s?.bot) s.think = 1.1 + this.rnd() * 1.6;
  }
  private syncAll(): void {
    const h = this.hand;
    if (!h) return;
    for (const p of h.players) { const s = this.seats[p.seat]; if (s) { s.stack = p.stack; this.sync(s); } }
  }
  act(id: number, m: string, to?: number): string {
    const k = this.seatOf(id);
    if (k < 0 || !this.hand || this.ph !== 'hand') return 'Not your turn.';
    return this.play(k, m === 'fold' || m === 'check' || m === 'call' || m === 'allin' ? { m } : { m: 'raise', to: Number(to) });
  }
  private play(k: number, a: Parameters<typeof holdemAct>[2]): string {
    const h = this.hand!;
    const before = h.street;
    const name = this.seats[k]!.name;
    const call = legal(h)?.call ?? 0;
    const err = holdemAct(h, k, a);
    if (err) return err;
    this.log(a.m === 'fold' ? `${name} folded.` : a.m === 'check' ? `${name} checked.` : a.m === 'call' ? `${name} called ${call}.` : a.m === 'allin' ? `${name} went all in.` : `${name} raised to ${(a as { to: number }).to}.`);
    this.syncAll();
    if (h.street === 'show') return this.finish();
    if (h.street !== before) this.log(h.street === 'flop' ? 'The flop.' : h.street === 'turn' ? 'The turn.' : 'The river.');
    this.arm();
    this.push();
    return '';
  }
  private finish(): string {
    const h = this.hand!;
    this.ph = 'show';
    this.timer = 6.5;
    const r = h.result!;
    for (const seat of r.winners) {
      const sh = r.shown.find((x) => x.seat === seat);
      this.log(`${this.seats[seat]!.name} wins ${r.payouts[seat]}${sh ? ` with ${sh.name.toLowerCase()}` : ''}.`);
    }
    this.syncAll();
    this.push();
    return '';
  }
  stand(id: number): void {
    const k = this.seatOf(id);
    const s = this.seats[k];
    if (!s) return;
    const inHand = this.ph === 'hand' && !!this.hand?.players.some((p) => p.seat === k && !p.folded);
    if (!inHand) { this.remove(k); this.push(); return; }
    s.leaving = true;
    if (this.hand!.toAct >= 0 && this.hand!.players[this.hand!.toAct].seat === k) this.play(k, { m: 'fold' });
  }
  tick(dt: number): void {
    if (this.ph === 'wait') {
      this.timer -= dt;
      if (this.timer <= 0) this.start();
    } else if (this.ph === 'show') {
      this.timer -= dt;
      if (this.timer <= 0) {
        for (let k = 0; k < this.seats.length; k++) {
          const s = this.seats[k];
          if (!s) continue;
          if (s.leaving) this.remove(k);
        }
        this.hand = null;
        this.holes.clear();
        this.start();
      }
    } else if (this.ph === 'hand' && this.hand && this.hand.toAct >= 0) {
      const h = this.hand;
      const k = h.players[h.toAct].seat;
      const s = this.seats[k]!;
      const L = legal(h)!;
      if (s.leaving) return void this.play(k, { m: 'fold' });
      if (s.bot) {
        s.think -= dt;
        if (s.think <= 0) this.play(k, this.botMove(s, k, L));
      } else {
        this.left -= dt;
        if (this.left <= 0) this.play(k, L.canCheck ? { m: 'check' } : { m: 'fold' });
      }
    }
  }
  private botMove(_s: Seat, k: number, L: NonNullable<ReturnType<typeof legal>>): Parameters<typeof holdemAct>[2] {
    const h = this.hand!;
    const me = h.players.find((p) => p.seat === k)!;
    const r = this.rnd();
    const pt = pot(h);
    let str: number;
    if (h.board.length === 0) {
      const [a, b] = me.cards.map((c) => (c.r === 1 ? 14 : c.r)).sort((x, y) => y - x);
      str = (a + b) / 28 + (a === b ? 0.35 : 0) + (me.cards[0].s === me.cards[1].s ? 0.06 : 0) + (a - b <= 2 && a !== b ? 0.05 : 0);
    } else {
      const cat = categoryOf(bestScore([...me.cards, ...h.board]));
      str = cat >= 5 ? 1 : cat >= 3 ? 0.85 : cat === 2 ? 0.75 : cat === 1 ? 0.5 + (me.cards.some((c) => (c.r === 1 ? 14 : c.r) >= 11) ? 0.08 : 0) : 0.18;
    }
    const facing = L.call;
    const odds = facing / Math.max(1, pt + facing);
    const raiseTo = (frac: number): { m: 'raise'; to: number } => ({ m: 'raise', to: Math.min(L.maxTo, Math.max(L.minTo, Math.round((h.currentBet + pt * frac) / (this.def.blinds![0])) * this.def.blinds![0])) });
    if (str > 0.85 && L.canRaise && r < 0.7) return raiseTo(0.6 + r);
    if (str > 0.62 && L.canRaise && r < 0.35) return raiseTo(0.5);
    if (facing === 0) return r < 0.07 && L.canRaise ? raiseTo(0.5) : { m: 'check' };
    if (str > odds + 0.12 || (str > 0.3 && odds < 0.1 && r < 0.6)) return { m: 'call' };
    return { m: 'fold' };
  }
}

export class CasinoSim {
  readonly members = new Set<number>();
  private tables = new Map<string, Table>();
  private names = new Map<number, string>();
  constructor(private send: Send, private nameOf: (id: number) => string, rnd: Rnd) {
    for (const d of TABLES) {
      const emit = (m: Record<string, unknown>): void => { const msg = m.type ? m : { type: 'cas', ...m }; for (const id of this.members) this.send(id, msg); };
      const to = (id: number, m: Record<string, unknown>): void => this.send(id, { type: 'cas', ...m });
      this.tables.set(d.id, d.game === 'bj' ? new Blackjack(d, rnd, emit, to) : d.game === 'rl' ? new Roulette(d, rnd, emit, to) : new Holdem(d, rnd, emit, to));
    }
  }
  join(id: number): void {
    if (this.members.has(id)) return;
    this.members.add(id);
    this.names.set(id, this.nameOf(id));
    for (const t of this.tables.values()) this.send(id, t.snap());
  }
  leave(id: number): void {
    if (!this.members.delete(id)) return;
    for (const t of this.tables.values()) if (t.seatOf(id) >= 0) t.stand(id);
    this.names.delete(id);
  }
  seated(id: number): string | null {
    for (const t of this.tables.values()) if (t.seatOf(id) >= 0) return t.def.id;
    return null;
  }
  msg(id: number, m: Record<string, unknown>): void {
    if (!this.members.has(id)) return;
    const t = typeof m.t === 'string' ? this.tables.get(m.t) : undefined;
    if (!t || !tableById(t.def.id)) return;
    const say = (err: string): void => { if (err) this.send(id, { type: 'cas', k: 'err', t: t.def.id, text: err, buy: m.a === 'sit' || m.a === 'top' ? Number(m.buy ?? m.add) || 0 : 0, a: m.a }); };
    const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
    switch (m.a) {
      case 'sit': {
        if (this.seated(id)) return say('Stand up from your other table first.');
        say(t.sit(id, this.nameOf(id), num(m.s), num(m.buy)));
        const k = t.seatOf(id);
        if (k >= 0) this.send(id, { type: 'cas', k: 'seated', t: t.def.id, s: k, stack: Math.floor(t.seats[k]!.stack) });
        break;
      }
      case 'stand': t.stand(id); break;
      case 'top': say(t.top(id, num(m.add))); break;
      case 'bet': if (t instanceof Blackjack) say(t.bet(id, num(m.amt))); break;
      case 'act': if (t instanceof Blackjack) say(t.act(id, String(m.m))); break;
      case 'rbet': if (t instanceof Roulette) say(t.bet(id, m.b)); break;
      case 'rclear': if (t instanceof Roulette) say(t.clear(id)); break;
      case 'h': if (t instanceof Holdem) say(t.act(id, String(m.m), num(m.to))); break;
    }
  }
  tick(dt: number): void {
    for (const t of this.tables.values()) t.tick(dt);
  }
  table(id: string): Table | undefined { return this.tables.get(id); }
}
