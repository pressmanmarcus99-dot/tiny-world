// Texas hold'em: the hand evaluator and a pure betting engine (blinds, streets, raises, all-ins, side pots, showdown).
// The engine knows nothing about timers, seats at a room or money outside the hand: server/casino.ts drives it.
import { freshDeck, type Card, type Rnd } from './casino';

const val = (c: Card): number => (c.r === 1 ? 14 : c.r);
export const HAND_NAMES = ['High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

/** Score of exactly five cards: category in the high digits, then the tie-break ranks. Bigger is better. */
export function score5(c: Card[]): number {
  const v = c.map(val).sort((a, b) => b - a);
  const flush = c.every((x) => x.s === c[0].s);
  const counts = new Map<number, number>();
  for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let straightHigh = 0;
  if (counts.size === 5) {
    if (v[0] - v[4] === 4) straightHigh = v[0];
    else if (v.join() === '14,5,4,3,2') straightHigh = 5;
  }
  let cat = 0;
  let ks = groups.map((g) => g[0]);
  if (straightHigh && flush) { cat = 8; ks = [straightHigh]; }
  else if (groups[0][1] === 4) cat = 7;
  else if (groups[0][1] === 3 && groups[1]?.[1] === 2) cat = 6;
  else if (flush) cat = 5;
  else if (straightHigh) { cat = 4; ks = [straightHigh]; }
  else if (groups[0][1] === 3) cat = 3;
  else if (groups[0][1] === 2 && groups[1]?.[1] === 2) cat = 2;
  else if (groups[0][1] === 2) cat = 1;
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 15 + (ks[i] ?? 0);
  return s;
}
/** Best five of five to seven cards. */
export function bestScore(cards: Card[]): number {
  if (cards.length === 5) return score5(cards);
  let best = -1;
  const n = cards.length;
  const pick: Card[] = [];
  const go = (start: number): void => {
    if (pick.length === 5) { best = Math.max(best, score5(pick)); return; }
    for (let i = start; i < n; i++) { pick.push(cards[i]); go(i + 1); pick.pop(); }
  };
  go(0);
  return best;
}
export const categoryOf = (score: number): number => Math.floor(score / 15 ** 5);
export const handName = (score: number): string => HAND_NAMES[categoryOf(score)];

export type Street = 'pre' | 'flop' | 'turn' | 'river' | 'show';
export interface HPlayer {
  seat: number;
  stack: number;
  /** Put in on this street. */
  bet: number;
  /** Put in over the whole hand. */
  total: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  cards: Card[];
}
export interface HandResult {
  /** Chips each seat takes from the pots. */
  payouts: Record<number, number>;
  /** Seats whose cards are turned over, with the name of their hand. */
  shown: Array<{ seat: number; cards: Card[]; name: string; score: number }>;
  /** Seats that won a share, best first. */
  winners: number[];
}
export interface Hand {
  players: HPlayer[];
  button: number;
  sb: number;
  bb: number;
  board: Card[];
  deck: Card[];
  street: Street;
  /** Index in players of whose turn it is, or -1. */
  toAct: number;
  currentBet: number;
  minRaise: number;
  result?: HandResult;
}
export interface Legal { seat: number; canCheck: boolean; call: number; minTo: number; maxTo: number; canRaise: boolean }

const canAct = (p: HPlayer): boolean => !p.folded && !p.allIn;
export const pot = (h: Hand): number => h.players.reduce((a, p) => a + p.total, 0);

function post(p: HPlayer, amt: number): void {
  const a = Math.min(p.stack, amt);
  p.stack -= a;
  p.bet += a;
  p.total += a;
  if (p.stack === 0) p.allIn = true;
}

/** Start a hand. `seats` are the funded players in seat order; `buttonIdx` indexes that list. */
export function holdemStart(seats: Array<{ seat: number; stack: number }>, buttonIdx: number, sb: number, bb: number, rnd: Rnd): Hand {
  const deck = freshDeck(rnd);
  const players: HPlayer[] = seats.map((s) => ({ seat: s.seat, stack: s.stack, bet: 0, total: 0, folded: false, allIn: false, acted: false, cards: [] }));
  const n = players.length;
  const h: Hand = { players, button: buttonIdx, sb, bb, board: [], deck, street: 'pre', toAct: -1, currentBet: bb, minRaise: bb };
  const sbI = n === 2 ? buttonIdx : (buttonIdx + 1) % n;
  const bbI = n === 2 ? (buttonIdx + 1) % n : (buttonIdx + 2) % n;
  post(players[sbI], sb);
  post(players[bbI], bb);
  for (let k = 0; k < 2; k++) for (const p of players) p.cards.push(deck.pop()!);
  h.toAct = nextToAct(h, bbI);
  if (h.toAct < 0) advanceStreet(h);
  return h;
}
/** The next player after index `from` who still has a decision to make this street, or -1. */
function nextToAct(h: Hand, from: number): number {
  const n = h.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (from + k) % n;
    const p = h.players[i];
    if (canAct(p) && (!p.acted || p.bet < h.currentBet)) return i;
  }
  return -1;
}
export function legal(h: Hand): Legal | null {
  if (h.toAct < 0 || h.street === 'show') return null;
  const p = h.players[h.toAct];
  const call = Math.min(p.stack, h.currentBet - p.bet);
  const maxTo = p.bet + p.stack;
  const minTo = Math.min(maxTo, h.currentBet + h.minRaise);
  const others = h.players.some((q, i) => i !== h.toAct && canAct(q));
  return { seat: p.seat, canCheck: p.bet >= h.currentBet, call, minTo, maxTo, canRaise: maxTo > h.currentBet && others };
}
export type Act = { m: 'fold' } | { m: 'check' } | { m: 'call' } | { m: 'raise'; to: number } | { m: 'allin' };
/** Apply one action for the seat whose turn it is. Returns an error text, or '' when it was played. */
export function holdemAct(h: Hand, seat: number, a: Act): string {
  const L = legal(h);
  if (!L || L.seat !== seat) return 'Not your turn.';
  const p = h.players[h.toAct];
  if (a.m === 'fold') p.folded = true;
  else if (a.m === 'check') {
    if (!L.canCheck) return 'You have to call, raise or fold.';
  } else if (a.m === 'call') {
    post(p, L.call);
  } else {
    let to = a.m === 'allin' ? L.maxTo : Math.floor(a.to);
    if (!L.canRaise && a.m === 'raise') return 'You can only call or fold.';
    if (!Number.isFinite(to)) return 'Bad raise.';
    to = Math.min(to, L.maxTo);
    if (to < L.minTo && to < L.maxTo) return `The smallest raise is to ${L.minTo}.`;
    if (to <= h.currentBet) {
      post(p, L.call); // an all-in that only calls
    } else {
      const size = to - h.currentBet;
      post(p, to - p.bet);
      if (size >= h.minRaise) {
        h.minRaise = size;
        for (const q of h.players) if (q !== p) q.acted = false; // a full raise re-opens the betting
      }
      h.currentBet = Math.max(h.currentBet, p.bet);
    }
  }
  p.acted = true;
  advance(h);
  return '';
}
function advance(h: Hand): void {
  if (h.players.filter((p) => !p.folded).length === 1) return settle(h);
  const nxt = nextToAct(h, h.toAct);
  if (nxt >= 0) { h.toAct = nxt; return; }
  advanceStreet(h);
}
function advanceStreet(h: Hand): void {
  for (;;) {
    for (const p of h.players) { p.bet = 0; p.acted = false; }
    h.currentBet = 0;
    h.minRaise = h.bb;
    if (h.street === 'river') return settle(h);
    h.street = h.street === 'pre' ? 'flop' : h.street === 'flop' ? 'turn' : 'river';
    h.deck.pop(); // burn
    for (let k = 0; k < (h.street === 'flop' ? 3 : 1); k++) h.board.push(h.deck.pop()!);
    if (h.players.filter(canAct).length >= 2) {
      h.toAct = nextToAct(h, h.button);
      if (h.toAct >= 0) return;
    }
    // everyone left is all in (or only one can still bet): run the board out
  }
}
function settle(h: Hand): void {
  h.street = 'show';
  h.toAct = -1;
  const live = h.players.filter((p) => !p.folded);
  const payouts: Record<number, number> = {};
  const scores = new Map<number, number>();
  const contested = live.length > 1;
  if (contested) while (h.board.length < 5) { if (h.board.length === 0) h.deck.pop(); h.board.push(h.deck.pop()!); }
  for (const p of live) if (contested) scores.set(p.seat, bestScore([...p.cards, ...h.board]));
  const levels = [...new Set(h.players.map((p) => p.total).filter((t) => t > 0))].sort((a, b) => a - b);
  let prev = 0;
  const pots: Array<{ amount: number; elig: HPlayer[] }> = [];
  for (const lv of levels) {
    const amount = (lv - prev) * h.players.filter((p) => p.total >= lv).length;
    prev = lv;
    const elig = live.filter((p) => p.total >= lv);
    // money folded players put in above every live stake goes to the pot below it
    if (!elig.length && pots.length) pots[pots.length - 1].amount += amount;
    else pots.push({ amount, elig });
  }
  for (const { amount, elig } of pots) {
    let best = -1;
    for (const p of elig) best = Math.max(best, scores.get(p.seat) ?? 0);
    const win = elig.filter((p) => (scores.get(p.seat) ?? 0) === best);
    const share = Math.floor(amount / win.length);
    let odd = amount - share * win.length;
    // odd chips go to the winners nearest the left of the button
    const order = win.slice().sort((a, b) => ((h.players.indexOf(a) - h.button + h.players.length) % h.players.length) - ((h.players.indexOf(b) - h.button + h.players.length) % h.players.length));
    for (const p of order) {
      payouts[p.seat] = (payouts[p.seat] ?? 0) + share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
    }
  }
  for (const p of h.players) p.stack += payouts[p.seat] ?? 0;
  const shown = contested ? live.map((p) => ({ seat: p.seat, cards: p.cards, name: handName(scores.get(p.seat)!), score: scores.get(p.seat)! })) : [];
  const winners = Object.keys(payouts).map(Number).sort((a, b) => (payouts[b] - payouts[a]));
  h.result = { payouts, shown, winners };
}
