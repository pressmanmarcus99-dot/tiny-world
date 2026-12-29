// Driving across the country: streams the ground, water, roads and bridges around the car, follows it with a camera, shows speed, place names
// and a map, and shares your car with everyone else on the road (place 'country'). The world itself is src/world; this is the client.
import type { Game } from '../game/game';
import type { GpuMesh } from '../engine/renderer';
import type { Mat4 } from '../engine/mat4';
import { mat4Multiply, mat4RotationX, mat4RotationY, mat4RotationZ, mat4Translation } from '../engine/mat4';
import type { WorldClient } from '../net/worldClient';
import { projectPoint } from './avatars';
import { TOWN_SCALE, crash, drive as driveCar, modelOf, performance as carPerf, type Car } from './cars';
import { getWorld, type World } from '../world/world';
import { CH, CHUNKS_X, CHUNKS_Y, roadChunk, terrainChunk, townChunk, treeChunk, waterChunk } from '../world/chunks';
import { groundAt, newCar, stepCountry, type CountryCar } from '../world/drive';
import { solidAt } from '../world/town';
import { drawOverlay, mapPixels } from '../world/mapDraw';
import { WORLD_H, WORLD_W } from '../world/terrain';
import type { Settlement } from '../world/world';

export interface CountryCtx {
  game: Game;
  world: WorldClient;
  /** The panel element for the drive screen. */
  hud: HTMLElement;
  carMesh(c: Car): GpuMesh | null;
  /** The short code other players use to draw your car (model, colour, mods). */
  carCode(c: Car): string;
  otherCarMesh(cv: string): GpuMesh | null;
  setTags(tags: ReadonlyArray<{ x: number; y: number; text: string }>): void;
  toast(msg: string, ms?: number): void;
  setPrompt(text: string): void;
  money(): number;
  charge(amount: number): void;
  save(): void;
  /** Called when the drive ends: back to town with this car at this pose, or (tow) wherever the town puts it. */
  onLeave(why: 'town' | 'tow', side: 'e' | 'w' | 'n' | 's'): void;
}

interface Gfx {
  lod: number;
  ground: GpuMesh;
  water?: GpuMesh;
  roadS?: GpuMesh;
  roadX?: GpuMesh;
  trees?: GpuMesh;
  townX?: GpuMesh;
  townF?: GpuMesh;
}
const LODS = [{ r: 1600, step: 20, trees: true }, { r: 3000, step: 40, trees: false }, { r: 5200, step: 80, trees: false }];
const KEEP = 6800;
const SEND = 0.1;
export const HOME = 'Harborview';

export class CountryClient {
  active = false;
  readonly world: World = getWorld();
  car: Car | null = null;
  cc: CountryCar | null = null;
  private chunks = new Map<string, Gfx>();
  private cam = { x: 0, y: 0, z: 0, set: false };
  private view: 'chase' | 'hood' = 'chase';
  private sendT = 0;
  private hudKey = '';
  private lastState = -2;
  private lastSettle = -2;
  private map: { canvas: HTMLCanvasElement; open: boolean } | null = null;
  private mini: HTMLCanvasElement | null = null;
  private towArmed = 0;
  private fuelAcc = 0;
  private others = new Map<number, { x: number; y: number; z: number; yaw: number }>();
  private lastFrame = 0;
  private clock = 0;
  private hudBuilt = false;
  private elSpeed!: HTMLElement;
  private elPlace!: HTMLElement;
  private elInfo!: HTMLElement;
  /** Counts for tests and the status line. */
  stats = { built: 0, evicted: 0, drawn: 0 };

  constructor(private readonly ctx: CountryCtx) {}

  // ------------------------------------------------------------------ lifecycle
  enter(car: Car, x: number, y: number, yaw: number): void {
    this.active = true;
    this.car = car;
    this.cc = newCar(this.world, x, y, yaw);
    this.cam.set = false;
    this.towArmed = 0;
    this.fuelAcc = 0;
    this.lastState = -2;
    this.lastSettle = -2;
    this.others.clear();
    this.ctx.hud.classList.remove('hidden');
    this.buildHud();
    this.ctx.world.setPlace('country');
    void this.ctx.world.connect();
    // the ground right around the car has to be there on the first frame
    this.stream(0, 1e9, 3);
    this.ctx.toast(`You pull onto the highway. W/S gas and brake, A/D steer, Space brake, C camera, M map, Esc twice to be towed home.`, 5000);
  }
  leave(): void {
    this.active = false;
    this.ctx.hud.classList.add('hidden');
    this.ctx.setTags([]);
    this.ctx.setPrompt('');
    this.freeAll();
    if (this.map?.open) this.toggleMap();
    this.ctx.world.setPlace('town');
  }
  private freeAll(): void {
    for (const g of this.chunks.values()) this.free(g);
    this.chunks.clear();
  }
  private free(g: Gfx): void {
    const r = this.ctx.game.renderer;
    for (const m of [g.ground, g.water, g.roadS, g.roadX, g.trees, g.townX, g.townF]) if (m) r.deleteMesh(m);
  }

  /** The settlement whose footprint the car is in (for "drive into Harborview"). */
  settlementHere(): Settlement | null {
    const c = this.cc;
    return c ? this.world.settlementAt(c.s.x, c.s.y, 40) : null;
  }
  /** Where Harborview is on the map. */
  home(): Settlement {
    return this.world.settlements.find((s) => s.name === HOME) ?? this.world.settlements[0];
  }

  // ------------------------------------------------------------------ keys
  onKey(code: string): boolean {
    if (!this.active) return false;
    if (code === 'KeyC') {
      this.view = this.view === 'chase' ? 'hood' : 'chase';
      return true;
    }
    if (code === 'KeyM') {
      this.toggleMap();
      return true;
    }
    if (code === 'KeyH') {
      const s = this.settlementHere();
      if (s && s.id === this.home().id) return this.goHome('town');
      this.ctx.toast(s ? `${s.name} is just a stand-in town for now: only Harborview has its streets and shops so far.` : 'Harborview is the only town you can drive into so far (the red dot on the map).', 3500);
      return true;
    }
    if (code === 'Escape') {
      if (this.map?.open) {
        this.toggleMap();
        return true;
      }
      if (this.towArmed > 0) return this.goHome('tow');
      this.towArmed = 4;
      const fee = this.towFee();
      this.ctx.toast(`Press Esc again within 4 seconds to call a tow truck back to Harborview (${fee > 0 ? '$' + fee : 'free, you are broke'}).`, 3800);
      return true;
    }
    return false;
  }
  private towFee(): number {
    const c = this.cc!, h = this.home();
    return Math.min(this.ctx.money(), Math.round((Math.hypot(c.s.x - h.x, c.s.y - h.y) / 1000) * 4));
  }
  private goHome(why: 'town' | 'tow'): boolean {
    const c = this.cc!, h = this.home();
    if (why === 'tow') this.ctx.charge(this.towFee());
    const dx = c.s.x - h.x, dy = c.s.y - h.y;
    const side: 'e' | 'w' | 'n' | 's' = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 'n' : 's';
    this.ctx.save();
    this.ctx.onLeave(why, side);
    return true;
  }

  // ------------------------------------------------------------------ update
  update(dt: number, keys: Set<string>): void {
    const c = this.cc, car = this.car;
    if (!this.active || !c || !car) return;
    this.clock += dt;
    if (this.towArmed > 0) this.towArmed -= dt;
    const up = keys.has('KeyW') || keys.has('ArrowUp'), down = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('ArrowLeft'), right = keys.has('KeyD') || keys.has('ArrowRight');
    const frozen = !!this.map?.open;
    const px = c.s.x, py = c.s.y;
    const lost = stepCountry(this.world, c, { throttle: frozen ? 0 : (up ? 1 : 0) - (down ? 1 : 0), steer: frozen ? 0 : (left ? 1 : 0) - (right ? 1 : 0), brake: frozen || keys.has('Space') }, carPerf(car), Math.min(dt, 0.05));
    const moved = Math.hypot(c.s.x - px, c.s.y - py);
    this.fuelAcc += moved;
    if (this.fuelAcc > 40) {
      driveCar(car, this.fuelAcc / TOWN_SCALE); // a metre here is a real metre; the town counts each as 25
      this.fuelAcc = 0;
    }
    if (lost > 4) {
      const dent = crash(car, lost);
      if (dent > 0) this.ctx.toast(`Crunch! Condition ${Math.round(car.cond)}%`, 1500);
    }
    this.announce();
    this.sendT += dt;
    if (this.sendT >= SEND) {
      this.sendT = 0;
      const n = this.ctx.world;
      n.sendPos({ x: c.s.x, y: c.s.y, z: c.z, yaw: c.s.yaw, pose: 'stand', cv: this.ctx.carCode(car), ci: car.id, op: 0 });
    }
    this.followOthers(dt);
    this.hud(c, car);
  }
  private announce(): void {
    const c = this.cc!, w = this.world;
    const st = w.stateAt(c.s.x, c.s.y);
    if (st !== this.lastState) {
      if (this.lastState !== -2 && st >= 0) this.ctx.toast(`Now entering ${w.states[st]?.name ?? 'the next state'}`, 2600);
      this.lastState = st;
    }
    const s = w.settlementAt(c.s.x, c.s.y);
    const sid = s ? s.id : -1;
    if (sid !== this.lastSettle) {
      if (s && this.lastSettle !== -2) this.ctx.toast(`${s.name} (${s.kind})`, 2200);
      this.lastSettle = sid;
    }
  }
  private followOthers(dt: number): void {
    const seen = new Set<number>();
    const k = Math.min(1, dt * 9);
    for (const p of this.ctx.world.crowd) {
      if (!p.cv) continue;
      seen.add(p.id);
      const o = this.others.get(p.id);
      if (!o || Math.hypot(o.x - p.x, o.y - p.y) > 200) this.others.set(p.id, { x: p.x, y: p.y, z: p.z, yaw: p.yaw });
      else {
        o.x += (p.x - o.x) * k;
        o.y += (p.y - o.y) * k;
        o.z += (p.z - o.z) * k;
        let d = p.yaw - o.yaw;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        o.yaw += d * k;
      }
    }
    for (const id of [...this.others.keys()]) if (!seen.has(id)) this.others.delete(id);
  }

  // ------------------------------------------------------------------ streaming
  /** Make the nearest missing or too-coarse chunks, within a time budget (ms); at least `min` of them. */
  private stream(budget: number, _unused: number, min = 1): void {
    const c = this.cc!;
    const t0 = performance.now();
    const ccx = Math.floor(c.s.x / CH), ccy = Math.floor(c.s.y / CH);
    const R = Math.ceil(LODS[LODS.length - 1].r / CH);
    const want: Array<{ cx: number; cy: number; d: number; lod: number }> = [];
    for (let cy = Math.max(0, ccy - R); cy <= Math.min(CHUNKS_Y - 1, ccy + R); cy++) for (let cx = Math.max(0, ccx - R); cx <= Math.min(CHUNKS_X - 1, ccx + R); cx++) {
      const d = Math.hypot((cx + 0.5) * CH - c.s.x, (cy + 0.5) * CH - c.s.y) - CH * 0.5;
      const lod = LODS.findIndex((l) => d < l.r);
      if (lod < 0) continue;
      const have = this.chunks.get(`${cx},${cy}`);
      if (!have || have.lod !== lod) want.push({ cx, cy, d, lod });
    }
    want.sort((a, b) => a.d - b.d);
    let made = 0;
    for (const w of want) {
      if (made >= min && performance.now() - t0 > budget) break;
      this.build(w.cx, w.cy, w.lod);
      made++;
    }
    // forget what is far behind
    for (const [key, g] of this.chunks) {
      const [cx, cy] = key.split(',').map(Number);
      if (Math.hypot((cx + 0.5) * CH - c.s.x, (cy + 0.5) * CH - c.s.y) > KEEP) {
        this.free(g);
        this.chunks.delete(key);
        this.stats.evicted++;
      }
    }
  }
  private build(cx: number, cy: number, lod: number): void {
    const r = this.ctx.game.renderer, w = this.world, L = LODS[lod];
    const key = `${cx},${cy}`;
    const old = this.chunks.get(key);
    const g: Gfx = { lod, ground: r.createMesh(terrainChunk(w, cx, cy, L.step)) };
    const wt = waterChunk(w, cx, cy);
    if (wt) g.water = r.createMesh(wt);
    const rd = roadChunk(w, cx, cy);
    if (rd.surface) g.roadS = r.createMesh(rd.surface);
    if (rd.solid) g.roadX = r.createMesh(rd.solid);
    if (lod <= 1) {
      const tw = townChunk(w, cx, cy);
      if (tw.solid) g.townX = r.createMesh(tw.solid);
      if (tw.flat) g.townF = r.createMesh(tw.flat);
    }
    if (L.trees) {
      const tr = treeChunk(w, cx, cy);
      if (tr) g.trees = r.createMesh(tr);
    }
    if (old) this.free(old);
    this.chunks.set(key, g);
    this.stats.built++;
  }

  // ------------------------------------------------------------------ drawing
  render(): void {
    const c = this.cc, car = this.car;
    if (!this.active || !c || !car) return;
    const g = this.ctx.game, r = g.renderer;
    this.stream(7, 0);
    const cy = Math.cos(c.s.yaw), sy = Math.sin(c.s.yaw);
    // camera
    let eye: [number, number, number], target: [number, number, number];
    if (this.view === 'hood') {
      eye = [c.s.x + cy * 0.4, c.s.y + sy * 0.4, c.z + 1.35];
      target = [c.s.x + cy * 30, c.s.y + sy * 30, c.z + 1.2 - c.pitch * 12];
      this.cam.set = false;
    } else {
      const dist = 9 + Math.min(5, Math.abs(c.s.v) * 0.12);
      const wx = c.s.x - cy * dist, wy = c.s.y - sy * dist;
      const gz = groundAt(this.world, wx, wy).z;
      const wz = Math.max(c.z + 3.2, gz + 1.8);
      if (!this.cam.set) this.cam = { x: wx, y: wy, z: wz, set: true };
      const k = Math.min(1, 6 * Math.min(0.05, (performance.now() - this.lastFrame) / 1000 || 0.016));
      this.cam.x += (wx - this.cam.x) * Math.max(k, 0.25);
      this.cam.y += (wy - this.cam.y) * Math.max(k, 0.25);
      this.cam.z += (wz - this.cam.z) * 0.2;
      this.cam.z = Math.max(this.cam.z, groundAt(this.world, this.cam.x, this.cam.y).z + 1.2);
      eye = [this.cam.x, this.cam.y, this.cam.z];
      // keep the camera out of buildings: slide it toward the car until it is in clear air
      for (let f = 1; f > 0.15; f -= 0.12) {
        const ex = c.s.x + (eye[0] - c.s.x) * f, ey = c.s.y + (eye[1] - c.s.y) * f, ez = c.z + 1.6 + (eye[2] - c.z - 1.6) * f;
        const b = solidAt(this.world, ex, ey);
        if (!b || ez > this.world.terrain.height(ex, ey) + b.h + 0.5) {
          eye = [ex, ey, ez];
          break;
        }
      }
      target = [c.s.x + cy * 4, c.s.y + sy * 4, c.z + 1.4];
    }
    this.lastFrame = performance.now();
    g.beginView(eye, target, this.view === 'hood' ? 70 : 62, this.view === 'hood' ? 0.15 : 0.4);
    g.drawSky(eye, false);
    const env = r.env;
    env.fogDensity = 0.00036;
    // chunks, skipping those behind the camera
    const fx = target[0] - eye[0], fy = target[1] - eye[1], fl = Math.hypot(fx, fy) || 1;
    let drawn = 0;
    const id: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const dl = g.daylight;
    for (const [key, gf] of this.chunks) {
      const [cx, cy2] = key.split(',').map(Number);
      const mx = (cx + 0.5) * CH - eye[0], my = (cy2 + 0.5) * CH - eye[1];
      if ((mx * fx + my * fy) / fl < -CH * 0.9) continue;
      drawn++;
      r.draw(gf.ground, id, { doubleSided: true });
      if (gf.roadS) r.draw(gf.roadS, id, { decal: true, doubleSided: true });
      if (gf.townF) r.draw(gf.townF, id, { decal: true, doubleSided: true });
      if (gf.roadX) r.draw(gf.roadX, id, { doubleSided: true });
      if (gf.townX) r.draw(gf.townX, id, { doubleSided: true });
      if (gf.trees) r.draw(gf.trees, id, { doubleSided: true });
      if (gf.water) r.draw(gf.water, id, { alpha: 0.72, doubleSided: true, spec: 0.5 });
    }
    void dl;
    this.stats.drawn = drawn;
    // cars
    const place = (x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0): Mat4 =>
      mat4Multiply(mat4Multiply(mat4Translation(x, y, z), mat4RotationZ(yaw)), mat4Multiply(mat4RotationY(pitch), mat4RotationX(roll)));
    const mine = this.ctx.carMesh(car);
    if (mine) r.draw(mine, place(c.s.x, c.s.y, c.z, c.s.yaw, c.pitch, c.roll), { spec: 0.4 });
    const tags: Array<{ x: number; y: number; text: string }> = [];
    const lv = g.lastView, cv = r.canvas;
    for (const p of this.ctx.world.crowd) {
      if (!p.cv) continue;
      const o = this.others.get(p.id);
      if (!o) continue;
      const m = this.ctx.otherCarMesh(p.cv);
      if (m) r.draw(m, place(o.x, o.y, o.z, o.yaw), { spec: 0.4 });
      if (lv && cv && Math.hypot(o.x - c.s.x, o.y - c.s.y) < 400) {
        const pt = projectPoint(lv.view, lv.proj, [o.x, o.y, o.z + 2.4], cv.clientWidth, cv.clientHeight);
        if (pt) tags.push({ x: pt.x, y: pt.y, text: p.name });
      }
    }
    this.ctx.setTags(tags);
    this.drawMini();
  }

  // ------------------------------------------------------------------ screen
  private buildHud(): void {
    const h = this.ctx.hud;
    if (this.hudBuilt) return;
    this.hudBuilt = true;
    h.style.cssText = 'position:absolute;inset:0;pointer-events:none;font:600 14px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000';
    h.innerHTML = '<div id="cy-place" style="position:absolute;top:14px;left:50%;transform:translateX(-50%);font-size:18px"></div><div id="cy-speed" style="position:absolute;bottom:22px;right:26px;font-size:34px;text-align:right"></div><div id="cy-info" style="position:absolute;bottom:22px;left:26px;line-height:1.5"></div>';
    this.elPlace = h.querySelector('#cy-place')!;
    this.elSpeed = h.querySelector('#cy-speed')!;
    this.elInfo = h.querySelector('#cy-info')!;
    const mini = document.createElement('canvas');
    mini.width = 240;
    mini.height = 160;
    mini.style.cssText = 'position:absolute;top:14px;right:14px;border:2px solid #fff8;border-radius:6px;background:#123';
    h.append(mini);
    this.mini = mini;
  }
  private hud(c: CountryCar, car: Car): void {
    const w = this.world, m = modelOf(car.model);
    const kmh = Math.round(Math.abs(c.s.v) * 3.6);
    const st = w.states[w.stateAt(c.s.x, c.s.y)], s = w.settlementAt(c.s.x, c.s.y);
    const g = groundAt(w, c.s.x, c.s.y);
    const road = g.road ? g.road.route.name : '';
    const where = s ? `${s.name} · ${st?.name ?? ''}` : st ? `${road ? road + ' · ' : ''}${st.name}` : road || 'Open water';
    const near = w.settlements.reduce<{ s: Settlement; d: number } | null>((b, q) => { const d = Math.hypot(q.x - c.s.x, q.y - c.s.y) - q.r; return !b || d < b.d ? { s: q, d } : b; }, null);
    const key = `${kmh}|${where}|${Math.round(car.fuel)}|${Math.round(c.z)}|${near ? near.s.id + ':' + Math.round(near.d / 100) : ''}|${this.towArmed > 0}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.elPlace.textContent = where;
    this.elSpeed.textContent = `${kmh} km/h`;
    const surf = g.surface === 'bridge' ? 'on a bridge' : g.surface === 'road' ? 'on the road' : g.surface === 'town' ? 'in town' : `off-road (${g.surface})`;
    const dist = near ? `${near.s.name} ${Math.max(0, near.d / 1000).toFixed(1)} km` : '';
    this.elInfo.innerHTML = `${m?.electric ? 'charge' : 'fuel'} ${Math.round(car.fuel)}/${m?.tank ?? '?'}${car.fuel <= 0 ? ' (EMPTY: Esc twice for a tow)' : ''}<br>condition ${Math.round(car.cond)}% · ${surf}<br>altitude ${Math.round(c.z)} m · nearest: ${dist}`;
    const s2 = this.settlementHere();
    this.ctx.setPrompt(s2 && s2.id === this.home().id ? 'H · Drive into Harborview' : this.towArmed > 0 ? 'Esc again: tow truck home' : '');
  }
  /** Draws the corner map (cached background, your dot and the other drivers). Called each frame; cheap. */
  drawMini(): void {
    const cvs = this.mini;
    if (!cvs || !this.cc) return;
    const g = cvs.getContext('2d')!;
    if (!(cvs as HTMLCanvasElement & { bg?: ImageData }).bg) {
      const px = mapPixels(this.world, 2);
      const img = new ImageData(px.data as unknown as Uint8ClampedArray<ArrayBuffer>, px.width, px.height);
      (cvs as HTMLCanvasElement & { bg?: ImageData }).bg = img;
    }
    g.putImageData((cvs as HTMLCanvasElement & { bg?: ImageData }).bg!, 0, 0);
    const X = (x: number): number => (x / WORLD_W) * cvs.width, Y = (y: number): number => (1 - y / WORLD_H) * cvs.height;
    for (const s of this.world.settlements) { g.fillStyle = s.kind === 'city' ? '#d02020' : s.kind === 'suburb' ? '#e07020' : '#111'; g.fillRect(X(s.x) - 1, Y(s.y) - 1, s.kind === 'city' ? 4 : 2, s.kind === 'city' ? 4 : 2); }
    g.fillStyle = '#4af';
    for (const [, o] of this.others) g.fillRect(X(o.x) - 2, Y(o.y) - 2, 4, 4);
    g.fillStyle = '#ff0';
    g.beginPath();
    g.arc(X(this.cc.s.x), Y(this.cc.s.y), 3.5, 0, Math.PI * 2);
    g.fill();
  }
  private toggleMap(): void {
    if (this.map?.open) {
      this.map.canvas.remove();
      this.map = null;
      return;
    }
    if (!this.map) {
      const cvs = document.createElement('canvas');
      const px = mapPixels(this.world, 6);
      cvs.width = px.width;
      cvs.height = px.height;
      const g = cvs.getContext('2d')!;
      g.putImageData(new ImageData(px.data as unknown as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0);
      drawOverlay(g as unknown as Parameters<typeof drawOverlay>[0], this.world, { scale: 6, roads: true, rails: true, ferries: true, flights: false, labels: true });
      cvs.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);max-width:94vw;max-height:90vh;border:3px solid #fff;border-radius:8px;box-shadow:0 0 40px #000a;pointer-events:none';
      this.map = { canvas: cvs, open: false };
    }
    this.ctx.hud.append(this.map.canvas);
    this.map.open = true;
    const cvs = this.map.canvas, g = cvs.getContext('2d')!;
    const c = this.cc!;
    const x = (c.s.x / WORLD_W) * cvs.width, y = (1 - c.s.y / WORLD_H) * cvs.height;
    // a ring so you can find yourself
    g.strokeStyle = '#ff0';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x, y, 9, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#ff0';
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
  }
}
