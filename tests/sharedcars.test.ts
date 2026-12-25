import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/server/social';
import { SONGS, melodyOf, songOf, nextSong, scaleNote } from '../src/audio/carRadio';
import { seatsOf, modelOf } from '../src/watch/cars';

type Out = { id: number; m: Record<string, any> };
const setup = () => {
  const out: Out[] = [];
  const s = new Social((id, m) => out.push({ id, m: m as Record<string, any> }));
  for (const [id, n] of [[1, 'A'], [2, 'B'], [3, 'C'], [4, 'D'], [5, 'E']] as const) {
    s.connect(id, n);
    s.hello(id, n, `cid-${n}aaaaaa`);
    s.setPlace(id, 'town');
    s.setPos(id, { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand' });
  }
  const last = (id: number, type: string) => [...out].reverse().find((o) => o.id === id && o.m.type === type)?.m;
  return { s, out, last };
};
const car = (i: string, o: number) => ({ i, cv: 'meridian:255', x: 10, y: 5, yaw: 1, o });

test('parked cars are shared with the others in town, and cleared when the owner leaves', () => {
  const { s, last } = setup();
  s.setCars(1, [car('c1', 1), { i: 'bad id!', cv: 'meridian:1', x: 0, y: 0, yaw: 0, o: 1 }, { i: 'c2', cv: 'nope', x: 0, y: 0, yaw: 0, o: 1 }]);
  assert.equal(last(2, 'parked')?.cars.length, 1, 'only the valid car goes out');
  assert.equal(last(2, 'parked')?.id, 1);
  s.setPlace(1, 'home:x');
  assert.deepEqual(last(2, 'parked')?.cars, []);
});

test('a late arrival is told about cars that are already parked', () => {
  const { s, last } = setup();
  s.setPlace(5, 'elsewhere');
  s.setCars(1, [car('c1', 0)]);
  s.setPlace(5, 'town');
  assert.equal(last(5, 'parked')?.cars[0].i, 'c1');
});

test('you can only ride in an unlocked car, and only while there is a free seat', () => {
  const { s, last } = setup();
  s.setCars(1, [car('c1', 0)]);
  s.ride(2, 1, 'c1');
  assert.match(last(2, 'rideErr')?.error, /locked/);
  s.setCars(1, [car('c1', 1)]);
  s.ride(2, 1, 'c1');
  assert.equal(last(2, 'rideOk')?.owner, 1);
  s.ride(3, 1, 'c1');
  s.ride(4, 1, 'c1');
  assert.ok(last(3, 'rideOk') && last(4, 'rideOk'), 'a four-seater takes three passengers');
  s.ride(5, 1, 'c1');
  assert.match(last(5, 'rideErr')?.error, /seat/);
  assert.equal(seatsOf(modelOf('meridian')), 4);
});

test('riders show up in the crowd, and leave when they ask', () => {
  const { s, out, last } = setup();
  s.setCars(1, [car('c1', 1)]);
  s.ride(2, 1, 'c1');
  s.tick(0.2);
  const people = [...out].reverse().find((o) => o.id === 3 && o.m.type === 'crowd')!.m.people as Array<Record<string, any>>;
  const b = people.find((p) => p.id === 2)!;
  assert.equal(b.rd, 1);
  assert.equal(b.rc, 'c1');
  s.rideLeave(2);
  assert.equal(last(2, 'rideEnd')?.reason, 'left');
});

test('a driven car can be boarded and its lock is read from the owner position', () => {
  const { s, last } = setup();
  s.setPos(1, { x: 3, y: 3, z: 0, yaw: 0, pose: 'stand', cv: 'meridian:255', ci: 'c1', op: 1 });
  s.ride(2, 1, 'c1');
  assert.ok(last(2, 'rideOk'));
  s.setPos(1, { x: 3, y: 3, z: 0, yaw: 0, pose: 'stand', cv: 'meridian:255', ci: 'c1', op: 0 });
  s.ride(3, 1, 'c1');
  assert.match(last(3, 'rideErr')?.error, /locked/);
});

test('the ride ends when the car is gone for good, but survives the short gap when the owner gets out', () => {
  const { s, last } = setup();
  s.setPos(1, { x: 3, y: 3, z: 0, yaw: 0, pose: 'stand', cv: 'meridian:255', ci: 'c1', op: 1 });
  s.ride(2, 1, 'c1');
  s.setPos(1, { x: 3, y: 3, z: 0, yaw: 0, pose: 'stand' }); // out of the car, not yet republished
  s.tick(0.5);
  assert.equal(last(2, 'rideEnd'), undefined);
  s.setCars(1, [car('c1', 1)]);
  s.tick(3);
  assert.equal(last(2, 'rideEnd'), undefined, 'now parked: still sitting in it');
  s.setCars(1, []);
  s.tick(3);
  assert.equal(last(2, 'rideEnd')?.reason, 'gone');
});

test('the songs are original, distinct and always the same', () => {
  assert.equal(new Set(SONGS.map((s) => s.id)).size, SONGS.length);
  assert.equal(new Set(SONGS.map((s) => s.name)).size, SONGS.length);
  assert.ok(SONGS.length >= 6);
  for (const s of SONGS) {
    const m = melodyOf(s);
    assert.equal(m.length, s.prog.length * 16);
    assert.deepEqual(m, melodyOf(s));
    assert.ok(m.filter((x) => x !== null).length >= 8, `${s.name} has a tune`);
    assert.ok(songOf(s.id));
  }
  assert.notDeepEqual(melodyOf(SONGS[0]), melodyOf(SONGS[1]));
  assert.equal(nextSong(0), 1);
  assert.equal(nextSong(SONGS.length), 0);
  assert.equal(scaleNote(SONGS[1], 7), 12);
});
