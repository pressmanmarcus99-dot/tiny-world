// Holiday store deals: on a holiday (calendar.ts) the shops mark their goods down. The prices live in a few static catalogues (shop and
// restaurant menus, takeout, the city shops, clothes, furniture); this keeps each item's normal price and sets today's price on it, so every
// place that reads `price` (carts, bills, delivery, the phone store) is automatically right. Client side: no server prices exist.
import { ARCHES } from './places';
import { FOODS, FURNITURE } from './catalog';
import { MENUS } from './scape';
import { BOTTOMS, GLASSES, HATS, SHOES, TOPS } from './wardrobe';
import { dateAt, holidayOff } from './calendar';

const base = new WeakMap<object, number>();
let lastKey = '\0';

interface Priced {
  id?: string;
  kind?: string;
  name?: string;
  course?: string;
  price: number;
}
function reprice(items: Iterable<Priced>, nowMs: number, cents: boolean): number {
  let n = 0;
  for (const it of items) {
    if (!base.has(it)) base.set(it, it.price);
    const b = base.get(it)!;
    if (b <= 0) continue;
    const off = holidayOff(nowMs, `${it.id ?? it.kind ?? ''} ${it.name ?? ''} ${it.course ?? ''}`);
    const p = off ? (cents ? Math.round(b * (1 - off) * 100) / 100 : Math.max(1, Math.round(b * (1 - off)))) : b;
    if (p !== it.price) (it.price = p), n++;
  }
  return n;
}

/** The ordinary price of an item (what it costs when nothing is on sale). */
export const normalPrice = (it: object, current: number): number => base.get(it) ?? current;

/** Set today's prices. Returns the holiday that just started (or ended: null) when the day's offers changed, else undefined. */
export function applyHolidayPrices(nowMs: number): { changed: boolean; holiday: ReturnType<typeof dateAt>['holiday'] } {
  const h = dateAt(nowMs).holiday;
  const key = h?.id ?? '';
  if (key === lastKey) return { changed: false, holiday: h };
  lastKey = key;
  for (const a of Object.values(ARCHES)) reprice(a.offers, nowMs, true);
  reprice(FOODS, nowMs, true);
  for (const m of Object.values(MENUS)) reprice(m.items, nowMs, true);
  for (const l of [TOPS, BOTTOMS, HATS, GLASSES, SHOES]) reprice(l, nowMs, false);
  reprice(FURNITURE as unknown as Priced[], nowMs, false);
  return { changed: true, holiday: h };
}
