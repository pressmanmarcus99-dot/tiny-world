import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAL_START, DAYS_PER_MONTH, DAYS_PER_YEAR, HOLIDAYS, dateAt, holidayOff, seasonOfMonth, upcoming } from '../src/watch/calendar';
import { DAY_MS } from '../src/watch/gameClock';

const at = (n: number, hour = 12): number => CAL_START + n * DAY_MS + hour * 60_000;
test('the calendar starts on December 1st of year 1 at a game midnight', () => {
  const d = dateAt(CAL_START);
  assert.deepEqual([d.year, d.month, d.day, d.season], [1, 11, 1, 'winter']);
  assert.equal(Math.round(d.hour), 0);
  assert.equal(dateAt(CAL_START - 1).day, 14); // the day before is November 14th
  assert.equal(dateAt(CAL_START - 1).month, 10);
});
test('months have 14 days, a year 168, and the date turns over at midnight', () => {
  assert.equal(dateAt(at(14)).month, 0);
  assert.equal(dateAt(at(14)).year, 2);
  assert.equal(dateAt(at(14)).day, 1);
  assert.equal(dateAt(at(0, 23.9)).day, 1);
  assert.equal(dateAt(at(1, 0.1)).day, 2);
  assert.equal(dateAt(at(DAYS_PER_YEAR)).year, 2);
  assert.equal(dateAt(at(DAYS_PER_YEAR)).month, 11);
  assert.equal(DAYS_PER_MONTH * 12, DAYS_PER_YEAR);
});
test('seasons follow the months', () => {
  assert.deepEqual([0, 1, 2, 4, 5, 7, 8, 10, 11].map(seasonOfMonth), ['winter', 'winter', 'spring', 'spring', 'summer', 'summer', 'autumn', 'autumn', 'winter']);
  const seen = new Set<string>();
  for (let n = 0; n < DAYS_PER_YEAR; n++) seen.add(dateAt(at(n)).season);
  assert.equal(seen.size, 4);
});
test('the weekday cycles every 7 days and stays put across months', () => {
  const w = (n: number) => dateAt(at(n)).weekday;
  assert.equal(w(0), w(7));
  assert.equal(w(1), w(1 + 14));
  assert.notEqual(w(0), w(1));
});
test('every holiday is on a real day, once a year, and has a sale', () => {
  for (const h of HOLIDAYS) {
    assert.ok(h.day >= 1 && h.day <= 14 && h.month >= 0 && h.month <= 11, h.id);
    let n = 0;
    for (let k = 0; k < DAYS_PER_YEAR; k++) if (dateAt(at(k)).holiday?.id === h.id) n++;
    assert.equal(n, 1, h.id);
    assert.ok(h.off > 0 && h.off <= 0.3 && h.sale.length > 0);
  }
});
test('holiday offers: all-shop sale, matching goods only, and none on an ordinary day', () => {
  const day = (id: string): number => { for (let k = 0; k < DAYS_PER_YEAR; k++) if (dateAt(at(k)).holiday?.id === id) return at(k); throw new Error(id); };
  assert.equal(holidayOff(day('winter'), 'anything'), 0.25);
  assert.equal(holidayOff(day('valentine'), 'rose'), 0.2);
  assert.equal(holidayOff(day('valentine'), 'hammer'), 0);
  let plain = 0;
  for (let k = 0; k < DAYS_PER_YEAR; k++) if (!dateAt(at(k)).holiday) { assert.equal(holidayOff(at(k), 'rose'), 0); plain++; }
  assert.ok(plain > 150);
});
test('"coming up" counts down to a holiday and upcoming() is sorted', () => {
  const k = (() => { for (let i = 0; i < DAYS_PER_YEAR; i++) if (dateAt(at(i)).holiday?.id === 'halloween') return i; return 0; })();
  const d = dateAt(at(k - 2));
  assert.equal(d.coming?.holiday.id, 'halloween');
  assert.equal(d.coming?.inDays, 2);
  const u = upcoming(at(k - 2), 3);
  assert.ok(u[0].inDays <= u[1].inDays && u[1].inDays <= u[2].inDays);
  assert.equal(u[0].holiday.id, 'halloween');
});
