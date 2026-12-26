// What a season looks like: ground and leaf colours (for the town and the park), a tint for the light and fog, and the falling things
// (snow, autumn leaves, spring petals) drawn around the camera. The date itself is in calendar.ts.
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import { mat4Translation } from '../engine/mat4';
import type { GpuMesh, Renderer } from '../engine/renderer';
import type { V3 } from '../engine/mat4';
import type { Season } from './calendar';

export interface SeasonPal {
  grass: number;
  /** Deciduous leaves (a few shades), and what pines look like. */
  leaves: number[];
  pine: number[];
  /** Multiplies the sun and the fog. */
  sun: V3;
  fog: V3;
  /** Added to the ambient light (winter is brighter and bluer: snow bounce). */
  amb: V3;
  snow: boolean;
}
export const SEASON_PAL: Record<Season, SeasonPal> = {
  spring: { grass: 0x66a84e, leaves: [0x7ccb62, 0x8fd46c, 0xf2a8c4, 0x6fbf5a, 0xf7c6d8], pine: [0x2f7a35, 0x3d8f3f, 0x2a6a3a], sun: [1.02, 1.03, 1.0], fog: [0.98, 1.02, 1.04], amb: [0, 0.02, 0], snow: false },
  summer: { grass: 0x5e9a52, leaves: [0x2f7a35, 0x3d8f3f, 0x4a9a3a, 0x2a6a3a, 0x88a032], pine: [0x2f7a35, 0x3d8f3f, 0x2a6a3a], sun: [1.06, 1.02, 0.94], fog: [1.0, 1.0, 0.98], amb: [0, 0, 0], snow: false },
  autumn: { grass: 0x9a9446, leaves: [0xd2691e, 0xe0a030, 0xb8422a, 0xc8802a, 0x9a3a22], pine: [0x2f6a35, 0x3a7a3a, 0x2a5a32], sun: [1.08, 0.96, 0.82], fog: [1.04, 0.96, 0.88], amb: [0.01, 0, -0.01], snow: false },
  winter: { grass: 0xe6edf2, leaves: [0xdde7ee, 0xcfdbe4, 0xe8eff4, 0xc4d2dd, 0xd8e4ec], pine: [0x2f5a48, 0x3a6a56, 0x244a3c], sun: [0.92, 0.97, 1.08], fog: [0.92, 0.96, 1.04], amb: [0.03, 0.04, 0.07], snow: true },
};
export const leafColors = (s: Season): RGB[] => SEASON_PAL[s].leaves.map((c) => hex(c));
export const pineColors = (s: Season): RGB[] => SEASON_PAL[s].pine.map((c) => hex(c));

const TILE = 40;
const H = 16;
function flakes(season: Season, n: number, seed: number): MeshData {
  const b = new MeshBuilder();
  let s = seed;
  const r = (): number => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const cols: Record<Season, number[]> = { spring: [0xf7b6cc, 0xffd6e4, 0xfff0f5], summer: [0xffffff], autumn: [0xd2691e, 0xe0a030, 0xb8422a, 0xc8802a], winter: [0xffffff, 0xf0f6ff] };
  for (let i = 0; i < n; i++) {
    const x = r() * TILE, y = r() * TILE, z = r() * H;
    const c = hex(cols[season][Math.floor(r() * cols[season].length)]);
    if (season === 'winter') b.box(x, y, z, 0.05, 0.05, 0.05, c);
    else b.box(x, y, z, 0.1, 0.07, 0.015, c);
  }
  return b.build();
}

export class SeasonFx {
  private meshes = new Map<string, GpuMesh>();
  /** Draw the falling things for a season around `eye`. Returns false when the season has none (summer). */
  render(r: Renderer, season: Season, eye: [number, number, number], t: number): boolean {
    if (season === 'summer') return false;
    const n = season === 'winter' ? 340 : season === 'autumn' ? 90 : 70;
    for (let layer = 0; layer < 2; layer++) {
      const key = `${season}:${layer}`;
      let m = this.meshes.get(key);
      if (!m) {
        m = r.createMesh(flakes(season, n, 77 + layer * 31 + season.length));
        this.meshes.set(key, m);
      }
      const speed = (season === 'winter' ? 1.6 : season === 'autumn' ? 1.0 : 0.7) * (layer ? 1.35 : 1);
      const fall = (t * speed) % H;
      const ix0 = Math.floor(eye[0] / TILE - 0.5);
      const iy0 = Math.floor(eye[1] / TILE - 0.5);
      const sway = season === 'winter' ? 0.4 : 1.4;
      for (let ix = ix0; ix <= ix0 + 1; ix++)
        for (let iy = iy0; iy <= iy0 + 1; iy++)
          for (let k = 0; k < 2; k++) {
            const zz = -fall + k * H - 1 + Math.floor(eye[2] / H) * H;
            r.draw(m, mat4Translation(ix * TILE + Math.sin(t * 0.7 + layer) * sway, iy * TILE + Math.cos(t * 0.5 + layer * 2) * sway, zz), { unlit: true, doubleSided: true, tint: season === 'winter' ? [0.95, 0.97, 1] : [1, 1, 1] });
          }
    }
    return true;
  }
}
