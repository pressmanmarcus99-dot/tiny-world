import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/server/social';
import { BUILDINGS, PARK_ORIGIN, PARK_RECT, ROADS, TREES, LOTS, inParkZone } from '../src/watch/city';
import { townBlocked, townBlockedVeh } from '../src/watch/town';
import { GATE, PARK, FOOT_MID } from '../src/watch/parkGames';
import { isWater } from '../src/watch/harbor';

test('Riverside Park stands in the open town: nothing else is built on it, the gate is open, cars stay out', () => {
  const ov = (b: { x0: number; y0: number; x1: number; y1: number }) => b.x1 > PARK_RECT.x0 && b.x0 < PARK_RECT.x1 && b.y1 > PARK_RECT.y0 && b.y0 < PARK_RECT.y1;
  assert.ok(!BUILDINGS.some(ov), 'no building overlaps the park');
  assert.ok(!LOTS.some(ov), 'no house lot overlaps the park');
  assert.ok(!BUILDINGS.some((b) => b.kind === 'park'), 'the park is not a building any more');
  assert.ok(!TREES.some((t) => inParkZone(t.x, t.y)), 'no street trees inside it');
  assert.ok(!isWater(PARK_ORIGIN.x, PARK_ORIGIN.y));
  for (const r of ROADS) for (const p of r.line) assert.ok(!inParkZone(p[0], p[1], r.w / 2), 'no road runs through it');
  // on foot through the gate, but the fence is solid elsewhere
  const gx = PARK_ORIGIN.x + GATE.x, gy = PARK_ORIGIN.y + PARK.y0 + 0.8;
  assert.equal(townBlocked(gx, gy), false, 'the gate is open');
  assert.equal(townBlocked(gx, gy + 3), false, 'and so is the lawn inside it');
  assert.equal(townBlocked(PARK_ORIGIN.x + 20, PARK_ORIGIN.y + PARK.y0 + 0.3), true, 'the fence is solid');
  assert.equal(townBlocked(PARK_ORIGIN.x + FOOT_MID.x, PARK_ORIGIN.y + FOOT_MID.y), false, 'you can walk on the field');
  assert.equal(townBlockedVeh(PARK_ORIGIN.x + FOOT_MID.x, PARK_ORIGIN.y + FOOT_MID.y), true, 'cars cannot drive on it');
  assert.equal(townBlockedVeh(gx, gy), true, 'not even through the gate');
});

test('the server puts you in the park while you stand inside its fence, in the same world as everyone else', () => {
  const out: Array<{ id: number; m: Record<string, any> }> = [];
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }));
  for (const [id, n] of [[1, 'A'], [2, 'B']] as const) {
    s.connect(id, n);
    s.hello(id, n, `cid-${n}aaaaaa`);
    s.setPlace(id, 'town');
  }
  const inside = (id: number, lx: number, ly: number) => s.setPos(id, { x: PARK_ORIGIN.x + lx, y: PARK_ORIGIN.y + ly, z: 0, yaw: 0, pose: 'stand' });
  inside(1, 0, 0);
  s.setPos(2, { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand' });
  assert.ok(s.park.members.has(1) && !s.park.members.has(2));
  // they are all in the 'town' place, so people walking past see each other
  assert.equal(s.members('town').length, 2);
  // walking out of the fence takes you out of the game
  s.setPos(1, { x: PARK_RECT.x1 + 20, y: 0, z: 0, yaw: 0, pose: 'stand' });
  assert.ok(!s.park.members.has(1));
  // your position reaches the park in the park's own coordinates
  inside(2, 12, -7);
  const sim = s.park as unknown as { who: (id: number) => { x: number; y: number } | null };
  const p = sim.who(2)!;
  assert.ok(Math.abs(p.x - 12) < 0.01 && Math.abs(p.y + 7) < 0.01);
  // a driver is not in the park
  s.setPos(1, { x: PARK_ORIGIN.x, y: PARK_ORIGIN.y, z: 0, yaw: 0, pose: 'stand', cv: 'meridian:255', ci: 'c1', op: 1 });
  assert.ok(!s.park.members.has(1));
  // park messages from outsiders are ignored
  s.parkMsg(1, { a: 'team', sport: 'football', team: 'A' });
  assert.equal(s.park.roster.football.size, 0);
});
