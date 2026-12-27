import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParkSim, type ParkPerson } from '../src/server/park';
import { NEUTRAL, fbLegal } from '../src/watch/parkGames';
import { BASES, BATTER_BOX, DIA, FOOT, FOOT_MID, HOOPS, MOUND, isFair, launch, resting, stepBall, newBall } from '../src/watch/parkGames';

function lcg(seed: number): () => number {
  let a = seed;
  return () => (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296;
}
function mk(rng: () => number = () => 0.5) {
  const people = new Map<number, ParkPerson>();
  const out: Array<{ id: number; m: Record<string, any> }> = [];
  const sim = new ParkSim((id, m) => out.push({ id, m: m as Record<string, any> }), (id) => people.get(id) ?? null, rng);
  sim.bots.length = 0;
  const add = (id: number, x: number, y: number, yaw = 0) => {
    people.set(id, { id, name: `P${id}`, x, y, yaw });
    sim.join(id);
  };
  const go = (id: number, x: number, y: number) => {
    const p = people.get(id)!;
    p.x = x;
    p.y = y;
  };
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 30); i++) sim.tick(1 / 30);
  };
  const events = (e: string) => {
    const first = Math.min(...out.map((o) => o.id));
    return out.filter((o) => o.id === first && o.m.type === 'pkEv' && o.m.e === e);
  };
  const say = () => events('say').map((o) => o.m.text as string);
  return { sim, people, add, go, step, out, events, say };
}

test('a ball thrown across the lawn is caught by the friend it was thrown to, and thrown back', () => {
  const t = mk();
  t.add(1, 0, 0, 0);
  t.add(2, 15, 0, Math.PI);
  t.sim.balls.catch.h = 1;
  t.sim.msg(1, { a: 'act', power: 0.5, tx: 15, ty: 0 });
  assert.equal(t.sim.balls.catch.h, 0, 'it leaves the hand');
  t.step(0.3);
  assert.ok(t.sim.balls.catch.x > 3 && t.sim.balls.catch.z > 1.5, 'it flies in an arc');
  t.step(2);
  assert.equal(t.sim.balls.catch.h, 2, 'the friend caught it');
  assert.equal(t.events('catch').length, 1);
  t.sim.msg(2, { a: 'act', power: 0.5, tx: 0, ty: 0 });
  t.step(2.5);
  assert.equal(t.sim.balls.catch.h, 1, 'and it comes back');
});

test('a missed throw bounces and rolls to rest, and anyone who walks to it picks it up', () => {
  const t = mk();
  t.add(1, 0, 0, 0);
  t.add(2, 30, 20, 0);
  t.sim.balls.catch.h = 1;
  t.sim.msg(1, { a: 'act', power: 0.5, tx: 14, ty: 0 });
  t.step(5);
  const b = t.sim.balls.catch;
  assert.equal(b.h, 0);
  assert.ok(resting(b) || Math.hypot(b.vx, b.vy) < 1, 'it came to rest');
  assert.ok(b.x > 12 && b.x < 32, `landed past the target (${b.x})`);
  t.go(2, b.x + 0.5, b.y);
  t.step(0.2);
  assert.equal(t.sim.balls.catch.h, 2);
  assert.equal(t.events('pick').length, 1);
});

test('the thrower does not catch their own ball and only one ball is held at a time', () => {
  const t = mk();
  t.add(1, 0, 0, 0);
  t.sim.balls.catch.h = 1;
  t.sim.msg(1, { a: 'act', power: 0.1, tx: 1, ty: 0 });
  t.step(0.3);
  assert.equal(t.sim.balls.catch.h, 0);
  t.sim.balls.football.x = 0;
  t.sim.balls.football.y = 0.2;
  t.step(0.1);
  assert.equal(t.sim.balls.football.h, 1);
  t.sim.balls.basket.x = 0;
  t.sim.balls.basket.y = 0.3;
  t.step(0.1);
  assert.equal(t.sim.balls.basket.h, 0, 'already holding one');
});

test('basketball: a shot from close range goes through the hoop and is counted for the team that owns it', () => {
  const t = mk();
  t.add(1, 50, 32, 0);
  t.add(2, 40, 32, Math.PI);
  t.sim.msg(1, { a: 'team', sport: 'basket', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'basket', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'basket' });
  assert.equal(t.sim.stage('basket'), 'play');
  t.sim.balls.basket.h = 1;
  t.sim.msg(1, { a: 'act', mode: 'shoot', power: 0.55 });
  t.step(1.6);
  assert.equal(t.sim.bk.a, 2, `two points (${t.say().join(' | ')})`);
  assert.equal(t.sim.bk.b, 0);
  assert.equal(t.sim.bk.restrict, 'B', 'the other team takes the ball out');
  assert.equal(t.events('score').length, 1);
  // team B cannot be robbed of the check ball by a spectator
  t.add(3, 46, 32);
  t.step(0.3);
  assert.notEqual(t.sim.balls.basket.h, 3);
});

test('basketball: a far shot is worth three, a wild one misses, and the ring and backboard bounce the ball', () => {
  const t = mk();
  t.add(1, 49, 32, 0);
  t.sim.msg(1, { a: 'team', sport: 'basket', team: 'A' });
  t.add(2, 40, 32);
  t.sim.msg(2, { a: 'team', sport: 'basket', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'basket' });
  t.sim.bk.restrict = null;
  t.go(1, 49.0, 32);
  t.sim.balls.basket.h = 1;
  t.sim.msg(1, { a: 'act', mode: 'shoot', power: 0.55 });
  t.step(1.6);
  assert.equal(t.sim.bk.a, 3, 'beyond the arc');
  // with real-world wobble: good timing from close range mostly goes in, bad timing usually does not
  const rate = (power: number): number => {
    let made = 0;
    const rng = lcg(7);
    for (let i = 0; i < 60; i++) {
      const q = mk(rng);
      q.add(1, 50, 32, 0);
      q.sim.balls.basket.h = 1;
      q.sim.msg(1, { a: 'act', mode: 'shoot', power });
      q.step(1.8);
      made += q.events('score').length;
    }
    return made;
  };
  const good = rate(0.55);
  assert.ok(good > 20 && good < 60, `good timing: ${good}/60`);
  assert.ok(rate(0) < good && rate(1) < good, 'bad timing misses more');
  const b = newBall('basket');
  b.x = HOOPS.A.x - 0.3;
  b.y = 32;
  b.z = 3.2;
  b.vz = -2;
  let rim = false;
  for (let i = 0; i < 20; i++) rim = !!stepBall(b, 1 / 60).rim || rim;
  assert.ok(rim, 'a ball dropping on the rim bounces off it');
});

test('basketball: a defender can steal from the ball handler up close, not from far away', () => {
  const t = mk();
  t.add(1, 46, 32, 0);
  t.add(2, 47, 32, Math.PI);
  t.add(3, 20, 32, 0);
  t.sim.balls.basket.h = 1;
  let stolen = false;
  for (let i = 0; i < 12 && !stolen; i++) {
    t.sim.msg(3, { a: 'act', mode: 'steal' });
    t.step(1.2);
    assert.equal(t.sim.balls.basket.h, 1, 'too far away');
    t.sim['rng' as never];
    t.sim.msg(2, { a: 'act', mode: 'steal' });
    t.step(1.2);
    stolen = t.sim.balls.basket.h === 2;
    if (!stolen) t.sim.balls.basket.h = 1;
  }
  assert.ok(stolen || t.events('miss').length > 0);
});

const snapKey = (t: ReturnType<typeof mk>, id: number): void => t.sim.msg(id, { a: 'act', mode: 'snap' });
/** Two or three players, Red (1, and 3) and Blue (2), a game started with Red winning the toss. Returns the harness. */
function footGame(n = 2) {
  const t = mk();
  t.sim.coinWinner = 'A';
  const lx = -46, ly = FOOT_MID.y;
  t.add(1, lx - 1.5, ly, 0);
  t.add(2, lx + 8, ly + 4, Math.PI);
  if (n > 2) t.add(3, lx - 1, ly + 8, 0);
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  if (n > 2) t.sim.msg(3, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  return t;
}

test('football: coin flip, a snap, a tag that ends the down, a touchdown', () => {
  const t = mk();
  t.add(1, -47.5, FOOT_MID.y, 0);
  t.add(2, -38, FOOT_MID.y + 4, Math.PI);
  t.sim.msg(1, { a: 'start', sport: 'football' });
  assert.equal(t.sim.stage('football'), 'lobby', 'cannot start without teams');
  t.sim.coinWinner = 'A';
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  assert.equal(t.sim.stage('football'), 'play');
  assert.equal(t.events('coin').length, 1, 'the coin is flipped');
  assert.equal(t.events('coin')[0].m.winner, 'A');
  assert.equal(t.sim.fb.phase, 'pre');
  assert.equal(t.sim.balls.football.h, 0, 'nobody can just pick the ball up');
  t.go(1, t.sim.balls.football.x, t.sim.balls.football.y); // standing on it does not take it
  t.step(0.3);
  assert.equal(t.sim.balls.football.h, 0);
  snapKey(t, 1);
  assert.equal(t.sim.balls.football.h, 1, 'a lone offence player snaps the ball to himself');
  assert.equal(t.sim.fb.phase, 'live');
  // a tag by the Blue player
  t.go(2, t.people.get(1)!.x + 0.6, FOOT_MID.y);
  t.step(0.2);
  assert.equal(t.sim.fb.down, 2, 'tagged: second down');
  assert.equal(t.sim.balls.football.h, 0);
  t.step(2);
  assert.equal(t.sim.fb.phase, 'pre', 'lined up again');
  // a touchdown: run into the far end zone
  t.go(2, -30, FOOT_MID.y + 9);
  t.go(1, t.sim.balls.football.x - 1, t.sim.balls.football.y);
  snapKey(t, 1);
  assert.equal(t.sim.balls.football.h, 1);
  t.go(1, FOOT.goalRed + 0.5, FOOT_MID.y);
  t.step(0.2);
  assert.equal(t.sim.fb.a, 6, `touchdown (${t.say().join(' | ')})`);
  assert.equal(t.sim.fb.poss, 'B', 'Blue gets the ball next');
  assert.equal(t.sim.fb.down, 1);
});

test('football: the centre snaps to the QB, and nobody is offside before it', () => {
  const t = footGame(3);
  const f = t.sim.fb;
  assert.equal(f.qb, 1, 'the first Red player is the QB');
  assert.equal(f.ctr, 3, 'the second snaps');
  const ball = t.sim.balls.football;
  snapKey(t, 1); // the QB cannot snap it himself
  assert.equal(f.phase, 'pre');
  snapKey(t, 3); // the centre is 8 m away: has to stand over the ball
  assert.equal(f.phase, 'pre');
  t.go(3, ball.x - 0.8, ball.y);
  t.go(1, ball.x - 5, ball.y);
  snapKey(t, 3);
  assert.equal(f.phase, 'snap');
  t.step(1);
  assert.equal(ball.h, 1, 'the ball goes to the QB');
  assert.equal(f.phase, 'live');
  // offsides: Blue on the wrong side of the ball before the snap is put back, Red ahead of the ball too
  const u = footGame(3);
  u.go(2, u.sim.balls.football.x - 3, u.sim.balls.football.y);
  u.go(1, u.sim.balls.football.x + 3, u.sim.balls.football.y);
  u.step(0.4);
  const placed = u.out.filter((o) => o.m.type === 'pkEv' && o.m.e === 'place');
  assert.ok(placed.some((o) => o.id === 2 && o.m.x >= u.sim.balls.football.x + 1.5), 'the defender is sent back past the neutral zone');
  assert.ok(placed.some((o) => o.id === 1 && o.m.x <= u.sim.balls.football.x - 0.3), 'the offence player is sent back behind the ball');
  assert.deepEqual(fbLegal('A', -46, false, -46.5, 7), { x: -46 + NEUTRAL, y: 7 });
  assert.deepEqual(fbLegal('B', -32, true, -33, 7), { x: -31.65, y: 7 }, 'Blue attacks west: its offence stays east of the ball');
  assert.deepEqual(fbLegal('B', -32, true, -31, 7), { x: -31, y: 7 });
});

test('football: a dive tackle stops the runner, but diving at someone without the ball is pass interference', () => {
  const t = footGame(3);
  const ball = t.sim.balls.football;
  t.go(3, ball.x - 0.8, ball.y);
  t.go(1, ball.x - 5, ball.y);
  snapKey(t, 3);
  t.step(1);
  assert.equal(ball.h, 1);
  t.go(1, ball.x, ball.y);
  t.go(2, t.sim.balls.football.x + 3.5, t.sim.balls.football.y);
  t.sim.msg(2, { a: 'act', mode: 'dive' });
  assert.equal(t.events('dive').length, 1);
  t.go(2, t.sim.balls.football.x + 2.4, t.sim.balls.football.y);
  t.step(0.1);
  assert.equal(t.sim.fb.down, 1, 'not yet: still out of reach');
  const h = t.people.get(1)!;
  t.go(2, h.x + 1.1, h.y);
  t.step(0.1);
  assert.equal(t.sim.fb.down, 2, `brought down: ${t.say().join(' | ')}`);
  // interference: a defender dives into the receiver who does not have the ball
  const u = footGame(3);
  const ub = u.sim.balls.football;
  u.go(3, ub.x - 0.8, ub.y);
  u.go(1, ub.x - 5, ub.y);
  snapKey(u, 3);
  u.step(1);
  u.go(3, ub.x + 9, ub.y + 6); // the receiver, downfield
  u.go(1, ub.x - 6, ub.y);
  const los0 = u.sim.fb.los.x;
  u.sim.msg(2, { a: 'act', mode: 'dive' });
  u.go(2, ub.x + 8.2, ub.y + 6);
  u.step(0.1);
  assert.ok(u.say().some((s) => /Pass interference on P2/.test(s)), u.say().join(' | '));
  assert.equal(u.sim.fb.down, 1, 'automatic first down');
  assert.ok(u.sim.fb.los.x > los0 + 2, 'spotted where the foul was');
});

test('football: Z smacks the ball loose and the defence can fall on the fumble; or knocks a pass down', () => {
  const mkg = (rng: () => number) => {
    const t = mk(rng);
    t.sim.coinWinner = 'A';
    t.add(1, -47.5, FOOT_MID.y, 0);
    t.add(2, -40, FOOT_MID.y + 4, Math.PI);
    t.add(3, -47, FOOT_MID.y + 8, 0);
    t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
    t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
    t.sim.msg(3, { a: 'team', sport: 'football', team: 'A' });
    t.sim.msg(1, { a: 'start', sport: 'football' });
    const ball = t.sim.balls.football;
    t.go(3, ball.x - 0.8, ball.y);
    t.go(1, ball.x - 5, ball.y);
    snapKey(t, 3);
    t.step(1);
    return t;
  };
  const t = mkg(() => 0.1);
  const ball = t.sim.balls.football;
  assert.equal(ball.h, 1);
  const q = t.people.get(1)!;
  t.go(2, q.x + 1.2, q.y);
  t.sim.fb.cool = 0;
  t.sim.msg(2, { a: 'act', mode: 'swat' });
  assert.equal(ball.h, 0, 'smacked out of his hands');
  assert.ok(t.say().some((s) => /smacks the ball out/.test(s)));
  t.go(1, 90, 90);
  t.go(2, ball.x, ball.y);
  t.step(1.5);
  assert.equal(ball.h, 2, 'the defender falls on it');
  assert.equal(t.sim.fb.poss, 'B', 'a fumble recovery is a turnover');
  assert.ok(t.say().some((s) => /Fumble recovered|Intercepted/.test(s)));
  // a pass in the air: batted down, incomplete
  const u = mkg(() => 0.1);
  const ub = u.sim.balls.football;
  u.go(3, -38, FOOT_MID.y + 8);
  u.go(2, -33, FOOT_MID.y + 8);
  u.sim.msg(1, { a: 'act', power: 0.6, tx: -33, ty: FOOT_MID.y + 8 });
  u.step(0.7);
  assert.equal(ub.h, 0);
  u.go(2, ub.x, ub.y);
  u.sim.msg(2, { a: 'act', mode: 'swat' });
  assert.ok(u.say().some((s) => /knocks the pass down/.test(s)), u.say().join(' | '));
});

test('football: a field goal is good through the posts and no good wide, a punt flies and the other team takes over', () => {
  const fourth = (rng: () => number, x: number) => {
    const t = mk(rng);
    t.sim.coinWinner = 'A';
    t.add(1, x - 1, FOOT_MID.y, 0);
    t.add(2, x + 12, FOOT_MID.y + 8, Math.PI);
    t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
    t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
    t.sim.msg(1, { a: 'start', sport: 'football' });
    t.sim.fb.los = { x, y: FOOT_MID.y };
    t.sim.fb.down = 4;
    t.sim.fb.fd = x + 12;
    t.sim.fb.cool = 0;
    t.sim.fb.phase = 'dead';
    t.step(2.2);
    assert.equal(t.sim.fb.phase, 'pre');
    return t;
  };
  const t = fourth(() => 0.5, -30); // close: 16 m from the posts
  t.sim.msg(1, { a: 'act', mode: 'fg' });
  assert.equal(t.sim.fb.phase, 'kick');
  t.step(4);
  assert.equal(t.sim.fb.a, 3, `field goal: ${t.say().join(' | ')}`);
  assert.equal(t.sim.fb.poss, 'B', 'Blue gets the ball after a score');
  // far out the kick falls short
  const u = fourth(() => 0.5, -58);
  u.sim.msg(1, { a: 'act', mode: 'fg' });
  u.step(6);
  assert.equal(u.sim.fb.a, 0);
  assert.ok(u.say().some((s) => /no good/.test(s)));
  assert.equal(u.sim.fb.poss, 'B');
  // cannot kick before 4th down
  const v = mk();
  v.sim.coinWinner = 'A';
  v.add(1, -47.5, FOOT_MID.y, 0);
  v.add(2, -38, FOOT_MID.y, Math.PI);
  v.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  v.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  v.sim.msg(1, { a: 'start', sport: 'football' });
  v.sim.msg(1, { a: 'act', mode: 'punt' });
  assert.equal(v.sim.fb.phase, 'pre');
  // a punt: Blue's player under it catches it and takes over
  const w = fourth(() => 0.5, -46);
  w.go(2, -46 - 7 + 28, FOOT_MID.y);
  w.sim.msg(1, { a: 'act', mode: 'punt' });
  assert.equal(w.sim.fb.phase, 'kick');
  w.step(2.4);
  assert.equal(w.sim.fb.poss, 'B', `punt caught: ${w.say().join(' | ')}`);
  assert.equal(w.sim.balls.football.h, 2);
  assert.equal(w.sim.fb.phase, 'live', 'and he can run it back');
});

test('football: bots fill the teams, line up onside, hike and play a whole game without a human touching the ball', () => {
  const t = mk(lcg(11));
  t.sim.coinWinner = 'A';
  t.add(1, -47, FOOT_MID.y, 0);
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(1, { a: 'fill', sport: 'football', on: true });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  assert.equal(t.sim.stage('football'), 'play');
  const nA = [...t.sim.roster.football.values()].filter((x) => x === 'A').length;
  const nB = [...t.sim.roster.football.values()].filter((x) => x === 'B').length;
  assert.equal([nA, nB].join(), '3,3', 'three a side');
  assert.equal(t.sim.bots.filter((b) => b.sport === 'football').length, 5);
  // the human stays out of the way: every ten seconds make sure he is behind the ball
  let downs = 0, last = '';
  for (let i = 0; i < 120; i++) {
    t.step(1);
    const f = t.sim.fb;
    const key = `${f.down}-${f.los.x}-${f.poss}-${f.a}-${f.b}`;
    if (key !== last) downs++;
    last = key;
    t.go(1, t.sim.fb.poss === 'A' ? t.sim.fb.los.x - 9 : t.sim.fb.los.x + 14, FOOT_MID.y - 8);
    if (t.sim.stage('football') !== 'play') break;
  }
  assert.ok(downs >= 4, `the game moved on (${downs} changes): ${t.say().slice(-3).join(' | ')}`);
  for (const b of t.sim.bots) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y), 'bots stay on the map');
  t.sim.msg(1, { a: 'reset', sport: 'football' });
  assert.equal(t.sim.bots.filter((b) => b.sport).length, 0, 'the bots leave when the game is reset');
});

function baseballGame() {
  const t = mk();
  t.add(1, BATTER_BOX.x, BATTER_BOX.y, Math.PI / 2);
  t.add(2, MOUND.x, MOUND.y, -Math.PI / 2);
  t.add(3, DIA.hx + 8, DIA.hy + 24, -Math.PI / 2);
  t.sim.msg(1, { a: 'team', sport: 'baseball', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'baseball', team: 'B' });
  t.sim.msg(3, { a: 'team', sport: 'baseball', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'baseball' });
  t.step(0.2);
  return t;
}

test('baseball: the pitcher takes the ball, pitches; no swing is a strike or a ball; three strikes is an out', () => {
  const t = baseballGame();
  assert.equal(t.sim.stage('baseball'), 'play');
  assert.equal(t.sim.bb.batter, 1);
  assert.equal(t.sim.bb.pitcher, 2);
  assert.equal(t.sim.balls.baseball.h, 2, 'the pitcher holds the ball on the mound');
  for (let i = 1; i <= 3; i++) {
    t.sim.msg(2, { a: 'act', power: 0.5 });
    assert.equal(t.sim.bb.phase, 'pitch');
    t.step(1.6);
    if (i < 3) assert.equal(t.sim.bb.strikes, i, `strike ${i}`);
  }
  assert.equal(t.sim.bb.outs, 1, 'strike three is an out');
  assert.equal(t.sim.bb.strikes, 0, 'new batter, fresh count');
  assert.equal(t.sim.balls.baseball.h, 2);
});

test('baseball: a swing at the right moment hits the ball; a hit to open ground is a fair ball, and the runner runs to first', () => {
  const t = baseballGame();
  t.sim.msg(2, { a: 'act', power: 0.5 });
  t.step(0.45);
  t.sim.msg(1, { a: 'act', mode: 'swing' });
  t.step(0.6);
  assert.equal(t.sim.bb.phase, 'live', `ball in play (${t.say().join(' | ')})`);
  assert.ok(t.events('hit').length >= 1);
  const b = t.sim.balls.baseball;
  assert.ok(Math.hypot(b.vx, b.vy) > 5 || b.bounces > 0 || b.h, 'the ball left the bat');
  assert.equal(t.sim.bb.runners.length, 1);
  // the runner touches first base and is safe
  t.go(1, BASES[0].x, BASES[0].y);
  t.step(0.1);
  assert.equal(t.sim.bb.runners[0]?.last, 1, 'safe at first');
});

test('baseball: a runner going to home on a hit scores, and a fielder with the ball tagging a runner off base is an out', () => {
  const t = baseballGame();
  t.sim.msg(2, { a: 'act', power: 0.5 });
  t.step(0.45);
  t.sim.msg(1, { a: 'act', mode: 'swing' });
  t.step(0.5);
  assert.equal(t.sim.bb.phase, 'live');
  // fielder 3 takes the ball and tags the batter between home and first
  t.sim.balls.baseball.h = 3;
  t.go(1, BASES[0].x - 6, BASES[0].y - 6);
  t.go(3, BASES[0].x - 6.3, BASES[0].y - 6.3);
  t.step(0.2);
  assert.equal(t.sim.bb.outs, 1, `tagged out (${t.say().join(' | ')})`);
  // and a run: touch all four in turn
  const u = baseballGame();
  u.sim.msg(2, { a: 'act', power: 0.5 });
  u.step(0.45);
  u.sim.msg(1, { a: 'act', mode: 'swing' });
  u.step(0.5);
  u.sim.balls.baseball.vx = u.sim.balls.baseball.vy = 0;
  for (const b of BASES) {
    u.go(1, b.x, b.y);
    u.step(0.1);
  }
  assert.equal(u.sim.bb.a, 1, `a run scored (${u.say().join(' | ')})`);
});

test('baseball: the rules of fair and foul ground, and a three-out half inning switches the teams', () => {
  assert.ok(isFair(DIA.hx, DIA.hy + 20));
  assert.ok(isFair(DIA.hx + 10, DIA.hy + 12));
  assert.ok(!isFair(DIA.hx + 20, DIA.hy + 5));
  assert.ok(!isFair(DIA.hx, DIA.hy - 5));
  const t = baseballGame();
  for (let i = 0; i < 9; i++) {
    t.sim.msg(2, { a: 'act', power: 0.5 });
    t.step(1.6);
  }
  assert.equal(t.sim.bb.top, false, 'bottom of the first');
  assert.equal(t.sim.bb.outs, 0);
  assert.match(t.say().join(' '), /Bottom of inning 1/);
});

test('leaving the park drops the ball, takes you off your team, and an emptied team ends the game', () => {
  const t = mk();
  t.add(1, 50, 32);
  t.add(2, 40, 32);
  t.sim.msg(1, { a: 'team', sport: 'basket', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'basket', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'basket' });
  t.sim.bk.restrict = null;
  t.sim.balls.basket.h = 1;
  t.sim.leave(1);
  assert.equal(t.sim.balls.basket.h, 0);
  assert.equal(t.sim.roster.basket.has(1), false);
  assert.equal(t.sim.stage('basket'), 'over');
  t.people.delete(1);
  t.step(1);
  t.sim.leave(2);
  assert.equal(t.sim.members.size, 0);
  // one at a time: nobody can join a team of a game under way
  const u = mk();
  u.add(1, 0, 0);
  u.add(2, 0, 0);
  u.add(3, 0, 0);
  u.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  u.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  u.sim.msg(1, { a: 'start', sport: 'football' });
  u.sim.msg(3, { a: 'team', sport: 'football', team: 'A' });
  assert.equal(u.sim.roster.football.has(3), false);
});

test('bad input is ignored: strangers, wild targets and unknown actions', () => {
  const t = mk();
  t.add(1, 0, 0, 0);
  t.sim.msg(99, { a: 'act' });
  t.sim.msg(1, { a: 'act', tx: 1e9, ty: -1e9, power: 99 });
  t.sim.msg(1, { a: 'nonsense' });
  t.sim.msg(1, { a: 'team', sport: 'curling', team: 'A' });
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'Z' });
  assert.equal(t.sim.roster.football.size, 0);
  t.sim.balls.catch.h = 1;
  t.sim.msg(1, { a: 'act', tx: 1e9, ty: -1e9, power: 99 });
  t.step(5);
  const b = t.sim.balls.catch;
  assert.ok(Math.abs(b.x) < 70 && Math.abs(b.y) < 55, 'the ball stays in the park');
  void launch;
});

test('Sam, the park regular, runs down a loose ball and throws it back to you', () => {
  const people = new Map<number, ParkPerson>();
  const sim = new ParkSim(() => {}, (id) => people.get(id) ?? null, () => 0.5);
  people.set(1, { id: 1, name: 'P1', x: 0, y: 0, yaw: 0 });
  sim.join(1);
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 30); i++) sim.tick(1 / 30);
  };
  step(0.1);
  sim.msg(1, { a: 'sam', play: true });
  sim.balls.catch.h = 1;
  sim.msg(1, { a: 'act', power: 0.5, tx: 18, ty: 6 });
  step(6);
  assert.ok([-1, 1].includes(sim.balls.catch.h) || sim.balls.catch.h === 0, 'it is somewhere');
  // within a few seconds Sam has it and throws it back to the player, who catches it
  let caught = false;
  for (let i = 0; i < 20 && !caught; i++) {
    step(1);
    if (sim.balls.catch.h === 1) caught = true;
    else if (sim.balls.catch.h === 0) {
      const b = sim.balls.catch;
      if (Math.hypot(b.x - people.get(1)!.x, b.y - people.get(1)!.y) > 2 && b.z < 0.3 && Math.hypot(b.vx, b.vy) < 0.3) {
        // stuck on the ground far from both: walk over
      }
    }
  }
  assert.ok(caught, 'Sam returned the ball');
});

test('baseball: any fielder who steps on the mound can pitch, and the pitch goes where the zone key says', () => {
  const t = baseballGame();
  // player 3 (not the assigned pitcher) takes the mound; player 2 walks off
  t.go(2, DIA.hx + 12, DIA.hy + 20);
  t.go(3, MOUND.x, MOUND.y);
  t.sim.balls.baseball.h = 3;
  t.sim.msg(3, { a: 'act', power: 0.2, px: 0, pz: 0.5 });
  assert.equal(t.sim.bb.phase, 'pitch', 'player 3 pitched');
  assert.equal(t.sim.bb.pitcher, 3);
  // a batter cannot pitch from the plate
  const u = baseballGame();
  u.sim.balls.baseball.h = 1;
  u.go(1, BATTER_BOX.x, BATTER_BOX.y);
  u.sim.msg(1, { a: 'act', power: 0.2 });
  assert.equal(u.sim.bb.phase, 'wait');
  // zones: a slow pitch aimed high-left crosses higher and to the +x side than one aimed low-right
  const cross = (px: number, pz: number): { x: number; z: number } => {
    const g = baseballGame();
    g.sim.msg(2, { a: 'act', power: 0.05, px, pz });
    const b = g.sim.balls.baseball;
    let last = { x: b.x, z: b.z };
    for (let i = 0; i < 100 && b.y > DIA.hy + 0.3; i++) {
      g.step(1 / 30);
      if (g.sim.bb.phase !== 'pitch') break;
      last = { x: b.x, z: b.z };
    }
    return last;
  };
  const hl = cross(0.85, 0.92), lr = cross(-0.85, 0.08);
  assert.ok(hl.x > lr.x + 0.5, `left/right ${hl.x} ${lr.x}`);
  assert.ok(hl.z > lr.z + 0.5, `high/low ${hl.z} ${lr.z}`);
});

test('baseball: mistimed swings are weak, and pull/opposite swings send the ball to opposite sides', () => {
  const speed = (delay: number, side?: string): { v: number; vx: number } => {
    const g = baseballGame();
    g.sim.msg(2, { a: 'act', power: 0.3, px: 0, pz: 0.5 });
    g.step(delay);
    g.sim.msg(1, { a: 'act', mode: 'swing', ...(side ? { side } : {}) });
    const b = g.sim.balls.baseball;
    for (let i = 0; i < 60 && g.sim.bb.phase === 'pitch'; i++) g.step(1 / 30);
    return { v: Math.hypot(b.vx, b.vy), vx: b.vx };
  };
  const good = speed(0.6), late = speed(0.85);
  assert.ok(good.v > late.v + 1, `timing matters: ${good.v} vs ${late.v}`);
  const pull = speed(0.6, 'pull'), oppo = speed(0.6, 'oppo');
  assert.ok(pull.vx < oppo.vx - 3, `pull goes toward third (-x), opposite the other way: ${pull.vx} ${oppo.vx}`);
});

test('Sam only plays catch when you ask him to, and puts the ball down when you say no', () => {
  const people = new Map<number, ParkPerson>();
  const sim = new ParkSim(() => {}, (id) => people.get(id) ?? null, () => 0.5);
  people.set(1, { id: 1, name: 'P1', x: 0, y: 0, yaw: 0 });
  sim.join(1);
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 30); i++) sim.tick(1 / 30);
  };
  step(0.1);
  sim.balls.catch.h = 1;
  sim.msg(1, { a: 'act', power: 0.5, tx: 18, ty: 6 });
  step(15);
  assert.notEqual(sim.balls.catch.h, 1, 'he never throws it back unasked');
  assert.notEqual(sim.balls.catch.h, -1, 'and he is not holding it');
  sim.msg(1, { a: 'sam', play: true });
  let got = false;
  for (let i = 0; i < 30 && !got; i++) (step(1), (got = sim.balls.catch.h === 1 || sim.balls.catch.h === -1));
  assert.ok(got, 'after you say yes, he plays');
  sim.msg(1, { a: 'sam', play: false });
  step(3);
  assert.notEqual(sim.balls.catch.h, -1, 'say no and he drops the ball');
});

test('baseball: bots fill the teams and play: they pitch, swing, field and run without errors', () => {
  const t = mk(lcg(5));
  t.add(1, BATTER_BOX.x, BATTER_BOX.y, Math.PI / 2);
  t.sim.msg(1, { a: 'team', sport: 'baseball', team: 'A' });
  t.sim.msg(1, { a: 'fill', sport: 'baseball', on: true });
  t.sim.msg(1, { a: 'start', sport: 'baseball' });
  assert.equal(t.sim.stage('baseball'), 'play');
  const count = (tm: string) => [...t.sim.roster.baseball.values()].filter((x) => x === tm).length;
  assert.equal(`${count('A')},${count('B')}`, '5,5');
  let pitches = 0, last = '';
  for (let i = 0; i < 300; i++) {
    t.step(1);
    const b = t.sim.bb;
    const k = `${b.inning}${b.top}${b.outs}${b.balls}${b.strikes}${b.a}${b.b}`;
    if (k !== last) pitches++;
    last = k;
    if (b.st !== 'play') break;
    // the human just stands at the plate when it is his turn, otherwise out of the way
    if (b.batter === 1) t.go(1, BATTER_BOX.x, BATTER_BOX.y);
    else t.go(1, DIA.hx + 6, DIA.hy - 4);
  }
  assert.ok(pitches > 12, `the game moved on: ${pitches} changes, ${t.sim.bb.st}, inning ${t.sim.bb.inning}`);
  for (const b of t.sim.bots) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
  t.sim.msg(1, { a: 'reset', sport: 'baseball' });
  assert.equal(t.sim.bots.filter((b) => b.sport === 'baseball').length, 0);
});

test('basketball: a jump shot is released higher; a defender who jumps beside the shooter blocks it, one who stays on the ground cannot', () => {
  const setup = () => {
    const t = mk();
    t.add(1, 50, 32, 0);
    t.add(2, 51, 32, Math.PI);
    t.sim.msg(1, { a: 'team', sport: 'basket', team: 'A' });
    t.sim.msg(2, { a: 'team', sport: 'basket', team: 'B' });
    t.sim.msg(1, { a: 'start', sport: 'basket' });
    t.sim.bk.restrict = null;
    return t;
  };
  // the jump itself: up and back down, with shoes it goes higher
  const j = setup();
  j.sim.msg(1, { a: 'act', mode: 'jump' });
  j.step(0.4);
  const flat = j.sim.jumpH(1);
  assert.ok(flat > 0.4 && flat <= 0.6, `peak about 0.6 m, got ${flat}`);
  j.step(0.6);
  assert.equal(j.sim.jumpH(1), 0, 'back on the ground');
  const k = setup();
  k.sim.msg(1, { a: 'act', mode: 'jump', boost: 1.4 });
  k.step(0.4);
  assert.ok(k.sim.jumpH(1) > flat + 0.15, 'basketball shoes jump higher');
  k.sim.msg(1, { a: 'act', mode: 'jump', boost: 5 });
  // a jump shot leaves the hand higher and the ball still goes in from close range
  const a = setup();
  a.sim.balls.basket.h = 1;
  a.sim.msg(1, { a: 'act', mode: 'jump' });
  a.step(0.4);
  a.go(2, 10, 10);
  a.sim.msg(1, { a: 'act', mode: 'shoot', power: 0.55 });
  assert.ok(a.sim.balls.basket.z > 2.4, 'released high');
  assert.ok(a.events('jumpshot').length === 1);
  // blocked
  const b = setup();
  b.sim.balls.basket.h = 1;
  b.sim.msg(1, { a: 'act', mode: 'jump' });
  b.sim.msg(2, { a: 'act', mode: 'jump' });
  b.step(0.4);
  b.sim.msg(1, { a: 'act', mode: 'shoot', power: 0.55 });
  b.step(0.5);
  assert.ok(b.say().some((x) => /blocks P1/.test(x)), b.say().join(' | '));
  assert.equal(b.sim.bk.a, 0);
  // no jump, no block
  const c = setup();
  c.sim.balls.basket.h = 1;
  c.go(2, 49, 33);
  c.sim.msg(1, { a: 'act', mode: 'shoot', power: 0.55 });
  c.step(1.6);
  assert.ok(!c.say().some((x) => /blocks/.test(x)));
  assert.equal(c.sim.bk.a, 2);
});

test('basketball: bots fill the teams and play without errors', () => {
  const t = mk(lcg(3));
  t.add(1, 46, 32, 0);
  t.sim.msg(1, { a: 'team', sport: 'basket', team: 'A' });
  t.sim.msg(1, { a: 'fill', sport: 'basket', on: true });
  t.sim.msg(1, { a: 'start', sport: 'basket' });
  assert.equal(t.sim.bots.filter((b) => b.sport === 'basket').length, 5);
  for (let i = 0; i < 150; i++) {
    t.step(1);
    t.go(1, 36, 27);
    if (t.sim.stage('basket') !== 'play') break;
  }
  const pts = t.sim.bk.a + t.sim.bk.b;
  assert.ok(pts > 0, `somebody scored: ${t.sim.bk.a}-${t.sim.bk.b}  ${t.say().slice(-3).join(' | ')}`);
  for (const b of t.sim.bots) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
  t.sim.msg(1, { a: 'reset', sport: 'basket' });
  assert.equal(t.sim.bots.filter((b) => b.sport === 'basket').length, 0);
});

test('baseball: a better bat sends the ball harder', () => {
  const speed = (bat: number): number => {
    const g = baseballGame();
    g.sim.msg(2, { a: 'act', power: 0.3, px: 0, pz: 0.5 });
    g.step(0.6);
    g.sim.msg(1, { a: 'act', mode: 'swing', bat });
    const b = g.sim.balls.baseball;
    for (let i = 0; i < 60 && g.sim.bb.phase === 'pitch'; i++) g.step(1 / 30);
    return Math.hypot(b.vx, b.vy, b.vz);
  };
  const w = speed(0), s = speed(3), cheat = speed(99);
  assert.ok(s > w * 1.2, `${s} vs ${w}`);
  assert.ok(cheat <= s * 1.001, 'an invalid bat is clamped');
});

test('Dave, Sam\'s friend: separate yes/no, and the two throw to each other too', () => {
  const people = new Map<number, ParkPerson>();
  const sim = new ParkSim(() => {}, (id) => people.get(id) ?? null, lcg(9));
  people.set(1, { id: 1, name: 'P1', x: 0, y: 0, yaw: 0 });
  sim.join(1);
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s * 30); i++) sim.tick(1 / 30);
  };
  step(0.1);
  assert.deepEqual(sim.bots.map((b) => b.name), ['Sam', 'Dave']);
  sim.balls.catch.h = 1;
  sim.msg(1, { a: 'act', power: 0.5, tx: 18, ty: 6 });
  step(15);
  assert.ok(sim.balls.catch.h !== -1 && sim.balls.catch.h !== -2, 'neither plays unasked');
  sim.msg(1, { a: 'sam', play: true, who: 'dave' });
  const held = new Set<number>();
  for (let i = 0; i < 120; i++) {
    step(1);
    held.add(sim.balls.catch.h);
    if (sim.balls.catch.h === 1) sim.msg(1, { a: 'act', power: 0.5, tx: 12, ty: 8 });
  }
  assert.ok(held.has(-2), 'Dave plays');
  assert.ok(held.has(-1), 'and passes it to Sam');
});

test('football: the assigned Center must deliberately snap the ball to the quarterback', () => {
  const t = mk();
  t.add(1, FOOT_MID.x - 1, FOOT_MID.y, 0);
  t.add(2, FOOT_MID.x - 8, FOOT_MID.y + 4, Math.PI);
  t.add(3, FOOT_MID.x - 5, FOOT_MID.y - 3, 0);
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(3, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  t.sim.msg(1, { a: 'role', sport: 'football', role: 'Center' });
  t.sim.msg(3, { a: 'role', sport: 'football', role: 'QB' });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  t.sim.fb.kickoff = false; t.sim.fb.air = false; t.sim.fb.live = false;
  t.sim.fb.poss = 'A'; t.sim.fb.snapper = 1; t.sim.fb.cool = 0;
  t.sim.balls.football.h = 1; t.sim.balls.football.z = 0;
  t.sim.msg(1, { a: 'act', mode: 'snap', power: 0.85 });
  t.step(0.18);
  assert.equal(t.sim.fb.live, true, 'the snap starts the play');
  assert.ok(t.events('snap').length > 0, 'the snap is recorded');
});

test('joining a team assigns a playable role and moves the player to that position', () => {
  const people = new Map<number, ParkPerson>();
  const sim = new ParkSim(() => {}, (id) => people.get(id) ?? null, () => 0.5,
    (id, x, y, yaw) => {
      const p = people.get(id);
      if (p) { p.x = x; p.y = y; p.yaw = yaw; }
    });
  people.set(1, { id: 1, name: 'Player', x: 0, y: 0, yaw: 0 });
  sim.join(1);
  sim.msg(1, { a: 'team', sport: 'baseball', team: 'A' });
  assert.equal(sim.roles.baseball.get(1), 'First Base');
  assert.ok(Math.hypot(people.get(1)!.x - BASES[0].x, people.get(1)!.y - BASES[0].y) < 0.01,
    'the player starts at their assigned fielding position');
  sim.msg(1, { a: 'role', sport: 'baseball', role: 'Batter' });
  assert.ok(Math.hypot(people.get(1)!.x - BATTER_BOX.x, people.get(1)!.y - BATTER_BOX.y) < 0.01,
    'choosing Batter moves the player to home plate');
});

test('sports bots move at a human-readable pace instead of teleporting', () => {
  const t = mk();
  t.add(1, FOOT_MID.x - 10, FOOT_MID.y, 0);
  t.add(2, FOOT_MID.x + 10, FOOT_MID.y, Math.PI);
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  t.sim.msg(1, { a: 'botFill', sport: 'football', enabled: true });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  const readBots = () => {
    t.sim.snapshot(1);
    const snapshots = t.out.filter((v) => v.m.type === 'pk');
    const snap = snapshots[snapshots.length - 1]?.m;
    return (snap?.bots ?? []) as Array<[number, string, number, number, number]>;
  };
  const before = new Map(readBots().filter((b) => b[0] < -1).map((b) => [b[0], [b[2], b[3]]]));
  t.step(0.1);
  for (const bot of readBots().filter((b) => b[0] < -1)) {
    const old = before.get(bot[0]);
    if (!old) continue;
    assert.ok(Math.hypot(bot[2] - old[0], bot[3] - old[1]) < 0.4,
      `${bot[1]} should move gradually over 0.1 seconds`);
  }
});
