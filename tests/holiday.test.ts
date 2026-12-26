import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAL_START, DAYS_PER_YEAR, dateAt } from '../src/watch/calendar';
import { DAY_MS } from '../src/watch/gameClock';
import { applyHolidayPrices, normalPrice } from '../src/watch/holidayShop';
import { ARCHES } from '../src/watch/places';
import { FOODS, FURNITURE } from '../src/watch/catalog';
import { TOPS } from '../src/watch/wardrobe';
import { MENUS } from '../src/watch/scape';

const at = (n: number): number => CAL_START + n * DAY_MS + 12 * 60_000;
const dayOf = (id: string): number => { for (let k = 0; k < DAYS_PER_YEAR; k++) if (dateAt(at(k)).holiday?.id === id) return k; throw new Error(id); };
const plain = (() => { for (let k = 0; k < DAYS_PER_YEAR; k++) { const d = dateAt(at(k)); if (!d.holiday && !d.coming) return k; } return 0; })();

test('Winter Holidays marks everything down 25%, and the prices come back the next ordinary day', () => {
  applyHolidayPrices(at(plain));
  const normal = new Map<object, number>();
  const all = [...Object.values(ARCHES).flatMap((a) => a.offers), ...FOODS, ...Object.values(MENUS).flatMap((m) => m.items), ...FURNITURE, ...TOPS];
  for (const it of all) normal.set(it, it.price);
  const r = applyHolidayPrices(at(dayOf('winter')));
  assert.equal(r.changed, true);
  let cut = 0;
  for (const it of all) {
    const b = normal.get(it)!;
    if (b === 0) { assert.equal(it.price, 0); continue; }
    assert.ok(it.price < b || b <= 2, `${(it as { id?: string }).id} ${b} -> ${it.price}`);
    assert.ok(it.price >= b * 0.74 - 0.51, 'no more than about a quarter off');
    assert.equal(normalPrice(it, it.price), b);
    cut++;
  }
  assert.ok(cut > 100);
  assert.equal(applyHolidayPrices(at(dayOf('winter'))).changed, false); // nothing to redo within the same day
  applyHolidayPrices(at(plain));
  for (const it of all) assert.equal(it.price, normal.get(it), 'restored');
});
test('a themed holiday only touches its own goods; free items stay free', () => {
  applyHolidayPrices(at(plain));
  const burger = Object.values(ARCHES).flatMap((a) => a.offers).find((o) => /burger/i.test(o.id + o.name))!;
  const b = burger.price;
  applyHolidayPrices(at(dayOf('valentine')));
  assert.equal(burger.price, b, 'a burger is not a valentine good');
  applyHolidayPrices(at(dayOf('summerfest')));
  assert.ok(burger.price < b, 'but it is on sale at Summer Fest');
  applyHolidayPrices(at(plain));
  assert.equal(burger.price, b);
  assert.ok(TOPS.find((t) => t.id === 'tee')!.price === 0);
});
