// Lucky Strike Casino: the rules of blackjack, European roulette and Jacks-or-Better video poker. Pure functions over an injected
// random source, so they can be tested with a fixed seed. Money moves in the wallet (client side, like every other shop), so the
// dealing happens on this machine too: that is a limit of the game, not a fair-play guarantee between players.

export type Rnd = () => number;
/** A card: rank 1 (ace) to 13 (king), suit 0-3 (spades, hearts, diamonds, clubs). */
export interface Card { r: number; s: number }
export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANKS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardName = (c: Card): string => `${RANKS[c.r]}${SUITS[c.s]}`;

export function freshDeck(rnd: Rnd): Card[] {
  const d: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s });
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

/** Small seedable generator for tests and the table dealers. */
export function seeded(seed: number): Rnd {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ blackjack
export const handValue = (cards: Card[]): { total: number; soft: boolean } => {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.r === 1) { aces++; total += 11; } else total += Math.min(10, c.r);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
};
export const isBlackjack = (cards: Card[]): boolean => cards.length === 2 && handValue(cards).total === 21;

export type BjResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';
export interface Blackjack {
  deck: Card[];
  bet: number;
  player: Card[];
  dealer: Card[];
  done: boolean;
  doubled: boolean;
  result?: BjResult;
  /** Total handed back to you when the hand ends (stake included), 0 on a loss. */
  payout: number;
}

/** Deal a hand. A natural on either side ends it straight away. */
export function bjDeal(bet: number, rnd: Rnd): Blackjack {
  const deck = freshDeck(rnd);
  const g: Blackjack = { deck, bet, player: [deck.pop()!, deck.pop()!], dealer: [deck.pop()!, deck.pop()!], done: false, doubled: false, payout: 0 };
  const pb = isBlackjack(g.player);
  const db = isBlackjack(g.dealer);
  if (pb || db) return finish(g, pb && db ? 'push' : pb ? 'blackjack' : 'lose');
  return g;
}
function finish(g: Blackjack, r: BjResult): Blackjack {
  g.done = true;
  g.result = r;
  g.payout = r === 'blackjack' ? Math.floor(g.bet * 2.5) : r === 'win' ? g.bet * 2 : r === 'push' ? g.bet : 0;
  return g;
}
export function bjHit(g: Blackjack): Blackjack {
  if (g.done) return g;
  g.player.push(g.deck.pop()!);
  const v = handValue(g.player).total;
  if (v > 21) return finish(g, 'bust');
  if (v === 21) return bjStand(g);
  return g;
}
/** The dealer draws to 17 and stands on every 17, soft ones included. */
export function bjStand(g: Blackjack): Blackjack {
  if (g.done) return g;
  while (handValue(g.dealer).total < 17) g.dealer.push(g.deck.pop()!);
  const p = handValue(g.player).total;
  const d = handValue(g.dealer).total;
  return finish(g, d > 21 || p > d ? 'win' : p === d ? 'push' : 'lose');
}
/** Double the bet, take exactly one card, then the dealer plays. The caller takes the extra stake from the wallet first. */
export function bjDouble(g: Blackjack): Blackjack {
  if (g.done || g.player.length !== 2) return g;
  g.bet *= 2;
  g.doubled = true;
  g.player.push(g.deck.pop()!);
  if (handValue(g.player).total > 21) return finish(g, 'bust');
  return bjStand(g);
}

// ------------------------------------------------------------------ roulette (single zero)
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const colourOf = (n: number): 'green' | 'red' | 'black' => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
export type RouletteBet =
  | { t: 'num'; n: number; chip: number }
  | { t: 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'; chip: number }
  | { t: 'dozen' | 'col'; n: 1 | 2 | 3; chip: number };
export const spinWheel = (rnd: Rnd): number => Math.floor(rnd() * 37);
/** What one bet hands back for a landed number: stake and winnings, or 0. */
export function roulettePay(b: RouletteBet, n: number): number {
  const w = (odds: number): number => b.chip * (odds + 1);
  switch (b.t) {
    case 'num': return n === b.n ? w(35) : 0;
    case 'red': return colourOf(n) === 'red' ? w(1) : 0;
    case 'black': return colourOf(n) === 'black' ? w(1) : 0;
    case 'odd': return n > 0 && n % 2 === 1 ? w(1) : 0;
    case 'even': return n > 0 && n % 2 === 0 ? w(1) : 0;
    case 'low': return n >= 1 && n <= 18 ? w(1) : 0;
    case 'high': return n >= 19 ? w(1) : 0;
    case 'dozen': return n >= 1 && Math.ceil(n / 12) === b.n ? w(2) : 0;
    case 'col': return n >= 1 && ((n - 1) % 3) + 1 === b.n ? w(2) : 0;
  }
}
export const betLabel = (b: RouletteBet): string =>
  b.t === 'num' ? `number ${b.n}` : b.t === 'dozen' ? `dozen ${b.n}` : b.t === 'col' ? `column ${b.n}` : b.t;

// ------------------------------------------------------------------ video poker (Jacks or Better, 9/6)
export type PokerHand = 'royal' | 'straightflush' | 'four' | 'fullhouse' | 'flush' | 'straight' | 'three' | 'twopair' | 'jacks' | 'nothing';
export const POKER_PAY: Record<PokerHand, number> = { royal: 800, straightflush: 50, four: 25, fullhouse: 9, flush: 6, straight: 4, three: 3, twopair: 2, jacks: 1, nothing: 0 };
export const POKER_NAME: Record<PokerHand, string> = { royal: 'Royal flush', straightflush: 'Straight flush', four: 'Four of a kind', fullhouse: 'Full house', flush: 'Flush', straight: 'Straight', three: 'Three of a kind', twopair: 'Two pair', jacks: 'Jacks or better', nothing: 'Nothing' };

export function evalPoker(h: Card[]): PokerHand {
  const counts = new Map<number, number>();
  for (const c of h) counts.set(c.r, (counts.get(c.r) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const flush = h.every((c) => c.s === h[0].s);
  const ranks = [...counts.keys()].sort((a, b) => a - b);
  const broadway = ranks.join() === '1,10,11,12,13';
  const straight = ranks.length === 5 && (ranks[4] - ranks[0] === 4 || broadway);
  if (straight && flush) return broadway ? 'royal' : 'straightflush';
  if (groups[0] === 4) return 'four';
  if (groups[0] === 3 && groups[1] === 2) return 'fullhouse';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (groups[0] === 3) return 'three';
  if (groups[0] === 2 && groups[1] === 2) return 'twopair';
  if (groups[0] === 2) {
    const pair = [...counts.entries()].find(([, n]) => n === 2)![0];
    if (pair === 1 || pair >= 11) return 'jacks';
  }
  return 'nothing';
}
export interface VideoPoker { deck: Card[]; hand: Card[]; held: boolean[]; bet: number; drawn: boolean; result?: PokerHand; payout: number }
export function vpDeal(bet: number, rnd: Rnd): VideoPoker {
  const deck = freshDeck(rnd);
  return { deck, hand: [0, 1, 2, 3, 4].map(() => deck.pop()!), held: [false, false, false, false, false], bet, drawn: false, payout: 0 };
}
export function vpDraw(g: VideoPoker): VideoPoker {
  if (g.drawn) return g;
  g.hand = g.hand.map((c, i) => (g.held[i] ? c : g.deck.pop()!));
  g.drawn = true;
  g.result = evalPoker(g.hand);
  g.payout = g.bet * POKER_PAY[g.result];
  return g;
}
