// Everything kept between visits, in this browser only.
import { CARS, CAR_IDS, type CarId } from '../sim/cars.ts';
import { EASY, RAW, type Assists } from '../sim/car.ts';
import { medalFor, type Season } from '../sim/season.ts';

export type Help = 'full' | 'some' | 'none';
export interface Settings {
  quality: 'auto' | 'low' | 'medium' | 'high';
  help: Help;
  gears: 'auto' | 'manual';
  volume: number;
  music: number;
  voice: boolean;
  ahead: number;
  units: 'kmh' | 'mph';
  shake: boolean;
  ghost: boolean;
  steer: number;
}
export interface Best {
  time: number;
  medal: number;
  splits: number[];
}
export interface SaveData {
  v: 1;
  settings: Settings;
  best: Record<string, Partial<Record<CarId, Best>>>;
  car: CarId;
  livery: Partial<Record<CarId, number>>;
  camera: number;
  season: Season | null;
  titles: Record<string, number>;
  tips: boolean;
  runs: number;
}
const KEY = 'rally-stages:save',
  GHOST = 'rally-stages:ghost:';
export const HELP: Record<Help, { name: string; note: string; a: Assists }> = {
  full: { name: 'Full', note: 'Helps you catch slides and stops the wheels from locking or spinning.', a: EASY },
  some: {
    name: 'Some',
    note: 'Keeps the brake and throttle help. Catching slides is mostly up to you.',
    a: { counter: 0.5, abs: true, traction: true, auto: true, stability: 0.35 },
  },
  none: { name: 'None', note: 'Just you, the pedals and the wheel.', a: RAW },
};
const blank = (): SaveData => ({
  v: 1,
  settings: {
    quality: 'auto',
    help: 'full',
    gears: 'auto',
    volume: 0.7,
    music: 0.5,
    voice: true,
    ahead: 1,
    units: 'kmh',
    shake: true,
    ghost: true,
    steer: 1,
  },
  best: {},
  car: 'pip',
  livery: {},
  camera: 0,
  season: null,
  titles: {},
  tips: true,
  runs: 0,
});
export class Save {
  data: SaveData = blank();
  /** False when the browser will not store anything. */ works = true;
  constructor() {
    try {
      const t = localStorage.getItem(KEY);
      if (t) {
        const d = JSON.parse(t),
          b = blank();
        if (d?.v === 1)
          this.data = {
            ...b,
            ...d,
            settings: { ...b.settings, ...d.settings },
            best: d.best && typeof d.best === 'object' ? d.best : {},
            car: d.car in CARS ? d.car : 'pip',
          };
      }
    } catch {
      this.data = blank();
    }
    this.store();
    if (this.data.season && (!(this.data.season.car in CARS) || !Array.isArray(this.data.season.points))) this.data.season = null;
    if (!this.open(this.data.car)) this.data.car = 'pip';
  }
  store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
      this.works = true;
    } catch {
      this.works = false;
    }
  }
  get stars() {
    return Object.values(this.data.best).reduce((a, s) => a + Math.max(0, ...Object.values(s).map((b) => b?.medal ?? 0)), 0);
  }
  open(c: CarId) {
    return this.stars >= CARS[c].unlock;
  }
  bestOf(stage: string): (Best & { car: CarId }) | null {
    let o: (Best & { car: CarId }) | null = null;
    for (const c of CAR_IDS) {
      const b = this.data.best[stage]?.[c];
      if (b && (!o || b.time < o.time)) o = { ...b, car: c };
    }
    return o;
  }
  /** Stores a time. Returns whether it is a new record for this car, and any cars it unlocked. */
  finish(
    stage: string,
    car: CarId,
    time: number,
    splits: number[],
    ghost: string,
  ): { record: boolean; medal: number; opened: CarId[] } {
    const was = CAR_IDS.filter((c) => this.open(c)),
      row = (this.data.best[stage] ??= {}),
      old = row[car],
      medal = medalFor(stage, car, time),
      record = !old || time < old.time;
    if (record) {
      row[car] = { time, medal: Math.max(medal, old?.medal ?? 0), splits };
      try {
        localStorage.setItem(`${GHOST}${stage}:${car}`, ghost);
      } catch {
        /* storage is full: the time still counts */
      }
    }
    this.data.runs++;
    this.store();
    return { record, medal, opened: CAR_IDS.filter((c) => this.open(c) && !was.includes(c)) };
  }
  ghost(stage: string, car: CarId): string | null {
    try {
      return localStorage.getItem(`${GHOST}${stage}:${car}`);
    } catch {
      return null;
    }
  }
  wipe() {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('rally-stages:')) localStorage.removeItem(k);
    } catch {
      /* nothing stored */
    }
    this.data = blank();
    this.store();
  }
}
