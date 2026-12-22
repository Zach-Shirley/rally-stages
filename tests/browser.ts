// Plays the built game in one muted, hidden Chrome. Needs `npm run build` first. URL=... tests a live site instead.
// Usage: node tests/browser.ts [keys] [menus] [season] [pad] [touch] [champion]
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { preview } from 'vite';
const live = process.env.URL,
  srv = live ? null : await preview({ preview: { port: 5339, strictPort: true }, logLevel: 'silent' }),
  url = live ?? 'http://localhost:5339/';
mkdirSync('shots', { recursive: true });
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
const until = (p: Page, s: string, ms = 30000) =>
    p.waitForFunction((q) => (window as any).__rs?.info.state === q, s, { timeout: ms }),
  ev = <R>(p: Page, f: (g: any) => R) => p.evaluate(`(${f})(window.__rs)`) as Promise<R>,
  act = (p: Page, a: string) => p.locator(`[data-do="${a}"]`).first().click(),
  snap = (p: Page, n: string) => p.screenshot({ path: `shots/t-${n}.png` });
async function open(o: Parameters<typeof b.newContext>[0] = {}, save?: object) {
  const c = await b.newContext({ viewport: { width: 1280, height: 720 }, ...o }),
    p = await c.newPage(),
    errs: string[] = [];
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text().slice(0, 300));
  });
  p.on('pageerror', (e) => errs.push(e.stack?.slice(0, 400) ?? e.message));
  p.on('request', (r) => {
    if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) errs.push('outside request: ' + r.url());
  });
  if (save)
    await p.addInitScript(
      (s) => {
        if (!localStorage.getItem('rally-stages:save')) localStorage.setItem('rally-stages:save', s);
      },
      JSON.stringify({ v: 1, ...save }),
    );
  await p.goto(url);
  await until(p, 'menu', 60000);
  return { c, p, errs };
}
const all = {
  best: Object.fromEntries(
    'charcoal hollow skarn glass corniche walls ochre canyon moss cairn'
      .split(' ')
      .map((k) => [k, { pip: { time: 400, medal: 2, splits: [130, 260] } }]),
  ),
  runs: 5,
};
const T: Record<string, () => Promise<string>> = {
  /** A whole stage from a fresh save, driven only with key presses, by watching the car the way the computer driver does. */
  async keys() {
    const { c, p, errs } = await open();
    await p.waitForTimeout(300);
    await p.keyboard.press('Enter');
    await until(p, 'drive');
    await ev(p, (g) => {
      g.auto('keys');
      g.watch = g.robot;
      g.robot = null;
    });
    const held = new Set<string>(),
      t0 = Date.now();
    let shot = false,
      pressed = -9;
    const off: string[] = [];
    while ((await ev(p, (g) => g.info.state)) === 'drive' && Date.now() - t0 < 260000) {
      const w = await ev(p, (g) => {
        const i = g.watch.drive(g.run.car, 0.03);
        return { ...i, phase: g.run.phase, t: g.run.time, s: g.run.car.s, lat: g.run.car.lat };
      });
      for (const [k, on] of [
        ['ArrowLeft', w.steer < -0.3],
        ['ArrowRight', w.steer > 0.3],
        ['w', w.throttle > 0.4 && w.phase !== 'countdown'],
        ['s', w.brake > 0.3],
        [' ', w.hand > 0.5],
      ] as [string, boolean][])
        if (on !== held.has(k)) {
          await (on ? p.keyboard.down(k) : p.keyboard.up(k));
          if (on) held.add(k);
          else held.delete(k);
        }
      if (w.recover && w.t > pressed + 2) {
        pressed = w.t;
        await p.keyboard.press('r');
        off.push(`${w.s.toFixed(0)} m, ${w.lat.toFixed(0)} m to the side`);
      }
      if (!shot && w.t > 60) {
        shot = true;
        await snap(p, 'keys');
      }
      await p.waitForTimeout(16);
    }
    await until(p, 'result');
    const r = await ev(p, (g) => ({ t: g.outcome.time, m: g.outcome.medal, rec: g.run.recoveries, q: g.info.quality }));
    await p.waitForTimeout(600);
    await snap(p, 'result');
    await p.reload();
    await until(p, 'menu', 60000);
    const s = await p.evaluate(() => JSON.parse(localStorage.getItem('rally-stages:save')!));
    assert.equal(s.best.charcoal.pip.medal, r.m);
    await act(p, 'stages');
    await act(p, 'drive');
    await until(p, 'drive');
    assert.ok(await ev(p, (g) => !!g.ghost));
    assert.deepEqual(errs, []);
    await c.close();
    return `Charcoal Burn in ${r.t.toFixed(1)} s with ${r.rec} recoveries${off.length ? ` (${off.join('; ')})` : ''}, medal ${r.m}, kept after a reload, and its ghost is there to chase (${r.q} graphics)`;
  },
  async menus() {
    const { c, p, errs } = await open({}, all),
      notes: string[] = [];
    await act(p, 'stages');
    await act(p, 'pick:corniche');
    await snap(p, 'stages');
    await act(p, 'drive');
    await until(p, 'drive');
    await ev(p, (g) => {
      g.auto('club');
      g.skip(25);
      g.robot = null;
    });
    await p.keyboard.press('Escape');
    await until(p, 'paused');
    await snap(p, 'pause');
    const t1 = await ev(p, (g) => g.run.time);
    await p.waitForTimeout(400);
    assert.equal(await ev(p, (g) => g.run.time), t1);
    await act(p, 'settings:pause');
    await act(p, 'set:help:none');
    assert.equal(await ev(p, (g) => g.assists.abs), false);
    await act(p, 'set:help:full');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await until(p, 'drive');
    notes.push('pause and settings');
    await p.keyboard.press('r');
    assert.equal(await ev(p, (g) => g.run.penalty), 5);
    for (let i = 0; i < 3; i++) await p.keyboard.press('c');
    await p.keyboard.press('m');
    assert.equal(await ev(p, (g) => g.sound.muted), true);
    await p.keyboard.press('f');
    await until(p, 'photo');
    await p.mouse.move(600, 300);
    await p.mouse.down();
    await p.mouse.move(500, 280);
    await p.mouse.up();
    await p.mouse.wheel(0, -300);
    await p.waitForTimeout(300);
    await snap(p, 'photo');
    const d = p.waitForEvent('download');
    await act(p, 'savephoto');
    assert.match((await d).suggestedFilename(), /corniche\.png/);
    await act(p, 'endphoto');
    await until(p, 'paused');
    await p.waitForTimeout(100);
    await act(p, 'resume');
    await p.keyboard.press('Backspace');
    assert.ok((await ev(p, (g) => g.run.phase)) === 'countdown');
    notes.push('recover, views, mute, photo, restart');
    await ev(p, (g) => {
      g.auto('club');
      g.skip(240);
    });
    await until(p, 'result');
    await act(p, 'replay');
    await p.waitForTimeout(1200);
    assert.ok((await ev(p, (g) => g.replayAt)) > 0.5);
    await act(p, 'cam');
    await act(p, 'slow');
    await act(p, 'play');
    await snap(p, 'replay');
    await act(p, 'endreplay');
    await until(p, 'result');
    await act(p, 'stages');
    await until(p, 'menu');
    notes.push('finish and replay');
    await ev(p, (g) => {
      const w = g.view.renderer.getContext().getExtension('WEBGL_lose_context');
      g.lost = w;
      w.loseContext();
    });
    await p.waitForTimeout(400);
    await ev(p, (g) => g.lost.restoreContext());
    await p.waitForTimeout(900);
    await act(p, 'drive');
    await until(p, 'drive');
    await p.waitForTimeout(1500);
    await snap(p, 'context');
    assert.ok((await ev(p, (g) => g.view.stats.calls)) > 10);
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.equal(await ev(p, (g) => g.info.state), 'paused');
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(p, 'quit');
    await until(p, 'menu');
    notes.push('graphics loss, hidden tab');
    await act(p, 'home');
    await act(p, 'garage');
    await act(p, 'car:marlin');
    await act(p, 'paint:1');
    await p.waitForTimeout(400);
    await snap(p, 'garage');
    await act(p, 'choose');
    assert.equal(await ev(p, (g) => g.save.data.car), 'marlin');
    await act(p, 'settings');
    await act(p, 'wipe');
    await act(p, 'wipe');
    assert.equal(await ev(p, (g) => g.save.stars), 0);
    notes.push('garage, wipe');
    assert.deepEqual(
      errs.filter((e) => !/CONTEXT_LOST|context lost/i.test(e)),
      [],
    );
    await c.close();
    return notes.join('; ');
  },
  async season() {
    const { c, p, errs } = await open({}, all);
    await act(p, 'season');
    await act(p, 'level:relaxed');
    await act(p, 'newseason');
    for (let leg = 0; leg < 10; leg++) {
      if (leg === 2) await snap(p, 'hub');
      await act(p, 'driveseason');
      await until(p, 'drive');
      await ev(p, (g) => {
        g.auto('club');
        if (g.save.data.season.leg === 0) g.run.car.damage.engine = 0.5;
        g.skip(300);
      });
      await until(p, 'result');
      if (!leg) await snap(p, 'season-result');
      await act(p, 'continue');
      await until(p, 'menu');
      if (leg % 2 === 0) {
        if (leg === 0) {
          await p.reload();
          await until(p, 'menu', 60000);
          await act(p, 'season');
        }
        await act(p, 'mend:engine');
        if (!leg) await snap(p, 'service');
        await act(p, 'serviced');
      } else {
        if (leg === 1) await snap(p, 'rally');
        await act(p, leg === 9 ? 'finale' : 'hub');
      }
    }
    await snap(p, 'finale');
    const s = await ev(p, (g) => ({
      t: g.save.data.titles.relaxed,
      done: g.save.data.season.done,
      pts: g.save.data.season.points[0],
    }));
    assert.ok(s.done && s.t >= 1 && s.t <= 3);
    await act(p, 'season');
    assert.equal(await p.locator('[data-do=newseason]').count(), 1);
    assert.deepEqual(errs, []);
    await c.close();
    return `ten stages and five services, place ${s.t} with ${s.pts} points`;
  },
  /** Every button on every screen can be reached with the arrow keys or d-pad alone. */
  async reach() {
    const { c, p, errs } = await open({}, all),
      done: string[] = [],
      lost: string[] = [];
    const check = async (name: string) => {
      const r = await ev(p, (g) => {
        const all = [...document.querySelectorAll<HTMLElement>('#menu button, #menu input')].filter((b) => b.offsetParent),
          first = document.activeElement as HTMLElement,
          seen = new Set([first]),
          queue = [first];
        while (queue.length) {
          const b = queue.pop()!;
          for (const way of ['up', 'down', 'left', 'right']) {
            b.focus();
            g.move(way);
            const to = document.activeElement as HTMLElement;
            if (!seen.has(to)) {
              seen.add(to);
              queue.push(to);
            }
          }
        }
        first.focus();
        return { n: all.length, lost: all.filter((b) => !seen.has(b)).map((b) => b.dataset.do ?? b.tagName) };
      });
      done.push(`${name} ${r.n}`);
      if (r.lost.length) lost.push(`${name}: ${r.lost.join(', ')}`);
    };
    await check('home');
    for (const s of ['stages', 'garage', 'settings', 'season']) {
      await ev(p, `(g) => g.act('${s}')` as any);
      await check(s);
      await ev(p, (g) => g.act('home'));
    }
    await act(p, 'season');
    await act(p, 'newseason');
    await check('hub');
    await act(p, 'driveseason');
    await until(p, 'drive');
    await p.keyboard.press('Escape');
    await until(p, 'paused');
    await check('pause');
    await act(p, 'photo');
    await check('photo');
    await act(p, 'endphoto');
    await act(p, 'resume');
    await ev(p, (g) => {
      g.auto('club');
      Object.assign(g.run.car.damage, { engine: 0.5, steering: 0.4, suspension: 0.3, body: 0.6 });
      g.skip(400);
    });
    await until(p, 'result');
    await check('result');
    await act(p, 'replay');
    await check('replay');
    await act(p, 'endreplay');
    await act(p, 'continue');
    await until(p, 'menu');
    await check('service');
    assert.deepEqual(lost, []);
    assert.deepEqual(errs, []);
    await c.close();
    return done.join(', ') + ' buttons';
  },
  /** A whole championship with nothing but key presses, menus included: crashes and repairs, a retirement and two reloads. About 30 minutes, so it only runs when named. */
  async champion() {
    const { c, p, errs } = await open(),
      log: string[] = [];
    /** Walks the highlight to a button with the arrow keys, then presses Enter. */
    const choose = async (what: string) => {
      for (let i = 0; i < 40; i++) {
        const go = await p.evaluate((w) => {
          const to = document.querySelector<HTMLElement>(`#menu [data-do="${w}"]`),
            at = document.activeElement as HTMLElement;
          if (!to) return 'none';
          if (at === to) return '';
          const a = at.getBoundingClientRect(),
            b = to.getBoundingClientRect(),
            dx = b.x + b.width / 2 - a.x - a.width / 2,
            dy = b.y + b.height / 2 - a.y - a.height / 2,
            tall = Math.abs(dy) > (a.height + b.height) / 2 - 4;
          return tall ? (dy > 0 ? 'ArrowDown' : 'ArrowUp') : dx > 0 ? 'ArrowRight' : 'ArrowLeft';
        }, what);
        if (go === 'none') throw new Error('no button ' + what);
        if (!go) {
          await p.keyboard.press('Enter');
          return;
        }
        await p.keyboard.press(go);
        await p.waitForTimeout(60);
      }
      throw new Error('arrow keys cannot reach ' + what);
    };
    const held = new Set<string>(),
      hold = async (k: string, on: boolean) => {
        if (on === held.has(k)) return;
        await (on ? p.keyboard.down(k) : p.keyboard.up(k));
        if (on) held.add(k);
        else held.delete(k);
      },
      free = async () => {
        for (const k of [...held]) await hold(k, false);
      },
      season = () => p.evaluate(() => JSON.parse(localStorage.getItem('rally-stages:save')!).season);
    await choose('season');
    await choose('level:relaxed');
    await choose('newseason');
    for (let leg = 0; leg < 10; leg++) {
      await choose('driveseason');
      await until(p, 'drive', 60000);
      const name = await ev(p, (g) => g.info.stage),
        wear = await ev(p, (g) => ({ ...g.run.car.damage, dents: 0 }));
      await ev(p, (g) => {
        g.auto('keys');
        g.watch = g.robot;
        g.robot = null;
      });
      let pressed = -9,
        rams = 0,
        seen = 0,
        meant = 0,
        back = true; // on the road again since the last deliberate crash
      const slips: string[] = [];
      while ((await ev(p, (g) => g.info.state)) === 'drive') {
        const w = await ev(p, (g) => ({
          ...g.watch.drive(g.run.car, 0.03),
          phase: g.run.phase,
          t: g.run.time,
          v: Math.hypot(g.run.car.vx, g.run.car.vz),
          hurt: g.run.car.damage.engine,
          n: g.run.recoveries,
          s: g.run.car.s,
          lat: Math.abs(g.run.car.lat),
        }));
        // On two stages, drive at the scenery on purpose for a while so there is something to mend
        const ram = (leg === 0 || leg === 6) && w.t > 12 && w.t < 60 && w.hurt < 0.3;
        if (ram) rams++;
        if (w.n > seen) {
          if (ram || !back) meant += w.n - seen;
          else slips.push(`${w.s.toFixed(0)} m`);
          seen = w.n;
        }
        back = !ram && (back || w.lat < 3);
        await hold('ArrowLeft', !ram && w.steer < -0.3);
        await hold('ArrowRight', ram ? w.t % 6 > 4.6 : w.steer > 0.3);
        await hold('w', ram || (w.throttle > 0.4 && w.phase !== 'countdown'));
        await hold('s', !ram && w.brake > 0.3);
        if ((w.recover || (ram && w.v < 1)) && w.t > pressed + 2) {
          pressed = w.t;
          await p.keyboard.press('r');
        }
        if (leg === 3 && w.t > 25) {
          await free();
          await p.keyboard.press('Escape');
          await until(p, 'paused');
          await choose('retire');
          await snap(p, 'retire');
          await p.keyboard.press('Enter');
          await until(p, 'result');
          break;
        }
        if (leg === 5 && w.t > 20 && !log.some((l) => l.includes('reloaded'))) {
          // Close the page in the middle of a stage: the season must come back at the same stage
          await free();
          const was = await season();
          await p.reload();
          await until(p, 'menu', 60000);
          assert.deepEqual(await season(), was);
          log.push('reloaded in the middle of ' + name);
          await choose('season');
          await choose('driveseason');
          await until(p, 'drive', 60000);
          await ev(p, (g) => {
            g.auto('keys');
            g.watch = g.robot;
            g.robot = null;
          });
          pressed = -9;
        }
        await p.waitForTimeout(16);
      }
      await free();
      await until(p, 'result');
      const o = await ev(p, (g) => ({
        t: g.outcome.time,
        out: g.outcome.retired,
        place: g.outcome.rows.findIndex((r: any) => r.me) + 1,
        rec: g.run.recoveries,
        dmg: Object.entries(g.run.car.damage)
          .filter(([k]) => k !== 'dents')
          .map(([k, v]) => k + ' ' + Math.round((v as number) * 100))
          .join(', '),
      }));
      console.log(
        `  ${leg + 1} ${name}: ${o.out ? 'retired, given ' : ''}${o.t.toFixed(1)} s, place ${o.place}, ${o.rec} recoveries (${meant} after crashing on purpose${slips.length ? `, others at ${slips.join(', ')}` : ''}), started with engine ${Math.round(wear.engine * 100)}, ended with ${o.dmg}`,
      );
      if (leg === 3) await snap(p, 'retired');
      await p.waitForTimeout(400);
      await choose('continue');
      await until(p, 'menu');
      if (leg % 2 === 0) {
        if (leg === 0 || leg === 6) {
          await p.reload(); // at service, before anything is mended
          await until(p, 'menu', 60000);
          await choose('season');
        }
        const before = (await season()).wear;
        for (const k of ['engine', 'steering', 'suspension', 'body'])
          if (await p.locator(`[data-do="mend:${k}"]`).count()) await choose('mend:' + k);
        if (leg === 0) await snap(p, 'champion-service');
        await choose('serviced');
        const after = (await season()).wear;
        if (before.engine > 0.02) {
          assert.ok(after.engine < before.engine);
          log.push(`engine mended from ${Math.round(before.engine * 100)} to ${Math.round(after.engine * 100)}% worn`);
        }
      } else await choose(leg === 9 ? 'finale' : 'hub');
    }
    await snap(p, 'champion');
    const s = await season();
    assert.ok(s.done);
    assert.equal(s.history.length, 5);
    assert.deepEqual(errs, []);
    await c.close();
    return `ten stages by key presses, ${s.points[0]} points, places ${s.history.map((h: any) => h.order.indexOf(0) + 1).join(' ')}; ${log.join('; ')}`;
  },
  async pad() {
    const { c, p, errs } = await open({}, all);
    await p.evaluate(() => {
      const w = window as any;
      w.pad = {
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      };
      navigator.getGamepads = () => [w.pad];
    });
    const press = async (i: number) => {
      for (const on of [true, false]) {
        await p.evaluate(
          ([i, on]) => {
            (window as any).pad.buttons[i as number] = { pressed: on, value: on ? 1 : 0 };
          },
          [i, on],
        );
        await p.waitForTimeout(120);
      }
    };
    await press(13);
    await press(0);
    assert.equal(await ev(p, (g) => g.info.screen), 'stages');
    await press(0);
    await until(p, 'drive');
    await p.waitForTimeout(3600);
    await p.evaluate(() => {
      (window as any).pad.buttons[7] = { pressed: true, value: 1 };
      (window as any).pad.axes = [0.4, 0, 0, 0];
    });
    await p.waitForTimeout(1500);
    const i = await ev(p, (g) => ({ ...g.controls.state, v: Math.hypot(g.run.car.vx, g.run.car.vz) }));
    assert.ok(i.throttle === 1 && i.steer > 0.1 && i.v > 4, JSON.stringify(i));
    await press(3);
    await press(9);
    assert.equal(await ev(p, (g) => g.info.state), 'paused');
    await press(1);
    assert.equal(await ev(p, (g) => g.info.state), 'drive');
    assert.deepEqual(errs, []);
    await c.close();
    return 'menus, driving, view, pause and resume';
  },
  async touch() {
    const out: string[] = [];
    for (const [n, width, height] of [
      ['tall', 375, 812],
      ['wide', 812, 375],
    ] as const) {
      const { c, p, errs } = await open(
          { viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
          n === 'wide' ? all : undefined,
        ),
        over = (s: string) =>
          p.evaluate((s) => {
            const bad = [
              ...document.querySelectorAll<HTMLElement>('#menu button, #touch button, #corner button, .clock, .notes'),
            ].filter((e) => {
              const r = e.getBoundingClientRect();
              return r.width > 0 && !e.closest('.list') && (r.left < -1 || r.right > innerWidth + 1);
            });
            return bad.length ? s + ': ' + bad[0].outerHTML.slice(0, 80) : '';
          }, s);
      await snap(p, n + '-home');
      assert.equal(await over('home'), '');
      for (const s of ['stages', 'garage', 'settings', 'season']) {
        await p.locator(`[data-do="${s}"]`).first().tap();
        await p.waitForTimeout(200);
        assert.equal(await over(s), '');
        if (s !== 'settings') await snap(p, `${n}-${s}`);
        await p.locator('.back').tap();
      }
      await p.locator('[data-do="stages"]').tap();
      await p.locator('[data-do="drive"]').tap();
      await until(p, 'drive');
      await p.waitForTimeout(3700);
      const at = async (s: string) => {
          const r = (await p.locator(s).boundingBox())!;
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        },
        go = await at('[data-t=throttle]'),
        wh = await at('.wheel'),
        cdp = await c.newCDPSession(p);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { ...go, id: 1 },
          { ...wh, id: 2 },
        ],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { ...go, id: 1 },
          { x: wh.x + 50, y: wh.y, id: 2 },
        ],
      });
      await p.waitForTimeout(1500);
      const i = await ev(p, (g) => ({ ...g.controls.state, v: Math.hypot(g.run.car.vx, g.run.car.vz) }));
      assert.ok(i.throttle === 1 && i.steer > 0.3 && i.v > 4, JSON.stringify(i));
      assert.equal(await over('drive'), '');
      await snap(p, n + '-drive');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await p.locator('[data-do=pause]').tap();
      await until(p, 'paused');
      await snap(p, n + '-pause');
      assert.deepEqual(errs, []);
      out.push(`${width}x${height}`);
      await c.close();
    }
    return `steering and pedals together, nothing off the screen at ${out.join(' and ')}`;
  },
};
let bad = 0;
const parts = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T).filter((k) => k !== 'champion');
for (const n of parts) {
  const t = Date.now();
  try {
    const r = await T[n]();
    console.log(`ok   ${n} (${((Date.now() - t) / 1000).toFixed(0)}s): ${r}`);
  } catch (e) {
    bad++;
    console.log(`FAIL ${n}: ${(e as Error).stack?.slice(0, 1100)}`);
  }
}
await b.close();
await srv?.close();
process.exit(bad ? 1 : 0);
