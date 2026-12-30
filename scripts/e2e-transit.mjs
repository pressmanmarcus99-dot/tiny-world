// Two real browsers board the same train (and a ferry and a plane), ride it, see each other aboard, and get off.  node scripts/e2e-transit.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8153';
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
  p.on('console', (m) => { if (m.type() === 'error') errs.push(n + ' console: ' + m.text()); });
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await p.evaluate(() => document.getElementById('title-screen')?.remove());
  await p.waitForTimeout(1200);
  await p.evaluate(() => { const w = window.__f1.watch; w.wallet.data.money = 50000; w.makeTestCar('meridian', 0xc0392b, { x: 0, y: 0, yaw: 0 }); w.townReturn = { x: 0, y: 0, yaw: 0 }; w.openTown(); });
  await p.waitForTimeout(800);
  return p;
};
const A = await open('A'), B = await open('B');
const W = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, ms = 8000, arg) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await W(p, fn, arg)) return true; await p.waitForTimeout(150); } return false; };
const key = async (p, type, code) => { await W(p, ([t, c]) => window.dispatchEvent(new KeyboardEvent(t, { code: c, bubbles: true })), [type, code]); };
const tap = async (p, code) => { await key(p, 'keydown', code); await key(p, 'keyup', code); };
const ride = (p) => W(p, () => { const c = window.__f1.watch.country; return c.ride ? c.ride.key : null; });
const out = (n) => join(root, 'e2e-out', n);
for (const p of [A, B]) ok(await W(p, () => window.__f1.watch.debugCountry('e')), 'on the highway');
// a train is about to board; both stand beside it
const tkey = await W(A, () => window.__f1.watch.debugTransit('train', 0));
ok(!!tkey, 'a train service exists: ' + tkey);
const off = await W(A, () => window.__f1.watch.debugClock());
await W(B, ([k, o]) => { const w = window.__f1.watch; w.debugClock(o); const v = w.debugVehicle(k); w.country.debugAt(v.x + 4, v.y + 4, 0); }, [tkey, off]);
await A.waitForTimeout(2500);
await A.screenshot({ path: out('transit-platform.png') });
const m0 = await W(A, () => window.__f1.watch.wallet.money);
await tap(A, 'KeyE');
ok((await ride(A)) === tkey, 'A boarded the train: ' + (await ride(A)));
const m1 = await W(A, () => window.__f1.watch.wallet.money);
ok(m1 < m0, `the fare was charged (${m0} -> ${m1})`);
await tap(B, 'KeyE');
ok((await ride(B)) === tkey, 'B boarded the same train');
// they ride; the train leaves and moves
const v0 = await W(A, (k) => window.__f1.watch.debugVehicle(k), tkey);
await A.waitForTimeout(500);
ok(await until(A, (k) => { const v = window.__f1.watch.debugVehicle(k); return v && v.at < 0 && v.v > 5; }, 90000, tkey), 'the train left the station');
await A.waitForTimeout(6000);
const v1 = await W(A, (k) => window.__f1.watch.debugVehicle(k), tkey);
ok(Math.hypot(v1.x - v0.x, v1.y - v0.y) > 40, 'the train moved along the line: ' + Math.round(Math.hypot(v1.x - v0.x, v1.y - v0.y)) + ' m');
await A.screenshot({ path: out('transit-train-outside.png') });
await tap(A, 'KeyC'); await A.waitForTimeout(800);
await A.screenshot({ path: out('transit-train-cab.png') });
ok(await W(A, () => window.__f1.watch.country.ride.cam === 'in'), 'C switches to the cab view');
ok(await until(A, () => window.__f1.watch.world.crowd.some((p) => p.cv && p.cv.startsWith('ride:')), 8000), 'A sees B aboard (rider code)');
await tap(A, 'KeyC');
// it arrives and stops at the other end (the clock is wound on: a real crossing takes minutes)
for (const p of [A, B]) await W(p, () => window.__f1.watch.debugClock(window.__f1.watch.debugClock() + 150));
ok(await until(A, (k) => { const v = window.__f1.watch.debugVehicle(k); return v && v.at >= 0; }, 120000, tkey), 'the train arrived at a terminal');
await tap(A, 'KeyE');
ok((await ride(A)) === null, 'A got off');
ok(await W(A, () => !!window.__f1.watch.country.foot), 'A is on foot at the platform');
await A.screenshot({ path: out('transit-arrived.png') });
// a plane
await W(A, () => window.__f1.watch.debugTransit('plane', 0));
const poff = await W(A, () => window.__f1.watch.debugClock());
await W(B, (o) => { window.__f1.watch.debugClock(o); }, poff);
await tap(A, 'KeyE');
// the plane waits on the runway end: stand beside it
const pk = await W(A, () => window.__f1.watch.debugTransit('plane', 0));
await tap(A, 'KeyE');
ok((await ride(A)) === pk, 'A boarded the plane: ' + (await ride(A)));
ok(await until(A, (k) => { const v = window.__f1.watch.debugVehicle(k); return v && v.at < 0 && v.v > 100; }, 120000, pk), 'the plane is flying');
await A.waitForTimeout(3000);
const pv = await W(A, (k) => window.__f1.watch.debugVehicle(k), pk);
ok(pv.z > 100, 'the plane is in the air: ' + Math.round(pv.z) + ' m');
await A.screenshot({ path: out('transit-plane.png') });
// a ferry
const fk = await W(A, () => window.__f1.watch.debugTransit('ferry', 0));
await tap(A, 'KeyE');
ok((await ride(A)) === fk, 'A boarded the ferry: ' + (await ride(A)));
ok(await until(A, (k) => { const v = window.__f1.watch.debugVehicle(k); return v && v.at < 0 && v.v > 3; }, 150000, fk), 'the ferry sailed');
await A.waitForTimeout(8000);
const fv = await W(A, (k) => window.__f1.watch.debugVehicle(k), fk);
ok(Math.abs(fv.z) < 1, 'the ferry is at sea level');
await A.screenshot({ path: out('transit-ferry.png') });
console.log('errors:', errs.length ? errs.slice(0, 5) : 'none');
console.log(`${pass} passed, ${fail} failed`);
await browser.close();
server.kill();
process.exit(fail || errs.length ? 1 : 0);
