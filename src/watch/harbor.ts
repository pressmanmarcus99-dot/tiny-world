// The Harbor Front: where Grand Avenue ends, a promenade, a bay and two piers with boat slips. Pure geometry, shared by the town
// collision, the scene, the boat shop and fishing.
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export const PROMENADE: Rect = { x0: 262, y0: -44, x1: 352, y1: -16 };
/** The bay: open water, except where the promenade and piers stand over it. */
export const BAY: Rect = { x0: 300, y0: -140, x1: 430, y1: 96 };
/** Piers: planks over the water, 4 m wide. A goes north (+y) from the promenade, B south. */
export const PIERS: ReadonlyArray<Rect> = [
  { x0: 332, y0: -16, x1: 336, y1: 72 },
  { x0: 332, y0: -116, x1: 336, y1: -44 },
];
/** How far you can walk: the town plus the harbour front and its piers. */
export const WALK_BOUNDS = { x0: -270, y0: -235, x1: 430, y1: 190 };

const inR = (r: Rect, x: number, y: number): boolean => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
export const onPromenade = (x: number, y: number): boolean => inR(PROMENADE, x, y);
export const onPier = (x: number, y: number): boolean => PIERS.some((p) => inR(p, x, y));
/** Open water: in the bay and not under the promenade or a pier. */
export const isWater = (x: number, y: number): boolean => inR(BAY, x, y) && !onPromenade(x, y) && !onPier(x, y);

export interface Slip {
  n: number;
  x: number;
  y: number;
  yaw: number;
}
/** 24 slips: six along each side of each pier, boats lying alongside, facing out to sea (north on A, south on B). */
export const SLIPS: ReadonlyArray<Slip> = (() => {
  const out: Slip[] = [];
  let n = 0;
  for (const [pi, p] of PIERS.entries()) for (const side of [1, -1]) for (let k = 0; k < 6; k++) {
    const north = pi === 0;
    out.push({ n: n++, x: side > 0 ? p.x1 + 4.5 : p.x0 - 4.5, y: north ? p.y0 + 8 + k * 10 : p.y1 - 8 - k * 10, yaw: north ? Math.PI / 2 : -Math.PI / 2 });
  }
  return out;
})();

/** The shops of the harbour front (the town adds them as buildings). */
export const BOAT_SHOP: Rect = { x0: 274, y0: -14, x1: 294, y1: 0 };
export const TACKLE_SHOP: Rect = { x0: 274, y0: -58, x1: 292, y1: -46 };

/** Fishing spots: the edges of the piers and the promenade, and anywhere on a boat (the boat is on water). */
export function nearWater(x: number, y: number, reach = 3.2): boolean {
  for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach], [reach * 0.7, reach * 0.7], [-reach * 0.7, reach * 0.7], [reach * 0.7, -reach * 0.7], [-reach * 0.7, -reach * 0.7]]) if (isWater(x + dx, y + dy)) return true;
  return false;
}
