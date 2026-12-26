import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social, type AccountStorage } from '../src/server/social';
import { MENUS } from '../src/watch/scape';
import { Wallet, type StorageLike } from '../src/watch/save';

type Out = Array<{ id: number; m: Record<string, any> }>;
const memoryStorage = (): StorageLike => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};
function world(storage?: AccountStorage) {
  const out: Out = [];
  const t = { v: 1_000_000 };
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }), storage, () => t.v);
  const last = (id: number, type: string) => [...out].reverse().find((o) => o.id === id && o.m.type === type)?.m;
  const count = (id: number, type: string) => out.filter((o) => o.id === id && o.m.type === type).length;
  return { s, out, t, last, count };
}

test('money: sent to a friend, held on the server, credited once, both players told by text', () => {
  const { s, last, count, t } = world();
  s.connect(1, 'A');
  s.connect(2, 'B');
  s.hello(1, 'A', 'cid-aaaaaa');
  const b = s.hello(2, 'B', 'cid-bbbbbb');
  s.sendCash(1, { to: b.phone, amt: 250, tok: 't1', note: 'for lunch' });
  assert.equal(last(1, 'cashOk')!.amt, 250);
  const waiting = last(2, 'cash')!.cash;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].from, 'A');
  assert.equal(waiting[0].note, 'for lunch');
  assert.match(last(2, 'sms')!.msg.body, /A sent you \$250/);
  assert.match(last(1, 'sms')!.msg.body, /You sent \$250 to B/);
  t.v += 5000;
  s.sendCash(1, { to: b.phone, amt: 250, tok: 't1' });
  assert.equal(count(1, 'cashOk'), 2);
  assert.equal(count(2, 'cash'), 1, 'a re-sent transfer is confirmed again but never queued twice');
  const id = waiting[0].id;
  s.claimCash(2, { id });
  assert.equal(last(2, 'cash')!.cash.length, 0);
  s.claimCash(2, { id });
  assert.equal(last(2, 'cash')!.cash.length, 0);
});

test('money: bad amounts, strangers, yourself and floods are refused', () => {
  const { s, last, t } = world();
  s.connect(1, 'A');
  s.connect(2, 'B');
  const a = s.hello(1, 'A', 'cid-aaaaaa');
  const b = s.hello(2, 'B', 'cid-bbbbbb');
  for (const amt of [0, -5, 1.5, NaN, 'x', 1_000_001, Infinity]) {
    t.v += 5000;
    s.sendCash(1, { to: b.phone, amt, tok: `x${String(amt)}` });
    assert.ok(last(1, 'cashErr'), `amount ${String(amt)} refused`);
  }
  s.sendCash(1, { to: '000', amt: 5, tok: 'n1' });
  assert.match(last(1, 'cashErr')!.error, /not/);
  s.sendCash(1, { to: a.phone, amt: 5, tok: 'n2' });
  assert.match(last(1, 'cashErr')!.error, /own/);
  t.v += 5000;
  s.sendCash(1, { to: b.phone, amt: 5, tok: 'ok1' });
  assert.equal(last(1, 'cashOk')!.amt, 5);
  s.sendCash(1, { to: b.phone, amt: 5, tok: 'ok2' });
  assert.match(last(1, 'cashErr')!.error, /Slow down/);
  assert.equal(last(1, 'cashErr')!.tok, 'ok2', 'the refusal names the transfer so the sender gets the money back');
});

test('money waiting for an offline friend survives a server restart', () => {
  let saved = '';
  const storage: AccountStorage = { load: () => saved || null, save: (x) => void (saved = x) };
  const w1 = world(storage);
  w1.s.connect(1, 'A');
  w1.s.connect(2, 'B');
  w1.s.hello(1, 'A', 'cid-aaaaaa');
  const b = w1.s.hello(2, 'B', 'cid-bbbbbb');
  w1.s.disconnect(2);
  w1.s.sendCash(1, { to: b.phone, amt: 40, tok: 'z1' });
  w1.s.save();
  const w2 = world(storage);
  w2.s.connect(7, 'B');
  w2.s.hello(7, 'B', 'cid-bbbbbb');
  w2.s.cashHello(7);
  assert.equal(w2.last(7, 'cash')!.cash[0].amt, 40);
});

test('keepsake gifts carry the giver, time and note', () => {
  const { s, last } = world();
  s.connect(1, 'A');
  s.connect(2, 'B');
  s.hello(1, 'A', 'cid-aaaaaa');
  const b = s.hello(2, 'B', 'cid-bbbbbb');
  const cat = findGood();
  s.gift(1, { to: b.phone, shop: cat.shop, item: cat.item, tok: 'g1', note: 'happy birthday\u0007!' });
  const g = last(2, 'gifts')!.gifts[0];
  assert.equal(g.from, 'A');
  assert.equal(g.t, 1_000_000);
  assert.equal(g.note, 'happy birthday !');
  s.gift(1, { to: b.phone, shop: cat.shop, item: cat.item, tok: 'g1' });
  assert.equal(last(2, 'gifts')!.gifts.length, 1, 'a repeated token is confirmed but not delivered twice');
  assert.equal(last(1, 'giftOk')!.tok, 'g1');
});

test('wallet: money and gifts leave the sender once, come back on refusal, and a repeat transfer is credited once', () => {
  const store = memoryStorage();
  const w = new Wallet(store);
  w.data.money = 500;
  assert.equal(w.queueCash('555', 600, ''), null, 'cannot send more than you have');
  assert.equal(w.queueCash('555', -5, ''), null);
  assert.equal(w.queueCash('555', 2.5, ''), null);
  const e = w.queueCash('555', 200, 'hi')!;
  assert.equal(w.money, 300);
  assert.ok(w.settle(e.tok, true));
  assert.equal(w.money, 500, 'refused: money returns');
  assert.equal(w.settle(e.tok, true), null, 'cannot be refunded twice');
  const e2 = w.queueCash('555', 100, '')!;
  assert.ok(w.settle(e2.tok, false));
  assert.equal(w.money, 400, 'confirmed: money stays gone');
  const e3 = w.queueCash('555', 50, '')!;
  const again = new Wallet(store);
  assert.equal(again.data.outbox[0].tok, e3.tok, 'the outbox survives a reload');
  assert.equal(again.money, 350);
  assert.equal(w.receiveCash('7:100', 25), true);
  assert.equal(w.receiveCash('7:100', 25), false, 'the same transfer is never credited twice');
  assert.equal(w.money, 375);
  assert.equal(w.receiveCash('8:100', 1e9), false, 'absurd amounts are refused');
  const cat = findGood();
  w.stowShelf(cat.shop, { id: cat.item, name: 'Thing', fill: 0, mood: 5, sell: 90 });
  const key = `${cat.shop}:${cat.item}`;
  const g = w.queueGift(key, '555', 'enjoy')!;
  assert.equal(w.data.bag[key], undefined);
  assert.ok(w.settle(g.tok, true));
  assert.equal(w.data.bag[key].qty, 1, 'refused gift comes back');
  w.addKeepsake({ name: 'Thing', shop: cat.shop, from: 'A', t: 5 });
  assert.equal(w.data.keeps.length, 1);
  assert.equal(new Wallet(store).data.keeps.length, 1, 'keepsakes persist');
});

function findGood(): { shop: string; item: string } {
  // any catalogued good that can be given
  const shop = Object.keys(MENUS).find((k) => MENUS[k].items.length)!;
  return { shop, item: MENUS[shop].items[0].id };
}
