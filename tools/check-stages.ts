// Checks every road for places where it runs too close to itself, and checks the notes against the road's own shape.
import { writeFileSync } from 'node:fs';
import { wrap } from '../src/sim/math.ts';
import { gradeOf, readRoad, words, distance } from '../src/sim/notes.ts';
import { STAGES, roadOf } from '../src/sim/stages.ts';
let bad = 0;
const maps: unknown[] = [];
for (const S of STAGES) {
  const t = roadOf(S);
  let close = 1e9,
    where = '';
  for (let i = 0; i < t.n; i += 4)
    for (let j = i + 70; j < t.n; j += 4) {
      const d = Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]);
      if (d < close) {
        close = d;
        where = `${i}/${j}`;
      }
    }
  let steep = 0;
  for (let i = 1; i < t.n; i++) steep = Math.max(steep, Math.abs(t.y[i] - t.y[i - 1]));
  const notes = readRoad(t);
  let wrong = 0;
  for (const n of notes)
    if (n.kind === 'turn') {
      // measure the corner again from the points alone
      let turn = 0,
        tight = 1e9;
      for (let i = n.s; i < n.end; i++) {
        const h = (q: number) => Math.atan2(t.x[q + 1] - t.x[q], -(t.z[q + 1] - t.z[q])),
          k = wrap(h(i) - h(i - 1));
        turn += k;
        const k5 = wrap(h(i + 2) - h(i - 3)) / 5;
        tight = Math.min(tight, 1 / Math.max(1e-5, Math.abs(k5)));
      }
      const g = gradeOf(tight * 0.97, Math.abs(turn)),
        near =
          g === n.grade || gradeOf(tight * 1.06, Math.abs(turn)) === n.grade || gradeOf(tight * 0.9, Math.abs(turn)) === n.grade;
      if (Math.sign(turn) !== n.dir || !near) {
        wrong++;
        console.log('  WRONG', S.id, n.s, words(n), 'measured', turn.toFixed(2), tight.toFixed(0));
      }
    }
  if (close < 24 || wrong) bad++;
  console.log(
    `${S.id.padEnd(9)} ${((t.finish - t.start) / 1000).toFixed(2)} km  closest ${close.toFixed(0)} m at ${where}  steepest ${(steep * 100).toFixed(0)}%  height ${Math.min(...t.y).toFixed(0)}..${Math.max(...t.y).toFixed(0)}  ${notes.length} notes, ${wrong} wrong`,
  );
  if (process.argv.includes('notes'))
    console.log('   ' + notes.map((n) => (distance(n.gap) ? distance(n.gap) + ' ' : 'into ') + words(n)).join(', '));
  maps.push({ id: S.id, x: [...t.x].filter((_, i) => i % 5 === 0), z: [...t.z].filter((_, i) => i % 5 === 0) });
}
if (process.argv.includes('map')) writeFileSync('shots/maps.json', JSON.stringify(maps));
process.exit(bad ? 1 : 0);
