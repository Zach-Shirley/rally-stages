// The stages, written by hand in the road language described in track.ts.
import { REGIONS, type RegionId } from './regions.ts';
import { Terrain, type Wall } from './terrain.ts';
import { Track, parseRoad } from './track.ts';

export interface Weather { hour: number; rain: number; snow: number; fog: number; /** Standing water, 0 to 1. */ wet: number; cloud: number }
export interface Stage { id: string; name: string; region: RegionId; blurb: string; heading: number; seed: number; road: string; weather: Weather; walls?: Wall[] }
const fair: Weather = { hour: 15, rain: 0, snow: 0, fog: 0.1, wet: 0, cloud: 0.25 };
export const STAGES: Stage[] = [
  {
    id: 'charcoal', name: 'Charcoal Burn', region: 'forest', blurb: 'A flowing start. Learn how the car leans and slides.', heading: 0.4, seed: 11, weather: { ...fair, hour: 16.5 },
    road: `s180 R35/110 s90 L50/70 s60+0.8 R30/90 s140 L80/45 s50 R25/150 s120j0.9 L40/80 R60/60 s80 L110/22 s90 R70/40 L45/65
      s160+1.1 R20/180 s70 L95/30 R30/100 s110 R130/16 s120 L40/90 s60-0.8 L30/120 R75/38 s130 L55/55 s90 R40/85 s240`,
  },
];
export function buildStage(S: Stage): Terrain { const R = REGIONS[S.region]; return new Terrain(new Track(parseRoad(S.road, R.half, R.road), S.heading), R, S.seed, S.walls); }
