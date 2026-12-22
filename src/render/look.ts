// The painted look: palettes for each region, light by the hour, banded sunlight and coloured air.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../sim/math.ts';
import type { RegionId } from '../sim/regions.ts';
import type { Weather } from '../sim/stages.ts';

export const U = {
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uHaze: { value: 1 / 3000 },
  uLow: { value: new THREE.Vector2(0, 0) },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uCloud: { value: 0.3 },
  uNoise: { value: null as THREE.Texture | null },
  uWind: { value: new THREE.Vector2(1, 0.4) },
  uCar: { value: new THREE.Vector4() },
  uSnowing: { value: 0 },
};
const AIR = /* glsl */ `
uniform vec3 uSun, uHorizon, uGlow, uZenith; uniform float uHaze, uNight; uniform vec2 uLow;
vec3 skyTint(vec3 d) { float s = max(dot(d, uSun), 0.0); return uHorizon + uGlow * (pow(s, 5.0) * 0.6 + pow(s, 32.0) * 0.5); }
vec3 applyAir(vec3 c, vec3 rel, vec3 cam) {
  float L = dot(c, vec3(0.3, 0.6, 0.1)); c = mix(c, L * vec3(0.62, 0.8, 1.3), uNight * 0.8 * (1.0 - smoothstep(0.12, 0.5, L)));
  float d = length(rel); vec3 dir = rel / max(d, 0.001); float mid = cam.y + rel.y * 0.5; float k = d * uHaze * mix(1.0, exp(-max(0.0, mid - uLow.x) / 260.0), 0.5) + uLow.y * d * exp(-max(0.0, mid - uLow.x) / 14.0) * 0.012;
  k = 1.0 - exp(-k * (1.0 + k * 0.35)); return mix(c, mix(skyTint(dir), uZenith, 0.22 * (1.0 - k)), clamp(k, 0.0, 1.0));
}`;
export { AIR };
const C = THREE.ShaderChunk;
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vAir;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n vAir = mvPosition.xyz;\n#endif';
C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vAir;\n${AIR}\n#endif`;
C.fog_fragment =
  '#ifdef USE_FOG\n gl_FragColor.rgb = applyAir(gl_FragColor.rgb, vAir * mat3(viewMatrix), cameraPosition);\n#endif';
for (const k of ['physical', 'standard', 'lambert', 'basic', 'points', 'sprite'] as const) {
  const l = THREE.ShaderLib[k];
  l.fragmentShader = l.fragmentShader
    .replace('#include <fog_fragment>', '')
    .replace('#include <tonemapping_fragment>', '#include <fog_fragment>\n#include <tonemapping_fragment>');
}
// Sunlight falls in soft bands, like paint, instead of a smooth fade
C.lights_lambert_pars_fragment = C.lights_lambert_pars_fragment.replace(
  'vec3 irradiance = dotNL * directLight.color;',
  'float band = smoothstep(0.02, 0.18, dotNL) * 0.6 + smoothstep(0.38, 0.6, dotNL) * 0.25 + dotNL * 0.15; vec3 irradiance = band * directLight.color;',
);

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
/** Gives a built-in material the shared air and light values, and lets it add its own code. */
export function dress<T extends THREE.Material>(m: T, key = '', extra?: (s: Shader) => void): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    extra?.(s);
  };
  m.customProgramCacheKey = () => 'rs' + key;
  return m;
}

export interface Palette {
  ground: [string, string, string];
  litter: string;
  rock: [string, string];
  road: [string, string];
  leaves: string[];
  bark: string;
  grass: [string, string];
  horizon: string;
  zenith: string;
  sun: string;
  shade: string;
  haze: number;
  sea?: string;
}
export const PALETTES: Record<RegionId, Palette> = {
  forest: {
    ground: ['#74742f', '#96803a', '#56662f'],
    litter: '#a8622c',
    rock: ['#7d766e', '#5f5a58'],
    road: ['#b39a76', '#86705a'],
    leaves: ['#e08a24', '#c9582a', '#e8b53c', '#94903a', '#b23e2a', '#6f8038'],
    bark: '#4a3a34',
    grass: ['#8d8a3c', '#b69a4a'],
    horizon: '#f3dcb2',
    zenith: '#4f8fc0',
    sun: '#ffd9a0',
    shade: '#7e8fc4',
    haze: 2300,
  },
  snow: {
    ground: ['#eff4fb', '#dfe9f6', '#ccdaee'],
    litter: '#c3d2ea',
    rock: ['#69707e', '#4d535f'],
    road: ['#e3ebf5', '#bccbe0'],
    leaves: ['#33544f', '#2b4749', '#41625a', '#38504a'],
    bark: '#4b3f3d',
    grass: ['#c9b98c', '#a79b7a'],
    horizon: '#f6e2da',
    zenith: '#6b9bcf',
    sun: '#ffe3c0',
    shade: '#8ea8e0',
    haze: 2600,
  },
  coast: {
    ground: ['#a8a052', '#cbb56c', '#7d8c48'],
    litter: '#b99a5c',
    rock: ['#dccbaa', '#b09a80'],
    road: ['#69666b', '#565459'],
    leaves: ['#6d8a42', '#4c6e40', '#8fa06a', '#5b7c4c'],
    bark: '#5c4638',
    grass: ['#c9bb6a', '#a5a852'],
    horizon: '#fce6c2',
    zenith: '#2f86cf',
    sun: '#ffe9bd',
    shade: '#7fa2dc',
    haze: 3600,
    sea: '#1b93a8',
  },
  desert: {
    ground: ['#dd8f50', '#cd7540', '#e8ad68'],
    litter: '#c2653a',
    rock: ['#c0603a', '#e09a62'],
    road: ['#ecbb82', '#cf8f5c'],
    leaves: ['#93a257', '#77883f', '#a9ac62'],
    bark: '#6b4632',
    grass: ['#dcc06a', '#b9a050'],
    horizon: '#ffdfae',
    zenith: '#3f9ccb',
    sun: '#ffe4ad',
    shade: '#a886c4',
    haze: 4200,
  },
  moor: {
    ground: ['#6c7a3c', '#8a8648', '#55683a'],
    litter: '#8b5c78',
    rock: ['#74777a', '#565a5f'],
    road: ['#6b5240', '#4a392e'],
    leaves: ['#5b6e3c', '#48603a', '#76803f'],
    bark: '#453a35',
    grass: ['#9a9550', '#7d8a44'],
    horizon: '#d3d6d2',
    zenith: '#73899c',
    sun: '#ffeed0',
    shade: '#8496b8',
    haze: 1500,
  },
};
const col = (h: string) => new THREE.Color(h);
export interface Mood {
  sun: number;
  sky: number;
  night: number;
  shade: THREE.Color;
  exposure: number;
}
/** Sets the light and air for a stage. */
export function setMood(region: RegionId, w: Weather, roadY: number): Mood {
  const P = PALETTES[region],
    h = w.hour,
    up = Math.sin(((h - 6) / 12) * Math.PI),
    night = 1 - smooth(-0.16, 0.02, up),
    low = 1 - smooth(0.05, 0.62, up),
    over = clamp(w.cloud * 1.15 - 0.2 + w.rain * 0.5 + w.snow * 0.4, 0, 1);
  const az = 0.7 + ((h - 12) / 12) * Math.PI,
    el = night > 0.5 ? 0.75 : Math.max(0.12, Math.asin(clamp(up, 0, 0.92)));
  U.uSun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
  const sunset = h < 12 ? '#ffb489' : '#ff9a5a',
    hor = col(P.horizon).lerp(col(sunset), low * 0.55),
    zen = col(P.zenith).lerp(col('#5a5f9a'), low * 0.5),
    sun = col(P.sun).lerp(col('#ff9450'), low * 0.75),
    grey = col('#b9bfc6').lerp(hor, 0.25);
  hor.lerp(grey, over * 0.85);
  zen.lerp(col('#8b97a5'), over * 0.8);
  hor.lerp(col('#24345c'), night);
  zen.lerp(col('#0d1633'), night);
  sun.lerp(col('#dfe6ee'), over * 0.6).lerp(col('#9db4ea'), night);
  U.uHorizon.value.copy(hor);
  U.uZenith.value.copy(zen);
  U.uSunCol.value.copy(sun);
  U.uGlow.value.copy(col(sunset)).multiplyScalar((0.32 + 0.6 * low) * (1 - over * 0.85) * (1 - night * 0.8));
  U.uNight.value = night;
  U.uHaze.value = 1 / (P.haze * (1 - 0.72 * w.fog));
  U.uLow.value.set(roadY, w.fog);
  U.uWet.value = w.wet;
  U.uCloud.value = w.cloud;
  U.uSnowing.value = w.snow;
  return {
    sun: lerp(lerp(3.7, 4.4, low), 1.5, night) * (1 - over * 0.62),
    sky: lerp(lerp(2.5, 3.1, low), 2.3, night) * lerp(1, 1.25, over),
    night,
    shade: col(P.shade)
      .lerp(col('#aeb8c4'), over * 0.7)
      .lerp(col('#33457a'), night * 0.8),
    exposure: lerp(0.92, 1.25, night),
  };
}
/** Repeating noise in four channels: soft, medium, ridged and fine. */
export function noiseTexture(size = 512): THREE.DataTexture {
  const layer = (seed: number, p0: number, p1: number, ridge: boolean) => {
    const out = new Float32Array(size * size);
    let amp = 1,
      sum = 0;
    for (let p = p0; p <= p1; p *= 2) {
      const cs = new Float32Array(p * p),
        sn = new Float32Array(p * p);
      let s = (p * 7919 + seed * 104729) >>> 0;
      for (let i = 0; i < cs.length; i++) {
        s = (Math.imul(s ^ (s >>> 15), 2246822519) + 374761393) >>> 0;
        const g = ((s >>> 8) / 16777216) * 6.2832;
        cs[i] = Math.cos(g);
        sn[i] = Math.sin(g);
      }
      const c = size / p;
      for (let y = 0; y < size; y++) {
        const fy = y / c,
          j = fy | 0,
          v0 = fy - j,
          v = v0 * v0 * (3 - 2 * v0),
          a = j * p,
          b = ((j + 1) % p) * p;
        for (let x = 0; x < size; x++) {
          const fx = x / c,
            i = fx | 0,
            u0 = fx - i,
            u = u0 * u0 * (3 - 2 * u0),
            k = (i + 1) % p;
          const n =
            ((cs[a + i] * u0 + sn[a + i] * v0) * (1 - u) + (cs[a + k] * (u0 - 1) + sn[a + k] * v0) * u) * (1 - v) +
            ((cs[b + i] * u0 + sn[b + i] * (v0 - 1)) * (1 - u) + (cs[b + k] * (u0 - 1) + sn[b + k] * (v0 - 1)) * u) * v;
          out[y * size + x] += amp * (ridge ? 1 - Math.min(1, Math.abs(n) * 2.6) : 0.5 + n * 0.85);
        }
      }
      sum += amp;
      amp *= 0.55;
    }
    for (let i = 0; i < out.length; i++) out[i] /= sum;
    return out;
  };
  const L = [layer(1, 4, 64, false), layer(2, 8, 128, false), layer(3, 6, 96, true), layer(4, 48, 192, false)],
    d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++)
    for (let c = 0; c < 4; c++) d[i * 4 + c] = clamp((L[c][i] - 0.5) * (c === 2 ? 1.2 : 1.8) + 0.5, 0, 1) * 255;
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
/** Collects coloured triangles from simple shapes into one mesh. */
export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4) {
    const q = g.index ? g.toNonIndexed() : g.clone(),
      c = new THREE.Color(color);
    if (m) q.applyMatrix4(m);
    const p = q.attributes.position,
      n = q.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
    }
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.ColorRepresentation, ry = 0, rx = 0, rz = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), c, at(x, y, z, rx, ry, rz));
  }
  rod(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    r: number,
    c: THREE.ColorRepresentation,
    r2 = r,
    seg = 8,
  ) {
    const a = new THREE.Vector3(ax, ay, az),
      b = new THREE.Vector3(bx, by, bz),
      d = b.clone().sub(a),
      L = d.length();
    return this.add(
      new THREE.CylinderGeometry(r2, r, L, seg),
      c,
      new THREE.Matrix4().compose(
        a.add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
        new THREE.Vector3(1, 1, 1),
      ),
    );
  }
  ball(r: number, x: number, y: number, z: number, c: THREE.ColorRepresentation, sx = 1, sy = 1, sz = 1, seg = 12) {
    return this.add(
      new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)),
      c,
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz)),
    );
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}
export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(s, s, s),
  );
