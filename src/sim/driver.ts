// A computer driver that uses the same steering wheel and pedals as the player.
import { CARS } from './cars.ts';
import { EASY, GRAVITY, axes, forwardSpeed, type Assists, type CarState, type Input } from './car.ts';
import { clamp, lerp, noise, smooth, toward, wrap } from './math.ts';
import { SURFACES, SURFACE_IDS } from './surfaces.ts';
import type { Terrain } from './terrain.ts';

export interface Skill {
  name: string;
  /** Share of the available grip this driver dares to use. */ pace: number;
  /** Seconds between seeing and doing. */ delay: number;
  /** How far the hands wander. */ wander: number;
  /** Steers with keys: full left, straight or full right. */ keys?: boolean;
}
export const SKILLS: Record<'novice' | 'club' | 'expert' | 'keys', Skill> = {
  novice: { name: 'novice', pace: 0.6, delay: 0.2, wander: 0.2 },
  club: { name: 'club', pace: 0.76, delay: 0.12, wander: 0.1 },
  expert: { name: 'expert', pace: 0.87, delay: 0.05, wander: 0.03 },
  keys: { name: 'keys', pace: 0.7, delay: 0.15, wander: 0.08, keys: true },
};
/** The line through each corner and the speed it can take. */
export class Line {
  off: Float64Array;
  curve: Float64Array;
  speed: Float64Array;
  constructor(T: Terrain, car: CarState, pace: number, wet = 0) {
    const t = T.track,
      n = t.n,
      S = CARS[car.spec],
      o = (this.off = new Float64Array(n)),
      X = new Float64Array(n),
      Z = new Float64Array(n),
      room = Float64Array.from(t.half, (h) => Math.max(0.2, h - S.size[0] / 2 - 0.35));
    const put = (i: number) => {
      X[i] = t.x[i] + Math.cos(t.h[i]) * o[i];
      Z[i] = t.z[i] + Math.sin(t.h[i]) * o[i];
    };
    for (let i = 0; i < n; i++) put(i);
    // Pull the line straight like a string, inside the road; wide steps first, then fine ones
    for (const g of [24, 12, 6, 3])
      for (let pass = 0; pass < 60; pass++)
        for (let i = g; i < n - g; i++) {
          const mx = (X[i - g] + X[i + g]) / 2,
            mz = (Z[i - g] + Z[i + g]) / 2,
            want = (mx - t.x[i]) * Math.cos(t.h[i]) + (mz - t.z[i]) * Math.sin(t.h[i]);
          o[i] = clamp(lerp(o[i], want, 0.7), -room[i], room[i]);
          put(i);
        }
    this.curve = new Float64Array(n);
    const d = 6;
    for (let i = d; i < n - d; i++) {
      const a = Math.atan2(X[i] - X[i - d], -(Z[i] - Z[i - d])),
        b = Math.atan2(X[i + d] - X[i], -(Z[i + d] - Z[i]));
      this.curve[i] = wrap(b - a) / Math.hypot((X[i + d] - X[i - d]) / 2, (Z[i + d] - Z[i - d]) / 2);
    }
    const v = (this.speed = new Float64Array(n)),
      grip = (i: number) => {
        const s = SURFACES[SURFACE_IDS[t.surf[i]]];
        return s.grip * (1 - s.wet * wet) * pace;
      };
    for (let i = 0; i < n; i++) {
      const g = grip(i) * GRAVITY,
        k = Math.abs(this.curve[i]);
      v[i] = Math.min(75, Math.sqrt(g / Math.max(k, 1e-4)));
      const e = 9,
        a = Math.max(0, i - e),
        b = Math.min(n - 1, i + e),
        drop = (2 * t.y[i] - t.y[a] - t.y[b]) / (e * e); // positive over a crest
      if (drop > 0.002) {
        let bend = 0;
        for (let q = i; q < Math.min(n, i + 45); q++) bend = Math.max(bend, Math.abs(this.curve[q]));
        v[i] = Math.min(v[i], Math.sqrt((GRAVITY * lerp(1.9, 0.75, smooth(0.004, 0.02, bend)) * lerp(0.75, 1, pace)) / drop));
      }
    }
    for (let i = n - 2; i >= 0; i--) {
      const slope = t.y[i + 1] - t.y[i],
        a = Math.max(0.08, grip(i) * 0.82 + slope) * GRAVITY;
      v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * a));
    }
  }
}
export class Driver {
  skill: Skill;
  line: Line;
  private T: Terrain;
  private t = 0;
  private queue: { t: number; i: Input }[] = [];
  private seed: number;
  private now: Input = { steer: 0, throttle: 0, brake: 0, hand: 0 };
  private next = 0;
  private stuck = 0;
  private back = 0;
  private jams = 0;
  private best = 0;
  private lost = 0;
  private wheel = 0;
  /** Countersteer the car will not add by itself. */ private own: number;
  constructor(T: Terrain, car: CarState, skill: Skill, seed = 1, wet = 0, assists: Assists = EASY) {
    this.T = T;
    this.own = 0.95 - assists.counter;
    this.skill = skill;
    this.seed = seed;
    this.line = new Line(T, car, skill.pace, wet);
  }
  drive(c: CarState, dt: number): Input {
    this.t += dt;
    this.next -= dt;
    if (this.next <= 0) {
      this.next = 1 / 60;
      this.queue.push({ t: this.t + this.skill.delay, i: this.think(c) });
    }
    while (this.queue.length && this.queue[0].t <= this.t) this.now = this.queue.shift()!.i;
    if (this.now.recover) {
      // One request, not one for every step until the next thought
      this.now = { ...this.now, recover: false };
      return { ...this.now, recover: true };
    }
    if (!this.skill.keys) return this.now; // keys pass through the same easing as the player's
    const want = this.now.steer,
      key = Math.abs(want) > 0.12 && (want - this.wheel) * Math.sign(want) > 0 ? Math.sign(want) : 0; // tapping holds the wheel part-way
    this.wheel = toward(this.wheel, key, dt * (key === 0 || key !== Math.sign(this.wheel) ? 7.5 : 4.2));
    return { ...this.now, steer: this.wheel };
  }
  private think(c: CarState): Input {
    const L = this.line,
      t = this.T.track,
      vf = forwardSpeed(c),
      v = Math.hypot(c.vx, c.vz),
      S = CARS[c.spec],
      o: Input = { steer: 0, throttle: 0, brake: 0, hand: 0 };
    // Back out of trouble
    if (this.back > 0) {
      this.back -= 1 / 60;
      const p = t.point(c.s + 6),
        R = axes(c),
        side = (p.x - c.px) * R.rx + (p.z - c.pz) * R.rz;
      o.brake = 1;
      o.steer = -Math.sign(side || 1);
      return o;
    }
    this.stuck = Math.abs(vf) < 0.8 && this.t > 3 ? this.stuck + 1 / 60 : Math.max(0, this.stuck - 1 / 20);
    if (this.stuck > 1.2) {
      this.stuck = 0;
      this.back = 1.6;
      this.jams++;
    }
    if (c.s > this.best + 12) {
      this.best = c.s;
      this.jams = 0;
      this.lost = 0;
    }
    this.lost += 1 / 60;
    if (this.jams > 2 || this.lost > 22) {
      this.jams = 0;
      this.lost = 0;
      o.recover = true;
      return o;
    }
    const seen = clamp(c.s + v * this.skill.delay, 0, t.n - 2),
      ahead = 4.5 + v * 0.42,
      at = Math.min(t.n - 2, seen + ahead),
      off = t.sample(L.off, at) + noise(this.t * 0.45, this.seed * 7.7, 5) * this.skill.wander * 2.2,
      p = t.point(at, off),
      R = axes(c);
    const head = Math.atan2(-R.bx, R.bz),
      dir = v > 3 && vf > 0 ? Math.atan2(c.vx, -c.vz) : head,
      to = Math.atan2(p.x - c.px, -(p.z - c.pz)),
      e = wrap(to - dir),
      slip = wrap(dir - head);
    // Bend needed to reach the aim point, plus enough to swing the nose
    const bend = (2 * Math.sin(e)) / ahead,
      need = Math.atan(bend * S.base) + e * 1.15,
      limit = lerp(S.lock, 0.42, smooth(3, 8, v));
    const swing = v * bend + c.wy;
    const slide =
      v > 3 && vf > 0
        ? clamp(Math.atan2(c.vx * R.rx + c.vz * R.rz - c.wy * S.front, Math.max(2, vf)), -0.7, 0.7) * this.own * smooth(3, 9, v)
        : 0;
    o.steer = clamp((need + slide + clamp(swing * (this.own > 0.3 ? 0.3 : 0.16), -0.3, 0.3)) / limit, -1, 1); // `swing` is how much more the car should be turning
    if (vf < 1 && Math.abs(wrap(to - head)) > 1.2) o.steer = Math.sign(e);
    let want = t.sample(L.speed, Math.min(t.n - 2, seen + v * 0.12));
    const wide = Math.abs(c.lat) - t.sample(t.half, c.s);
    if (wide > 0) want = Math.min(want, lerp(18, 7, clamp(wide / 6, 0, 1)));
    want *= 1 - 0.5 * smooth(0.5, 1.1, Math.abs(slip));
    const d = want - v;
    if (d > 0) o.throttle = clamp(d * 0.5 + 0.25, 0, 1) * (1 - 0.55 * smooth(0.18, 0.55, Math.abs(slip)));
    else if (d < -0.6) o.brake = clamp(-d * 0.35, 0, 1) * (1 - 0.7 * smooth(0.15, 0.5, Math.abs(slip)));
    if (c.air > 0.1) {
      o.brake = 0;
      o.steer *= 0.3;
    }
    // Feather the pedals at the limit, as a person learns to
    const grip = Math.max(...c.wheels.map((w) => (w.onGround ? w.slip : 0)));
    if (grip > 1.15 && (v > 11 || Math.abs(slip) > 0.15)) {
      const ease = 1 - 0.7 * smooth(1.15, 2, grip);
      o.brake *= ease;
      o.throttle *= ease;
    }
    if (this.skill.keys) {
      o.throttle = o.throttle > 0.4 ? 1 : 0;
      o.brake = o.brake > 0.35 ? 1 : 0;
    }
    return o;
  }
}
