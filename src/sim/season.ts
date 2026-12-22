// The championship: five rallies of two stages, seven rivals, damage that carries over, and a short service between stages.
import type { CarId } from './cars.ts';
import { rng } from './math.ts';
import type { RegionId } from './regions.ts';
import { STAGES } from './stages.ts';
import { TIMES } from './times.ts';

export type Level = 'relaxed' | 'close' | 'fierce';
export const LEVELS: Record<Level, { name: string; note: string; pace: number }> = {
  relaxed: { name: 'Relaxed', note: 'Rivals leave you room to make mistakes.', pace: 1.16 },
  close: { name: 'Close', note: 'A clean run puts you near the front.', pace: 1.03 },
  fierce: { name: 'Fierce', note: 'You will need to be quick everywhere.', pace: 0.985 },
};
export interface Rival {
  name: string;
  team: string;
  color: string;
  /** Small numbers are faster. */ pace: number;
  steady: number;
  loves: RegionId;
  hates: RegionId;
}
export const RIVALS: Rival[] = [
  { name: 'Ida Fennmark', team: 'Northline', color: '#37b6c4', pace: -0.03, steady: 0.009, loves: 'snow', hates: 'desert' },
  { name: 'Rafe Calloway', team: 'Dry Creek', color: '#d9632b', pace: -0.022, steady: 0.02, loves: 'desert', hates: 'snow' },
  { name: 'Oksana Brill', team: 'Halcyon', color: '#d8362a', pace: -0.014, steady: 0.012, loves: 'coast', hates: 'moor' },
  { name: 'Teo Marchetta', team: 'Marrowby', color: '#e8932f', pace: 0.0, steady: 0.024, loves: 'coast', hates: 'forest' },
  { name: 'Wren Aldous', team: 'Highfold', color: '#5f9350', pace: 0.012, steady: 0.012, loves: 'moor', hates: 'coast' },
  { name: 'Jonas Pell', team: 'Oakum', color: '#3d8f7a', pace: 0.028, steady: 0.018, loves: 'forest', hates: 'desert' },
  { name: 'Suri Adeyo', team: 'Tidewell', color: '#f2c230', pace: 0.045, steady: 0.03, loves: 'desert', hates: 'snow' },
];
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
export const ROUNDS: { region: RegionId; stages: string[] }[] = (['forest', 'coast', 'moor', 'desert', 'snow'] as RegionId[]).map(
  (region) => ({ region, stages: STAGES.filter((s) => s.region === region).map((s) => s.id) }),
);
export interface Wear {
  engine: number;
  steering: number;
  suspension: number;
  body: number;
}
export interface Season {
  seed: number;
  car: CarId;
  livery: number;
  level: Level;
  /** Which rally, and which of its two stages comes next. */ round: number;
  leg: number;
  wear: Wear;
  /** This rally's stage times: the player first, then the rivals. */ times: number[][];
  points: number[];
  history: { region: RegionId; order: number[]; totals: number[] }[];
  done: boolean;
  /** The car is waiting at service. */ stop?: boolean;
}
export const newSeason = (car: CarId, livery: number, level: Level, seed: number): Season => ({
  seed,
  car,
  livery,
  level,
  round: 0,
  leg: 0,
  wear: fresh(),
  times: [],
  points: Array(8).fill(0),
  history: [],
  done: false,
});
export const fresh = (): Wear => ({ engine: 0, steering: 0, suspension: 0, body: 0 });
export const stageOf = (s: Season) => STAGES.find((q) => q.id === ROUNDS[s.round].stages[s.leg])!;
/** Rival times come from the club-level computer driver in the same class of car, moved by each rival's own habits. */
export function rivalTimes(s: Season): number[] {
  const S = stageOf(s),
    base = TIMES[S.id][s.car][1] * LEVELS[s.level].pace;
  return RIVALS.map((r, i) => {
    const g = rng(s.seed * 97 + s.round * 1009 + s.leg * 331 + i * 7919),
      swing = (g() + g() + g() - 1.5) * 2 * r.steady,
      taste = r.loves === S.region ? -0.018 : r.hates === S.region ? 0.02 : 0,
      slip = g() < 0.05 ? 0.06 + g() * 0.14 : 0;
    return base * (1 + r.pace + swing + taste + slip);
  });
}
/** The slowest rival's time and a minute more. Retiring gives this, and no finish counts for more, so driving on is never worse. */
export const retireTime = (s: Season) => Math.max(...rivalTimes(s)) + 60;
/** Adds a finished stage. Returns true when it ended the rally. */
export function finishLeg(s: Season, time: number, wear: Wear): boolean {
  s.times.push([Math.min(time, retireTime(s)), ...rivalTimes(s)]);
  s.wear = { ...wear };
  if (s.leg + 1 < ROUNDS[s.round].stages.length) {
    s.leg++;
    s.stop = true;
    return false;
  }
  const totals = s.times[0].map((_, i) => s.times.reduce((a, l) => a + l[i], 0)),
    order = totals.map((_, i) => i).sort((a, b) => totals[a] - totals[b]);
  order.forEach((who, place) => {
    s.points[who] += POINTS[place];
  });
  s.history.push({ region: ROUNDS[s.round].region, order, totals });
  s.times = [];
  s.leg = 0;
  s.wear = fresh();
  if (s.round + 1 < ROUNDS.length) s.round++;
  else s.done = true;
  return true;
}
export const standings = (s: Season) => s.points.map((_, i) => i).sort((a, b) => s.points[b] - s.points[a] || a - b);
/** Minutes to mend each part completely, and how long the service lasts. */
export const MEND: Wear = { engine: 26, steering: 14, suspension: 18, body: 12 },
  SERVICE = 20;
export const cost = (k: keyof Wear, w: Wear) => Math.ceil(w[k] * MEND[k]);
/** Spends the service time on the chosen parts, in order; the last one may only be partly mended. */
export function service(w: Wear, parts: (keyof Wear)[]): Wear {
  const o = { ...w };
  let left = SERVICE;
  for (const k of parts) {
    const c = Math.min(left, w[k] * MEND[k]);
    o[k] = Math.max(0, w[k] - c / MEND[k]);
    left -= c;
  }
  return o;
}
export const medalTimes = (stage: string, car: CarId): [number, number, number] => {
  const [n, c, e] = TIMES[stage][car];
  const gold = e * 1.03,
    silver = Math.max(c * 1.06, gold * 1.04);
  return [gold, silver, Math.max(n * 1.24, silver * 1.1)];
};
/** 3 gold, 2 silver, 1 bronze, 0 none. */
export const medalFor = (stage: string, car: CarId, time: number) => {
  const m = medalTimes(stage, car);
  return time <= m[0] ? 3 : time <= m[1] ? 2 : time <= m[2] ? 1 : 0;
};
