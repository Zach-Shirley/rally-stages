// Trees and grass. Near trees are leafy cards with shadows; far ones are simple painted shapes.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, rng, wrap } from '../sim/math.ts';
import type { RegionId } from '../sim/regions.ts';
import { TILE, type Terrain, type Tree } from '../sim/terrain.ts';
import { PAINT } from './ground.ts';
import { PALETTES, dress } from './look.ts';

/** A crown is a list of soft balls: x, y, z, width, height. */
interface Kind {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  tiny?: THREE.BufferGeometry;
  /** For trees only a few pixels tall: the same outline in very few triangles. */ speck?: THREE.BufferGeometry;
  needle: boolean;
}
type Ball = [number, number, number, number, number];
class Leafy {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  bark: number[] = [];
  vert(x: number, y: number, z: number, n: THREE.Vector3, k: number, u: number, v: number, bark = 0) {
    this.pos.push(x, y, z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(k, k, k);
    this.uv.push(u, 0.08 + v * 0.92);
    this.bark.push(bark);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aBark', new THREE.Float32BufferAttribute(this.bark, 1));
    return mergeVertices(g); // shared corners are then worked out once
  }
  solid(g: THREE.BufferGeometry, bark: number, shade: (x: number, y: number, z: number) => number) {
    const q = g.index ? g.toNonIndexed() : g,
      p = q.attributes.position,
      n = q.attributes.normal,
      v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(n, i);
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(v.x, v.y, v.z);
      const k = shade(p.getX(i), p.getY(i), p.getZ(i));
      this.col.push(k, k, k);
      this.uv.push(0.5, 0.02);
      this.bark.push(bark);
    }
    return this;
  }
  limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number, seg = 6) {
    const a = new THREE.Vector3(ax, ay, az),
      b = new THREE.Vector3(bx, by, bz),
      d = b.clone().sub(a),
      g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true);
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    return this.solid(g, 1, () => 1);
  }
  /** Leaf cards spread over a ball, lit as if the ball were solid. */
  puff([x, y, z, w, h]: Ball, cards: number, size: number, r: () => number, mid: THREE.Vector3, low: number, high: number) {
    for (let i = 0; i < cards; i++) {
      const v = 1 - (2 * (i + 0.5)) / cards,
        a = i * 2.39996 + r() * 0.5,
        s = Math.sqrt(1 - v * v),
        n = new THREE.Vector3(Math.cos(a) * s, v, Math.sin(a) * s),
        k = 0.82 + r() * 0.2,
        c = new THREE.Vector3(x + n.x * w * k, y + n.y * h * k, z + n.z * w * k),
        q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          n
            .clone()
            .add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.1))
            .normalize(),
        ),
        sp = r() * 6.28,
        S = size * (0.8 + r() * 0.45),
        L = c.clone().sub(mid).normalize().lerp(n, 0.45).normalize();
      L.y += 0.18;
      L.normalize();
      const P = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([u, t]) =>
          new THREE.Vector3((u * Math.cos(sp) - t * Math.sin(sp)) * S, (u * Math.sin(sp) + t * Math.cos(sp)) * S, 0)
            .applyQuaternion(q)
            .add(c),
        ),
        UV = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        sh = clamp(0.6 + 0.4 * ((c.y - low) / (high - low)), 0.5, 1) * (0.92 + r() * 0.16);
      for (const e of [0, 1, 2, 0, 2, 3]) this.vert(P[e].x, P[e].y, P[e].z, L, sh, UV[e][0], UV[e][1]);
    }
  }
}
function leafy(balls: Ball[], trunk: (L: Leafy) => void, cards: number, size: number, seed: number): Kind {
  const r = rng(seed),
    N = new Leafy(),
    F = new Leafy(),
    Y = new Leafy(),
    mid = new THREE.Vector3();
  let low = 1e9,
    high = -1e9;
  for (const b of balls) {
    mid.add(new THREE.Vector3(b[0], b[1], b[2]));
    low = Math.min(low, b[1] - b[4]);
    high = Math.max(high, b[1] + b[4]);
  }
  mid.multiplyScalar(1 / balls.length);
  mid.y -= (high - low) * 0.15;
  trunk(N);
  trunk(F);
  const big = Math.max(...balls.map((b) => b[3] * b[4])),
    vol = balls.reduce((a, b) => a + b[3] * b[4], 0);
  for (const b of balls) {
    N.puff(b, Math.max(5, Math.round((cards * b[3] * b[4]) / vol)), size, r, mid, low, high);
    const g = new THREE.IcosahedronGeometry(1, b[3] * b[4] > big * 0.94 ? 1 : 0),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const q = Math.sin(p.getX(i) * 9.1 + b[0] * 3) * Math.cos(p.getZ(i) * 8.3 + p.getY(i) * 7.7) * 0.13 + 1.02;
      p.setXYZ(i, p.getX(i) * b[3] * q + b[0], p.getY(i) * b[4] * q + b[1], p.getZ(i) * b[3] * q + b[2]);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal,
      v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i))
        .sub(mid)
        .normalize()
        .multiplyScalar(0.9)
        .add(new THREE.Vector3(n.getX(i), n.getY(i) + 0.15, n.getZ(i)).multiplyScalar(0.6))
        .normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    F.solid(g, 0, (_x, y) => 0.58 + 0.42 * clamp((y - low) / (high - low), 0, 1));
  }
  Y.limb(0, -0.3, 0, 0, low + (high - low) * 0.4, 0, 0.24, 0.16, 4);
  [...balls]
    .sort((a, b) => b[3] * b[4] - a[3] * a[4])
    .slice(0, 3)
    .forEach((b) => {
      const g = new THREE.IcosahedronGeometry(1, 0);
      g.scale(b[3] * 1.22, b[4] * 1.2, b[3] * 1.22);
      g.translate(b[0], b[1], b[2]);
      const p = g.attributes.position,
        n = g.attributes.normal,
        v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.set(p.getX(i), p.getY(i), p.getZ(i)).sub(mid).normalize();
        n.setXYZ(i, v.x, v.y, v.z);
      }
      Y.solid(g, 0, (_x, y) => 0.58 + 0.42 * clamp((y - low) / (high - low), 0, 1));
    });
  // One lumpy ball over the whole crown
  const B = new Leafy(),
    wide = Math.max(...balls.map((b) => Math.hypot(b[0], b[2]) * 0.8 + b[3])),
    g = new THREE.IcosahedronGeometry(1, 0),
    p = g.attributes.position;
  g.scale(wide * 1.08, (high - low) * 0.56, wide * 1.08);
  g.translate(0, (low + high) / 2, 0);
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).sub(mid).normalize();
    g.attributes.normal.setXYZ(i, v.x, v.y, v.z);
  }
  B.solid(g, 0, (_x, y) => 0.58 + 0.42 * clamp((y - low) / (high - low), 0, 1));
  return { near: N.geo(), far: F.geo(), tiny: Y.geo(), speck: B.geo(), needle: false };
}
/** Tiered evergreen, `lean` narrows it. */
function fir(height: number, width: number, tiers: number, seed: number, snow = false): Kind {
  const r = rng(seed),
    N = new Leafy(),
    F = new Leafy();
  for (const q of [N, F]) q.limb(0, 0, 0, 0, height * 0.94, 0, height * 0.02, 0.02, 6);
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1),
      y = height * (0.12 + 0.84 * f),
      L = width * (1 - f) ** 0.85 + 0.18,
      n = Math.round(8 - 3 * f);
    for (let i = 0; i < n; i++) {
      const a = ((i + r() * 0.6) / n) * 6.283 + t * 1.7,
        c = Math.cos(a),
        s = Math.sin(a),
        len = L * (0.85 + r() * 0.3),
        wd = len * 0.46 + 0.05,
        drop = 0.35 + r() * 0.2,
        pt = (u: number, e: number) =>
          new THREE.Vector3(
            c * len * u - s * wd * e,
            y - drop * len * u ** 1.5 - Math.abs(e) * wd * 0.4,
            s * len * u + c * wd * e,
          ),
        nn = (u: number, e: number) =>
          new THREE.Vector3(c * (0.4 + 0.6 * u) - s * e * 0.5, 0.7, s * (0.4 + 0.6 * u) + c * e * 0.5).normalize(),
        k = 0.55 + 0.25 * f;
      for (const e of [-1, 1]) {
        const P: [number, number][] =
          e > 0
            ? [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
                [1, 1],
                [0, 1],
              ]
            : [
                [0, 0],
                [1, -1],
                [1, 0],
                [0, 0],
                [0, -1],
                [1, -1],
              ];
        for (const [u, d] of P) {
          const p = pt(u, d);
          N.vert(p.x, p.y, p.z, nn(u, d), k + 0.4 * u, 0.5 + d * 0.5, u);
        }
      }
    }
  }
  const T = 5;
  for (let t = 0; t < T; t++) {
    const f = t / T,
      y0 = height * (0.1 + 0.8 * f),
      hh = height * 0.32 * (1 - f * 0.4),
      g = new THREE.ConeGeometry(width * (1 - f) ** 0.85 * 0.92 + 0.12, hh, 7, 1, true);
    g.rotateY(t * 1.3);
    g.translate(0, y0 + hh / 2, 0);
    const rr = width * (1 - f) + 0.1;
    F.solid(g, 0, (x, _y, z) => 0.5 + 0.45 * Math.min(1, Math.hypot(x, z) / rr) + 0.1 * f);
  }
  void snow;
  const B = new Leafy();
  for (const [f, tall] of [
    [0, 0.58],
    [0.42, 0.56],
  ]) {
    const w = width * (1 - f) ** 0.85 * 0.9 + 0.12,
      g = new THREE.ConeGeometry(w, height * tall, 5, 1, true);
    g.rotateY(f * 3);
    g.translate(0, height * (0.1 + f + tall / 2), 0);
    B.solid(g, 0, (x, _y, z) => 0.5 + 0.45 * Math.min(1, Math.hypot(x, z) / w) + 0.1 * f);
  }
  return { near: N.geo(), far: F.geo(), speck: B.geo(), needle: true };
}
function cactus(): Kind {
  const L = new Leafy();
  const arm = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number) => {
    const a = new THREE.Vector3(ax, ay, az),
      b = new THREE.Vector3(bx, by, bz),
      d = b.clone().sub(a),
      g = new THREE.CapsuleGeometry(r0, d.length(), 4, 9);
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    L.solid(g, 0, (x, y, z) => 0.8 + 0.2 * Math.sin(Math.atan2(z - (az + bz) / 2, x - (ax + bx) / 2) * 9) + y * 0.01);
  };
  arm(0, 0, 0, 0, 4.6, 0, 0.3);
  arm(0.1, 2.0, 0, 1.0, 2.3, 0.1, 0.19);
  arm(1.0, 2.3, 0.1, 1.05, 3.9, 0.1, 0.19);
  arm(-0.1, 1.5, 0, -0.85, 1.75, -0.2, 0.17);
  arm(-0.85, 1.75, -0.2, -0.9, 2.9, -0.2, 0.17);
  return { near: L.geo(), far: L.geo(), needle: false };
}

const oak = (s: number) =>
  leafy(
    [
      [0, 5.6, 0, 2.5, 2.2],
      [1.7, 4.7, 0.6, 1.8, 1.5],
      [-1.6, 4.9, -0.7, 1.9, 1.6],
      [0.3, 4.4, -1.7, 1.6, 1.4],
      [-0.4, 4.3, 1.7, 1.7, 1.4],
      [0.4, 7.3, 0.1, 1.6, 1.4],
    ],
    (L) => {
      L.limb(0, -0.3, 0, 0.1, 3.4, 0, 0.3, 0.2)
        .limb(0.1, 2.8, 0, 1.4, 4.6, 0.5, 0.14, 0.07)
        .limb(0.1, 2.9, 0, -1.3, 4.7, -0.6, 0.14, 0.07);
    },
    92,
    0.86,
    s,
  );
const birch = (s: number) =>
  leafy(
    [
      [0, 7.4, 0, 1.2, 1.6],
      [0.5, 5.8, 0.3, 1.5, 1.5],
      [-0.5, 5.2, -0.3, 1.5, 1.4],
      [0.1, 4.1, 0.2, 1.3, 1.1],
    ],
    (L) => {
      L.limb(0, -0.3, 0, 0.15, 7.6, 0, 0.15, 0.05);
    },
    70,
    0.7,
    s,
  );
function kinds(id: RegionId): { k: Kind; share: number; colors: string[]; wide: number }[] {
  const c = PALETTES[id].leaves;
  switch (id) {
    case 'forest':
      return [
        { k: oak(1), share: 0.46, colors: c, wide: 0.3 },
        { k: birch(2), share: 0.27, colors: [c[2], c[0], c[3], c[2]], wide: 0.25 },
        { k: fir(10.5, 2.5, 13, 3), share: 0.27, colors: ['#3f5a38', '#4a6238', '#37503a'], wide: 0.2 },
      ];
    case 'snow':
      return [
        { k: fir(11, 2.3, 14, 4), share: 0.68, colors: c, wide: 0.2 },
        { k: fir(7.5, 2.4, 10, 5), share: 0.24, colors: c, wide: 0.3 },
        {
          k: leafy(
            [
              [0, 4.8, 0, 1.0, 1.3],
              [0.4, 3.8, 0.2, 1.1, 1.0],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0.1, 5.4, 0, 0.12, 0.03)
                .limb(0, 2.4, 0, 0.9, 4, 0.2, 0.05, 0.02)
                .limb(0, 2.8, 0, -0.8, 4.4, -0.3, 0.05, 0.02);
            },
            26,
            0.5,
            6,
          ),
          share: 0.08,
          colors: ['#8a6d4a', '#9a7a50'],
          wide: 0.2,
        },
      ];
    case 'coast':
      return [
        {
          k: leafy(
            [
              [0, 3.1, 0, 1.6, 1.2],
              [1.0, 2.7, 0.5, 1.1, 0.9],
              [-0.9, 2.8, -0.5, 1.2, 1.0],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0.2, 1.6, 0.1, 0.26, 0.17)
                .limb(0.2, 1.5, 0.1, 0.9, 2.6, 0.4, 0.12, 0.06)
                .limb(0.2, 1.5, 0.1, -0.7, 2.7, -0.4, 0.12, 0.06);
            },
            56,
            0.55,
            7,
          ),
          share: 0.4,
          colors: ['#94a274', '#7f9364', '#a3ad7c'],
          wide: 0.35,
        },
        {
          k: leafy(
            [
              [0, 4.6, 0, 0.75, 3.7],
              [0, 7.6, 0, 0.42, 1.6],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0, 1.4, 0, 0.16, 0.14);
            },
            62,
            0.52,
            8,
          ),
          share: 0.24,
          colors: ['#3f5f3c', '#4a6a40'],
          wide: 0.15,
        },
        {
          k: leafy(
            [
              [0, 7.2, 0, 2.6, 0.95],
              [1.9, 7.0, 0.8, 1.6, 0.75],
              [-1.8, 7.0, -0.6, 1.7, 0.8],
              [0.2, 7.0, -1.8, 1.5, 0.75],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0.5, 5.9, 0.2, 0.26, 0.17)
                .limb(0.45, 5.2, 0.2, 1.8, 6.6, 0.7, 0.1, 0.06)
                .limb(0.4, 5.0, 0.2, -1.6, 6.6, -0.5, 0.1, 0.06);
            },
            66,
            0.8,
            9,
          ),
          share: 0.36,
          colors: ['#5f7f3c', '#6f8d45', '#547240'],
          wide: 0.25,
        },
      ];
    case 'desert':
      return [
        { k: cactus(), share: 0.36, colors: ['#7f9a4c', '#6f8b48'], wide: 0.15 },
        {
          k: leafy(
            [
              [0, 4.4, 0, 2.5, 0.6],
              [1.9, 4.2, 0.6, 1.5, 0.5],
              [-1.8, 4.3, -0.7, 1.6, 0.5],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0.5, 2.2, 0, 0.2, 0.14)
                .limb(0.5, 2.1, 0, 1.8, 4.0, 0.5, 0.1, 0.05)
                .limb(0.4, 2.0, 0, -1.4, 4.1, -0.5, 0.1, 0.05);
            },
            50,
            0.6,
            10,
          ),
          share: 0.3,
          colors: ['#98a354', '#8a9548'],
          wide: 0.3,
        },
        {
          k: leafy(
            [
              [0, 0.55, 0, 0.8, 0.6],
              [0.5, 0.45, 0.3, 0.6, 0.45],
            ],
            () => {},
            26,
            0.4,
            11,
          ),
          share: 0.34,
          colors: ['#b3a35c', '#a8904e', '#93994f'],
          wide: 0.4,
        },
      ];
    case 'moor':
      return [
        {
          k: leafy(
            [
              [0.6, 3.6, 0, 1.6, 1.0],
              [1.7, 3.3, 0.3, 1.3, 0.8],
              [-0.5, 3.2, -0.3, 1.1, 0.8],
            ],
            (L) => {
              L.limb(0, -0.3, 0, 0.4, 2.3, 0, 0.2, 0.13).limb(0.4, 2.2, 0, 1.6, 3.2, 0.2, 0.09, 0.04);
            },
            58,
            0.55,
            12,
          ),
          share: 0.4,
          colors: ['#5f713d', '#6d7a3f', '#50663a'],
          wide: 0.3,
        },
        {
          k: leafy(
            [
              [0, 0.7, 0, 0.95, 0.75],
              [0.7, 0.55, 0.4, 0.7, 0.55],
              [-0.6, 0.5, -0.3, 0.7, 0.5],
            ],
            () => {},
            40,
            0.42,
            13,
          ),
          share: 0.38,
          colors: ['#d9b22e', '#7d8a3c', '#c9a63a', '#5f7340'],
          wide: 0.4,
        },
        { k: fir(8.5, 2.1, 11, 14), share: 0.22, colors: ['#42583a', '#4b6140'], wide: 0.25 },
      ];
  }
}
function leafTexture(needle: boolean): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!,
    r = rng(needle ? 5 : 9);
  x.clearRect(0, 0, 256, 256);
  const S = 0.92 * 256;
  x.fillStyle = '#fff';
  x.fillRect(0, 246, 256, 10);
  x.lineCap = 'round';
  if (needle) {
    const twig = (ax: number, ay: number, bx: number, by: number) => {
      const L = Math.hypot(bx - ax, by - ay),
        dx = (bx - ax) / L,
        dy = (by - ay) / L;
      for (let q = 0; q < L; q += 3)
        for (const s of [-1, 1]) {
          const px = ax + dx * q,
            py = ay + dy * q,
            l = 13 * Math.min(1, (L - q) / 18 + 0.4),
            g = 175 + Math.floor(r() * 80);
          x.strokeStyle = `rgb(${g},${g},${g})`;
          x.lineWidth = 4;
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(px + (dx * 0.75 - dy * s * 0.75) * l, py + (dy * 0.75 + dx * s * 0.75) * l);
          x.stroke();
        }
    };
    for (let y = S - 14; y > 26; y -= 27)
      for (const s of [-1, 1]) {
        const f = y / S,
          l = 112 * Math.min(1, 0.3 + f);
        twig(128, y, 128 + s * l * 0.86, y - l * 0.5);
      }
    twig(128, S, 128, 10);
  } else
    for (let i = 0; i < 74; i++) {
      const a = r() * 6.283,
        d = Math.sqrt(r()) * 94,
        px = 128 + Math.cos(a) * d,
        py = S / 2 + Math.sin(a) * d * 0.96,
        g = 178 + Math.floor(r() * 77),
        l = 13 + r() * 9;
      x.fillStyle = `rgb(${g},${g},${g})`;
      x.save();
      x.translate(px, py);
      x.rotate(a + (r() - 0.5) * 2);
      x.beginPath();
      x.moveTo(-l, 0);
      x.quadraticCurveTo(0, -l * 0.8, l, 0);
      x.quadraticCurveTo(0, l * 0.8, -l, 0);
      x.fill();
      x.restore();
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
const CELL = 48,
  CHUNK = 256;
export class TreeView {
  group = new THREE.Group();
  near = 120;
  far = 1000;
  /** Groups of trees centred past this use the plainest shapes. */ simple = 230;
  private near1: THREE.InstancedMesh[] = [];
  private chunks: { m: THREE.InstancedMesh; x: number; z: number; k: Kind }[] = [];
  private cells = new Map<number, number[]>();
  private T: Terrain;
  private kindOf: Uint8Array;
  private mats: Float32Array;
  private tints: Float32Array;
  private uNear = { value: new THREE.Vector3() };
  private last = new THREE.Vector3(1e9, 0, 0);
  private lastR = 0;
  private lastYaw = 9;
  /** How many of each kind, first in the list, can throw a shadow into the picture. */ private casts: number[] = [];
  private textures: THREE.Texture[] = [];
  /** For each kind: the crown's middle height, half height and half width before scaling. */ private crowns: [
    number,
    number,
    number,
  ][];
  constructor(T: Terrain) {
    this.T = T;
    const K = kinds(T.region.id),
      n = T.trees.length,
      P = PALETTES[T.region.id],
      bark = { value: new THREE.Color(P.bark) };
    this.kindOf = new Uint8Array(n);
    this.crowns = K.map(({ k }) => {
      const p = k.near.attributes.position,
        b = k.near.attributes.aBark;
      let lo = 1e9,
        hi = 0,
        w = 0;
      for (let i = 0; i < p.count; i++)
        if (b.getX(i) < 0.5) {
          lo = Math.min(lo, p.getY(i));
          hi = Math.max(hi, p.getY(i));
          w = Math.max(w, Math.hypot(p.getX(i), p.getZ(i)));
        }
      return [(lo + hi) / 2, (hi - lo) / 2, w];
    });
    this.mats = new Float32Array(n * 16);
    this.tints = new Float32Array(n * 3);
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      c = new THREE.Color(),
      r = rng(77),
      snowy = T.region.id === 'snow',
      lists = new Map<string, number[]>();
    T.trees.forEach((t, i) => {
      let a = t.kind,
        k = 0;
      while (k < K.length - 1 && a > K[k].share) {
        a -= K[k].share;
        k++;
      }
      const w = 1 + (r() - 0.5) * K[k].wide * 2;
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q.setFromAxisAngle(up, r() * 6.283), new THREE.Vector3(t.h * w, t.h, t.h * w));
      m.toArray(this.mats, i * 16);
      this.kindOf[i] = k;
      c.set(K[k].colors[Math.floor(r() * K[k].colors.length)]).offsetHSL(
        (r() - 0.5) * 0.025,
        (r() - 0.5) * 0.08,
        (r() - 0.5) * 0.06,
      );
      c.toArray(this.tints, i * 3);
      const cell = Math.floor(t.x / CELL) * 8192 + Math.floor(t.z / CELL),
        l = this.cells.get(cell);
      if (l) l.push(i);
      else this.cells.set(cell, [i]);
      const key = `${k},${Math.floor(t.x / CHUNK)},${Math.floor(t.z / CHUNK)}`,
        g = lists.get(key);
      if (g) g.push(i);
      else lists.set(key, [i]);
    });
    const tex = [leafTexture(false), leafTexture(true)];
    this.textures = tex;
    const mat = (needle: boolean, near: boolean) =>
      dress(
        new THREE.MeshLambertMaterial({
          vertexColors: true,
          side: near ? THREE.DoubleSide : THREE.FrontSide,
          map: near ? tex[+needle] : null,
          alphaTest: near ? 0.45 : 0,
        }),
        `tree${+needle}${+near}${+snowy}`,
        (s) => {
          s.uniforms.uBark = bark;
          s.uniforms.uNear = this.uNear;
          s.vertexShader = s.vertexShader
            .replace(
              '#include <common>',
              '#include <common>\nattribute float aBark; varying float vBark; varying float vHigh; uniform vec3 uNear; uniform float uTime; uniform vec2 uWind;',
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>\nvBark = aBark; vHigh = normal.y; vec3 root = instanceMatrix[3].xyz; ${near ? 'float sway = position.y * position.y * 0.0011; transformed.xz += sway * uWind * (0.6 + 0.6 * sin(uTime * 1.5 + root.x * 0.2 + root.z * 0.13)); transformed += (1.0 - aBark) * 0.035 * sin(uTime * 3.1 + position.yzx * 3.0 + root.x);' : 'if (distance(root.xz, uNear.xy) < uNear.z) transformed = vec3(0.0, -9999.0, 0.0);'}`,
            );
          s.fragmentShader = s.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vBark, vHigh; uniform vec3 uBark, uSunCol;')
            .replace(
              '#include <color_fragment>',
              `#include <color_fragment>\nif (vBark > 0.5) diffuseColor.rgb = uBark; ${snowy ? 'else diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.93, 1.0), smoothstep(0.35, 0.75, vHigh) * smoothstep(0.62, 0.95, vColor.b * 3.4 + vHigh * 0.45) * 0.85);' : ''}`,
            );
          if (near)
            s.fragmentShader = s.fragmentShader
              .replace(
                '#include <alphatest_fragment>',
                'diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + length(fwidth(vMapUv)) * 22.0)); if (vBark < 0.5) { vec3 fd = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); diffuseColor.a *= smoothstep(0.08, 0.3, abs(dot(fd, normalize(vViewPosition)))); }\n#include <alphatest_fragment>',
              )
              .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;')
              .replace(
                '#include <opaque_fragment>',
                `vec3 toEye = normalize(vViewPosition) * mat3(viewMatrix); outgoingLight += (1.0 - vBark) * diffuseColor.rgb * uSunCol * ${snowy ? '0.25' : '0.8'} * pow(max(dot(-toEye, uSun), 0.0), 3.0) * (1.0 - uNight);\n#include <opaque_fragment>`,
              );
        },
      );
    for (const { k } of K) {
      const o = new THREE.InstancedMesh(k.near, mat(k.needle, true), 900);
      o.count = 0;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
      o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(900 * 3), 3);
      const i = this.near1.push(o) - 1;
      let all = 0;
      o.onBeforeShadow = () => {
        all = o.count;
        o.count = this.casts[i] ?? all;
      };
      o.onAfterShadow = () => {
        o.count = all;
      };
      this.group.add(o);
    }
    const farMat = [mat(false, false), mat(true, false)];
    for (const [key, l] of lists) {
      const [k, cx, cz] = key.split(',').map(Number),
        o = new THREE.InstancedMesh(K[k].k.far, farMat[+K[k].k.needle], l.length),
        im = o.instanceMatrix.array as Float32Array,
        ic = new Float32Array(l.length * 3);
      l.forEach((i, j) => {
        im.set(this.mats.subarray(i * 16, i * 16 + 16), j * 16);
        ic.set(this.tints.subarray(i * 3, i * 3 + 3), j * 3);
      });
      o.instanceColor = new THREE.InstancedBufferAttribute(ic, 3);
      o.computeBoundingSphere();
      this.chunks.push({ m: o, x: (cx + 0.5) * CHUNK, z: (cz + 0.5) * CHUNK, k: K[k].k });
      this.group.add(o);
    }
  }
  /** Whether a place is inside a trunk or a crown. */
  hit(x: number, y: number, z: number, pad: number) {
    const i0 = Math.floor(x / CELL),
      j0 = Math.floor(z / CELL);
    for (let i = i0 - 1; i <= i0 + 1; i++)
      for (let j = j0 - 1; j <= j0 + 1; j++)
        for (const n of this.cells.get(i * 8192 + j) ?? []) {
          const t = this.T.trees[n],
            d = Math.hypot(t.x - x, t.z - z);
          if (d > 9) continue;
          const [m, h, w] = this.crowns[this.kindOf[n]],
            u = y - t.y;
          if (d < 0.3 * t.h + pad && u > -1 && u < m * t.h) return true;
          if ((d / (w * t.h * 0.92 + pad)) ** 2 + ((u - m * t.h) / (h * t.h * 0.95 + pad)) ** 2 < 1) return true;
        }
    return false;
  }
  /** `yaw` is where the camera looks and `half` how far it sees to each side. Detailed trees behind it are left out, except those between the sun and the shadowed square, `reach` metres each way. */
  update(p: THREE.Vector3, yaw: number, half: number, sun: THREE.Vector3, reach: number) {
    for (const c of this.chunks) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      c.m.visible = d < this.far + 180;
      c.m.geometry =
        d < this.simple ? c.k.far : d < this.simple * 2 + 60 ? (c.k.tiny ?? c.k.far) : (c.k.speck ?? c.k.tiny ?? c.k.far);
    }
    if (
      Math.hypot(p.x - this.last.x, p.z - this.last.z) < 7 &&
      this.lastR === this.near &&
      Math.abs(wrap(yaw - this.lastYaw)) < 0.16
    )
      return;
    this.lastYaw = yaw;
    const vx = Math.sin(yaw),
      vz = -Math.cos(yaw),
      edge = Math.cos(Math.min(3.1, half + 0.3)),
      flat = Math.hypot(sun.x, sun.z),
      sx = sun.x / flat,
      sz = sun.z / flat,
      lit = [p.x + vx * 24, p.y, p.z + vz * 24];
    this.last.copy(p);
    this.lastR = this.near;
    let R = this.near;
    const trees = this.T.trees;
    for (let tries = 0; tries < 6; tries++) {
      const n = this.near1.map(() => 0),
        rest: number[] = [],
        put = (t: number) => {
          const k = this.kindOf[t],
            o = this.near1[k];
          if (n[k] >= 900) return false;
          (o.instanceMatrix.array as Float32Array).set(this.mats.subarray(t * 16, t * 16 + 16), n[k] * 16);
          (o.instanceColor!.array as Float32Array).set(this.tints.subarray(t * 3, t * 3 + 3), n[k] * 3);
          n[k]++;
          return true;
        };
      let full = false;
      const c = Math.ceil(R / CELL),
        i0 = Math.floor(p.x / CELL),
        j0 = Math.floor(p.z / CELL);
      for (let i = i0 - c; i <= i0 + c && !full; i++)
        for (let j = j0 - c; j <= j0 + c; j++) {
          const l = this.cells.get(i * 8192 + j);
          if (l)
            for (const t of l) {
              const T = trees[t];
              const dx = T.x - p.x,
                dz = T.z - p.z,
                d = Math.hypot(dx, dz);
              if (d >= R) continue;
              // Where the tree stands as seen from the sun, against the square that gets shadows
              const ex = T.x - lit[0],
                ez = T.z - lit[2],
                ey = T.y - lit[1],
                side = ex * sz - ez * sx,
                rise = ey * flat - (ex * sx + ez * sz) * sun.y;
              if (Math.abs(side) > reach + 22 || rise > reach + 18 || rise < -reach - 34) {
                if (d < 12 || dx * vx + dz * vz > edge * d) rest.push(t);
                continue;
              }
              if (!put(t)) {
                full = true;
                break;
              }
            }
        }
      this.casts = [...n];
      if (!full) for (const t of rest) if (!put(t)) full = true;
      if (full) {
        R *= 0.82;
        continue;
      }
      this.near1.forEach((o, k) => {
        o.count = n[k];
        for (const a of [o.instanceMatrix, o.instanceColor!]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, n[k] * a.itemSize);
          a.needsUpdate = true;
        }
        o.visible = n[k] > 0;
      });
      break;
    }
    this.uNear.value.set(p.x, p.z, R);
  }
  dispose() {
    for (const o of [...this.near1, ...this.chunks.map((c) => c.m)]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
      o.dispose();
    }
    for (const t of this.textures) t.dispose();
  }
}

/** Tufts of grass, dry stalks or desert scrub around the camera. */
export class Grass {
  mesh: THREE.Mesh;
  private g = new THREE.InstancedBufferGeometry();
  private T: Terrain;
  private a: THREE.InstancedBufferAttribute;
  private last = new THREE.Vector3(1e9, 0, 0);
  radius = 42;
  private lastYaw = 9;
  private max = 9000;
  private step: number;
  private tall: number;
  private odds: number;
  constructor(T: Terrain, paint: Record<string, { value: unknown }>) {
    this.T = T;
    const id = T.region.id,
      P = PALETTES[id];
    [this.step, this.tall, this.odds] = {
      forest: [0.72, 0.36, 0.8],
      snow: [1.7, 0.5, 0.25],
      coast: [0.8, 0.4, 0.7],
      desert: [1.4, 0.36, 0.3],
      moor: [0.72, 0.42, 0.88],
    }[id] as [number, number, number];
    const pos: number[] = [],
      r = rng(3);
    for (let b = 0; b < 8; b++) {
      const a = r() * 6.283,
        o = 0.05 + r() * 0.2,
        lean = 0.12 + r() * 0.35,
        w = 0.015 + r() * 0.013,
        h = 0.6 + r() * 0.5,
        c = Math.cos(a),
        s = Math.sin(a),
        x = c * o,
        z = s * o,
        q = [
          [x - s * w, 0, z + c * w],
          [x + s * w, 0, z - c * w],
          [x + c * lean * 0.45 + s * w * 0.8, h * 0.6, z + s * lean * 0.45 - c * w * 0.8],
          [x + c * lean * 0.45 - s * w * 0.8, h * 0.6, z + s * lean * 0.45 + c * w * 0.8],
          [x + c * lean, h, z + s * lean],
        ];
      for (const i of [0, 1, 2, 0, 2, 3, 3, 2, 4]) pos.push(...q[i]);
    }
    this.g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    const one = mergeVertices(this.g as THREE.BufferGeometry);
    this.g.setAttribute('position', one.attributes.position);
    this.g.setAttribute('normal', one.attributes.normal);
    this.g.setIndex(one.index);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.g.setAttribute('aAt', this.a);
    this.g.instanceCount = 0;
    const m = dress(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'grass' + id, (s) => {
      Object.assign(s.uniforms, paint, {
        uTip: { value: new THREE.Color(P.grass[0]) },
        uTip2: { value: new THREE.Color(P.grass[1]) },
      });
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>\nattribute vec4 aAt; uniform float uTime; uniform vec2 uWind; uniform vec4 uCar; uniform vec3 uTip, uTip2; varying vec3 vC; ${PAINT}`,
        )
        .replace(
          '#include <begin_vertex>',
          `float sp = fract(aAt.x * 7.31 + aAt.z * 3.17) * 6.283, k = aAt.w; vec3 q = position; q.xz = mat2(cos(sp), sin(sp), -sin(sp), cos(sp)) * q.xz; vec3 transformed = q * vec3(1.0 + k * 0.6, k, 1.0 + k * 0.6) + aAt.xyz; float fade = smoothstep(${this.radius}.0, ${this.radius - 12}.0, distance(aAt.xz, cameraPosition.xz)); transformed.y -= (1.0 - fade) * k * 1.1; float bend = position.y * position.y * k; transformed.xz += uWind * bend * (0.12 + 0.12 * sin(uTime * 2.6 + aAt.x * 0.4 + aAt.z * 0.3)); vec2 aw = aAt.xz - uCar.xz; float cd = length(aw); transformed.xz += aw / max(cd, 0.5) * bend * smoothstep(3.2, 1.0, cd) * 0.9;
        vec3 base = groundPaint(aAt.xz); vC = mix(base * ${id === 'snow' ? '0.8' : '0.8'}, mix(uTip, uTip2, fract(sp * 1.7)), position.y * ${id === 'snow' || id === 'desert' ? '1.4' : '0.75'});`,
        )
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vC;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vC;')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;');
    });
    this.mesh = new THREE.Mesh(this.g, m);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  update(p: THREE.Vector3, yaw: number, half: number) {
    this.mesh.visible = this.radius > 0;
    if (!this.radius || (Math.hypot(p.x - this.last.x, p.z - this.last.z) < 5 && Math.abs(wrap(yaw - this.lastYaw)) < 0.16))
      return;
    this.lastYaw = yaw;
    this.last.copy(p);
    const vx = Math.sin(yaw),
      vz = -Math.cos(yaw),
      edge = Math.cos(Math.min(3.1, half + 0.3)),
      R = this.radius,
      S = this.step,
      d = this.a.array as Float32Array;
    let n = 0;
    const h2 = (i: number, j: number) => {
      let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return (h ^ (h >>> 16)) >>> 0;
    };
    for (let i = Math.floor((p.x - R) / S); i < (p.x + R) / S; i++)
      for (let j = Math.floor((p.z - R) / S); j < (p.z + R) / S; j++) {
        const q = h2(i, j),
          a = (q & 1023) / 1023,
          b = ((q >> 10) & 1023) / 1023,
          c = ((q >>> 20) & 1023) / 1023;
        if (c > this.odds) continue;
        const x = (i + a) * S,
          z = (j + b) * S;
        const dx = x - p.x,
          dz = z - p.z,
          far = Math.hypot(dx, dz);
        if (far > R || n >= this.max || (far > 9 && dx * vx + dz * vz < edge * far)) continue;
        const t = this.T.tileAt(x, z);
        if (!t) continue;
        const u = Math.min(TILE, Math.round(x - t.ix * TILE)),
          v = Math.min(TILE, Math.round(z - t.iz * TILE)),
          e = t.edge[v * (TILE + 1) + u];
        if (e < 0.55) continue;
        d[n * 4] = x;
        d[n * 4 + 1] = this.T.height(x, z) - 0.03;
        d[n * 4 + 2] = z;
        d[n * 4 + 3] = this.tall * (0.55 + 0.75 * a) * clamp(0.35 + e * 0.22, 0.4, 1.15);
        n++;
      }
    this.g.instanceCount = n;
    this.a.needsUpdate = true;
  }
  dispose() {
    this.g.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
export type { Tree };
