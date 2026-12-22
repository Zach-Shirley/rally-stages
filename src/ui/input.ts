// Keyboard, gamepad and touch, all turned into one steering wheel and three pedals.
import type { Input } from '../sim/car.ts';
import { clamp, toward } from '../sim/math.ts';

export type Action =
  'pause' | 'camera' | 'recover' | 'restart' | 'mute' | 'photo' | 'ok' | 'back' | 'up' | 'down' | 'left' | 'right';
const KEYS: Record<string, Action> = {
  Escape: 'pause',
  KeyP: 'pause',
  KeyC: 'camera',
  KeyR: 'recover',
  Backspace: 'restart',
  KeyM: 'mute',
  KeyF: 'photo',
};
const HELD = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyE',
  'KeyQ',
  'ShiftLeft',
  'ControlLeft',
]);
export class Controls {
  state: Input = { steer: 0, throttle: 0, brake: 0, hand: 0 };
  on: (a: Action) => void = () => {};
  /** Driving swallows the arrow keys; menus do not. */ driving = false;
  last: 'keys' | 'pad' | 'touch' = 'keys';
  sensitivity = 1;
  touch = { steer: 0, throttle: 0, brake: 0, hand: 0 };
  private held = new Set<string>();
  private steer = 0;
  private up = false;
  private down = false;
  private buttons: boolean[] = [];
  private stick = 0;
  private rumbleAt = 0;
  constructor() {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey && !HELD.has(e.code)) return;
      if (e.altKey || e.metaKey) return;
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (this.driving && HELD.has(e.code)) {
        e.preventDefault();
        if (!e.repeat) {
          if (e.code === 'KeyE') this.up = true;
          if (e.code === 'KeyQ') this.down = true;
        }
        this.held.add(e.code);
        this.last = 'keys';
        return;
      }
      const a = KEYS[e.code];
      if (a && !e.repeat && !(typing && e.code !== 'Escape')) {
        if (e.code === 'Backspace') e.preventDefault();
        this.on(a);
      }
      if (!this.driving && !typing) {
        const m = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Action>)[
          e.code
        ];
        if (m) {
          e.preventDefault();
          this.on(m);
        }
      }
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.release());
  }
  release() {
    this.held.clear();
    this.touch.steer = this.touch.throttle = this.touch.brake = this.touch.hand = 0;
    this.steer = 0;
  }
  private is(...k: string[]) {
    return k.some((q) => this.held.has(q));
  }
  read(dt: number): Input {
    const s = this.state,
      left = this.is('KeyA', 'ArrowLeft'),
      right = this.is('KeyD', 'ArrowRight'),
      want = (right ? 1 : 0) - (left ? 1 : 0); // Keys ease in, and straighten faster than they turn
    this.steer = toward(
      this.steer,
      want,
      dt * (want === 0 || Math.sign(want) !== Math.sign(this.steer) ? 7.5 : 4.2) * this.sensitivity,
    );
    let steer = this.steer,
      throttle = this.is('KeyW', 'ArrowUp') ? 1 : 0,
      brake = this.is('KeyS', 'ArrowDown') ? 1 : 0,
      hand = this.is('Space') ? 1 : 0;
    const t = this.touch;
    if (t.steer || t.throttle || t.brake || t.hand) this.last = 'touch';
    steer += t.steer;
    throttle = Math.max(throttle, t.throttle);
    brake = Math.max(brake, t.brake);
    hand = Math.max(hand, t.hand);
    const g = this.pad();
    if (g) {
      const ax = g.axes[0] ?? 0,
        dead = 0.09,
        a = Math.abs(ax) < dead ? 0 : (ax - Math.sign(ax) * dead) / (1 - dead),
        v = (i: number) => g.buttons[i]?.value ?? 0;
      if (a || v(7) || v(6)) this.last = 'pad';
      steer += Math.sign(a) * Math.abs(a) ** 1.45;
      throttle = Math.max(throttle, v(7));
      brake = Math.max(brake, v(6));
      hand = Math.max(hand, v(0));
    }
    s.steer = clamp(steer, -1, 1);
    s.throttle = throttle;
    s.brake = brake;
    s.hand = hand;
    s.up = this.up;
    s.down = this.down;
    this.up = this.down = false;
    return s;
  }
  private pad(): Gamepad | null {
    try {
      for (const g of navigator.getGamepads?.() ?? []) if (g?.connected && g.mapping === 'standard') return g;
    } catch {
      /* not allowed here */
    }
    return null;
  }
  /** Looks at gamepad buttons once per frame, in menus as well as on the road. */
  poll(now: number) {
    const g = this.pad();
    if (!g) return;
    const b = g.buttons.map((q) => q.pressed),
      hit = (i: number) => b[i] && !this.buttons[i];
    if (b.some(Boolean)) this.last = 'pad';
    if (hit(9)) this.on('pause');
    if (this.driving) {
      if (hit(3)) this.on('camera');
      if (hit(1)) this.on('recover');
      if (hit(8)) this.on('restart');
      if (hit(5) || hit(2)) this.up = true;
      if (hit(4)) this.down = true;
    } else {
      if (hit(0)) this.on('ok');
      if (hit(1)) this.on('back');
      if (hit(12)) this.on('up');
      if (hit(13)) this.on('down');
      if (hit(14)) this.on('left');
      if (hit(15)) this.on('right');
      const x = g.axes[0] ?? 0,
        y = g.axes[1] ?? 0;
      if (now > this.stick && Math.max(Math.abs(x), Math.abs(y)) > 0.6) {
        this.on(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up');
        this.stick = now + 220;
      }
      if (Math.max(Math.abs(x), Math.abs(y)) < 0.3) this.stick = 0;
    }
    this.buttons = b;
  }
  rumble(k: number, now: number) {
    if (this.last !== 'pad' || k < 0.05 || now < this.rumbleAt) return;
    this.rumbleAt = now + 60;
    void this.pad()
      ?.vibrationActuator?.playEffect?.('dual-rumble', {
        duration: 80,
        strongMagnitude: clamp(k, 0, 1),
        weakMagnitude: clamp(k * 0.6, 0, 1),
      })
      .catch(() => {});
  }
}
