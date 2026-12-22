// The cars. Each body is stretched over a few hand-drawn lines, then painted from a livery sheet.
import * as THREE from 'three';
import { DT, type CarState } from '../sim/car.ts';
import { CARS, type CarId, type CarSpec } from '../sim/cars.ts';
import { clamp, lerp, smooth } from '../sim/math.ts';
import { AIR, Builder, U, at, dress } from './look.ts';

interface Shape {
  /** Heights above the ground along the body, 0 at the nose and 1 at the tail: bonnet, waist and boot. */ top: [
    number,
    number,
  ][];
  /** Where the glass starts, the roof starts, the roof ends and the glass ends. */ cab: [number, number, number, number];
  roof: number;
  sill: number;
  /** Roof width compared with the waist. */ tuck: number;
  flare: number;
  nose: number;
  tail: number;
  parts: (b: Builder, g: Parts) => void;
}
interface Parts {
  w: number;
  f: number;
  r: number;
  y: (h: number) => number;
  z: (t: number) => number;
  top: (t: number) => number;
  lamp: Builder;
  tailLamp: Builder;
  paint: string;
  trim: string;
}
export interface Livery {
  base: string;
  second: string;
  accent: string;
  ink: string;
  rim: string;
  number: string;
  word: string;
  style: number;
}
export const LIVERIES: Record<CarId, Livery[]> = {
  pip: [
    {
      base: '#f2c230',
      second: '#1d3a5f',
      accent: '#ffffff',
      ink: '#1d3a5f',
      rim: '#f4f4f0',
      number: '14',
      word: 'TIDEWELL',
      style: 0,
    },
    {
      base: '#3d8f7a',
      second: '#f3ead6',
      accent: '#f08a3c',
      ink: '#f3ead6',
      rim: '#e9e4d8',
      number: '27',
      word: 'OAKUM',
      style: 1,
    },
  ],
  harrow: [
    {
      base: '#f0e7d2',
      second: '#c8402e',
      accent: '#e8932f',
      ink: '#22252b',
      rim: '#c9a646',
      number: '8',
      word: 'MARROWBY',
      style: 1,
    },
    {
      base: '#2f5d8c',
      second: '#f0e7d2',
      accent: '#e25b38',
      ink: '#f0e7d2',
      rim: '#d8d8d4',
      number: '31',
      word: 'FENWICK OIL',
      style: 0,
    },
  ],
  kestrel: [
    {
      base: '#f4f5f2',
      second: '#e2482d',
      accent: '#1f2f55',
      ink: '#1f2f55',
      rim: '#2a2c31',
      number: '3',
      word: 'NORTHLINE',
      style: 2,
    },
    {
      base: '#1f2f55',
      second: '#37b6c4',
      accent: '#f4f5f2',
      ink: '#f4f5f2',
      rim: '#e8e8e6',
      number: '19',
      word: 'QUILLON',
      style: 2,
    },
  ],
  marlin: [
    {
      base: '#1c7f93',
      second: '#f4efe2',
      accent: '#f0692e',
      ink: '#f4efe2',
      rim: '#f4efe2',
      number: '1',
      word: 'BRASSICA',
      style: 3,
    },
    {
      base: '#d8362a',
      second: '#f4efe2',
      accent: '#2b2b34',
      ink: '#f4efe2',
      rim: '#d9b24a',
      number: '6',
      word: 'HALCYON',
      style: 3,
    },
  ],
  bruin: [
    {
      base: '#d9632b',
      second: '#2d2f33',
      accent: '#f3e6cb',
      ink: '#f3e6cb',
      rim: '#3a3c40',
      number: '44',
      word: 'DRY CREEK',
      style: 0,
    },
    {
      base: '#5f7350',
      second: '#e9dfc4',
      accent: '#e0a52f',
      ink: '#e9dfc4',
      rim: '#d8d4c4',
      number: '52',
      word: 'HIGHFOLD',
      style: 1,
    },
  ],
};
const DARK = '#1b1c20',
  CHROME = '#aab0b6';
const lampPair = (g: Parts, x: number, h: number, t: number, w: number, tall: number, round: boolean, rx = 0) => {
  for (const s of [-1, 1])
    if (round)
      g.lamp.add(new THREE.CylinderGeometry(tall, tall, 0.06, 18).rotateX(Math.PI / 2), '#fff', at(x * s, g.y(h), g.z(t), rx));
    else g.lamp.box(w, tall, 0.08, x * s, g.y(h), g.z(t), '#fff', -s * 0.22, rx);
};
const rearPair = (g: Parts, x: number, h: number, w: number, tall: number) => {
  for (const s of [-1, 1]) g.tailLamp.box(w, tall, 0.06, x * s, g.y(h), g.r - 0.005, '#fff');
};
const spots = (b: Builder, g: Parts, h: number, t: number, n: number, gap: number, r = 0.095) => {
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * gap;
    b.add(new THREE.CylinderGeometry(r * 1.12, r * 0.8, 0.12, 16).rotateX(-Math.PI / 2), DARK, at(x, g.y(h), g.z(t)));
    g.lamp.add(new THREE.CylinderGeometry(r, r, 0.02, 16).rotateX(Math.PI / 2), '#fff', at(x, g.y(h), g.z(t) - 0.065));
  }
};
const wing = (b: Builder, g: Parts, h: number, back: number, span: number, chord: number, c: string, posts: number) => {
  b.box(span, 0.035, chord, 0, g.y(h), g.r + back, c, 0, 0.12);
  b.box(span * 0.98, 0.03, chord * 0.45, 0, g.y(h + 0.09), g.r + back + chord * 0.32, c, 0, 0.3);
  for (const s of [-1, 1]) {
    b.box(0.025, 0.24, chord * 1.25, (s * span) / 2, g.y(h - 0.01), g.r + back, g.trim);
    b.box(0.03, posts, 0.14, s * span * 0.3, g.y(h - posts / 2), g.r + back - 0.03, DARK, 0, -0.15);
  }
};
const SHAPES: Record<CarId, Shape> = {
  pip: {
    top: [
      [0, 0.66],
      [0.05, 0.76],
      [0.2, 0.86],
      [0.3, 0.93],
      [0.8, 0.95],
      [0.97, 0.93],
      [1, 0.86],
    ],
    cab: [0.25, 0.42, 0.87, 0.985],
    roof: 1.35,
    sill: 0.17,
    tuck: 0.74,
    flare: 0.045,
    nose: 0.13,
    tail: 0.06,
    parts: (b, g) => {
      lampPair(g, 0.5, 0.575, -0.003, 0.28, 0.14, false);
      rearPair(g, 0.66, 0.8, 0.16, 0.26);
      b.box(0.66, 0.09, 0.05, 0, g.y(0.58), g.f - 0.01, DARK).box(0.9, 0.11, 0.06, 0, g.y(0.3), g.f - 0.04, DARK);
      b.box(1.12, 0.035, 0.3, 0, g.y(1.335), g.z(0.94), g.paint, 0, 0.1);
      spots(b, g, 0.42, -0.022, 2, 0.84, 0.085);
      b.box(0.36, 0.1, 0.42, 0, g.y(1.39), g.z(0.5), g.paint, 0, 0.08);
    },
  },
  harrow: {
    top: [
      [0, 0.7],
      [0.03, 0.78],
      [0.3, 0.86],
      [0.36, 0.89],
      [0.78, 0.9],
      [0.97, 0.89],
      [1, 0.8],
    ],
    cab: [0.34, 0.475, 0.68, 0.835],
    roof: 1.34,
    sill: 0.22,
    tuck: 0.74,
    flare: 0.075,
    nose: 0.05,
    tail: 0.05,
    parts: (b, g) => {
      b.box(1.36, 0.2, 0.05, 0, g.y(0.63), g.f - 0.005, DARK);
      lampPair(g, 0.56, 0.63, -0.006, 0, 0.09, true);
      lampPair(g, 0.34, 0.63, -0.006, 0, 0.075, true);
      b.box(1.6, 0.1, 0.12, 0, g.y(0.44), g.f - 0.04, CHROME).box(1.6, 0.1, 0.12, 0, g.y(0.46), g.r + 0.04, CHROME);
      rearPair(g, 0.5, 0.68, 0.4, 0.13);
      b.box(1.42, 0.05, 0.24, 0, g.y(0.95), g.z(0.965), g.paint, 0, -0.35);
      spots(b, g, 0.8, -0.022, 4, 0.3, 0.115);
      b.box(0.5, 0.05, 0.4, 0, g.y(0.87), g.z(0.2), g.trim);
    },
  },
  kestrel: {
    top: [
      [0, 0.62],
      [0.05, 0.75],
      [0.22, 0.88],
      [0.29, 0.93],
      [0.8, 0.97],
      [0.97, 0.95],
      [1, 0.84],
    ],
    cab: [0.245, 0.43, 0.86, 0.975],
    roof: 1.38,
    sill: 0.17,
    tuck: 0.74,
    flare: 0.1,
    nose: 0.17,
    tail: 0.05,
    parts: (b, g) => {
      lampPair(g, 0.5, 0.55, -0.002, 0.34, 0.11, false);
      rearPair(g, 0.7, 0.82, 0.22, 0.13);
      b.box(1.0, 0.13, 0.06, 0, g.y(0.32), g.f - 0.04, DARK)
        .box(0.6, 0.06, 0.05, 0, g.y(0.54), g.f - 0.01, DARK)
        .box(1.72, 0.03, 0.3, 0, g.y(0.17), g.f + 0.05, DARK);
      for (const s of [-1, 1])
        b.box(0.2, 0.2, 0.06, s * 0.76, g.y(0.36), g.f + 0.07, DARK).box(
          0.26,
          0.02,
          0.3,
          s * 0.4,
          g.y(0.885),
          g.z(0.17),
          DARK,
          s * 0.1,
          0.1,
        );
      wing(b, g, 1.36, -0.02, 1.62, 0.36, g.trim, 0.34);
      b.box(0.42, 0.11, 0.5, 0, g.y(1.42), g.z(0.48), g.paint, 0, 0.09).box(
        0.36,
        0.07,
        0.03,
        0,
        g.y(1.425),
        g.z(0.48) - 0.255,
        DARK,
      );
      b.box(1.3, 0.2, 0.2, 0, g.y(0.25), g.r - 0.02, DARK);
    },
  },
  marlin: {
    top: [
      [0, 0.5],
      [0.04, 0.6],
      [0.2, 0.76],
      [0.27, 0.82],
      [0.62, 0.9],
      [0.92, 0.93],
      [1, 0.84],
    ],
    cab: [0.2, 0.4, 0.62, 0.9],
    roof: 1.26,
    sill: 0.16,
    tuck: 0.72,
    flare: 0.12,
    nose: 0.12,
    tail: 0.02,
    parts: (b, g) => {
      lampPair(g, 0.52, 0.44, -0.004, 0.34, 0.08, false);
      spots(b, g, 0.6, 0.02, 4, 0.24, 0.1);
      rearPair(g, 0.62, 0.74, 0.42, 0.11);
      b.box(1.1, 0.12, 0.06, 0, g.y(0.3), g.f - 0.04, DARK).box(1.78, 0.03, 0.34, 0, g.y(0.15), g.f + 0.05, DARK);
      wing(b, g, 1.26, 0.02, 1.7, 0.42, g.paint, 0.36);
      b.box(0.62, 0.18, 0.7, 0, g.y(1.3), g.z(0.6), g.paint, 0, 0.05).box(0.54, 0.12, 0.03, 0, g.y(1.31), g.z(0.6) - 0.355, DARK);
      for (const s of [-1, 1]) b.box(0.1, 0.26, 0.5, s * 0.92, g.y(0.68), g.z(0.63), DARK);
      for (let i = 0; i < 4; i++) b.box(0.9, 0.03, 0.09, 0, g.y(1.17 - i * 0.055), g.z(0.75 + i * 0.035), DARK, 0, 0.3);
      b.box(1.5, 0.22, 0.05, 0, g.y(0.5), g.r + 0.005, DARK);
    },
  },
  bruin: {
    top: [
      [0, 0.98],
      [0.03, 1.08],
      [0.24, 1.17],
      [0.3, 1.2],
      [0.56, 1.21],
      [0.57, 1.17],
      [0.98, 1.17],
      [1, 1.12],
    ],
    cab: [0.265, 0.36, 0.53, 0.575],
    roof: 1.82,
    sill: 0.44,
    tuck: 0.8,
    flare: 0.09,
    nose: 0.06,
    tail: 0.01,
    parts: (b, g) => {
      b.box(1.3, 0.24, 0.06, 0, g.y(0.95), g.f - 0.005, DARK);
      lampPair(g, 0.72, 0.97, 0.004, 0.32, 0.19, false);
      rearPair(g, 0.88, 0.95, 0.15, 0.32);
      b.box(1.86, 0.18, 0.2, 0, g.y(0.62), g.f - 0.05, DARK).box(1.86, 0.16, 0.16, 0, g.y(0.6), g.r + 0.05, DARK);
      b.rod(-0.42, g.y(0.6), g.f - 0.15, -0.42, g.y(1.12), g.f - 0.1, 0.035, CHROME)
        .rod(0.42, g.y(0.6), g.f - 0.15, 0.42, g.y(1.12), g.f - 0.1, 0.035, CHROME)
        .rod(-0.42, g.y(1.12), g.f - 0.1, 0.42, g.y(1.12), g.f - 0.1, 0.035, CHROME);
      const z = g.z(0.62);
      for (const s of [-1, 1])
        b.rod(s * 0.78, g.y(1.15), z, s * 0.7, g.y(1.85), z, 0.045, DARK).rod(
          s * 0.7,
          g.y(1.82),
          z,
          s * 0.74,
          g.y(1.18),
          g.z(0.86),
          0.04,
          DARK,
        );
      b.rod(-0.72, g.y(1.85), z, 0.72, g.y(1.85), z, 0.045, DARK);
      spots(b, g, 1.95, 0.615, 4, 0.34, 0.12);
      b.box(1.62, 0.02, 1.7, 0, g.y(1.172), g.z(0.78), DARK);
      b.add(new THREE.TorusGeometry(0.29, 0.12, 10, 22).rotateX(Math.PI / 2), '#26272a', at(0, g.y(1.3), g.z(0.8))).add(
        new THREE.CylinderGeometry(0.2, 0.2, 0.14, 16),
        CHROME,
        at(0, g.y(1.3), g.z(0.8)),
      );
    },
  },
};
const along = (p: [number, number][], t: number) => {
  let i = 0;
  while (i < p.length - 2 && t > p[i + 1][0]) i++;
  return lerp(p[i][1], p[i + 1][1], clamp((t - p[i][0]) / (p[i + 1][0] - p[i][0]), 0, 1));
};
const SHEET = 1024,
  SIDE = 320,
  TOPS = 384;

function shell(S: CarSpec, P: Shape): THREE.BufferGeometry {
  const [W, H, L] = S.size,
    back = S.base - S.front,
    off = (back - S.front) / 2,
    zf = off - L / 2,
    g0 = -S.cg,
    hw = W / 2 - P.flare,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    sheetH = Math.max(H, P.roof) + 0.1;
  const put = (x: number, y: number, z: number, mode: number) => {
    const t = (z - zf) / L;
    let u: number, v: number;
    if (mode === 0) {
      u = x > 0 ? 1 - t : t;
      v = (x > 0 ? 0 : SIDE) + (1 - y / sheetH) * SIDE;
    } else {
      u = t;
      v = SIDE * 2 + (x / W + 0.5) * TOPS;
    }
    pos.push(x, y + g0, z);
    uv.push(u, 1 - v / SHEET);
    return pos.length / 3 - 1;
  };
  const strip = (rows: [number, number][][], zs: number[], mode: number, flip: boolean) => {
    const base: number[][] = rows.map((r, i) => r.map(([x, y]) => put(x, y, zs[i], mode)));
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < rows[i].length - 1; j++) {
        const a = base[i][j],
          b = base[i][j + 1],
          c = base[i + 1][j],
          d = base[i + 1][j + 1];
        if (flip) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
  };
  const axles = [-S.front, back],
    arch = S.wheel * 1.2,
    N = 84,
    zs: number[] = [],
    right: [number, number][][] = [],
    topR: [number, number][][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      z = zf + t * L,
      top = along(P.top, t),
      near = Math.min(...axles.map((a) => Math.abs(z - a))),
      bulge = smooth(arch * 1.75, arch * 0.95, near) * P.flare,
      nose = P.nose * Math.max(0, 1 - t / 0.16) ** 2,
      tail = P.tail * Math.max(0, 1 - (1 - t) / 0.12) ** 2,
      w = (hw + bulge) * (1 - nose - tail);
    let low = P.sill + 0.05 * (nose / Math.max(0.01, P.nose)) + 0.1 * smooth(0.12, 0, 1 - t);
    if (near < arch) low = Math.max(low, S.wheel + Math.sqrt(arch * arch - near * near));
    low = Math.min(low, top - 0.13);
    const mid = lerp(low, top, 0.55);
    zs.push(z);
    right.push([
      [w * 0.95, low],
      [w, Math.min(mid, low + 0.09)],
      [w * 1.004, mid],
      [w * 0.985, top - 0.075],
      [w * 0.955, top - 0.03],
    ]);
    topR.push([
      [w * 0.955, top - 0.03],
      [w * 0.9, top - 0.004],
      [w * 0.6, top + 0.012],
      [w * 0.25, top + 0.022],
      [0, top + 0.024],
    ]);
  }
  const mirror = (r: [number, number][][]) => r.map((q) => q.map(([x, y]) => [-x, y] as [number, number]));
  strip(right, zs, 0, false);
  strip(mirror(right), zs, 0, true);
  strip(topR, zs, 1, false);
  strip(mirror(topR), zs, 1, true);
  for (const [i, f] of [
    [0, true],
    [N, false],
  ] as [number, boolean][]) {
    const r = [...right[i], [right[i][4][0] * 0.94, topR[i][1][1]] as [number, number]],
      rows = [r, mirror([r])[0]],
      u = [2 / SHEET, 1 - (SIDE * 2 + TOPS / 2) / SHEET],
      base = rows.map((q) =>
        q.map(([x, y]) => {
          pos.push(x, y + g0, zs[i]);
          uv.push(i ? 0.985 : 0.012, u[1]);
          return pos.length / 3 - 1;
        }),
      );
    for (let j = 0; j < r.length - 1; j++) {
      const a = base[0][j],
        b = base[0][j + 1],
        c = base[1][j],
        d = base[1][j + 1];
      if (f) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  // Cabin
  const [c0, c1, c2, c3] = P.cab,
    M = 40,
    cz: number[] = [],
    cr: [number, number][][] = [],
    ct: [number, number][][] = [];
  for (let i = 0; i <= M; i++) {
    const t = lerp(c0, c3, i / M),
      belt = along(P.top, t) - 0.02,
      ease = (a: number) => a + 0.1 * Math.sin(a * Math.PI),
      y =
        t < c1
          ? lerp(belt, P.roof - 0.03, ease((t - c0) / (c1 - c0)))
          : t > c2
            ? lerp(belt, P.roof - 0.045, ease((c3 - t) / (c3 - c2)))
            : P.roof - 0.03 * Math.abs((t - lerp(c1, c2, 0.4)) / (c2 - c1)) * 1.3,
      f = clamp((y - belt) / (P.roof - belt), 0, 1),
      wb = hw * 0.93,
      w = lerp(wb, hw * P.tuck, f);
    cz.push(zf + t * L);
    cr.push([
      [wb, belt],
      [lerp(wb, w, 0.5) + 0.012 * f, lerp(belt, y - 0.05, 0.5)],
      [w + 0.01, Math.max(belt, y - 0.05)],
    ]);
    ct.push([
      [w + 0.01, Math.max(belt, y - 0.05)],
      [w * 0.93, y - 0.012],
      [w * 0.55, y + 0.008],
      [0, y + 0.016],
    ]);
  }
  strip(cr, cz, 0, false);
  strip(mirror(cr), cz, 0, true);
  strip(ct, cz, 1, false);
  strip(mirror(ct), cz, 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Paints both sides and the top of a car on one sheet. The second sheet marks what is glass. */
function paintSheet(S: CarSpec, P: Shape, V: Livery): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const make = () => {
      const c = document.createElement('canvas');
      c.width = c.height = SHEET;
      return c;
    },
    A = make(),
    B = make(),
    a = A.getContext('2d')!,
    b = B.getContext('2d')!,
    [W, H, L] = S.size,
    sheetH = Math.max(H, P.roof) + 0.1,
    off = (S.base - 2 * S.front) / 2,
    zf = off - L / 2,
    T = (z: number) => (z - zf) / L,
    px = (t: number) => t * SHEET,
    py = (h: number) => (1 - h / sheetH) * SIDE;
  a.fillStyle = V.base;
  a.fillRect(0, 0, SHEET, SHEET);
  b.fillStyle = '#000';
  b.fillRect(0, 0, SHEET, SHEET);
  const wide = SHEET / L,
    [c0, c1, c2, c3] = P.cab,
    belt = along(P.top, (c1 + c2) / 2),
    f = T(-S.front),
    r = T(S.base - S.front),
    aw = (S.wheel * 1.2) / L;
  const poly = (x: CanvasRenderingContext2D, p: [number, number][], fill: string | CanvasGradient) => {
      x.fillStyle = fill;
      x.beginPath();
      p.forEach(([u, v], i) => (i ? x.lineTo(u, v) : x.moveTo(u, v)));
      x.closePath();
      x.fill();
    },
    line = (p: [number, number][], w: number, c: string) => {
      a.strokeStyle = c;
      a.lineWidth = w;
      a.lineJoin = 'round';
      a.beginPath();
      p.forEach(([u, v], i) => (i ? a.lineTo(u, v) : a.moveTo(u, v)));
      a.stroke();
    };
  for (const side of [0, 1]) {
    for (const x of [a, b]) {
      x.save();
      x.beginPath();
      x.rect(0, side * SIDE, SHEET, SIDE);
      x.clip();
      x.translate(side ? 0 : SHEET, side * SIDE);
      x.scale(side ? 1 : -1, 1);
    }
    // Bands of colour
    const lo = P.sill,
      hi = belt,
      q = (k: number) => py(lerp(lo, hi, k));
    if (V.style === 0) {
      poly(
        a,
        [
          [0, q(0.42)],
          [px(f + aw), q(0.42)],
          [px(r - aw), q(0.62)],
          [SHEET, q(0.95)],
          [SHEET, SIDE],
          [0, SIDE],
        ],
        V.second,
      );
      poly(
        a,
        [
          [0, q(0.5)],
          [px(f + aw), q(0.5)],
          [px(r - aw), q(0.7)],
          [SHEET, q(1.06)],
          [SHEET, q(0.95)],
          [px(r - aw), q(0.62)],
          [px(f + aw), q(0.42)],
          [0, q(0.42)],
        ],
        V.accent,
      );
    }
    if (V.style === 1) {
      a.fillStyle = V.second;
      a.fillRect(0, q(0.62), SHEET, q(0.32) - q(0.62));
      a.fillStyle = V.accent;
      a.fillRect(0, q(0.27), SHEET, q(0.18) - q(0.27));
    }
    if (V.style === 2) {
      poly(
        a,
        [
          [px(0.3), SIDE],
          [px(0.62), q(1.2)],
          [SHEET, q(1.2)],
          [SHEET, SIDE],
        ],
        V.second,
      );
      poly(
        a,
        [
          [px(0.22), SIDE],
          [px(0.54), q(1.2)],
          [px(0.58), q(1.2)],
          [px(0.26), SIDE],
        ],
        V.accent,
      );
      poly(
        a,
        [
          [px(0.66), 0],
          [px(0.58), q(1.1)],
          [SHEET, q(1.1)],
          [SHEET, 0],
        ],
        V.second,
      );
    }
    if (V.style === 3) {
      for (let i = 0; i < 3; i++)
        poly(
          a,
          [
            [0, q(0.74 - i * 0.19)],
            [px(0.5), q(0.62 - i * 0.19)],
            [SHEET, q(1.04 - i * 0.19)],
            [SHEET, q(0.92 - i * 0.19)],
            [px(0.5), q(0.51 - i * 0.19)],
            [0, q(0.63 - i * 0.19)],
          ],
          i === 1 ? V.accent : V.second,
        );
    }
    // Windows
    const top = P.roof - 0.115,
      sky = a.createLinearGradient(0, py(top), 0, py(belt));
    sky.addColorStop(0, '#2b3440');
    sky.addColorStop(1, '#12161c');
    const xAt = (h: number, u0: number, u1: number) => lerp(u0, u1, (h - belt) / (P.roof - belt)),
      low = belt + 0.02,
      mid = lerp(c1, c2, S.id === 'bruin' ? 0.9 : 0.55),
      A0 = xAt(low, c0, c1) + 0.05,
      A1 = xAt(top, c0, c1) + 0.02,
      B1 = xAt(top, c3, c2) - 0.02,
      B0 = xAt(low, c3, c2) - 0.045;
    const win: [number, number][][] = [
      [
        [px(A0), py(low)],
        [px(A1), py(top)],
        [px(mid - 0.008), py(top)],
        [px(mid - 0.008), py(low)],
      ],
    ];
    if (B0 - mid > 0.03)
      win.push([
        [px(mid + 0.012), py(low)],
        [px(mid + 0.012), py(top)],
        [px(B1), py(top)],
        [px(B0), py(low)],
      ]);
    for (const w of win) {
      poly(a, w, sky);
      poly(b, w, '#fff');
      line([...w, w[0], w[1]], 4, '#15171b');
    }
    // Door, handle and sill
    const d0 = f + aw + 0.012,
      d1 = mid + 0.002,
      ink = 'rgba(12,14,18,.62)';
    line(
      [
        [px(A0 - 0.01), py(belt)],
        [px(d0), py(belt - 0.12)],
        [px(d0), py(lo + 0.1)],
        [px(d1), py(lo + 0.1)],
        [px(d1), py(belt)],
      ],
      2.5,
      ink,
    );
    a.fillStyle = ink;
    a.fillRect(px(d1 - 0.05), py(belt - 0.1), 26, 6);
    a.fillStyle = '#1a1b1f';
    a.fillRect(0, py(lo + 0.07), SHEET, 60);
    line(
      [
        [0, py(belt + 0.005)],
        [SHEET, py(belt + 0.005)],
      ],
      1.5,
      'rgba(0,0,0,.25)',
    );
    line(
      [
        [px(r + aw * 1.25), py(belt)],
        [px(r + aw * 1.25), py(lo + 0.1)],
      ],
      2,
      'rgba(0,0,0,.3)',
    );
    line(
      [
        [px(f - aw * 1.22), py(belt)],
        [px(f - aw * 1.22), py(lo + 0.1)],
      ],
      2,
      'rgba(0,0,0,.3)',
    );
    for (const x of [a, b]) x.restore();
    // Words read the right way on each side
    a.save();
    a.beginPath();
    a.rect(0, side * SIDE, SHEET, SIDE);
    a.clip();
    a.translate(0, side * SIDE);
    const X = (t: number) => (side ? t : 1 - t) * SHEET,
      dm = (d0 + d1) / 2,
      dy = py(lerp(lo, belt, 0.6)),
      R = 0.2 * wide;
    a.fillStyle = '#fbfaf4';
    a.beginPath();
    a.roundRect(X(dm) - R * 1.15, dy - R, R * 2.3, R * 2, R * 0.35);
    a.fill();
    a.strokeStyle = '#15171b';
    a.lineWidth = 3;
    a.stroke();
    a.fillStyle = '#15171b';
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.font = `900 ${R * 1.75}px "Arial Narrow", Arial, sans-serif`;
    a.fillText(V.number, X(dm), dy + R * 0.1);
    a.fillStyle = V.ink;
    const rear = (r - aw + d1) / 2;
    a.font = `italic 900 ${0.12 * wide}px Arial, sans-serif`;
    a.lineWidth = 5;
    a.strokeStyle = V.base;
    const word = V.word,
      at2 = S.id === 'bruin' ? 0.62 : rear;
    if (r - aw - d1 > 0.1 && V.style !== 2) {
      a.strokeText(word, X(at2), py(belt - 0.12), (r - aw - d1) * SHEET * 1.6);
      a.fillText(word, X(at2), py(belt - 0.12), (r - aw - d1) * SHEET * 1.6);
    }
    a.restore();
  }
  // Top view: nose at the left, driver's right at the bottom
  for (const x of [a, b]) {
    x.save();
    x.translate(0, SIDE * 2);
    x.beginPath();
    x.rect(0, 0, SHEET, TOPS);
    x.clip();
  }
  const m = TOPS / 2,
    wx = (k: number) => (k / W) * TOPS;
  if (V.style === 1 || V.style === 3) {
    a.fillStyle = V.second;
    a.fillRect(0, m - wx(0.34), SHEET, wx(0.24));
    a.fillRect(0, m + wx(0.1), SHEET, wx(0.24));
    a.fillStyle = V.accent;
    a.fillRect(0, m - wx(0.06), SHEET, wx(0.12));
  }
  if (V.style === 0) {
    poly(
      a,
      [
        [0, m - wx(0.5)],
        [px(c0), m - wx(0.24)],
        [px(c0), m + wx(0.24)],
        [0, m + wx(0.5)],
      ],
      V.second,
    );
    a.fillStyle = V.second;
    a.fillRect(px(c1), 0, px(c2 - c1), TOPS);
  }
  if (V.style === 2) {
    a.fillStyle = V.second;
    a.fillRect(px(0.6), 0, SHEET, TOPS);
    poly(
      a,
      [
        [0, 0],
        [px(0.24), 0],
        [px(0.12), TOPS],
        [0, TOPS],
      ],
      V.second,
    );
    poly(
      a,
      [
        [px(0.26), 0],
        [px(0.3), 0],
        [px(0.18), TOPS],
        [px(0.14), TOPS],
      ],
      V.accent,
    );
  }
  line(
    [
      [px(0.035), 6],
      [px(0.035), TOPS - 6],
    ],
    2.5,
    'rgba(10,12,16,.5)',
  );
  for (const s of [-1, 1])
    line(
      [
        [px(0.035), m + s * wx(hwOf(S, P) * 0.84)],
        [px(c0 - 0.01), m + s * wx(hwOf(S, P) * 0.8)],
      ],
      2.5,
      'rgba(10,12,16,.45)',
    );
  const glass = (t0: number, t1: number, w0: number, w1: number) => {
      const p: [number, number][] = [
          [px(t0), m - wx(w0)],
          [px(t1), m - wx(w1)],
          [px(t1), m + wx(w1)],
          [px(t0), m + wx(w0)],
        ],
        g = a.createLinearGradient(px(t0), 0, px(t1), 0);
      g.addColorStop(0, '#141a21');
      g.addColorStop(1, '#2c3643');
      poly(a, p, g);
      poly(b, p, '#fff');
      line([...p, p[0], p[1]], 5, '#15171b');
    },
    hb = hwOf(S, P) * 0.93,
    hr = hwOf(S, P) * P.tuck;
  glass(c0 + 0.012, lerp(c0, c1, 0.93), hb * 0.9, hr * 0.92);
  if (S.id !== 'marlin') glass(c3 - 0.012, lerp(c3, c2, 0.86), hb * 0.88, hr * 0.9);
  a.fillStyle = V.accent;
  a.fillRect(px(lerp(c0, c1, 0.82)), m - wx(hr * 0.93), px((c1 - c0) * 0.13), wx(hr * 1.86));
  a.fillStyle = '#fbfaf4';
  a.beginPath();
  a.roundRect(px((c1 + c2) / 2 + 0.03) - 44, m - 58, 88, 116, 14);
  a.fill();
  a.save();
  a.translate(px((c1 + c2) / 2 + 0.03), m);
  a.rotate(-Math.PI / 2);
  a.scale(-1, 1);
  a.fillStyle = '#15171b';
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  a.font = '900 84px "Arial Narrow", Arial';
  a.fillText(V.number, 0, 5);
  a.restore();
  a.save();
  a.translate(px(c0 * (S.id === 'harrow' || S.id === 'kestrel' ? 0.36 : 0.62)), m);
  a.rotate(Math.PI / 2);
  a.scale(-1, 1);
  a.fillStyle = V.ink;
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  a.font = 'italic 900 40px Arial';
  a.lineWidth = 7;
  a.strokeStyle = V.style === 0 ? V.second : V.base;
  if (V.style === 0) a.fillStyle = V.accent;
  a.strokeText(V.word, 0, 0, TOPS * 0.6);
  a.fillText(V.word, 0, 0, TOPS * 0.6);
  a.restore();
  for (const x of [a, b]) x.restore();
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return [tex(A, true), tex(B, false)];
}
const hwOf = (S: CarSpec, P: Shape) => S.size[0] / 2 - P.flare;
function wheelGeometry(S: CarSpec, rim: string): THREE.BufferGeometry {
  const b = new Builder(),
    R = S.wheel,
    w = S.id === 'bruin' ? 0.27 : 0.21,
    r = R * 0.66,
    prof = [
      [r, -w / 2],
      [R * 0.93, -w / 2],
      [R, -w * 0.36],
      [R, w * 0.36],
      [R * 0.93, w / 2],
      [r, w / 2],
    ].map(([a, c]) => new THREE.Vector2(a, c));
  b.add(new THREE.LatheGeometry(prof, 30).rotateZ(Math.PI / 2), '#222327');
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * 6.283;
    for (const s of [-1, 1])
      b.add(
        new THREE.BoxGeometry(w * 0.4, 0.018, R * 0.11),
        '#1a1b1e',
        new THREE.Matrix4().makeRotationX(a + s * 0.05).multiply(at(s * w * 0.23, R + 0.004, 0)),
      );
  }
  b.add(new THREE.CylinderGeometry(r * 1.01, r * 1.01, w * 0.9, 26, 1, true).rotateZ(Math.PI / 2), '#4a4c50');
  b.add(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.03, 22).rotateZ(Math.PI / 2), '#5c5e62');
  const n = S.id === 'harrow' ? 8 : S.id === 'bruin' ? 6 : S.id === 'marlin' ? 5 : 7;
  for (const s of [-1, 1]) {
    b.add(new THREE.TorusGeometry(r * 0.95, 0.022, 8, 28).rotateY(Math.PI / 2), rim, at(s * w * 0.42, 0, 0));
    b.add(new THREE.CylinderGeometry(r * 0.27, r * 0.27, 0.05, 14).rotateZ(Math.PI / 2), rim, at(s * w * 0.36, 0, 0));
    for (let i = 0; i < n; i++)
      b.add(
        new THREE.BoxGeometry(0.035, r * 0.82, r * (n < 6 ? 0.34 : 0.2)),
        rim,
        new THREE.Matrix4().makeRotationX((i / n) * 6.283).multiply(at(s * w * 0.36, r * 0.54, 0)),
      );
  }
  return b.build();
}
const DENTS = 14;
export class CarView {
  group = new THREE.Group();
  private shell = new THREE.Group();
  private wheels: THREE.Mesh[] = [];
  private S: CarSpec;
  private lamp: THREE.MeshBasicMaterial;
  private tail: THREE.MeshBasicMaterial;
  private dents = { value: Array.from({ length: DENTS }, () => new THREE.Vector4()) };
  private dirt = { value: 0 };
  private dirtCol = { value: new THREE.Color('#8a7458') };
  private ghost: boolean;
  private old = new THREE.Quaternion();
  private trash: { dispose(): void }[] = [];
  spots: THREE.SpotLight[] = [];
  constructor(id: CarId, livery = 0, opt: { ghost?: boolean; night?: boolean; dirt?: string } = {}) {
    const S = (this.S = CARS[id]),
      P = SHAPES[id],
      V = LIVERIES[id][livery % LIVERIES[id].length],
      L = S.size[2],
      back = S.base - S.front,
      off = (back - S.front) / 2;
    this.ghost = !!opt.ghost;
    if (opt.dirt) this.dirtCol.value.set(opt.dirt);
    const [map, gloss] = paintSheet(S, P, V);
    this.trash.push(map, gloss);
    const D = this.dents,
      dirt = this.dirt,
      dirtCol = this.dirtCol;
    const body = (key: string, sheet: boolean, m: THREE.MeshLambertMaterial) =>
      dress(m, 'car' + key, (s) => {
        Object.assign(s.uniforms, { uDents: D, uDirt: dirt, uDirtCol: dirtCol, uGloss: { value: gloss } });
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\nuniform vec4 uDents[${DENTS}]; varying vec3 vL, vWp, vWn;`)
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\nvL = position; for (int i = 0; i < ${DENTS}; i++) { vec3 q = position - uDents[i].xyz; float k = uDents[i].w * exp(-dot(q, q) * 5.5); if (k > 0.002) { vec3 inw = normalize(vec3(0.0, 0.1, position.z * 0.25) - position); transformed += inw * k * (0.8 + 0.5 * sin(position.y * 31.0 + position.z * 23.0 + position.x * 17.0)); } } vWn = mat3(modelMatrix) * normal; vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
          );
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>\nvarying vec3 vL, vWp, vWn; uniform float uDirt; uniform vec3 uDirtCol, uSunCol; uniform sampler2D uGloss, uNoise; float gGlass, gMud;`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>\ngGlass = ${sheet ? 'texture2D(uGloss, vMapUv).r' : '0.0'}; float mn = texture2D(uNoise, vL.zy * 0.7 + vL.x * 0.3).g * 0.6 + texture2D(uNoise, vL.zy * 2.9).a * 0.4; gMud = smoothstep(0.62, 0.3, mn + (vL.y + ${S.cg.toFixed(2)}) * 0.62 - uDirt * 0.85) * min(1.0, uDirt * 2.0) * (1.0 - 0.6 * gGlass); diffuseColor.rgb = mix(diffuseColor.rgb, uDirtCol * (0.75 + 0.4 * mn), gMud * 0.9);`,
          )
          .replace(
            '#include <opaque_fragment>',
            `{ vec3 V = normalize(vWp - cameraPosition), M = normalize(vWn); if (dot(M, V) > 0.0) M = -M; vec3 R = reflect(V, M); float F = mix(0.035, 0.09, gGlass) + mix(0.42, 0.9, gGlass) * pow(1.0 - max(0.0, dot(-V, M)), 4.0); vec3 sk = mix(skyTint(R), uZenith, 1.0 - exp(-max(R.y, 0.0) * 3.0)); sk = mix(uHorizon * 0.25, sk, smoothstep(-0.05, 0.12, R.y)); float cl = (1.0 - gMud * 0.92) * ${sheet ? '1.0' : '0.5'}; outgoingLight = mix(outgoingLight, sk, F * cl); outgoingLight += uSunCol * (smoothstep(0.992, 0.998, dot(R, uSun)) * 1.6 + smoothstep(0.93, 0.95, dot(R, uSun)) * 0.12) * cl * (1.0 - uNight * 0.7); }\n#include <opaque_fragment>`,
          );
      });
    const g = shell(S, P),
      m = body('sheet', true, new THREE.MeshLambertMaterial({ map })),
      b = new Builder(),
      lamp = new Builder(),
      tailLamp = new Builder(),
      G: Parts = {
        w: S.size[0],
        f: off - L / 2,
        r: off + L / 2,
        y: (h) => h - S.cg,
        z: (t) => off - L / 2 + t * L,
        top: (t) => along(P.top, t),
        lamp,
        tailLamp,
        paint: V.base,
        trim: V.second,
      };
    P.parts(b, G);
    const hw = S.size[0] / 2;
    b.box((hw - 0.26) * 2, 0.34, L * 0.93, 0, G.y(P.sill + 0.24), off, '#121316'); // dark underside, seen through the wheel arches
    for (const s of [-1, 1]) {
      const mz = G.z(lerp(P.cab[0], P.cab[1], 0.42)),
        my = G.y(G.top(P.cab[0]) + 0.1);
      b.box(0.2, 0.12, 0.09, s * (hw - 0.02), my, mz, V.base).box(0.12, 0.03, 0.04, s * (hw - 0.14), my - 0.04, mz + 0.01, DARK);
      b.box(0.3, S.wheel * 0.82, 0.02, s * S.track * 0.5, G.y(S.wheel * 0.62), back + S.wheel * 1.42, V.accent, 0, 0.12).box(
        0.26,
        S.wheel * 0.8,
        0.02,
        s * S.track * 0.5,
        G.y(S.wheel * 0.65),
        -S.front + S.wheel * 1.36,
        DARK,
        0,
        0.12,
      );
    }
    {
      const rw = (hw - P.flare) * 2 * (1 - P.tail),
        fw = (hw - P.flare) * 2 * (1 - P.nose),
        h = P.sill + 0.17;
      if (id !== 'bruin' && id !== 'harrow')
        b.box(rw * 0.99, 0.3, 0.13, 0, G.y(h), G.r + 0.01, V.second)
          .box(rw * 0.86, 0.12, 0.14, 0, G.y(h - 0.09), G.r + 0.025, DARK)
          .box(fw * 0.98, 0.2, 0.12, 0, G.y(h - 0.02), G.f + 0.01, V.second);
      if (id !== 'bruin') b.box(rw * 0.72, 0.012, 0.01, 0, G.y(h + 0.2), G.r + 0.004, '#22242a');
    }
    b.box(0.46, 0.12, 0.02, 0, G.y(P.sill + 0.3), G.f - 0.07, '#f4f2e8')
      .box(0.46, 0.12, 0.02, 0, G.y(P.sill + 0.24), G.r + 0.085, '#f0d34a')
      .rod(0.42, G.y(P.sill + 0.03), G.r - 0.2, 0.42, G.y(P.sill + 0.04), G.r + 0.09, 0.045, CHROME)
      .rod(0, G.y(P.roof), G.z(P.cab[2]) - 0.1, 0, G.y(P.roof + 0.42), G.z(P.cab[2]) + 0.1, 0.006, DARK);
    const parts = b.build(),
      pm = body('parts', false, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.lamp = dress(new THREE.MeshBasicMaterial({ color: opt.night ? '#fff6dc' : '#dfe6ea' }), 'lamp');
    this.tail = dress(new THREE.MeshBasicMaterial({ color: '#5a0d0c' }), 'lamp');
    if (opt.night) this.lamp.color.multiplyScalar(3);
    for (const [ge, ma, sh] of [
      [g, m, true],
      [parts, pm, true],
      [lamp.build(), this.lamp, false],
      [tailLamp.build(), this.tail, false],
    ] as [THREE.BufferGeometry, THREE.Material, boolean][]) {
      const o = new THREE.Mesh(ge, ma);
      o.castShadow = sh && !this.ghost;
      o.receiveShadow = sh;
      this.shell.add(o);
      this.trash.push(ge, ma);
    }
    const wg = wheelGeometry(S, V.rim),
      wm = body('wheel', false, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.trash.push(wg, wm);
    for (let i = 0; i < 4; i++) {
      const o = new THREE.Mesh(wg, wm);
      o.castShadow = !this.ghost;
      o.receiveShadow = true;
      o.rotation.order = 'YXZ';
      this.wheels.push(o);
      this.group.add(o);
    }
    this.group.add(this.shell);
    if (this.ghost)
      this.group.traverse((o) => {
        const q = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (q) {
          q.transparent = true;
          q.opacity = 0.34;
          q.depthWrite = false;
        }
      });
    if (opt.night)
      for (const s of [-1, 1]) {
        const l = new THREE.SpotLight('#ffeecb', 900, 150, s ? 0.52 : 0.5, 0.75, 1.55);
        l.position.set(s * 0.5, 0.35, G.f - 0.1);
        l.target.position.set(s * 2.2, -1.5, G.f - 26);
        this.shell.add(l, l.target);
        this.spots.push(l);
      }
  }
  /** Poses the car. `k` blends from the last physics step so motion is smooth at any frame rate. */
  update(c: CarState, dirt = 0) {
    const q = this.group.quaternion;
    q.set(c.qx, c.qy, c.qz, c.qw);
    this.group.position.set(c.px, c.py, c.pz);
    this.old.copy(q);
    const S = this.S,
      top = S.cg - S.wheel + 0.02 + S.travel * 0.42,
      back = S.base - S.front;
    c.wheels.forEach((w, i) => {
      const o = this.wheels[i];
      o.position.set((i % 2 ? 0.5 : -0.5) * S.track, -(top - Math.min(w.squash, S.travel * 0.95)), i < 2 ? -S.front : back);
      o.rotation.set(-w.angle, i < 2 ? -c.steer : 0, w.flat ? 0.05 : 0);
    });
    this.dirt.value = dirt;
    this.tail.color.set(c.brake > 0.05 && c.gear > 0 ? '#ff1c0a' : '#6a100d');
    c.damage.dents.forEach((d, i) => {
      if (i < DENTS) this.dents.value[i].set(d.x, d.y, d.z, d.d);
    });
    for (let i = c.damage.dents.length; i < DENTS; i++) this.dents.value[i].w = 0;
  }
  dispose() {
    for (const t of this.trash) t.dispose();
    for (const l of this.spots) l.dispose();
  }
}
void AIR;
void U;
void DT;
