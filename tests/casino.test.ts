import test from 'node:test';
import assert from 'node:assert/strict';
import { bjDeal, bjDouble, bjHit, bjStand, evalPoker, handValue, roulettePay, seeded, spinWheel, vpDeal, vpDraw, type Card } from '../src/watch/casino';

const C = (r: number, s = 0): Card => ({ r, s });

test('hand values: aces count 11 or 1', () => {
  assert.deepEqual(handValue([C(1), C(13)]), { total: 21, soft: true });
  assert.deepEqual(handValue([C(1), C(1), C(9)]), { total: 21, soft: true });
  assert.deepEqual(handValue([C(1), C(9), C(5)]), { total: 15, soft: false });
  assert.equal(handValue([C(10), C(12), C(5)]).total, 25);
});

test('blackjack: natural pays 3 to 2, bust loses, dealer stands on 17', () => {
  // deck pops from the end: player gets last two, dealer the two before
  const rig = (cards: Card[], bet = 10) => { const g = bjDeal(bet, seeded(1)); g.deck = cards; return g; };
  const nat = bjDeal(100, () => 0.5);
  assert.ok(nat.deck.length >= 40);
  let g = rig([C(5), C(9), C(7), C(10)]); // not dealt: set manually
  g.player = [C(1), C(13)]; g.dealer = [C(9), C(7)]; g.done = false; g.result = undefined; g.payout = 0;
  g = bjStand(g);
  assert.equal(g.result, 'win'); // 21 beats dealer 16 who must draw
  g = rig([C(10)]); g.player = [C(10), C(6)]; g.dealer = [C(9), C(8)]; g.done = false; g.result = undefined;
  g = bjHit(g);
  assert.equal(g.result, 'bust');
  assert.equal(g.payout, 0);
  g = rig([C(2)]); g.player = [C(10), C(7)]; g.dealer = [C(10), C(7)]; g.done = false; g.result = undefined;
  g = bjStand(g);
  assert.equal(g.result, 'push');
  assert.equal(g.payout, 10);
});

test('blackjack natural and double', () => {
  let found = 0;
  for (let s = 1; s < 400 && found < 1; s++) {
    const g = bjDeal(100, seeded(s));
    if (g.result === 'blackjack') { assert.equal(g.payout, 250); found++; }
  }
  assert.equal(found, 1);
  const g = bjDeal(10, seeded(7));
  g.deck.push(C(10)); g.player = [C(5), C(6)]; g.dealer = [C(10), C(8)]; g.done = false; g.result = undefined;
  const d = bjDouble(g);
  assert.equal(d.bet, 20);
  assert.equal(d.result, 'win');
  assert.equal(d.payout, 40);
});

test('roulette payouts', () => {
  assert.equal(roulettePay({ t: 'num', n: 17, chip: 5 }, 17), 180);
  assert.equal(roulettePay({ t: 'num', n: 17, chip: 5 }, 18), 0);
  assert.equal(roulettePay({ t: 'red', chip: 10 }, 1), 20);
  assert.equal(roulettePay({ t: 'red', chip: 10 }, 2), 0);
  assert.equal(roulettePay({ t: 'black', chip: 10 }, 0), 0);
  assert.equal(roulettePay({ t: 'even', chip: 10 }, 0), 0);
  assert.equal(roulettePay({ t: 'low', chip: 10 }, 18), 20);
  assert.equal(roulettePay({ t: 'high', chip: 10 }, 18), 0);
  assert.equal(roulettePay({ t: 'dozen', n: 2, chip: 10 }, 13), 30);
  assert.equal(roulettePay({ t: 'dozen', n: 2, chip: 10 }, 25), 0);
  assert.equal(roulettePay({ t: 'col', n: 1, chip: 10 }, 34), 30);
  assert.equal(roulettePay({ t: 'col', n: 3, chip: 10 }, 34), 0);
});

test('roulette is fair: every number is possible and the house edge is 1/37', () => {
  const r = seeded(3);
  const seen = new Set<number>();
  for (let i = 0; i < 20000; i++) seen.add(spinWheel(r));
  assert.equal(seen.size, 37);
  // betting every single number once returns 36 for 37 staked
  let back = 0;
  for (let n = 0; n < 37; n++) back += roulettePay({ t: 'num', n, chip: 1 }, 5);
  assert.equal(back, 36);
});

test('poker hands', () => {
  assert.equal(evalPoker([C(1), C(13, 1), C(12), C(11), C(10)]), 'straight');
  assert.equal(evalPoker([C(1), C(13), C(12), C(11), C(10)].map((c) => ({ ...c, s: 1 }))), 'royal');
  assert.equal(evalPoker([C(5, 2), C(6, 2), C(7, 2), C(8, 2), C(9, 2)]), 'straightflush');
  assert.equal(evalPoker([C(5), C(5, 1), C(5, 2), C(5, 3), C(9)]), 'four');
  assert.equal(evalPoker([C(5), C(5, 1), C(5, 2), C(9, 3), C(9)]), 'fullhouse');
  assert.equal(evalPoker([C(2), C(6), C(7), C(9), C(13)]), 'flush');
  assert.equal(evalPoker([C(1), C(2, 1), C(3), C(4, 2), C(5)]), 'straight');
  assert.equal(evalPoker([C(5), C(5, 1), C(5, 2), C(9, 3), C(2)]), 'three');
  assert.equal(evalPoker([C(5), C(5, 1), C(9, 2), C(9, 3), C(2)]), 'twopair');
  assert.equal(evalPoker([C(11), C(11, 1), C(9, 2), C(4, 3), C(2)]), 'jacks');
  assert.equal(evalPoker([C(10), C(10, 1), C(9, 2), C(4, 3), C(2)]), 'nothing');
  assert.equal(evalPoker([C(1), C(1, 1), C(9, 2), C(4, 3), C(2)]), 'jacks');
  assert.equal(evalPoker([C(12), C(13, 1), C(1, 2), C(2, 3), C(3)]), 'nothing'); // no wraparound straight
});

test('video poker: held cards stay, the rest are replaced, pays by table', () => {
  const g = vpDeal(5, seeded(9));
  const keep = g.hand[0];
  g.held[0] = true;
  const old = g.hand.slice();
  vpDraw(g);
  assert.deepEqual(g.hand[0], keep);
  assert.equal(g.drawn, true);
  assert.ok(g.hand.slice(1).every((c, i) => c !== old[i + 1]));
  const rig = vpDeal(5, seeded(2));
  rig.hand = [C(5), C(5, 1), C(9, 2), C(9, 3), C(2)];
  rig.held = [true, true, true, true, true];
  vpDraw(rig);
  assert.equal(rig.result, 'twopair');
  assert.equal(rig.payout, 10);
});
