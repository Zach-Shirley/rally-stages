// The five places you race. Only what the simulation needs; colours live with the drawing code.
import { clamp, fbm, noise, ridged, smooth } from './math.ts';
import type { SurfaceId } from './surfaces.ts';

export type RegionId = 'forest' | 'snow' | 'coast' | 'desert' | 'moor';
export interface Region {
  id: RegionId;
  name: string;
  blurb: string;
  road: SurfaceId;
  off: SurfaceId;
  half: number;
  /** Land close to the road, and what is added far from it (`far` runs 0 to 1). */
  ground: (x: number, z: number) => number;
  hills: (x: number, z: number, far: number) => number;
  grade: number;
  soften: number;
  ditch: number;
  /** Chance of a tree on a 5 m grid; `edge` is metres from the road's edge. */
  trees: (x: number, z: number, edge: number) => number;
  treeGap: number;
  sea?: number;
}
const F = (x: number, z: number, scale: number, seed: number, oct = 3) => fbm(x / scale, z / scale, oct, seed);
export const REGIONS: Record<RegionId, Region> = {
  forest: {
    id: 'forest',
    name: 'Hollin Forest',
    blurb: 'Fast gravel between old trees.',
    road: 'gravel',
    off: 'grass',
    half: 3.1,
    grade: 0.105,
    soften: 22,
    ditch: 0.4,
    treeGap: 2.6,
    ground: (x, z) => F(x, z, 620, 3) * 74 + F(x, z, 170, 9, 2) * 16,
    hills: (x, z, far) => far * (30 + 210 * Math.max(0, F(x, z, 1500, 41) + 0.32)) + far * F(x, z, 210, 12) * 26,
    trees: (x, z, e) => clamp(0.44 + noise(x / 90, z / 90, 5) * 0.75, 0.03, 0.72) * smooth(1.5, 8, e),
  },
  snow: {
    id: 'snow',
    name: 'Skarnfell',
    blurb: 'Hard-packed snow and high banks.',
    road: 'snow',
    off: 'deepsnow',
    half: 3.3,
    grade: 0.105,
    soften: 26,
    ditch: -0.75,
    treeGap: 3.4,
    ground: (x, z) => F(x, z, 760, 21) * 62 + F(x, z, 190, 23, 2) * 12,
    hills: (x, z, far) => far * far * 420 * ridged(x / 1500, z / 1500, 5, 61) + far * F(x, z, 260, 27) * 30,
    trees: (x, z, e) => clamp(0.24 + noise(x / 120, z / 120, 8) * 0.7, 0.01, 0.55) * smooth(2, 12, e),
  },
  coast: {
    id: 'coast',
    name: 'Vellamar Coast',
    blurb: 'Old tarmac, stone walls and a long way down.',
    road: 'tarmac',
    off: 'grass',
    half: 2.9,
    grade: 0.105,
    soften: 16,
    ditch: 0.12,
    treeGap: 2.8,
    sea: -72,
    ground: (x, z) => F(x, z, 520, 31) * 78 + F(x, z, 150, 35, 2) * 20,
    hills: (x, z, far) => far * (330 * Math.max(0, F(x, z, 1300, 44) + 0.3) - 95) + far * 60 * ridged(x / 420, z / 420, 4, 45),
    trees: (x, z, e) => clamp(0.13 + noise(x / 70, z / 70, 14) * 0.5, 0.012, 0.4) * smooth(1.5, 9, e),
  },
  desert: {
    id: 'desert',
    name: 'Ochre Basin',
    blurb: 'Wide, bright and very fast.',
    road: 'sand',
    off: 'sand',
    half: 3.8,
    grade: 0.105,
    soften: 24,
    ditch: 0.22,
    treeGap: 4,
    ground: (x, z) => F(x, z, 700, 51) * 46 + F(x, z, 130, 52, 2) * 11,
    hills: (x, z, far) => {
      const m = F(x, z, 900, 58, 4) + 0.18,
        t = clamp(m * 5.5, 0, 1);
      return far * (t * t * (3 - 2 * t) * 135 + clamp((m - 0.24) * 7, 0, 1) * 85) + far * F(x, z, 90, 59) * 9;
    },
    trees: (x, z, e) => clamp(0.035 + noise(x / 60, z / 60, 19) * 0.12, 0.004, 0.11) * smooth(2.5, 9, e),
  },
  moor: {
    id: 'moor',
    name: 'Drumlach Moor',
    blurb: 'Rain, stone walls and deep mud.',
    road: 'mud',
    off: 'grass',
    half: 2.9,
    grade: 0.105,
    soften: 18,
    ditch: 0.3,
    treeGap: 3,
    ground: (x, z) => F(x, z, 540, 71) * 70 + F(x, z, 140, 72, 2) * 14,
    hills: (x, z, far) => far * 330 * Math.max(0, F(x, z, 1700, 77) + 0.22) + far * F(x, z, 240, 78) * 34,
    trees: (x, z, e) => clamp(-0.05 + noise(x / 80, z / 80, 24) * 0.4, 0.002, 0.3) * smooth(2, 9, e),
  },
};
