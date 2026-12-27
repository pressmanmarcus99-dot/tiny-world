// The panels of the three motor businesses: the new-car dealership, the used lot and the garage and fuel station. Each is a list of
// lines and buttons; `motorAction` does what a button says. Plain data in, plain data out, so they can be tested without a browser.
import { BAITS, MAX_BAG, RODS, SPECIES, fishLine, sellValue, speciesOf } from './fish';
import { CAR_MODELS, COLORS, MAX_CARS, kindOf, askingPrice, fillCost, modelOf, newCar, repairCost, saleHours, saleReady, tradeInValue, unitPrice, usedToday, valueOf, type Car } from './cars';
import type { Wallet } from './save';
import { BATS, owns, sportsShoes, wearItem, type WearItem } from './wardrobe';
import { GLOWS, PAINTS, WHEEL_NAMES, modPrice, type ModKind } from './mods';

export interface MotorCtx {
  w: Wallet;
  /** Your avatar id (for the look you wear). */
  you: number;
  /** The game clock in ms. */
  now: number;
  /** Is this car close enough to the business to be worked on? */
  near: (c: Car) => boolean;
  /** Where a new car goes (a free spot by the door), or null. */
  spot: () => { x: number; y: number; yaw: number } | null;
  /** The dealership: trading in the car you drive against the new one. */
  trade: boolean;
  /** A free boat slip on the harbour, or null if they are all taken. */
  slip?: () => { x: number; y: number; yaw: number } | null;
  /** Which page of a multi-page panel (the mod shop) is open. */
  page?: string;
}
export interface MotorPanel {
  id: string;
  title: string;
  lines: string[];
  buttons: Array<{ id: string; label: string; cls?: 'go' | 'warn'; disabled?: boolean }>;
}
export interface MotorResult {
  toast: string;
  trade?: boolean;
  page?: string;
}
const fmt = (n: number): string => `$${Math.floor(n).toLocaleString('en-US')}`;
const nameOf = (c: Car): string => modelOf(c.model)?.name ?? c.model;
const colorName = (c: Car): string => COLORS.find((x) => x.hex === c.color)?.name ?? '';
export const describe = (c: Car): string => `${colorName(c)} ${nameOf(c)}  ·  ${Math.round(c.miles).toLocaleString('en-US')} mi  ·  condition ${Math.round(c.cond)}%`;

export function motorPanel(arch: string, title: string, ctx: MotorCtx): MotorPanel {
  const { w } = ctx;
  const cur = w.car;
  const status = `Balance ${fmt(w.money)}  ·  ${w.cars.length}/${MAX_CARS} cars${cur ? `  ·  driving ${nameOf(cur)}` : ''}`;
  const sold = w.cars.filter((c) => saleReady(c, ctx.now));
  const collect = sold.map((c) => ({ id: `collect:${c.id}`, label: `SOLD: ${nameOf(c)}  ·  collect ${fmt(c.listing?.ask ?? 0)}`, cls: 'go' as const }));
  if (arch === 'dealer') {
    const tradeOk = !!cur && ctx.near(cur);
    const credit = ctx.trade && cur ? tradeInValue(cur) : 0;
    return {
      id: 'motor:dealer',
      title: title.toUpperCase(),
      lines: ['Brand-new cars, delivered to the forecourt with a quarter tank. Trade in the car you drive for its part-exchange value.', status, cur ? `Part-exchange: ${describe(cur)}  →  ${fmt(tradeInValue(cur))}${tradeOk ? '' : '  (bring it here first)'}` : 'You have no car to trade in.'],
      buttons: [
        ...collect,
        { id: 'start:carsales', label: 'WORK A SHIFT  ·  car salesperson (showroom floor or valeting)', cls: 'go' as const },
        ...(cur ? [{ id: 'trade', label: ctx.trade ? '✓ TRADING IN YOUR CAR' : 'TRADE IN YOUR CAR', disabled: !tradeOk }] : []),
        ...CAR_MODELS.filter((m) => kindOf(m) === 'car').map((m) => ({ id: `new:${m.id}`, label: `${m.name}  ·  ${fmt(m.price - credit)}  ·  ${Math.round(m.top * 3.6)} km/h  ·  ${m.blurb}`, disabled: w.money < m.price - credit })),
        { id: 'close', label: 'Leave' },
      ],
    };
  }
  if (arch === 'used') {
    const stock = usedToday(ctx.now).filter((c) => !w.cars.some((x) => x.from === c.id));
    const cands = [0.9, 1.0, 1.15];
    return {
      id: 'motor:used',
      title: title.toUpperCase(),
      lines: ['Used cars, a fresh batch every day. Prices are what they are. We buy cars too, or you can list yours privately and wait for a buyer.', status],
      buttons: [
        ...collect,
        ...stock.map((c) => ({ id: `used:${c.id}`, label: `${describe(c)}  ·  ${fmt(askingPrice(c))}`, disabled: w.money < askingPrice(c) })),
        ...(cur
          ? [
              { id: 'sellnow', label: `SELL YOUR ${nameOf(cur).toUpperCase()} TO THE LOT  ·  ${fmt(tradeInValue(cur))}`, cls: 'warn' as const, disabled: !ctx.near(cur) },
              ...(cur.listing
                ? [{ id: 'unlist', label: `WITHDRAW YOUR LISTING (asking ${fmt(cur.listing.ask)})` }]
                : cands.map((k) => ({ id: `list:${k}`, label: `LIST IT PRIVATELY  ·  ask ${fmt(valueOf(cur) * k)}  ·  buyer in about ${saleHours(cur, Math.round(valueOf(cur) * k)) ?? '?'} h` }))),
            ]
          : []),
        { id: 'close', label: 'Leave' },
      ],
    };
  }
  if (arch === 'bikes') {
    const mine = w.cars.filter((c) => kindOf(modelOf(c.model) ?? { body: 'sedan' }) === 'bike');
    return {
      id: 'motor:bikes',
      title: title.toUpperCase(),
      lines: ['Motorcycles, new off the crate with a part tank. They park wherever you leave them, and in a garage slot like a car.', status, mine.length ? `Your bikes: ${mine.map((c) => nameOf(c)).join(', ')}` : 'You have no motorcycle yet.'],
      buttons: [
        ...CAR_MODELS.filter((m) => kindOf(m) === 'bike').map((m) => ({ id: `new:${m.id}`, label: `${m.name}  ·  ${fmt(m.price)}  ·  ${Math.round(m.top * 3.6)} km/h  ·  ${m.blurb}`, disabled: w.money < m.price })),
        { id: 'close', label: 'Leave' },
      ],
    };
  }
  if (arch === 'boats') {
    const boats = w.cars.filter((c) => kindOf(modelOf(c.model) ?? { body: 'sedan' }) === 'boat');
    return {
      id: 'motor:boats',
      title: title.toUpperCase(),
      lines: ['Boats, moored at a slip on the Harbor Front piers. Walk out on the pier, press E at your boat, and steer it out to sea. Fuel and repairs are done right here, whichever slip it is in.', status, boats.length ? '' : 'You have no boat yet.'].filter(Boolean),
      buttons: [
        ...CAR_MODELS.filter((m) => kindOf(m) === 'boat').map((m) => ({ id: `new:${m.id}`, label: `${m.name}  ·  ${fmt(m.price)}  ·  ${Math.round(m.top * 1.94)} knots  ·  ${m.blurb}`, disabled: w.money < m.price || (ctx.slip ? !ctx.slip() : false) })),
        ...boats.flatMap((c) => {
          const f = fillCost(c);
          return [
            { id: `bfill:${c.id}`, label: `FUEL YOUR ${nameOf(c).toUpperCase()}  ·  ${Math.round(f.units)} L  ·  ${fmt(f.cost)}`, disabled: f.units < 1 || w.money < f.cost },
            { id: `brepair:${c.id}`, label: `REPAIR YOUR ${nameOf(c).toUpperCase()}  ·  ${Math.round(c.cond)}% → 100%  ·  ${fmt(repairCost(c))}`, disabled: repairCost(c) <= 0 || w.money < repairCost(c) },
          ];
        }),
        { id: 'close', label: 'Leave' },
      ],
    };
  }
  if (arch === 'mods') return modPanel(title, ctx, status);
  if (arch === 'tackle') return tacklePanel(title, ctx);
  if (arch === 'sports') return sportsPanel(title, ctx);
  if (arch === 'casino') return { id: 'motor:casino', title: title.toUpperCase(), lines: ['Blackjack, roulette and video poker. Walk in through the door and press E at a table or machine. Play with money you can afford to lose: the house always has the edge.', `Balance ${fmt(w.money)}`], buttons: [{ id: 'close', label: 'Leave' }] };
  const nearCur = !!cur && ctx.near(cur);
  const fill = cur ? fillCost(cur) : { units: 0, cost: 0 };
  const m = cur ? modelOf(cur.model) : undefined;
  return {
    id: 'motor:service',
    title: title.toUpperCase(),
    lines: ['Fuel, charging and repairs. The car has to be here: drive it onto the forecourt first.', status, cur ? `${describe(cur)}  ·  ${m?.electric ? 'charge' : 'fuel'} ${Math.round(cur.fuel)}/${m?.tank} ${m?.electric ? 'kWh' : 'L'}  ·  ${cur.plate}` : 'You have no car.'],
    buttons: [
      ...collect,
      ...(cur ? [
        { id: 'fill', label: `${m?.electric ? 'CHARGE' : 'FILL UP'}  ·  ${Math.round(fill.units)} ${m?.electric ? 'kWh' : 'L'} at $${m ? unitPrice(m).toFixed(2) : '0'}/unit  ·  ${fmt(fill.cost)}`, disabled: !nearCur || fill.units < 1 || w.money < fill.cost },
        { id: 'repair', label: `REPAIR  ·  ${Math.round(cur.cond)}% → 100%  ·  ${fmt(repairCost(cur))}`, disabled: !nearCur || repairCost(cur) <= 0 || w.money < repairCost(cur) },
      ] : []),
      ...w.cars.filter((c) => c.id !== cur?.id).map((c) => ({ id: `switch:${c.id}`, label: `DRIVE THIS ONE INSTEAD  ·  ${describe(c)}` })),
      { id: 'close', label: 'Leave' },
    ],
  };
}

function sportsPanel(title: string, ctx: MotorCtx): MotorPanel {
  const { w } = ctx;
  const worn = w.look(ctx.you).shoes;
  const wearing = wearItem('shoes', worn);
  const shoe = (it: WearItem): { id: string; label: string; disabled?: boolean; cls?: 'go' } => {
    const own = owns(w.data.wardrobe, 'shoes', it.id);
    const eff = it.onField ? `${Math.round((it.onField - 1) * 100)}% faster on fields, ${Math.round((1 - (it.speed ?? 1)) * 100)}% slower elsewhere` : `${Math.round(((it.onCourt ?? 1) - 1) * 100)}% faster on the court, jump ${Math.round(((it.jump ?? 1) - 1) * 100)}% higher`;
    if (worn === it.id) return { id: `wear:${it.id}`, label: `${it.name.toUpperCase()}  ·  wearing  ·  ${eff}`, disabled: true };
    return own ? { id: `wear:${it.id}`, label: `PUT ON ${it.name.toUpperCase()}  ·  ${eff}`, cls: 'go' } : { id: `shoe:${it.id}`, label: `${it.name.toUpperCase()}  ·  ${fmt(it.price)}  ·  ${eff}`, disabled: w.money < it.price };
  };
  const next = BATS[w.data.bat + 1];
  return {
    id: 'motor:sports',
    title: title.toUpperCase(),
    lines: [
      `Balance ${fmt(w.money)}  ·  bat: ${BATS[w.data.bat].name}  ·  shoes: ${wearing?.name ?? 'trainers'}`,
      'Bats hit harder and have a bigger sweet spot in the park baseball game. Cleats only grip on playing fields (football, baseball), so you are a little slower everywhere else. Basketball shoes make you quick on the court and let you jump higher.',
      'Buying a pair puts them on. Switch back to street shoes in the clothes store fitting room.',
    ],
    buttons: [
      ...(next ? [{ id: `bat:${w.data.bat + 1}`, label: `${next.name.toUpperCase()}  ·  ${fmt(next.price)}  ·  ${next.blurb}`, disabled: w.money < next.price }] : []),
      ...sportsShoes().map(shoe),
      { id: 'close', label: 'Leave' },
    ],
  };
}

function tacklePanel(title: string, ctx: MotorCtx): MotorPanel {
  const { w } = ctx;
  const d = w.data;
  const bag = w.fishBag;
  const worth = bag.reduce((a, f) => a + sellValue(f), 0);
  const next = RODS[d.rod + 1];
  const caught = Object.keys(d.dex).length;
  return {
    id: 'motor:tackle',
    title: title.toUpperCase(),
    lines: [
      `Balance ${fmt(w.money)}  ·  rod: ${RODS[d.rod].name}  ·  bait: ${BAITS.map((b, i) => `${d.bait[i]} ${b.name.toLowerCase()}`).join(', ')}`,
      `Fish bag ${bag.length}/${MAX_BAG}  ·  logbook ${caught}/${SPECIES.length} kinds`,
      'Fish on the pier or promenade: stand at the water and press E. We buy fish that are a decent size; smaller ones go back in the water.',
      ...bag.map((f) => `${fishLine(f)}${sellValue(f) ? `  ·  ${fmt(sellValue(f))}` : '  ·  too small to buy'}`),
    ],
    buttons: [
      ...(worth > 0 ? [{ id: 'sellall', label: `SELL ALL FISH WE CAN TAKE  ·  ${fmt(worth)}`, cls: 'go' as const }] : []),
      ...bag.filter((f) => sellValue(f) > 0).map((f) => ({ id: `fsell:${f.id}`, label: `Sell ${speciesOf(f.sp)?.name} ${f.kg.toFixed(2)} kg  ·  ${fmt(sellValue(f))}` })),
      ...(next ? [{ id: `rod:${d.rod + 1}`, label: `${next.name.toUpperCase()}  ·  ${fmt(next.price)}  ·  ${next.blurb}`, disabled: w.money < next.price }] : []),
      ...BAITS.map((b, i) => ({ id: `bait:${i}`, label: `5 × ${b.name.toLowerCase()}  ·  ${fmt(b.price * 5)}  ·  ${b.blurb}`, disabled: w.money < b.price * 5 })),
      { id: 'close', label: 'Leave' },
    ],
  };
}

export function motorAction(arch: string, id: string, ctx: MotorCtx): MotorResult {
  const { w } = ctx;
  const cur = w.car;
  if (arch === 'sports') {
    if (id.startsWith('bat:')) {
      const lv = Number(id.slice(4));
      return { toast: w.buyBat(lv) ? `You bought the ${BATS[lv].name}.` : 'You cannot afford that.' };
    }
    if (id.startsWith('shoe:') || id.startsWith('wear:')) {
      const sid = id.slice(5);
      if (id.startsWith('shoe:') && !w.buyWear('shoes', sid)) return { toast: 'You cannot afford that.' };
      const l = w.look(ctx.you);
      w.setLook({ ...l, shoes: sid });
      return { toast: `You put on the ${wearItem('shoes', sid)?.name ?? 'shoes'}.` };
    }
    return { toast: '' };
  }
  if (arch === 'tackle') {
    if (id === 'sellall') {
      const v = w.sellAllFish();
      return { toast: v ? `Sold your fish for ${fmt(v)}.` : 'Nothing we can take.' };
    }
    if (id.startsWith('fsell:')) {
      const v = w.sellFish(id.slice(6));
      return { toast: v ? `Sold for ${fmt(v)}.` : 'We cannot take that one.' };
    }
    if (id.startsWith('rod:')) {
      const lv = Number(id.slice(4));
      return { toast: w.buyRod(lv) ? `You bought the ${RODS[lv].name}.` : 'You cannot afford that.' };
    }
    if (id.startsWith('bait:')) {
      const k = Number(id.slice(5));
      return { toast: w.buyBait(k, 5) ? `5 × ${BAITS[k].name.toLowerCase()} in your tackle box.` : 'You cannot afford that.' };
    }
    return { toast: '' };
  }
  if (id === 'trade') return { toast: '', trade: !ctx.trade };
  if (id.startsWith('collect:')) {
    const c = w.cars.find((x) => x.id === id.slice(8));
    if (!c || !saleReady(c, ctx.now) || !c.listing) return { toast: 'Nothing to collect.' };
    const ask = c.listing.ask;
    w.sellCar(c.id, ask);
    return { toast: `Sold your ${nameOf(c)} for ${fmt(ask)}.` };
  }
  if (id.startsWith('switch:')) {
    const c = w.cars.find((x) => x.id === id.slice(7));
    if (!c) return { toast: '' };
    w.data.driving = c.id;
    w.save();
    return { toast: `You are driving the ${nameOf(c)} now.` };
  }
  if (id === 'fill' && cur) {
    if (!ctx.near(cur)) return { toast: 'Bring the car here first.' };
    const f = fillCost(cur);
    if (!w.spend(f.cost)) return { toast: 'You cannot afford that.' };
    cur.fuel = modelOf(cur.model)?.tank ?? cur.fuel;
    w.save();
    return { toast: `Tank full for ${fmt(f.cost)}.` };
  }
  if (id === 'repair' && cur) {
    if (!ctx.near(cur)) return { toast: 'Bring the car here first.' };
    const cost = repairCost(cur);
    if (!w.spend(cost)) return { toast: 'You cannot afford that.' };
    cur.cond = 100;
    w.save();
    return { toast: `Good as new for ${fmt(cost)}.` };
  }
  if (id.startsWith('bfill:') || id.startsWith('brepair:')) {
    const c = w.cars.find((x) => x.id === id.slice(id.indexOf(':') + 1));
    if (!c) return { toast: '' };
    if (id.startsWith('bfill:')) {
      const f = fillCost(c);
      if (!w.spend(f.cost)) return { toast: 'You cannot afford that.' };
      c.fuel = modelOf(c.model)?.tank ?? c.fuel;
      w.save();
      return { toast: `Tank full for ${fmt(f.cost)}.` };
    }
    const cost = repairCost(c);
    if (!w.spend(cost)) return { toast: 'You cannot afford that.' };
    c.cond = 100;
    w.save();
    return { toast: `Shipshape again for ${fmt(cost)}.` };
  }
  if (id.startsWith('mod:') || id.startsWith('page:')) return modAction(id, ctx);
  if (id.startsWith('new:')) {
    const m = modelOf(id.slice(4));
    if (!m) return { toast: '' };
    const spot = kindOf(m) === 'boat' ? ctx.slip?.() ?? null : ctx.spot();
    if (kindOf(m) === 'boat' && !spot) return { toast: 'Every slip on the piers is taken.' };
    const color = COLORS[(w.data.nextCar * 3 + CAR_MODELS.indexOf(m)) % COLORS.length].hex;
    const car = newCar(m.id, color, 'tmp', w.data.nextCar);
    if (spot) car.park = spot;
    const tradeIn = ctx.trade && cur && ctx.near(cur) ? cur : null;
    const err = w.buyCar(car, m.price, tradeIn?.id, tradeIn ? tradeInValue(tradeIn) : 0);
    if (err) return { toast: err };
    w.data.driving = car.id;
    w.save();
    return { toast: `Yours: a new ${m.name}, plate ${car.plate}, waiting on the forecourt.`, trade: false };
  }
  if (id.startsWith('used:')) {
    const c = usedToday(ctx.now).find((x) => x.id === id.slice(5));
    if (!c) return { toast: 'That one has gone.' };
    const spot = ctx.spot();
    const car: Car = { ...c, from: c.id };
    if (spot) car.park = spot;
    const err = w.buyCar(car, askingPrice(c));
    if (err) return { toast: err };
    w.data.driving = car.id;
    w.save();
    return { toast: `You bought the ${nameOf(c)} (${car.plate}). Keys are in the ignition.` };
  }
  if (id === 'sellnow' && cur) {
    if (!ctx.near(cur)) return { toast: 'Bring the car here first.' };
    const v = tradeInValue(cur);
    w.sellCar(cur.id, v);
    return { toast: `The lot bought your ${nameOf(cur)} for ${fmt(v)}.` };
  }
  if (id.startsWith('list:') && cur) {
    const ask = Math.round(valueOf(cur) * Number(id.slice(5)));
    if (saleHours(cur, ask) === null) return { toast: 'Nobody will pay that.' };
    cur.listing = { ask, at: ctx.now };
    w.save();
    return { toast: `Listed for ${fmt(ask)}. Come back when a buyer has turned up.` };
  }
  if (id === 'unlist' && cur) {
    delete cur.listing;
    w.save();
    return { toast: 'Listing withdrawn.' };
  }
  return { toast: '' };
}

// ------------------------------------------------------------------ the mod shop
const modsLine = (c: Car): string => {
  const m = c.mods ?? {};
  const bits = [`${colorName(c) || 'custom'} paint`];
  if (m.stripe) bits.push('racing stripe');
  bits.push(m.wheels ? WHEEL_NAMES[m.wheels].split(' (')[0].toLowerCase() : 'stock wheels');
  if (m.susp) bits.push(m.susp === 'low' ? 'lowered' : 'lifted');
  if (m.spoiler) bits.push(m.spoiler === 2 ? 'big wing' : 'spoiler');
  if (m.glow) bits.push('underglow');
  if (m.tint) bits.push('tinted windows');
  if (m.stage) bits.push(`engine stage ${m.stage}`);
  return bits.join(', ');
};
function modPanel(title: string, ctx: MotorCtx, status: string): MotorPanel {
  const { w } = ctx;
  const cur = w.car;
  const page = ctx.page ?? 'main';
  const base = { id: 'motor:mods', title: title.toUpperCase() };
  const ok = !!cur && ctx.near(cur) && kindOf(modelOf(cur.model) ?? { body: 'sedan' }) !== 'boat';
  if (!cur || !ok) {
    return { ...base, lines: ['Paint, wheels (all the way up to monster truck wheels), suspension, spoilers, underglow, tint and engine tuning.', status, cur ? 'Bring the car you are driving here first (a boat cannot be modified).' : 'You have no car or bike to work on.'], buttons: [{ id: 'close', label: 'Leave' }] };
  }
  const price = (k: ModKind, v: string | number): string => fmt(modPrice(cur, k, v));
  const back = { id: 'page:main', label: '← Back to the menu', disabled: false };
  const buy = (k: ModKind, v: string | number, label: string, on: boolean) => ({ id: `mod:${k}:${v}`, label: `${on ? '✓ ' : ''}${label}  ·  ${on ? 'fitted' : price(k, v)}`, disabled: on || w.money < modPrice(cur, k, v) });
  const lines = [nameOf(cur) + ' (' + cur.plate + '): ' + modsLine(cur), status];
  const mods = cur.mods ?? {};
  if (page === 'paint') {
    return { ...base, lines: [...lines, 'Pick a paint. Every colour is the same price.'], buttons: [...PAINTS.map((p) => buy('paint', p.hex, p.name, cur.color === p.hex)), back] };
  }
  if (page === 'stripe') {
    return { ...base, lines: [...lines, 'A racing stripe over the bonnet, roof and boot.'], buttons: [{ id: 'mod:stripe:0', label: `${mods.stripe ? '' : '✓ '}No stripe`, disabled: !mods.stripe }, ...PAINTS.map((p) => buy('stripe', p.hex, `${p.name} stripe`, mods.stripe === p.hex)), back] };
  }
  if (page === 'wheels') {
    return { ...base, lines: [...lines, 'Monster truck wheels lift the whole car on huge tyres. They look amazing and slow you down.'], buttons: [buy('wheels', 'stock', WHEEL_NAMES.stock, !mods.wheels), ...(['sport', 'chrome', 'gold', 'monster'] as const).map((k) => buy('wheels', k, WHEEL_NAMES[k], mods.wheels === k)), back] };
  }
  if (page === 'susp') {
    return { ...base, lines: [...lines, 'Lowered looks sleek, lifted looks tough (and costs a little top speed).'], buttons: [buy('susp', 'stock', 'Stock suspension', !mods.susp), buy('susp', 'low', 'Lowered', mods.susp === 'low'), buy('susp', 'lift', 'Lifted', mods.susp === 'lift'), back] };
  }
  if (page === 'spoiler') {
    return { ...base, lines: [...lines, 'A wing on the boot.'], buttons: [buy('spoiler', 0, 'No spoiler', !mods.spoiler), buy('spoiler', 1, 'Spoiler', mods.spoiler === 1), buy('spoiler', 2, 'Big wing', mods.spoiler === 2), back] };
  }
  if (page === 'glow') {
    return { ...base, lines: [...lines, 'Underglow lights up the road beneath the car.'], buttons: [buy('glow', 0, 'No underglow', !mods.glow), ...GLOWS.map((g) => buy('glow', g.hex, `${g.name} underglow`, mods.glow === g.hex)), back] };
  }
  if (page === 'tint') {
    return { ...base, lines: [...lines, 'Dark tinted windows.'], buttons: [buy('tint', 0, 'Clear windows', !mods.tint), buy('tint', 1, 'Tinted windows', !!mods.tint), back] };
  }
  if (page === 'stage') {
    return { ...base, lines: [...lines, 'Engine tuning: each stage adds a little top speed and more acceleration.'], buttons: [0, 1, 2, 3].map((n) => buy('stage', n, n === 0 ? 'Stock engine' : `Stage ${n} tune`, (mods.stage ?? 0) === n)).concat([back]) };
  }
  return {
    ...base,
    lines: ['Paint, wheels (all the way up to monster truck wheels), suspension, spoilers, underglow, tint and engine tuning. Mods stay on the car and add to what it is worth.', ...lines],
    buttons: [
      { id: 'page:paint', label: 'PAINT  ·  24 colours' },
      { id: 'page:stripe', label: 'RACING STRIPE' },
      { id: 'page:wheels', label: 'WHEELS  ·  sport, chrome, gold, MONSTER TRUCK' },
      { id: 'page:susp', label: 'SUSPENSION  ·  lowered or lifted' },
      { id: 'page:spoiler', label: 'SPOILERS' },
      { id: 'page:glow', label: 'UNDERGLOW' },
      { id: 'page:tint', label: 'TINTED WINDOWS' },
      { id: 'page:stage', label: 'ENGINE TUNING' },
      { id: 'close', label: 'Leave' },
    ],
  };
}
function modAction(id: string, ctx: MotorCtx): MotorResult {
  const { w } = ctx;
  const cur = w.car;
  if (id.startsWith('page:')) return { toast: '', page: id.slice(5) };
  if (!cur || !ctx.near(cur)) return { toast: 'Bring the car here first.' };
  const [, kind, raw] = id.split(':');
  const k = kind as ModKind;
  const value: string | number = k === 'wheels' || k === 'susp' ? raw : Number(raw);
  const cost = modPrice(cur, k, value);
  if (!w.spend(cost)) return { toast: 'You cannot afford that.' };
  const m = { ...(cur.mods ?? {}) };
  if (k === 'paint') cur.color = Number(value);
  else if (k === 'stripe') value ? (m.stripe = Number(value)) : delete m.stripe;
  else if (k === 'wheels') value === 'stock' ? delete m.wheels : (m.wheels = value as 'sport');
  else if (k === 'susp') value === 'stock' ? delete m.susp : (m.susp = value as 'low');
  else if (k === 'spoiler') value ? (m.spoiler = value as 1) : delete m.spoiler;
  else if (k === 'glow') value ? (m.glow = Number(value)) : delete m.glow;
  else if (k === 'tint') value ? (m.tint = true) : delete m.tint;
  else if (k === 'stage') value ? (m.stage = Number(value)) : delete m.stage;
  else return { toast: '' };
  cur.mods = Object.keys(m).length ? m : undefined;
  if (!cur.mods) delete cur.mods;
  cur.modSpend = (cur.modSpend ?? 0) + cost;
  w.save();
  return { toast: cost ? `Done for ${fmt(cost)}.` : 'Done.' };
}
