// Dust, spray, flying stones, tyre marks, rain and snow.
import * as THREE from 'three';
import { axes, type CarState } from '../sim/car.ts';
import { CARS } from '../sim/cars.ts';
import { clamp, smooth } from '../sim/math.ts';
import type { RegionId } from '../sim/regions.ts';
import type { Terrain } from '../sim/terrain.ts';
import { AIR, PALETTES, U } from './look.ts';

const PUFFS = 1400,
  STONES = 700,
  MARKS = 2600;
/** Soft puffs and hard specks, moved entirely on the graphics card. */
class Sprites {
  mesh: THREE.Mesh;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private n = 0;
  private max: number;
  private from = 0;
  private dirty = 0;
  constructor(max: number, soft: boolean) {
    this.max = max;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = () => {
      const q = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
      q.setUsage(THREE.DynamicDrawUsage);
      return q;
    };
    this.a = mk();
    this.b = mk();
    this.c = mk();
    (this.a.array as Float32Array).fill(-99);
    g.setAttribute('aPos', this.a);
    g.setAttribute('aVel', this.b);
    g.setAttribute('aCol', this.c);
    g.instanceCount = max;
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: !soft,
      uniforms: { ...U, uLit: { value: 1 } },
      vertexShader: `attribute vec4 aPos, aVel, aCol; uniform float uTime; uniform vec2 uWind; varying vec2 vQ; varying vec4 vC; varying vec3 vW; varying float vUp; void main() { float age = uTime - aPos.w, life = aVel.w, k = clamp(age / life, 0.0, 1.0); if (age < 0.0 || age >= life) { gl_Position = vec4(0.0, 0.0, -9.0, 1.0); return; } float sz = aCol.w; vec3 p = aPos.xyz; ${soft ? 'float dr = (1.0 - exp(-age * 2.2)) / 2.2; p += aVel.xyz * dr + vec3(uWind.x, 0.12, uWind.y) * age * 0.55; sz *= 0.35 + 1.9 * pow(k, 0.6);' : 'p += aVel.xyz * age; p.y -= 4.9 * age * age;'}
      vec4 v = viewMatrix * vec4(p, 1.0); float r = aPos.x * 3.7 + age * ${soft ? '0.35' : '9.0'}; vec2 q = mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy; v.xy += q * sz; vQ = position.xy; vUp = p.y + q.y * sz - aPos.y; vC = vec4(aCol.rgb, ${soft ? 'pow(1.0 - k, 1.4) * smoothstep(0.0, 0.06, k) * smoothstep(0.6, 3.0, -v.z)' : '1.0'}); vW = p; gl_Position = projectionMatrix * v; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vC; varying vec3 vW; varying float vUp; uniform vec3 uSunCol; uniform sampler2D uNoise; uniform float uLit; ${AIR} void main() { ${soft ? 'float d = length(vQ); float n = texture2D(uNoise, vQ * 0.16 + vW.xz * 0.02).g; float a = smoothstep(1.0, 0.25, d + (n - 0.5) * 0.7) * vC.a * 0.46 * smoothstep(-0.15, 0.55, vUp); if (a < 0.004) discard; vec3 V = normalize(vW - cameraPosition); vec3 c = vC.rgb * (uHorizon * 0.55 + uSunCol * (0.62 + 0.75 * pow(max(dot(V, uSun), 0.0), 3.0)) * (1.0 - uNight * 0.9)) * uLit;' : 'if (abs(vQ.x) + abs(vQ.y) > 1.1) discard; float a = 1.0; vec3 c = vC.rgb * (uHorizon * 0.5 + uSunCol * 0.6 * (1.0 - uNight * 0.85));'} c = applyAir(c, vW - cameraPosition, cameraPosition); gl_FragColor = vec4(c, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = soft ? 8 : 2;
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, k = 1) {
    const i = this.n;
    (this.a.array as Float32Array).set([x, y, z, U.uTime.value], i * 4);
    (this.b.array as Float32Array).set([vx, vy, vz, life], i * 4);
    (this.c.array as Float32Array).set([c.r * k, c.g * k, c.b * k, size], i * 4);
    this.n = (i + 1) % this.max;
    this.dirty++;
  }
  flush() {
    if (!this.dirty) return;
    for (const q of [this.a, this.b, this.c]) {
      q.clearUpdateRanges();
      if (this.dirty < this.max && this.from + this.dirty <= this.max) q.addUpdateRange(this.from * 4, this.dirty * 4);
      q.needsUpdate = true;
    }
    this.from = this.n;
    this.dirty = 0;
  }
  clear() {
    (this.a.array as Float32Array).fill(-99);
    this.a.clearUpdateRanges();
    this.a.needsUpdate = true;
    this.dirty = 0;
    this.from = this.n;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
/** Ruts and skid marks: a ribbon behind each wheel. */
class Marks {
  mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private n = 0;
  private last: ({ x: number; z: number; ax: number; az: number; k: number } | null)[] = [null, null, null, null];
  private T: Terrain;
  constructor(T: Terrain) {
    this.T = T;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(MARKS * 16), 4);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    const idx = new Uint32Array(MARKS * 6);
    for (let i = 0; i < MARKS; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
        side: THREE.DoubleSide,
        fog: true,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }
  put(i: number, x: number, z: number, dx: number, dz: number, w: number, k: number, c: THREE.Color) {
    const l = this.last[i];
    if (k < 0.03) {
      this.last[i] = null;
      return;
    }
    if (l && Math.hypot(x - l.x, z - l.z) < 0.28) return;
    const q = Math.hypot(dx, dz) || 1,
      ax = (-dz / q) * w,
      az = (dx / q) * w;
    if (l && Math.hypot(x - l.x, z - l.z) < 3) {
      const y = (a: number, b: number) => this.T.height(a, b) + 0.025,
        P: number[] = [],
        C: number[] = [];
      for (const [px, pz, ox, oz, kk] of [
        [l.x, l.z, l.ax, l.az, l.k],
        [x, z, ax, az, k],
      ])
        for (const s of [-1, 1]) {
          P.push(px + ox * s, y(px + ox * s, pz + oz * s), pz + oz * s);
          C.push(c.r, c.g, c.b, kk);
        }
      (this.pos.array as Float32Array).set(P, this.n * 12);
      (this.col.array as Float32Array).set(C, this.n * 16);
      this.pos.addUpdateRange(this.n * 12, 12);
      this.col.addUpdateRange(this.n * 16, 16);
      this.pos.needsUpdate = this.col.needsUpdate = true;
      this.n = (this.n + 1) % MARKS;
    }
    this.last[i] = { x, z, ax, az, k };
  }
  lift() {
    this.last = [null, null, null, null];
  }
  clear() {
    (this.pos.array as Float32Array).fill(0);
    this.pos.clearUpdateRanges();
    this.pos.needsUpdate = true;
    this.lift();
  }
  after() {
    this.pos.clearUpdateRanges();
    this.col.clearUpdateRanges();
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
/** Rain streaks or snowflakes in a box that follows the camera. */
function makeFall(snow: boolean, amount: number): THREE.Mesh {
  const n = Math.round((snow ? 7000 : 5000) * amount),
    g = new THREE.InstancedBufferGeometry(),
    a = new Float32Array(n * 3);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(a, 3));
  g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...U, uMove: { value: new THREE.Vector3() } },
    vertexShader: `attribute vec3 aAt; uniform float uTime; uniform vec2 uWind; uniform vec3 uMove; varying vec2 vQ; varying float vA; void main() { vec3 S = vec3(${snow ? '34.0, 18.0, 34.0' : '26.0, 16.0, 26.0'}); vec3 fall = vec3(uWind.x * ${snow ? '2.0' : '1.6'}, ${snow ? '-1.6 - aAt.x' : '-13.0'}, uWind.y * ${snow ? '2.0' : '1.6'}); vec3 p = aAt * S + fall * uTime; ${snow ? 'p.xz += vec2(sin(uTime * 1.3 + aAt.y * 40.0), cos(uTime * 1.1 + aAt.x * 40.0)) * 0.35;' : ''} p = mod(p - cameraPosition + S * 0.5, S) - S * 0.5 + cameraPosition; vec3 dir = fall - uMove; vec4 v = viewMatrix * vec4(p, 1.0); vec3 d = mat3(viewMatrix) * dir * ${snow ? '0.012' : '0.022'}; float dl = length(d); vec2 side = normalize(vec2(-d.y, d.x) + 0.0001); vec4 q = v; q.xyz += d * position.y; q.xy += side * position.x * ${snow ? '0.022' : '0.0055'}; ${snow ? 'q.xyz += normalize(d + 0.0001) * (position.y - 0.5) * 0.04;' : ''} vQ = vec2(position.x, position.y * 2.0 - 1.0); vA = smoothstep(0.5, 2.5, -v.z) * smoothstep(17.0, 9.0, -v.z); gl_Position = projectionMatrix * q; }`,
    fragmentShader: `varying vec2 vQ; varying float vA; uniform vec3 uHorizon, uZenith, uSunCol; uniform float uNight; void main() { float a = (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y) * vA; gl_FragColor = vec4(mix(${snow ? 'vec3(1.0)' : 'uHorizon * 1.15 + 0.1'}, vec3(0.75, 0.8, 0.9), uNight), a * ${snow ? '0.85' : '0.4'});\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
  });
  const o = new THREE.Mesh(g, m);
  o.frustumCulled = false;
  o.renderOrder = 9;
  return o;
}
export class Effects {
  group = new THREE.Group();
  private soft = new Sprites(PUFFS, true);
  private hard = new Sprites(STONES, false);
  private marks: Marks;
  private fall: THREE.Mesh | null = null;
  private left = 0;
  private colors: Record<string, THREE.Color>;
  private rut: THREE.Color;
  private id: RegionId;
  amount = 1;
  constructor(T: Terrain, w: { rain: number; snow: number }) {
    const id = (this.id = T.region.id),
      P = PALETTES[id],
      c = (h: string) => new THREE.Color(h);
    this.colors = {
      gravel: c('#cdb592'),
      sand: c('#e8b27a'),
      mud: c('#4d3a2b'),
      snow: c('#ffffff'),
      deepsnow: c('#ffffff'),
      ice: c('#ffffff'),
      tarmac: c('#c9c8c6'),
      grass: c(id === 'desert' ? '#e0a06a' : id === 'snow' ? '#ffffff' : '#7a6a42'),
    };
    this.rut = c(P.road[1]).multiplyScalar((id === 'snow' ? 0.8 : 0.62) * (1 - 0.88 * U.uNight.value)); // the marks are not lit, so they darken with the hour
    this.marks = new Marks(T);
    this.group.add(this.marks.mesh, this.soft.mesh, this.hard.mesh);
    if (w.rain || w.snow) this.group.add((this.fall = makeFall(w.snow > 0, Math.max(w.rain, w.snow))));
  }
  /** Adds what the wheels throw up. `dt` is time since the last call. */
  update(c: CarState, dt: number, wet: number) {
    this.left += dt;
    const S = CARS[c.spec],
      R = axes(c),
      v = Math.hypot(c.vx, c.vz),
      go = this.left > 1 / 45;
    if (go) this.left = 0;
    c.wheels.forEach((w, i) => {
      if (!w.onGround) {
        this.marks.put(i, 0, 0, 1, 0, 0, 0, this.rut);
        return;
      }
      const id = w.surface.id,
        gy = w.y - S.wheel,
        spin = Math.abs(w.spin * S.wheel - v),
        slip = Math.abs(w.slipY) * v * 0.32 + spin * 0.55,
        hardRoad = id === 'tarmac' || id === 'ice',
        dry = 1 - 0.85 * wet * (this.id === 'snow' ? 0 : 1);
      const mk = hardRoad ? smooth(1.1, 2.2, w.slip) * 0.55 : clamp(0.12 + 0.3 * smooth(0.6, 2.2, w.slip), 0, 0.42);
      this.marks.put(
        i,
        w.x,
        w.z,
        c.vx,
        c.vz,
        id === 'mud' || id.includes('snow') ? 0.14 : 0.1,
        v > 1 ? mk : 0,
        hardRoad ? BLACK : this.rut,
      );
      if (!go) return;
      const col = this.colors[id],
        r = () => Math.random() - 0.5,
        power = hardRoad ? smooth(9, 26, slip) * 0.6 : clamp(v / 26, 0, 1) * 0.55 + smooth(2, 14, slip) * 0.85;
      if (Math.random() < power * this.amount * (i > 1 ? 1 : 0.45) && v + spin > 2.5) {
        const wetRoad = wet > 0.3 && this.id !== 'snow',
          k = wetRoad ? 0.55 : 1;
        this.soft.add(
          w.x + r() * 0.25,
          gy + 0.12,
          w.z + r() * 0.25,
          c.vx * 0.26 + r() * 2 + R.bx * spin * 0.12,
          0.7 + Math.random() * 1.1 + slip * 0.04,
          c.vz * 0.26 + r() * 2 + R.bz * spin * 0.12,
          (wetRoad ? 0.55 : id === 'mud' ? 0.8 : 1.5 + power * 1.5) * (0.7 + Math.random() * 0.6),
          (0.5 + power * 0.95) * k,
          wetRoad && hardRoad ? MIST : col,
          0.9 + Math.random() * 0.2,
        );
      }
      if (!hardRoad && Math.random() < smooth(3, 16, slip + v * 0.12) * this.amount * dry ** 0.2)
        for (let q = 0; q < (id === 'mud' || id.includes('snow') ? 3 : 1); q++)
          this.hard.add(
            w.x,
            gy + 0.08,
            w.z,
            c.vx * 0.45 + r() * 4 + R.bx * (2 + spin * 0.4),
            1.2 + Math.random() * 3.6,
            c.vz * 0.45 + r() * 4 + R.bz * (2 + spin * 0.4),
            0.45 + Math.random() * 0.5,
            id === 'mud' || id.includes('snow') ? 0.035 + Math.random() * 0.05 : 0.012 + Math.random() * 0.018,
            col,
            (id.includes('snow') ? 0.8 : 0.35) + Math.random() * 0.3,
          );
    });
    if (c.damage.engine > 0.45 && go && Math.random() < c.damage.engine * 0.7) {
      const f = -S.front - 0.5;
      this.soft.add(
        c.px + R.bx * f + R.ux * 0.5,
        c.py + R.by * f + R.uy * 0.5,
        c.pz + R.bz * f + R.uz * 0.5,
        c.vx * 0.5,
        1.6,
        c.vz * 0.5,
        1.6,
        0.42,
        MIST,
        1.05,
      );
    }
    this.soft.flush();
    this.hard.flush();
    if (this.fall) (this.fall.material as THREE.ShaderMaterial).uniforms.uMove.value.set(c.vx, c.vy, c.vz);
  }
  burst(x: number, y: number, z: number, k: number, kind = 'gravel') {
    for (let i = 0; i < 22 * k; i++)
      this.hard.add(
        x,
        y,
        z,
        (Math.random() - 0.5) * 9,
        1 + Math.random() * 5,
        (Math.random() - 0.5) * 9,
        0.7,
        0.03 + Math.random() * 0.05,
        this.colors[kind] ?? this.rut,
        0.6,
      );
    for (let i = 0; i < 8 * k; i++)
      this.soft.add(x, y, z, (Math.random() - 0.5) * 6, 1.4, (Math.random() - 0.5) * 6, 1.2, 0.9, this.colors[kind] ?? this.rut);
  }
  after() {
    this.marks.after();
  }
  lift() {
    this.marks.lift();
  }
  clear() {
    this.marks.clear();
    this.soft.clear();
    this.hard.clear();
  }
  dispose() {
    this.soft.dispose();
    this.hard.dispose();
    this.marks.dispose();
    if (this.fall) {
      this.fall.geometry.dispose();
      (this.fall.material as THREE.Material).dispose();
    }
  }
}
const BLACK = new THREE.Color('#0e0e10'),
  MIST = new THREE.Color('#dfe6ec');
