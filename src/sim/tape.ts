// Records a drive for replays, and packs a small version of it for ghosts.
import { axes, makeCar, type CarState } from './car.ts';
import { CARS, type CarId } from './cars.ts';
import { clamp, lerp } from './math.ts';
import { SURFACES, SURFACE_IDS } from './surfaces.ts';

const RATE = 30,
  WIDTH = 36;
export class Tape {
  car: CarId;
  data: number[] = [];
  frames = 0;
  private dents: CarState['damage']['dents'] = [];
  constructor(car: CarId) {
    this.car = car;
  }
  get length() {
    return Math.max(0, (this.frames - 1) / RATE);
  }
  /** Call often; it keeps thirty pictures of the car each second. */
  record(c: CarState, time: number) {
    if (time < this.frames / RATE || this.frames > RATE * 900) return;
    const row = [
      c.px,
      c.py,
      c.pz,
      c.qx,
      c.qy,
      c.qz,
      c.qw,
      c.vx,
      c.vy,
      c.vz,
      c.wy,
      c.steer,
      c.throttle,
      c.brake,
      c.gear,
      c.rpm,
      c.s,
      c.lat,
      c.hit,
      c.damage.dents.length,
    ];
    for (const w of c.wheels)
      row.push(w.squash, w.spin, w.slip, w.onGround ? w.slipY + 100 * (1 + SURFACE_IDS.indexOf(w.surface.id)) : 0);
    while (this.frames <= time * RATE) {
      this.data.push(...row);
      this.frames++;
    }
    this.dents = c.damage.dents;
  }
  /** Sets `c` to how the car was at time `t`. */
  show(c: CarState, t: number, dt: number) {
    if (!this.frames) return;
    const f = clamp(t * RATE, 0, this.frames - 1.001),
      i = Math.floor(f),
      k = this.frames > 1 ? f - i : 0,
      a = i * WIDTH,
      b = Math.min(this.frames - 1, i + 1) * WIDTH,
      D = this.data,
      jump = Math.hypot(D[b] - D[a], D[b + 2] - D[a + 2]) > 6,
      q = (n: number) => (jump ? D[a + n] : lerp(D[a + n], D[b + n], k));
    c.px = q(0);
    c.py = q(1);
    c.pz = q(2);
    const s = D[a + 3] * D[b + 3] + D[a + 4] * D[b + 4] + D[a + 5] * D[b + 5] + D[a + 6] * D[b + 6] < 0 ? -1 : 1,
      r = (n: number) => (jump ? D[a + n] : lerp(D[a + n], D[b + n] * s, k));
    c.qx = r(3);
    c.qy = r(4);
    c.qz = r(5);
    c.qw = r(6);
    const l = 1 / Math.hypot(c.qx, c.qy, c.qz, c.qw);
    c.qx *= l;
    c.qy *= l;
    c.qz *= l;
    c.qw *= l;
    c.vx = q(7);
    c.vy = q(8);
    c.vz = q(9);
    c.wy = q(10);
    c.steer = q(11);
    c.throttle = q(12);
    c.brake = q(13);
    c.gear = D[a + 14];
    c.rpm = q(15);
    c.s = q(16);
    c.lat = q(17);
    c.hit = q(18);
    c.damage.dents = this.dents.slice(0, D[a + 19]);
    const S = CARS[this.car],
      R = axes(c),
      top = S.cg - S.wheel + 0.02 + S.travel * 0.42,
      back = S.base - S.front;
    c.wheels.forEach((w, n) => {
      const o = a + 20 + n * 4,
        g = D[o + 3];
      w.squash = q(20 + n * 4);
      w.spin = q(21 + n * 4);
      w.slip = q(22 + n * 4);
      w.onGround = g !== 0;
      const id = Math.round(g / 100) - 1;
      w.surface = SURFACES[SURFACE_IDS[Math.max(0, id)]];
      w.slipY = g ? g - 100 * (id + 1) : 0;
      w.angle = (w.angle + w.spin * dt) % (Math.PI * 2);
      const x = (n % 2 ? 0.5 : -0.5) * S.track,
        y = -(top - w.squash),
        z = n < 2 ? -S.front : back;
      w.x = c.px + R.rx * x + R.ux * y + R.bx * z;
      w.y = c.py + R.ry * x + R.uy * y + R.by * z;
      w.z = c.pz + R.rz * x + R.uz * y + R.bz * z;
    });
  }
  /** Fifteen poses a second, squeezed into text for the browser's storage. */
  pack(): string {
    const n = Math.floor((this.frames + 1) / 2),
      out = new Int16Array(n * 8),
      D = this.data,
      x0 = D[0],
      y0 = D[1],
      z0 = D[2];
    for (let i = 0; i < n; i++) {
      const a = i * 2 * WIDTH;
      out[i * 8] = Math.round((D[a] - x0) * 8);
      out[i * 8 + 1] = Math.round((D[a + 1] - y0) * 64);
      out[i * 8 + 2] = Math.round((D[a + 2] - z0) * 8);
      for (let q = 0; q < 4; q++) out[i * 8 + 3 + q] = Math.round(D[a + 3 + q] * 32000);
      out[i * 8 + 7] = Math.round(D[a + 16] * 5);
    }
    const b = new Uint8Array(out.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return `${this.car}|${x0.toFixed(3)}|${y0.toFixed(3)}|${z0.toFixed(3)}|${btoa(s)}`;
  }
}
/** A faster drive to chase: position and direction only. */
export class Ghost {
  car: CarId;
  state: CarState;
  private a: Int16Array;
  private o: number[];
  length: number;
  constructor(text: string) {
    const [car, x, y, z, b] = text.split('|'),
      s = atob(b),
      u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    if (!(car in CARS) || u.length % 16) throw new Error('Bad ghost');
    this.car = car as CarId;
    this.a = new Int16Array(u.buffer);
    this.o = [+x, +y, +z];
    this.state = makeCar(this.car);
    this.length = this.a.length / 8 / 15;
  }
  show(t: number, dt: number): CarState {
    const c = this.state,
      n = this.a.length / 8,
      f = clamp(t * 15, 0, n - 1.001),
      i = Math.floor(f),
      k = f - i,
      a = i * 8,
      b = Math.min(n - 1, i + 1) * 8,
      A = this.a,
      far = Math.hypot(A[b] - A[a], A[b + 2] - A[a + 2]) > 8 * 9,
      q = (m: number) => (far ? A[a + m] : lerp(A[a + m], A[b + m], k));
    c.px = this.o[0] + q(0) / 8;
    c.py = this.o[1] + q(1) / 64;
    c.pz = this.o[2] + q(2) / 8;
    let d = 0;
    for (let m = 3; m < 7; m++) d += A[a + m] * A[b + m];
    const s = d < 0 ? -1 : 1,
      r = (m: number) => (far ? A[a + m] : lerp(A[a + m], A[b + m] * s, k)),
      l = 1 / (Math.hypot(r(3), r(4), r(5), r(6)) || 1);
    c.qx = r(3) * l;
    c.qy = r(4) * l;
    c.qz = r(5) * l;
    c.qw = r(6) * l;
    c.s = q(7) / 5;
    const v = (Math.hypot(A[b] - A[a], A[b + 2] - A[a + 2]) / 8) * 15;
    for (const w of c.wheels) {
      w.squash = CARS[this.car].travel * 0.42;
      w.angle += (v / CARS[this.car].wheel) * dt;
    }
    return c;
  }
  /** When the ghost passed a point along the road. */
  timeAt(s: number) {
    const n = this.a.length / 8;
    let lo = 0,
      hi = n - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.a[m * 8 + 7] / 5 < s) lo = m + 1;
      else hi = m;
    }
    return lo / 15;
  }
}
