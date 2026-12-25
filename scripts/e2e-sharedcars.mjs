// Players see each other's parked cars, U unlocks, others ride along, the radio.  npm run e2e:sharedcars
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8141';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const errs = [];
const open = async (n) => {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 600 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(n + ': ' + e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await p.waitForTimeout(800);
  return p;
};
const A = await open('A'), B = await open('B');
const W = (p, fn, arg) => p.evaluate(fn, arg);
for (const p of [A, B]) await W(p, () => { const w = window.__f1.watch; w.wallet.data.money = 500000; w.devGoto('dealer', 0.5); });
await A.waitForTimeout(500);
const carId = await W(A, () => window.__f1.watch.makeTestCar('meridian', 0xcc2222, { x: 20, y: -10, yaw: 0 }));
await W(A, (id) => { window.__f1.watch.wallet.cars.find((c) => c.id === id).fuel = 40; }, carId);
await W(B, () => { const w = window.__f1.watch; w.walker.x = 24; w.walker.y = -7; });
await W(A, () => { const w = window.__f1.watch; w.walker.x = 22; w.walker.y = -10; });
await A.waitForTimeout(2500);
const parked = await W(B, () => [...window.__f1.watch.world.parked.values()].flat());
ok(parked.length === 1 && Math.abs(parked[0].x - 20) < 0.5, 'B sees A\'s parked car: ' + JSON.stringify(parked));
ok(parked[0]?.o === 0, 'it is locked at first');
// B tries to get in: locked
await B.keyboard.press('KeyE'); await B.waitForTimeout(600);
ok(await W(B, () => !window.__f1.watch.world.riding), 'cannot ride a locked car');
// A unlocks with U (standing next to it), then gets in
await A.keyboard.press('KeyU'); await A.waitForTimeout(1500);
ok(await W(A, (id) => window.__f1.watch.wallet.cars.find((c) => c.id === id).open === true, carId), 'U unlocked it');
ok((await W(B, () => [...window.__f1.watch.world.parked.values()].flat()))[0]?.o === 1, 'B sees it unlocked');
await A.keyboard.press('KeyE'); await A.waitForTimeout(600);
ok(await W(A, () => !!window.__f1.watch.drv), 'A is driving');
await W(A, () => window.__f1.watch.keys.add('KeyW')); await A.waitForTimeout(1200); 
await B.waitForTimeout(800);
await B.keyboard.press('KeyE'); await B.waitForTimeout(800);
ok(await W(B, () => !!window.__f1.watch.world.riding), 'B climbed in');
// A drives forward: B follows
await W(A, () => window.__f1.watch.keys.add('KeyW')); await A.waitForTimeout(3000);
await W(A, () => window.__f1.watch.keys.delete('KeyW'));
await A.waitForTimeout(800);

const pa = await W(A, () => ({ x: window.__f1.watch.walker.x, y: window.__f1.watch.walker.y }));
const pb = await W(B, () => ({ x: window.__f1.watch.walker.x, y: window.__f1.watch.walker.y }));
ok(pa.x > 23, 'A moved: ' + JSON.stringify(pa));
ok(Math.hypot(pa.x - pb.x, pa.y - pb.y) < 3, 'B rides along: ' + JSON.stringify([pa, pb]));
await B.screenshot({ path: join(outDir, 'sharedcars-rider.png') });
// radio
await A.keyboard.press('KeyM'); await A.waitForTimeout(1200);
const song = await W(B, () => window.__f1.watch.world.crowd.find((q) => q.mu)?.mu);
ok(song === 1, 'B can see A\'s song number: ' + song);
ok(await W(B, () => window.__f1.watch.radio.current) === 1, 'B\'s radio plays it');
// A parks and gets out: B stays in the parked car, then gets out too
await A.keyboard.press('KeyE'); await A.waitForTimeout(1500);
ok(await W(A, () => !window.__f1.watch.drv), 'A got out');
ok(await W(B, () => !!window.__f1.watch.world.riding), 'B is still sitting in the parked car');
await B.keyboard.press('KeyE'); await B.waitForTimeout(600);
ok(await W(B, () => !window.__f1.watch.world.riding), 'B got out');
ok(errs.length === 0, 'no page errors ' + errs.join('|'));
console.log(`sharedcars e2e: ${pass} pass, ${fail} fail`);
await browser.close(); server.kill();
process.exit(fail ? 1 : 0);
