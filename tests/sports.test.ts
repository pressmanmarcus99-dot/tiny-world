import test from 'node:test';
import assert from 'node:assert/strict';
import { BATS, SHOES, itemsFor, shoeJump, shoeSpeed, shoeSpeedOn, sportsShoes } from '../src/watch/wardrobe';
import { surfaceAt, COURT, FOOT_MID, DIA } from '../src/watch/parkGames';
import { BUILDINGS } from '../src/watch/city';
import { motorPanel, motorAction } from '../src/watch/motorPanels';
import { Wallet } from '../src/watch/save';

test('cleats are fast only on fields, basketball shoes only on the court, and cleats beat every other shoe on a field', () => {
  const fastest = Math.max(...SHOES.filter((s) => !s.sport).map((s) => s.speed ?? 1));
  assert.ok(shoeSpeedOn('cleats', 'field') > fastest, 'even the cheap cleats beat winged sandals on a field');
  assert.ok(shoeSpeedOn('procleats', 'field') > shoeSpeedOn('cleats', 'field'));
  assert.ok(shoeSpeedOn('cleats', 'other') < 1 && shoeSpeedOn('cleats', 'court') < 1, 'slow anywhere else');
  assert.ok(shoeSpeedOn('court', 'court') > 1.2 && shoeSpeedOn('court', 'field') <= 1);
  assert.ok(shoeJump('court') > 1.2 && shoeJump('hoops') > shoeJump('court') && shoeJump('trainers') === 1);
  assert.equal(shoeSpeed('trainers'), 1);
  assert.deepEqual(sportsShoes().map((s) => s.id).sort(), ['cleats', 'court', 'hoops', 'procleats']);
  assert.ok(!itemsFor('shoes').some((s) => s.sport), 'the clothes store does not sell them');
});

test('the park surfaces: court, football field, baseball grounds', () => {
  assert.equal(surfaceAt((COURT.x0 + COURT.x1) / 2, (COURT.y0 + COURT.y1) / 2), 'court');
  assert.equal(surfaceAt(-40, FOOT_MID.y), 'field');
  assert.equal(surfaceAt(DIA.hx, DIA.hy + 10), 'field');
  assert.equal(surfaceAt(0, 0) === 'court', false);
});

test('there is a sports store in town and it sells bats, cleats and basketball shoes', () => {
  const b = BUILDINGS.find((x) => x.id === 'sportsstore');
  assert.ok(b && b.kind === 'motor' && b.arch === 'sports');
  const w = new Wallet();
  w.data.money = 2000;
  const ctx = { w, you: 1, now: 0, near: () => false, spot: () => null, trade: false } as never;
  const panel = motorPanel('sports', 'Home Run Sports', ctx);
  const ids = panel.buttons.map((x) => x.id);
  assert.ok(ids.includes('bat:1') && ids.includes('shoe:cleats') && ids.includes('shoe:court'));
  assert.equal(motorAction('sports', 'bat:1', ctx).toast, `You bought the ${BATS[1].name}.`);
  assert.equal(w.data.bat, 1);
  const m = w.money;
  motorAction('sports', 'shoe:cleats', ctx);
  assert.equal(w.look(1).shoes, 'cleats');
  assert.ok(m - w.money === 130);
  w.data.money = 5;
  assert.equal(motorAction('sports', 'shoe:hoops', ctx).toast, 'You cannot afford that.');
  assert.equal(w.look(1).shoes, 'cleats');
});
