// The ten stages, written by hand in the road language described in track.ts.
import { clamp, lerp, noise, smooth } from './math.ts';
import { REGIONS, type Region, type RegionId } from './regions.ts';
import { Terrain, type Wall } from './terrain.ts';
import { Track, blur, parseRoad } from './track.ts';

export interface Weather {
  hour: number;
  rain: number;
  snow: number;
  fog: number;
  /** Standing water, 0 to 1. */ wet: number;
  cloud: number;
}
export interface Stage {
  id: string;
  name: string;
  region: RegionId;
  blurb: string;
  heading: number;
  seed: number;
  road: string;
  weather: Weather;
  walls?: Wall[];
  /** Lean of the whole land: metres climbed per metre toward +x and +z. */ slope?: [number, number];
  /** Which side of the road falls away to the sea: -1 left, 1 right. */ shore?: number;
  /** Adds rails outside bends with a drop beside them. */ rails?: boolean;
}
const fair: Weather = { hour: 15, rain: 0, snow: 0, fog: 0.1, wet: 0, cloud: 0.25 };
const wall = (kind: Wall['kind'], side: number, from: number, to: number, lat: number): Wall => ({
  kind,
  from,
  to,
  lat: side * lat,
  h: kind === 'stone' ? 0.85 : 0.75,
});
export const STAGES: Stage[] = [
  {
    id: 'charcoal',
    name: 'Charcoal Burn',
    region: 'forest',
    blurb: 'A flowing start in low autumn sun. Learn how the car leans and slides.',
    heading: 0.4,
    seed: 11,
    weather: { ...fair, hour: 16.5 },
    road: `s180 R35/110 s90 L50/70 s60+0.8 R30/90 s140 L80/45 s50 R25/150 s120j0.9 L40/80 R60/60 s80 L110/22 s90 R70/40 L45/65
      s160+1.1 R20/180 s70 L95/30 R30/100 s110 R130/16 s120 L40/90 s60-0.8 L30/120 R75/38 s130 L55/55 s90 R40/85 s240`,
  },
  {
    id: 'hollow',
    name: 'Hollow Pines',
    region: 'forest',
    blurb: 'The same woods at night, with fog in the low ground. Trust the notes.',
    heading: 2.2,
    seed: 23,
    weather: { ...fair, hour: 23, fog: 0.45, cloud: 0.35 },
    road: `s170 L30/120 R45/75 s80 L70/42 s50 R35/95 s110+0.9 R60/50 L40/70 s70 L150/15 s80 R45/60 s60 R70/34 L30/110 s150j1.1
      L45/75 s60 R95/26 s70 L55/50 R35/80 s90 L25/170 s80-0.7 R160/14 s100 L60/48 s50 R50/62 L85/30 s120 R30/130 s70 L40/85 R65/44 s230`,
  },
  {
    id: 'skarn',
    name: 'Skarn Pass',
    region: 'snow',
    blurb: 'Hairpins stacked up a white mountain at first light. Use the handbrake.',
    heading: -0.6,
    seed: 31,
    slope: [0, -0.095],
    weather: { ...fair, hour: 8.2, cloud: 0.15, fog: 0.05 },
    road: `s190 R30/130 s80 L45/75 s110 R170/15 s120 L30/110 s50 L172/15 s90 R40/85 s70 R168/15 s60 L25/140 s110 L165/16 s130+0.8
      R50/70 L35/90 s90 R75/40 s60 L60/55 s140 R25/190 s70 L100/30 R45/75 s110j0.8 L40/95 s80 R60/52 s230`,
  },
  {
    id: 'glass',
    name: 'Glass Lake Road',
    region: 'snow',
    blurb: 'Fast and slippery through falling snow, with polished ice in the shade.',
    heading: 1.1,
    seed: 37,
    weather: { hour: 13.5, rain: 0, snow: 0.8, fog: 0.35, wet: 0, cloud: 0.85 },
    road: `s200 L25/190 s90 R40/110 s80 L35/140 =ice s70 R25/160 =snow s110 R50/80 L30/130 s120+1 L60/65 s80 R35/120 L45/95 s70 =ice L20/220 s60 =snow
      R85/42 s100 L40/110 s150j1 R30/150 s60 L75/48 R40/90 s130 L25/200 R55/72 s80 L95/36 s120 R45/100 s240`,
  },
  {
    id: 'corniche',
    name: 'Vellamar Corniche',
    region: 'coast',
    blurb: 'Old tarmac above the sea at sunset. The rails are there for a reason.',
    heading: 2.9,
    seed: 41,
    slope: [0.02, -0.03],
    shore: 1,
    rails: true,
    weather: { ...fair, hour: 17.4, cloud: 0.2, fog: 0.05 },
    road: `s180 R40/90 s60 L55/62 R35/80 s110 L85/34 s70 R50/58 L30/110 s90 R165/13 s80 L45/70 s60 L70/40 R40/75 s130 L160/14 s70 R60/48 s50
      L35/95 R75/36 s120+0.7 L50/66 s80 R95/27 L45/60 s100 R30/120 s60 L65/44 R55/56 s240`,
    walls: [
      wall('rail', 1, 96, 330, 3.7),
      wall('rail', 1, 430, 610, 3.7),
      wall('rail', 1, 760, 1010, 3.7),
      wall('rail', 1, 1190, 1380, 3.7),
      wall('rail', 1, 1560, 1790, 3.7),
      wall('rail', 1, 1980, 2160, 3.7),
      wall('rail', 1, 2300, 2520, 3.7),
    ],
  },
  {
    id: 'walls',
    name: 'Lemon Walls',
    region: 'coast',
    blurb: 'Wet lanes between farm walls. Narrow, twisty and very easy to scrape.',
    heading: 0.9,
    seed: 43,
    slope: [0.02, -0.03],
    shore: -1,
    rails: true,
    weather: { hour: 10, rain: 0.75, snow: 0, fog: 0.3, wet: 0.85, cloud: 0.9 },
    road: `s170 L40/70 R55/50 s70 w2.6 R80/30 s60 L95/24 s80 R45/58 L35/75 s50 R90/20 s90 w2.9 L60/46 s110 R30/120 L70/36 s60 w2.6 L88/22 s50 R100/21 s70
      L40/64 R35/80 s100 w2.9 R150/14 s90 L50/54 s60 R65/38 L85/28 s120-0.6 R40/85 s70 L45/66 R30/110 s230`,
    walls: [
      wall('stone', -1, 250, 640, 3.75),
      wall('stone', 1, 300, 560, 3.75),
      wall('stone', 1, 700, 900, 3.9),
      wall('stone', -1, 1040, 1420, 3.75),
      wall('stone', 1, 1080, 1380, 3.75),
      wall('stone', -1, 1600, 1800, 3.9),
      wall('stone', 1, 1900, 2150, 3.9),
    ],
  },
  {
    id: 'ochre',
    name: 'Ochre Flats',
    region: 'desert',
    blurb: 'Wide open, flat out and full of jumps. Keep it straight in the air.',
    heading: -2.3,
    seed: 53,
    weather: { ...fair, hour: 13, cloud: 0.12, fog: 0 },
    road: `s240 R25/240 s120j1.2 L35/170 s160 R40/130 s90 L20/260 s130j1.3 R55/90 s110 L70/65 s140+1.2 L25/220 R45/120 s180j1.3 L40/140 s80
      R90/48 s150 L30/200 s120j1.2 R35/160 s100 L105/38 s160 R25/240 L50/110 s140+1.3 R60/85 s120 L30/180 s260`,
  },
  {
    id: 'canyon',
    name: 'Copper Wash',
    region: 'desert',
    blurb: 'A dry river bed at dusk. Loose sand, tight walls of rock and one wet crossing.',
    heading: 0.2,
    seed: 59,
    weather: { ...fair, hour: 18.2, cloud: 0.3, fog: 0.1 },
    road: `s190 L45/85 R60/60 s80 w3.4 L80/40 s60 R35/110 L55/64 s110 R140/18 s90 L40/90 s70-0.9 =mud s60 =sand R75/44 s50 L30/130 s120j1
      L65/52 R50/72 s90 L155/16 s100 R45/80 s60 R70/42 L35/100 s140 w3.8 L50/75 s70 R95/32 s110 L40/100 R30/150 s240`,
  },
  {
    id: 'moss',
    name: 'Drumlach Moss',
    region: 'moor',
    blurb: 'Rain, ruts and deep brown puddles. Patience beats bravery here.',
    heading: 1.8,
    seed: 61,
    weather: { hour: 14, rain: 0.9, snow: 0, fog: 0.4, wet: 0.7, cloud: 1 },
    road: `s180 R45/80 L40/90 s70 R75/42 s80+0.8 L55/60 s50 L85/34 R35/95 s110 R120/20 s80 L45/72 s60 R60/50 L30/120 s90-0.8 L145/16 s70 R40/85 s100j0.9
      R70/40 L50/64 s60 R25/160 s80 L95/28 s70 R55/58 L40/80 s110 R85/36 s60 L35/110 s230`,
    walls: [wall('stone', 1, 880, 1090, 4.3), wall('stone', -1, 1500, 1700, 4.3), wall('stone', 1, 2080, 2260, 4.3)],
  },
  {
    id: 'cairn',
    name: 'Cairn Road',
    region: 'moor',
    blurb: 'Tarmac, gravel and mud over blind crests, in morning mist. Everything at once.',
    heading: -1.4,
    rails: true,
    seed: 67,
    weather: { hour: 7.4, rain: 0, snow: 0, fog: 0.62, wet: 0.35, cloud: 0.5 },
    road: `=tarmac s190 L30/140 s90+0.7 R45/100 s120 L70/52 R35/110 s100+0.8 R25/200 s40 =gravel s70 L60/58 s90 R95/30 s60 L40/85 s130j1 R50/75 L45/70 =mud s80 L110/24
      s70 R40/80 s60 =gravel R70/44 s110-0.8 L30/140 =tarmac s130+0.7 R55/90 s70 L85/40 R30/130 s150+0.5 L50/90 s80 R155/16 s110 L40/110 s240`,
    walls: [
      wall('stone', -1, 110, 420, 3.9),
      wall('stone', 1, 520, 760, 3.9),
      wall('stone', -1, 2250, 2480, 3.9),
      wall('rail', 1, 3165, 3260, 4.6),
    ],
  },
];
function landOf(S: Stage, t: Track): Region {
  const base = REGIONS[S.region],
    [gx, gz] = S.slope ?? [0, 0],
    ground = (x: number, z: number) => base.ground(x, z) + (S.slope ? (x - t.x[0]) * gx + (z - t.z[0]) * gz : 0);
  if (!S.shore) return { ...base, ground };
  // The shoreline follows the road: beside each part of it, the land ends a little beyond the furthest bend on the sea side
  const n = t.n - 1,
    L = Math.hypot(t.x[n] - t.x[0], t.z[n] - t.z[0]),
    ux = (t.x[n] - t.x[0]) / L,
    uz = (t.z[n] - t.z[0]) / L,
    sx = -uz * S.shore,
    sz = ux * S.shore,
    B = 40,
    bins = Math.ceil(L / B) + 40,
    edge = new Float64Array(bins).fill(-1e9),
    bin = (x: number, z: number) => ((x - t.x[0]) * ux + (z - t.z[0]) * uz) / B + 20,
    side = (x: number, z: number) => (x - t.x[0]) * sx + (z - t.z[0]) * sz;
  for (let i = 0; i <= n; i += 5) {
    const b = Math.floor(bin(t.x[i], t.z[i]));
    for (let q = Math.max(0, b - 2); q <= Math.min(bins - 1, b + 2); q++) edge[q] = Math.max(edge[q], side(t.x[i], t.z[i]));
  }
  for (let i = 1; i < bins; i++) if (edge[i] < -1e8) edge[i] = edge[i - 1];
  for (let i = bins - 2; i >= 0; i--) if (edge[i] < -1e8) edge[i] = edge[i + 1];
  const line = blur(edge, 1);
  return {
    ...base,
    ground,
    hills: (x, z, far) => {
      const b = clamp(bin(x, z), 0, bins - 1.001),
        i = Math.floor(b),
        out = side(x, z) - lerp(line[i], line[i + 1], b - i) + noise(x / 70, z / 70, 88) * 15,
        drop = smooth(12, 74, out),
        g = ground(x, z);
      return base.hills(x, z, far) * (1 - drop) + drop * (base.sea! - 28 - g);
    },
  };
}
const pave = (S: Stage) => {
  const r = REGIONS[S.region];
  return new Track(parseRoad(S.road, r.half, r.road), S.heading);
};
export function buildStage(S: Stage): Terrain {
  const t = pave(S);
  return new Terrain(t, landOf(S, t), S.seed, S.walls, S.rails);
}
/** Only the road, already laid over the land: quick to build, for maps and checks. */
export function roadOf(S: Stage): Track {
  const t = pave(S),
    R = landOf(S, t);
  t.settle(R.ground, R.grade, R.soften);
  return t;
}
