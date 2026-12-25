// Eating out together: a booking with an invited friend, joining the table, paying three ways.  npm run e2e:dining
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8142';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const errs = [];
const open = async (n) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(n + ': ' + e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await p.waitForTimeout(1200);
  return p;
};
const A = await open('A'), B = await open('B');
const W = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await W(p, fn)) return true; await p.waitForTimeout(250); } return false; };
const panel = (p, k, id) => W(p, ([k, id]) => window.__f1.watch.place.onPanel(k, id), [k, id]);
const phoneB = await W(B, () => window.__f1.watch.world.phone);
ok(!!phoneB, 'B has a phone number ' + phoneB);
for (const p of [A, B]) await W(p, () => { const w = window.__f1.watch; w.wallet.data.money = 1000; w.world.clockOffset = 13 * 60000 - (Date.now() % (24 * 60000)); });
const enter = async (p) => { await W(p, () => window.__f1.watch.devGoto('trattoria', 0)); await p.waitForTimeout(200); await p.keyboard.press('KeyE'); await p.waitForTimeout(500); return W(p, () => window.__f1.watch.state); };
ok((await enter(A)) === 'place', 'A inside');
ok((await enter(B)) === 'place', 'B inside');
// A has a booking for two with B invited, and checks in
await W(A, (ph) => { const w = window.__f1.watch; w.wallet.addReservation({ place: w.place.bid, at: w.clockNow(), party: 2, invited: [ph] }, w.clockNow()); w.world.dineInvite([ph], 'Test Trattoria', '1:00 PM'); }, phoneB);
await A.waitForTimeout(600);
const sms = await W(B, () => JSON.stringify(window.__f1.watch.world.inbox ?? []));
ok(/invited you to dinner/.test(sms), 'B was texted the invitation');
await W(A, () => { const p = window.__f1.watch.place; const w = window.__f1.watch.walker; w.x = p.layout.customer.x; w.y = p.layout.customer.y; w.yaw = p.layout.customer.yaw; });
await A.keyboard.press('KeyE'); await A.waitForTimeout(300);
await panel(A, 'pl:host', 'party:2'); await A.waitForTimeout(600);
ok(await W(A, () => window.__f1.watch.place.dine?.stage === 'called'), 'A has the table');
ok(await until(B, () => window.__f1.watch.world.dineTables.length === 1), "B is told about A's table");
await W(B, () => { const p = window.__f1.watch.place; const w = window.__f1.watch.walker; w.x = p.layout.customer.x; w.y = p.layout.customer.y; w.yaw = p.layout.customer.yaw; });
await B.bringToFront(); await B.waitForTimeout(900); await W(B, () => window.__f1.watch.place.interact()); await B.waitForTimeout(300);
const btn = await W(B, () => [...document.querySelectorAll('#w-panel button')].map((b) => b.textContent).find((t) => /Join/.test(t)));
ok(!!btn, 'B sees a join button: ' + btn + ' / ' + await W(B, () => window.__f1.watch.ui.panelKind + '|' + [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent).join(';')));
await W(B, () => { const b = [...document.querySelectorAll('#w-panel button')].find((x) => /Join/.test(x.textContent)); b.click(); });
ok(await until(B, () => window.__f1.watch.place.dine?.stage === 'called'), 'B has the same table');
const tA = await W(A, () => window.__f1.watch.place.dine.table), tB = await W(B, () => window.__f1.watch.place.dine.table);
ok(tA === tB, `same table ${tA}/${tB}`);
// both sit
for (const p of [A, B]) {
  await W(p, () => { const q = window.__f1.watch.place; const t = q.layout.tables[q.dine.table]; const sh = q.share; const s = t.seats[sh && !sh.isHost ? Math.min(sh.seat, t.seats.length - 1) : 0]; const w = window.__f1.watch.walker; w.x = s.x; w.y = s.y; w.yaw = s.yaw; });
  await p.bringToFront(); await p.waitForTimeout(900); await W(p, () => window.__f1.watch.place.interact()); await p.waitForTimeout(400);
}
const seats = await Promise.all([A, B].map((p) => W(p, () => { const d = window.__f1.watch.place.dine; return d.seat && `${d.seat.x.toFixed(1)},${d.seat.y.toFixed(1)}`; })));
ok(seats[0] && seats[1] && seats[0] !== seats[1], 'different seats: ' + seats);
await A.screenshot({ path: join(root, 'e2e-out', 'dining-table.png') }).catch(() => {});
// A's dish appears on B's screen
await A.bringToFront(); await A.waitForTimeout(300);
await W(A, () => { const q = window.__f1.watch.place; q.dine.onTable = [{ id: 'x', name: 'Steak', price: 1, prop: 'plate', col: 0xcc4422, mood: 1, fill: 1, prep: 1 }]; });
await A.waitForTimeout(700);
ok(await until(B, () => window.__f1.watch.place.friendFood.size === 1, 5000), "B sees A's plate");
await W(A, () => { window.__f1.watch.place.dine.onTable = []; }); await A.waitForTimeout(700);
ok(await until(B, () => window.__f1.watch.place.friendFood.size === 0, 5000), 'and it is cleared when the plate is');
// bills: A had $30 of food, B $12
const bill = async (name, amount) => {
  for (const [p, amt] of [[A, 30], [B, 12]]) {
    await W(p, ([amt]) => { const q = window.__f1.watch.place; q.dine.ordered = [{ id: 'x', name: 'Dinner', price: amt, prop: 'plate', fill: 1, mood: 1 }]; q.dine.stage = 'bill'; q.dine.billPaid = false; q.billPanel(); }, [amt]);
    p._m = await W(p, () => window.__f1.watch.wallet.money);
  }
  await panel(A, 'pl:bill', 'smode:' + name); await A.waitForTimeout(400);
  await panel(A, 'pl:bill', 'ssend'); await panel(B, 'pl:bill', 'ssend');
  ok(await until(A, () => window.__f1.watch.place.share?.due !== null) && await until(B, () => window.__f1.watch.place.share?.due !== null), `${name}: both told what they owe`);
  const dues = await Promise.all([A, B].map((p) => W(p, () => window.__f1.watch.place.share.due)));
  ok(JSON.stringify(dues) === JSON.stringify(amount), `${name}: dues ${dues}`);
  await panel(A, 'pl:bill', 'tip:0'); await panel(B, 'pl:bill', 'tip:0'); await A.waitForTimeout(400);
  const paid = await Promise.all([A, B].map(async (p) => p._m - (await W(p, () => window.__f1.watch.wallet.money))));
  ok(JSON.stringify(paid) === JSON.stringify(amount), `${name}: paid ${paid}`);
};
await bill('split', [21, 21]);
console.log(`dining e2e: ${pass} pass, ${fail} fail`, errs.join('|'));
await browser.close(); server.kill();
process.exit(fail || errs.length ? 1 : 0);
