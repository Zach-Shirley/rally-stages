// Time the graphics chip itself spends on our picture, at fixed points and fixed size
// Usage: node tools/gpu.ts; env SITE=folder of another build, ID=stage, AT=3,8,12,16, N=picture name, V=[["name","code to change v","code to undo"]]
import { chromium } from 'playwright';
import { preview } from 'vite';
const srv = await preview({
    preview: { port: 5349, strictPort: true },
    build: { outDir: process.env.SITE ?? 'dist' },
    logLevel: 'silent',
  }),
  b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--mute-audio',
      '--use-angle=d3d11',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
      '--enable-webgl-developer-extensions',
      '--enable-privileged-webgl-extension',
    ],
  }),
  p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.addInitScript(() =>
  localStorage.setItem('rally-stages:save', JSON.stringify({ v: 1, runs: 5, settings: { quality: 'high' } })),
);
await p.goto('http://localhost:5349/');
const st = (s: string) => p.waitForFunction((q) => (window as any).__rs?.info.state === q, s, { timeout: 90000 });
await st('menu');
await p.evaluate((id) => {
  const g = (window as any).__rs;
  g.pick = id;
  g.act('drive');
}, process.env.ID ?? 'charcoal');
await p.waitForTimeout(100);
await st('drive');
const V: [string, string, string][] = JSON.parse(process.env.V ?? '[]');
let was = 0;
for (const at of (process.env.AT ?? '3,8,12,16').split(',').map(Number)) {
  await p.evaluate((at) => {
    const g = (window as any).__rs;
    g.auto('club');
    g.skip(at);
    g.keep ??= g.loop;
    g.loop = () => {};
    const v = g.view;
    v.small = true;
    v.setQuality(v.quality, true);
    v.px = 1152 * 648;
    v.resize();
  }, at - was);
  was = at;
  await p.waitForTimeout(300);
  const out = await p.evaluate(async (V) => {
    const r = (window as any).__rs,
      v = r.view,
      g = v.renderer.getContext() as WebGL2RenderingContext,
      X = g.getExtension('EXT_disjoint_timer_query_webgl2') as any;
    if (!X) return 'no timer';
    const all: [string, string, string][] = [['base', '', ''], ...V],
      R: number[][] = all.map(() => []),
      info: string[] = [];
    for (let i = 0; i < 60; i++) v.ground.update(v.camera.position);
    const one = async () => {
      const q = g.createQuery()!;
      g.beginQuery(X.TIME_ELAPSED_EXT, q);
      v.frame(r.run.car, 0, 0.001);
      g.endQuery(X.TIME_ELAPSED_EXT);
      g.flush();
      for (let i = 0; i < 200; i++) {
        await new Promise((f) => setTimeout(f, 2));
        if (g.getQueryParameter(q, g.QUERY_RESULT_AVAILABLE)) break;
      }
      const n = g.getQueryParameter(q, g.QUERY_RESULT) / 1e6;
      g.deleteQuery(q);
      return g.getParameter(X.GPU_DISJOINT_EXT) ? NaN : n;
    };
    for (let round = 0; round < 5; round++)
      for (let i = 0; i < all.length; i++) {
        new Function('v', all[i][1])(v);
        v.trees.last.set(1e9, 0, 0);
        v.grass.last.set(1e9, 0, 0);
        await one();
        await one();
        info[i] = v.stats.calls + ' ' + (v.stats.tris / 1e6).toFixed(2) + 'M';
        for (let k = 0; k < 5; k++) {
          const n = await one();
          if (n === n) R[i].push(n);
        }
        new Function('v', all[i][2])(v);
      }
    return all
      .map((a, i) => {
        const L = R[i].sort((x, y) => x - y);
        return (
          a[0].padEnd(12) + ' median ' + L[L.length >> 1]?.toFixed(1) + ' low ' + L[L.length >> 3]?.toFixed(1) + '  ' + info[i]
        );
      })
      .join('\n');
  }, V);
  console.log('at', at, '\n' + out);
  await p.evaluate(() => {
    const g = (window as any).__rs;
    g.view.frame(g.run.car, 0, 0.001);
  });
  if (process.env.N) await p.screenshot({ path: `shots/gpu-${process.env.N}-${at}.png` });
}
await b.close();
await srv.close();
process.exit(0);
