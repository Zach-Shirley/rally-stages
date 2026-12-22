// The co-driver's notes, worked out from the finished road. Nothing is typed in by hand, so a note cannot disagree with the corner.
import { SURFACE_IDS, type SurfaceId } from './surfaces.ts';
import type { Track } from './track.ts';

export type Grade = 'hairpin' | 1 | 2 | 3 | 4 | 5 | 6;
export interface Note {
  /** Where it starts and ends, in metres along the road. */ s: number;
  end: number;
  kind: 'turn' | 'crest' | 'jump' | 'dip' | 'surface' | 'narrow' | 'finish';
  /** -1 left, 1 right. */ dir: number;
  grade?: Grade;
  radius?: number;
  turn?: number;
  long?: boolean;
  tightens?: boolean;
  opens?: boolean;
  care?: boolean;
  keepIn?: boolean;
  surface?: SurfaceId;
  /** Metres of clear road before it; small means it follows straight on. */ gap: number;
}
/** Tightest radius for each grade: 1 is slow, 6 is nearly flat out. */
export const GRADES: [Grade, number][] = [
  [1, 22],
  [2, 33],
  [3, 48],
  [4, 70],
  [5, 108],
  [6, 230],
];
export function gradeOf(radius: number, turn: number): Grade | null {
  if (radius < 24 && turn > 2.2) return 'hairpin';
  for (const [g, r] of GRADES) if (radius <= r) return g;
  return null;
}

export function readRoad(t: Track): Note[] {
  const out: Note[] = [],
    from = t.start + 4,
    to = t.finish;
  let i = from;
  while (i < to) {
    const k = t.k[i];
    if (Math.abs(k) < 1 / 260) {
      i++;
      continue;
    }
    const dir = Math.sign(k),
      a = i;
    let turn = 0,
      peak = 0,
      at = i;
    while (i < t.n - 2 && t.k[i] * dir > 1 / 300) {
      turn += t.k[i] * dir;
      if (t.k[i] * dir > peak) {
        peak = t.k[i] * dir;
        at = i;
      }
      i++;
    }
    const b = i,
      radius = 1 / peak,
      grade = gradeOf(radius, turn);
    if (!grade || turn < 0.12) continue;
    const len = b - a,
      half = (f: number, g: number) => {
        let m = 0;
        for (let q = Math.floor(a + len * f); q < a + len * g; q++) m = Math.max(m, t.k[q] * dir);
        return m;
      },
      early = half(0, 0.36),
      late = half(0.64, 1);
    out.push({
      s: a,
      end: b,
      kind: 'turn',
      dir,
      grade,
      radius,
      turn,
      long: grade !== 'hairpin' && (turn > 1.9 || len > 105),
      tightens: late > early * 1.3 && at > a + len * 0.5,
      opens: early > late * 1.3 && at < a + len * 0.5,
      keepIn: radius < 34,
      gap: 0,
    });
  }
  // Crests and dips, from how sharply the road bends up and down
  const e = 8,
    sharp = (q: number) => {
      let m = 0;
      for (let i = q - 8; i <= q + 8; i++) m = Math.min(m, (t.y[i + 4] + t.y[i - 4] - 2 * t.y[i]) / 16);
      return m;
    },
    bend = (q: number) => (t.y[q + e] + t.y[q - e] - 2 * t.y[q]) / (e * e);
  let q = from;
  while (q < to - e) {
    const c = bend(q);
    if (Math.abs(c) < 0.0095) {
      q++;
      continue;
    }
    const sg = Math.sign(c);
    let best = c,
      at = q;
    while (q < to - e && bend(q) * sg > 0.006) {
      if (bend(q) * sg > best * sg) {
        best = bend(q);
        at = q;
      }
      q++;
    }
    if (sg < 0) out.push({ s: at - 4, end: at + 6, kind: sharp(at) < -0.034 ? 'jump' : 'crest', dir: 0, gap: 0 });
    else if (best > 0.0105 && !out.some((n) => (n.kind === 'jump' || n.kind === 'crest') && at - n.s < 45 && at > n.s))
      out.push({ s: at - 4, end: at + 6, kind: 'dip', dir: 0, gap: 0 });
    q++;
  }
  for (let j = from; j < to; j++) {
    if (t.surf[j] !== t.surf[j - 1])
      out.push({ s: j, end: j + 1, kind: 'surface', dir: 0, surface: SURFACE_IDS[t.surf[j]], gap: 0 });
    if (t.half[j] < 2.62 && t.half[j - 1] >= 2.62) out.push({ s: j, end: j + 1, kind: 'narrow', dir: 0, gap: 0 });
  }
  out.push({ s: to, end: to + 1, kind: 'finish', dir: 0, gap: 0 });
  out.sort((a, b) => a.s - b.s);
  let last = from;
  for (const n of out) {
    n.gap = Math.max(0, n.s - last);
    last = Math.max(last, n.end);
    if (n.kind === 'turn' && (n.grade === 'hairpin' || (n.grade as number) <= 2) && n.gap > 110) n.care = true;
  }
  return out;
}
/** Rounds a distance the way a co-driver says it. */
export const distance = (m: number) => (m < 25 ? 0 : m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50);
export function words(n: Note): string {
  if (n.kind === 'turn') {
    const side = n.dir > 0 ? 'right' : 'left';
    return [
      n.care ? 'caution' : '',
      n.grade === 'hairpin'
        ? `hairpin ${side}`
        : `${side} ${['one', 'two', 'three', 'four', 'five', 'six'][(n.grade as number) - 1]}`,
      n.long ? 'long' : '',
      n.tightens ? 'tightens' : '',
      n.opens ? 'opens' : '',
      n.keepIn && n.grade !== 'hairpin' ? "don't cut" : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  return n.kind === 'surface'
    ? `onto ${n.surface === 'deepsnow' ? 'snow' : n.surface}`
    : n.kind === 'jump'
      ? 'jump'
      : n.kind === 'narrow'
        ? 'narrows'
        : n.kind === 'crest'
          ? 'over crest'
          : n.kind === 'dip'
            ? 'dip'
            : 'to finish';
}
