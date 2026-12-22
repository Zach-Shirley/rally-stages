// The land around a road. A coarse grid covers the whole map; one-metre tiles follow the road itself.
import { clamp, lerp, noise, rng, smooth } from './math.ts';
import type { Region } from './regions.ts';
import { SURFACES, SURFACE_IDS } from './surfaces.ts';
import type { Track } from './track.ts';

export const TILE = 64,
  COARSE = 16,
  REACH = 58,
  MARGIN = 1500;
export interface Tile {
  ix: number;
  iz: number;
  h: Float32Array;
  /** Metres outside the road's edge; negative is on the road. */ edge: Float32Array;
  lat: Float32Array;
  s: Float32Array;
}
export interface Tree {
  x: number;
  y: number;
  z: number;
  h: number;
  r: number;
  kind: number;
  solid: boolean;
}
/** A rail or wall running along the road at a fixed distance from its centre. */
export interface Wall {
  from: number;
  to: number;
  lat: number;
  kind: 'stone' | 'rail';
  h: number;
}
export interface Ground {
  h: number;
  nx: number;
  ny: number;
  nz: number;
}

export class Terrain {
  track: Track;
  region: Region;
  tiles = new Map<number, Tile>();
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  coarse: Float32Array;
  far: Float32Array;
  trees: Tree[] = [];
  walls: Wall[] = [];
  private treeCells = new Map<number, Tree[]>();
  constructor(track: Track, region: Region, seed: number, walls: Wall[] = [], rails = false) {
    this.track = track;
    this.region = region;
    this.walls = [...walls];
    track.settle(region.ground, region.grade, region.soften);
    this.x0 = Math.floor((track.minX - MARGIN) / TILE) * TILE;
    this.z0 = Math.floor((track.minZ - MARGIN) / TILE) * TILE;
    this.nx = Math.ceil((track.maxX + MARGIN - this.x0) / TILE) * (TILE / COARSE) + 1;
    this.nz = Math.ceil((track.maxZ + MARGIN - this.z0) / TILE) * (TILE / COARSE) + 1;
    this.far = this.distances();
    this.coarse = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++)
        this.coarse[j * this.nx + i] = this.land(this.x0 + i * COARSE, this.z0 + j * COARSE, this.far[j * this.nx + i]);
    const want = new Set<number>();
    for (let i = 0; i < track.n; i += 4)
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          want.add(this.key(Math.floor((track.x[i] + a * REACH) / TILE), Math.floor((track.z[i] + b * REACH) / TILE)));
    for (const k of want) this.tiles.set(k, this.tile(Math.floor(k / 8192) - 4096, (k % 8192) - 4096));
    if (rails) this.guard();
    this.plant(seed);
  }
  private key(ix: number, iz: number) {
    return (ix + 4096) * 8192 + iz + 4096;
  }
  /** Distance from every coarse point to the road, by sweeping outward from it. */
  private distances() {
    const { nx, nz, track: t } = this,
      d = new Float32Array(nx * nz).fill(1e6);
    for (let i = 0; i < t.n; i += 2) {
      const a = Math.round((t.x[i] - this.x0) / COARSE),
        b = Math.round((t.z[i] - this.z0) / COARSE);
      for (let q = -3; q <= 3; q++)
        for (let w = -3; w <= 3; w++) {
          const k = (b + q) * nx + a + w;
          d[k] = Math.min(d[k], Math.hypot(this.x0 + (a + w) * COARSE - t.x[i], this.z0 + (b + q) * COARSE - t.z[i]));
        }
    }
    const D = COARSE * Math.SQRT2,
      relax = (k: number, j: number, c: number) => {
        if (j >= 0 && j < d.length && d[j] + c < d[k]) d[k] = d[j] + c;
      };
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (i) relax(k, k - 1, COARSE);
        relax(k, k - nx, COARSE);
        if (i) relax(k, k - nx - 1, D);
        if (i < nx - 1) relax(k, k - nx + 1, D);
      }
    for (let j = nz - 1; j >= 0; j--)
      for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i;
        if (i < nx - 1) relax(k, k + 1, COARSE);
        relax(k, k + nx, COARSE);
        if (i < nx - 1) relax(k, k + nx + 1, D);
        if (i) relax(k, k + nx - 1, D);
      }
    return d;
  }
  private land(x: number, z: number, d: number) {
    return this.region.ground(x, z) + this.region.hills(x, z, smooth(26, 420, d));
  }
  coarseAt(a: Float32Array, x: number, z: number) {
    const u = clamp((x - this.x0) / COARSE, 0, this.nx - 1.001),
      v = clamp((z - this.z0) / COARSE, 0, this.nz - 1.001),
      i = u | 0,
      j = v | 0,
      k = j * this.nx + i;
    return lerp(lerp(a[k], a[k + 1], u - i), lerp(a[k + this.nx], a[k + this.nx + 1], u - i), v - j);
  }
  private tile(ix: number, iz: number): Tile {
    const N = TILE + 1,
      t: Tile = {
        ix,
        iz,
        h: new Float32Array(N * N),
        edge: new Float32Array(N * N),
        lat: new Float32Array(N * N),
        s: new Float32Array(N * N),
      },
      T = this.track,
      R = this.region;
    // Every third road sample near each 8 m block is enough to find the closest one, then its neighbours settle it
    const B = 8,
      lists: Int32Array[] = [];
    for (let b = 0; b <= B; b++)
      for (let a = 0; a <= B; a++) {
        const l: number[] = [];
        T.near(ix * TILE + a * B + 4, iz * TILE + b * B + 4, REACH + 6, (m) => {
          if (m % 3 === 0) l.push(m);
        });
        lists.push(Int32Array.from(l));
      }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = ix * TILE + i,
          z = iz * TILE + j,
          k = j * N + i,
          cy = this.coarseAt(this.coarse, x, z);
        let best = 1e18,
          q = -1,
          sw = 0,
          sh = 0;
        const list = lists[(j >> 3) * (B + 1) + (i >> 3)];
        for (let c = 0; c < list.length; c++) {
          const m = list[c],
            dx = T.x[m] - x,
            dz = T.z[m] - z,
            d2 = dx * dx + dz * dz;
          if (d2 < best) {
            best = d2;
            q = m;
          }
          if (d2 < 1600) {
            const e = d2 + 4,
              w = 1 / (e * e * e);
            sw += w;
            sh += w * T.y[m];
          }
        }
        if (q >= 0) {
          for (let m = Math.max(0, q - 2); m <= Math.min(T.n - 1, q + 2); m++) {
            const d2 = (T.x[m] - x) ** 2 + (T.z[m] - z) ** 2;
            if (d2 < best) {
              best = d2;
              q = m;
            }
          }
          if (best > REACH * REACH) q = -1;
        }
        if (q < 0) {
          t.h[k] = cy;
          t.edge[k] = REACH;
          t.lat[k] = REACH;
          continue;
        }
        const p = T.at(x, z, q),
          lat = p.lat,
          half = T.sample(T.half, p.s),
          d = Math.sqrt(best),
          e = Math.max(Math.abs(lat), d - 0.8) - half,
          sf = SURFACES[SURFACE_IDS[T.surf[q]]];
        t.edge[k] = e;
        t.lat[k] = lat;
        t.s[k] = p.s;
        const crown = 0.022 * (half - Math.abs(lat)),
          rough = (noise(x / 2.7, z / 2.7, 91) + noise(x / 6.1, z / 6.1, 92) * 1.6) * sf.rough,
          road = T.sample(T.y, p.s) + T.sample(T.bank, p.s) * -lat + Math.max(0, crown) + rough;
        if (e <= 0) {
          t.h[k] = road;
          continue;
        }
        const shelf = lerp(road, sw ? sh / sw : road, smooth(0.5, 6, e)),
          wild = lerp(this.land(x, z, d), cy, smooth(30, REACH - 4, d)),
          gap = Math.abs(wild - shelf),
          w = clamp(gap * 1.9, 7, 34);
        const ditch =
          R.ditch > 0
            ? -R.ditch * smooth(0.3, 1.5, e) * smooth(3.4, 1.9, e)
            : -R.ditch *
              smooth(0.1, 1.3, e) *
              (0.75 + 0.25 * smooth(8, 2, e)) *
              smooth(26, 9, e) *
              (1 + 0.3 * noise(x / 5, z / 5, 93));
        const bumps =
          (noise(x / 3.3, z / 3.3, 95) * 0.13 + noise(x / 11, z / 11, 96) * 0.5) * smooth(1.5, 9, e) * smooth(REACH - 2, 34, d);
        t.h[k] = lerp(shelf, wild, smooth(1.6, 1.6 + w, e)) + ditch + bumps;
      }
    return t;
  }
  tileAt(x: number, z: number) {
    return this.tiles.get(this.key(Math.floor(x / TILE), Math.floor(z / TILE)));
  }
  height(x: number, z: number): number {
    const ix = Math.floor(x / TILE),
      iz = Math.floor(z / TILE),
      t = this.tiles.get(this.key(ix, iz));
    if (!t) return this.coarseAt(this.coarse, x, z);
    const u = x - ix * TILE,
      v = z - iz * TILE,
      i = Math.min(TILE - 1, u | 0),
      j = Math.min(TILE - 1, v | 0),
      k = j * (TILE + 1) + i,
      a = u - i,
      b = v - j;
    return lerp(lerp(t.h[k], t.h[k + 1], a), lerp(t.h[k + TILE + 1], t.h[k + TILE + 2], a), b);
  }
  /** Height and slope, written into `o`. */
  ground(x: number, z: number, o: Ground): Ground {
    const e = 0.35,
      h = this.height(x, z),
      a = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e),
      b = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e),
      l = 1 / Math.hypot(a, 1, b);
    o.h = h;
    o.nx = -a * l;
    o.ny = l;
    o.nz = -b * l;
    return o;
  }
  /** Adds a rail outside every bend where the ground drops away. */
  private guard() {
    const t = this.track,
      from = Math.floor(t.start) + 20,
      to = Math.floor(t.finish) - 20;
    for (const side of [-1, 1]) {
      const need = new Uint8Array(t.n);
      for (let s = from; s < to; s++) {
        const bend = -t.k[s] * side,
          drop = (out: number) => {
            const p = t.point(s, side * (t.half[s] + out));
            return t.y[s] - this.height(p.x, p.z);
          };
        if ((bend > 1 / 95 && drop(7) > 1.6) || (bend > 1 / 145 && Math.max(drop(12), drop(24), drop(36)) > 13))
          need.fill(1, Math.max(from, s - 10), Math.min(to, s + 24));
      }
      for (const w of this.walls) if (Math.sign(w.lat) === side) need.fill(0, Math.max(0, w.from), w.to);
      for (let s = from, a = -1; s <= to; s++) {
        if (need[s] && s < to) {
          if (a < 0) a = s;
        } else if (a >= 0) {
          if (s - a > 12)
            this.walls.push({ kind: 'rail', from: a, to: s, lat: side * (Math.max(...t.half.slice(a, s)) + 0.6), h: 0.75 });
          a = -1;
        }
      }
    }
  }
  /** Outside a tight corner, trees stand further back so a small slide does not end the run. */
  private room(s: number, lat: number) {
    const t = this.track;
    for (let q = s - 24; q <= s + 6; q += 6) if (-Math.sign(lat) * t.sample(t.k, clamp(q, 0, t.n - 2)) > 1 / 62) return 7.5;
    return 0;
  }
  private plant(seed: number) {
    const r = rng(seed),
      R = this.region,
      G = 5,
      T = this.track;
    const add = (t: Tree) => {
      this.trees.push(t);
      if (t.solid) {
        const k = this.key(Math.floor(t.x / 16), Math.floor(t.z / 16)),
          l = this.treeCells.get(k);
        if (l) l.push(t);
        else this.treeCells.set(k, [t]);
      }
    };
    for (const t of this.tiles.values())
      for (let j = 0; j < TILE; j += G)
        for (let i = 0; i < TILE; i += G) {
          const a = r(),
            b = r(),
            c = r(),
            d = r(),
            f = r(),
            x = t.ix * TILE + i + a * G,
            z = t.iz * TILE + j + b * G,
            k = Math.min(TILE, Math.round(z - t.iz * TILE)) * (TILE + 1) + Math.min(TILE, Math.round(x - t.ix * TILE)),
            e = t.edge[k];
          if (e < R.treeGap || (e < 7.5 && e < this.room(t.s[k], t.lat[k])) || c > R.trees(x, z, e)) continue;
          const y = this.height(x, z);
          if (R.sea !== undefined && y < R.sea + 2) continue;
          add({ x, y: y - 0.15, z, h: 0.55 + d * 0.75, r: 0.2 + d * 0.16, kind: f, solid: e < 24 });
        }
    // Further off, trees only need to be seen
    const step = 13;
    for (let z = this.z0 + 40; z < this.z0 + (this.nz - 1) * COARSE - 40; z += step)
      for (let x = this.x0 + 40; x < this.x0 + (this.nx - 1) * COARSE - 40; x += step) {
        const a = r(),
          b = r(),
          c = r(),
          d = r(),
          f = r(),
          px = x + a * step,
          pz = z + b * step;
        const dist = this.coarseAt(this.far, px, pz);
        if (dist > 900 || this.tileAt(px, pz) || c > R.trees(px, pz, 99) * lerp(1.5, 0.75, smooth(80, 700, dist))) continue;
        const y = this.coarseAt(this.coarse, px, pz);
        if (R.sea !== undefined && y < R.sea + 2) continue;
        add({ x: px, y: y - 0.3, z: pz, h: 0.65 + d * 0.8, r: 0.3, kind: f, solid: false });
      }
    void T;
  }
  forTrees(x: number, z: number, f: (t: Tree) => void) {
    const i = Math.floor(x / 16),
      j = Math.floor(z / 16);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const l = this.treeCells.get(this.key(i + a, j + b));
        if (l) for (const t of l) f(t);
      }
  }
  /** What the tyres are on at this place. */
  surface(edge: number, i: number) {
    return edge < 0.25 ? SURFACES[SURFACE_IDS[this.track.surf[i]]] : SURFACES[this.region.off];
  }
}
