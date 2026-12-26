// The in-game calendar. The game day is 24 real minutes (see gameClock.ts); on top of it: a week of 7 days, 12 months of 14 days (two
// weeks each), a year of 168 days (about 2.8 real days), four seasons of three months. Everything depends only on the wall clock, so every
// player, the server's shops and the phone all agree on the date. Year 1, December 1st began at CAL_START.
import { DAY_MS, dayAt } from './gameClock';

export const DAYS_PER_MONTH = 14;
export const MONTHS = 12;
export const DAYS_PER_YEAR = DAYS_PER_MONTH * MONTHS;
/** When Year 1, December 1st began (wall clock). */
export const CAL_START = Math.ceil(Date.UTC(2026, 11, 26, 16, 0, 0) / DAY_MS) * DAY_MS; // on a game midnight, so the date turns over at 12 am on the phone's clock
const START_OFFSET = 11 * DAYS_PER_MONTH; // the calendar began in December

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));
export const WEEKDAYS = ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday']; // dayAt 0 was a Thursday (kept so the phone's weekday does not jump)
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASON_NAME: Record<Season, string> = { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' };
export const SEASON_ICON: Record<Season, string> = { spring: '🌸', summer: '☀️', autumn: '🍂', winter: '❄️' };

export interface Holiday {
  id: string;
  name: string;
  month: number; // 0..11
  day: number; // 1..14
  icon: string;
  /** What the shops do on the day (a fraction off the whole shop) and what sells. */
  off: number;
  blurb: string;
  /** Which shop goods are on offer (shop menu ids start with these words, or 'all'). */
  sale: string[];
  /** Days before the holiday on which the festive mood starts (decorations, banner). */
  lead: number;
}
const H = (id: string, name: string, month: number, day: number, icon: string, off: number, blurb: string, sale: string[], lead = 0): Holiday => ({ id, name, month, day, icon, off, blurb, sale, lead });
export const HOLIDAYS: Holiday[] = [
  H('newyear', "New Year's Day", 0, 1, '🎆', 0.15, 'Fresh start sale: 15% off in every shop.', ['all']),
  H('valentine', "Valentine's Day", 1, 7, '💝', 0.2, 'Flowers, chocolate and gifts are 20% off. Send someone a present!', ['flower', 'rose', 'choc', 'candy', 'card', 'gift', 'perfume', 'jewel', 'watch', 'bear'], 2),
  H('spring', 'Spring Festival', 3, 7, '🌷', 0.15, 'Garden and picnic goods 15% off.', ['plant', 'flower', 'seed', 'garden', 'picnic', 'kite', 'ball'], 1),
  H('midsummer', 'Midsummer', 5, 7, '🌞', 0.2, 'Beach and cold-drink day: 20% off.', ['drink', 'ice', 'shake', 'soda', 'beach', 'sun', 'swim', 'fan'], 1),
  H('summerfest', 'Summer Fest', 6, 4, '🎇', 0.2, 'Fireworks night. Food stalls and drinks 20% off.', ['burger', 'dog', 'wings', 'fries', 'drink', 'soda', 'shake', 'ice'], 1),
  H('harvest', 'Harvest Day', 8, 7, '🌾', 0.15, 'Fresh food 15% off.', ['apple', 'bread', 'pie', 'soup', 'veg', 'fruit', 'cheese', 'pumpkin'], 1),
  H('halloween', 'Halloween', 9, 14, '🎃', 0.25, 'Costumes and sweets 25% off.', ['candy', 'choc', 'pumpkin', 'cost', 'mask', 'hat', 'pie'], 3),
  H('thanks', 'Thanksgiving', 10, 10, '🦃', 0.2, 'Feast day: restaurants and groceries 20% off.', ['turkey', 'pie', 'bread', 'veg', 'soup', 'main', 'dessert', 'fruit'], 2),
  H('winter', 'Winter Holidays', 11, 10, '🎄', 0.25, 'The big sale: 25% off gifts and clothes. Give presents!', ['all'], 5),
  H('nye', "New Year's Eve", 11, 14, '🥂', 0.1, 'Party night. 10% off food and drink.', ['drink', 'soda', 'shake', 'pie', 'dessert', 'starter'], 1),
];

export interface GameDate {
  /** Days since the calendar began (0 = Year 1, December 1st). */
  n: number;
  year: number;
  month: number;
  day: number; // 1..14
  weekday: string;
  season: Season;
  monthName: string;
  hour: number;
  /** 0..1 through the season. */
  seasonT: number;
  holiday: Holiday | null;
  /** A holiday that starts soon (within its `lead` days), if there is no holiday today. */
  coming: { holiday: Holiday; inDays: number } | null;
}

export const seasonOfMonth = (m: number): Season => (m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter');

/** The calendar day number (can be negative before the calendar began) for a wall-clock time. */
export const calDay = (nowMs: number): number => Math.floor((nowMs - CAL_START) / DAY_MS) + 0;

export function dateAt(nowMs: number): GameDate {
  const n = calDay(nowMs);
  const abs = n + START_OFFSET;
  const year = Math.floor(abs / DAYS_PER_YEAR) + 1;
  const doy = ((abs % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  const month = Math.floor(doy / DAYS_PER_MONTH);
  const day = (doy % DAYS_PER_MONTH) + 1;
  const season = seasonOfMonth(month);
  const first = Math.floor(month / 3) * 3;
  const seasonDay = doy - first * DAYS_PER_MONTH;
  const hour = (((nowMs % DAY_MS) + DAY_MS) % DAY_MS) / 60_000;
  const holiday = HOLIDAYS.find((h) => h.month === month && h.day === day) ?? null;
  let coming: GameDate['coming'] = null;
  if (!holiday) {
    for (const h of HOLIDAYS) {
      let d = h.month * DAYS_PER_MONTH + h.day - 1 - doy;
      if (d < 0) d += DAYS_PER_YEAR;
      if (d > 0 && d <= h.lead && (!coming || d < coming.inDays)) coming = { holiday: h, inDays: d };
    }
  }
  return { n, year, month, day, weekday: WEEKDAYS[((dayAt(nowMs) % 7) + 7) % 7], season, monthName: MONTH_NAMES[month], hour, seasonT: seasonDay / (3 * DAYS_PER_MONTH), holiday, coming };
}

export const dateText = (d: GameDate): string => `${d.monthName} ${d.day}, Year ${d.year}`;
export const shortDate = (d: GameDate): string => `${MONTH_SHORT[d.month]} ${d.day}`;

/** The next few holidays from a date (today included). */
export function upcoming(nowMs: number, count = 4): Array<{ holiday: Holiday; inDays: number }> {
  const d = dateAt(nowMs);
  const doy = d.month * DAYS_PER_MONTH + d.day - 1;
  return HOLIDAYS.map((h) => {
    let k = h.month * DAYS_PER_MONTH + h.day - 1 - doy;
    if (k < 0) k += DAYS_PER_YEAR;
    return { holiday: h, inDays: k };
  })
    .sort((a, b) => a.inDays - b.inDays)
    .slice(0, count);
}

/** Real minutes until the next game midnight, handy for "the sale ends in ...". */
export const msToTomorrow = (nowMs: number): number => DAY_MS - (((nowMs % DAY_MS) + DAY_MS) % DAY_MS);

/** Today's holiday discount for a shop item id ("burger", "flower:rose" ...): 0 when none. */
export function holidayOff(nowMs: number, itemId: string): number {
  const h = dateAt(nowMs).holiday;
  if (!h) return 0;
  if (h.sale.includes('all')) return h.off;
  const id = itemId.toLowerCase();
  return h.sale.some((w) => id.includes(w)) ? h.off : 0;
}
