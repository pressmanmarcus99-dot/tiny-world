// Left/Right arrow keys turn the player left/right (the yaw sign convention is easy to get backwards).  npm run e2e:arrows
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const server = spawn(process.execPath, ['scripts/dev.mjs'], { env: { ...process.env, PORT: '8170' }, stdio: 'ignore' });
for (let i = 0; i < 80; i++) { try { if ((await fetch('http://localhost:8170/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 120)); }
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await (await b.newContext({ viewport: { width: 800, height: 600 } })).newPage();
await p.goto('http://localhost:8170/');
await p.waitForFunction(() => window.__f1 && window.__f1.watch.active);
await p.evaluate(() => { document.getElementById('title-screen')?.remove(); window.__f1.watch.openTown(); });
await p.waitForTimeout(1200);
const yaw = () => p.evaluate(() => window.__f1.watch.walker.yaw);
const turn = async (k) => { const y0 = await yaw(); await p.keyboard.down(k); await p.waitForTimeout(400); await p.keyboard.up(k); const y1 = await yaw(); return Math.atan2(Math.sin(y1 - y0), Math.cos(y1 - y0)); };
const r = await turn('ArrowRight'), l = await turn('ArrowLeft');
// facing direction vector (cos yaw, sin yaw): turning right means the heading rotates clockwise seen from above = yaw decreases
console.log('right dyaw', r.toFixed(2), 'left dyaw', l.toFixed(2));
await b.close(); server.kill();
process.exit(r < 0 && l > 0 ? 0 : 1);
