// Drives a stage without drawing it. Usage: node tools/drive.ts <stage> [car] [skill] [seed] [trace]
import { DT, EASY, RAW, axes, forwardSpeed } from '../src/sim/car.ts';
import type { CarId } from '../src/sim/cars.ts';
import { Driver, SKILLS } from '../src/sim/driver.ts';
import { Run } from '../src/sim/run.ts';
import { STAGES, buildStage } from '../src/sim/stages.ts';
const [id = 'charcoal', car = 'pip', skill = 'club', seed = '1', trace] = process.argv.slice(2),
  S = STAGES.find((s) => s.id === id)!;
let t0 = Date.now();
const T = buildStage(S),
  t = T.track;
console.log(
  `${S.name}: ${((t.finish - t.start) / 1000).toFixed(2)} km, ${T.tiles.size} tiles, ${T.trees.length} trees, coarse ${T.nx}x${T.nz}, built in ${Date.now() - t0} ms`,
);
for (const sk of skill === 'all' ? ['novice', 'keys', 'club', 'expert'] : [skill])
  for (const A of process.env.RAW ? [RAW] : [EASY]) {
    t0 = Date.now();
    const r = new Run(T, car as CarId, S.weather, 0.5),
      d = new Driver(T, r.car, SKILLS[sk as 'club'], +seed, S.weather.wet, A);
    let n = 0,
      wide = 0,
      slipT = 0,
      air = 0,
      hits = 0,
      was = 0;
    while (r.phase !== 'finished' && r.time < 900) {
      r.step(d.drive(r.car, DT), A);
      const c = r.car,
        a = axes(c),
        b = Math.atan2(c.vx * a.rx + c.vz * a.rz, Math.max(1, forwardSpeed(c)));
      if (Math.abs(c.lat) > t.sample(t.half, c.s)) wide += DT;
      if (Math.abs(b) > 0.14) slipT += DT;
      if (c.air > 0.08) air += DT;
      if (c.hit > 0.15 && was <= 0.15) {
        hits++;
        if (trace) console.log(`   hit at s ${c.s.toFixed(0)} lat ${c.lat.toFixed(1)} ${(c.hit * 100).toFixed(0)}%`);
      }
      was = c.hit;
      if (trace && n++ % 240 === 0)
        console.log(
          `${r.time.toFixed(0).padStart(4)} s ${c.s.toFixed(0).padStart(5)} lat ${c.lat.toFixed(1).padStart(5)} v ${(forwardSpeed(c) * 3.6).toFixed(0).padStart(4)}/${(t.sample(d.line.speed, c.s) * 3.6).toFixed(0).padStart(3)} drift ${(b * 57.3).toFixed(0).padStart(4)} g${c.gear} thr ${c.throttle.toFixed(1)} brk ${c.brake.toFixed(1)} R ${(1 / (t.k[Math.floor(c.s)] || 1e-9)).toFixed(0).padStart(5).slice(0, 7)} y ${c.py.toFixed(1)} up ${a.uy.toFixed(2)}`,
        );
    }
    console.log(
      `${car} ${sk.padEnd(7)} ${r.phase === 'finished' ? r.total.toFixed(1) + 's' : 'DID NOT FINISH at ' + r.car.s.toFixed(0)}  avg ${(((t.finish - t.start) / r.time) * 3.6).toFixed(0)} top ${(r.topSpeed * 3.6).toFixed(0)} km/h  recoveries ${r.recoveries} hits ${hits} off-road ${wide.toFixed(1)}s drifting ${slipT.toFixed(1)}s airborne ${air.toFixed(1)}s body ${(r.car.damage.body * 100).toFixed(0)}%  (${Date.now() - t0} ms)`,
    );
  }
