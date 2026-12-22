// Turns a hand-written list of straights and corners into a road, one sample per metre.
import { clamp, lerp, wrap } from './math.ts';
import { SURFACE_IDS, type SurfaceId } from './surfaces.ts';

/**
 * The road language. Each word is one piece of road:
 *   s120        straight, 120 m            L45/60      left 45 degrees, 60 m radius      R...  right
 *   +1.2 / -1   after a piece: a crest or dip of that height, 36 m long, in the middle of it
 *   j1.4        after a piece: a 30 m ramp of that height with a sharp drop behind it
 *   w5          half width from here on, in decimetres x10 (w3.2 = 3.2 m each side)
 *   =tarmac     surface from here on
 */
export interface Piece {
  len: number;
  turn: number;
  radius: number;
  hump: number;
  jump: number;
  half: number;
  surface: SurfaceId;
}
export function parseRoad(text: string, half: number, surface: SurfaceId): Piece[] {
  const out: Piece[] = [];
  for (const word of text.trim().split(/\s+/)) {
    let m: RegExpMatchArray | null;
    if ((m = word.match(/^w([\d.]+)$/))) {
      half = +m[1];
      continue;
    }
    if ((m = word.match(/^=(\w+)$/))) {
      surface = m[1] as SurfaceId;
      continue;
    }
    if ((m = word.match(/^s([\d.]+)([+-][\d.]+)?(?:j([\d.]+))?$/))) {
      out.push({ len: +m[1], turn: 0, radius: 0, hump: +(m[2] ?? 0), jump: +(m[3] ?? 0), half, surface });
      continue;
    }
    if ((m = word.match(/^([LR])([\d.]+)\/([\d.]+)([+-][\d.]+)?(?:j([\d.]+))?$/))) {
      const turn = (+m[2] * Math.PI) / 180,
        radius = +m[3];
      out.push({
        len: (turn * radius) / 0.7,
        turn: m[1] === 'R' ? turn : -turn,
        radius,
        hump: +(m[4] ?? 0),
        jump: +(m[5] ?? 0),
        half,
        surface,
      });
      continue;
    }
    throw new Error(`Unknown road word "${word}"`);
  }
  return out;
}

export interface Projection {
  s: number;
  lat: number;
  i: number;
}
export class Track {
  n: number;
  x: Float64Array;
  z: Float64Array;
  y: Float64Array;
  /** Heading in radians: 0 looks along -z, and positive turns right. */
  h: Float64Array;
  /** Curvature, 1/m. Positive bends right. */
  k: Float64Array;
  half: Float64Array;
  bank: Float64Array;
  surf: Uint8Array;
  hump: Float64Array;
  start = 24;
  finish: number;
  minX = 1e9;
  maxX = -1e9;
  minZ = 1e9;
  maxZ = -1e9;
  private cells = new Map<number, number[]>();
  constructor(pieces: Piece[], heading = 0) {
    const X: number[] = [],
      Z: number[] = [],
      H: number[] = [],
      K: number[] = [],
      W: number[] = [],
      S: number[] = [],
      P: number[] = [];
    let x = 0,
      z = 0,
      h = heading,
      left = 0;
    const step = 0.1;
    for (const p of pieces) {
      let d = 0;
      const dir = Math.sign(p.turn),
        k0 = p.radius ? dir / p.radius : 0,
        steps = Math.round(p.len / step);
      for (let q = 0; q < steps; q++) {
        d = q * step;
        const t = d / p.len,
          k = k0 * Math.min(1, t / 0.3, (1 - t) / 0.3);
        if (left <= 1e-9) {
          // one sample each metre
          let up = 0;
          const mid = d - p.len / 2;
          if (p.hump && Math.abs(mid) < 18) up += p.hump * Math.cos((mid / 36) * Math.PI) ** 2;
          if (p.jump) {
            const r = (mid + 24) / 30;
            up += p.jump * (r < 0 ? 0 : r < 1 ? r * r * (1.6 - 0.6 * r) : clamp(1 - (mid - 6) / 9, 0, 1) ** 1.5);
          }
          X.push(x);
          Z.push(z);
          H.push(h);
          K.push(k);
          W.push(p.half);
          S.push(SURFACE_IDS.indexOf(p.surface));
          P.push(up);
          left = 1;
        }
        h += k * step;
        x += Math.sin(h) * step;
        z -= Math.cos(h) * step;
        left -= step;
      }
    }
    const n = (this.n = X.length);
    this.x = Float64Array.from(X);
    this.z = Float64Array.from(Z);
    this.h = Float64Array.from(H);
    this.k = Float64Array.from(K);
    this.surf = Uint8Array.from(S);
    this.hump = Float64Array.from(P);
    this.y = new Float64Array(n);
    this.finish = n - 130;
    this.half = blur(Float64Array.from(W), 8);
    this.bank = blur(
      this.k.map((c) => clamp(c * 2.2, -0.075, 0.075)),
      10,
    );
    for (let i = 0; i < n; i++) {
      this.minX = Math.min(this.minX, X[i]);
      this.maxX = Math.max(this.maxX, X[i]);
      this.minZ = Math.min(this.minZ, Z[i]);
      this.maxZ = Math.max(this.maxZ, Z[i]);
      const c = this.cell(X[i], Z[i]);
      const l = this.cells.get(c);
      if (l) l.push(i);
      else this.cells.set(c, [i]);
    }
  }
  private cell(x: number, z: number) {
    return Math.floor(x / 32) * 4096 + Math.floor(z / 32);
  }
  /** Lays the road over the land: it follows the ground but never too steeply. */
  settle(ground: (x: number, z: number) => number, maxGrade: number, soften: number) {
    let y = Float64Array.from({ length: this.n }, (_, i) => ground(this.x[i], this.z[i]));
    y = blur(y, soften);
    // Halfway between the highest and lowest roads that never pass the steepest allowed slope
    const n = this.n,
      low = Float64Array.from(y),
      high = Float64Array.from(y);
    for (let i = 1; i < n; i++) {
      low[i] = Math.min(low[i], low[i - 1] + maxGrade);
      high[i] = Math.max(high[i], high[i - 1] - maxGrade);
    }
    for (let i = n - 2; i >= 0; i--) {
      low[i] = Math.min(low[i], low[i + 1] + maxGrade);
      high[i] = Math.max(high[i], high[i + 1] - maxGrade);
    }
    y = y.map((_, i) => (low[i] + high[i]) / 2);
    y = blur(y, 14);
    for (let i = 0; i < this.n; i++) y[i] += this.hump[i];
    this.y = blur(y, 1.5);
  }
  /** Every road sample within `r` metres. */
  near(x: number, z: number, r: number, f: (i: number, d2: number) => void) {
    const a = Math.floor((x - r) / 32),
      b = Math.floor((x + r) / 32),
      c = Math.floor((z - r) / 32),
      d = Math.floor((z + r) / 32),
      r2 = r * r;
    for (let i = a; i <= b; i++)
      for (let j = c; j <= d; j++) {
        const l = this.cells.get(i * 4096 + j);
        if (l)
          for (const q of l) {
            const e = (this.x[q] - x) ** 2 + (this.z[q] - z) ** 2;
            if (e < r2) f(q, e);
          }
      }
  }
  /** Finds where a point is along the road. A hint keeps it on the right leg of a hairpin. */
  project(x: number, z: number, hint = -1, reach = 40): Projection {
    let best = 1e18,
      i = 0;
    const a = hint < 0 ? 0 : Math.max(0, Math.floor(hint - reach)),
      b = hint < 0 ? this.n - 1 : Math.min(this.n - 1, Math.ceil(hint + reach));
    for (let q = a; q <= b; q++) {
      const d = (this.x[q] - x) ** 2 + (this.z[q] - z) ** 2;
      if (d < best) {
        best = d;
        i = q;
      }
    }
    return this.at(x, z, i);
  }
  /** Position relative to sample `i`. */
  at(x: number, z: number, i: number): Projection {
    const c = Math.cos(this.h[i]),
      s = Math.sin(this.h[i]),
      dx = x - this.x[i],
      dz = z - this.z[i];
    return { s: clamp(i + dx * s - dz * c, 0, this.n - 1), lat: dx * c + dz * s, i };
  }
  sample(a: Float64Array, s: number) {
    const q = clamp(s, 0, this.n - 1.001),
      i = q | 0;
    return lerp(a[i], a[i + 1], q - i);
  }
  heading(s: number) {
    const q = clamp(s, 0, this.n - 1.001),
      i = q | 0;
    return this.h[i] + wrap(this.h[i + 1] - this.h[i]) * (q - i);
  }
  /** The point `lat` metres right of the centre line. */
  point(s: number, lat = 0) {
    const h = this.heading(s);
    return {
      x: this.sample(this.x, s) + Math.cos(h) * lat,
      z: this.sample(this.z, s) + Math.sin(h) * lat,
      y: this.sample(this.y, s),
      h,
    };
  }
}
/** Three quick box blurs, close to a Gaussian of the given width. */
export function blur(a: Float64Array, sigma: number): Float64Array<ArrayBuffer> {
  const r = Math.max(1, Math.round(sigma)),
    n = a.length;
  let src = Float64Array.from(a);
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float64Array(n);
    let sum = 0;
    const at = (i: number) => src[clamp(i, 0, n - 1)];
    for (let i = -r; i <= r; i++) sum += at(i);
    for (let i = 0; i < n; i++) {
      out[i] = sum / (2 * r + 1);
      sum += at(i + r + 1) - at(i - r);
    }
    src = out;
  }
  return src;
}
