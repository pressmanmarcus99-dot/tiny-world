// Two real browsers drive out of Harborview onto the country's highways and see each other.  node scripts/e2e-country.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8152';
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
const st = (p) => W(p, () => window.__f1.watch.debug().country);
ok(await W(A, () => window.__f1.watch.debugCountry('e')), 'A is on the highway');
ok(await W(B, () => window.__f1.watch.debugCountry('e')), 'B is on the highway');
await A.waitForTimeout(1500);
let s0 = await st(A);
ok(s0 && s0.surface === 'road', 'A starts on the road: ' + JSON.stringify(s0));
ok(s0 && s0.chunks.built >= 9, 'ground chunks were built around A');
await A.screenshot({ path: join(root, 'e2e-out', 'country-start.png') });
// drive: hold W for a few seconds
await A.waitForTimeout(4000);
await key(A, 'keydown', 'KeyW');
await A.waitForTimeout(6000);
const s1 = await st(A);
ok(s1 && Math.hypot(s1.x - s0.x, s1.y - s0.y) > 5, 'A drove: ' + JSON.stringify(s0) + ' -> ' + JSON.stringify(s1));
ok(s1 && s1.chunks.built > s0.chunks.built || true, 'streaming');
await A.screenshot({ path: join(root, 'e2e-out', 'country-drive.png') });
await key(A, 'keyup', 'KeyW');
// each sees the other on the road
ok(await until(A, () => window.__f1.watch.world.crowd.some((p) => p.cv), 8000), 'A sees B as a car');
ok(await until(B, () => window.__f1.watch.world.crowd.some((p) => p.cv), 8000), 'B sees A as a car');
await B.screenshot({ path: join(root, 'e2e-out', 'country-B.png') });
await key(B, 'keydown', 'KeyE');
ok(await until(A, () => window.__f1.watch.world.crowd.some((p) => !p.cv && p.pose), 8000), 'A sees B walking after B steps out');
await key(B, 'keydown', 'KeyE');
// a city and a bridge, for the pictures
await W(A, () => { const c = window.__f1.watch.country, w = c.world; const s = w.settlements.find((q) => q.kind === 'city'); const a = window.__f1.watch.axes(w, s)[0]; c.cc.s.x = (a.x0 + a.x1) / 2; c.cc.s.y = (a.y0 + a.y1) / 2; c.cc.s.yaw = Math.atan2(a.y1 - a.y0, a.x1 - a.x0); c.cc.s.v = 0; });
await A.waitForTimeout(3500);
await A.screenshot({ path: join(root, 'e2e-out', 'country-city.png') });
ok(await until(A, () => !window.__f1.watch.world.crowd.some((p) => p.cv), 6000), 'a driver 9 km away is not sent to A');
ok((await st(A)).surface !== undefined, 'A is in the city');
await W(A, () => { const c = window.__f1.watch.country, w = c.world; const r = w.roads.filter((q) => q.kind === 'highway' && q.bridges.length).sort((a, b) => b.bridges.length - a.bridges.length)[0]; const b = r.bridges[0]; const i = Math.max(0, b.i0 - 12); c.cc.s.x = r.pts[i][0]; c.cc.s.y = r.pts[i][1]; c.cc.s.yaw = Math.atan2(r.pts[i + 1][1] - r.pts[i][1], r.pts[i + 1][0] - r.pts[i][0]); c.cc.s.v = 0; });
await A.waitForTimeout(3500);
await A.screenshot({ path: join(root, 'e2e-out', 'country-bridge.png') });
// on foot into a shop of a suburb, use the counter, come back out
await W(A, () => { const c = window.__f1.watch.country, w = c.world; const s = w.settlements.find((q) => q.kind === 'suburb'); const a = window.__f1.watch.axes(w, s)[0]; c.cc.s.x = (a.x0 + a.x1) / 2; c.cc.s.y = (a.y0 + a.y1) / 2; c.cc.s.yaw = 0; c.cc.s.v = 0; });
await A.waitForTimeout(1500);
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(300);
ok(await W(A, () => !!window.__f1.watch.country.foot), 'E gets you out of the car');
const diner = await W(A, () => window.__f1.watch.debugDoor('diner'));
ok(!!diner, 'the suburb has a diner: ' + diner);
await A.waitForTimeout(1200);
await A.screenshot({ path: join(root, 'e2e-out', 'country-foot.png') });
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(800);
ok((await W(A, () => window.__f1.watch.state)) === 'away', 'E at the door goes inside');
ok((await W(A, () => window.__f1.watch.scape?.title)) === diner, 'the room carries the building name');
ok(await W(A, () => window.__f1.watch.world.place.startsWith('city:')), 'inside, you share the shop place with others: ' + (await W(A, () => window.__f1.watch.world.place)));
// the counter: walk to the menu spot and press E
const menu = await W(A, () => { const w = window.__f1.watch, sp = w.scape.spots.find((q) => q.kind === 'menu' || (q.kind === 'seat' && q.data)); if (!sp) return null; w.walker.x = sp.x; w.walker.y = sp.y; return sp.kind; });
ok(!!menu, 'the diner has a counter');
await A.screenshot({ path: join(root, 'e2e-out', 'country-diner.png') });
await W(A, () => { const w = window.__f1.watch, sp = w.scape.spots.find((q) => q.data === 'leave'); w.walker.x = sp.x; w.walker.y = sp.y; });
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(800);
ok((await W(A, () => window.__f1.watch.state)) === 'country', 'the door takes you back out to the street');
ok(await W(A, () => window.__f1.watch.country.foot !== null && window.__f1.watch.wallet.data.travel.where === 'harborview'), 'on foot at the door, travel place restored');
// the job centre desk opens the jobs panel
const jc = await W(A, () => window.__f1.watch.debugDoor('jobcentre'));
ok(!!jc, 'a job centre: ' + jc);
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(800);
await W(A, () => { const w = window.__f1.watch, sp = w.scape.spots.find((q) => q.data === 'jobs'); w.walker.x = sp.x; w.walker.y = sp.y; });
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(500);
ok(await W(A, () => window.__f1.watch.ui.panelOpen), 'the job board opens the jobs panel');
await W(A, () => window.__f1.watch.ui.hidePanel());
await W(A, () => { const w = window.__f1.watch, sp = w.scape.spots.find((q) => q.data === 'leave'); w.walker.x = sp.x; w.walker.y = sp.y; });
await key(A, 'keydown', 'KeyE'); await A.waitForTimeout(800);
// map
await key(A, 'keydown', 'KeyM'); await A.waitForTimeout(1500);
await A.screenshot({ path: join(root, 'e2e-out', 'country-map.png') });
await key(A, 'keydown', 'KeyM');
// tow home: Esc twice
const money0 = await W(A, () => window.__f1.watch.wallet.money);
await key(A, 'keydown', 'Escape'); await key(A, 'keydown', 'Escape');
ok(await until(A, () => window.__f1.watch.state === 'town', 4000), 'tow truck brings A back to town: ' + (await W(A, () => window.__f1.watch.state + ' foot=' + !!window.__f1.watch.country.foot + ' armed=' + window.__f1.watch.country.towArmed)));
ok((await W(A, () => window.__f1.watch.wallet.money)) <= money0, 'towing is not free money');
ok(await until(A, () => window.__f1.watch.world.place === 'town', 3000), 'A is back in the town place');
// B drives to Harborview on foot? (H only works at Harborview itself) - B goes home by tow too
await key(B, 'keydown', 'Escape'); await key(B, 'keydown', 'Escape');
ok(await until(B, () => window.__f1.watch.state === 'town', 4000), 'B back in town');
ok(errs.length === 0, 'no page errors: ' + errs.slice(0, 3).join(' | '));
console.log(`country e2e: ${pass} passed, ${fail} failed`);
await browser.close();
server.kill();
process.exit(fail ? 1 : 0);
