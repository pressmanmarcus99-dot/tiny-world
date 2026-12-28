// Lucky Strike's floor plan: which tables there are, their stakes and where each seat is. Shared by the room (scape.ts), the client
// that draws the tables and the server that deals them.
export type TableGame = 'bj' | 'rl' | 'hold';
export type Tier = 'floor' | 'high' | 'vip';
export interface TableDef {
  id: string;
  game: TableGame;
  tier: Tier;
  name: string;
  x: number;
  y: number;
  /** +1 if the players sit on the +y side of the table (dealer on -y), -1 for the other way. Hold'em seats both sides. */
  face: 1 | -1;
  seats: number;
  /** Smallest and largest bet (blackjack, per hand; roulette, per bet on the layout). Hold'em: the buy-in range is used instead. */
  min: number;
  max: number;
  chips: number[];
  buyMin: number;
  buyMax: number;
  blinds?: [number, number];
}
export const CASINO_W = 44;
export const CASINO_H = 10;
const f = (n: number): string => `$${n.toLocaleString('en-US')}`;
export const TABLES: ReadonlyArray<TableDef> = [
  { id: 'bj1', game: 'bj', tier: 'floor', name: 'Blackjack', x: 11, y: -6, face: 1, seats: 5, min: 5, max: 500, chips: [5, 25, 100, 500], buyMin: 100, buyMax: 5000 },
  { id: 'bj2', game: 'bj', tier: 'floor', name: 'Blackjack', x: 11, y: 6, face: -1, seats: 5, min: 5, max: 500, chips: [5, 25, 100, 500], buyMin: 100, buyMax: 5000 },
  { id: 'rl1', game: 'rl', tier: 'floor', name: 'Roulette', x: 19, y: -6, face: 1, seats: 5, min: 5, max: 500, chips: [5, 25, 100, 500], buyMin: 100, buyMax: 5000 },
  { id: 'hold1', game: 'hold', tier: 'floor', name: "Texas hold'em", x: 19, y: 6, face: -1, seats: 6, min: 0, max: 0, chips: [5, 25, 100, 500], buyMin: 200, buyMax: 2000, blinds: [5, 10] },
  { id: 'bj3', game: 'bj', tier: 'high', name: 'High-limit blackjack', x: 28, y: -6, face: 1, seats: 5, min: 100, max: 10000, chips: [100, 500, 1000, 5000], buyMin: 2000, buyMax: 100000 },
  { id: 'rl2', game: 'rl', tier: 'high', name: 'High-limit roulette', x: 28, y: 6, face: -1, seats: 5, min: 100, max: 10000, chips: [100, 500, 1000, 5000], buyMin: 2000, buyMax: 100000 },
  { id: 'hold2', game: 'hold', tier: 'high', name: "High-limit hold'em", x: 36, y: -6, face: 1, seats: 6, min: 0, max: 0, chips: [100, 500, 1000, 5000], buyMin: 4000, buyMax: 40000, blinds: [100, 200] },
  { id: 'bjv', game: 'bj', tier: 'vip', name: 'VIP blackjack', x: 36, y: 6, face: -1, seats: 5, min: 1000, max: 100000, chips: [1000, 5000, 25000, 100000], buyMin: 20000, buyMax: 1000000 },
  { id: 'holdv', game: 'hold', tier: 'vip', name: "VIP hold'em", x: 41, y: 0, face: 1, seats: 6, min: 0, max: 0, chips: [1000, 5000, 25000, 100000], buyMin: 40000, buyMax: 400000, blinds: [1000, 2000] },
];
export const tableById = (id: string): TableDef | undefined => TABLES.find((t) => t.id === id);
export const stakeText = (t: TableDef): string => (t.game === 'hold' ? `blinds ${f(t.blinds![0])}/${f(t.blinds![1])}, buy in ${f(t.buyMin)}-${f(t.buyMax)}` : `bets ${f(t.min)}-${f(t.max)}`);
export const money = f;

/** Where seat k of a table is, and which way it looks (at the table). */
export function seatPos(t: TableDef, k: number): { x: number; y: number; yaw: number } {
  if (t.game === 'hold') {
    // three seats along each long side (a big oval); the last seats go on the far side
    const perSide = Math.ceil(t.seats / 2);
    const side = k < perSide ? 1 : -1;
    const idx = k < perSide ? k : k - perSide;
    const n = side > 0 ? perSide : t.seats - perSide;
    return { x: t.x + (idx - (n - 1) / 2) * 1.7, y: t.y + side * 2.1, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2 };
  }
  const span = t.game === 'rl' ? 1.05 : 1.3;
  return { x: t.x + (k - (t.seats - 1) / 2) * span, y: t.y + t.face * 2.1, yaw: t.face > 0 ? -Math.PI / 2 : Math.PI / 2 };
}
/** The table's top: centre and size. */
export const tableTop = (t: TableDef): { x: number; y: number; w: number; d: number } => (t.game === 'hold' ? { x: t.x, y: t.y, w: t.id === 'holdv' ? 6.4 : 5.4, d: 2.8 } : t.game === 'rl' ? { x: t.x, y: t.y, w: 6.2, d: 2.0 } : { x: t.x, y: t.y, w: 4.6, d: 2.0 });
/** Where the dealer stands (blackjack and roulette). */
export const dealerPos = (t: TableDef): { x: number; y: number; yaw: number } => ({ x: t.x, y: t.y - t.face * 1.6, yaw: t.face > 0 ? Math.PI / 2 : -Math.PI / 2 });
