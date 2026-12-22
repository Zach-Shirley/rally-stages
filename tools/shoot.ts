// Takes pictures of the built game. Usage: node tools/shoot.ts name=stage:car:seconds[:cam[:yaw,pitch,dist,fov]] ... or name=do:action,action,...
// WEAK=1 uses the built-in graphics chip. SIZE=812x375, TOUCH=1 and QUALITY=low change the page.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';
const srv = process.env.URL ? null : await preview({ preview: { port: 5338, strictPort: true }, logLevel: 'silent' });
mkdirSync('shots', { recursive: true });
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--mute-audio',
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(process.env.WEAK ? [] : ['--force_high_performance_gpu']),
  ],
});
try {
  const [W, H] = (process.env.SIZE ?? '1440x810').split('x').map(Number),
    p = await b.newPage({ viewport: { width: W, height: H }, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH }),
    seen = new Set<string>();
  p.on('console', (m) => {
    const q = m.text().slice(0, 60);
    if (!seen.has(q) && ['error', 'warning'].includes(m.type())) {
      seen.add(q);
      console.log(m.type(), m.text().slice(0, 1200));
    }
  });
  p.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 600)));
  const wait = (s: string) => p.waitForFunction((s) => (window as any).__rs?.info.state === s, s, { timeout: 60000 });
  await p.addInitScript((q) => {
    if (!localStorage.getItem('rally-stages:save'))
      localStorage.setItem('rally-stages:save', JSON.stringify({ v: 1, settings: { quality: q } }));
  }, process.env.QUALITY ?? 'high');
  await p.goto(process.env.URL ?? 'http://localhost:5338/');
  await wait('menu');
  for (const a of process.argv.slice(2)) {
    const [name, spec] = a.split('='),
      [stage, car, sec, cam, free] = spec.split(':');
    if (stage === 'do')
      for (const act of spec.slice(3).split(',').filter(Boolean)) {
        if (act.startsWith('skip'))
          await p.evaluate((s) => {
            const g = (window as any).__rs;
            g.auto('club');
            g.skip(+s);
          }, act.slice(4));
        else await p.evaluate((x) => (window as any).__rs.act(x.replaceAll('/', ':')), act);
        await p.waitForTimeout(400);
        await p.waitForFunction(() => (window as any).__rs.info.state !== 'loading', undefined, { timeout: 60000 });
      }
    else {
      await p.evaluate(
        ([stage, car]) => {
          const g = (window as any).__rs;
          if (g.state === 'drive') g.act('pause');
          g.save.data.best = Object.fromEntries(
            'abcdefghij'.split('').map((k) => [k, { pip: { medal: 3, time: 1, splits: [] } }]),
          );
          g.save.data.car = car;
          g.pick = stage;
          g.act('drive');
        },
        [stage, car],
      );
      await p.waitForTimeout(300);
      await wait('drive');
      await p.evaluate(
        ([sec, cam, free]) => {
          const g = (window as any).__rs;
          g.auto('expert');
          g.skip(+sec!);
          if (cam && !cam.startsWith('hud')) {
            g.state = 'shot';
            document.querySelector<HTMLElement>('#ui')!.style.visibility = 'hidden';
            g.view.mode = cam;
          } else document.querySelector<HTMLElement>('#ui')!.style.visibility = '';
          g.view.cut();
          if (free) {
            const [yaw, pitch, dist, fov] = free.split(',').map(Number);
            g.view.photo = { yaw, pitch, dist, fov };
          }
        },
        [sec, cam, free],
      );
    }
    await p.waitForTimeout(Number(process.env.WAIT ?? 900));
    const fps = await p.evaluate(
        () =>
          new Promise<number>((r) => {
            let n = 0;
            const t = performance.now(),
              f = () => {
                n++;
                performance.now() - t < 700 ? requestAnimationFrame(f) : r(n / 0.7);
              };
            f();
          }),
      ),
      inf = await p.evaluate(() => ({ ...(window as any).__rs.view.stats, ...(window as any).__rs.info }));
    await p.screenshot({ path: `shots/${name}.png` });
    console.log(name, inf.state, inf.screen, Math.round(fps), 'fps', inf.calls, 'calls', (inf.tris / 1e6).toFixed(2) + 'M');
  }
} finally {
  await b.close();
  await srv?.close();
}
process.exit(0);
