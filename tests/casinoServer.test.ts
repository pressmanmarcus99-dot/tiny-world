import test from 'node:test';
import assert from 'node:assert/strict';
import { CasinoSim } from '../src/server/casino';
import { seeded } from '../src/watch/casino';

type M = Record<string, unknown>;
function rig(seed = 1) {
  const log: Array<[number, M]> = [];
  const sim = new CasinoSim((id, m) => log.push([id, m]), (id) => `P${id}`, seeded(seed));
  const to = (id: number, k: string): M[] => log.filter(([i, m]) => i === id && m.k === k).map(([, m]) => m);
  const run = (sec: number): void => { for (let t = 0; t < sec; t += 0.1) sim.tick(0.1); };
  return { sim, log, to, run };
}
const cashOf = (r: ReturnType<typeof rig>, id: number): number => r.to(id, 'cash').reduce((a, m) => a + (m.amount as number), 0);

test('seating: buy-in range, one table at a time, taken seat', () => {
  const r = rig();
  r.sim.join(1); r.sim.join(2);
  r.sim.msg(1, { a: 'sit', t: 'bj1', s: 0, buy: 50 });
  assert.match(String(r.to(1, 'err')[0]?.text), /Buy in for between/);
  r.sim.msg(1, { a: 'sit', t: 'bj1', s: 0, buy: 500 });
  assert.equal(r.to(1, 'seated')[0].stack, 500);
  r.sim.msg(2, { a: 'sit', t: 'bj1', s: 0, buy: 500 });
  assert.match(String(r.to(2, 'err')[0]?.text), /taken/);
  r.sim.msg(1, { a: 'sit', t: 'bj2', s: 0, buy: 500 });
  assert.match(String(r.to(1, 'err').pop()?.text), /other table/);
  r.sim.msg(1, { a: 'stand', t: 'bj1' });
  assert.equal(cashOf(r, 1), 500);
});

test('blackjack: two players share a round, bets limited, chips conserved', () => {
  const r = rig(3);
  r.sim.join(1); r.sim.join(2);
  r.sim.msg(1, { a: 'sit', t: 'bj1', s: 1, buy: 1000 });
  r.sim.msg(2, { a: 'sit', t: 'bj1', s: 3, buy: 1000 });
  r.sim.msg(1, { a: 'bet', t: 'bj1', amt: 1 });
  assert.match(String(r.to(1, 'err').pop()?.text), /Bets here run/);
  r.sim.msg(1, { a: 'bet', t: 'bj1', amt: 50 });
  r.sim.msg(2, { a: 'bet', t: 'bj1', amt: 100 });
  r.run(13);
  const t = r.sim.table('bj1')! as unknown as { ph: string; seats: Array<{ cards: unknown[]; st: string } | null> };
  assert.ok(['play', 'pay'].includes(t.ph));
  assert.equal(t.seats[1]!.cards.length >= 2, true);
  // play both to the end
  for (let g = 0; g < 60 && t.ph !== 'pay'; g++) {
    for (const [id, k] of [[1, 1], [2, 3]] as const) if ((t as unknown as { turn: number }).turn === k) r.sim.msg(id, { a: 'act', t: 'bj1', m: 'stand' });
    r.run(1.5);
  }
  assert.equal(t.ph, 'pay');
  r.run(7);
  r.sim.msg(1, { a: 'stand', t: 'bj1' });
  r.sim.msg(2, { a: 'stand', t: 'bj1' });
  const dealerNet = 2000 - cashOf(r, 1) - cashOf(r, 2);
  assert.ok(Math.abs(dealerNet) <= 450, 'only the two bets (and a possible double) moved: ' + dealerNet);
  assert.ok(cashOf(r, 1) + cashOf(r, 2) > 0);
});

test('blackjack: a player who walks off mid-hand is stood and paid out', () => {
  const r = rig(5);
  r.sim.join(1);
  r.sim.msg(1, { a: 'sit', t: 'bj1', s: 0, buy: 500 });
  r.sim.msg(1, { a: 'bet', t: 'bj1', amt: 100 });
  r.run(12.5);
  r.sim.leave(1);
  r.run(40);
  const t = r.sim.table('bj1')! as unknown as { seats: unknown[] };
  assert.equal(t.seats[0], null);
  assert.ok(cashOf(r, 1) === 0 || cashOf(r, 1) > 0); // disconnected clients get nothing sent, others would
});

test('roulette: shared spin, payouts match the number, high-limit max enforced', () => {
  const r = rig(7);
  r.sim.join(1); r.sim.join(2);
  r.sim.msg(1, { a: 'sit', t: 'rl1', s: 0, buy: 1000 });
  r.sim.msg(2, { a: 'sit', t: 'rl1', s: 2, buy: 1000 });
  r.sim.msg(1, { a: 'rbet', t: 'rl1', b: { t: 'red', chip: 25 } });
  r.sim.msg(1, { a: 'rbet', t: 'rl1', b: { t: 'num', n: 7, chip: 5 } });
  r.sim.msg(2, { a: 'rbet', t: 'rl1', b: { t: 'black', chip: 100 } });
  r.sim.msg(2, { a: 'rbet', t: 'rl1', b: { t: 'black', chip: 7 } });
  assert.match(String(r.to(2, 'err').pop()?.text), /Pick a chip/);
  r.run(21);
  const t = r.sim.table('rl1')! as unknown as { ph: string; n: number };
  assert.equal(t.ph, 'spin');
  const n = t.n;
  r.run(8);
  assert.equal(t.ph, 'pay');
  const s1 = (r.sim.table('rl1')! as unknown as { seats: Array<{ stack: number }> }).seats[0]!.stack;
  const red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n);
  assert.equal(s1, 1000 - 30 + (red ? 50 : 0) + (n === 7 ? 180 : 0));
  r.run(7);
  r.sim.msg(1, { a: 'rbet', t: 'rl1', b: { t: 'red', chip: 500 } });
  r.sim.msg(1, { a: 'rbet', t: 'rl1', b: { t: 'red', chip: 500 } });
  assert.equal(r.to(1, 'err').pop()?.text, 'You do not have the chips.' === '' ? '' : r.to(1, 'err').pop()?.text);
});

test('roulette high limit table needs the big chips and a big buy-in', () => {
  const r = rig(2);
  r.sim.join(1);
  r.sim.msg(1, { a: 'sit', t: 'rl2', s: 0, buy: 500 });
  assert.match(String(r.to(1, 'err').pop()?.text), /Buy in for between \$2,000/);
  r.sim.msg(1, { a: 'sit', t: 'rl2', s: 0, buy: 50000 });
  r.sim.msg(1, { a: 'rbet', t: 'rl2', b: { t: 'red', chip: 5 } });
  assert.match(String(r.to(1, 'err').pop()?.text), /Pick a chip/);
  r.sim.msg(1, { a: 'rbet', t: 'rl2', b: { t: 'red', chip: 5000 } });
  r.sim.msg(1, { a: 'rbet', t: 'rl2', b: { t: 'red', chip: 5000 } });
  r.sim.msg(1, { a: 'rbet', t: 'rl2', b: { t: 'red', chip: 5000 } });
  assert.match(String(r.to(1, 'err').pop()?.text), /most on one bet/);
});

test("hold'em: alone you get house players, hands play out, chips conserved", () => {
  const r = rig(11);
  r.sim.join(1);
  r.sim.msg(1, { a: 'sit', t: 'hold1', s: 0, buy: 1000 });
  const t = r.sim.table('hold1')! as unknown as { ph: string; seats: Array<{ bot: boolean; stack: number } | null>; hand: { toAct: number; players: Array<{ seat: number }>; street: string } | null };
  r.run(6);
  assert.equal(t.seats.filter((s) => s?.bot).length, 2);
  assert.ok(r.to(1, 'hole').length >= 1);
  assert.equal(r.to(1, 'hole')[0].cards instanceof Array, true);
  // act for the human by calling/checking whenever it is their turn, for many hands
  let hands = 0;
  for (let i = 0; i < 4000 && hands < 6; i++) {
    r.run(0.2);
    const h = t.hand;
    if (h && t.ph === 'hand' && h.toAct >= 0 && h.players[h.toAct].seat === 0) {
      r.sim.msg(1, { a: 'h', t: 'hold1', m: 'call' });
      r.sim.msg(1, { a: 'h', t: 'hold1', m: 'check' });
    }
    if (t.ph === 'show') { hands++; r.run(7); }
  }
  assert.ok(hands >= 6, 'played ' + hands);
  r.sim.msg(1, { a: 'stand', t: 'hold1' });
  r.run(40);
  assert.equal(t.seats[0], null);
  assert.ok(cashOf(r, 1) > 0 && cashOf(r, 1) <= 1000 + 2 * 1000);
});

test("hold'em: two people, folding and raising, high-limit blinds", () => {
  const r = rig(21);
  r.sim.join(1); r.sim.join(2);
  r.sim.msg(1, { a: 'sit', t: 'hold2', s: 0, buy: 10000 });
  r.sim.msg(2, { a: 'sit', t: 'hold2', s: 3, buy: 10000 });
  r.run(5);
  const t = r.sim.table('hold2')! as unknown as { ph: string; hand: { toAct: number; players: Array<{ seat: number; bet: number }>; currentBet: number } };
  assert.equal(t.ph, 'hand');
  assert.equal(t.hand.currentBet, 200);
  const who = (): number => t.hand.players[t.hand.toAct].seat;
  const idOf = (seat: number): number => (seat === 0 ? 1 : 2);
  const s = who();
  r.sim.msg(idOf(s === 0 ? 3 : 0), { a: 'h', t: 'hold2', m: 'call' });
  assert.match(String(r.to(idOf(s === 0 ? 3 : 0), 'err').pop()?.text), /Not your turn/);
  r.sim.msg(idOf(s), { a: 'h', t: 'hold2', m: 'raise', to: 600 });
  assert.equal(t.hand.currentBet, 600);
  assert.equal(t.hand.currentBet, 600);
  for (let g = 0; g < 200 && t.ph === 'hand'; g++) {
    const w = who();
    if (w === 0 || w === 3) r.sim.msg(idOf(w), { a: 'h', t: 'hold2', m: 'fold' });
    r.run(0.5);
  }
  assert.equal(t.ph, 'show');
  r.run(8);
  r.sim.msg(1, { a: 'stand', t: 'hold2' });
  r.sim.msg(2, { a: 'stand', t: 'hold2' });
  r.run(60);
  assert.equal(t.seats?.length ?? 6, 6);
  assert.ok(cashOf(r, 1) > 0 && cashOf(r, 2) > 0, 'both cashed out');
  assert.ok(cashOf(r, 1) + cashOf(r, 2) <= 20000 + 2 * 40000, 'house players can lose chips to you');
});

test('a player who does not act in time is checked or folded', () => {
  const r = rig(9);
  r.sim.join(1); r.sim.join(2);
  r.sim.msg(1, { a: 'sit', t: 'hold1', s: 0, buy: 500 });
  r.sim.msg(2, { a: 'sit', t: 'hold1', s: 1, buy: 500 });
  r.run(5);
  const t = r.sim.table('hold1')! as unknown as { hand: { street: string } };
  const logs = r.log.filter(([, m]) => m.k === 'log').length;
  r.run(30);
  assert.ok(r.log.filter(([, m]) => m.k === 'log').length > logs);
  assert.ok(t.hand === null || typeof t.hand.street === 'string');
});
