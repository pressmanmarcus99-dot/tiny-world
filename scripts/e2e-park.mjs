// Riverside Park with two real players in two real browsers: one shared ball, catch, a basketball shot that goes in, football and baseball start.  npm run e2e:park
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8144';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('FAIL', m); } };
const errs = [];
const open = async (n) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(n + ': ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(n + ' console: ' + m.text()); });
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
await p.evaluate(() => document.getElementById('title-screen')?.remove()); // the opening title sequence covers the game
  await p.waitForTimeout(1200);
  return p;
};
const A = await open('A'), B = await open('B');
const W = (p, fn, arg) => p.evaluate(fn, arg);
const until = async (p, fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await W(p, fn)) return true; await p.waitForTimeout(150); } return false; };
const idA = await W(A, () => window.__f1.watch.world.you.id), idB = await W(B, () => window.__f1.watch.world.you.id);
for (const p of [A, B]) await W(p, () => window.__f1.watch.enterPark());
ok(await until(A, () => window.__f1.watch.park.active && window.__f1.watch.park.snap), 'A is in the park and has a snapshot');
ok(await until(B, () => window.__f1.watch.park.active && window.__f1.watch.park.snap), 'B is in the park and has a snapshot');
ok(await until(A, () => window.__f1.watch.world.crowd.length >= 1 && window.__f1.watch.world.crowdPlace === 'town'), 'A sees B in the park');
ok(await until(B, () => window.__f1.watch.world.crowd.length >= 1), 'B sees A in the park');
// both see the same four balls
const balls = (p) => W(p, () => Object.fromEntries(Object.entries(window.__f1.watch.park.balls).map(([k, b]) => [k, [b.x, b.y, b.z, b.h]])));
const ba = await balls(A), bb = await balls(B);
ok(Object.keys(ba).filter((k) => k !== 'catch').every((k) => Math.hypot(ba[k][0] - bb[k][0], ba[k][1] - bb[k][1]) < 0.3), 'same ball positions in both browsers ' + JSON.stringify([ba.catch, bb.catch]));
ok(await W(A, () => window.__f1.watch.park.bots.size === 2), 'Sam and Dave are in the park');
// catch: A picks up the catch ball, throws it to B
ok(await until(A, () => { const w = window.__f1.watch; const b = w.park.balls.catch; if (b.h === w.world.you.id) return true; if (!b.h) { w.park.ctx.walker.x = b.x - 0.3; w.park.ctx.walker.y = b.y; } return false; }, 12000), 'A picked up the catch ball');
ok(await until(B, (id) => window.__f1.watch.park.balls.catch.h !== 0, 4000), 'B sees A holding the ball');
const ax = await W(A, () => [window.__f1.watch.park.ctx.walker.x, window.__f1.watch.park.ctx.walker.y]);
await W(B, (a) => { const w = window.__f1.watch; w.park.ctx.walker.x = a[0] + 11; w.park.ctx.walker.y = a[1]; w.park.ctx.walker.yaw = Math.PI; }, ax);
await A.waitForTimeout(700);
await W(A, () => { window.__f1.watch.park.ctx.walker.yaw = 0; });
await A.waitForTimeout(250);
await A.bringToFront();
await W(A, () => window.__f1.watch.park.onKeyDown('Space'));
await A.waitForTimeout(500);
await W(A, () => window.__f1.watch.park.onKeyUp('Space'));
await B.waitForTimeout(1500);
ok(await until(B, (id) => window.__f1.watch.park.balls.catch.h === window.__f1.watch.world.you.id, 4000), 'B caught the thrown ball');
ok(await until(A, () => window.__f1.watch.park.balls.catch.h === window.__f1.watch.world.crowd[0]?.id, 3000), 'A sees B holding it too');
await W(B, () => window.__f1.watch.park.ctx.walker.x = window.__f1.watch.park.ctx.walker.x); // keep
await B.screenshot({ path: join(root, 'e2e-out', 'park-catch-B.png') });
await A.screenshot({ path: join(root, 'e2e-out', 'park-catch-A.png') });
// basketball: both join teams, A shoots until one goes in
await W(A, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'basket', team: 'A' }));
await W(B, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'basket', team: 'B' }));
ok(await until(A, () => window.__f1.watch.park.snap.roster.basket.length === 2), 'both on the basketball rosters');
await W(A, () => window.__f1.watch.world.sendPark({ a: 'start', sport: 'basket' }));
ok(await until(B, () => window.__f1.watch.park.snap.basket.st === 'play'), 'B sees the basketball game start');
await W(B, () => { const w = window.__f1.watch; w.park.ctx.walker.x = 40; w.park.ctx.walker.y = 36; });
let scored = false;
for (let i = 0; i < 14 && !scored; i++) {
  await A.bringToFront();
  await W(A, () => { const w = window.__f1.watch; const b = w.park.balls.basket; w.park.ctx.walker.x = 52; w.park.ctx.walker.y = 32; w.park.ctx.walker.yaw = 0; });
  await A.waitForTimeout(400);
  const got = await until(A, () => { const w = window.__f1.watch; const b = w.park.balls.basket; if (b.h === w.world.you.id) return true; w.park.ctx.walker.x = b.x - 0.8; w.park.ctx.walker.y = b.y; return false; }, 6000);
  if (!got) continue;
  await W(A, () => { const w = window.__f1.watch; w.park.ctx.walker.x = 51 + (Math.random() * 2 - 1); w.park.ctx.walker.y = 32; w.park.ctx.walker.yaw = 0; });
  await A.waitForTimeout(300);
  await W(A, () => window.__f1.watch.park.onKeyDown('Space'));
  await A.waitForTimeout(600);
  await W(A, () => window.__f1.watch.park.onKeyUp('Space'));
  await A.waitForTimeout(2600);
  scored = await W(A, () => { const s = window.__f1.watch.park.snap.basket; return s.a + s.b > 0; });
}
ok(scored, 'a basketball shot went in');
ok(await until(B, () => { const s = window.__f1.watch.park.snap.basket; return s.a + s.b > 0; }, 3000), 'B sees the same score');
await B.screenshot({ path: join(root, 'e2e-out', 'park-basket-B.png') });
// football: join and start
await W(A, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'football', team: 'A' }));
await W(B, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'football', team: 'B' }));
ok(await until(A, () => window.__f1.watch.park.snap.roster.football.length === 2), 'football rosters');
await W(A, () => window.__f1.watch.world.sendPark({ a: 'start', sport: 'football' }));
ok(await until(B, () => window.__f1.watch.park.snap.football.st === 'play'), 'football game under way in both');
ok(await until(A, () => window.__f1.watch.park.snap.football.ph === 'pre'), 'football starts lined up before the snap (coin flip done)');
// offside: walk A far past the ball; the client pulls A back
await W(A, () => { const w = window.__f1.watch; w.park.ctx.walker.x = 20; w.park.ctx.walker.y = 12; });
await A.waitForTimeout(600);
ok(await W(A, () => { const w = window.__f1.watch; const g = w.park.snap.football; return Math.abs(w.park.ctx.walker.x - g.lx) < 3 || w.park.ctx.walker.x < g.lx + 1; }), 'cannot stand offside before the snap');
// X dives (and is not Space)
await W(A, () => { const w = window.__f1.watch; w.park.onKeyDown('KeyX'); });
ok(await W(A, () => window.__f1.watch.park.netPose === 'lie'), 'X makes you dive (lie pose)');
ok(await until(A, () => window.__f1.watch.park.netPose === 'stand', 8000), 'and you get back up');
await W(A, () => { const w = window.__f1.watch; w.park.ctx.walker.x = -39; w.park.ctx.walker.y = 12; });
await A.waitForTimeout(900);
await A.screenshot({ path: join(root, 'e2e-out', 'park-football-A.png') });
// baseball
await W(A, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'baseball', team: 'A' }));
await W(B, () => window.__f1.watch.world.sendPark({ a: 'team', sport: 'baseball', team: 'B' }));
ok(await until(A, () => window.__f1.watch.park.snap.roster.baseball.length === 2), 'baseball rosters');
await W(A, () => window.__f1.watch.world.sendPark({ a: 'start', sport: 'baseball' }));
ok(await until(B, () => window.__f1.watch.park.snap.baseball.st === 'play'), 'baseball game under way in both');
const roles = await W(B, () => { const s = window.__f1.watch.park.snap.baseball; return [s.batter, s.pitcher, s.phase]; });
ok(roles[0] !== 0 && roles[1] !== 0 && roles[0] !== roles[1], 'baseball has a batter and a pitcher ' + roles);
await W(B, () => { const w = window.__f1.watch; w.park.ctx.walker.x = 28; w.park.ctx.walker.y = -30; });
await B.waitForTimeout(900);
await B.screenshot({ path: join(root, 'e2e-out', 'park-baseball-B.png') });
// scoreboard panel
await W(A, () => { const w = window.__f1.watch; w.park.ctx.walker.x = 28; w.park.ctx.walker.y = -42.5; w.park.interact(); });
await A.waitForTimeout(500);
ok(await W(A, () => window.__f1.watch.ui.panelOpen), 'the baseball scoreboard panel opens');
await A.screenshot({ path: join(root, 'e2e-out', 'park-panel-A.png') });
await W(A, () => window.__f1.watch.ui.hidePanel());
// leaving
await W(B, () => { const w = window.__f1.watch; w.walker.x = -130 + 100; w.walker.y = 305; });
ok(await until(A, () => window.__f1.watch.park.sm.size === 0, 4000), 'A no longer sees B in the park after B walks out of the gate area');
ok(await W(B, () => !window.__f1.watch.park.active), 'B is back in plain town');
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 4).join('|'));
console.log(`park e2e: ${pass} pass, ${fail} fail`);
await browser.close(); server.kill();
process.exit(fail ? 1 : 0);
