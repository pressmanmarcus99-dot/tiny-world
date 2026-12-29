// Writes /tmp/world.ppm for a look at the generated country: npx tsx scripts/worldmap.ts [scale]
import { writeFileSync } from 'node:fs';
import { getWorld } from '../src/world/world';
import { mapPixels, drawOverlay, type Ctx2D } from '../src/world/mapDraw';
const scale = Number(process.argv[2] ?? 8);
const w = getWorld();
const px = mapPixels(w, scale);
// a minimal software canvas for lines and discs
const buf = px.data;
const set = (x: number, y: number, c: [number, number, number], a = 1): void => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= px.width || y >= px.height) return; const k = (y * px.width + x) * 4; buf[k] = buf[k] * (1 - a) + c[0] * a; buf[k + 1] = buf[k + 1] * (1 - a) + c[1] * a; buf[k + 2] = buf[k + 2] * (1 - a) + c[2] * a; };
const parse = (s: string): { c: [number, number, number]; a: number } => { if (s[0] === '#') { const h = s.length === 4 ? s.slice(1).split('').map((d) => d + d).join('') : s.slice(1); return { c: [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)], a: 1 }; } const m = s.match(/[\d.]+/g)!.map(Number); return { c: [m[0], m[1], m[2]], a: m[3] ?? 1 }; };
let cur: Array<[number, number]> = [];
let dash: number[] = [];
const g = {
  fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, font: '',
  fillRect() {}, beginPath() { cur = []; }, moveTo(x: number, y: number) { cur.push([x, y]); }, lineTo(x: number, y: number) { cur.push([x, y]); },
  setLineDash(d: number[]) { dash = d; },
  stroke() {
    const { c, a } = parse(String(g.strokeStyle)); let run = 0;
    for (let i = 0; i < cur.length - 1; i++) { const [x0, y0] = cur[i], [x1, y1] = cur[i + 1]; const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); for (let k = 0; k <= n; k++) { run++; if (dash.length && run % (dash[0] + dash[1]) >= dash[0]) continue; const f = n ? k / n : 0; const px0 = x0 + (x1 - x0) * f, py0 = y0 + (y1 - y0) * f; const r = Math.max(0, Math.floor(g.lineWidth / 2)); for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) set(px0 + dx, py0 + dy, c, a); } }
  },
  arc(x: number, y: number, r: number) { cur = [[x, y, r] as unknown as [number, number]]; },
  fill() { const [x, y, r] = cur[0] as unknown as number[]; const { c } = parse(String(g.fillStyle)); for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (dx * dx + dy * dy <= r * r) set(x + dx, y + dy, c); },
  fillText() {},
} as unknown as Ctx2D;
drawOverlay(g, w, { scale, roads: true, rails: true, ferries: true, flights: true });
const head = `P6\n${px.width} ${px.height}\n255\n`;
const out = Buffer.alloc(head.length + px.width * px.height * 3);
out.write(head);
for (let i = 0, o = head.length; i < px.width * px.height; i++) { out[o++] = buf[i * 4]; out[o++] = buf[i * 4 + 1]; out[o++] = buf[i * 4 + 2]; }
writeFileSync('/tmp/world.ppm', out);
console.log('wrote', px.width, 'x', px.height);
