export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrap = (a: number) => {
  a %= Math.PI * 2;
  return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a;
};
/** Moves `v` toward `to` by at most `step`. */
export const toward = (v: number, to: number, step: number) => (Math.abs(to - v) <= step ? to : v + Math.sign(to - v) * step);

/** Small repeatable random generator, so every visit to a stage is identical. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 8) & 255;
};
const GX = Float64Array.from({ length: 256 }, (_, i) => Math.cos((i / 256) * Math.PI * 2)),
  GZ = Float64Array.from({ length: 256 }, (_, i) => Math.sin((i / 256) * Math.PI * 2));
/** Smooth noise from -1 to 1. */
export function noise(x: number, y: number, seed = 0) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j,
    a = u * u * u * (u * (u * 6 - 15) + 10),
    b = v * v * v * (v * (v * 6 - 15) + 10);
  const p = hash(i, j, seed),
    q = hash(i + 1, j, seed),
    r = hash(i, j + 1, seed),
    s = hash(i + 1, j + 1, seed),
    u1 = u - 1,
    v1 = v - 1,
    n0 = GX[p] * u + GZ[p] * v,
    n1 = GX[q] * u1 + GZ[q] * v,
    n2 = GX[r] * u + GZ[r] * v1,
    n3 = GX[s] * u1 + GZ[s] * v1;
  const x0 = n0 + (n1 - n0) * a,
    x1 = n2 + (n3 - n2) * a;
  return (x0 + (x1 - x0) * b) * 1.5;
}
export function fbm(x: number, y: number, octaves: number, seed = 0) {
  let s = 0,
    a = 0.5,
    f = 1;
  for (let i = 0; i < octaves; i++) {
    s += a * noise(x * f, y * f, seed + i * 17);
    a *= 0.5;
    f *= 2.03;
  }
  return s;
}
export function ridged(x: number, y: number, octaves: number, seed = 0) {
  let s = 0,
    a = 0.5,
    f = 1,
    w = 1;
  for (let i = 0; i < octaves; i++) {
    const n = (1 - Math.abs(noise(x * f, y * f, seed + i * 31))) ** 2 * w;
    s += a * n;
    w = clamp(n * 1.6, 0, 1);
    a *= 0.5;
    f *= 2.05;
  }
  return s;
}
