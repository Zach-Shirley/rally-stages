// All sound is made here from noise and pulses; there are no recordings.
import { speedOf, type CarState } from '../sim/car.ts';
import { CARS, type CarId } from '../sim/cars.ts';
import { clamp, lerp, rng, smooth } from '../sim/math.ts';

/** Firing rhythm, body tone and growl for each engine. */
const VOICE: Record<CarId, { gaps: number[]; tone: number; edge: number; whistle: number; loud: number }> = {
  pip: { gaps: [1, 1, 1, 1], tone: 330, edge: 0.7, whistle: 0, loud: 0.85 },
  harrow: { gaps: [1.12, 0.92, 1.05, 0.91], tone: 210, edge: 0.95, whistle: 0, loud: 1 },
  kestrel: { gaps: [1.1, 0.9, 1.1, 0.9], tone: 250, edge: 0.8, whistle: 0.5, loud: 0.95 },
  marlin: { gaps: [1.2, 0.86, 1.08, 0.86, 1], tone: 280, edge: 1.1, whistle: 1, loud: 1.05 },
  bruin: { gaps: [1.25, 0.8, 1.15, 0.85, 1.1, 0.85], tone: 140, edge: 0.75, whistle: 0.25, loud: 1 },
};
const BASE = 60; // engine turns per second that the loops are made at
interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
}
export class Sound {
  ctx: AudioContext | null = null;
  muted = false;
  volume = 0.7;
  musicLevel = 0.5;
  voiceOn = true;
  private out!: GainNode;
  private world!: GainNode;
  private tune!: GainNode;
  private engine: { on: Loop; off: Loop } | null = null;
  private whistle!: Loop;
  private loose!: Loop;
  private squeal!: Loop;
  private wind!: Loop;
  private rain!: Loop;
  private hiss!: Loop;
  private noise!: AudioBuffer;
  private car: CarId | null = null;
  private wasHit = 0;
  private wasShift = 0;
  private wasThrottle = 0;
  private popAt = 0;
  private speech: SpeechSynthesisVoice | null = null;
  private beat = 0;
  private next = 0;
  private musicOn = false;
  private air = 0;
  /** Browsers allow sound only after a click or key. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx,
      comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.out = c.createGain();
    this.world = c.createGain();
    this.tune = c.createGain();
    this.world.gain.value = 0;
    this.tune.gain.value = 0;
    const low = c.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 32;
    this.world.connect(low).connect(this.out);
    this.tune.connect(this.out);
    this.out.connect(comp).connect(c.destination);
    this.level();
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)),
      d = n.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b = b * 0.96 + w * 0.1;
      d[i] = w * 0.45 + b * 0.9;
    }
    for (let i = 0; i < 4000; i++) {
      const k = i / 4000;
      d[i] = d[i] * k + d[d.length - 4000 + i] * (1 - k);
    }
    const grit = c.createBuffer(1, c.sampleRate * 2, c.sampleRate),
      e = grit.getChannelData(0),
      r = rng(4);
    for (let k = 0; k < 2600; k++) {
      const at = Math.floor(r() * (e.length - 900)),
        f = 0.06 + r() * 0.35,
        a = r() ** 3 * 0.9;
      for (let i = 0; i < 700; i++) e[at + i] += Math.sin(i * f) * a * Math.exp(-i / (60 + r() * 60));
    }
    const loop = (buf: AudioBuffer, type: BiquadFilterType, f: number, q = 0.7): Loop => {
      const src = c.createBufferSource(),
        gain = c.createGain(),
        filter = c.createBiquadFilter();
      src.buffer = buf;
      src.loop = true;
      filter.type = type;
      filter.frequency.value = f;
      filter.Q.value = q;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.world);
      src.start(0, Math.random());
      return { src, gain, filter };
    };
    this.loose = loop(grit, 'highpass', 300);
    this.hiss = loop(n, 'bandpass', 900, 0.5);
    this.wind = loop(n, 'bandpass', 500, 0.4);
    this.rain = loop(n, 'highpass', 2600);
    const sq = c.createBuffer(1, c.sampleRate, c.sampleRate),
      s = sq.getChannelData(0);
    for (let i = 0; i < s.length; i++) {
      const t = i / c.sampleRate,
        w = 1 + 0.012 * Math.sin(t * 6.283 * 7) + 0.008 * Math.sin(t * 6.283 * 13);
      s[i] = (((t * 720 * w) % 1) - 0.5) * 0.5 + (((t * 905 * w) % 1) - 0.5) * 0.35;
    }
    this.squeal = loop(sq, 'bandpass', 1100, 2.2);
    const wh = c.createBuffer(1, c.sampleRate, c.sampleRate),
      h = wh.getChannelData(0);
    for (let i = 0; i < h.length; i++) {
      const t = i / c.sampleRate;
      h[i] = Math.sin(t * 6.28318 * 1000) * 0.6 + Math.sin(t * 6.28318 * 2003) * 0.2 + (Math.random() - 0.5) * 0.25;
    }
    this.whistle = loop(wh, 'bandpass', 2400, 1.2);
    if (this.car) this.setCar(this.car);
    const pick = () => {
      try {
        const v = speechSynthesis.getVoices().filter((q) => q.lang.startsWith('en') && q.localService);
        this.speech = v.find((q) => /en-GB/.test(q.lang)) ?? v[0] ?? null;
      } catch {
        this.speech = null;
      }
    };
    try {
      pick();
      speechSynthesis.addEventListener('voiceschanged', pick);
    } catch {
      /* no speech here */
    }
    if (this.car) this.setCar(this.car);
    if (this.musicOn) this.music(true); // both were chosen before the browser allowed sound
  }
  level() {
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    if (this.muted) this.hush();
  }
  hush() {
    try {
      speechSynthesis.cancel();
    } catch {
      /* no speech here */
    }
  }
  setCar(id: CarId) {
    this.car = id;
    const c = this.ctx;
    if (!c) return;
    if (this.engine)
      for (const l of [this.engine.on, this.engine.off]) {
        l.src.stop();
        l.gain.disconnect();
      }
    const V = VOICE[id],
      total = V.gaps.reduce((a, b) => a + b, 0),
      cycles = 6,
      len = Math.round((c.sampleRate / BASE) * 2 * cycles),
      make = (load: boolean) => {
        const buf = c.createBuffer(1, len, c.sampleRate),
          d = buf.getChannelData(0),
          r = rng(load ? 3 : 8);
        for (let q = 0; q < cycles; q++) {
          let at = 0;
          for (const g of V.gaps) {
            const i0 = Math.floor(((q + at / total) / cycles) * len),
              amp = (load ? 1 : 0.55) * (0.88 + r() * 0.24),
              f = (V.tone * (load ? 1 : 0.8) * (0.96 + r() * 0.08) * 6.2832) / c.sampleRate;
            for (let i = 0; i < c.sampleRate * 0.03; i++) {
              const t = i / c.sampleRate,
                env = Math.exp(-t * (load ? 95 : 150)) * Math.min(1, i / 14);
              d[(i0 + i) % len] +=
                amp *
                env *
                (Math.sin(f * i) +
                  0.55 * V.edge * Math.sin(f * 2.02 * i + 1) +
                  0.4 * V.edge * Math.sin(f * 3.9 * i) +
                  (load ? 0.35 : 0.15) * V.edge * (r() - 0.5));
            }
            at += g;
          }
        }
        let m = 0;
        for (const x of d) m = Math.max(m, Math.abs(x));
        for (let i = 0; i < len; i++) d[i] = Math.tanh((d[i] / m) * 1.9) * 0.6;
        return buf;
      };
    const mk = (load: boolean): Loop => {
      const src = c.createBufferSource(),
        gain = c.createGain(),
        filter = c.createBiquadFilter();
      src.buffer = make(load);
      src.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.world);
      src.start();
      return { src, gain, filter };
    };
    this.engine = { on: mk(true), off: mk(false) };
  }
  /** Follows the car. `mix` fades the whole world out for pauses and menus. */
  update(c: CarState | null, dt: number, mix: number, weather: { rain: number }) {
    const A = this.ctx;
    if (!A || !this.engine) return;
    const now = A.currentTime,
      to = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, now, k);
    to(this.world.gain, c ? mix : 0, 0.12);
    this.playMusic(now);
    if (!c || mix <= 0) return;
    const S = CARS[c.spec],
      V = VOICE[c.spec],
      v = speedOf(c),
      rev = c.rpm / 60,
      load = c.gear < 0 ? c.brake : c.throttle,
      cut = c.shift > 0 ? 0.35 : 1,
      k = c.rpm / S.redline;
    for (const l of [this.engine.on, this.engine.off]) {
      to(l.src.playbackRate, rev / BASE, 0.025);
      to(l.filter.frequency, lerp(700, 5200, k ** 1.3) * lerp(0.45, 1, load), 0.05);
    }
    to(this.engine.on.gain.gain, V.loud * (0.12 + 0.34 * load * (0.55 + 0.45 * k)) * cut, 0.03);
    to(this.engine.off.gain.gain, V.loud * 0.24 * (1 - load * 0.7) * (0.5 + 0.5 * k), 0.04);
    to(this.whistle.gain.gain, V.whistle * c.boost * 0.035 * (0.4 + k));
    to(this.whistle.src.playbackRate, 0.7 + 1.5 * k * (0.5 + 0.5 * c.boost));
    to(this.whistle.filter.frequency, 1200 + 2600 * k);
    let loose = 0,
      hard = 0,
      slip = 0,
      grass = 0;
    for (const w of c.wheels)
      if (w.onGround) {
        const id = w.surface.id,
          spin = Math.abs(w.spin * S.wheel - v);
        if (id === 'tarmac' || id === 'ice') {
          hard += 0.25;
          slip = Math.max(slip, id === 'tarmac' ? smooth(0.95, 1.9, w.slip) : 0);
        } else {
          loose += id === 'gravel' ? 0.25 : id === 'sand' ? 0.15 : 0.07;
          grass += id === 'gravel' ? 0 : 0.25;
        }
        loose += id === 'gravel' ? clamp(spin / 60, 0, 0.12) : 0;
      }
    const sp = clamp(v / 40, 0, 1.2);
    to(this.loose.gain.gain, loose * (0.09 + sp * 0.42) * smooth(0.5, 4, v));
    to(this.loose.src.playbackRate, 0.6 + sp * 0.9);
    to(this.hiss.gain.gain, (hard * 0.12 + grass * 0.3 + loose * 0.16) * sp + (weather.rain > 0 ? 0.13 * hard * sp : 0));
    to(this.hiss.filter.frequency, 420 + 900 * sp + (grass > 0.5 ? -120 : 0));
    to(this.squeal.gain.gain, slip * hard * 0.2 * smooth(3, 9, v) * (1 - weather.rain * 0.7));
    to(this.squeal.src.playbackRate, 0.82 + slip * 0.2 + sp * 0.1);
    to(this.wind.gain.gain, sp ** 2 * 0.2);
    to(this.wind.filter.frequency, 350 + 600 * sp);
    to(this.rain.gain.gain, weather.rain * 0.07);
    if (c.hit > 0.12 && this.wasHit <= 0.12) this.thud(c.hit);
    this.wasHit = c.hit;
    if (c.shift > 0 && this.wasShift <= 0) this.click(0.12, 1400);
    this.wasShift = c.shift;
    if (this.air > 0.25 && c.air === 0) this.thud(clamp(this.air * 0.5, 0.15, 0.6), 60);
    this.air = c.air;
    if (this.wasThrottle > 0.7 && load < 0.2 && k > 0.62 && now > this.popAt) {
      this.popAt = now + 0.5;
      for (let i = 0; i < 2 + Math.random() * 3; i++) this.pop(now + 0.05 + i * (0.05 + Math.random() * 0.07), 0.16 * V.edge);
    }
    this.wasThrottle = lerp(this.wasThrottle, load, clamp(dt * 12, 0, 1));
  }
  private burst(at: number, len: number, f: number, type: BiquadFilterType, gain: number, q = 0.8, to = this.world) {
    const A = this.ctx!,
      s = A.createBufferSource(),
      g = A.createGain(),
      b = A.createBiquadFilter();
    s.buffer = this.noise;
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0008, at + len);
    s.connect(b).connect(g).connect(to);
    s.start(at, Math.random() * 2, len + 0.05);
  }
  private tone(at: number, f: number, len: number, gain: number, type: OscillatorType = 'sine', slide = 1, to = this.out) {
    const A = this.ctx!,
      o = A.createOscillator(),
      g = A.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(f * slide, at + len);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, at + len);
    o.connect(g).connect(to);
    o.start(at);
    o.stop(at + len + 0.03);
  }
  private thud(k: number, f = 90) {
    const n = this.ctx!.currentTime;
    this.tone(n, f * 1.6, 0.22, 0.6 * k, 'sine', 0.45, this.world);
    this.burst(n, 0.18 + k * 0.2, 900, 'lowpass', 0.9 * k);
    if (k > 0.35) this.burst(n + 0.02, 0.4, 2600, 'bandpass', 0.4 * k, 2);
  }
  private pop(at: number, g: number) {
    this.burst(at, 0.07, 500, 'bandpass', g * 5, 0.7);
  }
  private click(g: number, f: number) {
    this.burst(this.ctx!.currentTime, 0.04, f, 'bandpass', g, 1.4);
  }
  ui(kind: 'move' | 'ok' | 'back' | 'count' | 'go' | 'split' | 'slow' | 'win') {
    const A = this.ctx;
    if (!A) return;
    const n = A.currentTime,
      t = (f: number, d: number, at = 0, g = 0.12, y: OscillatorType = 'triangle') => this.tone(n + at, f, d, g, y);
    if (kind === 'move') t(520, 0.05, 0, 0.04);
    if (kind === 'ok') {
      t(520, 0.08);
      t(780, 0.12, 0.05);
    }
    if (kind === 'back') t(390, 0.1, 0, 0.08);
    if (kind === 'count') t(440, 0.16, 0, 0.2, 'square');
    if (kind === 'go') t(880, 0.5, 0, 0.22, 'square');
    if (kind === 'split') {
      t(784, 0.1);
      t(1047, 0.18, 0.09);
    }
    if (kind === 'slow') {
      t(440, 0.12);
      t(330, 0.2, 0.1);
    }
    if (kind === 'win') [523, 659, 784, 1047].forEach((f, i) => t(f, 0.3, i * 0.11, 0.16));
  }
  /** Reads a note aloud with a voice already on this computer. */
  say(text: string, v: number) {
    if (!this.voiceOn || this.muted || !this.speech) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = this.speech;
      u.rate = clamp(1.12 + v * 0.008, 1.1, 1.45);
      u.volume = clamp(this.volume * 1.3, 0, 1);
      if (speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {
      /* no speech here */
    }
  }
  music(on: boolean) {
    this.musicOn = on;
    if (this.ctx) {
      this.tune.gain.setTargetAtTime(on ? this.musicLevel * 0.55 : 0, this.ctx.currentTime, on ? 0.6 : 0.25);
      if (on && this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.1;
    }
  }
  /** A small driving groove for the menus, written a beat ahead. */
  private playMusic(now: number) {
    if (!this.musicOn || this.musicLevel <= 0) return;
    if (this.next < now - 0.5) this.next = now + 0.05;
    const step = 60 / 112 / 4;
    while (this.next < now + 0.25) {
      const i = this.beat++ % 128,
        at = this.next,
        bar = Math.floor(i / 16),
        s = i % 16,
        root = [45, 45, 41, 43, 45, 45, 48, 43][bar],
        hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
      if (s % 4 === 0) this.tone(at, 120, 0.13, 0.5, 'sine', 0.35, this.tune);
      if (s % 8 === 4) this.burst(at, 0.13, 1900, 'bandpass', 0.35, 0.7, this.tune);
      this.burst(at, s % 4 === 2 ? 0.07 : 0.025, 8000, 'highpass', s % 4 === 2 ? 0.1 : 0.05, 0.7, this.tune);
      if ([0, 3, 6, 8, 11, 14].includes(s))
        this.tone(at, hz(root - 12 + (s === 11 ? 12 : 0)), 0.17, 0.26, 'triangle', 1, this.tune);
      const chord = [root + 12, root + 19, root + (bar % 8 === 2 || bar % 8 === 6 ? 16 : 15), root + 22];
      if (s % 2 === 0) this.tone(at, hz(chord[(i >> 1) % 4] + (bar > 3 ? 12 : 0)), 0.2, 0.05, 'sawtooth', 1, this.tune);
      this.next += step;
    }
  }
}
