// Things beside the road: arches, arrows, tape, crowds, walls, bales, houses and rocks. All placed from the road itself.
import * as THREE from 'three';
import { Solids } from './solids.ts';
import { SURFACE_IDS } from '../sim/surfaces.ts';
import { clamp, lerp, rng } from '../sim/math.ts';
import type { Terrain } from '../sim/terrain.ts';
import { Builder, PALETTES, U, at, dress } from './look.ts';

const CUT = 256;
/** Splits a pile of coloured shapes by place, so far ones can be skipped. */
class Yard {
  private b = new Map<string, Builder>();
  at(x: number, z: number) {
    const k = `${Math.floor(x / CUT)},${Math.floor(z / CUT)}`;
    let q = this.b.get(k);
    if (!q) this.b.set(k, (q = new Builder()));
    return q;
  }
  meshes(m: THREE.Material) {
    return [...this.b.values()].map((b) => {
      const o = new THREE.Mesh(b.build(), m);
      o.castShadow = o.receiveShadow = true;
      o.matrixAutoUpdate = false;
      return o;
    });
  }
}
export interface Corner {
  from: number;
  to: number;
  dir: number;
  radius: number;
  turn: number;
}
/** Reads the corners back out of the finished road. */
export function corners(T: Terrain, tight = 75): Corner[] {
  const t = T.track,
    out: Corner[] = [];
  let i = t.start;
  while (i < t.n - 60) {
    if (Math.abs(t.k[i]) < 1 / 260) {
      i++;
      continue;
    }
    const d = Math.sign(t.k[i]),
      a = i;
    let turn = 0,
      mx = 0;
    while (i < t.n - 40 && t.k[i] * d > 1 / 300) {
      turn += t.k[i];
      mx = Math.max(mx, t.k[i] * d);
      i++;
    }
    if (1 / mx < tight && Math.abs(turn) > 0.35) out.push({ from: a, to: i, dir: d, radius: 1 / mx, turn: Math.abs(turn) });
  }
  return out;
}
const FLAG = ['#e2482d', '#f2c230', '#2f8fae', '#f4efe2', '#3d8f7a', '#e88fa0'],
  SKIN = ['#e8b890', '#c98d62', '#8d5b3c', '#f0c9a4', '#5e3b28'],
  HAIR = ['#2b211c', '#6b4526', '#b98a4a', '#1a1718', '#8a8a88'];

function person(b: Builder, M: THREE.Matrix4, r: () => number, cold: boolean) {
  const pick = (a: string[]) => a[Math.floor(r() * a.length)],
    coat = pick(FLAG),
    leg = pick(['#2b3446', '#4b4338', '#33363b', '#5b6a7a']),
    s = 0.92 + r() * 0.14,
    put = (g: THREE.BufferGeometry, c: string, m: THREE.Matrix4) =>
      b.add(
        g,
        c,
        M.clone()
          .multiply(new THREE.Matrix4().makeScale(s, s, s))
          .multiply(m),
      ),
    arm = r();
  for (const q of [-1, 1]) {
    put(new THREE.CylinderGeometry(0.075, 0.065, 0.82, 6), leg, at(q * 0.1, 0.41, 0));
    const up = arm > 0.62 ? 2.7 : arm > 0.45 && q > 0 ? 2.4 : 0.15 + r() * 0.3;
    put(
      new THREE.CapsuleGeometry(0.052, 0.46, 2, 6),
      coat,
      at(q * (0.23 + Math.sin(up) * 0.25), 1.36 - Math.cos(up) * 0.25, 0.02, 0, 0, q * up),
    );
  }
  put(new THREE.CapsuleGeometry(0.17, 0.4, 3, 8), coat, at(0, 1.12, 0));
  put(new THREE.SphereGeometry(0.115, 9, 7), pick(SKIN), at(0, 1.6, 0));
  put(new THREE.SphereGeometry(0.125, 9, 5, 0, 6.3, 0, 1.5), cold || r() > 0.6 ? pick(FLAG) : pick(HAIR), at(0, 1.62, 0.01));
}
function house(b: Builder, M: THREE.Matrix4, r: () => number, id: string) {
  const put = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, ry = 0, rx = 0, rz = 0) =>
    b.add(new THREE.BoxGeometry(w, h, d), c, M.clone().multiply(at(x, y, z, rx, ry, rz)));
  const w = 6 + r() * 4,
    d = 5 + r() * 2,
    h = id === 'desert' ? 3.1 : 2.9 + r() * 1.6,
    wall = {
      forest: ['#8a5a3a', '#a3704a'],
      snow: ['#a8402e', '#c8923a', '#4a6b7a'],
      coast: ['#f3e8d2', '#f0d9ac', '#eab98a'],
      desert: ['#d99a66', '#e6b27e'],
      moor: ['#8d8a86', '#a09a92', '#e8e4d8'],
    }[id]!,
    W = wall[Math.floor(r() * wall.length)],
    roof = { forest: '#5a4238', snow: '#eef3fa', coast: '#c9633c', desert: '#c98a58', moor: '#4a5058' }[id]!,
    trim = id === 'desert' ? '#6b4632' : '#f4efe4';
  put(w, h + 1.6, d, 0, h / 2 - 0.8, 0, W);
  if (id === 'desert') {
    put(w + 0.3, 0.35, d + 0.3, 0, h + 0.15, 0, roof);
    for (let i = -2; i <= 2; i++) put(0.16, 0.16, d + 1, (i * w) / 5.2, h - 0.3, 0, '#6b4632');
  } else {
    const rise = d * (id === 'coast' ? 0.26 : 0.42),
      L = Math.hypot(d / 2 + 0.5, rise + 0.2),
      a = Math.atan2(rise, d / 2);
    for (const s of [-1, 1]) put(w + 0.9, 0.2, L, 0, h + rise / 2 - 0.05, s * (d / 4 + 0.12), roof, 0, s * a);
    const g = new THREE.CylinderGeometry(0.01, d / 2 / Math.cos(Math.PI / 6), w - 0.02, 3, 1);
    void g;
    const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]);
    b.add(
      new THREE.ExtrudeGeometry(tri, { depth: w - 0.1, bevelEnabled: false }),
      W,
      M.clone().multiply(at(-(w - 0.1) / 2, h, 0, 0, Math.PI / 2)),
    );
    put(0.7, 1.5, 0.7, w * 0.28, h + rise * 0.85, d * 0.1, id === 'snow' ? '#7a4a3a' : '#9a8f84');
  }
  for (const s of [-1, 1]) {
    put(0.95, 1.95, 0.08, s * 0.0 - w * 0.1, 0.98, s * (d / 2 + 0.02), id === 'coast' ? '#3f7f96' : '#4a3a34');
    for (const x of [-0.36, 0.2, 0.38]) {
      put(1.12, 1.12, 0.06, x * w, 1.65, s * (d / 2 + 0.02), trim);
      put(0.92, 0.92, 0.08, x * w, 1.65, s * (d / 2 + 0.03), '#2f3b47');
      put(0.06, 0.92, 0.1, x * w, 1.65, s * (d / 2 + 0.035), trim);
    }
    put(0.06, 1.1, 1.1, s * (w / 2 + 0.02), 1.65, 0, trim);
    put(0.08, 0.9, 0.9, s * (w / 2 + 0.03), 1.65, 0, '#2f3b47');
  }
}
function chevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#f7f2e4';
  x.fillRect(0, 0, 256, 128);
  x.fillStyle = '#d93a26';
  for (const o of [28, 138]) {
    x.beginPath();
    x.moveTo(o, 12);
    x.lineTo(o + 38, 12);
    x.lineTo(o + 84, 64);
    x.lineTo(o + 38, 116);
    x.lineTo(o, 116);
    x.lineTo(o + 46, 64);
    x.fill();
  }
  x.strokeStyle = '#23252b';
  x.lineWidth = 6;
  x.strokeRect(3, 3, 250, 122);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function bannerTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 144;
  const x = c.getContext('2d')!;
  x.fillStyle = bg;
  x.fillRect(0, 0, 1024, 144);
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++)
      if ((i + j) % 2) {
        x.fillStyle = fg;
        x.fillRect(i * 24, j * 36, 24, 36);
        x.fillRect(1024 - 24 - i * 24, j * 36, 24, 36);
      }
  x.fillStyle = fg;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = 'italic 900 104px "Arial Narrow", Arial, sans-serif';
  x.fillText(text, 512, 78, 690);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class Props {
  group = new THREE.Group();
  solids = new Solids();
  private trash: { dispose(): void }[] = [];
  constructor(T: Terrain, name: string, seed: number, crowd = 1) {
    const t = T.track,
      id = T.region.id,
      P = PALETTES[id],
      r = rng(seed * 13 + 5),
      yard = new Yard(),
      solid = dress(new THREE.MeshLambertMaterial({ vertexColors: true }), 'props'),
      snow = id === 'snow';
    this.trash.push(solid);
    const spot = (s: number, lat: number) => {
        const p = t.point(s, lat);
        return { x: p.x, z: p.z, h: p.h, y: T.height(p.x, p.z) };
      },
      clear = (x: number, z: number, room: number) => {
        let ok = true;
        t.near(x, z, room, () => {
          ok = false;
        });
        return ok;
      };
    // Start and finish arches
    for (const [s, text, bg, fg] of [
      [t.start, name.toUpperCase(), '#1f2f55', '#f7f2e4'],
      [t.finish, 'FINISH', '#d93a26', '#f7f2e4'],
    ] as [number, string, string, string][]) {
      const half = t.sample(t.half, s) + 1.1,
        p = spot(s, 0),
        M = at(p.x, p.y, p.z, 0, -p.h),
        b = yard.at(p.x, p.z),
        put = (g: THREE.BufferGeometry, c: string, m: THREE.Matrix4) => b.add(g, c, M.clone().multiply(m));
      for (const q of [-1, 1]) {
        const e = spot(s, q * half),
          dy = e.y - p.y;
        this.solids.add(e.x, e.z, e.h, 0.36, 0.36, e.y - 1, p.y + 5.7);
        put(new THREE.BoxGeometry(0.62, 5.2 - dy, 0.62), bg, at(q * half, (5.2 + dy) / 2 - 0.3, 0));
        put(new THREE.BoxGeometry(0.64, 0.5, 0.64), fg, at(q * half, 1.4, 0));
        put(new THREE.BoxGeometry(0.64, 0.5, 0.64), fg, at(q * half, 2.9, 0));
        for (let k = 0; k < 3; k++) {
          const f = spot(s + 7 + k * 6, q * (half + 0.6));
          const bb = yard.at(f.x, f.z);
          bb.rod(f.x, f.y - 0.2, f.z, f.x, f.y + 3.6, f.z, 0.035, '#d8d8d4');
          bb.add(
            new THREE.BoxGeometry(0.03, 1.7, 0.62),
            FLAG[(k + (q > 0 ? 2 : 0)) % FLAG.length],
            at(f.x, f.y + 2.65, f.z, 0, -f.h).multiply(at(0, 0, 0.34)),
          );
        }
      }
      put(new THREE.BoxGeometry(half * 2 + 0.6, 1.0, 0.6), bg, at(0, 5.2, 0));
      this.solids.add(p.x, p.z, p.h, half + 0.3, 0.4, p.y + 4.6, p.y + 5.8);
      const tex = bannerTexture(text, bg, fg),
        m = dress(new THREE.MeshLambertMaterial({ map: tex }), 'banner'),
        g = new THREE.PlaneGeometry(half * 2 + 0.5, 0.94);
      for (const q of [1, -1]) {
        const o = new THREE.Mesh(g, m);
        o.position.set(p.x + Math.sin(p.h) * -0.32 * q, p.y + 5.2, p.z + Math.cos(p.h) * 0.32 * q);
        o.rotation.y = -p.h + (q < 0 ? Math.PI : 0);
        this.group.add(o);
      }
      this.trash.push(tex, m, g);
    }
    // Arrow boards on the outside of tight corners
    const cs = corners(T),
      boards: THREE.Matrix4[] = [],
      tape: [number, number, number][] = [];
    for (const c of cs) {
      const outside = -c.dir,
        n = c.radius < 45 ? 5 : 3;
      if (c.radius < 62)
        for (let i = 0; i < n; i++) {
          const s = lerp(c.from + (c.to - c.from) * 0.28, c.to - (c.to - c.from) * 0.22, i / (n - 1)),
            e = spot(s, outside * (t.sample(t.half, s) + 2.1)),
            face = e.h - c.dir * 0.75;
          boards.push(at(e.x, e.y + 0.95, e.z, 0, -face, 0).multiply(new THREE.Matrix4().makeScale(c.dir, 1, 1)));
          this.solids.add(e.x, e.z, face, 0.8, 0.1, e.y + 0.5, e.y + 1.4);
          const b = yard.at(e.x, e.z);
          for (const q of [-0.5, 0.5])
            b.box(0.07, 1.5, 0.07, e.x + Math.cos(face) * q, e.y + 0.5, e.z + Math.sin(face) * q, '#5b4a3c');
        }
      // Bales at the inside of the tightest ones
      if (c.radius < 34 && !snow)
        for (let i = 0; i < 3; i++) {
          const s = (c.from + c.to) / 2 + (i - 1) * 2.1,
            e = spot(s, c.dir * (t.sample(t.half, s) + 1.6));
          this.solids.add(e.x, e.z, e.h, 0.4, 0.75, e.y - 0.5, e.y + 0.6);
          yard.at(e.x, e.z).box(0.8, 0.62, 1.5, e.x, e.y + 0.28, e.z, i % 2 ? '#d9b45a' : '#cfa94e', -e.h);
        }
      // Crowds stand well outside, behind tape
      if (c.radius < 48 && crowd > 0) {
        const s0 = lerp(c.from, c.to, 0.3),
          lat = outside * (t.sample(t.half, s0) + 8.5);
        for (let i = 0; i < 26 * crowd; i++) {
          const s = lerp(c.from, c.to, 0.1 + 0.8 * r()),
            l = lat + outside * r() * 4.5,
            e = spot(s, l);
          if (!clear(e.x, e.z, t.half[Math.floor(s)] + 4.5) || Math.abs(e.y - t.y[Math.floor(s)]) > 4.5) continue;
          this.solids.add(e.x, e.z, 0, 0.3, 0.3, e.y, e.y + 1.8);
          person(
            yard.at(e.x, e.z),
            at(e.x, e.y - 0.03, e.z, 0, -e.h + (outside > 0 ? Math.PI / 2 : -Math.PI / 2) + (r() - 0.5) * 0.9),
            r,
            snow,
          );
        }
        tape.push([c.from, c.to, lat - outside * 1.3]);
      }
    }
    for (const s of [t.start - 6, t.finish + 14])
      for (let i = 0; i < 16 * crowd; i++) {
        const side = i % 2 ? 1 : -1,
          e = spot(s + (r() - 0.5) * 26, side * (6.4 + r() * 3.2));
        this.solids.add(e.x, e.z, 0, 0.3, 0.3, e.y, e.y + 1.8);
        person(yard.at(e.x, e.z), at(e.x, e.y - 0.03, e.z, 0, -e.h - (side * Math.PI) / 2), r, snow);
      }
    for (const [a, b, lat] of tape) {
      let last: { x: number; y: number; z: number } | null = null;
      for (let s = a; s <= b; s += 4.5) {
        const e = spot(s, lat);
        if (!clear(e.x, e.z, 5.5)) {
          last = null;
          continue;
        }
        const q = yard.at(e.x, e.z);
        q.box(0.05, 1.15, 0.05, e.x, e.y + 0.5, e.z, '#e9e4d8');
        if (last) {
          const n = 6;
          for (let i = 0; i < n; i++) {
            const k = (i + 0.5) / n,
              k0 = i / n,
              k1 = (i + 1) / n,
              sag = (u: number) => -0.16 * Math.sin(u * Math.PI);
            q.rod(
              lerp(last.x, e.x, k0),
              lerp(last.y, e.y, k0) + 0.98 + sag(k0),
              lerp(last.z, e.z, k0),
              lerp(last.x, e.x, k1),
              lerp(last.y, e.y, k1) + 0.98 + sag(k1),
              lerp(last.z, e.z, k1),
              0.035,
              i % 2 ? '#d93a26' : '#f7f2e4',
              0.035,
              4,
            );
            void k;
          }
        }
        last = e;
      }
    }
    // Walls and rails that the car can hit
    for (const w of T.walls) {
      const step = w.kind === 'stone' ? 1.3 : 2;
      for (let s = w.from; s < w.to; s += step) {
        const a = spot(s, w.lat),
          b = spot(Math.min(w.to, s + step), w.lat),
          L = Math.hypot(b.x - a.x, b.z - a.z),
          ang = Math.atan2(b.x - a.x, -(b.z - a.z)),
          y = (t.sample(t.y, s) + Math.min(a.y, b.y)) / 2,
          q = yard.at(a.x, a.z),
          mx = (a.x + b.x) / 2,
          mz = (a.z + b.z) / 2,
          tilt = Math.atan2(b.y - a.y, L);
        this.solids.add(
          mx,
          mz,
          ang,
          w.kind === 'stone' ? 0.27 : 0.08,
          L / 2,
          Math.min(a.y, b.y) - 1,
          Math.max(a.y, b.y) + w.h + 0.1,
        );
        if (w.kind === 'stone') {
          const c = new THREE.Color(P.rock[0]).lerp(new THREE.Color(P.rock[1]), r() * 0.8).multiplyScalar(0.92 + r() * 0.2),
            h = w.h * (0.94 + r() * 0.1);
          q.box(0.42 + r() * 0.08, h + 0.6, L * 1.02, mx, a.y + h / 2 - 0.3, mz, c, -ang, tilt);
          q.box(0.54, 0.14, L * 0.94, mx, a.y + h + 0.05, mz, c.clone().multiplyScalar(snow ? 2 : 1.12), -ang, tilt);
        } else {
          q.box(0.09, 0.95, 0.12, a.x, a.y + 0.35, a.z, '#8d9298', -ang);
          q.box(0.06, 0.3, L * 1.02, mx, (a.y + b.y) / 2 + 0.6, mz, '#c3c8cc', -ang, tilt);
          q.box(0.09, 0.07, L * 1.02, mx, (a.y + b.y) / 2 + 0.6, mz, '#a9afb5', -ang, tilt);
        }
        void y;
      }
    }
    // Snow poles or verge stakes keep the edges readable
    if (snow || id === 'moor')
      for (let s = 30; s < t.finish; s += snow ? 25 : 32)
        for (const q of [-1, 1]) {
          const e = spot(s, q * (t.sample(t.half, s) + 0.9));
          if (T.walls.some((w) => s > w.from - 2 && s < w.to + 2 && Math.sign(w.lat) === q)) continue;
          const b = yard.at(e.x, e.z);
          b.box(0.07, 1.5, 0.07, e.x, e.y + 0.55, e.z, snow ? '#d9442c' : '#f4f1e6');
          b.box(0.08, 0.2, 0.08, e.x, e.y + 1.15, e.z, snow ? '#f4d23a' : '#d9442c');
        }
    // Rocks and houses in the open
    const rocks = { forest: 60, snow: 90, coast: 110, desert: 220, moor: 110 }[id];
    for (let i = 0; i < rocks; i++) {
      const s = 40 + r() * (t.n - 80),
        side = r() < 0.5 ? -1 : 1,
        lat = side * (t.sample(t.half, s) + 5 + r() ** 1.6 * 45),
        e = spot(s, lat);
      if (!clear(e.x, e.z, 8.5) || (T.region.sea !== undefined && e.y < T.region.sea)) continue;
      const k = 0.4 + r() ** 2 * (id === 'desert' ? 3.6 : 2.1),
        g = new THREE.DodecahedronGeometry(k, 1),
        p = g.attributes.position,
        sd = r() * 50;
      for (let v = 0; v < p.count; v++) {
        const q =
          0.78 +
          0.34 * Math.sin(p.getX(v) * (3.1 / k) + sd) * Math.cos(p.getZ(v) * (2.7 / k) + sd * 2) +
          0.12 * Math.sin(p.getY(v) * (5 / k) + sd);
        p.setXYZ(v, p.getX(v) * q * 1.25, p.getY(v) * q * 0.8, p.getZ(v) * q);
      }
      g.computeVertexNormals();
      const b = yard.at(e.x, e.z),
        c = new THREE.Color(P.rock[0]).lerp(new THREE.Color(P.rock[1]), r());
      this.solids.add(e.x, e.z, 0, k * 1.1, k * 1.1, e.y - k, e.y + k * 0.95);
      b.add(g, c, at(e.x, e.y + k * 0.1, e.z, r() * 0.4, r() * 6));
      if (snow) b.add(new THREE.SphereGeometry(k * 0.85, 9, 5, 0, 6.3, 0, 1.3), '#f4f8ff', at(e.x, e.y + k * 0.28, e.z));
    }
    const homes = { forest: 5, snow: 7, coast: 16, desert: 7, moor: 8 }[id];
    for (let i = 0, tries = 0; i < homes && tries < 400; tries++) {
      const s = 120 + r() * (t.n - 260),
        side = r() < 0.5 ? -1 : 1,
        lat = side * (16 + r() * 26),
        e = spot(s, lat);
      if (!clear(e.x, e.z, 13) || (T.region.sea !== undefined && e.y < T.region.sea + 6)) continue;
      const hs = [
        [-4, -4],
        [4, 4],
        [-4, 4],
        [4, -4],
      ].map(([a, c]) => T.height(e.x + a, e.z + c));
      if (Math.max(...hs) - Math.min(...hs) > 2.6) continue;
      let tree = false;
      T.forTrees(e.x, e.z, (q) => {
        if (Math.hypot(q.x - e.x, q.z - e.z) < 7.5) tree = true;
      });
      if (tree && tries < 300) continue;
      const turn = -e.h + Math.PI / 2 + (r() - 0.5) * 0.5;
      this.solids.add(e.x, e.z, -turn, 5.4, 4.2, e.y - 3, e.y + 6.5);
      house(yard.at(e.x, e.z), at(e.x, Math.min(...hs) + 0.5, e.z, 0, turn), r, id);
      i++;
    }
    void SURFACE_IDS;
    void clamp;
    void U;
    for (const m of yard.meshes(solid)) {
      this.group.add(m);
      this.trash.push(m.geometry);
    }
    if (boards.length) {
      const tex = chevronTexture(),
        m = dress(new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }), 'board'),
        g = new THREE.PlaneGeometry(1.5, 0.75),
        o = new THREE.InstancedMesh(g, m, boards.length);
      boards.forEach((q, i) => o.setMatrixAt(i, q));
      o.castShadow = true;
      o.frustumCulled = false;
      this.group.add(o);
      this.trash.push(tex, m, g, o);
    }
  }
  dispose() {
    for (const t of this.trash) t.dispose();
  }
}
