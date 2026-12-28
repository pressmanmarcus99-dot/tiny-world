import test from 'node:test';
import assert from 'node:assert/strict';
import { RL_CELLS, WHEEL_ORDER, chipsFor } from '../src/watch/casinoMode';
import { CasinoSim } from '../src/server/casino';
import { seatPos, tableById, TABLES } from '../src/watch/casinoTables';
import { seeded } from '../src/watch/casino';

test('chips are broken into the largest denominations first and capped', () => {
  assert.deepEqual(chipsFor(630, [5, 25, 100, 500]), [500, 100, 25, 5]);
  assert.deepEqual(chipsFor(7, [5, 25]), [5, 5]);
  assert.ok(chipsFor(1_000_000, [5, 25, 100, 500]).length <= 14);
  assert.deepEqual(chipsFor(250000, [1000, 5000, 25000, 100000]), [100000, 100000, 25000, 25000]);
});

test('the wheel has every number once and the layout every bet exactly once', () => {
  assert.deepEqual([...WHEEL_ORDER].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => i));
  const ids = RL_CELLS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(RL_CELLS.length, 37 + 3 + 3 + 6);
});

test('every cell of the layout is a bet the server accepts', () => {
  const log: Array<Record<string, unknown>> = [];
  const sim = new CasinoSim((_, m) => log.push(m), () => 'P', seeded(1));
  sim.join(1);
  sim.msg(1, { a: 'sit', t: 'rl1', s: 0, buy: 5000 });
  for (const c of RL_CELLS) sim.msg(1, { a: 'rbet', t: 'rl1', b: { ...c.bet, chip: 5 } });
  assert.equal(log.filter((m) => m.k === 'err').length, 0);
});

test('seats do not overlap their table or each other', () => {
  for (const t of TABLES) {
    const ps = Array.from({ length: t.seats }, (_, k) => seatPos(t, k));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) assert.ok(Math.hypot(ps[i].x - ps[j].x, ps[i].y - ps[j].y) > 0.9, `${t.id} ${i}/${j}`);
  }
  assert.equal(tableById('holdv')!.buyMin, 40000);
});

test('stakes climb: floor, high limit and VIP bet limits and buy-ins', () => {
  const max = (g: string, tier: string) => TABLES.find((t) => t.game === g && t.tier === tier)!;
  assert.ok(max('bj', 'high').max > max('bj', 'floor').max * 10);
  assert.ok(max('bj', 'vip').max >= 100000);
  assert.ok(max('hold', 'vip').blinds![1] > max('hold', 'high').blinds![1]);
});
