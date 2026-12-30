// Driving across the country: streams the ground, water, roads and bridges around the car, follows it with a camera, shows speed, place names
// and a map, and shares your car with everyone else on the road (place 'country'). The world itself is src/world; this is the client.
import type { Game } from '../game/game';
import type { GpuMesh } from '../engine/renderer';
import type { Mat4 } from '../engine/mat4';
import { mat4Multiply, mat4RotationX, mat4RotationY, mat4RotationZ, mat4Translation } from '../engine/mat4';
import type { WorldClient } from '../net/worldClient';
import { avatarColor, projectPoint, type Pose } from './avatars';
import { Walker } from './walker';
import { TOWN_SCALE, crash, drive as driveCar, modelOf, performance as carPerf, type Car } from './cars';
import { getWorld, type World } from '../world/world';
import { CH, CHUNKS_X, CHUNKS_Y, roadChunk, terrainChunk, townChunk, treeChunk, waterChunk } from '../world/chunks';
import { blocked, groundAt, newCar, stepCountry, type CountryCar } from '../world/drive';
import { INTERIOR, PITCH, blockBoxes, doorNear, solidAt, type Box } from '../world/town';
import { drawOverlay, mapPixels } from '../world/mapDraw';
import { WORLD_H, WORLD_W } from '../world/terrain';
import type { Settlement } from '../world/world';
import { nowSeconds, stateByKey, allStates, type VKind, type VState } from '../world/transit';
import { vehicleMesh } from '../world/vehicles';

export interface CountryCtx {
  game: Game;
  world: WorldClient;
  /** The panel element for the drive screen. */
  hud: HTMLElement;
  carMesh(c: Car): GpuMesh | null;
  /** The short code other players use to draw your car (model, colour, mods). */
  carCode(c: Car): string;
  otherCarMesh(cv: string): GpuMesh | null;
  avatarMesh(color: number, pose: Pose, id: number): GpuMesh;
  meId(): number;
  /** What you are wearing, as a look code for other players. */
  lookCode(): string | undefined;
  /** Walk through a door: the game swaps to the room inside and calls resume() when you come out. */
  enterBuilding(b: Box, s: Settlement): void;
  setTags(tags: ReadonlyArray<{ x: number; y: number; text: string }>): void;
  toast(msg: string, ms?: number): void;
  setPrompt(text: string): void;
  setHelp(title: string, text: string): void;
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
export const DRIVE_HELP = 'W/S gas and brake · A/D steer · Space handbrake · C camera · M map · E get out · Esc twice: tow truck home';
export const RIDE_HELP = 'C camera (outside / inside) · M map · E get off when it has stopped at a terminal';
export const FOOT_HELP = 'WASD walk · Shift run · ←/→ turn · E door or car · M map · Esc twice: tow truck home';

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
  /** On foot: you left the car where it is and walk. */
  foot: { w: Walker; z: number; moving: boolean } | null = null;
  private lastFrame = 0;
  private clock = 0;
  private hudBuilt = false;
  private elSpeed!: HTMLElement;
  private elPlace!: HTMLElement;
  private elInfo!: HTMLElement;
  /** Riding a train, ferry or plane: which vehicle, and the camera. */
  ride: { key: string; cam: 'out' | 'in' } | null = null;
  /** You came for a train, ferry or plane and have no car here: nothing is drawn or driven. */
  noCar = false;
  private vmesh = new Map<VKind, GpuMesh>();
  /** Counts for tests and the status line. */
  stats = { built: 0, evicted: 0, drawn: 0 };

  constructor(private readonly ctx: CountryCtx) {}

  // ------------------------------------------------------------------ lifecycle
  enter(car: Car, x: number, y: number, yaw: number, ghost = false): void {
    this.active = true;
    this.noCar = ghost;
    this.car = car;
    this.cc = newCar(this.world, x, y, yaw);
    this.foot = null;
    this.ride = null;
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
    if (!ghost) this.ctx.toast(`You pull onto the highway. W/S gas and brake, A/D steer, Space brake, C camera, M map, Esc twice to be towed home.`, 5000);
  }
  /** Going inside a building: stop updating and drawing, and stop telling the country where you are. */
  suspend(): void {
    this.ctx.hud.classList.add('hidden');
    this.ctx.setTags([]);
    this.ctx.setPrompt('');
  }
  /** Back from inside a building: on foot at its door. */
  resume(x: number, y: number, yaw: number): void {
    this.active = true;
    this.ride = null;
    const w = new Walker(x, y, yaw);
    this.foot = { w, z: groundAt(this.world, x, y).z, moving: false };
    this.cam.set = false;
    this.ctx.hud.classList.remove('hidden');
    this.ctx.setHelp('ON FOOT', FOOT_HELP);
    this.ctx.world.setPlace('country');
    void this.ctx.world.connect();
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
    for (const m of this.vmesh.values()) this.ctx.game.renderer.deleteMesh(m);
    this.vmesh.clear();
  }
  private free(g: Gfx): void {
    const r = this.ctx.game.renderer;
    for (const m of [g.ground, g.water, g.roadS, g.roadX, g.trees, g.townX, g.townF]) if (m) r.deleteMesh(m);
  }

  /** The settlement whose footprint the car is in (for "drive into Harborview"). */
  settlementHere(): Settlement | null {
    if (!this.cc) return null;
    const f = this.focus();
    return this.world.settlementAt(f.x, f.y, 40);
  }
  /** Where Harborview is on the map. */
  home(): Settlement {
    return this.world.settlements.find((s) => s.name === HOME) ?? this.world.settlements[0];
  }

  // ------------------------------------------------------------------ keys
  onKey(code: string): boolean {
    if (!this.active) return false;
    if (code === 'KeyE') {
      this.useE();
      return true;
    }
    if (code === 'KeyC') {
      if (this.ride) { this.ride.cam = this.ride.cam === 'out' ? 'in' : 'out'; return true; }
      this.view = this.view === 'chase' ? 'hood' : 'chase';
      return true;
    }
    if (code === 'KeyM') {
      this.toggleMap();
      return true;
    }
    if (code === 'KeyH') {
      if (this.ride) return true;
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
  /** E: get out of the car, get back in, or go through the door in front of you. */
  private useE(): void {
    const c = this.cc!;
    if (this.ride) return this.alight();
    if (this.foot) {
      const v = this.vehicleNear(this.foot.w.x, this.foot.w.y);
      if (v && !doorNear(this.world, this.foot.w.x, this.foot.w.y)) return void this.board(v.key);
    }
    if (!this.foot) {
      if (Math.abs(c.s.v) > 3) return void this.ctx.toast('Stop the car first (S or Space), then press E to get out.', 2200);
      const cy = Math.cos(c.s.yaw), sy = Math.sin(c.s.yaw);
      let x = c.s.x - sy * 2.4, y = c.s.y + cy * 2.4;
      if (blockedFoot(this.world, x, y)) { x = c.s.x + sy * 2.4; y = c.s.y - cy * 2.4; }
      if (blockedFoot(this.world, x, y)) return void this.ctx.toast('No room to get out here.', 1800);
      this.foot = { w: new Walker(x, y, c.s.yaw), z: groundAt(this.world, x, y).z, moving: false };
      this.cam.set = false;
      c.s.v = 0;
      this.ctx.setHelp('ON FOOT', FOOT_HELP);
      this.ctx.toast('You step out. WASD walk, Shift run, E at a door to go in, E at your car to drive.', 3200);
      return;
    }
    const f = this.foot;
    const d = doorNear(this.world, f.w.x, f.w.y);
    if (d) {
      this.ctx.save();
      return this.ctx.enterBuilding(d.box, d.settlement);
    }
    if (!this.noCar && Math.hypot(f.w.x - c.s.x, f.w.y - c.s.y) < 5) {
      this.foot = null;
      this.cam.set = false;
      this.ctx.setHelp('HIGHWAY', DRIVE_HELP);
      this.ctx.toast('Back in the car.', 1200);
    } else this.ctx.toast('Walk up to a door, or back to your car, and press E.', 2200);
  }
  private towFee(): number {
    const c = this.cc!, h = this.home();
    return Math.min(this.ctx.money(), Math.round((Math.hypot(c.s.x - h.x, c.s.y - h.y) / 1000) * 4));
  }
  private goHome(why: 'town' | 'tow'): boolean {
    this.ride = null;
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
    if (this.ride) {
      this.updateRide(dt);
      return;
    }
    if (this.foot) {
      this.updateFoot(dt, keys, frozen);
      return;
    }
    const px = c.s.x, py = c.s.y;
    // a slow frame is simulated in two or three small steps rather than in slow motion
    const input = { throttle: frozen ? 0 : (up ? 1 : 0) - (down ? 1 : 0), steer: frozen ? 0 : (left ? 1 : 0) - (right ? 1 : 0), brake: frozen || keys.has('Space') };
    let lost = 0;
    for (let left2 = Math.min(dt, 0.15); left2 > 1e-4; left2 -= 0.05) lost = Math.max(lost, stepCountry(this.world, c, input, carPerf(car), Math.min(left2, 0.05)));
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
  /** (Tests) Stand on foot at this spot. */
  debugAt(x: number, y: number, yaw = 0): void {
    this.foot = { w: new Walker(x, y, yaw), z: groundAt(this.world, x, y).z, moving: false };
    this.ride = null;
    this.cam.set = false;
  }
  // ------------------------------------------------------------------ trains, ferries, planes
  /** A vehicle standing at its terminal, with a few seconds left to board, near this spot. */
  vehicleNear(x: number, y: number): VState | null {
    let best: VState | null = null, bd = 1e9;
    for (const v of allStates(this.world, this.time())) {
      if (v.at < 0 || v.leaves < 3) continue;
      const reach = v.service.kind === 'train' ? 50 : 45;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < reach && d < bd) { best = v; bd = d; }
    }
    return best;
  }
  /** Step aboard (the fare is charged now). Returns false and says why if you cannot. */
  board(key: string): boolean {
    const v = stateByKey(this.world, key, this.time());
    if (!v || v.at < 0 || v.leaves < 3) { this.ctx.toast('It is about to leave. Wait for the next one.', 2400); return false; }
    const fare = v.service.fare;
    if (this.ctx.money() < fare) { this.ctx.toast(`The fare is $${fare} and you only have $${Math.floor(this.ctx.money())}.`, 3000); return false; }
    this.ctx.charge(fare);
    this.ctx.save();
    this.active = true;
    this.foot = null;
    this.ride = { key, cam: 'out' };
    this.cam.set = false;
    this.lastState = -2;
    this.lastSettle = -2;
    this.ctx.setHelp(v.service.kind === 'train' ? 'ON THE TRAIN' : v.service.kind === 'ferry' ? 'ON THE FERRY' : 'ON THE FLIGHT', RIDE_HELP);
    const to = this.world.settlements[v.dir > 0 ? v.service.b : v.service.a];
    this.ctx.toast(`You board the ${v.service.kind} to ${to.name} ($${fare}).`, 3500);
    this.ctx.world.setPlace('country');
    void this.ctx.world.connect();
    return true;
  }
  /** Step off at the terminal the vehicle is standing at. */
  private alight(): void {
    const r = this.ride!;
    const v = stateByKey(this.world, r.key, this.time());
    if (!v || v.at < 0) return void this.ctx.toast('Wait until it has stopped at a terminal.', 2200);
    const s = this.world.settlements[v.at];
    const nx = -Math.sin(v.yaw), ny = Math.cos(v.yaw);
    const side = v.service.kind === 'plane' ? 36 : v.service.kind === 'train' ? 5.5 : 4;
    let x = v.x + nx * side, y = v.y + ny * side;
    if (blockedFoot(this.world, x, y)) { x = v.x - nx * side; y = v.y - ny * side; }
    if (v.service.kind === 'ferry') { const d = s.dock!; x = d.x; y = d.y; }
    this.ride = null;
    this.foot = { w: new Walker(x, y, v.yaw + Math.PI / 2), z: groundAt(this.world, x, y).z, moving: false };
    this.cam.set = false;
    this.ctx.setHelp('ON FOOT', FOOT_HELP);
    this.ctx.toast(`You step off the ${v.service.kind} at ${s.name}.`, 3000);
  }
  private updateRide(dt: number): void {
    const r = this.ride!;
    const v = stateByKey(this.world, r.key, this.time());
    if (!v) { this.ride = null; return; }
    this.announceAt(v.x, v.y);
    this.sendT += dt;
    if (this.sendT >= SEND) {
      this.sendT = 0;
      this.ctx.world.sendPos({ x: v.x, y: v.y, z: v.z, yaw: v.yaw, pose: 'stand', cv: `ride:0:${r.key}` });
    }
    this.followOthers(dt);
    this.hudRide(v);
  }
  private hudRide(v: VState): void {
    const sv = v.service, to = this.world.settlements[v.dir > 0 ? sv.b : sv.a];
    const togo = Math.max(0, v.dir > 0 ? sv.length - v.s : v.s);
    const kmh = Math.round(v.v * 3.6);
    const aboard = 1 + [...this.ctx.world.crowd].filter((p) => p.cv === `ride:0:${v.key}`).length;
    const key = `r|${kmh}|${Math.round(togo / 100)}|${v.at}|${Math.round(v.leaves)}|${aboard}|${Math.round(v.z / 20)}`;
    const here = this.world.states[this.world.stateAt(v.x, v.y)];
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.elPlace.textContent = `${sv.name} to ${to.name}`;
    this.elSpeed.textContent = v.at >= 0 ? 'stopped' : `${kmh} km/h`;
    const eta = v.v > 1 ? ` · arrives in ${Math.max(1, Math.round(togo / sv.vmax / 60))} min` : '';
    this.elInfo.innerHTML = `${(togo / 1000).toFixed(1)} km to ${to.name}${eta}<br>${here?.name ?? 'open water'} · altitude ${Math.round(v.z)} m<br>${aboard} aboard`;
    this.ctx.setPrompt(v.at >= 0 ? `E · get off at ${this.world.settlements[v.at].name} (leaves in ${Math.round(v.leaves)} s)` : '');
  }
  private updateFoot(dt: number, keys: Set<string>, frozen: boolean): void {
    const f = this.foot!;
    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0), turn = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    f.w.step(Math.min(dt, 0.05), frozen ? { forward: 0, strafe: 0, turn: 0 } : { forward: fwd || ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)), strafe: str, turn, run: keys.has('ShiftLeft') || keys.has('ShiftRight') }, (x, y) => blockedFoot(this.world, x, y));
    f.moving = f.w.moving;
    f.z += (groundAt(this.world, f.w.x, f.w.y).z - f.z) * Math.min(1, dt * 14);
    this.announceAt(f.w.x, f.w.y);
    this.sendT += dt;
    if (this.sendT >= SEND) {
      this.sendT = 0;
      this.ctx.world.sendPos({ x: f.w.x, y: f.w.y, z: f.z, yaw: f.w.yaw, pose: 'stand', lk: this.ctx.lookCode() });
    }
    this.followOthers(dt);
    this.hudFoot();
  }
  private hudFoot(): void {
    const f = this.foot!, w = this.world;
    const st = w.states[w.stateAt(f.w.x, f.w.y)], s = w.settlementAt(f.w.x, f.w.y);
    const d = doorNear(w, f.w.x, f.w.y);
    const c = this.cc!;
    const carNear = !this.noCar && Math.hypot(f.w.x - c.s.x, f.w.y - c.s.y) < 5;
    const veh = d ? null : this.vehicleNear(f.w.x, f.w.y);
    const vmsg = veh ? `E · board the ${veh.service.kind} to ${this.world.settlements[veh.dir > 0 ? veh.service.b : veh.service.a].name} ($${veh.service.fare}, leaves in ${Math.round(veh.leaves)} s)` : '';
    const homeHere = this.settlementHere()?.id === this.home().id;
    const msg = d ? `E · enter ${d.box.name}` : vmsg || (carNear ? 'E · get in your car' : homeHere ? 'H · back into Harborview town' : '');
    this.ctx.setPrompt(msg);
    const where = s ? `${s.name} · ${st?.name ?? ''}` : st?.name ?? '';
    const key = `f|${where}|${Math.round(Math.hypot(f.w.x - c.s.x, f.w.y - c.s.y) / 10)}|${msg}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.elPlace.textContent = where;
    this.elSpeed.textContent = '';
    this.elInfo.innerHTML = this.noCar ? 'on foot' : `on foot · your car is ${Math.round(Math.hypot(f.w.x - c.s.x, f.w.y - c.s.y))} m away`;
  }
  private announce(): void {
    this.announceAt(this.cc!.s.x, this.cc!.s.y);
  }
  private announceAt(x: number, y: number): void {
    const w = this.world;
    const st = w.stateAt(x, y);
    if (st !== this.lastState) {
      if (this.lastState !== -2 && st >= 0) this.ctx.toast(`Now entering ${w.states[st]?.name ?? 'the next state'}`, 2600);
      this.lastState = st;
    }
    const s = w.settlementAt(x, y);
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
  /** The point the world is streamed around and announced for: you on foot, the vehicle you ride, or your car. */
  private focus(): { x: number; y: number } {
    if (this.ride) { const v = stateByKey(this.world, this.ride.key, this.time()); if (v) return v; }
    if (this.foot) return { x: this.foot.w.x, y: this.foot.w.y };
    return { x: this.cc!.s.x, y: this.cc!.s.y };
  }
  time(): number {
    return nowSeconds();
  }
  private stream(budget: number, _unused: number, min = 1): void {
    const c = { s: this.focus() };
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
      if (made >= min && performance.now() - t0 > budget && w.d > 600) break;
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
    this.stream(6, 0, 0);
    const cy = Math.cos(c.s.yaw), sy = Math.sin(c.s.yaw);
    // camera
    let eye: [number, number, number], target: [number, number, number];
    const rv = this.ride ? stateByKey(this.world, this.ride.key, this.time()) : null;
    if (rv) {
      const k = rv.service.kind, fx0 = Math.cos(rv.yaw), fy0 = Math.sin(rv.yaw);
      if (this.ride!.cam === 'in') {
        const [fwd, up] = k === 'train' ? [41, 3.9] : k === 'ferry' ? [4, 11.6] : [14.5, 4.4];
        eye = [rv.x + fx0 * fwd, rv.y + fy0 * fwd, rv.z + up];
        target = [eye[0] + fx0 * 60, eye[1] + fy0 * 60, eye[2] - Math.sin(rv.pitch) * 60];
      } else {
        const [back, up, look] = k === 'train' ? [64, 15, 12] : k === 'ferry' ? [78, 26, 40] : [70, 16, 40];
        const ex = rv.x - fx0 * back, ey = rv.y - fy0 * back;
        eye = [ex, ey, Math.max(rv.z + up, groundAt(this.world, ex, ey).z + 2.5)];
        target = [rv.x + fx0 * look, rv.y + fy0 * look, rv.z + 2];
      }
    } else if (this.foot) {
      const f = this.foot, fy = f.w.yaw;
      let swing = 0;
      for (const a of [0, 0.7, -0.7, 1.4, -1.4, Math.PI]) {
        swing = a;
        const ex = f.w.x - Math.cos(fy + a) * 4.4, ey = f.w.y - Math.sin(fy + a) * 4.4;
        const b = solidAt(this.world, ex, ey);
        if (!b || f.z + 2.7 > this.world.terrain.height(ex, ey) + b.h + 0.5) break;
      }
      const ex = f.w.x - Math.cos(fy + swing) * 4.4, ey = f.w.y - Math.sin(fy + swing) * 4.4;
      eye = [ex, ey, Math.max(f.z + 2.7, groundAt(this.world, ex, ey).z + 1.2)];
      target = swing === 0 ? [f.w.x + Math.cos(fy) * 3, f.w.y + Math.sin(fy) * 3, f.z + 1.4] : [f.w.x, f.w.y, f.z + 1.3];
    } else if (this.view === 'hood') {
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
    g.beginView(eye, target, rv ? 66 : this.view === 'hood' ? 70 : 62, rv ? 0.6 : this.view === 'hood' ? 0.15 : 0.4);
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
    if (mine && !this.noCar) r.draw(mine, place(c.s.x, c.s.y, c.z, c.s.yaw, c.pitch, c.roll), { spec: 0.4 });
    if (this.foot && !this.ride) {
      const f = this.foot, me = this.ctx.meId();
      const bob = f.moving ? Math.abs(Math.sin(f.w.stride * 2.4)) * 0.05 : 0;
      r.draw(this.ctx.avatarMesh(avatarColor(me), 'stand', me), place(f.w.x, f.w.y, f.z + bob, f.w.yaw), { spec: 0.1 });
    }
    const tags: Array<{ x: number; y: number; text: string }> = [];
    const lv = g.lastView, cv = r.canvas;
    // trains, ferries and planes, from the timetable; everyone sees them in the same place
    const aboard = new Map<string, number>();
    if (this.ride) aboard.set(this.ride.key, 1);
    for (const p of this.ctx.world.crowd) if (p.cv?.startsWith('ride:')) { const k = p.cv.split(':')[2]; aboard.set(k, (aboard.get(k) ?? 0) + 1); }
    for (const v of allStates(this.world, this.time())) {
      const dx = v.x - eye[0], dy = v.y - eye[1];
      if (dx * dx + dy * dy > 7000 * 7000) continue;
      if ((dx * fx + dy * fy) / fl < -120) continue;
      const kind = v.service.kind;
      let m = this.vmesh.get(kind);
      if (!m) { m = r.createMesh(vehicleMesh(kind)); this.vmesh.set(kind, m); }
      r.draw(m, place(v.x, v.y, v.z, v.yaw, -v.pitch), { spec: 0.35 });
      const n = aboard.get(v.key) ?? 0;
      if (lv && cv && (n > 0 || (v.at >= 0 && dx * dx + dy * dy < 400 * 400))) {
        const pt = projectPoint(lv.view, lv.proj, [v.x, v.y, v.z + (kind === 'plane' ? 12 : kind === 'ferry' ? 22 : 9)], cv.clientWidth, cv.clientHeight);
        const to = this.world.settlements[v.dir > 0 ? v.service.b : v.service.a].name;
        if (pt && !(this.ride?.key === v.key)) tags.push({ x: pt.x, y: pt.y, text: `${kind} to ${to}${n ? ` · ${n} aboard` : ''}` });
      }
    }
    for (const p of this.ctx.world.crowd) {
      const o = this.others.get(p.id);
      if (!o || p.cv?.startsWith('ride:')) continue;
      if (p.cv) {
        const m = this.ctx.otherCarMesh(p.cv);
        if (m) r.draw(m, place(o.x, o.y, o.z, o.yaw), { spec: 0.4 });
      } else r.draw(this.ctx.avatarMesh(avatarColor(p.id), p.pose, p.id), place(o.x, o.y, o.z, o.yaw), { spec: 0.1 });
      if (lv && cv && Math.hypot(o.x - c.s.x, o.y - c.s.y) < 400) {
        const pt = projectPoint(lv.view, lv.proj, [o.x, o.y, o.z + 2.4], cv.clientWidth, cv.clientHeight);
        if (pt) tags.push({ x: pt.x, y: pt.y, text: p.name });
      }
    }
    // shop names over the doors near you
    if (lv && cv && !this.ride) {
      const cx0 = this.foot ? this.foot.w.x : c.s.x, cy0 = this.foot ? this.foot.w.y : c.s.y;
      const s = this.world.settlementAt(cx0, cy0, 30);
      if (s) {
        const near: Array<{ b: Box; d: number }> = [];
        for (const b of nearDoors(this.world, s, cx0, cy0, this.foot ? 60 : 90)) near.push(b);
        near.sort((a, b) => a.d - b.d);
        for (const { b } of near.slice(0, 8)) {
          const pt = projectPoint(lv.view, lv.proj, [b.door!.x + Math.cos(b.door!.yaw) * 1.8, b.door!.y + Math.sin(b.door!.yaw) * 1.8, this.world.terrain.height(b.door!.x, b.door!.y) + 5.6], cv.clientWidth, cv.clientHeight);
          if (pt) tags.push({ x: pt.x, y: pt.y, text: b.name });
        }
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
    const me = this.focus();
    g.arc(X(me.x), Y(me.y), 3.5, 0, Math.PI * 2);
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
    const me = this.focus();
    const x = (me.x / WORLD_W) * cvs.width, y = (1 - me.y / WORLD_H) * cvs.height;
    void c;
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

/** Where a person on foot cannot stand: water, buildings, sheer rock, the edge of the map (bridges and roads are fine). */
export function blockedFoot(w: World, x: number, y: number): boolean {
  return blocked(w, x, y);
}
/** Doors of service buildings within `reach` metres, for the name tags. */
function nearDoors(w: World, s: Settlement, x: number, y: number, reach: number): Array<{ b: Box; d: number }> {
  const out: Array<{ b: Box; d: number }> = [];
  const i0 = Math.floor((x - reach - (s.x - s.r)) / PITCH), i1 = Math.floor((x + reach - (s.x - s.r)) / PITCH), j0 = Math.floor((y - reach - (s.y - s.r)) / PITCH), j1 = Math.floor((y + reach - (s.y - s.r)) / PITCH);
  const n = Math.floor((2 * s.r) / PITCH);
  for (let j = Math.max(0, j0); j <= Math.min(n - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(n - 1, i1); i++) for (const b of blockBoxes(w, s, i, j)) {
    if (!b.door || !INTERIOR[b.kind]) continue;
    const d = Math.hypot(b.door.x - x, b.door.y - y);
    if (d <= reach) out.push({ b, d });
  }
  return out;
}
