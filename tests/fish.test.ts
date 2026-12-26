import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, Fishing, rollFish, sellValue, eatValue, keepable, options, speciesOf, fishMesh, lengthOf, MAX_BAG, RODS, BAITS } from '../src/watch/fish';
import { Wallet } from '../src/watch/save';
import { motorPanel, motorAction } from '../src/watch/motorPanels';

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const mem = () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} }) as unknown as Storage;

test('every species is complete and distinct', () => {
  assert.ok(SPECIES.length >= 15);
  assert.equal(new Set(SPECIES.map((s) => s.id)).size, SPECIES.length);
  assert.equal(new Set(SPECIES.map((s) => s.name)).size, SPECIES.length);
  for (const r of [1, 2, 3, 4, 5]) assert.ok(SPECIES.some((s) => s.rarity === r), `rarity ${r} exists`);
  for (const s of SPECIES) {
    assert.ok(s.kg[0] > 0 && s.kg[1] > s.kg[0]);
    assert.ok(fishMesh(s).indices.length > 100, `${s.name} has a mesh`);
  }
  // no two species look the same: body, belly and fin colours together are unique
  assert.equal(new Set(SPECIES.map((s) => `${s.body}-${s.belly}-${s.fin}-${s.shape}`)).size, SPECIES.length);
});

test('fish are sold, eaten, kept or released by the rules', () => {
  const sprat = { id: 'f1', sp: 'sprat', kg: 0.05, cm: lengthOf(speciesOf('sprat')!, 0.05) };
  assert.equal(sellValue(sprat), 0, 'too small to sell');
  assert.deepEqual(options(sprat), ['keep', 'release']);
  const perch = { id: 'f2', sp: 'perch', kg: 1, cm: 30 };
  assert.ok(sellValue(perch) > 0 && eatValue(perch));
  assert.deepEqual(options(perch), ['sell', 'eat', 'keep', 'release']);
  const smallPerch = { id: 'f3', sp: 'perch', kg: 0.3, cm: 20 };
  assert.equal(eatValue(smallPerch), null, 'too small to cook');
  assert.ok(sellValue(smallPerch) > 0);
  const puffer = { id: 'f4', sp: 'puffer', kg: 1, cm: 24 };
  assert.equal(eatValue(puffer), null, 'not for eating');
  const shark = { id: 'f5', sp: 'shark', kg: 40, cm: 200 };
  assert.equal(keepable(shark), false);
  assert.deepEqual(options(shark), ['sell', 'release']);
  const dragon = { id: 'f6', sp: 'dragon', kg: 5, cm: 80 };
  assert.ok(sellValue(dragon) >= 2000, 'a dragonfish is a fortune');
});

test('better rods and bait find rarer fish', () => {
  const count = (rod: number, bait: number) => {
    const r = rng(7);
    let rare = 0;
    for (let i = 0; i < 4000; i++) if ((speciesOf(rollFish(r, rod, bait, 'f1').sp)?.rarity ?? 1) >= 4) rare++;
    return rare;
  };
  const base = count(1, 0);
  assert.ok(count(3, 3) > base * 2, `master rod + lure ${count(3, 3)} vs ${base}`);
  const r = rng(3);
  for (let i = 0; i < 500; i++) assert.ok((speciesOf(rollFish(r, 0, 0, 'f1').sp)?.rarity ?? 1) < 4, 'a hand line never lands the big ones');
});

/** A player who always keeps the marker on the fish. */
function play(game: Fishing, skill: number, limit = 120): void {
  game.cast();
  let t = 0;
  while (game.phase !== 'caught' && game.phase !== 'lost' && t < limit) {
    if (game.phase === 'bite') game.hook();
    const want = game.phase === 'reel' && game.cursor < game.zone + (skill ? 0 : -0.5);
    game.update(1 / 30, skill ? want || game.cursor < game.zone - 0.02 : false);
    t += 1 / 30;
  }
}

test('the reeling game can be won and lost', () => {
  let won = 0;
  for (let s = 0; s < 40; s++) {
    const g = new Fishing(rng(s + 1), 2, 1, () => 'f1');
    play(g, 1);
    if (g.phase === 'caught') won++;
  }
  assert.ok(won >= 20, `a steady hand lands most fish (${won}/40)`);
  let lost = 0;
  for (let s = 0; s < 40; s++) {
    const g = new Fishing(rng(s + 1), 2, 1, () => 'f1');
    play(g, 0);
    if (g.phase === 'lost') lost++;
  }
  assert.equal(lost, 40, 'doing nothing loses every fish');
  const slow = new Fishing(rng(9), 1, 0, () => 'f1');
  slow.cast();
  for (let i = 0; i < 600; i++) slow.update(0.05, false); // never hooks it
  assert.equal(slow.phase, 'lost');
  assert.match(slow.reason, /too slow/);
});

test('the bag, the shop, eating and the aquarium', () => {
  const w = new Wallet(mem());
  w.data.money = 100000;
  const mk = (sp: string, kg: number) => ({ id: w.newFishId(), sp, kg, cm: lengthOf(speciesOf(sp)!, kg) });
  const a = mk('bass', 2), b = mk('perch', 0.1), c = mk('koi', 2);
  for (const f of [a, b, c]) assert.ok(w.addFish(f));
  for (let i = 0; i < MAX_BAG; i++) w.addFish(mk('perch', 1));
  assert.equal(w.fishBag.length, MAX_BAG, 'the bag holds ten');
  assert.equal(w.addFish(mk('perch', 1)), false);
  // the shop
  const ctx = { w, now: 0, near: () => false, spot: () => null, trade: false } as never;
  const before = w.money;
  assert.ok(motorPanel('tackle', 'Tackle', ctx).buttons.some((x) => x.id === 'sellall'));
  const res = motorAction('tackle', 'fsell:' + a.id, ctx);
  assert.match(res.toast, /Sold/);
  assert.equal(w.money, before + sellValue(a));
  assert.match(motorAction('tackle', 'fsell:' + b.id, ctx).toast, /cannot take/);
  // eating
  const hungry = w.data.hunger;
  w.data.hunger = 20;
  const perch = w.fishBag.find((f) => f.sp === 'perch' && f.kg === 1)!;
  assert.ok(w.eatFish(perch.id));
  assert.ok(w.data.hunger > 20 + 10);
  assert.equal(w.eatFish(b.id), null, 'too small to eat');
  w.data.hunger = hungry;
  // aquarium
  assert.ok(w.tankFish(c.id, 8));
  assert.equal(w.here.tank?.length, 1);
  assert.equal(w.fishBag.some((f) => f.id === c.id), false);
  assert.ok(w.releaseFish(b.id));
  assert.equal(w.untankFish(c.id), true);
  // buying tackle
  const m0 = w.money;
  assert.ok(w.buyRod(1));
  assert.equal(w.money, m0 - RODS[1].price);
  assert.equal(w.buyRod(1), false, 'cannot buy the same level twice');
  assert.ok(w.buyBait(2, 5));
  assert.equal(w.useBait(), BAITS[2].grade, 'the best bait is used first');
  assert.equal(w.data.bait[2], 4);
  assert.ok(w.logCatch(a));
  assert.equal(w.logCatch(a), false);
});

test('fish, tackle, the logbook and the tank survive a save', () => {
  let saved = '';
  const store = { getItem: () => saved || null, setItem: (_: string, v: string) => void (saved = v), removeItem: () => {} } as unknown as Storage;
  const w = new Wallet(store);
  w.data.money = 50000;
  const f = { id: w.newFishId(), sp: 'koi', kg: 2.5, cm: 55 };
  w.addFish(f);
  w.tankFish(f.id, 8);
  w.addFish({ id: w.newFishId(), sp: 'bass', kg: 1.2, cm: 38 });
  w.buyRod(2);
  w.buyBait(1, 5);
  w.logCatch(f);
  const again = new Wallet(store);
  assert.equal(again.data.rod, 2);
  assert.equal(again.data.bait[1], 5);
  assert.equal(again.fishBag.length, 1);
  assert.equal(again.here.tank?.[0].sp, 'koi');
  assert.equal(again.data.dex.koi, 2.5);
  assert.ok(again.newFishId() !== f.id);
});
