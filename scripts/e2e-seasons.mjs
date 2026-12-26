// The in-game calendar and seasons: the phone shows the date, the town and the park change with the season.  npm run e2e:seasons
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.E2E_PORT ?? '8145';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(url);
await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
await p.evaluate(() => document.getElementById('title-screen')?.remove()); // the opening title sequence covers the game
await p.waitForTimeout(1500);
const DAY = 24 * 60000, CAL = Math.ceil(Date.UTC(2026, 11, 26, 16) / DAY) * DAY;
// [label, calendar day number n, expected season, expected date text]
const cases = [['winter', 2, 'Winter', 'Dec 3'], ['spring', 47 - 154, 'Spring', 'Apr 6'], ['summer', 89 - 154, 'Summer', 'Jul 6'], ['autumn', 131 - 154, 'Autumn', 'Oct 6']];
for (const [name, n, season, dt] of cases) {
  const target = CAL + n * DAY + 12 * 60000;
  await p.evaluate((t) => { const w = window.__f1.watch; w.world.clockOffset = t - Date.now(); w.openTown(); }, target);
  await p.waitForTimeout(1800);
  const txt = await p.evaluate(() => { const w = window.__f1.watch; w.ui.phone.open('home'); return document.querySelector('.p-date')?.textContent ?? ''; });
  ok(txt.includes(season) && txt.includes(dt) && txt.includes('Year 1') || txt.includes(season) && txt.includes(dt), `phone date for ${name}: ${txt}`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: join(root, 'e2e-out', `season-${name}-phone.png`) });
  await p.evaluate(() => window.__f1.watch.ui.phone.open && window.__f1.watch.closeModalsForTest?.());
  await p.keyboard.press('Escape');
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(root, 'e2e-out', `season-${name}-town.png`) });
}
// calendar app and holiday banner (Winter Holidays: December 10th = calendar day 9)
await p.evaluate((t) => { const w = window.__f1.watch; w.world.clockOffset = t - Date.now(); }, CAL + 9 * DAY + 12 * 60000);
await p.waitForTimeout(1200);
await p.evaluate(() => { const w = window.__f1.watch; w.ui.phone.open('home'); });
await p.waitForTimeout(800);
const hol = await p.evaluate(() => document.querySelector('.p-holiday')?.textContent ?? '');
ok(/Winter Holidays/.test(hol) && /25%/.test(hol), 'holiday banner on the phone: ' + hol);
await p.evaluate(() => document.querySelector('[data-app="calendar"]').click());
await p.waitForTimeout(600);
const cal = await p.evaluate(() => document.querySelector('.cal-grid')?.children.length);
ok(cal === 7 + 14, 'calendar grid has 14 days under 7 weekday heads: ' + cal);
ok(await p.evaluate(() => !!document.querySelector('.cal-d.today.hol')), 'today is highlighted as a holiday');
await p.screenshot({ path: join(root, 'e2e-out', 'season-calendar-app.png') });
// decorations and sale signs at a shop door on the holiday
const door = await p.evaluate(() => { const w = window.__f1.watch; w.openTown(); const d = w.decorNow(); return d && d.doors[0] ? { ...d.doors[0], n: d.doors.length } : null; });
ok(door && door.n >= 5, 'several shops have a sale today: ' + JSON.stringify(door));
if (door) {
  await p.evaluate((d) => { const w = window.__f1.watch; w.walker.x = d.x + Math.cos(d.yaw) * 1.5; w.walker.y = d.y + Math.sin(d.yaw) * 1.5; w.walker.yaw = d.yaw + Math.PI; }, door);
  await p.waitForTimeout(1500);
  await p.screenshot({ path: join(root, 'e2e-out', 'holiday-winter-shop.png') });
  const prompt = await p.evaluate(() => String(window.__f1.watch.prompt));
  ok(/% off today/.test(prompt), 'the door prompt mentions the sale');
}
// Halloween (October 14th = calendar day 131 + 13 - 154)
await p.evaluate((t) => { const w = window.__f1.watch; w.world.clockOffset = t - Date.now(); }, CAL + (9 * 14 + 13 - 154) * DAY + 19 * 60000);
await p.waitForTimeout(1500);
await p.screenshot({ path: join(root, 'e2e-out', 'holiday-halloween.png') });
ok(errs.length === 0, 'no page errors ' + errs.slice(0, 3).join('|'));
console.log(`seasons e2e: ${pass} pass, ${fail} fail`);
await browser.close(); server.kill();
process.exit(fail ? 1 : 0);
