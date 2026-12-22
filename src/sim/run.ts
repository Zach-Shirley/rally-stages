// One attempt at a stage: countdown, clock, splits, and getting back on the road.
import { DT, axes, makeCar, place, speedOf, stepCar, type Assists, type CarState, type Input } from './car.ts';
import type { CarId } from './cars.ts';
import type { Weather } from './stages.ts';
import type { Terrain } from './terrain.ts';

export type Phase = 'countdown' | 'driving' | 'finished';
export const RECOVER_COST = 5,
  /** Metres per second after a recovery, so nobody is left spinning on a steep icy climb. */ ROLLING = 9;
export class Run {
  T: Terrain;
  car: CarState;
  phase: Phase = 'countdown';
  /** Seconds until the start. */ wait: number;
  time = 0;
  penalty = 0;
  splits: number[] = [];
  recoveries = 0;
  topSpeed = 0;
  private bad = 0;
  private furthest = 0;
  private left = 0;
  private pulse = { up: false, down: false };
  constructor(T: Terrain, car: CarId, w: Weather, wait = 3) {
    this.T = T;
    this.wait = wait;
    this.car = makeCar(car);
    this.car.wet = w.wet;
    place(this.car, T, T.track.start - 3);
    this.furthest = this.car.s;
  }
  get total() {
    return this.time + this.penalty;
  }
  /** Where the splits are measured. */
  get marks() {
    const { start, finish } = this.T.track;
    return [1 / 3, 2 / 3].map((k) => start + (finish - start) * k);
  }
  /** Moves real time forward in fixed steps, so the result never depends on the frame rate. */
  advance(dt: number, inp: Input, A: Assists) {
    if (inp.up) this.pulse.up = true;
    if (inp.down) this.pulse.down = true;
    this.left += Math.min(dt, 0.1);
    while (this.left >= DT - 1e-9) {
      this.left -= DT;
      this.step({ ...inp, ...this.pulse }, A);
      this.pulse.up = this.pulse.down = false;
    }
  }
  step(inp: Input, A: Assists) {
    const c = this.car,
      t = this.T.track;
    if (this.phase === 'countdown') {
      this.wait -= DT;
      if (this.wait > 0) {
        stepCar(c, this.T, { steer: inp.steer, throttle: 0, brake: 0, hand: 1 }, A);
        c.rpm = Math.max(c.rpm, 1000 + inp.throttle * 4200);
        return;
      }
      this.phase = 'driving';
    }
    if (this.phase === 'finished') {
      stepCar(
        c,
        this.T,
        { steer: inp.steer, throttle: 0, brake: speedOf(c) > 1 && c.gear > 0 ? 0.6 : 0, hand: speedOf(c) < 2 ? 1 : 0 },
        A,
      );
      return;
    }
    if (inp.recover) {
      this.recover();
      return;
    }
    stepCar(c, this.T, inp, A);
    this.time += DT;
    this.topSpeed = Math.max(this.topSpeed, speedOf(c));
    const m = this.marks;
    if (this.splits.length < 2 && c.s >= m[this.splits.length]) this.splits.push(this.total);
    if (Math.abs(c.lat) < 8) this.furthest = Math.max(this.furthest, c.s);
    if (c.s >= t.finish) {
      this.phase = 'finished';
      return;
    }
    const R = axes(c),
      lost = R.uy < 0.25 && speedOf(c) < 4 ? 1 : Math.abs(c.lat) > 34 ? 0.6 : 0;
    this.bad = lost ? this.bad + DT * lost : 0;
    if (this.bad > 1.2 || c.py < this.T.height(c.px, c.pz) - 3) this.recover();
  }
  /** Puts the car back on the road where it left, for a time penalty. */
  recover() {
    if (this.phase !== 'driving' || (this.time < 4 && this.car.s < this.T.track.start + 15 && Math.abs(this.car.lat) < 4)) return;
    const s = Math.min(Math.max(this.T.track.start, this.car.s), this.furthest) - 4;
    place(this.car, this.T, Math.max(this.T.track.start - 3, s), 0, ROLLING);
    this.penalty += RECOVER_COST;
    this.recoveries++;
    this.bad = 0;
  }
}
