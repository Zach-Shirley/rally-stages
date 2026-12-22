// Real play: the computer driver drives stages live while the frame rate actually reached is recorded.
// Usage: node tools/pace.ts [url]; env SITE=folder of another build, SIZE=1920x1080, GPU=fast, Q=auto|low|medium|high, SECS=7, ONLY=charcoal,skarn, AT=30,90
import { chromium } from 'playwright';
import { preview } from 'vite';
type Any = any;
const [W, H] = (process.env.SIZE ?? '1920x1080').split('x').map(Number),
  secs = +(process.env.SECS ?? 7),
  ids = (process.env.ONLY ?? 'charcoal,hollow,skarn,glass,corniche,walls,ochre,canyon,moss,cairn').split(','),
  spots = (process.env.AT ?? '10,70').split(',').map(Number),
  srv = process.argv[2]
    ? null
    : await preview({
        preview: { port: 5348, strictPort: true },
        build: { outDir: process.env.SITE ?? 'dist' },
        logLevel: 'silent',
      }),
  b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'].concat(
      process.env.GPU === 'fast' ? ['--force_high_performance_gpu'] : [],
    ),
  });
try {
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', (e) => console.log('PAGE', e.message));
  if (process.env.Q)
    await p.addInitScript(
      (q) => localStorage.setItem('rally-stages:save', JSON.stringify({ v: 1, runs: 5, settings: { quality: q } })),
      process.env.Q,
    );
  const t0 = Date.now(),
    state = (s: string) => p.waitForFunction((q) => (window as Any).__rs?.info.state === q, s, { timeout: 60000 });
  await p.goto(process.argv[2] ?? 'http://localhost:5348/');
  await state('menu');
  console.log(
    `ready in ${((Date.now() - t0) / 1000).toFixed(1)} s on`,
    await p.evaluate(() => {
      const g = (window as Any).__rs.view.renderer.getContext();
      return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    }),
  );
  await p.waitForTimeout(3000);
  let low = 0;
  for (const id of ids) {
    await p.evaluate((s) => {
      const g = (window as Any).__rs;
      g.pick = s;
      g.act('drive');
    }, id);
    await p.waitForTimeout(100);
    await state('drive');
    let was = 0;
    for (const at of spots) {
      await p.evaluate((s) => {
        const w = window as Any,
          g = w.__rs,
          r = g.view.renderer;
        g.auto('club');
        g.skip(s);
        if (!w.__f) {
          w.__f = [];
          let l = performance.now(),
            n = -1;
          const go = () => {
            requestAnimationFrame(go);
            const k = r.info.render.frame;
            if (k === n) return;
            n = k;
            const t = performance.now();
            w.__f.push(t - l);
            l = t;
          };
          go();
        }
      }, at - was);
      was = at;
      await p.waitForTimeout(2500);
      await p.evaluate(() => ((window as Any).__f.length = 0));
      await p.waitForTimeout(secs * 1000);
      const q = await p.evaluate(() => {
        const w = window as Any,
          a: number[] = w.__f.slice().sort((x: number, y: number) => x - y),
          g = w.__rs.view.renderer.getContext();
        return {
          fps: 1000 / (a.reduce((x, c) => x + c, 0) / a.length),
          slow: 1000 / a[(a.length * 0.95) | 0],
          worst: a.at(-1)!,
          size: g.drawingBufferWidth + 'x' + g.drawingBufferHeight,
          state: `${w.__rs.info.state} ${w.__rs.info.quality} ${w.__rs.view.stats.calls} calls ${(w.__rs.view.stats.tris / 1e6).toFixed(2)}M`,
        };
      });
      was += secs + 2.5;
      if (q.fps < 40) low++;
      console.log(
        `${id.padEnd(9)} ${String(at).padStart(3)} s  ${q.fps.toFixed(0)} fps  slowest 1 in 20: ${q.slow.toFixed(0)} fps  worst frame ${q.worst.toFixed(0)} ms  ${q.size}  ${q.state}`,
      );
    }
    await p.evaluate(() => {
      const g = (window as Any).__rs;
      g.pause();
      g.act('quit');
    });
    await state('menu');
  }
  console.log(low ? `${low} under 40` : 'every view at 40 or more');
} catch (e) {
  console.log(String(e).slice(0, 600));
} finally {
  await b.close();
  await srv?.close();
}
process.exit(0);
