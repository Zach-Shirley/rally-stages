// Measures how each car behaves on flat ground: launch, braking, cornering, handbrake turn, lift-off.
import { CARS, CAR_IDS, type CarId } from '../src/sim/cars.ts';
import {
  DT,
  EASY,
  RAW,
  axes,
  forwardSpeed,
  makeCar,
  place,
  speedOf,
  stepCar,
  type Assists,
  type CarState,
  type Input,
} from '../src/sim/car.ts';
import type { Region } from '../src/sim/regions.ts';
import type { SurfaceId } from '../src/sim/surfaces.ts';
import { Terrain } from '../src/sim/terrain.ts';
import { Track, parseRoad } from '../src/sim/track.ts';
const flat = (s: SurfaceId): Region => ({
  id: 'forest',
  name: '',
  blurb: '',
  road: s,
  off: s,
  half: 3000,
  ground: () => 0,
  hills: () => 0,
  grade: 1,
  soften: 1,
  ditch: 0,
  trees: () => 0,
  treeGap: 99,
});
const pads = new Map<SurfaceId, Terrain>();
const pad = (s: SurfaceId) => {
  let t = pads.get(s);
  if (!t) pads.set(s, (t = new Terrain(new Track(parseRoad('s1500', 500, s)), flat(s), 1)));
  return t;
};
const I = (o: Partial<Input> = {}): Input => ({ steer: 0, throttle: 0, brake: 0, hand: 0, ...o });
function run(c: CarState, T: Terrain, A: Assists, secs: number, f: (t: number) => Input, stop?: (t: number) => boolean) {
  let t = 0;
  for (; t < secs; t += DT) {
    stepCar(c, T, f(t), A);
    if (stop?.(t)) break;
  }
  return t;
}
const beta = (c: CarState) => {
  const a = axes(c);
  return (Math.atan2(c.vx * a.rx + c.vz * a.rz, forwardSpeed(c)) * 180) / Math.PI;
};
const only = process.argv[2] as CarId | undefined;
for (const s of ['gravel', 'tarmac', 'snow'] as SurfaceId[])
  for (const id of CAR_IDS) {
    if (only && id !== only) continue;
    const T = pad(s),
      fresh = (v = 0) => {
        const c = makeCar(id);
        place(c, T, 40);
        run(c, T, EASY, 0.6, () => I());
        if (v) {
          c.vz = -v;
          for (const w of c.wheels) w.spin = v / CARS[id].wheel;
          c.gear = 3;
        }
        return c;
      };
    let c = fresh();
    const y0 = c.py,
      t100 = run(
        c,
        T,
        EASY,
        30,
        () => I({ throttle: 1 }),
        () => forwardSpeed(c) > 27.8,
      );
    run(c, T, EASY, 25, () => I({ throttle: 1 }));
    const top = speedOf(c) * 3.6;
    c = fresh(27.8);
    let z = c.pz;
    run(
      c,
      T,
      EASY,
      12,
      () => I({ brake: 1 }),
      () => forwardSpeed(c) < 0.3,
    );
    const abs = z - c.pz;
    c = fresh(27.8);
    z = c.pz;
    run(
      c,
      T,
      RAW,
      12,
      () => I({ brake: 1 }),
      () => speedOf(c) < 0.3,
    );
    const lock = z - c.pz;
    const corner = (A: Assists, v: number, gas: number) => {
      c = fresh(v);
      let g = 0,
        n = 0,
        b = 0;
      const t = run(
        c,
        T,
        A,
        5,
        () => I({ steer: 1, throttle: gas }),
        (q) => {
          if (q > 2) {
            g += Math.abs(c.wy) * speedOf(c);
            b += beta(c);
            n++;
          }
          return Math.abs(beta(c)) > 100;
        },
      );
      return `${(g / n / 9.81).toFixed(2)}g slip ${(-b / n).toFixed(0)}° ${(speedOf(c) * 3.6).toFixed(0)}km/h${t < 4.9 ? ' SPUN ' + t.toFixed(1) : ''}`;
    };
    c = fresh(16);
    const h0 = Math.atan2(axes(c).bx, axes(c).bz);
    let most = 0;
    const th = run(
      c,
      T,
      EASY,
      4,
      (t) => I({ steer: 1, hand: t < 1 ? 1 : 0, throttle: t < 1 ? 0 : 1 }),
      () => {
        let d = Math.atan2(axes(c).bx, axes(c).bz) - h0;
        if (d > 0.3) d -= Math.PI * 2;
        most = Math.max(most, -d);
        return most > Math.PI * 0.94;
      },
    );
    console.log(
      `${s.padEnd(6)} ${id.padEnd(8)} ride ${y0.toFixed(2)} 0-100 ${t100.toFixed(1)}s top ${top.toFixed(0)}  stop ${abs.toFixed(0)}/${lock.toFixed(0)}m  | easy 20m/s ${corner(EASY, 20, 0.4)} | raw gas ${corner(RAW, 20, 0.6)} | raw lift ${corner(RAW, 24, 0)} | handbrake ${((most * 180) / Math.PI).toFixed(0)}° in ${th.toFixed(1)}s`,
    );
  }
