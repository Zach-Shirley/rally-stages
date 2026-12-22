// Measures how long each part of the picture takes. WEAK=1 uses the built-in graphics chip. Usage: node tools/perf.ts [stage] [parts]
import { chromium } from 'playwright';
import { preview } from 'vite';
const [stage = 'charcoal', parts] = process.argv.slice(2),
  srv = await preview({ preview: { port: 5338, strictPort: true }, logLevel: 'silent' }),
  b = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--mute-audio',
      '--use-angle=d3d11',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      ...(process.env.WEAK ? [] : ['--force_high_performance_gpu']),
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
    ],
  });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 810 } });
  await p.goto('http://localhost:5338/');
  const wait = (s: string) => p.waitForFunction((s) => (window as any).__rs?.info.state === s, s, { timeout: 90000 });
  await wait('menu');
  await p.evaluate((s) => {
    const g = (window as any).__rs;
    g.pick = s;
    g.act('drive');
  }, stage);
  await p.waitForTimeout(200);
  await wait('drive');
  await p.evaluate(() => {
    const g = (window as any).__rs;
    g.auto('club');
    g.skip(14);
    g.loop = () => {};
  });
  await p.waitForTimeout(300);
  console.log(
    await p.evaluate(() => {
      const g = (window as any).__rs.view.renderer.getContext(),
        e = g.getExtension('WEBGL_debug_renderer_info');
      return g.getParameter(e.UNMASKED_RENDERER_WEBGL);
    }),
  );
  const time = () =>
    p.evaluate(() => {
      const r = (window as any).__rs,
        v = r.view,
        g = v.renderer.getContext(),
        px = new Uint8Array(4),
        one = () => {
          v.frame(r.run.car, 0, 0.001);
          g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
        };
      for (let i = 0; i < 3; i++) one();
      const t = performance.now();
      for (let i = 0; i < 12; i++) one();
      return `${((performance.now() - t) / 12).toFixed(1)} ms  ${v.stats.calls} calls ${(v.stats.tris / 1e6).toFixed(2)}M`;
    });
  for (const q of ['high', 'medium', 'low']) {
    await p.evaluate((q) => {
      (window as any).__rs.view.setQuality((window as any).__rsx.QUALITY[q]);
    }, q);
    await time();
    console.log(q.padEnd(16), await time());
  }
  if (parts)
    for (const [n, on, off] of [
      ['no shadows', 'sun.castShadow=false', 'sun.castShadow=true'],
      ['no trees', 'trees.group.visible=false', 'trees.group.visible=true'],
      ['no ground', 'ground.group.visible=false', 'ground.group.visible=true'],
      ['no props', 'props.group.visible=false', 'props.group.visible=true'],
      ['no sky', 'dome.visible=false', 'dome.visible=true'],
      ['no dust', 'fx.group.visible=false', 'fx.group.visible=true'],
      ['no car', 'car.group.visible=false', 'car.group.visible=true'],
      ['half size', 'renderer.setPixelRatio(0.4)', 'renderer.setPixelRatio(0.8)'],
    ]) {
      await p.evaluate('__rs.view.' + on);
      await time();
      console.log(n.padEnd(16), await time());
      await p.evaluate('__rs.view.' + off);
    }
} finally {
  await b.close();
  await srv.close();
}
process.exit(0);
