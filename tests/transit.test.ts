import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getWorld } from '../src/world/world';
import { allStates, departures, services, stateOf, travelTime, trip } from '../src/world/transit';

const w = getWorld();

test('every rail, ferry and flight has a service and every terminal has departures', () => {
  const sv = services(w);
  assert.equal(sv.filter((s) => s.kind === 'train').length, w.rails.length);
  assert.equal(sv.filter((s) => s.kind === 'ferry').length, w.ferries.length);
  assert.equal(sv.filter((s) => s.kind === 'plane').length, w.flights.length);
  for (const s of w.settlements) {
    if (w.rails.some((r) => r.a === s.id || r.b === s.id)) assert.ok(departures(w, s.id, 'train', 0).length > 0, s.name);
    if (w.ferries.some((f) => f.a === s.id || f.b === s.id)) assert.ok(departures(w, s.id, 'ferry', 0).length > 0, s.name);
    if (w.flights.some((f) => f.a === s.id || f.b === s.id)) assert.ok(departures(w, s.id, 'plane', 0).length > 0, s.name);
  }
});
test('the trapezoid trip covers exactly the distance in exactly the time', () => {
  for (const [L, v, a] of [[3000, 70, 0.9], [9000, 200, 2.2], [160000, 40, 0.25], [200, 70, 0.9]]) {
    const T = travelTime(L, v, a);
    assert.ok(Math.abs(trip(L, v, a, 0).s) < 1e-6);
    assert.ok(Math.abs(trip(L, v, a, T).s - L) < 1e-3);
    let last = 0;
    for (let i = 1; i <= 200; i++) {
      const r = trip(L, v, a, (T * i) / 200);
      assert.ok(r.s >= last - 1e-9 && r.v <= v + 1e-9);
      last = r.s;
    }
  }
});
test('deterministic, and never teleports', () => {
  const t0 = 1_000_000;
  const f = (): string => JSON.stringify(allStates(w, t0).map((s) => [s.x, s.y, s.z]));
  assert.equal(f(), f());
  for (const sv of services(w).filter((_, i) => i % 4 === 0)) for (const idx of [0, 1] as const) {
    let p = stateOf(w, sv, idx, t0);
    for (let t = t0 + 1; t < t0 + sv.cycle; t += 1) {
      const q = stateOf(w, sv, idx, t);
      assert.ok(Math.hypot(q.x - p.x, q.y - p.y) <= sv.vmax * 1.02 + 0.01, `${sv.id} xy jump`);
      assert.ok(Math.abs(q.z - p.z) <= sv.vmax * 0.3 + 1, `${sv.id} z jump ${Math.abs(q.z - p.z)}`);
      p = q;
    }
  }
});
test('vehicles stop exactly at their station, dock or airport', () => {
  for (const sv of services(w)) {
    const A = w.settlements[sv.a], B = w.settlements[sv.b];
    const fa = sv.kind === 'train' ? A.station : sv.kind === 'ferry' ? A.dock : { x: sv.pts[0][0] + 0, y: sv.pts[0][1] };
    const fb = sv.kind === 'train' ? B.station : sv.kind === 'ferry' ? B.dock : { x: sv.pts[sv.pts.length - 1][0], y: sv.pts[sv.pts.length - 1][1] };
    const tol = sv.kind === 'ferry' ? 1000 : 2;
    assert.ok(fa && fb, sv.id);
    let sawA = false, sawB = false;
    for (let t = 0; t < sv.cycle; t += 5) {
      const s = stateOf(w, sv, 0, t);
      if (s.at === sv.a) { sawA = true; assert.ok(Math.hypot(s.x - fa.x, s.y - fa.y) < tol, `${sv.id} A`); }
      if (s.at === sv.b) { sawB = true; assert.ok(Math.hypot(s.x - fb.x, s.y - fb.y) < tol, `${sv.id} B`); }
    }
    assert.ok(sawA && sawB, sv.id);
  }
});
test('ferries are on the sea, planes are well above the ground away from the runways', () => {
  for (const sv of services(w)) {
    for (let t = 0; t < sv.cycle; t += 7) {
      const s = stateOf(w, sv, 0, t);
      if (sv.kind === 'plane') {
        const g = w.terrain.height(s.x, s.y);
        if (s.s > 1500 && sv.length - s.s > 1500) assert.ok(s.z - g > 30, `${sv.id} at ${Math.round(s.s)}: ${Math.round(s.z - g)} m`);
      }
      if (sv.kind === 'ferry' && s.s > 600 && sv.length - s.s > 600) assert.ok(w.terrain.height(s.x, s.y) < -1, `${sv.id} not over sea at ${Math.round(s.s)}`);
    }
  }
});
test('fares and journey times are sensible', () => {
  for (const sv of services(w)) {
    assert.ok(sv.fare >= 4);
    assert.ok(sv.travel > 10);
  }
  const f = services(w).find((s) => s.kind === 'ferry' && s.length > 100000)!;
  assert.ok(f.travel / 60 < 90);
});
test('planes start and end on their runways, lined up with them; ferries wait in the water', () => {
  for (const sv of services(w)) {
    const A = w.settlements[sv.a], B = w.settlements[sv.b];
    if (sv.kind === 'plane') {
      const a = A.airport!, b = B.airport!;
      const s0 = stateOf(w, sv, 0, 0), sA = { x: sv.pts[0][0], y: sv.pts[0][1] };
      assert.ok(Math.hypot(sA.x - a.x, sA.y - a.y) <= 700 + 1, sv.id);
      const yawDiff = (p: number, q: number): number => Math.abs(Math.cos(p - q));
      assert.ok(yawDiff(Math.atan2(sv.pts[1][1] - sv.pts[0][1], sv.pts[1][0] - sv.pts[0][0]), a.yaw ?? 0) > 0.999, `${sv.id} takeoff not on the runway`);
      const n = sv.pts.length;
      assert.ok(yawDiff(Math.atan2(sv.pts[n - 1][1] - sv.pts[n - 2][1], sv.pts[n - 1][0] - sv.pts[n - 2][0]), b.yaw ?? 0) > 0.999, `${sv.id} landing not on the runway`);
      void s0;
    }
    if (sv.kind === 'ferry') for (const p of [sv.pts[0], sv.pts[sv.pts.length - 1]]) assert.ok(w.terrain.height(p[0], p[1]) < -2, `${sv.id} berth on land`);
  }
});
import { departPanel } from '../src/watch/departPanel';
import { transitPanel } from '../src/watch/travelPanels';
test('the desk timetable lists boarding departures and greys out what you cannot afford', () => {
  const home = w.settlements.find((s) => s.name === 'Harborview')!;
  const hub = w.settlements.find((q) => w.rails.some((r) => r.a === q.id))!;
  const p = departPanel(w, hub.id, 'train', 0, 1000);
  assert.ok(p.buttons.some((b) => b.id.startsWith('board:')));
  assert.ok(p.buttons.some((b) => b.id === 'close'));
  const broke = departPanel(w, hub.id, 'train', 0, 0);
  assert.ok(broke.buttons.filter((b) => b.id.startsWith('board:')).every((b) => b.disabled));
  const f = departPanel(w, home.id, 'ferry', 0, 1000);
  assert.ok(f.buttons.some((b) => b.id.startsWith('board:f')));
  void transitPanel;
});
test('an island town with only a ferry says so at its station desk', () => {
  const home = w.settlements.find((s) => s.name === 'Harborview')!;
  const p = departPanel(w, home.id, 'train', 0, 1000);
  assert.ok(!p.buttons.some((b) => b.id.startsWith('board:')));
  assert.ok(p.buttons.some((b) => /ferry/.test(b.label)));
});
