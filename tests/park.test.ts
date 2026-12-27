import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ParkSim, type ParkPerson } from '../src/server/park';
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

test('football: teams, a snap, a pass, a tag that ends the down, a turnover on downs and a touchdown', () => {
  const t = mk();
  t.add(1, FOOT_MID.x - 1, FOOT_MID.y, 0);
  t.add(2, FOOT_MID.x + 12, FOOT_MID.y + 5, Math.PI);
  t.sim.msg(1, { a: 'start', sport: 'football' });
  assert.equal(t.sim.stage('football'), 'lobby', 'cannot start without teams');
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  assert.equal(t.sim.stage('football'), 'play');
  t.sim.fb.kickoff = false; t.sim.fb.air = false; t.sim.fb.live = true; t.sim.fb.snapper = 1; t.sim.balls.football.h = 1;
  t.go(2, FOOT_MID.x + 12, FOOT_MID.y + 5);
  t.step(0.2);
  assert.equal(t.sim.balls.football.h, 1, 'the Red player snaps the ball');
  assert.ok(t.sim.fb.live);
  // a tag by the Blue player
  t.go(2, FOOT_MID.x - 1.5, FOOT_MID.y);
  t.sim.msg(2, { a: 'act', mode: 'footballAction' });
  t.step(0.2);
  assert.equal(t.sim.fb.down, 2, 'tagged: second down');
  assert.equal(t.sim.balls.football.h, 0);
  assert.ok(Math.abs(t.sim.balls.football.x - (FOOT_MID.x - 1)) < 1.6, 'the ball is spotted where he was tagged');
  // Blue cannot pick the ball up
  t.go(2, t.sim.balls.football.x + 0.3, t.sim.balls.football.y);
  t.step(0.2);
  assert.notEqual(t.sim.balls.football.h, 2);
  t.go(2, FOOT_MID.x + 20, FOOT_MID.y + 8);
  // a touchdown: run into the far end zone
  t.step(1.6);
  t.go(1, t.sim.balls.football.x, t.sim.balls.football.y);
  t.step(0.2);
  assert.equal(t.sim.balls.football.h, 1);
  t.go(1, FOOT.goalRed + 0.5, FOOT_MID.y);
  t.step(0.2);
  assert.equal(t.sim.fb.a, 6, `touchdown (${t.say().join(' | ')})`);
  assert.equal(t.sim.fb.poss, 'A', 'the scoring team gets its conversion try');
  assert.equal(t.sim.fb.try, true);
  assert.equal(t.sim.fb.down, 1);
});

test('football: an incomplete pass costs a down, an interception changes possession', () => {
  const t = mk();
  t.add(1, -39, 7, 0);
  t.add(2, -30, 7, Math.PI);
  t.add(3, -39.0, 18, Math.PI);
  t.sim.msg(1, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(2, { a: 'team', sport: 'football', team: 'B' });
  t.sim.msg(3, { a: 'team', sport: 'football', team: 'A' });
  t.sim.msg(1, { a: 'start', sport: 'football' });
  t.sim.fb.kickoff = false; t.sim.fb.air = false; t.sim.fb.live = true; t.sim.balls.football.h = 1;
  t.step(0.2);
  assert.equal(t.sim.balls.football.h, 1);
  // thrown where nobody is: incomplete
  t.sim.msg(1, { a: 'act', power: 0.5, tx: -39, ty: -4 });
  t.step(3);
  assert.equal(t.sim.fb.down, 2, 'incomplete pass');
  assert.ok(t.say().some((s) => /Incomplete/.test(s)));
  t.go(1, t.sim.balls.football.x, t.sim.balls.football.y);
  t.step(0.2);
  assert.equal(t.sim.balls.football.h, 1);
  // thrown to the Blue defender: intercepted
  t.go(2, -30, 7);
  t.sim.msg(1, { a: 'act', power: 0.5, tx: -30, ty: 7 });
  t.step(2);
  assert.equal(t.sim.balls.football.h, 2);
  assert.equal(t.sim.fb.poss, 'B');
  assert.ok(t.say().some((s) => /Intercepted/.test(s)));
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
  t.step(0.3);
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
  u.step(0.3);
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
  sim.msg(1, { a: 'sam', choice: 'yes' });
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


test('Sam waits for an invitation and stops when asked', () => {
  const people = new Map<number, ParkPerson>();
  const sim = new ParkSim(() => {}, (id) => people.get(id) ?? null, () => .5);
  people.set(1, { id: 1, name: 'P1', x: 0, y: 0, yaw: 0 }); sim.join(1);
  for (let i=0;i<180;i++) sim.tick(1/30);
  assert.equal(sim.balls.catch.h, 0, 'Sam does not automatically start a game');
  sim.msg(1,{a:'sam',choice:'yes'});
  let last: Record<string,any> = {};
  const inspect = new ParkSim((_id,m)=>{last=m;},(id)=>people.get(id)??null,()=>.5);
  people.set(1,{id:1,name:'P1',x:0,y:0,yaw:0}); inspect.join(1); inspect.msg(1,{a:'sam',choice:'yes'}); inspect.snapshot(1);
  assert.deepEqual(last.sam,[1]);
  inspect.msg(1,{a:'sam',choice:'stop'}); inspect.snapshot(1);
  assert.deepEqual(last.sam,[]);
});


test('all three sports can start with one human and no bot fill', () => {
  for (const sport of ['football', 'baseball', 'basket'] as const) {
    const t = mk();
    t.add(1, sport === 'baseball' ? BATTER_BOX.x : sport === 'basket' ? 48 : FOOT_MID.x, sport === 'baseball' ? BATTER_BOX.y : sport === 'basket' ? 32 : FOOT_MID.y);
    t.sim.msg(1, { a: 'team', sport, team: 'A' });
    t.sim.msg(1, { a: 'start', sport });
    assert.equal(t.sim.stage(sport), 'play', `${sport} starts without an opponent or bots`);
    assert.equal(t.sim.roster[sport].size, 1);
    assert.equal(t.sim.roster[sport].has(1), true);
    assert.equal(t.sim.snapshot(1), undefined);
    if (sport === 'baseball') assert.equal(t.sim.bb.pitcher, 1, 'solo player can pitch and bat');
  }
});

test('bot fill adds computer players to both teams and can be switched off', () => {
  const t=mk(); t.add(1,FOOT_MID.x,FOOT_MID.y);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'});
  t.sim.msg(1,{a:'botFill',sport:'football',enabled:true});
  assert.ok([...t.sim.roster.football.values()].includes('B'));
  assert.equal(t.sim.roster.football.size,7);
  t.sim.msg(1,{a:'botFill',sport:'football',enabled:false});
  assert.equal(t.sim.roster.football.size,1);
});

test('football: coin toss is announced, a field goal scores three, and a punt changes possession', () => {
  const t=mk(); t.add(1,-25,7,0); t.add(2,-30,10,Math.PI);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'}); t.sim.msg(2,{a:'team',sport:'football',team:'B'}); t.sim.msg(1,{a:'start',sport:'football'});
  assert.ok(t.say().some((x)=>/Coin toss/.test(x)));
  t.sim.fb.live=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.h=1;
  t.sim.msg(1,{a:'act',mode:'fieldGoal'});
  assert.equal(t.sim.fb.a,3);
  assert.equal(t.sim.fb.poss,'B'); assert.equal(t.sim.fb.kickoff,true);
  t.sim.fb.live=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.h=2; t.go(2,-35,7);
  t.sim.msg(2,{a:'act',mode:'punt'}); t.step(4);
  assert.equal(t.sim.fb.poss,'A'); assert.equal(t.sim.balls.football.x,FOOT.x0+10,'punt touchback places the ball at the 20');
});

test('football: two-point tries and safeties score correctly', () => {
  const t=mk(); t.add(1,-30,7); t.add(2,-40,7);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'}); t.sim.msg(2,{a:'team',sport:'football',team:'B'}); t.sim.msg(1,{a:'start',sport:'football'});
  t.sim.fb.try=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.fb.live=true; t.sim.balls.football.h=1; t.go(1,FOOT.goalRed+1,FOOT_MID.y); t.step(.1);
  assert.equal(t.sim.fb.a,2); assert.equal(t.sim.fb.try,false); assert.equal(t.sim.fb.poss,'B'); assert.equal(t.sim.fb.kickoff,true);
  t.sim.fb.live=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.h=2; t.go(2,FOOT.goalRed+1,FOOT_MID.y); t.step(.1);
  assert.equal(t.sim.fb.a,4,'safety points go to the opponent');
});

test('football: Z tackles the carrier, and tackling a player without the ball is pass interference', () => {
  const t=mk(); t.add(1,-39,7); t.add(2,-30,7); t.add(3,-28,9);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'}); t.sim.msg(2,{a:'team',sport:'football',team:'B'}); t.sim.msg(3,{a:'team',sport:'football',team:'A'}); t.sim.msg(1,{a:'start',sport:'football'});
  t.sim.fb.live=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.h=1; t.go(2,-39,7); t.sim.msg(2,{a:'act',mode:'footballAction'});
  assert.equal(t.sim.balls.football.h,0); assert.ok(t.say().some((x)=>/tackled/.test(x)));
  t.sim.fb.live=true; t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.h=1; t.go(2,-28,9); t.go(3,-28,9); t.sim.msg(2,{a:'act',mode:'footballAction'});
  assert.ok(t.say().some((x)=>/without the ball/.test(x)));
});


test('football: a false start and an offside are called when the ball is snapped', () => {
  const t=mk(); t.add(1,FOOT_MID.x,FOOT_MID.y); t.add(2,FOOT_MID.x+3,FOOT_MID.y); t.add(3,FOOT_MID.x+8,FOOT_MID.y);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'}); t.sim.msg(2,{a:'team',sport:'football',team:'B'}); t.sim.msg(3,{a:'team',sport:'football',team:'A'}); t.sim.msg(1,{a:'start',sport:'football'});
  t.sim.fb.kickoff=false; t.sim.fb.air=false; t.sim.balls.football.x=FOOT_MID.x; t.sim.balls.football.y=FOOT_MID.y; t.sim.balls.football.z=.16; t.sim.balls.football.vx=t.sim.balls.football.vy=t.sim.balls.football.vz=0;
  t.step(.2); assert.ok(t.say().some((x)=>/False start/.test(x)));
  t.go(3,t.sim.fb.los.x+1,t.sim.fb.los.y); t.go(2,t.sim.fb.los.x-7,t.sim.fb.los.y); t.go(1,t.sim.fb.los.x,t.sim.fb.los.y); t.step(.2);
  assert.ok(t.say().some((x)=>/Offside/.test(x)));
});

test('basketball: jump shots are accepted and defenders can jump-block a ball in flight', () => {
  const t=mk(); t.add(1,50,32,0); t.add(2,51,32,Math.PI);
  t.sim.msg(1,{a:'team',sport:'basket',team:'A'}); t.sim.msg(2,{a:'team',sport:'basket',team:'B'}); t.sim.msg(1,{a:'start',sport:'basket'});
  t.sim.balls.basket.h=1; t.sim.msg(1,{a:'act',mode:'jumpShoot',power:.58});
  assert.equal(t.sim.balls.basket.h,0);
  t.sim.balls.basket.x=51; t.sim.balls.basket.y=32; t.sim.balls.basket.z=1.2; t.sim.balls.basket.vx=0; t.sim.balls.basket.vy=0; t.sim.balls.basket.vz=0;
  t.sim.msg(2,{a:'act',mode:'jumpBlock'});
  assert.equal(t.sim.balls.basket.h,2);
  assert.ok(t.events('block').length>0);
});

test('baseball: pull and opposite-field swings send well-timed hits in different directions', () => {
  const hitDirection=(style:'pull'|'opposite')=>{
    const t=baseballGame(); const ball=t.sim.balls.baseball;
    t.sim.bb.phase='pitch'; t.sim.bb.batter=1; ball.h=0; ball.x=DIA.hx; ball.y=DIA.hy+.31; ball.z=1; ball.vx=0; ball.vy=-1; ball.vz=0;
    t.sim.msg(1,{a:'act',mode:style}); t.step(.04); return Math.atan2(ball.vy,ball.vx);
  };
  const pull=hitDirection('pull'), opposite=hitDirection('opposite');
  assert.ok(Math.abs(pull-opposite)>.5,`swing directions differ: ${pull} vs ${opposite}`);
});

test('bot fill is independently available for baseball and basketball', () => {
  for (const sport of ['baseball','basket'] as const) {
    const t=mk(); t.add(1,0,0); t.sim.msg(1,{a:'team',sport,team:'A'}); t.sim.msg(1,{a:'botFill',sport,enabled:true});
    assert.equal(t.sim.roster[sport].size,7);
    assert.ok([...t.sim.roster[sport].values()].includes('B'));
  }
});

test('bot-fill players stay registered when another sport also enables bot fill', () => {
  const t=mk(); t.add(1,0,0);
  t.sim.msg(1,{a:'team',sport:'football',team:'A'}); t.sim.msg(1,{a:'botFill',sport:'football',enabled:true});
  t.sim.msg(1,{a:'team',sport:'basket',team:'A'}); t.sim.msg(1,{a:'botFill',sport:'basket',enabled:true});
  t.sim.snapshot(1); const snap=t.out.filter((o)=>o.m.type==='pk').at(-1)?.m as Record<string,any>;
  assert.equal(t.sim.roster.football.size,6); assert.equal(t.sim.roster.basket.size,7); assert.equal(snap.bots.length,12);
});

test('football: kickoffs are kicked, fielded, or touch back to the 20-yard line', () => {
  const returned=mk(); returned.add(1,FOOT.x0+8,FOOT_MID.y,0); returned.add(2,FOOT_MID.x+5,FOOT_MID.y,Math.PI);
  returned.sim.msg(1,{a:'team',sport:'football',team:'A'}); returned.sim.msg(2,{a:'team',sport:'football',team:'B'}); returned.sim.msg(1,{a:'start',sport:'football'});
  assert.equal(returned.sim.fb.kickoff,true); returned.step(2.2);
  assert.equal(returned.sim.fb.kickoff,false); assert.equal(returned.sim.balls.football.h,1,'receiver fields the kickoff'); assert.equal(returned.sim.fb.live,true);
  const touchback=mk(); touchback.add(1,FOOT_MID.x+9,FOOT_MID.y); touchback.add(2,FOOT_MID.x+19,FOOT_MID.y);
  touchback.sim.msg(1,{a:'team',sport:'football',team:'A'}); touchback.sim.msg(2,{a:'team',sport:'football',team:'B'}); touchback.sim.msg(1,{a:'start',sport:'football'}); touchback.step(3);
  assert.equal(touchback.sim.fb.kickoff,false); assert.equal(touchback.sim.balls.football.x,FOOT.x0+10); assert.ok(touchback.say().some((x)=>/Touchback/.test(x)));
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
