import test from 'node:test';
import assert from 'node:assert/strict';
import { bestScore, categoryOf, handName, holdemAct, holdemStart, legal, pot, score5, type Hand } from '../src/watch/holdem';
import { seeded, type Card } from '../src/watch/casino';

const C = (r: number, s = 0): Card => ({ r, s });
const sc = (...cs: Card[]) => score5(cs);

test('five-card ranking order', () => {
  const sf = sc(C(5, 1), C(6, 1), C(7, 1), C(8, 1), C(9, 1));
  const four = sc(C(9), C(9, 1), C(9, 2), C(9, 3), C(2));
  const fh = sc(C(9), C(9, 1), C(9, 2), C(2, 3), C(2));
  const fl = sc(C(2), C(6), C(7), C(9), C(13));
  const st = sc(C(5), C(6, 1), C(7), C(8, 2), C(9));
  const th = sc(C(9), C(9, 1), C(9, 2), C(3, 3), C(2));
  const tp = sc(C(9), C(9, 1), C(4, 2), C(4, 3), C(2));
  const pr = sc(C(9), C(9, 1), C(4, 2), C(3, 3), C(2));
  const hi = sc(C(13), C(9, 1), C(4, 2), C(3, 3), C(2));
  const order = [sf, four, fh, fl, st, th, tp, pr, hi];
  for (let i = 1; i < order.length; i++) assert.ok(order[i - 1] > order[i], `rank ${i}`);
  assert.equal(handName(sf), 'Straight flush');
  assert.equal(categoryOf(hi), 0);
});

test('wheel is the lowest straight, kickers decide, aces are high', () => {
  const wheel = sc(C(1), C(2, 1), C(3), C(4, 2), C(5));
  const six = sc(C(2), C(3, 1), C(4), C(5, 2), C(6));
  assert.ok(six > wheel);
  assert.equal(categoryOf(wheel), 4);
  assert.ok(sc(C(1), C(13, 1), C(4), C(3, 2), C(2, 3)) > sc(C(13), C(12, 1), C(4), C(3, 2), C(2, 3)));
  assert.ok(sc(C(9), C(9, 1), C(13, 2), C(3, 3), C(2)) > sc(C(9), C(9, 1), C(12, 2), C(3, 3), C(2)));
  assert.ok(sc(C(1), C(1, 1), C(2), C(2, 1), C(3)) > sc(C(13), C(13, 1), C(12), C(12, 1), C(11)));
});

test('best of seven finds the hidden straight', () => {
  const s = bestScore([C(2), C(3, 1), C(4, 2), C(5, 3), C(6), C(13, 1), C(13, 2)]);
  assert.equal(categoryOf(s), 4);
});

const start = (stacks: number[], btn = 0): Hand => holdemStart(stacks.map((s, i) => ({ seat: i, stack: s })), btn, 5, 10, seeded(4));
const chips = (h: Hand) => h.players.reduce((a, p) => a + p.stack, 0) + (h.street === 'show' ? 0 : pot(h));

test('blinds: heads-up button posts the small blind and acts first; three-handed the button acts first', () => {
  let h = start([1000, 1000]);
  assert.equal(h.players[0].bet, 5);
  assert.equal(h.players[1].bet, 10);
  assert.equal(h.toAct, 0);
  h = start([1000, 1000, 1000]);
  assert.equal(h.players[1].bet, 5);
  assert.equal(h.players[2].bet, 10);
  assert.equal(h.toAct, 0);
});

test('a hand plays to showdown and chips are conserved', () => {
  const h = start([1000, 1000, 1000]);
  const total = chips(h);
  assert.equal(holdemAct(h, 0, { m: 'call' }), '');
  assert.equal(holdemAct(h, 1, { m: 'call' }), '');
  assert.equal(h.street, 'pre'); // big blind still has the option
  assert.equal(holdemAct(h, 2, { m: 'check' }), '');
  assert.equal(h.street, 'flop');
  assert.equal(h.board.length, 3);
  assert.equal(h.toAct, 1); // first to act after the button
  for (const street of ['flop', 'turn', 'river']) {
    assert.equal(h.street, street);
    for (let k = 0; k < 3; k++) assert.equal(holdemAct(h, h.players[h.toAct].seat, { m: 'check' }), '');
  }
  assert.equal(h.street, 'show');
  assert.equal(h.board.length, 5);
  assert.equal(chips(h), total);
  assert.ok(h.result!.shown.length === 3);
});

test('fold wins uncontested, cannot check when facing a bet, wrong seat refused', () => {
  const h = start([1000, 1000, 1000]);
  assert.match(holdemAct(h, 1, { m: 'call' }), /Not your turn/);
  assert.match(holdemAct(h, 0, { m: 'check' }), /call, raise or fold/);
  holdemAct(h, 0, { m: 'fold' });
  holdemAct(h, 1, { m: 'fold' });
  assert.equal(h.street, 'show');
  assert.equal(h.result!.payouts[2], 15);
  assert.equal(h.result!.shown.length, 0);
});

test('raises: minimum raise enforced and it re-opens the betting', () => {
  const h = start([1000, 1000, 1000]);
  const L = legal(h)!;
  assert.equal(L.minTo, 20);
  assert.match(holdemAct(h, 0, { m: 'raise', to: 15 }), /smallest raise/);
  assert.equal(holdemAct(h, 0, { m: 'raise', to: 40 }), '');
  assert.equal(h.currentBet, 40);
  assert.equal(h.minRaise, 30);
  holdemAct(h, 1, { m: 'call' });
  holdemAct(h, 2, { m: 'call' });
  assert.equal(h.street, 'flop');
  assert.equal(pot(h), 120);
});

test('all-in with side pots pays the short stack only its share', () => {
  let found = false;
  for (let seed = 1; seed < 60 && !found; seed++) {
    const h = holdemStart([{ seat: 0, stack: 100 }, { seat: 1, stack: 300 }, { seat: 2, stack: 300 }], 0, 5, 10, seeded(seed));
    const total = 700;
    holdemAct(h, 0, { m: 'allin' });
    holdemAct(h, 1, { m: 'raise', to: 300 });
    holdemAct(h, 2, { m: 'call' });
    assert.equal(h.street, 'show');
    assert.equal(h.players.reduce((a, p) => a + p.stack, 0), total);
    const pay = h.result!.payouts;
    // seat 0 can win at most the main pot: 3 x 100
    assert.ok((pay[0] ?? 0) <= 300);
    // if seat 0 did not win the main pot, the others split 100 each of side money correctly
    if (!(pay[0] > 0)) { assert.equal((pay[1] ?? 0) + (pay[2] ?? 0), 700); found = true; }
  }
  assert.ok(found);
});

test('short all-in does not re-open raising and runout deals the whole board', () => {
  const h = holdemStart([{ seat: 0, stack: 500 }, { seat: 1, stack: 500 }, { seat: 2, stack: 25 }], 0, 5, 10, seeded(8));
  holdemAct(h, 0, { m: 'raise', to: 20 });
  holdemAct(h, 1, { m: 'call' });
  holdemAct(h, 2, { m: 'allin' }); // 25 total: a raise of 5, less than the minimum
  assert.equal(h.currentBet, 25);
  assert.equal(h.minRaise, 10);
  holdemAct(h, 0, { m: 'call' });
  holdemAct(h, 1, { m: 'call' });
  assert.equal(h.street, 'flop');
  holdemAct(h, 1, { m: 'check' });
  holdemAct(h, 0, { m: 'check' });
  holdemAct(h, 1, { m: 'check' });
  holdemAct(h, 0, { m: 'check' });
  holdemAct(h, 1, { m: 'check' });
  holdemAct(h, 0, { m: 'check' });
  assert.equal(h.street, 'show');
  assert.equal(h.players.reduce((a, p) => a + p.stack, 0), 1025);
});

test('heads-up all-in runs out the board at once', () => {
  const h = start([100, 100]);
  holdemAct(h, 0, { m: 'allin' });
  holdemAct(h, 1, { m: 'call' });
  assert.equal(h.street, 'show');
  assert.equal(h.board.length, 5);
  assert.equal(h.players[0].stack + h.players[1].stack, 200);
});

test('random hands never lose or create chips', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = seeded(seed);
    const n = 2 + (seed % 5);
    const stacks = Array.from({ length: n }, () => 50 + Math.floor(r() * 500));
    const h = holdemStart(stacks.map((s, i) => ({ seat: i, stack: s })), seed % n, 5, 10, r);
    const total = stacks.reduce((a, b) => a + b, 0);
    let guard = 0;
    while (h.street !== 'show' && guard++ < 200) {
      const L = legal(h)!;
      const x = r();
      const seat = L.seat;
      const act = x < 0.15 ? { m: 'fold' as const } : x < 0.25 && L.canRaise ? { m: 'allin' as const } : x < 0.45 && L.canRaise ? { m: 'raise' as const, to: L.minTo + Math.floor(r() * 50) } : L.canCheck ? { m: 'check' as const } : { m: 'call' as const };
      const e = holdemAct(h, seat, act);
      if (e) holdemAct(h, seat, L.canCheck ? { m: 'check' } : { m: 'call' });
    }
    assert.equal(h.street, 'show', `seed ${seed} finished`);
    assert.equal(h.players.reduce((a, p) => a + p.stack, 0), total, `seed ${seed} conserved`);
  }
});
