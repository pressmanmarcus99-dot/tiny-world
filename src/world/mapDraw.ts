// A flat picture of the country (terrain shading, rivers, states, roads, rails, ferries, flights, settlements) for the in-game map and for checking the generator.
import type { World } from './world';
import { WORLD_H, WORLD_W } from './terrain';

export interface MapOpts { scale: number; roads?: boolean; rails?: boolean; ferries?: boolean; flights?: boolean; labels?: boolean; borders?: boolean }
export interface Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern; strokeStyle: string | CanvasGradient | CanvasPattern; lineWidth: number; font: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; stroke(): void; arc(x: number, y: number, r: number, a: number, b: number): void; fill(): void; fillText(t: string, x: number, y: number): void;
  setLineDash?(d: number[]): void;
  putImageData?(d: ImageData, x: number, y: number): void;
}
export type Rgb = [number, number, number];
/** The colour of the ground at a point, lit from the north-west so mountains stand out. */
export function groundColour(w: World, x: number, y: number): Rgb {
  const t = w.terrain;
  const h = t.baseHeight(x, y);
  if (h <= 0) { const d = Math.min(1, -h / 300); return [30 - 20 * d, 90 - 45 * d, 150 - 60 * d]; }
  const sh = (t.baseHeight(x - 300, y + 300) - t.baseHeight(x + 300, y - 300)) / 600;
  const lit = 1 + Math.max(-0.5, Math.min(0.5, sh * 1.6));
  let c: Rgb;
  if (h < 12) c = [214, 205, 160];
  else if (h < 160) c = [96, 150, 78];
  else if (h < 420) c = [76, 126, 66];
  else if (h < 800) c = [118, 120, 84];
  else if (h < 1300) c = [128, 118, 108];
  else c = [236, 238, 242];
  if (y / WORLD_H > 0.85 && h > 40) c = [c[0] * 0.6 + 100, c[1] * 0.6 + 105, c[2] * 0.6 + 110];
  return [Math.min(255, c[0] * lit), Math.min(255, c[1] * lit), Math.min(255, c[2] * lit)];
}
/** Draw the whole map into an RGBA buffer, `scale` pixels per kilometre. */
export function mapPixels(w: World, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
  const width = Math.round((WORLD_W / 1000) * scale), height = Math.round((WORLD_H / 1000) * scale);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const x = ((px + 0.5) / width) * WORLD_W, y = (1 - (py + 0.5) / height) * WORLD_H;
    const c = groundColour(w, x, y);
    const r = w.terrain.waterAt(x, y) === 'river';
    const k = (py * width + px) * 4;
    data[k] = r ? 40 : c[0]; data[k + 1] = r ? 110 : c[1]; data[k + 2] = r ? 190 : c[2]; data[k + 3] = 255;
  }
  return { width, height, data };
}
export function drawOverlay(g: Ctx2D, w: World, o: MapOpts): void {
  const X = (x: number): number => (x / 1000) * o.scale, Y = (y: number): number => ((WORLD_H - y) / 1000) * o.scale;
  const line = (pts: Array<[number, number]>, col: string, lw: number, dash?: number[]): void => {
    g.strokeStyle = col; g.lineWidth = lw; g.setLineDash?.(dash ?? []);
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
    g.stroke();
  };
  if (o.flights) for (const f of w.flights) line(f.pts, 'rgba(255,255,255,.55)', 1, [4, 4]);
  if (o.ferries) for (const f of w.ferries) line(f.pts, '#9be7ff', 1.6, [5, 3]);
  if (o.rails) for (const r of w.rails) line(r.pts, '#333', 1.3, [3, 2]);
  if (o.roads) for (const r of w.roads) line(r.pts, r.kind === 'highway' ? '#e8a020' : r.kind === 'road' ? '#f4e4b0' : '#fff', r.kind === 'highway' ? 1.8 : 1.1);
  for (const s of w.settlements) {
    g.fillStyle = s.kind === 'city' ? '#d02020' : s.kind === 'suburb' ? '#e07020' : '#202020';
    g.beginPath(); g.arc(X(s.x), Y(s.y), s.kind === 'city' ? 5 : s.kind === 'suburb' ? 3.5 : 2.2, 0, Math.PI * 2); g.fill();
    if (o.labels) { g.fillStyle = '#000'; g.font = '10px sans-serif'; g.fillText(s.name, X(s.x) + 5, Y(s.y) - 3); }
  }
}
