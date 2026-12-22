// The car: a rigid body on four sprung wheels. Each tyre makes its own grip from slip, load and ground.
import { CARS, type CarId, type CarSpec } from './cars.ts';
import { clamp, lerp, noise, smooth, toward } from './math.ts';
import { SURFACES, curve, type Surface } from './surfaces.ts';
import type { Ground, Terrain } from './terrain.ts';

export const DT = 1 / 240,
  GRAVITY = 9.81;
export interface Input {
  steer: number;
  throttle: number;
  brake: number;
  hand: number;
  up?: boolean;
  down?: boolean;
  recover?: boolean;
}
export interface Assists {
  /** Turns the wheels toward the slide for you. */ counter: number;
  abs: boolean;
  traction: boolean;
  auto: boolean;
  /** Calms a spin. */ stability: number;
}
export const EASY: Assists = { counter: 0.85, abs: true, traction: true, auto: true, stability: 1 };
export const RAW: Assists = { counter: 0.2, abs: false, traction: false, auto: true, stability: 0 };
export interface Wheel {
  spin: number;
  angle: number;
  /** Spring squash in metres. */ squash: number;
  load: number;
  onGround: boolean;
  /** Combined slip, 1 at the peak of grip. */ slip: number;
  slipX: number;
  slipY: number;
  surface: Surface;
  x: number;
  y: number;
  z: number;
  flat: boolean;
  burst: number;
}
export interface Damage {
  engine: number;
  steering: number;
  suspension: number;
  body: number;
  /** Where the shell was last hit, for the drawing code. */ dents: { x: number; y: number; z: number; d: number }[];
}
export interface CarState {
  spec: CarId;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  /** Turning speed about the car's own right, up and back axes. */ wx: number;
  wy: number;
  wz: number;
  steer: number;
  gear: number;
  rpm: number;
  boost: number;
  shift: number;
  throttle: number;
  brake: number;
  hand: number;
  wheels: Wheel[];
  damage: Damage;
  air: number;
  hit: number;
  s: number;
  lat: number;
  wet: number;
}
const g0: Ground = { h: 0, nx: 0, ny: 1, nz: 0 };
export function makeCar(id: CarId): CarState {
  const w = (): Wheel => ({
    spin: 0,
    angle: 0,
    squash: 0,
    load: 0,
    onGround: false,
    slip: 0,
    slipX: 0,
    slipY: 0,
    surface: SURFACES.gravel,
    x: 0,
    y: 0,
    z: 0,
    flat: false,
    burst: 0,
  });
  return {
    spec: id,
    px: 0,
    py: 0,
    pz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    steer: 0,
    gear: 1,
    rpm: 900,
    boost: 0,
    shift: 0,
    throttle: 0,
    brake: 0,
    hand: 0,
    wheels: [w(), w(), w(), w()],
    damage: { engine: 0, steering: 0, suspension: 0, body: 0, dents: [] },
    air: 0,
    hit: 0,
    s: 0,
    lat: 0,
    wet: 0,
  };
}
/** Rows of the rotation matrix, so R * (right, up, back) gives world directions. */
export function axes(c: CarState) {
  const { qx: x, qy: y, qz: z, qw: w } = c;
  return {
    rx: 1 - 2 * (y * y + z * z),
    ry: 2 * (x * y + z * w),
    rz: 2 * (x * z - y * w),
    ux: 2 * (x * y - z * w),
    uy: 1 - 2 * (x * x + z * z),
    uz: 2 * (y * z + x * w),
    bx: 2 * (x * z + y * w),
    by: 2 * (y * z - x * w),
    bz: 1 - 2 * (x * x + y * y),
  };
}
export const speedOf = (c: CarState) => Math.hypot(c.vx, c.vy, c.vz);
export const forwardSpeed = (c: CarState) => {
  const a = axes(c);
  return -(c.vx * a.bx + c.vy * a.by + c.vz * a.bz);
};
/** Engine torque at full throttle. */
function pull(S: CarSpec, rpm: number, boost: number) {
  const t = rpm / S.peak,
    shape = t < 1 ? 0.45 + 0.55 * Math.sin((t * Math.PI) / 2) : 1 - 0.42 * ((rpm - S.peak) / (S.redline - S.peak)) ** 2;
  return S.torque * Math.max(0, shape) * (S.lag ? lerp(0.5, 1, boost) : 1) * smooth(S.redline + 250, S.redline - 50, rpm);
}

/** Puts the car on the road, facing along it. */
export function place(c: CarState, T: Terrain, s: number, lat = 0, v = 0) {
  const p = T.track.point(s, lat),
    S = CARS[c.spec],
    a = -p.h;
  c.px = p.x;
  c.pz = p.z;
  c.py = T.height(p.x, p.z) + S.cg + 0.05;
  const e = 1.5,
    f = T.height(p.x + Math.sin(p.h) * e, p.z - Math.cos(p.h) * e),
    r = T.height(p.x - Math.sin(p.h) * e, p.z + Math.cos(p.h) * e),
    pitch = Math.atan2(f - r, 2 * e),
    cy = Math.cos(a / 2),
    sy = Math.sin(a / 2),
    cp = Math.cos(pitch / 2),
    sp = Math.sin(pitch / 2);
  c.qw = cy * cp;
  c.qx = cy * sp;
  c.qy = sy * cp;
  c.qz = -sy * sp;
  c.vx = c.vy = c.vz = c.wx = c.wy = c.wz = 0;
  c.gear = 1;
  c.rpm = 900;
  c.steer = 0;
  c.shift = 0;
  c.s = s;
  c.lat = lat;
  c.air = 0;
  c.boost = 0;
  for (const w of c.wheels) {
    w.spin = 0;
    w.squash = S.travel * 0.4;
    w.slip = 0;
  }
  if (v) {
    const R = axes(c);
    c.vx = -R.bx * v;
    c.vy = -R.by * v;
    c.vz = -R.bz * v;
    for (const w of c.wheels) w.spin = v / S.wheel;
  }
}

export function stepCar(c: CarState, T: Terrain, inp: Input, A: Assists): void {
  const S = CARS[c.spec],
    R = axes(c),
    m = S.mass,
    dt = DT,
    D = c.damage;
  c.hit *= 0.96;
  const vF = -(c.vx * R.bx + c.vy * R.by + c.vz * R.bz),
    vR = c.vx * R.rx + c.vy * R.ry + c.vz * R.rz,
    speed = Math.hypot(vF, vR),
    back = S.base - S.front;
  const proj = T.track.project(c.px, c.pz, c.s, 30);
  c.s = proj.s;
  c.lat = proj.lat;

  // --- Controls. The steering limit follows what the front tyres can use at this speed.
  const front = c.wheels[0].surface,
    slide = speed > 2 ? Math.atan2(vR + c.wy * -S.front, Math.max(2, Math.abs(vF))) * (vF > 0 ? 1 : 0) : 0;
  const useful = Math.atan(front.slipY * 1.35) + Math.atan((S.base * front.grip * GRAVITY) / Math.max(20, speed * speed));
  const into = Math.max(0, Math.sign(inp.steer) * slide) * (1 - A.counter); // steering into a slide may use the rest of the lock
  const limit = into + Math.min(S.lock, lerp(S.lock, useful, smooth(3, 14, speed)), lerp(S.lock, 0.44, smooth(3, 7, speed))); // full lock is for walking pace and handbrake turns
  const yank = smooth(0.2, 0.8, c.hand);
  let want =
    inp.steer * lerp(Math.min(S.lock, limit), S.lock, yank) +
    clamp(slide, -0.7, 0.7) * A.counter * smooth(3, 9, speed) * (1 - yank);
  if (A.counter > 0.4 && vF > 3) {
    // Help keeps the front tyres near their best angle instead of scrubbing sideways past it
    const best = lerp(0.6, Math.atan(front.slipY) * 1.45, smooth(3, 8, speed)) + yank;
    want = clamp(want, slide - best, slide + best);
  }
  want = clamp(want + D.steering * 0.045 * Math.sin(c.s * 0.05 + 1), -S.lock, S.lock);
  c.steer = toward(c.steer, want, (A.counter > 0.5 ? 3.4 : 2.9) * dt);
  c.throttle = toward(c.throttle, inp.throttle, 9 * dt);
  c.brake = toward(c.brake, inp.brake, 9 * dt);
  c.hand = inp.hand;

  // --- Gearbox
  let ratio = c.gear > 0 ? S.gears[c.gear - 1] * S.final : c.gear < 0 ? -S.gears[0] * S.final * 1.05 : 0;
  const dw = S.drive === 'fwd' ? [0, 1] : S.drive === 'rwd' ? [2, 3] : [0, 1, 2, 3];
  const mean = dw.reduce((a, i) => a + c.wheels[i].spin, 0) / dw.length,
    geared = Math.abs(mean * ratio) * 9.549;
  c.shift = Math.max(0, c.shift - dt);
  const launch = lerp(1100, S.peak * 0.72, c.throttle) * smooth(9, 2, Math.abs(vF));
  c.rpm = toward(c.rpm, Math.max(950, geared, c.shift > 0 ? c.rpm : launch), 26000 * dt);
  if (A.auto) {
    if (c.shift <= 0 && c.gear > 0) {
      const road = (Math.abs(vF) / S.wheel) * ratio * 9.549;
      if (c.rpm > S.redline * 0.955 && road > S.redline * 0.72 && c.gear < S.gears.length) gear(c, c.gear + 1);
      else if (c.gear > 1 && (road * S.gears[c.gear - 2]) / S.gears[c.gear - 1] < S.peak * lerp(0.8, 1.06, c.throttle))
        gear(c, c.gear - 1);
    }
    if (c.gear > 0 && inp.brake > 0.3 && inp.throttle < 0.1 && vF < 0.7) gear(c, -1);
    else if (c.gear < 0 && inp.throttle > 0.1 && vF > -1.2) gear(c, 1);
  } else {
    if (inp.up && c.gear < S.gears.length) gear(c, c.gear < 0 ? 1 : c.gear + 1);
    if (inp.down && c.gear > -1) gear(c, c.gear === 1 ? -1 : c.gear - 1);
  }
  const reversing = c.gear < 0;
  let gas = reversing && A.auto ? c.brake : c.throttle,
    stop = reversing && A.auto ? c.throttle : c.brake;
  ratio = c.gear > 0 ? S.gears[c.gear - 1] * S.final : -S.gears[0] * S.final * 1.05;
  if (S.lag) c.boost = toward(c.boost, gas * smooth(S.peak * 0.35, S.peak * 0.75, c.rpm), (gas > 0.5 ? 1 / S.lag : 3) * dt);
  if (A.traction && !reversing) {
    let s = 0;
    for (const i of dw) if (c.wheels[i].onGround && c.wheels[i].slipX > 0.25) s = Math.max(s, c.wheels[i].slip);
    const ease = 0.45 * smooth(0.05, 0.3, Math.abs(Math.atan2(vR, Math.max(3, vF))));
    gas *=
      1 -
      lerp(0.25, 0.85, Math.max(smooth(4, 11, speed), smooth(0.12, 0.3, Math.abs(Math.atan2(vR, Math.max(2, vF)))))) *
        smooth(1.1 - ease, 2.2 - 1.6 * ease, s); // gentler when slow, or full lock would leave the car crawling
  }
  let engine = c.shift > 0 ? 0 : gas * pull(S, c.rpm, c.boost) * (1 - D.engine * 0.42);
  if (gas < 0.05 && c.shift <= 0 && speed > 2) engine -= S.torque * 0.16 * smooth(1200, S.redline, c.rpm); // engine braking
  const axle = engine * ratio * 0.9,
    handOpen = c.hand > 0.3;

  // --- Suspension and tyres
  let fx = 0,
    fy = -m * GRAVITY,
    fz = 0,
    tx = 0,
    ty = 0,
    tz = 0;
  const push = (px: number, py: number, pz: number, x: number, y: number, z: number) => {
    fx += x;
    fy += y;
    fz += z;
    tx += py * z - pz * y;
    ty += pz * x - px * z;
    tz += px * y - py * x;
  };
  // World turning speed
  const ox = R.rx * c.wx + R.ux * c.wy + R.bx * c.wz,
    oy = R.ry * c.wx + R.uy * c.wy + R.by * c.wz,
    oz = R.rz * c.wx + R.uz * c.wy + R.bz * c.wz;
  const rest = S.cg - S.wheel,
    top = rest + 0.02 + S.travel * 0.42; // hub height below the centre of gravity when parked, and where the spring is unloaded
  const old = c.wheels.map((w) => w.squash);
  let grounded = 0;
  const torque = [0, 0, 0, 0],
    load = [0, 0, 0, 0],
    F: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i],
      sx = i % 2 ? 0.5 : -0.5,
      lx = sx * S.track,
      lz = i < 2 ? -S.front : back;
    const hx = R.rx * lx + R.bx * lz,
      hy = R.ry * lx + R.by * lz,
      hz = R.rz * lx + R.bz * lz;
    const X = c.px + hx,
      Y = c.py + hy,
      Z = c.pz + hz;
    // Ground under the wheel, and small stones that only the tyres feel
    T.ground(X - R.ux * rest, Z - R.uz * rest, g0);
    const edgeLat = Math.abs(c.lat + sx * S.track * 0.9) - T.track.sample(T.track.half, c.s);
    w.surface = T.surface(edgeLat, proj.i);
    const grit = noise(X * 0.9 + i * 7, Z * 0.9, 3) * w.surface.rough * smooth(1, 9, speed),
      gh = g0.h + grit,
      up = Math.max(0.25, R.ux * g0.nx + R.uy * g0.ny + R.uz * g0.nz);
    const reach = ((Y - gh) * g0.ny) / up - (w.flat ? S.wheel * 0.82 : S.wheel);
    let sq = clamp(top - reach, 0, S.travel + 0.12);
    const rate = clamp((sq - old[i]) / dt, -6, 6);
    w.squash = sq;
    w.x = X - R.ux * (top - sq);
    w.y = Y - R.uy * (top - sq);
    w.z = Z - R.uz * (top - sq);
    w.onGround = sq > 0;
    F.push([0, 0, 0, 0, 0, 0]);
    if (!w.onGround) {
      w.load = 0;
      w.slip = w.slipX = w.slipY = 0;
      continue;
    }
    grounded++;
    const mate = c.wheels[i ^ 1],
      bar = (i < 2 ? S.rollF : S.rollR) * (sq - (i % 2 ? c.wheels[i ^ 1].squash : old[i ^ 1])),
      stop2 = Math.max(0, sq - S.travel);
    void mate;
    let N =
      S.spring * (1 - D.suspension * 0.3) * sq +
      (rate > 0 ? S.damp * 0.85 : S.damp * 1.15) * rate +
      bar +
      stop2 * 260000 +
      (stop2 > 0 ? Math.max(0, rate) * 7000 : 0);
    N = clamp(N, 0, m * GRAVITY * 3.2);
    w.load = N;
    load[i] = N;
    push(hx - R.ux * reach, hy - R.uy * reach, hz - R.uz * reach, g0.nx * N, g0.ny * N, g0.nz * N);
    // Rolling and sideways directions on the ground
    const a = i < 2 ? c.steer : 0,
      ca = Math.cos(a),
      sa = Math.sin(a);
    let dx = -R.bx * ca + R.rx * sa,
      dy = -R.by * ca + R.ry * sa,
      dz = -R.bz * ca + R.rz * sa;
    const dn = dx * g0.nx + dy * g0.ny + dz * g0.nz;
    dx -= g0.nx * dn;
    dy -= g0.ny * dn;
    dz -= g0.nz * dn;
    const dl = 1 / Math.hypot(dx, dy, dz);
    dx *= dl;
    dy *= dl;
    dz *= dl;
    const ex = dy * g0.nz - dz * g0.ny,
      ey = dz * g0.nx - dx * g0.nz,
      ez = dx * g0.ny - dy * g0.nx; // to the right
    const qx = hx - R.ux * (reach + S.wheel),
      qy = hy - R.uy * (reach + S.wheel),
      qz = hz - R.uz * (reach + S.wheel),
      ux = c.vx + oy * qz - oz * qy,
      uy = c.vy + oz * qx - ox * qz,
      uz = c.vz + ox * qy - oy * qx,
      vf = ux * dx + uy * dy + uz * dz,
      vs = ux * ex + uy * ey + uz * ez;
    F[i] = [vf, vs, qx, qy, qz, 0, dx, dy, dz, ex, ey, ez];
    torque[i] = 0;
  }
  // --- Share the drive out, then let the differentials pull wheels together
  const wheelI = 1.1 + (ratio * ratio * 0.09) / dw.length,
    J = [1, 1, 1, 1].map((_, i) => (dw.includes(i) ? wheelI : 1.1));
  for (const i of dw)
    torque[i] +=
      axle * (S.drive === 'awd' ? (i < 2 ? S.driveF : 1 - S.driveF) / 2 : 0.5) * (handOpen && i > 1 && S.drive === 'awd' ? 0 : 1);
  const tie = (a: number, b: number, k: number, preload: number) => {
    if (!k) return;
    const d = c.wheels[a].spin - c.wheels[b].spin,
      max = preload + k * Math.abs(axle) * 0.5,
      t = clamp((d * wheelI * 0.32) / dt, -max, max);
    torque[a] -= t;
    torque[b] += t;
  };
  if (S.drive !== 'rwd') tie(0, 1, S.diff[0], 60);
  if (S.drive !== 'fwd' && !handOpen) tie(2, 3, S.diff[2], 90);
  if (S.drive === 'awd' && !handOpen) {
    const f = (c.wheels[0].spin + c.wheels[1].spin) / 2,
      r = (c.wheels[2].spin + c.wheels[3].spin) / 2,
      max = 120 + S.diff[1] * Math.abs(axle),
      t = clamp(((f - r) * wheelI * 0.5) / dt, -max, max) / 2;
    torque[0] -= t;
    torque[1] -= t;
    torque[2] += t;
    torque[3] += t;
  }
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i],
      rear = i > 1,
      W = S.wheel;
    let brake = stop * S.brake * (rear ? 1 - S.brakeF : S.brakeF) + (rear ? c.hand * 2600 : 0);
    const [vf, vs, qx, qy, qz, , dx, dy, dz, ex, ey, ez] = F[i],
      N = load[i];
    if (w.onGround) {
      const s = w.surface,
        grip =
          s.grip *
          (1 - s.wet * c.wet) *
          (s.id === 'tarmac' ? 1 : 1 + 0.4 * (1 - smooth(3, 10, speed))) /* tyres dig in at walking pace */ *
          (w.flat ? 0.62 : 1) *
          (rear ? S.rear : 1) *
          (1.06 - 0.06 * clamp(N / ((m * GRAVITY) / 4), 0, 3)),
        base = Math.max(Math.abs(vf), 2.2);
      if (A.abs && c.hand < 0.1 && stop > 0.05) brake *= 1 - 0.88 * smooth(0.8, 1.35, w.slip);
      const at = (spin: number) => {
        const a = (spin * W - vf) / base / s.slipX,
          b = -vs / base / s.slipY,
          r = Math.hypot(a, b),
          k = r > 1e-5 ? (grip * N * curve(r, s.slide)) / r : grip * N * 1.65;
        return [a * k, b * k, r, a];
      };
      // The wheel is light and the tyre is stiff, so solve its spin a step ahead
      const f0 = at(w.spin),
        f1 = at(w.spin + 0.5),
        stiff = Math.max(0, ((f1[0] - f0[0]) / 0.5) * W);
      const drag = s.drag * N * W;
      let spin = w.spin + (dt * (torque[i] - f0[0] * W)) / (J[i] + dt * stiff);
      const hold = (dt * (brake + drag)) / (J[i] + dt * stiff);
      spin = toward(spin, 0, hold);
      const f = at(spin);
      let Fx = f[0],
        Fy = f[1];
      w.spin = spin;
      w.slip = f[2];
      w.slipX = f[3];
      w.slipY = f[1] === 0 ? 0 : -vs / base / s.slipY;
      // Never push harder than it takes to stop the sideways movement: this lets a car stand still on a hill
      const cap = (((m / 4) * Math.abs(vs)) / dt) * 0.45;
      Fy = clamp(Fy, -cap, cap);
      if (Math.abs(vf) < 0.5 && Math.abs(spin * W) < 0.5 && gas < 0.05) {
        const c2 = (((m / 4) * Math.abs(vf)) / dt) * 0.45;
        Fx = clamp(Fx, -c2, c2);
      }
      // Ploughing through loose ground sideways slows the car as well as holding it
      push(qx, qy + W * 0.25 * R.uy, qz, dx * Fx + ex * Fy, dy * Fx + ey * Fy, dz * Fx + ez * Fy);
    } else {
      w.spin += (dt * torque[i]) / J[i];
      w.spin = toward(w.spin, 0, (dt * (brake + 8)) / J[i]);
    }
    w.angle = (w.angle + w.spin * dt) % (Math.PI * 2);
  }
  // --- Air
  const v = speedOf(c),
    dragK = 0.5 * 1.2 * S.drag;
  fx -= dragK * v * c.vx;
  fy -= dragK * v * c.vy;
  fz -= dragK * v * c.vz;
  if (grounded) {
    const d = 0.6 * S.down * vF * vF;
    push(R.bx * 0.15, R.by * 0.15, R.bz * 0.15, -R.ux * d, -R.uy * d, -R.uz * d);
  }
  c.air = grounded ? 0 : c.air + dt;
  // --- The shell against the ground
  const [bw, bh, bl] = S.size,
    off = (back - S.front) / 2;
  for (const [x, y, z, k] of SHELL) {
    const lx = x * bw * 0.5,
      ly = -S.cg + 0.2 + y * (bh - 0.2),
      lz = off + z * bl * 0.5;
    const qx = R.rx * lx + R.ux * ly + R.bx * lz,
      qy = R.ry * lx + R.uy * ly + R.by * lz,
      qz = R.rz * lx + R.uz * ly + R.bz * lz,
      h = T.height(c.px + qx, c.pz + qz),
      deep = h - (c.py + qy);
    if (deep <= 0) continue;
    T.ground(c.px + qx, c.pz + qz, g0);
    const ux = c.vx + oy * qz - oz * qy,
      uy = c.vy + oz * qx - ox * qz,
      uz = c.vz + ox * qy - oy * qx,
      vn = ux * g0.nx + uy * g0.ny + uz * g0.nz;
    const N = Math.max(0, Math.min(deep, 0.35) * m * 130 - vn * m * 3.6),
      sx = ux - g0.nx * vn,
      sy = uy - g0.ny * vn,
      sz = uz - g0.nz * vn,
      sl = Math.hypot(sx, sy, sz) + 0.3,
      fr = Math.min(0.42 * N, (m * sl) / dt / 8) / sl;
    push(qx, qy, qz, g0.nx * N - sx * fr, g0.ny * N - sy * fr, g0.nz * N - sz * fr);
    if (-vn > 3.2) hurt(c, (-vn - 3.2) * 0.012 * k, lx, ly, lz);
  }
  // --- Turn forces into movement
  c.vx += (fx / m) * dt;
  c.vy += (fy / m) * dt;
  c.vz += (fz / m) * dt;
  const Ix = (m / 12) * (bh * bh + bl * bl) * 0.95,
    Iy = (m / 12) * (bw * bw + bl * bl) * 0.98,
    Iz = (m / 12) * (bw * bw + bh * bh) * 1.3;
  const lx = tx * R.rx + ty * R.ry + tz * R.rz,
    ly = tx * R.ux + ty * R.uy + tz * R.uz,
    lz = tx * R.bx + ty * R.by + tz * R.bz;
  const wx = c.wx,
    wy = c.wy,
    wz = c.wz;
  c.wx += ((lx - (Iz - Iy) * wy * wz) / Ix) * dt;
  c.wy += ((ly - (Ix - Iz) * wz * wx) / Iy) * dt;
  c.wz += ((lz - (Iy - Ix) * wx * wy) / Iz) * dt;
  if (A.stability && grounded > 1 && speed > 5) {
    // ease the nose back toward the way the car is really going
    const b = Math.abs(Math.atan2(vR, Math.abs(vF))),
      path = -((fx * -c.vz + fz * c.vx) / m) / (speed * speed);
    c.wy += (path - c.wy) * dt * A.stability * (2.2 * smooth(0.08, 0.3, b) + 4 * smooth(0.4, 0.9, b)) * (c.hand > 0.1 ? 0.12 : 1);
  }
  const calm = 1 - dt * (grounded ? 0.12 : 0.05);
  c.wx *= calm;
  c.wy *= calm;
  c.wz *= calm;
  c.px += c.vx * dt;
  c.py += c.vy * dt;
  c.pz += c.vz * dt;
  spinBody(c, dt);
  solids(c, T, S);
}
function gear(c: CarState, to: number) {
  c.gear = to;
  c.shift = 0.11;
}
/** Points on the shell as fractions of its size, with how much a knock there matters. */
const SHELL: [number, number, number, number][] = [
  [-1, 0.05, -1, 1],
  [1, 0.05, -1, 1],
  [-1, 0.05, 1, 0.6],
  [1, 0.05, 1, 0.6],
  [-1, 0.05, 0, 0.5],
  [1, 0.05, 0, 0.5],
  [-0.95, 0.5, -0.95, 1],
  [0.95, 0.5, -0.95, 1],
  [-0.95, 0.5, 0.95, 0.6],
  [0.95, 0.5, 0.95, 0.6],
  [-0.7, 1, -0.25, 0.8],
  [0.7, 1, -0.25, 0.8],
  [-0.7, 1, 0.55, 0.8],
  [0.7, 1, 0.55, 0.8],
];
function spinBody(c: CarState, dt: number) {
  const { qx: x, qy: y, qz: z, qw: w } = c,
    a = c.wx * dt * 0.5,
    b = c.wy * dt * 0.5,
    d = c.wz * dt * 0.5;
  c.qx = x + w * a + y * d - z * b;
  c.qy = y + w * b + z * a - x * d;
  c.qz = z + w * d + x * b - y * a;
  c.qw = w - x * a - y * b - z * d;
  const l = 1 / Math.hypot(c.qx, c.qy, c.qz, c.qw);
  c.qx *= l;
  c.qy *= l;
  c.qz *= l;
  c.qw *= l;
}
/** Damage from a knock of size `k` at a place on the car. */
function hurt(c: CarState, k: number, x: number, y: number, z: number) {
  if (k <= 0) return;
  const D = c.damage,
    S = CARS[c.spec];
  k = Math.min(k, 0.4);
  D.body = Math.min(1, D.body + k);
  c.hit = Math.max(c.hit, Math.min(1, k * 5));
  if (z < -S.size[2] * 0.25) {
    D.engine = Math.min(1, D.engine + k * 0.42);
    D.steering = Math.min(1, D.steering + k * 0.36);
  } else D.suspension = Math.min(1, D.suspension + k * 0.45);
  const near = D.dents.find((q) => Math.hypot(q.x - x, q.y - y, q.z - z) < 0.5);
  if (near) near.d = Math.min(0.42, near.d + k * 0.5);
  else if (D.dents.length < 14) D.dents.push({ x, y, z, d: Math.min(0.42, k * 1.2) });
}
/** Trees, walls and rails: a flat box against circles and lines. */
function solids(c: CarState, T: Terrain, S: CarSpec) {
  const R = axes(c),
    hw = S.size[0] / 2,
    hl = S.size[2] / 2,
    off = (S.base - 2 * S.front) / 2;
  const fl = Math.hypot(R.bx, R.bz) || 1,
    bx = R.bx / fl,
    bz = R.bz / fl,
    rx = bz,
    rz = -bx;
  T.forTrees(c.px, c.pz, (t) => {
    const dx = t.x - c.px,
      dz = t.z - c.pz;
    if (dx * dx + dz * dz > 16 || c.py - S.cg > t.y + t.h * 9 + 1) return;
    const a = dx * rx + dz * rz,
      b = dx * bx + dz * bz - off,
      ca = clamp(a, -hw, hw),
      cb = clamp(b, -hl, hl),
      ex = a - ca,
      ez = b - cb,
      d = Math.hypot(ex, ez);
    if (d >= t.r) return;
    let nx: number, nz: number, deep: number;
    if (d > 1e-4) {
      nx = -ex / d;
      nz = -ez / d;
      deep = t.r - d;
    } else {
      const pa = hw - Math.abs(a),
        pb = hl - Math.abs(b);
      if (pa < pb) {
        nx = -Math.sign(a);
        nz = 0;
        deep = pa + t.r;
      } else {
        nx = 0;
        nz = -Math.sign(b);
        deep = pb + t.r;
      }
    }
    knock(
      c,
      S,
      rx * nx + bx * nz,
      rz * nx + bz * nz,
      rx * ca + bx * (cb + off),
      rz * ca + bz * (cb + off),
      deep,
      ca,
      cb + off,
      0.12,
    );
  });
  for (const w of T.walls)
    if (c.s > w.from - 3 && c.s < w.to + 3)
      for (const [a, b] of [
        [-hw, off - hl],
        [hw, off - hl],
        [-hw, off + hl],
        [hw, off + hl],
      ]) {
        const qx = rx * a + bx * b,
          qz = rz * a + bz * b,
          p = T.track.project(c.px + qx, c.pz + qz, c.s, 8),
          side = Math.sign(w.lat),
          over = side * p.lat - (Math.abs(w.lat) - 0.12);
        if (over <= 0 || over > 2.5 || p.s < w.from || p.s > w.to || c.py - S.cg > T.track.sample(T.track.y, p.s) + w.h) continue;
        const h = T.track.heading(p.s);
        knock(c, S, -side * Math.cos(h), -side * Math.sin(h), qx, qz, over, a, b, w.kind === 'rail' ? 0.2 : 0.1);
      }
}
/** One push away from something solid, with the spin it causes. */
function knock(
  c: CarState,
  S: CarSpec,
  nx: number,
  nz: number,
  qx: number,
  qz: number,
  deep: number,
  lx: number,
  lz: number,
  bounce: number,
) {
  const m = S.mass,
    I = (m / 12) * (S.size[0] ** 2 + S.size[2] ** 2),
    vx = c.vx + c.wy * qz,
    vz = c.vz - c.wy * qx,
    vn = vx * nx + vz * nz;
  c.px += nx * deep * 0.6;
  c.pz += nz * deep * 0.6;
  if (vn >= 0) return;
  const rn = qz * nx - qx * nz,
    J = (-(1 + bounce) * vn) / (1 / m + (rn * rn) / I),
    tx = -nz,
    tz = nx,
    vt = vx * tx + vz * tz,
    rt = qz * tx - qx * tz,
    Jt = clamp(-vt / (1 / m + (rt * rt) / I), -0.35 * J, 0.35 * J);
  c.vx += (nx * J + tx * Jt) / m;
  c.vz += (nz * J + tz * Jt) / m;
  c.wy += (rn * J + rt * Jt) / I;
  if (-vn > 2) hurt(c, (-vn - 2) ** 1.4 * 0.0062, lx, 0.1, lz);
}
