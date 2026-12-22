// Pictures for the co-driver's notes and the menus, drawn from the note itself.
import type { Note } from '../sim/notes.ts';
import type { Stage } from '../sim/stages.ts';
import { roadOf } from '../sim/stages.ts';
import type { Track } from '../sim/track.ts';

/** An arrow bent by the real angle of the corner. */
export function noteIcon(n: Note): string {
  const wrap = (s: string) => `<svg viewBox="0 0 64 64" aria-hidden="true">${s}</svg>`,
    p = 'fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"';
  if (n.kind === 'turn') {
    const d = n.dir,
      x0 = 32 - d * 9;
    if (n.grade === 'hairpin')
      return wrap(
        `<path ${p} d="M${32 - d * 13} 56V24a13 13 0 0 ${d > 0 ? 1 : 0} ${d * 26} 0v14"/><path fill="currentColor" d="M${32 + d * 13 - 11} 37h22l-11 14z"/>`,
      );
    const a = Math.max(0.3, Math.min(1.95, n.turn!)),
      R = (n.grade! as number) <= 2 ? 12 : (n.grade! as number) <= 4 ? 19 : 28,
      y0 = 38,
      cx = x0 + d * R,
      ex = cx - d * R * Math.cos(a),
      ey = y0 - R * Math.sin(a),
      tx = d * Math.sin(a),
      ty = -Math.cos(a),
      l = Math.max(4, 25 - R * a * 0.45),
      qx = ex + tx * l,
      qy = ey + ty * l,
      w = 10;
    return wrap(
      `<path ${p} d="M${x0} 58V${y0}A${R} ${R} 0 0 ${d > 0 ? 1 : 0} ${ex.toFixed(1)} ${ey.toFixed(1)}L${qx.toFixed(1)} ${qy.toFixed(1)}"/><path fill="currentColor" d="M${(qx + tx * 13).toFixed(1)} ${(qy + ty * 13).toFixed(1)}L${(qx - ty * w).toFixed(1)} ${(qy + tx * w).toFixed(1)}L${(qx + ty * w).toFixed(1)} ${(qy - tx * w).toFixed(1)}z"/>`,
    );
  }
  if (n.kind === 'crest') return wrap(`<path ${p} d="M6 46Q20 44 32 26Q44 44 58 46"/>`);
  if (n.kind === 'jump')
    return wrap(`<path ${p} d="M5 50L34 34V50"/><path ${p} stroke-width="5" stroke-dasharray="1 9" d="M38 26Q50 22 58 40"/>`);
  if (n.kind === 'dip') return wrap(`<path ${p} d="M6 24Q20 26 32 44Q44 26 58 24"/>`);
  if (n.kind === 'narrow') return wrap(`<path ${p} d="M14 56V40L24 28V10M50 56V40L40 28V10"/>`);
  if (n.kind === 'finish')
    return wrap(
      `<path fill="currentColor" d="M12 8h5v50h-5zM17 10h34v24H17z"/><path fill="#1f2f55" d="M17 10h8v8h-8zM33 10h8v8h-8zM25 18h8v8h-8zM41 18h10v8H41zM17 26h8v8h-8zM33 26h8v8h-8z"/>`,
    );
  return wrap(`<path ${p} d="M8 44h48"/><path ${p} stroke-width="5" stroke-dasharray="2 9" d="M10 30h46M16 17h36"/>`);
}
const maps = new Map<string, Track>();
export const roadMap = (S: Stage) => {
  let t = maps.get(S.id);
  if (!t) maps.set(S.id, (t = roadOf(S)));
  return t;
};
/** The stage from above, turned so it fits its box. */
export function mapPath(t: Track, w: number, h: number, pad: number): { d: string; at: (s: number) => [number, number] } {
  const n = t.finish,
    x0 = Math.min(...t.x.subarray(t.start, n)),
    x1 = Math.max(...t.x.subarray(t.start, n)),
    z0 = Math.min(...t.z.subarray(t.start, n)),
    z1 = Math.max(...t.z.subarray(t.start, n)),
    flip = x1 - x0 > z1 - z0 !== w > h,
    W = flip ? z1 - z0 : x1 - x0,
    H = flip ? x1 - x0 : z1 - z0,
    k = Math.min((w - pad * 2) / W, (h - pad * 2) / H),
    at = (s: number): [number, number] => {
      const i = Math.max(0, Math.min(t.n - 1, Math.round(s))),
        a = t.x[i] - x0,
        b = t.z[i] - z0,
        [p, q] = flip ? [b, x1 - x0 - a] : [a, b];
      return [w / 2 + (p - W / 2) * k, h / 2 + (q - H / 2) * k];
    };
  let d = '';
  for (let s = t.start; s <= n; s += 8) {
    const [x, y] = at(s);
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return { d, at };
}
export const medal = (m: number) =>
  m ? `<i class="medal m${m}" title="${['', 'Bronze', 'Silver', 'Gold'][m]}"></i>` : '<i class="medal"></i>';
export const clock = (t: number) => {
  const m = Math.floor(t / 60),
    s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
};
export const delta = (t: number) => `${t >= 0 ? '+' : '−'}${Math.abs(t).toFixed(2)}`;
