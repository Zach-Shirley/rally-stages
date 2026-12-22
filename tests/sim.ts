// Rules of the driving, checked without a browser. Usage: node tests/sim.ts
import assert from 'node:assert/strict';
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
  type CarState,
  type Input,
} from '../src/sim/car.ts';
import { Driver, SKILLS } from '../src/sim/driver.ts';
import { rng } from '../src/sim/math.ts';
import { readRoad, words } from '../src/sim/notes.ts';
import type { Region } from '../src/sim/regions.ts';
import { RECOVER_COST, Run } from '../src/sim/run.ts';
import {
  LEVELS,
  POINTS,
  ROUNDS,
  finishLeg,
  medalFor,
  medalTimes,
  newSeason,
  rivalTimes,
  retireTime,
  service,
  standings,
  stageOf,
} from '../src/sim/season.ts';
import { STAGES, buildStage, roadOf } from '../src/sim/stages.ts';
import type { SurfaceId } from '../src/sim/surfaces.ts';
import { Ghost, Tape } from '../src/sim/tape.ts';
import { Terrain } from '../src/sim/terrain.ts';
import { TIMES } from '../src/sim/times.ts';
import { Track, parseRoad } from '../src/sim/track.ts';

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});
const { Save } = await import('../src/ui/save.ts');
const first = STAGES[0],
  T = buildStage(first),
  I = (o: Partial<Input> = {}): Input => ({ steer: 0, throttle: 0, brake: 0, hand: 0, ...o });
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
const pad = (s: SurfaceId) => new Terrain(new Track(parseRoad('s1500', 500, s)), flat(s), 1),
  pads = { tarmac: pad('tarmac'), gravel: pad('gravel'), snow: pad('snow') };
const rolling = (id: CarId, P: Terrain, v: number) => {
  const c = makeCar(id);
  place(c, P, 40);
  for (let i = 0; i < 150; i++) stepCar(c, P, I(), EASY);
  c.vz = -v;
  for (const w of c.wheels) w.spin = v / CARS[id].wheel;
  c.gear = 3;
  return c;
};
const turned = (c: CarState) => {
  const a = axes(c);
  return Math.atan2(a.bx, a.bz);
};
/** Drives half-second blocks of steady input, cut into frames in the given way. */
const drive = (frames: () => number[]) => {
  const r = new Run(T, 'kestrel', first.weather, 0.5),
    g = rng(5);
  for (let k = 0; k < 50; k++) {
    const inp = I({ steer: g() * 0.5 - 0.25, throttle: g() < 0.75 ? 1 : 0, brake: g() < 0.12 ? 1 : 0, hand: g() < 0.08 ? 1 : 0 });
    for (const f of frames()) r.advance(f, inp, EASY);
  }
  const c = r.car;
  return JSON.stringify([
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
    c.rpm,
    c.gear,
    r.time,
    r.penalty,
    c.damage.body,
  ]);
};

const tests: Record<string, () => string> = {
  'the drive is identical at every frame rate'() {
    const even = (fps: number) => () => Array(fps / 2).fill(1 / fps) as number[],
      want = drive(even(60)),
      g = rng(9);
    for (const fps of [20, 30, 50, 90, 120, 144, 240]) assert.equal(drive(even(fps)), want, `${fps} fps`);
    assert.equal(
      drive(() => {
        const n: number[] = [];
        let left = 120;
        while (left > 0) {
          const k = Math.min(left, 1 + Math.floor(g() * 20));
          n.push(k * DT);
          left -= k;
        }
        return n;
      }),
      want,
      'uneven frames',
    );
    return '20 to 240 fps and uneven frames, 25 s, exact';
  },
  'the same drive twice gives the same time'() {
    const go = () => {
      const r = new Run(T, 'harrow', first.weather, 0.5),
        d = new Driver(T, r.car, SKILLS.club, 4, 0, EASY);
      while (r.phase !== 'finished' && r.time < 400) r.step(d.drive(r.car, DT), EASY);
      assert.equal(r.phase, 'finished');
      return r.total;
    };
    const a = go();
    assert.equal(go(), a);
    return `${a.toFixed(2)} s`;
  },
  'surfaces differ and every car can stop on them'() {
    const out: string[] = [];
    for (const id of CAR_IDS) {
      const d = (['tarmac', 'gravel', 'snow'] as const).map((s) => {
        const c = rolling(id, pads[s], 27.8),
          z = c.pz;
        for (let i = 0; i < 240 * 15 && forwardSpeed(c) > 0.3; i++) stepCar(c, pads[s], I({ brake: 1 }), EASY);
        return z - c.pz;
      });
      assert.ok(d[0] < d[1] - 5 && d[1] < d[2] - 5, `${id} ${d}`);
      assert.ok(d[2] < 160);
      out.push(`${id} ${d.map((q) => q.toFixed(0)).join('/')}`);
    }
    return `100 to 0 km/h on tarmac/gravel/snow, m: ${out.join(', ')}`;
  },
  'braking loads the front, power loads the rear'() {
    const c = rolling('harrow', pads.tarmac, 25),
      front = () => c.wheels[0].squash + c.wheels[1].squash - c.wheels[2].squash - c.wheels[3].squash,
      still = front();
    for (let i = 0; i < 100; i++) stepCar(c, pads.tarmac, I({ brake: 1 }), EASY);
    const b = front() - still;
    const d = rolling('harrow', pads.tarmac, 9);
    for (let i = 0; i < 120; i++) stepCar(d, pads.tarmac, I({ throttle: 1 }), EASY);
    const p = d.wheels[0].squash + d.wheels[1].squash - d.wheels[2].squash - d.wheels[3].squash - still;
    assert.ok(b > 0.02 && p < -0.005, `${b} ${p}`);
    return `nose dips ${(b * 50).toFixed(1)} cm, squats ${(-p * 50).toFixed(1)} cm`;
  },
  'the handbrake turns the car round and help can catch it'() {
    const out: string[] = [];
    for (const id of CAR_IDS) {
      const c = rolling(id, pads.gravel, 16);
      let was = turned(c),
        sum = 0;
      for (let i = 0; i < 240 * 3; i++) {
        stepCar(c, pads.gravel, I({ steer: 1, hand: i < 260 ? 1 : 0, throttle: i < 260 ? 0 : 0.8 }), EASY);
        let q = turned(c) - was;
        if (q > 3) q -= Math.PI * 2;
        if (q < -3) q += Math.PI * 2;
        sum += q;
        was = turned(c);
      }
      const deg = Math.abs((sum * 180) / Math.PI);
      assert.ok(deg > 90, `${id} ${deg}`);
      out.push(`${id} ${deg.toFixed(0)}°`);
    }
    return out.join(', ');
  },
  'driving help matters'() {
    const spin = (A: typeof EASY) => {
      const c = rolling('harrow', pads.gravel, 22);
      let worst = 0;
      for (let i = 0; i < 240 * 4; i++) {
        stepCar(c, pads.gravel, I({ steer: i < 200 ? 1 : 0, throttle: 1 }), A);
        const a = axes(c);
        worst = Math.max(worst, Math.abs(Math.atan2(c.vx * a.rx + c.vz * a.rz, forwardSpeed(c))));
      }
      return (worst * 180) / Math.PI;
    };
    const e = spin(EASY),
      r = spin(RAW);
    assert.ok(r > e + 12, `${e} ${r}`);
    assert.ok(e < 60);
    return `most sideways ${e.toFixed(0)}° with help, ${r.toFixed(0)}° without`;
  },
  'crashes do damage, and damage slows the car'() {
    const go = (engine: number) => {
      const c = rolling('pip', pads.gravel, 5);
      c.damage.engine = engine;
      for (let i = 0; i < 240 * 8; i++) stepCar(c, pads.gravel, I({ throttle: 1 }), EASY);
      return speedOf(c);
    };
    const a = go(0),
      b = go(0.9);
    assert.ok(b < a - 2, `${a} ${b}`);
    const c = makeCar('pip');
    place(c, T, 300);
    const tree: { x: number; z: number; r: number }[] = [];
    for (let r = 0; r < 60 && !tree.length; r += 2) {
      const p = T.track.point(300 + r, 12);
      T.forTrees(p.x, p.z, (w: any) => {
        if (w.solid && !tree.length) tree.push(w);
      });
    }
    assert.ok(tree.length);
    const w = tree[0];
    for (let i = 0; i < 100; i++) stepCar(c, T, I(), EASY);
    const dx = w.x - c.px,
      dz = w.z - c.pz,
      l = Math.hypot(dx, dz);
    c.px = w.x - (dx / l) * 4;
    c.pz = w.z - (dz / l) * 4;
    c.py = T.height(c.px, c.pz) + 0.7;
    const h = Math.atan2(dx, -dz) / 2;
    c.qx = 0;
    c.qy = -Math.sin(h);
    c.qz = 0;
    c.qw = Math.cos(h);
    c.vx = (dx / l) * 22;
    c.vy = 0;
    c.vz = (dz / l) * 22;
    for (let i = 0; i < 160; i++) stepCar(c, T, I(), EASY);
    assert.ok(c.damage.body > 0.05, `body ${c.damage.body}`);
    assert.ok(Number.isFinite(c.px));
    return `80 km/h into a tree: body ${Math.round(c.damage.body * 100)}%, engine ${Math.round(c.damage.engine * 100)}%; worn engine ${Math.round(a * 3.6)} to ${Math.round(b * 3.6)} km/h`;
  },
  'recovery always gives back a drivable car on the road'() {
    for (let s = T.track.start + 60; s < T.track.finish - 40; s += 180) {
      const r = new Run(T, 'bruin', first.weather, 0);
      r.step(I(), EASY);
      const p = T.track.point(s, 5);
      place(r.car, T, s);
      r.step(I(), EASY);
      r.car.px = p.x;
      r.car.pz = p.z;
      const pen = r.penalty;
      r.recover();
      assert.equal(r.penalty, pen + RECOVER_COST);
      for (let i = 0; i < 240; i++) r.step(I(), EASY);
      const a = axes(r.car);
      assert.ok(a.uy > 0.9 && Math.abs(r.car.lat) < T.track.sample(T.track.half, r.car.s), `at ${s}`);
    }
    return `every 180 m of ${first.name}`;
  },
  'a car on its roof is put back by itself'() {
    const r = new Run(T, 'pip', first.weather, 0);
    r.step(I(), EASY);
    place(r.car, T, 400);
    r.step(I(), EASY);
    r.car.qx = 0;
    r.car.qy = 0;
    r.car.qz = 1;
    r.car.qw = 0;
    for (let i = 0; i < 240 * 6 && !r.recoveries; i++) r.step(I(), EASY);
    assert.ok(r.recoveries === 1 || axes(r.car).uy > 0.8);
    return `${r.recoveries} recovery`;
  },
  'notes come from the road'() {
    const notes = readRoad(new Track(parseRoad('s200 L90/40 s150 R170/14 s120', 4, 'gravel'))).filter((n) => n.kind === 'turn');
    assert.equal(notes.length, 2, JSON.stringify(notes));
    assert.match(words(notes[0]), /left/i);
    assert.match(words(notes[1]), /hairpin right|right hairpin/i);
    for (const S of STAGES) assert.ok(readRoad(roadOf(S)).length >= 12, S.id);
    return notes.map(words).join('; ');
  },
  'medal times are in order for every stage and car'() {
    let n = 0;
    for (const S of STAGES)
      for (const c of CAR_IDS) {
        const [a, b, d] = medalTimes(S.id, c);
        assert.ok(a < b && b < d, `${S.id} ${c} ${[a, b, d]}`);
        const [no, cl, ex] = TIMES[S.id][c];
        assert.equal(medalFor(S.id, c, ex), 3);
        assert.ok(medalFor(S.id, c, cl) >= 2);
        assert.ok(medalFor(S.id, c, no) >= 1);
        assert.equal(medalFor(S.id, c, d + 1), 0);
        n++;
      }
    return `${n} sets; computer drivers earn bronze, silver and gold`;
  },
  'a season plays out, adds up and is fair'() {
    assert.deepEqual(
      ROUNDS.map((r) => r.stages.length),
      [2, 2, 2, 2, 2],
    );
    const places = (skill: 0 | 1 | 2, level: keyof typeof LEVELS) => {
      let sum = 0;
      const N = 40;
      for (let q = 0; q < N; q++) {
        const s = newSeason('kestrel', 0, level, q * 31 + 1);
        let legs = 0;
        while (!s.done) {
          const S = stageOf(s);
          assert.deepEqual(rivalTimes(s), rivalTimes(s));
          finishLeg(s, TIMES[S.id].kestrel[skill], { engine: 0.1, steering: 0, suspension: 0, body: 0 });
          legs++;
        }
        assert.equal(legs, 10);
        assert.equal(
          s.points.reduce((a, b) => a + b),
          5 * POINTS.reduce((a, b) => a + b),
        );
        sum += standings(s).indexOf(0) + 1;
      }
      return sum / N;
    };
    const t = {
      'novice, relaxed': places(0, 'relaxed'),
      'club, close': places(1, 'close'),
      'club, fierce': places(1, 'fierce'),
      'expert, fierce': places(2, 'fierce'),
    };
    assert.ok(
      t['club, close'] < 3 && t['club, fierce'] > 2 && t['expert, fierce'] < t['club, fierce'] && t['novice, relaxed'] < 7,
      JSON.stringify(t),
    );
    return Object.entries(t)
      .map(([k, v]) => `${k}: place ${v.toFixed(1)}`)
      .join('; ');
  },
  'retiring from a stage puts you last there, and the season goes on'() {
    const k = newSeason('pip', 0, 'close', 5),
      slow = Math.max(...rivalTimes(k)),
      given = retireTime(k);
    assert.ok(given > slow);
    assert.equal(finishLeg(k, given, { engine: 0.9, steering: 0, suspension: 0, body: 0 }), false);
    assert.equal(k.wear.engine, 0.9);
    assert.equal(k.leg, 1);
    assert.equal(finishLeg(k, retireTime(k), newSeason('pip', 0, 'close', 1).wear), true);
    assert.equal(k.history[0].order.indexOf(0), 7);
    assert.equal(k.points[0], 4);
    assert.equal(k.round, 1);
    finishLeg(k, 9999, k.wear);
    assert.ok(k.times[0][0] < 400); // a very slow finish is never worse than retiring
    return `given ${given.toFixed(0)} s against ${slow.toFixed(0)} s for the slowest rival`;
  },
  'service mends in order and never overspends'() {
    const w = { engine: 1, steering: 1, suspension: 0.5, body: 1 },
      o = service(w, ['steering', 'engine']);
    assert.equal(o.steering, 0);
    assert.ok(o.engine > 0.7 && o.engine < 1);
    assert.equal(o.body, 1);
    assert.deepEqual(service(w, []), w);
    return `engine left at ${Math.round(o.engine * 100)}% worn`;
  },
  'replays and ghosts follow the drive'() {
    const r = new Run(T, 'marlin', first.weather, 0.2),
      d = new Driver(T, r.car, SKILLS.club, 2, 0, EASY),
      tape = new Tape('marlin'),
      at: number[][] = [];
    while (r.time < 60) {
      r.advance(1 / 60, d.drive(r.car, 1 / 60), EASY);
      tape.record(r.car, r.time);
      at.push([r.time, r.car.px, r.car.py, r.car.pz]);
    }
    const c = makeCar('marlin'),
      text = tape.pack(),
      g = new Ghost(text);
    let a = 0,
      b = 0;
    for (const [t, x, y, z] of at) {
      if (t < 1 || t > 59) continue;
      tape.show(c, t, 0);
      a = Math.max(a, Math.hypot(c.px - x, c.py - y, c.pz - z));
      const q = g.show(t, 0);
      b = Math.max(b, Math.hypot(q.px - x, q.py - y, q.pz - z));
    }
    assert.ok(a < 1.2 && b < 1.6, `${a} ${b}`);
    assert.throws(() => new Ghost('nothing|0|0|0|AAAA'));
    return `within ${a.toFixed(2)} m and ${b.toFixed(2)} m; a minute of ghost is ${(text.length / 1024).toFixed(0)} KB`;
  },
  'progress is kept, survives damage and can be wiped'() {
    store.clear();
    const s = new Save();
    assert.equal(s.stars, 0);
    assert.ok(s.open('pip') && !s.open('marlin'));
    const f = s.finish('charcoal', 'pip', TIMES.charcoal.pip[2], [1, 2], 'g');
    assert.deepEqual([f.record, f.medal], [true, 3]);
    assert.equal(s.finish('charcoal', 'pip', 999, [1, 2], 'h').record, false);
    s.finish('hollow', 'pip', TIMES.hollow.pip[2], [], 'g');
    const n = new Save();
    assert.equal(n.stars, 6);
    assert.ok(n.open('harrow'));
    assert.equal(n.ghost('charcoal', 'pip'), 'g');
    store.set('other-game', 'x');
    n.wipe();
    assert.equal(new Save().stars, 0);
    assert.ok(store.has('other-game'));
    for (const bad of ['{', 'null', '{"v":1,"car":"nope","best":5,"season":{"car":"x"}}']) {
      store.set('rally-stages:save', bad);
      assert.equal(new Save().data.car, 'pip');
    }
    return 'other games on the same address are left alone';
  },
};
let bad = 0;
for (const [n, f] of Object.entries(tests))
  try {
    const t = Date.now(),
      r = f();
    console.log(`ok   ${n} (${((Date.now() - t) / 1000).toFixed(1)}s): ${r}`);
  } catch (e) {
    bad++;
    console.log(`FAIL ${n}: ${(e as Error).stack?.slice(0, 700)}`);
  }
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
