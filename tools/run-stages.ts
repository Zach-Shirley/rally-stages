// Sends computer drivers of four skill levels through every stage in every car, and lists the places that hurt them.
// Usage: node tools/run-stages.ts [stage,stage|all] [car,car|all] [skill,skill|all] [--write] [--raw]     --write saves the times the game uses.
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DT, EASY, RAW } from '../src/sim/car.ts';
import { CAR_IDS, type CarId } from '../src/sim/cars.ts';
import { Driver, SKILLS } from '../src/sim/driver.ts';
import { Run } from '../src/sim/run.ts';
import { STAGES, buildStage } from '../src/sim/stages.ts';

const [st = 'all', ca = 'all', sk = 'all'] = process.argv.slice(2).filter((a) => !a.startsWith('--')),
  raw = process.argv.includes('--raw'),
  write = process.argv.includes('--write');
interface Result {
  stage: string;
  car: CarId;
  skill: string;
  time: number;
  done: boolean;
  at: number;
  recoveries: number;
  body: number;
  trouble: number[];
}
function runStage(id: string, cars: CarId[], skills: string[], out: (r: Result) => void) {
  const S = STAGES.find((s) => s.id === id)!,
    T = buildStage(S),
    t = T.track,
    A = raw ? RAW : EASY;
  for (const car of cars)
    for (const skill of skills) {
      const r = new Run(T, car, S.weather, 0.5),
        d = new Driver(T, r.car, SKILLS[skill as 'club'], 3, S.weather.wet, A),
        trouble: number[] = [];
      let rec = 0,
        was = 0,
        off = false;
      while (r.phase !== 'finished' && r.time < 600) {
        const s0 = r.car.s;
        r.step(d.drive(r.car, DT), A);
        const c = r.car;
        if (r.recoveries > rec) {
          rec = r.recoveries;
          trouble.push(s0);
        }
        if (c.hit > 0.15 && was <= 0.15) trouble.push(c.s);
        was = c.hit;
        const o = Math.abs(c.lat) > t.sample(t.half, c.s) + 2.5;
        if (o && !off) trouble.push(c.s);
        off = o;
      }
      out({
        stage: id,
        car,
        skill,
        time: r.total,
        done: r.phase === 'finished',
        at: r.car.s,
        recoveries: r.recoveries,
        body: r.car.damage.body,
        trouble,
      });
    }
}
if (!isMainThread) {
  runStage(workerData.id, workerData.cars, workerData.skills, (r) => parentPort!.postMessage(r));
} else {
  const ids = st === 'all' ? STAGES.map((s) => s.id) : st.split(','),
    cars = ca === 'all' ? CAR_IDS : (ca.split(',') as CarId[]),
    skills = sk === 'all' ? Object.keys(SKILLS) : sk.split(','),
    all: Result[] = [],
    queue = [...ids],
    t0 = Date.now();
  await Promise.all(
    [0, 1].map(async () => {
      for (let id = queue.shift(); id; id = queue.shift())
        await new Promise<void>((ok, no) => {
          const w = new Worker(new URL(import.meta.url), { workerData: { id, cars, skills }, argv: process.argv.slice(2) });
          w.on('message', (r) => all.push(r));
          w.on('error', no);
          w.on('exit', () => ok());
        });
    }),
  );
  let bad = 0;
  for (const id of ids) {
    console.log(`\n${id}`);
    for (const car of cars) {
      const row = skills.map((s) => all.find((r) => r.stage === id && r.car === car && r.skill === s)!);
      bad += row.filter((r) => !r.done).length;
      console.log(
        '  ' +
          car.padEnd(8) +
          row
            .map((r) =>
              `${r.skill} ${r.done ? r.time.toFixed(1) : 'STUCK@' + r.at.toFixed(0)}${r.recoveries ? ' r' + r.recoveries : ''}${r.body > 0.1 ? ' d' + Math.round(r.body * 100) : ''}`.padEnd(
                26,
              ),
            )
            .join(''),
      );
    }
    const bins = new Map<number, number>();
    for (const r of all)
      if (r.stage === id) for (const s of new Set(r.trouble.map((q) => Math.floor(q / 40)))) bins.set(s, (bins.get(s) ?? 0) + 1);
    const worst = [...bins]
      .filter(([, n]) => n >= Math.max(3, cars.length * skills.length * 0.2))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    if (worst.length) console.log('  trouble: ' + worst.map(([b, n]) => `${b * 40} m (${n})`).join(', '));
  }
  console.log(`\n${all.length} runs, ${bad} unfinished, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (write) {
    const { TIMES } = await import('../src/sim/times.ts'),
      o: Record<string, Record<string, number[]>> = structuredClone(TIMES);
    for (const id of STAGES.map((s) => s.id))
      for (const car of CAR_IDS) {
        const row = ['novice', 'club', 'expert'].map((s) => all.find((r) => r.stage === id && r.car === car && r.skill === s));
        if (row.every((r) => r?.done)) (o[id] ??= {})[car] = row.map((r) => +r!.time.toFixed(2));
      }
    writeFileSync(
      'src/sim/times.ts',
      `// Written by tools/run-stages.ts --write. Seconds for the novice, club and expert computer drivers, with assists on.\nimport type { CarId } from './cars.ts';\nexport const TIMES: Record<string, Record<CarId, [number, number, number]>> = ${JSON.stringify(o, null, 2)};\n`,
    );
  }
  process.exit(bad ? 1 : 0);
}
