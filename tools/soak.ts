// Repeats the things a long session does and measures whether anything keeps growing. Needs `npm run build` first. URL=... tests a live site.
// Usage: node tools/soak.ts [loads] [restarts] [replays] [photos] [garage] [quality] [drive]     ROUNDS=6 sets how many measured rounds.
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { preview } from 'vite';

const live = process.env.URL,
  srv = live ? null : await preview({ preview: { port: 5338, strictPort: true }, logLevel: 'silent' }),
  rounds = +(process.env.ROUNDS ?? 6);
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const c = await b.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true }),
  p = await c.newPage(),
  cdp = await c.newCDPSession(p),
  root = await b.newBrowserCDPSession();
let bad = 0;
p.on('crash', () => {
  bad++;
  console.log('THE TAB CRASHED');
});
p.on('pageerror', (e) => {
  bad++;
  console.log('error', e.message);
});
p.on('download', (d) => void d.delete().catch(() => {}));
// Counts every graphics object and roughly how many bytes it holds
await p.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype as any,
    G = ((window as any).__gl = { n: {} as Record<string, number>, bytes: 0 }),
    size = new WeakMap<object, number>(),
    bound: Record<number, any> = {};
  const set = (o: any, v: number) => {
    if (!o) return;
    G.bytes += v - (size.get(o) ?? 0);
    size.set(o, v);
  };
  const wrap = (k: string, f: (self: any, a: any[], out: any) => void) => {
    const old = P[k];
    P[k] = function (...a: any[]) {
      const out = old.apply(this, a);
      f(this, a, out);
      return out;
    };
  };
  for (const k of ['Buffer', 'Texture', 'Renderbuffer', 'Framebuffer', 'Program', 'Shader', 'VertexArray']) {
    wrap('create' + k, () => (G.n[k] = (G.n[k] ?? 0) + 1));
    wrap('delete' + k, (_, [o]) => {
      if (!o) return;
      G.n[k]--;
      set(o, 0);
    });
  }
  for (const k of ['bindBuffer', 'bindTexture', 'bindRenderbuffer']) wrap(k, (_, [t, o]) => (bound[t] = o));
  wrap('bufferData', (_, [t, d]) => set(bound[t], typeof d === 'number' ? d : (d?.byteLength ?? 0)));
  wrap('texStorage2D', (_, [t, l, f, w, h]) => set(bound[t], w * h * 4 * (l > 1 ? 1.33 : 1)));
  wrap('texImage2D', (_, a) => {
    if (a.length > 6 && a[1] === 0) set(bound[a[0]], a[3] * a[4] * 4);
  });
  wrap('renderbufferStorageMultisample', (_, [t, s, , w, h]) => set(bound[t], w * h * 4 * s));
});
await p.goto(live ?? 'http://localhost:5338/');
const state = (s: string) => p.waitForFunction((q) => (window as any).__rs?.info.state === q, s, { timeout: 60000 }),
  ev = (f: string) => p.evaluate(`{ const g = window.__rs; ${f} }`),
  act = (a: string) => ev(`g.act('${a}')`),
  rest = (ms: number) => p.waitForTimeout(ms);
await state('menu');
await p.keyboard.press('ArrowDown'); // lets the sound start
interface Shot {
  [k: string]: number;
}
async function measure(): Promise<Shot> {
  await rest(700);
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  await rest(300);
  await cdp.send('Performance.enable');
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((q) => [q.name, q.value])),
    g = (await p.evaluate(() => {
      const G = (window as any).__gl,
        i = (window as any).__rs.view.renderer.info;
      return {
        ...G.n,
        glMB: G.bytes / 1e6,
        geo: i.memory.geometries,
        tex: i.memory.textures,
        scene: (window as any).__rs.view.scene.children.length,
      };
    })) as Shot,
    ids = (await root.send('SystemInfo.getProcessInfo')).processInfo.filter((q) => q.type === 'renderer' || q.type === 'GPU'),
    mem: Shot = {};
  if (process.platform === 'win32')
    for (const q of ids) {
      const v = +execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `(Get-Process -Id ${q.id}).PrivateMemorySize64`,
      ]).toString();
      mem[q.type === 'GPU' ? 'gpuMB' : 'tabMB'] = Math.max(mem[q.type === 'GPU' ? 'gpuMB' : 'tabMB'] ?? 0, v / 1e6);
    }
  return { heapMB: m.JSHeapUsedSize / 1e6, nodes: m.Nodes, listeners: m.JSEventListeners, audio: m.AudioHandlers, ...g, ...mem };
}
const STAGES = 'charcoal hollow skarn glass corniche walls ochre canyon moss cairn'.split(' ');
const drive = async (id: string) => {
  await ev(`g.pick = '${id}'; g.act('drive')`);
  await rest(60);
  await state('drive');
};
const T: Record<
  string,
  { each: number; before?: () => Promise<void>; once: (i: number) => Promise<void>; after?: () => Promise<void> }
> = {
  loads: {
    each: 10,
    async once(i) {
      await drive(STAGES[i % 10]);
      await ev(`g.auto('club'); g.skip(6)`);
      await rest(250);
      await ev(`g.pause(); g.act('quit')`);
      await state('menu');
    },
  },
  restarts: {
    each: 20,
    async before() {
      await drive('corniche');
      await ev(`g.auto('club'); g.skip(400)`);
      await state('result');
      await act('retry');
    },
    async once() {
      await ev(`g.auto('club'); g.skip(9)`);
      await rest(120);
      await p.keyboard.press('Backspace');
      await ev(`g.begin()`);
    },
    after: async () => void (await ev(`g.pause(); g.act('quit')`)),
  },
  replays: {
    each: 12,
    async before() {
      await drive('skarn');
      await ev(`g.auto('club'); g.skip(400)`);
      await state('result');
    },
    async once(i) {
      await act('replay');
      for (let q = 0; q < 4; q++) {
        await ev(`g.replayAt = ${(i * 13 + q * 31) % 150}; g.view.cut()`);
        await rest(120);
        await act('cam');
      }
      await act('endreplay');
      await rest(60);
    },
    after: async () => void (await act('stages')),
  },
  photos: {
    each: 12,
    async before() {
      await drive('moss');
      await ev(`g.auto('club'); g.skip(30)`);
    },
    async once(i) {
      await ev(`g.photo()`);
      await rest(100);
      if (i % 3 === 0) await act('savephoto');
      await rest(150);
      await act('endphoto');
      await act('resume');
      await ev(`g.auto('club'); g.skip(0.4)`);
      await rest(60);
    },
    after: async () => void (await ev(`g.pause(); g.act('quit')`)),
  },
  garage: {
    each: 20,
    before: async () => void (await act('garage')),
    async once(i) {
      await act('car:' + ['pip', 'harrow', 'kestrel', 'marlin', 'bruin'][i % 5]);
      await act('paint:' + (i % 3));
      await rest(60);
    },
    after: async () => void (await act('home')),
  },
  quality: {
    each: 9,
    async once(i) {
      await act('set:quality:' + ['low', 'medium', 'high'][i % 3]);
      await rest(150);
    },
    after: async () => void (await act('home')),
  },
  drive: {
    // Real time with sound, dust, marks and the co-driver, about a minute a round
    each: 1,
    before: () => drive('charcoal'),
    async once() {
      await ev(`g.auto('club')`);
      for (let i = 0; i < 60; i++) {
        await rest(1000);
        if (await p.evaluate(() => (window as any).__rs.info.state === 'result')) await ev(`g.act('retry'); g.auto('club')`);
      }
    },
    after: async () => void (await ev(`g.info.state === 'drive' && g.pause(); g.act('quit')`)),
  },
};
const parts = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T);
for (const n of parts) {
  const t = T[n],
    log: Shot[] = [];
  await t.before?.();
  for (let r = 0; r <= rounds; r++) {
    for (let i = 0; i < t.each; i++) await t.once(r * t.each + i);
    log.push(await measure());
  }
  await t.after?.();
  await state('menu');
  console.log(`\n${n}: ${rounds} rounds of ${t.each} after one to warm up`);
  for (const k of Object.keys(log[0])) {
    const v = log.map((q) => q[k] ?? 0),
      d = v.slice(1).map((x, i) => x - v[i]),
      up = d.filter((x) => x > Math.max(0.2, v[0] * 0.002)).length;
    console.log(
      `  ${k.padEnd(12)} ${v.map((x) => x.toFixed(k.endsWith('MB') ? 1 : 0).padStart(7)).join('')}${up >= rounds - 1 ? '   <- grows' : ''}`,
    );
  }
}
await b.close();
await srv?.close();
process.exit(bad ? 1 : 0);
