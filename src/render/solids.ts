// Rough boxes around the scenery, so the photo camera can tell what is in its way.
interface Box {
  x: number;
  z: number;
  c: number;
  s: number;
  /** Half the width and half the length. */ hx: number;
  hz: number;
  low: number;
  high: number;
}
const G = 12;
export class Solids {
  private cells = new Map<number, Box[]>();
  /** `h` turns the box the same way as a road heading. */
  add(x: number, z: number, h: number, hx: number, hz: number, low: number, high: number) {
    const b = { x, z, c: Math.cos(h), s: Math.sin(h), hx, hz, low, high },
      r = Math.hypot(hx, hz) + 0.5;
    for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++)
      for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++) {
        const k = (i + 4096) * 8192 + j + 4096,
          l = this.cells.get(k);
        if (l) l.push(b);
        else this.cells.set(k, [b]);
      }
  }
  hit(x: number, y: number, z: number, pad: number) {
    const l = this.cells.get((Math.floor(x / G) + 4096) * 8192 + Math.floor(z / G) + 4096);
    if (!l) return false;
    for (const b of l) {
      if (y > b.high + pad || y < b.low) continue;
      const dx = x - b.x,
        dz = z - b.z;
      if (Math.abs(dx * b.c + dz * b.s) < b.hx + pad && Math.abs(dz * b.c - dx * b.s) < b.hz + pad) return true;
    }
    return false;
  }
}
