// Ties everything together: which screen is up, what the car is doing, and what happens next.
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import './style.css';
import { type Assists, makeCar, place, type CarState, type Input } from './sim/car.ts';
import { CARS, type CarId } from './sim/cars.ts';
import { Driver, SKILLS } from './sim/driver.ts';
import { clamp } from './sim/math.ts';
import { readRoad } from './sim/notes.ts';
import { RECOVER_COST, Run } from './sim/run.ts';
import {
  RIVALS,
  SERVICE,
  cost,
  finishLeg,
  newSeason,
  retireTime,
  rivalTimes,
  service,
  stageOf,
  standings,
  type Level,
  type Wear,
} from './sim/season.ts';
import { STAGES, buildStage, type Stage } from './sim/stages.ts';
import { Ghost, Tape } from './sim/tape.ts';
import type { Terrain } from './sim/terrain.ts';
import { CAMS, QUALITY, View, type CamMode } from './render/view.ts';
import { Sound } from './ui/audio.ts';
import { Hud } from './ui/hud.ts';
import { Controls, type Action } from './ui/input.ts';
import { clock } from './ui/icons.ts';
import * as M from './ui/menus.ts';
import { HELP, Save, type Settings } from './ui/save.ts';

type State = 'menu' | 'loading' | 'drive' | 'paused' | 'result' | 'replay' | 'photo';
const q = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const LEVEL_NAMES = ['low', 'medium', 'high'] as const;

class Game {
  save = new Save();
  state: State = 'loading';
  screen = 'home';
  view: View;
  sound = new Sound();
  controls = new Controls();
  hud: Hud;
  run: Run | null = null;
  stage: Stage = STAGES[0];
  terrain: Terrain | null = null;
  car: CarId = this.save.data.car;
  assists: Assists = HELP.full.a;
  private ui = q('#ui');
  private menu: HTMLElement;
  private tape: Tape | null = null;
  private ghost: Ghost | null = null;
  private pilot: Driver | null = null;
  private show: CarState = makeCar('pip');
  private replayAt = 0;
  private replayRate = 1;
  private replaying = true;
  private replayCam = 0;
  private from: State = 'menu';
  private seasonDrive = false;
  private outcome: M.Outcome | null = null;
  private pick = STAGES[0].id;
  private look: { car: CarId; livery: number; from: string } | null = null;
  private level: Level = 'close';
  private parts: (keyof Wear)[] = [];
  private back = 'home';
  private last = 0;
  private frames = 0;
  private spent = 0;
  private step = 1;
  private locked = false;
  private lostAt = 0;
  private wrongSide = 0;
  private finishAt = 0;
  private settled = 0;
  private splitN = 0;
  /** Set by tests to drive with the computer. */ robot: Driver | null = null;
  constructor() {
    this.ui.innerHTML = `<div id="hud" hidden></div><div id="touch" hidden><div class="wheel"><i></i></div><div class="pedals"><button data-t="hand">Hand&shy;brake</button><button data-t="brake">Brake</button><button data-t="throttle">Go</button></div></div><div id="corner" hidden><button data-do="mute"></button><button data-do="camera">View</button><button data-do="pause">Pause</button></div><main id="menu"></main><div id="load"><div><h2></h2><p></p><i></i></div></div><div id="note" role="status"></div>`;
    this.menu = q('#menu');
    this.hud = new Hud(q('#hud'));
    this.hud.say = (t) => this.sound.say(t, this.run ? Math.hypot(this.run.car.vx, this.run.car.vz) : 0);
    this.view = new View(q<HTMLCanvasElement>('#view'));
    this.apply();
    this.ui.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]');
      if (!b) return;
      this.sound.wake();
      this.act(b.dataset.do!);
    });
    this.ui.addEventListener('input', (e) => {
      const r = e.target as HTMLInputElement;
      if (r.type === 'range') {
        this.replayAt = +r.value;
        this.view.cut();
        this.view.fx?.lift();
      }
    });
    for (const k of ['pointerdown', 'keydown']) addEventListener(k, () => this.sound.wake());
    this.controls.on = (a) => this.key(a);
    addEventListener('resize', () => this.view.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.state === 'drive') this.pause();
        this.controls.release();
        void this.sound.ctx?.suspend();
      } else void this.sound.ctx?.resume();
    });
    const c = this.view.renderer.domElement;
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lostAt = performance.now();
      if (this.state === 'drive') this.pause();
      this.tell('The graphics card stopped. Waiting for it to come back.', 60);
    });
    c.addEventListener('webglcontextrestored', () => {
      this.lostAt = 0;
      this.tell('Graphics are back.', 2);
    });
    this.touch(c);
    if (!this.save.works) this.tell('This browser is not storing data, so progress will be lost when you close the page.', 8);
    this.load(STAGES[0], 'Warming up the engines', () => this.attract('home'));
    requestAnimationFrame((t) => this.loop(t));
  }
  // --- Settings
  private apply() {
    const s = this.save.data.settings;
    this.sound.volume = s.volume;
    this.sound.musicLevel = s.music;
    this.sound.voiceOn = s.voice;
    this.sound.level();
    if (this.sound.ctx && this.state === 'menu') this.sound.music(true);
    this.controls.sensitivity = s.steer;
    this.view.shake = s.shake ? 1 : 0;
    this.assists = { ...HELP[s.help].a, auto: s.gears === 'auto' };
    if (s.quality !== 'auto') {
      this.step = LEVEL_NAMES.indexOf(s.quality);
      this.locked = true;
    } else this.locked = false;
    this.view.setQuality(QUALITY[LEVEL_NAMES[this.step]]);
    q('[data-do=mute]').textContent = this.sound.muted ? 'Sound off' : 'Sound on';
  }
  /** Automatic graphics: watch the frame time, step down quickly and up carefully. */
  private pace(ms: number) {
    if (this.locked || this.state === 'loading' || document.hidden) return;
    if (++this.settled < 40) return;
    this.spent += ms;
    if (++this.frames < 100) return;
    const avg = this.spent / this.frames;
    this.spent = this.frames = 0;
    if (avg > 25 && this.step > 0) {
      this.step--;
      this.locked = this.step === 0;
      this.view.setQuality(QUALITY[LEVEL_NAMES[this.step]]);
      this.settled = 0;
      if (this.tried) this.locked = true;
    } else if (avg < 17.6 && this.step < 2 && !this.tried) {
      this.tried = true;
      this.step++;
      this.view.setQuality(QUALITY[LEVEL_NAMES[this.step]]);
      this.settled = 0;
    }
  }
  private tried = false;
  // --- Loading and starting
  private load(S: Stage, text: string, then: () => void) {
    this.state = 'loading';
    this.sound.hush();
    this.view.renderer.domElement.classList.remove('dim');
    const L = q('#load');
    q('#load h2').textContent = S.name;
    q('#load p').textContent = text;
    L.className = 'on ' + S.region;
    this.menu.innerHTML = '';
    q('#hud').hidden = q('#corner').hidden = q('#touch').hidden = true; // two frames, so the card is on screen before the work starts
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (this.stage !== S || !this.terrain) {
            this.view.unload();
            this.stage = S;
            this.terrain = null;
            this.terrain = buildStage(S);
            this.view.load(S, this.terrain);
          }
          then();
          this.view.frame(this.show, 0, 0.001);
          setTimeout(() => {
            L.className = '';
            this.settled = 0;
          }, 60);
        }, 20),
      ),
    );
  }
  /** Behind the menus, the computer drives the stage for the roadside cameras. */
  private attract(screen: string) {
    const T = this.terrain!,
      w = this.stage.weather;
    this.run = null;
    this.tape = null;
    this.view.setGhost(null);
    const car = this.save.data.car;
    this.demo = new Run(T, car, w, 0);
    place(this.demo.car, T, T.track.start + 95);
    this.pilot = new Driver(T, this.demo.car, SKILLS.club, Math.floor(performance.now()) % 97, w.wet);
    this.view.setCar(car, this.save.data.livery[car] ?? 0);
    this.view.mode = 'tv';
    this.show = this.demo.car;
    this.sound.setCar(car);
    this.view.cut();
    this.state = 'menu';
    this.controls.driving = false;
    this.go(screen);
  }
  private demo: Run | null = null;
  private drive(S: Stage, season: boolean) {
    this.seasonDrive = season;
    const k = this.save.data.season;
    this.car = season && k ? k.car : this.save.data.car;
    this.sound.music(false);
    this.load(S, `${M.surfaceText(S)}. ${M.weatherText(S)}.`, () => this.begin());
  }
  private begin() {
    const S = this.stage,
      T = this.terrain!,
      D = this.save.data,
      k = this.seasonDrive ? D.season! : null,
      livery = k ? k.livery : (D.livery[this.car] ?? 0);
    this.demo = null;
    this.pilot = null;
    this.run = new Run(T, this.car, S.weather, 3.2);
    if (k) Object.assign(this.run.car.damage, k.wear);
    this.tape = new Tape(this.car);
    this.splitN = 0;
    this.finishAt = 0;
    this.wrongSide = 0;
    this.view.setCar(this.car, livery);
    this.view.fx?.clear();
    this.view.mode = CAMS[D.camera] ?? 'chase';
    this.show = this.run.car;
    this.sound.setCar(this.car);
    this.ghost = null;
    const g = !k && D.settings.ghost ? this.save.ghost(S.id, this.car) : null;
    if (g)
      try {
        this.ghost = new Ghost(g);
      } catch {
        this.ghost = null;
      }
    this.view.setGhost(this.ghost ? this.ghost.car : null, livery);
    this.hud.begin(T.track, readRoad(T.track), D.settings.units === 'mph' ? 'mph' : 'km/h', D.runs === 0 ? '' : S.name);
    this.lesson = D.runs === 0 ? 0 : 99;
    this.robot = null;
    this.view.cut();
    this.resume();
    this.menu.innerHTML = '';
  }
  private resume() {
    this.state = 'drive';
    this.controls.release();
    this.controls.driving = true;
    this.menu.innerHTML = '';
    q('#hud').hidden = q('#corner').hidden = false;
    q('#touch').hidden = !matchMedia('(pointer: coarse)').matches;
    this.view.renderer.domElement.classList.remove('dim');
    this.view.mode = CAMS[this.save.data.camera] ?? 'chase';
    this.settled = 0;
  }
  private pause() {
    if (this.state !== 'drive') return;
    this.state = 'paused';
    this.sound.hush();
    this.controls.driving = false;
    this.controls.release();
    q('#touch').hidden = q('#corner').hidden = true;
    this.put(M.pause(this.seasonDrive, this.stage));
  }
  // --- Screens
  private put(html: string) {
    this.menu.innerHTML = html;
    this.menu.className = 'at-' + this.state + (html.includes('class="home') ? ' first' : '');
    this.view.renderer.domElement.classList.toggle('dim', html.includes('class="box') && this.state !== 'result');
    const find = (s: string) => this.menu.querySelector<HTMLElement>(s),
      f = find('.go') ?? find('.on') ?? find('button');
    f?.focus({ preventScroll: true });
    this.menu.querySelector('.row.on')?.scrollIntoView({ block: 'nearest' });
  }
  go(screen: string) {
    const s = this.save,
      k = s.data.season;
    this.screen = screen;
    if (this.state === 'menu') this.sound.music(true);
    if (screen === 'season' && k?.stop && !k.done) {
      this.parts = [];
      screen = this.screen = 'service';
    }
    if (screen === 'home') this.put(M.home(s));
    else if (screen === 'stages') this.put(M.stages(s, this.pick));
    else if (screen === 'garage') {
      this.look ??= { car: s.data.car, livery: s.data.livery[s.data.car] ?? 0, from: 'home' };
      this.put(M.garage(s, this.look.car, this.look.livery, this.look.from));
    } else if (screen === 'settings') this.put(M.settings(s, this.back));
    else if (screen === 'season') this.put(k && !k.done ? M.seasonHub(k) : M.seasonStart(s, this.level));
    else if (screen === 'service' && k) this.put(M.serviceScreen(k, this.parts));
    else if (screen === 'rally' && k) this.put(M.rallyEnd(k));
    else if (screen === 'finale' && k) this.put(M.finale(k));
    else if (screen === 'result' && this.outcome) this.put(M.result(this.outcome));
  }
  /** Keeps the highlight on a button after its screen is drawn again. */
  private stay(what: string) {
    this.menu.querySelector<HTMLElement>(`[data-do="${what}"]`)?.focus({ preventScroll: true });
  }
  private leave(screen: string) {
    q('#hud').hidden = q('#corner').hidden = q('#touch').hidden = true;
    this.view.renderer.domElement.classList.remove('dim');
    this.attract(screen);
  }
  tell(text: string, sec: number) {
    const n = q('#note');
    n.textContent = text;
    n.classList.add('on');
    clearTimeout(this.noteT);
    this.noteT = window.setTimeout(() => n.classList.remove('on'), sec * 1000);
  }
  private noteT = 0;
  // --- Buttons
  act(what: string) {
    const [a, b, c] = what.split(':'),
      D = this.save.data;
    if (!['camera', 'mute', 'play', 'zoomin', 'zoomout', 'slow', 'cam'].includes(a))
      this.sound.ui(['home', 'back', 'endreplay', 'endphoto'].includes(a) ? 'back' : 'ok');
    switch (a) {
      case 'home':
      case 'stages':
      case 'season':
      case 'rally':
      case 'finale':
      case 'hub': {
        const s = a === 'hub' ? 'season' : a;
        if (this.state === 'menu') {
          this.go(s);
          if (a === 'home' || a === 'stages' || a === 'season') this.showCar(D.car, D.livery[D.car] ?? 0);
        } else this.leave(s);
        break;
      }
      case 'quick':
        this.pick = 'charcoal';
        this.drive(STAGES[0], false);
        break;
      case 'pick':
        this.pick = b;
        this.go('stages');
        break;
      case 'drive':
        this.drive(
          STAGES.find((s) => s.id === this.pick)!,
          false,
        );
        break;
      case 'nextstage': {
        const i = STAGES.findIndex((s) => s.id === this.stage.id);
        this.pick = STAGES[(i + 1) % STAGES.length].id;
        this.leave('stages');
        break;
      }
      case 'garage':
        this.look = { car: D.car, livery: D.livery[D.car] ?? 0, from: b ?? 'home' };
        this.go('garage');
        this.view.mode = 'free';
        this.view.photo = { yaw: 0.65, pitch: 0.13, dist: 7.4, fov: 38 };
        this.showCar(D.car, this.look.livery, true);
        break;
      case 'car':
        this.look = { ...this.look!, car: b as CarId, livery: D.livery[b as CarId] ?? 0 };
        this.go('garage');
        this.showCar(this.look.car, this.look.livery, true);
        break;
      case 'paint':
        this.look!.livery = +b;
        if (this.save.open(this.look!.car)) {
          D.livery[this.look!.car] = +b;
          this.save.store();
        }
        this.go('garage');
        this.showCar(this.look!.car, +b, true);
        break;
      case 'choose': {
        D.car = this.look!.car;
        D.livery[D.car] = this.look!.livery;
        this.save.store();
        const f = this.look!.from;
        this.go(f);
        this.showCar(D.car, this.look!.livery);
        break;
      }
      case 'settings':
        this.back = b ?? 'home';
        if (this.back === 'pause') {
          this.screen = 'settings';
          this.put(M.settings(this.save, 'pausemenu'));
        } else this.go('settings');
        break;
      case 'pausemenu':
        this.put(M.pause(this.seasonDrive, this.stage));
        break;
      case 'set': {
        const s = D.settings as unknown as Record<string, unknown>,
          old = s[b];
        s[b] = typeof old === 'boolean' ? c === 'true' : typeof old === 'number' ? +c : c;
        this.save.store();
        this.tried = false;
        this.apply();
        const y = this.menu.querySelector('.set')?.parentElement?.scrollTop ?? 0;
        this.put(M.settings(this.save, this.state === 'paused' ? 'pausemenu' : this.back));
        this.menu.scrollTop = y;
        this.menu.querySelector<HTMLElement>(`[data-do="${what}"]`)?.focus({ preventScroll: true });
        if ((b as keyof Settings) === 'voice' && c === 'true') this.sound.say('right three into left four', 0);
        break;
      }
      case 'wipe': {
        const w = this.menu.querySelector<HTMLElement>('[data-do=wipe]');
        if (w && !w.dataset.sure) {
          w.dataset.sure = '1';
          w.textContent = 'Really erase every time, star and season?';
        } else {
          this.save.wipe();
          this.apply();
          if (this.state === 'menu') this.act('home');
          else this.leave('home');
          this.tell('Progress erased.', 2);
        }
        break;
      }
      case 'level':
        this.level = b as Level;
        this.go('season');
        this.stay(what);
        break;
      case 'newseason':
        D.season = newSeason(D.car, D.livery[D.car] ?? 0, this.level, Math.floor(Math.random() * 1e6));
        this.save.store();
        this.go('season');
        break;
      case 'endseason': {
        const w = this.menu.querySelector<HTMLElement>('[data-do=endseason]')!;
        if (!w.dataset.sure) {
          w.dataset.sure = '1';
          w.textContent = 'Really give up?';
        } else {
          D.season = null;
          this.save.store();
          this.go('season');
        }
        break;
      }
      case 'retire': {
        const w = this.menu.querySelector<HTMLElement>('[data-do=retire]');
        if (!w || !this.seasonDrive || this.state !== 'paused') break;
        if (!w.dataset.sure) {
          w.dataset.sure = '1';
          w.innerHTML = `Really retire? You get ${clock(retireTime(D.season!))}`;
        } else this.finish(true);
        break;
      }
      case 'driveseason':
        this.drive(stageOf(D.season!), true);
        break;
      case 'continue':
        if (this.outcome?.ended) this.leave('rally');
        else {
          this.parts = [];
          this.leave('service');
        }
        break;
      case 'mend': {
        const k = b as keyof Wear;
        if (this.parts.includes(k)) this.parts = this.parts.filter((p) => p !== k);
        else if (this.parts.reduce((t, p) => t + cost(p, D.season!.wear), 0) < SERVICE) this.parts = [...this.parts, k];
        this.go('service');
        this.stay(what);
        break;
      }
      case 'serviced':
        D.season!.wear = service(D.season!.wear, this.parts);
        D.season!.stop = false;
        this.parts = [];
        this.save.store();
        this.go('season');
        break;
      case 'resume':
        this.resume();
        break;
      case 'retry':
        this.stopReplay();
        this.begin();
        break;
      case 'quit':
        this.leave(this.seasonDrive ? 'season' : 'stages');
        break;
      case 'pause':
        if (this.state === 'drive') this.pause();
        break;
      case 'camera':
        this.camera();
        break;
      case 'mute':
        this.sound.muted = !this.sound.muted;
        this.apply();
        this.sound.level();
        break;
      case 'replay':
        this.startReplay();
        break;
      case 'endreplay':
        this.stopReplay();
        this.state = 'result';
        this.view.mode = 'free';
        this.view.frameCar(this.show, { yaw: 2.3, pitch: 0.12, dist: 7, fov: 40 });
        this.go('result');
        break;
      case 'play':
        this.replaying = !this.replaying;
        q('[data-do=play]').textContent = this.replaying ? 'Pause' : 'Play';
        break;
      case 'slow':
        this.replayRate = { 1: 0.5, 0.5: 0.25, 0.25: 1 }[this.replayRate] ?? 1;
        q('[data-do=slow]').textContent = `${this.replayRate}×`;
        break;
      case 'cam':
        this.replayCam = (this.replayCam + 1) % 4;
        this.setReplayCam();
        break;
      case 'photo':
        this.photo();
        break;
      case 'endphoto':
        this.endPhoto();
        break;
      case 'zoomin':
        this.zoom(0.85);
        break;
      case 'zoomout':
        this.zoom(1.18);
        break;
      case 'savephoto':
        this.savePhoto();
        break;
    }
  }
  private showCar(id: CarId, livery: number, garage = false) {
    if (this.state !== 'menu' || !this.demo) return;
    const w = this.stage.weather,
      T = this.terrain!;
    if (garage) {
      this.demo = new Run(T, id, w, 1e9);
      place(this.demo.car, T, T.track.start + 62);
      this.pilot = null;
      this.show = this.demo.car;
      this.view.setCar(id, livery);
      for (let i = 0; i < 240; i++) this.demo.step({ steer: 0, throttle: 0, brake: 0, hand: 1 }, HELP.full.a);
      this.show.steer = -0.35;
      this.view.mode = 'free';
      this.view.cut();
    } else if (!this.pilot || this.demo.car.spec !== id) this.attract(this.screen);
  }
  private camera() {
    if (this.state !== 'drive') return;
    const D = this.save.data;
    D.camera = (D.camera + 1) % CAMS.length;
    this.save.store();
    this.view.mode = CAMS[D.camera];
    this.view.cut();
  }
  private key(a: Action) {
    const s = this.state;
    if (a === 'mute') return this.act('mute');
    if (s === 'loading') return;
    if (s === 'drive') {
      if (a === 'pause') this.pause();
      if (a === 'camera') this.camera();
      if (a === 'photo') this.photo();
      if (a === 'recover' && this.run?.phase === 'driving') this.recover();
      if (a === 'restart') {
        if (this.seasonDrive) this.hud.message('No restarts in a championship', 2.6);
        else this.begin();
      }
      return;
    }
    if (s === 'photo') {
      if (a === 'pause' || a === 'back' || a === 'photo') this.endPhoto();
      if (a === 'left') this.view.photo.yaw -= 0.12;
      if (a === 'right') this.view.photo.yaw += 0.12;
      if (a === 'up') this.zoom(0.92);
      if (a === 'down') this.zoom(1.09);
      return;
    }
    if (a === 'restart' && s === 'result' && !this.seasonDrive) return this.act('retry');
    if (a === 'pause' || a === 'back') {
      if (s === 'replay') return this.act('endreplay');
      if (s === 'paused')
        return this.screen === 'settings' && this.menu.querySelector('.set')
          ? ((this.screen = 'home'), this.act('pausemenu'))
          : this.act('resume');
      const b = this.menu.querySelector<HTMLElement>('.back');
      if (b) this.act(b.dataset.do!);
      return;
    }
    if (a === 'camera' && s === 'replay') return this.act('cam');
    if (a === 'photo' && s === 'replay') return this.photo();
    if (a === 'ok') {
      (document.activeElement as HTMLElement | null)?.click?.();
      return;
    }
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') this.move(a);
  }
  /** Moves the highlight to the nearest button in that direction. */
  private move(a: 'up' | 'down' | 'left' | 'right') {
    const all = [...this.menu.querySelectorAll<HTMLElement>('button, input')].filter((b) => b.offsetParent),
      now = document.activeElement as HTMLElement;
    if (!all.includes(now)) {
      all[0]?.focus();
      return;
    }
    const r = now.getBoundingClientRect(),
      cx = r.x + r.width / 2,
      cy = r.y + r.height / 2;
    let best = 1e9,
      to: HTMLElement | null = null;
    for (const b of all) {
      if (b === now) continue;
      const p = b.getBoundingClientRect(),
        dx = p.x + p.width / 2 - cx,
        dy = p.y + p.height / 2 - cy,
        along = a === 'up' ? -dy : a === 'down' ? dy : a === 'left' ? -dx : dx,
        side =
          a === 'up' || a === 'down'
            ? Math.max(0, Math.abs(dx) - (r.width + p.width) / 2)
            : Math.max(0, Math.abs(dy) - (r.height + p.height) / 2);
      if (along < 6) continue;
      const d = along + side * (a === 'up' || a === 'down' ? 0.3 : 3); // going up and down, the next row wins even if it is off to one side
      if (d < best) {
        best = d;
        to = b;
      }
    }
    if (to) {
      to.focus();
      to.scrollIntoView({ block: 'nearest' });
      this.sound.ui('move');
    }
  }
  private recover() {
    const n = this.run!.recoveries;
    this.run!.recover();
    if (this.run!.recoveries === n) return;
    this.view.cut();
    this.view.fx?.lift();
    this.hud.message(`Back on the road. +${RECOVER_COST} s`, 1.8, 'warn');
  }
  // --- Replay and photos
  private startReplay() {
    if (!this.tape?.frames) return;
    this.state = 'replay';
    this.replayAt = 0;
    this.replayRate = 1;
    this.replaying = true;
    this.replayCam = 0;
    this.show = makeCar(this.car);
    this.view.setGhost(null);
    this.view.fx?.clear();
    this.put(M.replayBar(this.tape.length));
    this.setReplayCam();
  }
  private setReplayCam() {
    const m: CamMode[] = ['tv', 'chase', 'far', 'bonnet'];
    this.view.mode = m[this.replayCam];
    this.view.cut();
    const b = this.menu.querySelector('[data-do=cam]');
    if (b) b.textContent = 'Camera: ' + ['trackside', 'behind', 'high', 'bonnet'][this.replayCam];
  }
  private stopReplay() {
    if (this.run) this.show = this.run.car;
  }
  private photo() {
    if (!['drive', 'paused', 'replay'].includes(this.state)) return;
    this.from = this.state === 'replay' ? 'replay' : 'drive';
    this.state = 'photo';
    this.sound.hush();
    this.controls.driving = false;
    this.controls.release();
    q('#hud').hidden = q('#corner').hidden = q('#touch').hidden = true;
    this.view.mode = 'free';
    this.view.frameCar(this.show, { yaw: 2.5, pitch: 0.14, dist: 6.5, fov: 42 });
    this.put(M.photoBar());
  }
  private endPhoto() {
    if (this.from === 'replay') {
      this.state = 'replay';
      this.put(M.replayBar(this.tape!.length));
      this.setReplayCam();
      this.replaying = false;
      q('[data-do=play]').textContent = 'Play';
    } else {
      this.resume();
      this.view.cut();
      this.pause();
    }
  }
  private zoom(k: number) {
    const p = this.view.photo;
    p.dist = clamp(p.dist * k, 2.6, 40);
  }
  private savePhoto() {
    this.view.frame(this.show, 0, 0.001);
    this.view.renderer.domElement.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = `rally-stages-${this.stage.id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this.tell('Picture saved.', 2);
    });
  }
  private touch(canvas: HTMLCanvasElement) {
    const pts = new Map<number, { x: number; y: number }>();
    let gap = 0;
    canvas.addEventListener('pointerdown', (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      gap = 0;
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p || this.view.mode !== 'free') return;
      if (pts.size === 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const [a, b] = [...pts.values()],
          d = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap) this.zoom(gap / d);
        gap = d;
        return;
      }
      const P = this.view.photo;
      P.yaw += (e.clientX - p.x) * 0.006;
      P.pitch = clamp(P.pitch + (e.clientY - p.y) * 0.005, -0.12, 1.35);
      p.x = e.clientX;
      p.y = e.clientY;
    });
    for (const k of ['pointerup', 'pointercancel'] as const)
      canvas.addEventListener(k, (e) => {
        pts.delete(e.pointerId);
        gap = 0;
      });
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.view.mode === 'free') this.zoom(e.deltaY > 0 ? 1.1 : 0.91);
      },
      { passive: true },
    );
    const t = this.controls.touch,
      wheel = q('#touch .wheel'),
      knob = q('#touch .wheel i');
    let id = -1;
    const turn = (e: PointerEvent) => {
        const r = wheel.getBoundingClientRect(),
          k = clamp((e.clientX - r.x - r.width / 2) / (r.width * 0.4), -1, 1);
        t.steer = Math.sign(k) * Math.abs(k) ** 1.4;
        knob.style.transform = `translateX(${k * r.width * 0.36}px)`;
      },
      end = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        id = -1;
        t.steer = 0;
        knob.style.transform = '';
      };
    wheel.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      wheel.setPointerCapture(id);
      turn(e);
    });
    wheel.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) turn(e);
    });
    wheel.addEventListener('pointerup', end);
    wheel.addEventListener('pointercancel', end);
    for (const b of document.querySelectorAll<HTMLElement>('#touch [data-t]')) {
      const k = b.dataset.t as 'throttle';
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        t[k] = 1;
        b.classList.add('on');
      });
      for (const n of ['pointerup', 'pointercancel'] as const)
        b.addEventListener(n, () => {
          t[k] = 0;
          b.classList.remove('on');
        });
    }
    q('#touch').addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // --- Every frame
  private loop(now: number) {
    requestAnimationFrame((t) => this.loop(t));
    const ms = now - this.last;
    if (ms < 9.5) return;
    /* fast screens get every second or third picture */ this.last = now;
    if (this.lostAt || this.state === 'loading' || !this.terrain) return;
    const dt = Math.min(ms / 1000, 0.1);
    this.pace(ms);
    this.controls.poll(now);
    this.tick(dt, now);
  }
  private tick(dt: number, now: number) {
    let moving = 0;
    const s = this.state;
    if (s === 'menu' && this.demo) {
      moving = dt;
      this.view.shift = this.view.mode === 'free' ? 0.2 : 0;
      if (this.pilot) {
        this.demo.advance(dt, this.pilot.drive(this.demo.car, dt), HELP.full.a);
        if (this.demo.phase === 'finished' || this.demo.time > 600) this.attract(this.screen);
      } else this.view.photo.yaw += dt * 0.12;
    } else if (s === 'drive' && this.run) {
      this.view.shift = 0;
      this.driving(dt, now);
      moving = dt;
    } else if (s === 'result' && this.run) {
      this.run.advance(dt, IDLE, this.assists);
      moving = dt;
      this.view.photo.yaw += dt * 0.09;
      this.view.shift = 0.2;
    } else if (s === 'replay' && this.tape) {
      this.view.shift = 0;
      if (this.replaying) {
        moving = dt * this.replayRate;
        this.replayAt += moving;
        if (this.replayAt >= this.tape.length) {
          this.replayAt = 0;
          this.view.cut();
          this.view.fx?.clear();
        }
      }
      this.tape.show(this.show, this.replayAt, moving);
      const r = this.menu.querySelector<HTMLInputElement>('input');
      if (r && document.activeElement !== r) r.value = String(this.replayAt);
      else if (r && this.replaying) r.value = String(this.replayAt);
    }
    this.sound.update(
      this.show,
      dt,
      s === 'drive' || s === 'result' ? 1 : s === 'replay' ? (this.replaying ? 0.8 : 0) : 0,
      this.stage.weather,
    );
    this.view.frame(this.show, moving, dt);
  }
  /** A first drive explains one thing at a time, when it starts to matter. */
  private lesson = 99;
  private teach(now: number) {
    const r = this.run!,
      by = matchMedia('(pointer: coarse)').matches ? 'touch' : this.controls.last,
      L: [number, string][] = [
        [
          -9,
          {
            keys: 'Arrow keys or W A S D to drive. Space is the handbrake.',
            pad: 'Right trigger to go, left trigger to stop, A for the handbrake.',
            touch: 'Slide the bar to steer. Hold Go to drive.',
          }[by],
        ],
        [5, 'The arrows at the top are your co-driver. 1 is a very slow corner, 6 is nearly flat out.'],
        [15, 'Brake before the corner, then turn in and feed the power back.'],
        [34, 'HP means hairpin. Slow right down, or flick the handbrake to swing round.'],
        [
          50,
          {
            keys: 'Off the road? Press R to go back. It costs 5 seconds.',
            pad: 'Off the road? Press B to go back. It costs 5 seconds.',
            touch: 'If you get stuck, a button appears to put you back. It costs 5 seconds.',
          }[by],
        ],
      ];
    const l = L[this.lesson];
    if (l && (r.phase === 'countdown' ? l[0] < 0 : r.time >= l[0])) {
      this.lesson++;
      this.hud.message(l[1], 5.5);
    }
    void now;
  }
  private driving(dt: number, now: number) {
    if (this.lesson < 9) this.teach(now);
    const r = this.run!,
      D = this.save.data,
      inp: Input = this.robot ? this.robot.drive(r.car, dt) : this.controls.read(dt),
      before = Math.ceil(r.wait),
      phase = r.phase,
      rec = r.recoveries;
    r.advance(dt, inp, this.assists);
    if (phase === 'countdown') {
      const n = Math.ceil(r.wait);
      if (r.phase === 'driving') this.sound.ui('go');
      else if (n < before && n <= 3) this.sound.ui('count');
    }
    if (r.recoveries > rec) {
      this.view.cut();
      this.view.fx?.lift();
      this.hud.message(`Back on the road. +${RECOVER_COST} s`, 1.8, 'warn');
    }
    this.tape!.record(r.car, r.time);
    if (this.ghost) {
      const g = this.ghost.show(r.phase === 'countdown' ? 0 : r.time, dt),
        v = this.view.ghost;
      if (v) {
        v.update(g);
        v.group.visible = r.phase === 'driving' && Math.hypot(g.px - r.car.px, g.pz - r.car.pz) > 3.5;
      }
    }
    if (r.splits.length > this.splitN) {
      this.splitN = r.splits.length;
      const n = this.splitN - 1,
        ref = this.reference(n),
        d = ref === null ? null : r.splits[n] - ref;
      this.hud.split(d, n + 1, this.seasonDrive ? 'to the quickest' : 'to your best');
      this.sound.ui(d === null || d <= 0 ? 'split' : 'slow');
    }
    const c = r.car,
      t = r.T.track,
      v = Math.hypot(c.vx, c.vz);
    if (r.phase === 'driving') {
      const stuck = (v < 1.2 && r.time > 4) || Math.abs(c.lat) > t.sample(t.half, c.s) + 5;
      this.wrongSide = stuck ? this.wrongSide + dt : 0;
      if (this.wrongSide > 1.6) {
        this.hud.message(
          this.controls.last === 'touch'
            ? 'Off the road? Tap here for +5 s'
            : `Off the road? Press ${this.controls.last === 'pad' ? 'B' : 'R'} to go back, +5 s`,
          0.5,
          'warn tap',
        );
      }
    }
    this.hud.update(
      c,
      r.phase === 'finished' ? r.total : r.time,
      r.penalty,
      r.phase === 'countdown' ? r.wait : 0,
      r.phase === 'driving',
      D.settings.units === 'mph',
      D.settings.ahead,
      this.ghost && r.phase !== 'countdown' ? this.ghost.state.s : null,
      now,
    );
    this.controls.rumble(
      Math.max(c.hit, ...c.wheels.map((w) => (w.onGround ? w.surface.rough * 4 * Math.min(1, v / 25) : 0))),
      now,
    );
    if (r.phase === 'finished') {
      if (!this.finishAt) {
        this.finishAt = now;
        this.sound.ui('win');
        this.hud.message('Finish', 1.6, 'good');
      } else if (now - this.finishAt > 1700) this.finish();
    }
  }
  /** What a split is compared with: your own best, or the leading rival's pace in a season. */
  private reference(n: number): number | null {
    const k = this.save.data.season;
    if (this.seasonDrive && k) return (Math.min(...rivalTimes(k)) * (n + 1)) / 3;
    return this.save.data.best[this.stage.id]?.[this.car]?.splits[n] ?? null;
  }
  private finish(retired = false) {
    const r = this.run!,
      k = this.seasonDrive ? this.save.data.season : null,
      before = this.save.data.best[this.stage.id]?.[this.car]?.time ?? null,
      most = k ? retireTime(k) : Infinity,
      total = retired ? most : Math.min(r.total, most),
      f = retired
        ? { record: false, medal: 0, opened: [] }
        : this.save.finish(this.stage.id, this.car, r.total, r.splits, this.tape!.pack());
    let rows: M.Outcome['rows'] = [],
      ended = false;
    if (k) {
      const t = rivalTimes(k);
      rows = [
        { name: 'You', time: total, me: true, color: '#1f2f55' },
        ...RIVALS.map((q, i) => ({ name: q.name, time: t[i], me: false, color: q.color })),
      ].sort((a, b) => a.time - b.time);
      const { engine, steering, suspension, body } = r.car.damage;
      ended = finishLeg(k, total, { engine, steering, suspension, body });
      if (k.done) {
        const p = standings(k).indexOf(0) + 1;
        this.save.data.titles[k.level] = Math.min(this.save.data.titles[k.level] ?? 9, p);
      }
      this.save.store();
    }
    this.outcome = {
      S: this.stage,
      car: this.car,
      time: total,
      retired,
      capped: !retired && r.total > most ? r.total : 0,
      penalty: retired || r.total > most ? 0 : r.penalty,
      splits: r.splits,
      medal: f.medal,
      record: f.record,
      before,
      opened: f.opened,
      season: k,
      rows,
      ended,
    };
    this.controls.driving = false;
    this.state = 'result';
    q('#touch').hidden = q('#corner').hidden = q('#hud').hidden = true;
    this.view.mode = 'free';
    this.view.frameCar(this.show, { yaw: 2.3, pitch: 0.12, dist: 7, fov: 40 });
    this.go('result');
    if (this.save.works === false) this.tell('This browser did not save that time.', 4);
  }
  /** For tests: moves the game on without waiting. */
  skip(sec: number) {
    const n = Math.round(sec * 60);
    for (let i = 0; i < n && this.state === 'drive'; i++) {
      this.driving(1 / 60, performance.now());
      if (n - i < 150) this.view.warp(this.show, 1 / 60);
    }
    this.view.cut();
  }
  auto(skill: 'novice' | 'club' | 'expert' | 'keys' = 'club') {
    this.robot = new Driver(this.terrain!, this.run!.car, SKILLS[skill], 2, this.stage.weather.wet, this.assists);
  }
  get info() {
    return {
      state: this.state,
      screen: this.screen,
      quality: LEVEL_NAMES[this.step],
      stage: this.stage.id,
      car: this.car,
      s: this.show.s,
      time: this.run?.time ?? 0,
      phase: this.run?.phase,
    };
  }
}
const IDLE: Input = { steer: 0, throttle: 0, brake: 0, hand: 0 };
const game = new Game();
q('.msg').addEventListener('pointerdown', () => {
  if (q('.msg').classList.contains('tap') && game.run?.phase === 'driving') game.controls.on('recover');
});
Object.assign(window, { __rs: game, __rsx: { CARS, QUALITY } });
