// Lucky Strike in two real browsers: both sit at the same tables, play blackjack, roulette and hold'em.  node scripts/e2e-casino.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8151';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const errs = [];
const open = async (n) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(n + ': ' + e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await p.evaluate(() => document.getElementById('title-screen')?.remove());
  await p.waitForTimeout(1200);
  await p.evaluate(() => { const w = window.__f1.watch; w.wallet.data.money = 50000; w.townReturn = { x: 0, y: 0, yaw: 0 }; w.bld = 'casino'; w.enterAway(); });
  await p.waitForTimeout(800);
  return p;
};
const A = await open('A'), B = await open('B');
const W = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, ms = 8000, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await W(p, fn, arg)) return true; await p.waitForTimeout(150); } return false; };
const key = async (p, code) => { await p.bringToFront(); await W(p, (c) => window.dispatchEvent(new KeyboardEvent('keydown', { code: c, bubbles: true })), code); await p.waitForTimeout(80); };
const go = async (p, spotId) => { await W(p, (id) => { const w = window.__f1.watch; const sp = w.scape.spots.find((s) => s.id === id); w.walker.x = sp.x; w.walker.y = sp.y; w.walker.yaw = sp.yaw; w.interactAway(); }, spotId); await p.waitForTimeout(250); };
const hud = (p) => W(p, () => [...document.querySelectorAll('div')].map((d) => d.textContent).find((t) => /Chips|BUY IN/.test(t) && t.length < 400) ?? '');
ok(await until(A, () => window.__f1.watch.world.casinoSnap.size >= 9), 'A has all nine table snapshots');
ok(await until(B, () => window.__f1.watch.world.casinoSnap.size >= 9), 'B has all nine table snapshots');
// blackjack: both sit at bj1
await go(A, 'seat:bj1:0'); ok((await hud(A)).includes('BUY IN'), 'A sees the buy-in prompt');
await key(A, 'Enter');
await go(B, 'seat:bj1:2'); await key(B, 'Enter');
ok(await until(A, () => window.__f1.watch.casinoC.seated?.t.id === 'bj1'), 'A is seated at bj1');
ok(await until(B, () => window.__f1.watch.casinoC.seated?.t.id === 'bj1'), 'B is seated at bj1');
ok(await until(A, () => window.__f1.watch.world.casinoSnap.get('bj1')?.seats.filter(Boolean).length === 2), 'A sees both players at the table');
ok((await W(A, () => window.__f1.watch.wallet.money)) < 50000, 'A paid the buy-in');
await key(A, 'Space'); await key(B, 'Space');
ok(await until(A, () => window.__f1.watch.world.casinoSnap.get('bj1')?.ph === 'play' || window.__f1.watch.world.casinoSnap.get('bj1')?.ph === 'pay', 16000), 'the hand is dealt after the betting window');
await A.waitForTimeout(500);
await A.screenshot({ path: join(root, 'e2e-out', 'casino-bj-A.png') });
let paid = false;
for (let i = 0; i < 30 && !paid; i++) { for (const p of [A, B]) await key(p, 'KeyS'); await A.waitForTimeout(400); paid = await W(A, () => window.__f1.watch.world.casinoSnap.get('bj1')?.ph === 'pay'); }
ok(paid, 'the round ends and pays');
await A.screenshot({ path: join(root, 'e2e-out', 'casino-bj-pay.png') });
await key(A, 'KeyF'); await key(B, 'KeyF');
ok(await until(A, () => !window.__f1.watch.casinoC.seated, 12000), 'A stood up and was cashed out');
ok((await W(A, () => window.__f1.watch.wallet.data.tableChips)) === 0, 'no chips left on the table');
// hold'em, high limit: A alone gets house players
await go(A, 'seat:hold2:0');
ok((await hud(A)).includes('BUY IN'), 'buy-in prompt at high limit');
ok((await hud(A)).includes('$4,000'), 'high-limit buy-in starts at $4,000');
await key(A, 'ArrowUp'); await key(A, 'Enter');
ok(await until(A, () => window.__f1.watch.casinoC.seated?.t.id === 'hold2'), 'A is seated at the high-limit table');
ok(await until(A, () => { const s = window.__f1.watch.world.casinoSnap.get('hold2'); return s?.ph === 'hand' && s.seats.filter((x) => x?.bot).length === 2; }, 14000), 'house players join and a hand starts');
ok(await until(A, () => window.__f1.watch.world.casinoHole.get('hold2')?.length === 2), 'A has two hole cards');
await A.waitForTimeout(600);
await A.screenshot({ path: join(root, 'e2e-out', 'casino-hold.png') });
for (let i = 0; i < 40; i++) {
  const mine = await W(A, () => { const s = window.__f1.watch.world.casinoSnap.get('hold2'); return s?.toAct === 0; });
  if (mine) await key(A, 'KeyX');
  await A.waitForTimeout(500);
  if (await W(A, () => window.__f1.watch.world.casinoSnap.get('hold2')?.ph === 'show')) break;
}
ok(await until(A, () => window.__f1.watch.world.casinoSnap.get('hold2')?.ph === 'show', 20000), 'the hand reaches a showdown');
await key(A, 'KeyF');
// roulette
await go(B, 'seat:rl1:1'); await key(B, 'Enter');
ok(await until(B, () => window.__f1.watch.casinoC.seated?.t.id === 'rl1'), 'B sits at roulette');
await key(B, 'ArrowRight'); await key(B, 'Space');
ok(await until(B, () => window.__f1.watch.world.casinoSnap.get('rl1')?.seats[1]?.bets.length === 1), 'a chip is on the layout');
await B.screenshot({ path: join(root, 'e2e-out', 'casino-rl.png') });
ok(await until(B, () => window.__f1.watch.world.casinoSnap.get('rl1')?.ph === 'spin', 26000), 'the wheel spins');
await B.waitForTimeout(3000);
await B.screenshot({ path: join(root, 'e2e-out', 'casino-rl-spin.png') });
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
console.log(`casino e2e: ${pass} ok, ${fail} failed`);
await browser.close(); server.kill();
process.exit(fail ? 1 : 0);
