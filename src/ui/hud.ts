// What you see while driving: notes, clock, speed, progress and damage.
import { forwardSpeed, type CarState } from '../sim/car.ts';
import { CARS } from '../sim/cars.ts';
import { clamp } from '../sim/math.ts';
import { distance, words, type Note } from '../sim/notes.ts';
import type { Track } from '../sim/track.ts';
import { clock, delta, mapPath, noteIcon } from './icons.ts';

const el = <T extends Element = HTMLElement>(root: Element, q: string) => root.querySelector(q) as unknown as T;
export class Hud {
  root: HTMLElement;
  private notes: Note[] = [];
  private shown = '';
  private said = -1;
  private t: Track | null = null;
  private at: ((s: number) => [number, number]) | null = null;
  private msgAt = 0;
  private last: Record<string, string> = {};
  /** Called with text to read aloud. */ say: (text: string) => void = () => {};
  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = `<div class="notes" aria-live="off"></div>
      <div class="clock"><b>0:00.00</b><span class="delta"></span><span class="pen"></span></div>
      <svg class="map" viewBox="0 0 150 190" aria-hidden="true"><path class="edge"/><path class="line"/><g class="marks"></g><circle class="ghost" r="4"/><circle class="me" r="5.5"/></svg>
      <div class="dash"><svg viewBox="0 0 200 120" aria-hidden="true"><path class="arc" d="M18 104A84 84 0 0 1 182 104"/><path class="red" d="M164 53A84 84 0 0 1 182 104"/><path class="rev" d="M18 104A84 84 0 0 1 182 104" pathLength="100"/></svg><b class="speed">0</b><small class="unit">km/h</small><i class="gear">1</i></div>
      <div class="harm"><span data-p="engine">Engine</span><span data-p="steering">Steering</span><span data-p="suspension">Suspension</span></div>
      <div class="lights"><i></i><i></i><i></i><b></b></div><div class="msg"></div>`;
  }
  begin(t: Track, notes: Note[], unit: string, start: string) {
    this.t = t;
    this.notes = notes;
    this.said = -1;
    this.shown = '';
    this.last = {};
    const m = mapPath(t, 150, 190, 12);
    this.at = m.at;
    for (const q of ['.edge', '.line']) el(this.root, q).setAttribute('d', m.d);
    el(this.root, '.marks').innerHTML = [1 / 3, 2 / 3]
      .map((k) => {
        const [x, y] = m.at(t.start + (t.finish - t.start) * k);
        return `<circle cx="${x}" cy="${y}" r="3"/>`;
      })
      .join('');
    this.set('.unit', unit);
    this.set('.delta', '');
    this.set('.pen', '');
    this.message(start, 3.4);
    this.root.classList.remove('late');
  }
  private set(q: string, v: string) {
    if (this.last[q] !== v) {
      this.last[q] = v;
      el(this.root, q).textContent = v;
    }
  }
  message(text: string, sec = 2, kind = '') {
    const m = el(this.root, '.msg');
    m.textContent = text;
    m.className = 'msg on ' + kind;
    this.msgAt = performance.now() + sec * 1000;
  }
  split(d: number | null, n: number, from: string) {
    const e = el(this.root, '.delta');
    this.set('.delta', d === null ? `Split ${n}` : delta(d));
    if (d !== null) e.insertAdjacentHTML('beforeend', ` <small>${from}</small>`);
    e.className = 'delta show ' + (d === null ? '' : d <= 0 ? 'good' : 'bad');
  }
  update(
    c: CarState,
    time: number,
    penalty: number,
    wait: number,
    running: boolean,
    mph: boolean,
    ahead: number,
    ghostS: number | null,
    now: number,
  ) {
    if (!this.t) return;
    const S = CARS[c.spec],
      v = Math.abs(forwardSpeed(c));
    this.set('.clock b', clock(time));
    this.set('.pen', penalty ? `+${penalty} s penalty` : '');
    this.set('.speed', String(Math.round(v * (mph ? 2.23694 : 3.6))));
    this.set('.gear', c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear));
    const k = Math.round(clamp((c.rpm / S.redline) * 100, 0, 100));
    if (this.last.rev !== String(k)) {
      this.last.rev = String(k);
      const r = el<SVGPathElement>(this.root, '.rev');
      r.style.strokeDasharray = `${k} 100`;
      r.classList.toggle('hot', k > 90);
    }
    const [x, y] = this.at!(c.s),
      me = el(this.root, '.me');
    me.setAttribute('cx', x.toFixed(1));
    me.setAttribute('cy', y.toFixed(1));
    const g = el<SVGElement>(this.root, '.ghost');
    if (ghostS === null) g.style.display = 'none';
    else {
      const [a, b] = this.at!(ghostS);
      g.style.display = '';
      g.setAttribute('cx', a.toFixed(1));
      g.setAttribute('cy', b.toFixed(1));
    }
    for (const p of ['engine', 'steering', 'suspension'] as const) {
      const d = c.damage[p],
        s = d > 0.6 ? 'bad' : d > 0.2 ? 'worn' : '';
      if (s) this.set(`[data-p=${p}]`, `${p[0].toUpperCase()}${p.slice(1)} ${Math.round((1 - d) * 100)}%`);
      if (this.last[p] !== s) {
        this.last[p] = s;
        el(this.root, `[data-p=${p}]`).className = s;
      }
    }
    // Notes: the next three on screen, and the next one read out in good time
    const next = this.notes.filter((n) => n.end > c.s + 1).slice(0, 3),
      key = next.map((n) => n.s).join() + Math.round(Math.max(0, (next[0]?.s ?? 0) - c.s) / 10);
    if (key !== this.shown) {
      this.shown = key;
      el(this.root, '.notes').innerHTML = next
        .map((n, i) => {
          const m = i ? n.gap : Math.max(0, n.s - c.s),
            tone =
              n.kind === 'turn'
                ? n.grade === 'hairpin' || (n.grade as number) <= 2
                  ? 'slow'
                  : (n.grade as number) <= 4
                    ? 'mid'
                    : 'fast'
                : n.kind === 'jump'
                  ? 'mid'
                  : 'plain',
            tags = [
              n.care ? '!' : '',
              n.long ? 'long' : '',
              n.tightens ? 'tightens' : '',
              n.opens ? 'opens' : '',
              n.keepIn && n.grade !== 'hairpin' ? "don't cut" : '',
            ].filter(Boolean);
          return `<div class="note ${tone}${i ? '' : ' first'}">${noteIcon(n)}<strong>${n.kind === 'turn' ? (n.grade === 'hairpin' ? 'HP' : n.grade) : n.kind === 'surface' ? n.surface : ''}</strong><em>${tags.join(' ')}</em><span>${i === 0 && m < 12 ? 'now' : m < 25 && i ? 'into' : Math.round(m / 10) * 10 + ' m'}</span></div>`;
        })
        .join('');
    }
    if (running || wait < 2.2) {
      const i = this.notes.findIndex((n) => n.s > this.said && n.s > c.s - 5),
        n = this.notes[i];
      if (n && n.s - c.s < 26 + v * (2.1 + ahead)) {
        const out = [words(n)];
        let j = i;
        while (this.notes[j + 1] && this.notes[j + 1].gap < 25 && j < i + 2) {
          j++;
          const w = words(this.notes[j]);
          out.push((/^(onto|over|to|narrows)/.test(w) ? '' : 'into ') + w);
        }
        const after = this.notes[j + 1],
          d = after ? distance(after.gap) : 0;
        if (d >= 60 && after.kind !== 'finish') out.push(String(d));
        this.said = this.notes[j].s;
        this.say(out.join(', '));
      }
    }
    const L = el(this.root, '.lights'),
      n = Math.ceil(wait),
      st = wait > 0 ? String(n) : time < 1 ? 'go' : '';
    if (this.last.lights !== st) {
      this.last.lights = st;
      L.className = 'lights ' + (st === 'go' ? 'go' : st ? 'on n' + n : '');
      this.set('.lights b', st === 'go' ? 'Go' : st);
    }
    if (this.msgAt && now > this.msgAt) {
      this.msgAt = 0;
      el(this.root, '.msg').classList.remove('on');
    }
  }
}
