// Takes pictures of the built game. Usage: node tools/shoot.ts name=stage:car:seconds[:cam[:yaw,pitch,dist,fov]] ...
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';
const srv = await preview({ preview: { port: 5338, strictPort: true }, logLevel: 'silent' }); mkdirSync('shots', { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.WEAK ? [] : ['--force_high_performance_gpu'])] });
try {
  const [W, H] = (process.env.SIZE ?? '1440x810').split('x').map(Number), p = await b.newPage({ viewport: { width: W, height: H } }), seen = new Set<string>();
  p.on('console', (m) => { const q = m.text().slice(0, 60); if (!seen.has(q) && ['error', 'warning'].includes(m.type())) { seen.add(q); console.log(m.type(), m.text().slice(0, 1200)); } }); p.on('pageerror', (e) => console.log('PAGE', e.message));
  await p.goto('http://localhost:5338/'); await p.waitForFunction(() => (window as any).__rs?.ready, undefined, { timeout: 60000 });
  for (const a of process.argv.slice(2)) {
    const [name, spec] = a.split('='), [stage, car, sec, cam, free] = spec.split(':');
    const load = await p.evaluate(([stage, car, sec, cam, free]) => { const r = (window as any).__rs, t = performance.now(); (window as any).hold = true; r.start(stage, car, +sec!); r.view.mode = cam || 'chase'; r.view.cut(); if (free) { const [yaw, pitch, dist, fov] = free.split(',').map(Number); Object.assign(r.view.photo, { yaw, pitch, dist, fov }); } return performance.now() - t; }, [stage, car, sec, cam, free]);
    await p.waitForTimeout(1500);
    const fps = await p.evaluate(() => new Promise<number>((r) => { let n = 0; const t = performance.now(), f = () => { n++; performance.now() - t < 700 ? requestAnimationFrame(f) : r(n / 0.7); }; f(); })), inf = await p.evaluate(() => (window as any).__rs.view.stats);
    await p.screenshot({ path: `shots/${name}.png` }); console.log(name, Math.round(fps), 'fps', inf.calls, 'calls', (inf.tris / 1e6).toFixed(2) + 'M', Math.round(load) + 'ms load');
  }
} finally { await b.close(); await srv.close(); }
process.exit(0);
