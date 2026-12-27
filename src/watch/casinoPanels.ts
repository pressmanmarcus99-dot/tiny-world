// The three casino tables as panels: plain data in, plain data out (see casino.ts for the rules). State lives for one visit.
import { bjDeal, bjDouble, bjHit, bjStand, betLabel, cardName, colourOf, handValue, POKER_NAME, POKER_PAY, roulettePay, spinWheel, vpDeal, vpDraw, type Blackjack, type Card, type Rnd, type RouletteBet, type VideoPoker, type PokerHand } from './casino';
import type { Wallet } from './save';

export type CasinoGame = 'bj' | 'rl' | 'vp';
export const CHIPS = [5, 25, 100, 500];
export interface CasinoState {
  chip: number;
  bj?: Blackjack;
  rl: RouletteBet[];
  rlLast?: { n: number; staked: number; back: number };
  vp?: VideoPoker;
  note: string;
}
export const newCasinoState = (): CasinoState => ({ chip: 25, rl: [], note: '' });
export interface CasinoPanel { id: string; title: string; lines: string[]; buttons: Array<{ id: string; label: string; cls?: 'go' | 'warn'; disabled?: boolean }> }
const fmt = (n: number): string => `$${Math.floor(n).toLocaleString('en-US')}`;
const hand = (cs: Card[], hide = false): string => cs.map((c, i) => (hide && i === 1 ? '[?]' : cardName(c))).join(' ');
const chipButtons = (st: CasinoState): CasinoPanel['buttons'] => CHIPS.map((c) => ({ id: `chip:${c}`, label: `${st.chip === c ? '● ' : ''}CHIP ${fmt(c)}`, disabled: st.chip === c }));

export function casinoPanel(game: CasinoGame, st: CasinoState, w: Wallet): CasinoPanel {
  const bal = `Balance ${fmt(w.money)}  ·  chip ${fmt(st.chip)}`;
  if (game === 'bj') {
    const g = st.bj;
    const live = !!g && !g.done;
    const lines = ['BLACKJACK. Get closer to 21 than the dealer without going over. Blackjack pays 3 to 2, the dealer stands on every 17. No splits or insurance here.', bal];
    if (g) {
      lines.push(`Dealer: ${hand(g.dealer, live)}${live ? '' : `  (${handValue(g.dealer).total})`}`, `You: ${hand(g.player)}  (${handValue(g.player).total})  ·  bet ${fmt(g.bet)}`);
      if (g.done) lines.push(({ blackjack: 'BLACKJACK!', win: 'You win.', push: 'Push: your bet comes back.', lose: 'Dealer wins.', bust: 'Bust.' } as const)[g.result!] + (g.payout > 0 ? `  Paid ${fmt(g.payout)}.` : ''));
    }
    if (st.note) lines.push(st.note);
    return {
      id: 'casino:bj',
      title: 'BLACKJACK TABLE',
      lines,
      buttons: live
        ? [{ id: 'hit', label: 'HIT', cls: 'go' }, { id: 'stand', label: 'STAND' }, { id: 'double', label: `DOUBLE DOWN  ·  ${fmt(g!.bet)} more`, disabled: g!.player.length !== 2 || w.money < g!.bet }, { id: 'close', label: 'Leave the table' }]
        : [{ id: 'deal', label: `DEAL  ·  bet ${fmt(st.chip)}`, cls: 'go', disabled: w.money < st.chip }, ...chipButtons(st), { id: 'close', label: 'Leave the table' }],
    };
  }
  if (game === 'rl') {
    const staked = st.rl.reduce((a, b) => a + b.chip, 0);
    const lines = ['ROULETTE. One zero (36 numbers plus 0). Number pays 35 to 1, dozens and columns 2 to 1, red/black, odd/even, low/high 1 to 1. Zero loses every outside bet.', bal];
    if (st.rlLast) lines.push(`Last spin: ${st.rlLast.n} ${colourOf(st.rlLast.n)}  ·  staked ${fmt(st.rlLast.staked)}  ·  returned ${fmt(st.rlLast.back)}`);
    lines.push(st.rl.length ? `On the table (${fmt(staked)}): ${st.rl.map((b) => `${betLabel(b)} ${fmt(b.chip)}`).join(', ')}` : 'No bets on the table. Pick a chip, then a bet.');
    if (st.note) lines.push(st.note);
    const add = (id: string, label: string): { id: string; label: string; disabled: boolean } => ({ id: `bet:${id}`, label, disabled: w.money < staked + st.chip });
    return {
      id: 'casino:rl',
      title: 'ROULETTE TABLE',
      lines,
      buttons: [
        { id: 'spin', label: `SPIN  ·  ${fmt(staked)} down`, cls: 'go', disabled: !st.rl.length },
        ...chipButtons(st),
        add('red', 'RED'), add('black', 'BLACK'), add('odd', 'ODD'), add('even', 'EVEN'), add('low', 'LOW 1-18'), add('high', 'HIGH 19-36'),
        add('dozen1', 'DOZEN 1-12'), add('dozen2', 'DOZEN 13-24'), add('dozen3', 'DOZEN 25-36'),
        add('col1', 'COLUMN 1'), add('col2', 'COLUMN 2'), add('col3', 'COLUMN 3'),
        ...[0, 7, 17, 23, 32].map((n) => add(`num${n}`, `NUMBER ${n}`)),
        { id: 'clear', label: 'Take bets back', disabled: !st.rl.length },
        { id: 'close', label: 'Leave the table' },
      ],
    };
  }
  const g = st.vp;
  const lines = ['VIDEO POKER, Jacks or Better. You get five cards, choose which to HOLD, then draw replacements once. Pays on a pair of jacks or better.', bal];
  lines.push('Pays (x bet): ' + (Object.keys(POKER_PAY) as PokerHand[]).filter((k) => k !== 'nothing').map((k) => `${POKER_NAME[k]} ${POKER_PAY[k]}`).join(' · '));
  if (g) {
    lines.push(`Hand: ${g.hand.map((c, i) => `${cardName(c)}${!g.drawn && g.held[i] ? '*' : ''}`).join('  ')}${g.drawn ? '' : '   (* = held)'}`);
    if (g.drawn) lines.push(`${POKER_NAME[g.result!]}.${g.payout ? `  Paid ${fmt(g.payout)}.` : '  Nothing this time.'}`);
  }
  if (st.note) lines.push(st.note);
  const live = !!g && !g.drawn;
  return {
    id: 'casino:vp',
    title: 'VIDEO POKER',
    lines,
    buttons: live
      ? [{ id: 'draw', label: 'DRAW', cls: 'go' }, ...g!.hand.map((c, i) => ({ id: `hold:${i}`, label: `${g!.held[i] ? '✓ HOLDING' : 'HOLD'} ${cardName(c)}` })), { id: 'close', label: 'Leave the machine' }]
      : [{ id: 'deal', label: `DEAL  ·  bet ${fmt(st.chip)}`, cls: 'go', disabled: w.money < st.chip }, ...chipButtons(st), { id: 'close', label: 'Leave the machine' }],
  };
}

/** Do what a button says. Returns a toast, or '' if nothing to say. */
export function casinoAction(game: CasinoGame, id: string, st: CasinoState, w: Wallet, rnd: Rnd): string {
  st.note = '';
  if (id.startsWith('chip:')) {
    st.chip = Number(id.slice(5));
    return '';
  }
  if (game === 'bj') {
    if (id === 'deal') {
      if (!w.add(-st.chip)) return `You need ${fmt(st.chip)}.`;
      st.bj = bjDeal(st.chip, rnd);
      if (st.bj.done) w.add(st.bj.payout);
      return '';
    }
    const g = st.bj;
    if (!g || g.done) return '';
    if (id === 'hit') bjHit(g);
    else if (id === 'stand') bjStand(g);
    else if (id === 'double') {
      if (!w.add(-g.bet)) return `Doubling costs ${fmt(g.bet)} more.`;
      bjDouble(g);
    }
    if (g.done) w.add(g.payout);
    return '';
  }
  if (game === 'rl') {
    const staked = st.rl.reduce((a, b) => a + b.chip, 0);
    if (id.startsWith('bet:')) {
      const k = id.slice(4);
      if (w.money < staked + st.chip) return `That is more than you have.`;
      const chip = st.chip;
      const b: RouletteBet = k.startsWith('num') ? { t: 'num', n: Number(k.slice(3)), chip } : k.startsWith('dozen') ? { t: 'dozen', n: Number(k.slice(5)) as 1 | 2 | 3, chip } : k.startsWith('col') ? { t: 'col', n: Number(k.slice(3)) as 1 | 2 | 3, chip } : { t: k as 'red' | 'black' | 'odd' | 'even' | 'low' | 'high', chip };
      const same = st.rl.find((x) => x.t === b.t && (x as { n?: number }).n === (b as { n?: number }).n);
      if (same) same.chip += chip;
      else st.rl.push(b);
      return '';
    }
    if (id === 'clear') {
      st.rl = [];
      return '';
    }
    if (id === 'spin' && st.rl.length) {
      if (!w.add(-staked)) return `You need ${fmt(staked)}.`;
      const n = spinWheel(rnd);
      const back = st.rl.reduce((a, b) => a + roulettePay(b, n), 0);
      if (back) w.add(back);
      st.rlLast = { n, staked, back };
      return back > staked ? `${n}! You win ${fmt(back - staked)}.` : `${n} ${colourOf(n)}.`;
    }
    return '';
  }
  if (id === 'deal') {
    if (!w.add(-st.chip)) return `You need ${fmt(st.chip)}.`;
    st.vp = vpDeal(st.chip, rnd);
    return '';
  }
  const g = st.vp;
  if (!g || g.drawn) return '';
  if (id.startsWith('hold:')) {
    const i = Number(id.slice(5));
    g.held[i] = !g.held[i];
  } else if (id === 'draw') {
    vpDraw(g);
    if (g.payout) w.add(g.payout);
    return g.payout ? `${POKER_NAME[g.result!]}! You win ${fmt(g.payout)}.` : '';
  }
  return '';
}
