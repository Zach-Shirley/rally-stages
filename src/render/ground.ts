// Draws the land and paints the road onto it.
import * as THREE from 'three';
import { COARSE, TILE, type Terrain, type Tile } from '../sim/terrain.ts';
import { AIR, PALETTES, U, dress } from './look.ts';

const N = TILE + 1,
  FINE = 172;
/** Shared by the ground and the grass, so blades always match the earth they grow from. */
export const PAINT = /* glsl */ `
uniform sampler2D uNoise; uniform vec3 uG0, uG1, uG2, uLitter;
vec3 groundPaint(vec2 p) { float a = texture2D(uNoise, p / 173.0).r, b = texture2D(uNoise, p / 47.0 + 0.31).g, c = texture2D(uNoise, p / 13.0 + 0.7).r; vec3 k = mix(uG0, uG1, smoothstep(0.44, 0.54, a * 0.6 + b * 0.4)); k = mix(k, uG2, smoothstep(0.53, 0.6, b * 0.65 + c * 0.35)); return k * (0.93 + 0.14 * c); }`;
export class GroundView {
  group = new THREE.Group();
  private T: Terrain;
  private meshes = new Map<Tile, THREE.Mesh>();
  private index: THREE.BufferAttribute[];
  /** Far tiles joined sixteen at a time, so the graphics chip gets one order instead of sixteen. */
  private blocks = new Map<string, { tiles: Tile[]; m: THREE.Mesh | null }>();
  mat: THREE.Material;
  /** Past `FINE` metres the close-up patterns have faded out and no shadow reaches, so a shorter shader draws the same picture. */ away: THREE.Material;
  detail = 1;
  uniforms: Record<string, { value: unknown }>;
  constructor(T: Terrain) {
    this.T = T;
    const P = PALETTES[T.region.id],
      c = (h: string) => ({ value: new THREE.Color(h) }),
      kind = { forest: 0, snow: 1, coast: 2, desert: 3, moor: 4 }[T.region.id];
    this.uniforms = {
      uG0: c(P.ground[0]),
      uG1: c(P.ground[1]),
      uG2: c(P.ground[2]),
      uLitter: c(P.litter),
      uR0: c(P.rock[0]),
      uR1: c(P.rock[1]),
      uRoad0: c(P.road[0]),
      uRoad1: c(P.road[1]),
      uSea: { value: T.region.sea ?? -9999 },
      uStart: { value: T.track.start },
      uFinish: { value: T.track.finish },
    };
    const make = (away: boolean) =>
      dress(new THREE.MeshLambertMaterial(), 'ground' + kind + (away ? 'away' : ''), (s) => {
        Object.assign(s.uniforms, this.uniforms);
        s.vertexShader = s.vertexShader
          .replace(
            '#include <common>',
            '#include <common>\nattribute vec3 aRoad; attribute float aSurf; varying vec3 vRoad, vW, vN3; flat varying float vSurf;',
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvRoad = aRoad; vW = position; vN3 = normal; vSurf = aSurf;',
          );
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>\nvarying vec3 vRoad, vW, vN3; flat varying float vSurf; uniform vec3 uR0, uR1, uRoad0, uRoad1; uniform float uSea, uWet, uTime, uStart, uFinish; ${PAINT} float gWet; uniform vec3 uSunCol;`,
          )
          .replace(
            '#include <color_fragment>',
            `
          float edge = vRoad.x, lat = vRoad.y, along = vRoad.z; vec2 w = vW.xz; vec3 gn = normalize(vN3); float far = length(vW - cameraPosition), near = ${away ? '0.0' : '1.0 - smoothstep(20.0, 110.0, far)'};
          float n1 = texture2D(uNoise, w / 9.0).r, n2 = ${away ? '0.5' : 'texture2D(uNoise, w / 2.3).g'}, n3 = ${away ? '0.5' : 'texture2D(uNoise, w / 0.75).a'}, nB = texture2D(uNoise, w / 61.0).g; gWet = 0.0;
          vec3 g = groundPaint(w); g = mix(g, uLitter, smoothstep(0.52, 0.66, texture2D(uNoise, w / 26.0 + 0.13).r) * ${kind === 1 ? '0.35' : kind === 4 ? '0.75' : '0.55'}); g *= mix(1.0, 0.84 + 0.32 * n2, near);
          // Rock shows where it is steep, in slabs and layers
          float steep = 1.0 - gn.y; vec3 gx = dFdx(vW), gy = dFdy(vW);
          if (steep > ${kind === 3 ? '-0.05' : kind === 1 ? '0.15' : '0.07'}) { // slopes are measured outside, where they are well defined
          vec2 lp = vec2((w.x + w.y) / 210.0, vW.y / 26.0); float ledge = textureGrad(uNoise, lp, vec2((gx.x + gx.z) / 210.0, gx.y / 26.0), vec2((gy.x + gy.z) / 210.0, gy.y / 26.0)).r, ro = smoothstep(${kind === 3 ? '0.1, 0.2' : kind === 1 ? '0.3, 0.42' : '0.22, 0.34'}, steep + (textureGrad(uNoise, w / 140.0, gx.xz / 140.0, gy.xz / 140.0).g - 0.5) * 0.18 + (ledge - 0.5) * 0.1); vec3 rock = mix(uR0, uR1, smoothstep(0.42, 0.56, ledge)); ${kind === 3 ? 'float ly = vW.y / 24.0 + textureGrad(uNoise, w / 420.0, gx.xz / 420.0, gy.xz / 420.0).r * 2.2; rock = mix(rock, mix(uR0 * 0.82, uR1 * 1.06, smoothstep(0.44, 0.56, abs(fract(ly) - 0.5) * 2.0)), 0.65) * (0.92 + 0.14 * smoothstep(0.4, 0.6, abs(fract(ly * 2.6) - 0.5) * 2.0));' : ''} rock *= mix(1.0, 0.86 + 0.28 * n1, near); g = mix(g, rock, ro); }
          ${kind === 2 ? 'g = mix(g, vec3(0.85, 0.74, 0.55), smoothstep(uSea + 5.0, uSea + 1.5, vW.y));' : ''}
          if (edge < 9.0) {
            vec3 r; float rag = (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.7, e = edge + rag * 0.75; float track = exp(-pow((abs(lat) - 0.85 + (n1 - 0.5) * 0.35) / 0.42, 2.0)); int sf = int(vSurf + 0.5);
            if (sf == 0) { // tarmac
              e = edge + rag * 0.12; r = mix(uRoad0, uRoad1, smoothstep(0.4, 0.62, n1)) * (0.9 + 0.2 * n3); if (${kind !== 2}) r = vec3(0.13, 0.125, 0.135) * (0.85 + 0.3 * n1); r *= 1.0 - 0.13 * track; float crack = smoothstep(0.93, 0.99, texture2D(uNoise, w / 6.0).b) * near; r *= 1.0 - 0.35 * crack; r = mix(r, r * 0.72, smoothstep(0.6, 0.64, texture2D(uNoise, w / 23.0 + 0.5).g)); float ln = 1.0 - smoothstep(0.05, 0.09, abs(edge + 0.28)); r = mix(r, vec3(0.8, 0.78, 0.72), ln * 0.75 * smoothstep(0.25, 0.5, n2)); r = mix(r, g, smoothstep(-0.12, 0.1, e)); }
            else if (sf == 1) { r = mix(uRoad1, uRoad0, 0.35 + 0.65 * track); r *= 0.8 + 0.4 * n2; float st = smoothstep(0.62, 0.8, n3) * near; r = mix(r, r * 1.45, st * (1.0 - track * 0.7)); r = mix(r, r * 0.62, smoothstep(0.7, 0.86, texture2D(uNoise, w / 1.1 + 0.4).a) * near * (1.0 - track * 0.6)); r = mix(r, mix(uRoad1 * 0.85, g, 0.35), smoothstep(-0.75, -0.1, e)); }
            else if (sf == 2) { r = mix(uRoad0, uRoad1, 0.25 + 0.6 * track * (0.6 + 0.6 * n1)); r *= 0.95 + 0.1 * n3; r = mix(r, vec3(0.47, 0.42, 0.4), smoothstep(0.62, 0.74, n1 * 0.6 + track * 0.32) * 0.4); r = mix(r, uG0 * 1.02, smoothstep(-0.7, 0.2, e)); }
            else if (sf == 3) { r = mix(uRoad0, uRoad1, 0.35 + 0.65 * track); r *= 0.72 + 0.56 * n2; float pud = smoothstep(0.55, 0.62, texture2D(uNoise, vec2(lat / 7.0, along / 19.0)).r + track * 0.16 - 0.06) * smoothstep(0.2, -0.6, e); gWet = pud; r = mix(r, r * 0.4, pud); r = mix(r, mix(uRoad1, g, 0.4), smoothstep(-0.6, 0.3, e)); }
            else if (sf == 4) { r = mix(uRoad1, uRoad0, 0.45 + 0.55 * track); r *= 0.9 + 0.2 * n2; float rip = sin(along * 5.2 + n1 * 7.0) * 0.5 + 0.5; r *= 1.0 - 0.09 * rip * near * (1.0 - track); r = mix(r, g, smoothstep(-0.9, 0.5, e)); }
            else { r = vec3(0.62, 0.75, 0.88) * (0.9 + 0.2 * n1); gWet = 0.35; r = mix(r, uG0, smoothstep(0.35, 0.75, n1) * 0.6); }
            float on = 1.0 - smoothstep(0.0, ${kind === 2 ? '0.35' : '1.5'}, e); on = max(on, step(edge, -0.2)); g = mix(g, r, on);
            // Start and finish lines
            float line = max(step(abs(along - uStart), 0.3), step(abs(along - uFinish), 0.3)) * step(edge, 0.0); g = mix(g, vec3(step(0.5, fract(lat * 1.1 + step(0.0, fract(along)) * 0.0))) * 0.8 + 0.08, line);
            g = mix(g, g * 0.55, uWet * (1.0 - ${kind === 1 ? '1.0' : '0.25'} * step(1.0, e))); if (sf == 0) gWet = max(gWet, uWet * (0.35 + 0.5 * smoothstep(0.45, 0.62, n1)) * step(edge, 0.0));
          } else g *= 1.0 - 0.3 * uWet;
          diffuseColor.rgb = g;`,
          )
          .replace(
            '#include <opaque_fragment>',
            `if (gWet > 0.01) { vec3 V = normalize(vW - cameraPosition), M = normalize(gn + vec3(n2 - 0.5, 0.0, n1 - 0.5) * 0.05), R = reflect(V, M); R.y = abs(R.y); float F = 0.05 + 0.95 * pow(1.0 - max(0.0, dot(-V, M)), 4.0); vec3 sk = mix(skyTint(R), uZenith, 1.0 - exp(-R.y * 3.0)); outgoingLight = mix(outgoingLight, sk, gWet * F * 0.9); outgoingLight += uSunCol * pow(max(dot(R, uSun), 0.0), 220.0) * 2.0 * gWet; }\n#include <opaque_fragment>`,
          );
      });
    this.mat = make(false);
    this.away = make(true);
    // Three levels of detail share their triangle lists; skirts hide the joins
    this.index = [1, 2, 4].map((s) => {
      const q: number[] = [];
      for (let j = 0; j < TILE; j += s)
        for (let i = 0; i < TILE; i += s) {
          const a = j * N + i,
            b = a + s,
            c = a + s * N,
            d = c + s;
          if (((i + j) / s) & 1) q.push(a, c, b, b, c, d);
          else q.push(a, c, d, a, d, b);
        }
      const rim = (a: number, b: number, k: number, o: number) => {
        for (let i = 0; i < TILE; i += s) {
          const p = a + b * i,
            r = a + b * (i + s),
            x = N * N + k * N + i,
            y = x + s;
          if (o) q.push(p, r, x, r, y, x);
          else q.push(p, x, r, r, x, y);
        }
      };
      rim(0, 1, 0, 1);
      rim(TILE * N, 1, 1, 0);
      rim(0, N, 2, 0);
      rim(TILE, N, 3, 1);
      return new THREE.BufferAttribute(Uint16Array.from(q), 1);
    });
    this.group.add(...this.distant());
    for (const t of T.tiles.values()) {
      const key = `${t.ix >> 2},${t.iz >> 2}`,
        b = this.blocks.get(key);
      if (b) b.tiles.push(t);
      else this.blocks.set(key, { tiles: [t], m: null });
    }
  }
  /** Everything beyond the road's own tiles, as a coarse sheet cut into areas, so only those in view are drawn. */
  private distant() {
    const T = this.T,
      { nx, nz } = T,
      pos = new Float32Array(nx * nz * 3),
      areas = new Map<number, number[]>(),
      road = new Float32Array(nx * nz * 3).fill(99);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) pos.set([T.x0 + i * COARSE, T.coarse[j * nx + i], T.z0 + j * COARSE], (j * nx + i) * 3);
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        if (T.tileAt(T.x0 + (i + 0.5) * COARSE, T.z0 + (j + 0.5) * COARSE)) continue;
        const a = j * nx + i;
        const key = (j >> 5) * 4096 + (i >> 5),
          idx = areas.get(key) ?? [];
        areas.set(key, idx);
        idx.push(a, a + nx, a + nx + 1, a, a + nx + 1, a + 1);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aRoad', new THREE.BufferAttribute(road, 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(new Float32Array(nx * nz), 1));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from([...areas.values()].flat()), 1));
    g.computeVertexNormals();
    return [...areas.values()].map((idx) => {
      const place = new Map<number, number>();
      for (const i of idx) if (!place.has(i)) place.set(i, place.size);
      const o = new THREE.BufferGeometry();
      for (const [name, all] of Object.entries(g.attributes)) {
        const n = all.itemSize,
          a = new Float32Array(place.size * n);
        for (const [i, k] of place) for (let c = 0; c < n; c++) a[k * n + c] = all.array[i * n + c];
        o.setAttribute(name, new THREE.BufferAttribute(a, n));
      }
      o.setIndex(idx.map((i) => place.get(i)!));
      o.computeBoundingSphere();
      const m = new THREE.Mesh(o, this.away);
      m.matrixAutoUpdate = false;
      m.renderOrder = 3;
      return m;
    });
  }
  /** Joins the coarsest version of some finished tiles. */
  private join(tiles: Tile[]): THREE.Mesh {
    const from = this.index[2].array,
      place = new Map<number, number>();
    for (const i of from) if (!place.has(i)) place.set(i, place.size);
    const n = place.size,
      idx = new Uint16Array(from.length * tiles.length),
      g = new THREE.BufferGeometry();
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['aRoad', 3],
      ['aSurf', 1],
    ] as const) {
      const a = new Float32Array(n * tiles.length * size);
      tiles.forEach((t, k) => {
        const b = this.meshes.get(t)!.geometry.attributes[name].array;
        for (const [i, j] of place) for (let c = 0; c < size; c++) a[(k * n + j) * size + c] = b[i * size + c];
      });
      g.setAttribute(name, new THREE.BufferAttribute(a, size));
    }
    tiles.forEach((_, k) => from.forEach((i, j) => (idx[k * from.length + j] = place.get(i)! + k * n)));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.away);
    m.matrixAutoUpdate = false;
    this.group.add(m);
    return m;
  }
  private build(t: Tile): THREE.Mesh {
    const T = this.T,
      total = N * N + 4 * N,
      pos = new Float32Array(total * 3),
      nor = new Float32Array(total * 3),
      road = new Float32Array(total * 3),
      surf = new Float32Array(total),
      X = t.ix * TILE,
      Z = t.iz * TILE;
    let lo = 1e9,
      hi = -1e9;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const k = j * N + i,
          h = t.h[k];
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        pos[k * 3] = X + i;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = Z + j;
        const l = i ? t.h[k - 1] : T.height(X - 1, Z + j),
          r = i < TILE ? t.h[k + 1] : T.height(X + i + 1, Z + j),
          a = j ? t.h[k - N] : T.height(X + i, Z - 1),
          b = j < TILE ? t.h[k + N] : T.height(X + i, Z + j + 1),
          nx = (l - r) / 2,
          nz = (a - b) / 2,
          q = 1 / Math.hypot(nx, 1, nz);
        nor[k * 3] = nx * q;
        nor[k * 3 + 1] = q;
        nor[k * 3 + 2] = nz * q;
        road[k * 3] = t.edge[k];
        road[k * 3 + 1] = t.lat[k];
        road[k * 3 + 2] = t.s[k];
        surf[k] = T.track.surf[Math.min(T.track.n - 1, Math.round(t.s[k]))];
      }
    for (let e = 0; e < 4; e++)
      for (let i = 0; i < N; i++) {
        const k = e === 0 ? i : e === 1 ? TILE * N + i : e === 2 ? i * N : i * N + TILE,
          q = N * N + e * N + i;
        for (let c = 0; c < 3; c++) {
          pos[q * 3 + c] = pos[k * 3 + c];
          nor[q * 3 + c] = nor[k * 3 + c];
          road[q * 3 + c] = road[k * 3 + c];
        }
        pos[q * 3 + 1] -= 1.6;
        surf[q] = surf[k];
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aRoad', new THREE.BufferAttribute(road, 3));
    g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 1));
    g.setIndex(this.index[0]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(X + 32, (lo + hi) / 2, Z + 32), 46 + (hi - lo) / 2);
    const m = new THREE.Mesh(g, this.mat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.renderOrder = 2;
    m.userData.level = 0;
    this.group.add(m);
    this.meshes.set(t, m);
    return m;
  }
  /** Builds nearby tiles, a few at a time, and picks each one's level of detail. */
  update(p: THREE.Vector3, all = false) {
    let made = 0,
      joined = 0;
    const far = 1400;
    for (const t of this.T.tiles.values()) {
      const d = Math.hypot(t.ix * TILE + 32 - p.x, t.iz * TILE + 32 - p.z);
      let m = this.meshes.get(t);
      if (!m) {
        if (d < far && (all || made < 2 || d < 150)) {
          m = this.build(t);
          made++;
        } else continue;
      }
      m.visible = true;
      // Nearest first: a rise then hides the ground behind it before that is painted
      m.renderOrder = 2 + d * 4e-4;
      const fine = d < FINE;
      if (m.receiveShadow !== fine) {
        m.receiveShadow = fine;
        m.material = fine ? this.mat : this.away;
      }
      const l = d < 120 * this.detail ? 0 : d < 300 * this.detail ? 1 : 2;
      if (m.userData.level !== l) {
        m.geometry.setIndex(this.index[l]);
        m.userData.level = l;
      }
    }
    for (const b of this.blocks.values()) {
      let near = 1e9;
      for (const t of b.tiles) near = Math.min(near, Math.hypot(t.ix * TILE + 32 - p.x, t.iz * TILE + 32 - p.z));
      const join = b.tiles.length > 1 && near >= Math.max(FINE, 300 * this.detail) && b.tiles.every((t) => this.meshes.has(t));
      if (join && !b.m) {
        if (!all && joined++) continue;
        b.m = this.join(b.tiles);
      }
      if (b.m) {
        b.m.visible = join;
        b.m.renderOrder = 2 + near * 4e-4;
      }
      if (join) for (const t of b.tiles) this.meshes.get(t)!.visible = false;
    }
  }
  dispose() {
    for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose();
    this.mat.dispose();
    this.away.dispose();
  }
}
export function makeSea(level: number, x: number, z: number): THREE.Mesh {
  const g = new THREE.CircleGeometry(9000, 64);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...U, uCol: { value: new THREE.Color(PALETTES.coast.sea) } },
      vertexShader:
        'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW; uniform vec3 uCol, uSunCol; uniform sampler2D uNoise; uniform float uTime; ${AIR} void main() { vec3 rel = vW - cameraPosition; float d = length(rel); vec3 V = rel / d; vec2 p = vW.xz; float a = texture2D(uNoise, p / 190.0 + uTime * 0.004).r, b = texture2D(uNoise, p / 57.0 - uTime * 0.009).g, c = texture2D(uNoise, p / 17.0 + uTime * 0.02).r; vec3 N = normalize(vec3((b - 0.5) * 0.22 + (c - 0.5) * 0.16, 1.0, (a - 0.5) * 0.2 + (texture2D(uNoise, p / 15.0 - uTime * 0.02).g - 0.5) * 0.16)); vec3 R = reflect(V, N); R.y = abs(R.y); float F = 0.04 + 0.96 * pow(1.0 - max(dot(-V, N), 0.0), 5.0); vec3 deep = uCol * mix(0.42, 1.0, smoothstep(0.44, 0.56, a * 0.7 + b * 0.3)) * mix(1.0, 0.12, uNight); vec3 col = mix(deep, mix(skyTint(R), uZenith, 1.0 - exp(-R.y * 3.0)), F * 0.8); col += uSunCol * smoothstep(0.985, 0.999, dot(R, uSun)) * 0.9 * (1.0 - uNight * 0.7); col += smoothstep(0.71, 0.77, c * 0.6 + b * 0.4) * 0.12 * (1.0 - uNight); col = applyAir(col, rel, cameraPosition); gl_FragColor = vec4(col, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
    }),
  );
  m.position.set(x, level, z);
  m.frustumCulled = false;
  return m;
}
export function makeSky(): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: U,
    vertexShader:
      'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; gl_Position.z = p.w * 0.99999; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSunCol; uniform sampler2D uNoise; uniform float uTime, uCloud; ${AIR}
    float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    void main() { vec3 d = normalize(vD); float up = max(d.y, 0.0), s = max(dot(d, uSun), 0.0); vec3 c = mix(skyTint(d), uZenith, 1.0 - exp(-up * 3.1)); c = mix(c, floor(c * 26.0 + 0.5) / 26.0, 0.12);
      if (uNight > 0.01) { vec3 q = d * 170.0; float h = hash(floor(q)); c += vec3(0.85, 0.9, 1.0) * step(0.9962, h) * smoothstep(0.42, 0.05, length(fract(q) - 0.5)) * uNight * (1.0 - uCloud) * smoothstep(0.02, 0.2, d.y); }
      c += uSunCol * (smoothstep(0.9993, 0.99955, s) * mix(6.0, 1.6, uNight) + pow(s, 180.0) * 0.5) * (1.0 - smoothstep(0.4, 0.9, uCloud));
      // Flat-bottomed clouds with a lit edge, in two layers
      if (d.y > 0.008) for (int i = 0; i < 2; i++) { float hgt = i == 0 ? 3.2 : 1.7; vec2 p = d.xz / (d.y + 0.09) * (i == 0 ? 0.055 : 0.1) + vec2(uTime * 0.0006 * hgt, float(i) * 0.37); float n = texture2D(uNoise, p).r * 0.6 + texture2D(uNoise, p * 2.7 + 0.2).g * 0.28 + texture2D(uNoise, p * 7.0).r * 0.12, cov = mix(0.7, 0.3, uCloud), a = smoothstep(cov, cov + 0.05, n), body = smoothstep(cov, cov + 0.22, n); vec2 l = normalize(uSun.xz + 0.001) * 0.012; float lit = clamp(0.5 + (n - texture2D(uNoise, p + l).r * 0.6 - texture2D(uNoise, (p + l) * 2.7 + 0.2).g * 0.28 - 0.06) * 6.0, 0.0, 1.0); vec3 cc = mix(mix(uHorizon, uZenith, 0.35) * 0.86, uHorizon * 0.7 + uSunCol * 0.62 * (1.0 - uNight * 0.93), mix(lit, 0.4, body * 0.5)); c = mix(c, cc + uGlow * pow(s, 4.0) * 0.5, a * smoothstep(0.008, 0.12, d.y) * 0.9); }
      gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
  });
  const s = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 4), m);
  s.frustumCulled = false;
  s.renderOrder = 5;
  return s;
}
