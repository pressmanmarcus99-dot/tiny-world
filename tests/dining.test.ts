import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/server/social';

type Out = { id: number; m: Record<string, any> };
const setup = (n = 3) => {
  const out: Out[] = [];
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }));
  const phones: string[] = [];
  for (let id = 1; id <= n; id++) {
    s.connect(id, `P${id}`);
    phones.push(s.hello(id, `P${id}`, `cid-${id}xxxxxxx`).phone);
    s.setPlace(id, 'in:burger');
    s.setPos(id, { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand' });
  }
  const last = (id: number, type: string) => [...out].reverse().find((o) => o.id === id && o.m.type === type)?.m;
  const all = (id: number, type: string) => out.filter((o) => o.id === id && o.m.type === type).map((o) => o.m);
  return { s, out, last, all, phones };
};

test('an invitation is texted to the friend', () => {
  const { s, out, phones } = setup();
  s.dineInvite(1, { phones: [phones[1], '000-0000'], label: 'Chez Test', when: '7:30 PM' });
  const sms = out.find((o) => o.id === 2 && o.m.type === 'sms')?.m.msg;
  assert.match(sms.body, /invited you to dinner at Chez Test at 7:30 PM/);
});

test('only invited friends can join the open table, up to its size', () => {
  const { s, last, phones } = setup(4);
  s.dineOpen(1, { table: 2, invited: [phones[1]], seats: 4 });
  assert.equal(last(2, 'dineAvail')?.tables.length, 1);
  assert.equal(last(3, 'dineAvail')?.tables.length, 0, 'not invited: not listed');
  s.dineJoin(3, 1);
  assert.match(last(3, 'dineErr')?.error, /private/);
  s.dineJoin(2, 1);
  assert.equal(last(2, 'dineJoined')?.table, 2);
  assert.equal(last(2, 'dineJoined')?.seat, 3);
  assert.equal(last(1, 'dineMembers')?.members.length, 2);
  assert.equal(last(2, 'dineAvail')?.tables.length, 0, 'already at the table');
});

const sit = (extra = {}) => {
  const t = setup();
  t.s.dineOpen(1, { table: 0, invited: [t.phones[1], t.phones[2]], seats: 4 });
  t.s.dineJoin(2, 1);
  t.s.dineJoin(3, 1);
  return t;
};

test('the host can pay for everyone', () => {
  const { s, last } = sit();
  s.dineMode(1, 'host');
  s.dineBill(1, 10, false);
  s.dineBill(2, 20, false);
  assert.equal(last(1, 'dineDue'), undefined, 'waits for everyone');
  s.dineBill(3, 5.5, false);
  assert.equal(last(1, 'dineDue')?.amount, 35.5);
  assert.equal(last(2, 'dineDue')?.amount, 0);
  assert.equal(last(3, 'dineDue')?.amount, 0);
});

test('the check can be split equally, rounding up to the cent', () => {
  const { s, last } = sit();
  s.dineMode(1, 'split');
  s.dineBill(1, 10, false);
  s.dineBill(2, 20, false);
  s.dineBill(3, 0, false);
  for (const id of [1, 2, 3]) assert.equal(last(id, 'dineDue')?.amount, 10);
});

test('each can pay for their own, and anyone can settle alone without waiting', () => {
  const { s, last } = sit();
  s.dineMode(1, 'own');
  s.dineBill(2, 12, true);
  assert.equal(last(2, 'dineDue')?.amount, 12);
  s.dineBill(1, 7, false);
  s.dineBill(3, 9, false);
  assert.equal(last(1, 'dineDue')?.amount, 7);
  assert.equal(last(3, 'dineDue')?.amount, 9);
});

test('if the host walks out, the rest pay their own; the table closes when empty', () => {
  const { s, last } = sit();
  s.dineMode(1, 'host');
  s.setPlace(1, 'elsewhere');
  s.dineBill(2, 4, false);
  s.dineBill(3, 6, false);
  assert.equal(last(2, 'dineDue')?.amount, 4);
  assert.equal(last(3, 'dineDue')?.amount, 6);
  s.dineJoin(2, 1);
  assert.match(last(2, 'dineErr')?.error, /gone/);
});

test('what is on your plate is shown to the others at the table, and cleared when you leave', () => {
  const { s, last } = sit();
  s.dineFood(2, [{ p: 'plate', c: 0xff0000 }, { p: 'bad prop!', c: 1 }, { p: 'cup', c: 5 }]);
  assert.deepEqual(last(1, 'dineFood')?.dishes, [{ p: 'plate', c: 0xff0000 }, { p: 'cup', c: 5 }]);
  assert.equal(last(3, 'dineFood')?.id, 2);
  s.dineLeave(2);
  assert.deepEqual(last(1, 'dineFood')?.dishes, []);
});
