import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, getWorld, type Route, type Settlement } from '../src/world/world';
import { NO_FLY, WORLD_H, WORLD_W } from '../src/world/terrain';

const w = getWorld();
const T = w.terrain;
const byId = (id: number): Settlement => w.settlements[id];

/** Is the graph over `ids` connected through `edges`? */
function connected(ids: number[], edges: Array<[number, number]>): boolean {
  if (!ids.length) return true;
  const seen = new Set<number>([ids[0]]);
  const q = [ids[0]];
  while (q.length) {
    const k = q.pop()!;
    for (const [a, b] of edges) {
      const o = a === k ? b : b === k ? a : -1;
      if (o >= 0 && !seen.has(o)) { seen.add(o); q.push(o); }
    }
  }
  return ids.every((i) => seen.has(i));
}

test('the world is built the same way every time', () => {
  const again = buildWorld();
  assert.deepEqual(again.settlements.map((s) => [s.name, s.x, s.y, s.kind]), w.settlements.map((s) => [s.name, s.x, s.y, s.kind]));
  assert.equal(again.roads.length, w.roads.length);
  assert.equal(again.flights.length, w.flights.length);
});

test('a country of states: every state has a capital and people, every settlement is in a state', () => {
  assert.ok(w.states.length >= 10);
  for (const s of w.states) {
    assert.ok(w.settlements.some((x) => x.state === s.id), `${s.name} has settlements`);
    assert.ok(s.capital >= 0 && byId(s.capital).state === s.id, `${s.name} capital is inside it`);
  }
  for (const s of w.settlements) assert.ok(s.state >= 0, `${s.name} is in a state`);
});

test('settlements: Harborview is a town on the coast; towns, suburbs and cities have the right sizes; none overlap; all on dry flat land', () => {
  const hv = w.settlements.find((s) => s.name === 'Harborview')!;
  assert.ok(hv && hv.kind === 'town' && hv.coastal);
  const area = (s: Settlement): number => (2 * s.r) ** 2;
  const a = area(hv);
  for (const s of w.settlements) {
    if (s.kind === 'suburb') assert.ok(area(s) / a > 8 && area(s) / a < 12, 'a suburb is about ten Harborviews');
    if (s.kind === 'city') assert.ok(area(s) / a > 40 && area(s) / a < 60, 'a city is about fifty Harborviews');
    for (const o of w.settlements) if (o.id < s.id) assert.ok(Math.hypot(o.x - s.x, o.y - s.y) > o.r + s.r, `${o.name} and ${s.name} do not overlap`);
    for (const [dx, dy] of [[0, 0], [s.r, s.r], [-s.r, s.r], [s.r, -s.r], [-s.r, -s.r]]) assert.equal(T.waterAt(s.x + dx, s.y + dy), null, `${s.name} stands on land`);
    assert.ok(Math.abs(T.height(s.x, s.y) - s.z) < 3, `${s.name} is levelled`);
  }
  assert.ok(w.settlements.filter((s) => s.kind === 'city').length >= 4);
  assert.ok(w.settlements.filter((s) => s.kind === 'town').length >= 20);
});

function checkRoute(r: Route, label: string, maxGrade: number): void {
  assert.ok(r.pts.length >= 2, `${label} has points`);
  for (let i = 0; i < r.pts.length; i++) {
    const [x, y] = r.pts[i];
    const inBridge = r.bridges.some((b) => i >= b.i0 && i <= b.i1);
    assert.ok(x > 0 && y > 0 && x < WORLD_W && y < WORLD_H, `${label} stays on the map`);
    const wat = T.waterAt(x, y);
    assert.notEqual(wat, 'sea', `${label} never goes into the sea`);
    if (wat === 'river') assert.ok(inBridge, `${label} crosses a river at ${Math.round(x)},${Math.round(y)} without a bridge`);
    if (i > 0) {
      // half-way between samples too: a thin river must not slip between two points
      const mx = (x + r.pts[i - 1][0]) / 2, my = (y + r.pts[i - 1][1]) / 2;
      if (T.waterAt(mx, my) === 'river') assert.ok(r.bridges.some((b) => i - 1 >= b.i0 && i <= b.i1), `${label} river between samples`);
      const run = Math.hypot(x - r.pts[i - 1][0], y - r.pts[i - 1][1]);
      const grade = Math.abs(r.z[i] - r.z[i - 1]) / run;
      assert.ok(run < 10 || grade <= maxGrade, `${label} grade ${grade.toFixed(3)} at ${i}`);
    }
  }
  for (const b of r.bridges) {
    for (let i = b.i0; i <= b.i1; i++) {
      const rv = T.riverAt(r.pts[i][0], r.pts[i][1]);
      if (rv) assert.ok(r.z[i] >= rv.z + 4, `${label} bridge clears the water by 4 m (${(r.z[i] - rv.z).toFixed(1)})`);
    }
  }
}

test('every road is on land, and every river crossing is a bridge with clearance', () => {
  assert.ok(w.roads.length >= 40);
  let bridges = 0;
  for (const r of w.roads) { checkRoute(r, `${r.name}`, r.kind === 'highway' ? 0.14 : 0.16); bridges += r.bridges.length; }
  assert.ok(bridges >= 5, 'the road network does cross rivers');
});

test('rail lines are gentle, on land and bridged', () => {
  assert.ok(w.rails.length >= 10);
  for (const r of w.rails) checkRoute(r, r.name, 0.06);
});

test('highways join every settlement into one network', () => {
  const ids = w.settlements.map((s) => s.id);
  const edges = w.roads.filter((r) => r.kind !== 'spur' && r.a !== null && r.b !== null).map((r) => [r.a!, r.b!] as [number, number]);
  assert.ok(connected(ids, edges), 'you can drive from anywhere to anywhere');
});

test('stations form one rail network and every station has track', () => {
  const st = w.settlements.filter((s) => s.station);
  assert.ok(st.length >= 8);
  const edges = w.rails.map((r) => [r.a!, r.b!] as [number, number]);
  assert.ok(connected(st.map((s) => s.id), edges), 'any station reaches any other by rail');
  for (const s of st) {
    assert.ok(Math.hypot(s.station!.x - s.x, s.station!.y - s.y) < s.r, `${s.name} station is inside the settlement`);
    assert.ok(w.rails.some((r) => r.a === s.id || r.b === s.id));
  }
});

test('ferries stay on open water and join every dock that shares a sea', () => {
  const docks = w.settlements.filter((s) => s.dock);
  assert.ok(docks.length >= 3 && w.ferries.length >= 2);
  for (const f of w.ferries) {
    for (let i = 0; i < f.pts.length - 1; i++) {
      const [x0, y0] = f.pts[i], [x1, y1] = f.pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      // the first and last 250 m are the harbour mouth; everything between is over water
      for (let d = i === 0 ? 120 : 0; d <= len - (i === f.pts.length - 2 ? 120 : 0); d += 40) {
        const x = x0 + ((x1 - x0) * d) / len, y = y0 + ((y1 - y0) * d) / len;
        assert.equal(T.waterAt(x, y), 'sea', `ferry ${f.a}-${f.b} at ${Math.round(x)},${Math.round(y)} is over water`);
      }
    }
    assert.ok(byId(f.a).dock && byId(f.b).dock);
    // docks are on the shore: the ferry starts within 400 m of its dock
    assert.ok(Math.hypot(f.pts[0][0] - byId(f.a).dock!.x, f.pts[0][1] - byId(f.a).dock!.y) < 400);
  }
  assert.ok(connected(docks.map((s) => s.id), w.ferries.map((f) => [f.a, f.b] as [number, number])), 'every dock reaches the others');
  for (const s of docks) assert.ok(T.baseHeight(s.dock!.x, s.dock!.y) > -2 && T.baseHeight(s.dock!.x, s.dock!.y) < 12, `${s.name} dock is at the water's edge`);
});

test('air routes fly around the mountains and join every airport', () => {
  const ports = w.settlements.filter((s) => s.airport);
  assert.ok(ports.length >= 8);
  for (const f of w.flights) {
    for (let i = 0; i < f.pts.length - 1; i++) {
      const [x0, y0] = f.pts[i], [x1, y1] = f.pts[i + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let d = 0; d <= len; d += 100) {
        const x = x0 + ((x1 - x0) * d) / len, y = y0 + ((y1 - y0) * d) / len;
        assert.ok(T.baseHeight(x, y) < NO_FLY, `flight ${f.a}-${f.b} clears the ground at ${Math.round(x)},${Math.round(y)}`);
      }
    }
  }
  assert.ok(connected(ports.map((s) => s.id), w.flights.map((f) => [f.a, f.b] as [number, number])), 'every airport reaches the others');
  // where the straight line would hit a range, the route goes round it
  let detours = 0;
  for (const f of w.flights) {
    const [a, b] = [f.pts[0], f.pts[f.pts.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let blocked = false;
    for (let d = 0; d <= len; d += 200) if (T.baseHeight(a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len) >= NO_FLY) blocked = true;
    if (blocked) { detours++; assert.ok(f.pts.length > 2, `flight ${f.a}-${f.b} detours`); }
  }
  console.log('flights that detour around mountains:', detours, 'of', w.flights.length);
  for (const s of ports) {
    assert.ok(w.roads.some((r) => r.kind === 'spur' && r.a === s.id), `${s.name} airport has a road`);
    const A = s.airport!;
    for (const k of [-1, 0, 1]) assert.ok(T.baseHeight(A.x + Math.cos(A.yaw!) * 800 * k, A.y + Math.sin(A.yaw!) * 800 * k) > 0, 'the runway is on land');
  }
});

test('the land has the features asked for: mountains, rivers, sea, an arctic north', () => {
  assert.ok(T.rivers.length >= 15);
  let sea = 0, high = 0, n = 0;
  for (let y = 1000; y < WORLD_H; y += 2000) for (let x = 1000; x < WORLD_W; x += 2000) { n++; const h = T.baseHeight(x, y); if (h <= 0) sea++; if (h > NO_FLY) high++; }
  assert.ok(sea / n > 0.2 && sea / n < 0.6, 'a good share of sea');
  assert.ok(high / n > 0.03, 'real mountains');
  assert.ok(w.states.some((s) => s.biome === 'arctic') || w.states.some((s) => s.y > WORLD_H * 0.75), 'something in the far north');
});
