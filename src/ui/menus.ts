// Every screen outside the driving itself. Screens are plain HTML; buttons name an action and the game carries it out.
import { CARS, CAR_IDS, type CarId } from '../sim/cars.ts';
import { REGIONS } from '../sim/regions.ts';
import {
  LEVELS,
  POINTS,
  RIVALS,
  ROUNDS,
  SERVICE,
  cost,
  medalTimes,
  service,
  standings,
  stageOf,
  type Season,
  type Wear,
} from '../sim/season.ts';
import { STAGES, type Stage } from '../sim/stages.ts';
import { SURFACES } from '../sim/surfaces.ts';
import { LIVERIES } from '../render/carView.ts';
import { clock, delta, mapPath, medal, roadMap } from './icons.ts';
import { HELP, type Save } from './save.ts';

const btn = (act: string, text: string, cls = '', extra = '') =>
  `<button data-do="${act}" class="${cls}" ${extra}>${text}</button>`;
const head = (title: string, back = 'home', note = '') =>
  `<header>${btn(back, 'Back', 'back')}<h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</header>`;
export const weatherText = (S: Stage) => {
  const w = S.weather,
    h = w.hour,
    t = h < 6 || h > 21 ? 'Night' : h < 9 ? 'Early morning' : h < 12 ? 'Morning' : h < 16 ? 'Afternoon' : 'Dusk',
    k = w.snow > 0.3 ? 'snowing' : w.rain > 0.3 ? 'raining' : w.fog > 0.4 ? 'foggy' : w.cloud > 0.6 ? 'cloudy' : 'clear';
  return `${t}, ${k}`;
};
const roads: Record<string, string> = { gravel: 'Gravel', tarmac: 'Tarmac', snow: 'Snow', sand: 'Sand', mud: 'Mud' };
export const surfaceText = (S: Stage) =>
  S.id === 'cairn' ? 'Tarmac, gravel and mud' : S.id === 'glass' ? 'Snow and ice' : roads[REGIONS[S.region].road];
const bar = (name: string, k: number) =>
  `<li><span>${name}</span><i><b style="width:${Math.round(Math.max(0.06, Math.min(1, k)) * 100)}%"></b></i></li>`;
const drives = { fwd: 'Front-wheel drive', rwd: 'Rear-wheel drive', awd: 'Four-wheel drive' };

export function home(s: Save): string {
  const k = s.data.season,
    next =
      k && !k.done
        ? `Rally ${k.round + 1} of ${ROUNDS.length}: ${REGIONS[ROUNDS[k.round].region].name}`
        : 'Five rallies against seven rivals';
  return `<div class="home"><h1><span>Rally</span> Stages</h1><p class="lead">Ten roads. Five cars. Listen to your co-driver.</p><nav>${s.data.runs === 0 && !k ? btn('quick', '<b>Drive</b><small>Charcoal Burn, in the Pip</small>', 'big go') : ''}${btn('season', `<b>Championship</b><small>${next}</small>`, 'big' + (s.data.runs || k ? ' go' : ''))}${btn('stages', `<b>Single stage</b><small>${s.stars} of 30 stars</small>`, 'big')}${btn('garage', '<b>Garage</b><small>Choose a car and its colours</small>', 'big')}${btn('settings', '<b>Settings</b><small>Help, sound and graphics</small>', 'big')}</nav></div>`;
}
export function stages(s: Save, pick: string): string {
  const S = STAGES.find((q) => q.id === pick) ?? STAGES[0],
    t = roadMap(S),
    car = s.data.car,
    best = s.data.best[S.id]?.[car],
    any = s.bestOf(S.id),
    m = medalTimes(S.id, car),
    P = mapPath(t, 260, 220, 16),
    [sx, sy] = P.at(t.start),
    [fx, fy] = P.at(t.finish);
  let up = 0;
  for (let i = t.start + 1; i < t.finish; i++) up += Math.max(0, t.y[i] - t.y[i - 1]);
  return `${head('Single stage')}<div class="split"><div class="list" role="list">${STAGES.map((q) => {
    const b = s.bestOf(q.id);
    return btn(
      'pick:' + q.id,
      `<i class="chip ${q.region}"></i><b>${q.name}</b><small>${REGIONS[q.region].name}</small>${medal(b?.medal ?? 0)}`,
      'row' + (q === S ? ' on' : ''),
      q === S ? 'aria-current="true"' : '',
    );
  }).join('')}</div>
    <section class="card"><div class="top"><div><h3>${S.name}</h3><p>${S.blurb}</p><dl><dt>Length</dt><dd>${((t.finish - t.start) / 1000).toFixed(1)} km</dd><dt>Climb</dt><dd>${Math.round(up)} m</dd><dt>Surface</dt><dd>${surfaceText(S)}</dd><dt>Weather</dt><dd>${weatherText(S)}</dd></dl></div><svg class="plan" viewBox="0 0 260 220"><path d="${P.d}" class="edge"/><path d="${P.d}"/><circle cx="${sx}" cy="${sy}" r="6" class="s"/><rect x="${fx - 5}" y="${fy - 5}" width="10" height="10" class="f"/></svg></div>
    <ul class="targets"><li>${medal(3)}<b>${clock(m[0])}</b></li><li>${medal(2)}<b>${clock(m[1])}</b></li><li>${medal(1)}<b>${clock(m[2])}</b></li><li class="own"><span>Your best in the ${CARS[car].name}</span><b>${best ? clock(best.time) : 'none yet'}</b></li></ul>${any && any.car !== car ? `<p class="soft">Your fastest here is ${clock(any.time)} in the ${CARS[any.car].name}.</p>` : ''}
    <div class="acts">${btn('drive', 'Drive', 'go')}${btn('garage:stages', `Car: ${CARS[car].name}`)}</div></section></div>`;
}
export function garage(s: Save, id: CarId, livery: number, from: string): string {
  const C = CARS[id],
    open = s.open(id),
    L = LIVERIES[id];
  return `${head('Garage', from, `${s.stars} of 30 stars`)}<div class="garage"><div class="tabs">${[...CAR_IDS]
    .sort((a, b) => CARS[a].unlock - CARS[b].unlock)
    .map((c) =>
      btn(
        'car:' + c,
        `<b>${CARS[c].name}</b>${s.open(c) ? '' : `<small>${CARS[c].unlock} stars</small>`}`,
        (c === id ? 'on' : '') + (s.open(c) ? '' : ' shut'),
        c === id ? 'aria-current="true"' : '',
      ),
    )
    .join('')}</div>
    <section class="card slim"><h3>${C.name}</h3><p>${C.blurb}</p><p class="soft">${drives[C.drive]}, ${C.mass} kg</p><ul class="bars">${bar('Speed', (C.torque / C.mass - 0.12) / 0.36)}${bar('Grip', (C.down * 0.25 + (C.drive === 'awd' ? 0.55 : 0.3) + C.brake / 16000 + (C.mass < 1100 ? 0.08 : 0)) / 1.15)}${bar('Easy to drive', { pip: 0.95, harrow: 0.35, kestrel: 0.8, marlin: 0.25, bruin: 0.7 }[id])}${bar('Rough ground', (C.travel - 0.12) / 0.28)}</ul>
    <div class="paints">${L.map((v, i) => btn('paint:' + i, '', 'paint' + (i === livery ? ' on' : ''), `aria-label="Colours ${i + 1}" style="--a:${v.base};--b:${v.second};--c:${v.accent}"`)).join('')}</div><div class="acts">${open ? btn('choose', 'Use this car', 'go') : `<p class="lock">Earn ${C.unlock - s.stars} more ${C.unlock - s.stars === 1 ? 'star' : 'stars'} in single stages to open this car.</p>`}</div></section></div>`;
}
const seg = (key: string, now: string, items: [string, string][]) =>
  `<div class="seg" role="group">${items.map(([v, t]) => btn(`set:${key}:${v}`, t, v === now ? 'on' : '', `aria-pressed="${v === now}"`)).join('')}</div>`;
export function settings(s: Save, back: string): string {
  const o = s.data.settings,
    line = (t: string, c: string, note = '') =>
      `<div class="opt"><div><b>${t}</b>${note ? `<small>${note}</small>` : ''}</div>${c}</div>`,
    yes: [string, string][] = [
      ['true', 'On'],
      ['false', 'Off'],
    ];
  return `${head('Settings', back)}<div class="prefs"><div class="card set">${line(
    'Driving help',
    seg('help', o.help, [
      ['full', 'Full'],
      ['some', 'Some'],
      ['none', 'None'],
    ]),
    HELP[o.help].note,
  )}${line(
    'Gears',
    seg('gears', o.gears, [
      ['auto', 'Automatic'],
      ['manual', 'Manual'],
    ]),
    o.gears === 'manual' ? 'E shifts up and Q shifts down.' : '',
  )}${line(
    'Notes come',
    seg('ahead', String(o.ahead), [
      ['0.3', 'Late'],
      ['1', 'Normal'],
      ['1.9', 'Early'],
    ]),
  )}${line('Co-driver voice', seg('voice', String(o.voice), yes), 'Uses a voice already on your device.')}${line(
    'Sound',
    seg('volume', String(o.volume), [
      ['0', 'Off'],
      ['0.35', 'Low'],
      ['0.7', 'Medium'],
      ['1', 'High'],
    ]),
  )}${line(
    'Menu music',
    seg('music', String(o.music), [
      ['0', 'Off'],
      ['0.5', 'Low'],
      ['1', 'High'],
    ]),
  )}${line(
    'Graphics',
    seg('quality', o.quality, [
      ['auto', 'Automatic'],
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
    ]),
  )}${line('Ghost of your best run', seg('ghost', String(o.ghost), yes))}${line('Camera shake', seg('shake', String(o.shake), yes))}${line(
    'Speed',
    seg('units', o.units, [
      ['kmh', 'km/h'],
      ['mph', 'mph'],
    ]),
  )}${line(
    'Keyboard steering',
    seg('steer', String(o.steer), [
      ['0.7', 'Slow'],
      ['1', 'Normal'],
      ['1.4', 'Quick'],
    ]),
  )}</div>
    <div class="card keys"><h3>Controls</h3><dl><dt>W S or ↑ ↓</dt><dd>Throttle and brake</dd><dt>A D or ← →</dt><dd>Steer</dd><dt>Space</dt><dd>Handbrake</dd><dt>R</dt><dd>Back on the road, +5 s</dd><dt>Backspace</dt><dd>Restart the stage</dd><dt>C</dt><dd>Change view</dd><dt>F</dt><dd>Photo mode</dd><dt>M</dt><dd>Mute</dd><dt>Esc or P</dt><dd>Pause</dd></dl><p class="soft">Gamepad: right trigger to go, left trigger to stop, A handbrake, B recover, Y view.</p><h3>Co-driver</h3><dl><dt>1 to 6</dt><dd>Very slow to nearly flat out</dd><dt>HP</dt><dd>Hairpin</dd><dt>into</dt><dd>The next corner follows at once</dd><dt>!</dt><dd>Take care, harder than it looks</dd><dt>⌒</dt><dd>Crest: you cannot see over it</dd></dl>${btn('wipe', 'Erase all progress', 'plain')}</div></div>`;
}
export const pause = (season: boolean, S: Stage) =>
  `<div class="box"><h2>Paused</h2><p>${S.name}</p>${btn('resume', 'Carry on', 'go')}${season ? '' : btn('retry', 'Start again')}${btn('photo', 'Photo mode')}${btn('settings:pause', 'Settings')}${season ? btn('retire', 'Retire from this stage') : ''}${btn('quit', season ? 'Leave (this stage starts again later)' : 'Leave the stage')}</div>`;
export interface Outcome {
  S: Stage;
  car: CarId;
  time: number;
  penalty: number;
  /** The real time, when it was slower than a season stage can count for. */ capped: number;
  /** Gave up on a championship stage. */ retired: boolean;
  splits: number[];
  medal: number;
  record: boolean;
  before: number | null;
  opened: CarId[];
  season: Season | null;
  rows: { name: string; time: number; me: boolean; color: string }[];
  ended: boolean;
}
export function result(o: Outcome): string {
  const m = medalTimes(o.S.id, o.car),
    names = ['Finished', 'Bronze', 'Silver', 'Gold'],
    next = o.medal < 3 ? m[2 - o.medal] : 0;
  const body = o.season
    ? `<ol class="table">${o.rows.map((r, i) => `<li class="${r.me ? 'me' : ''}"><span>${i + 1}</span><i style="background:${r.color}"></i><b>${r.name}</b><em>${i ? delta(r.time - o.rows[0].time) : clock(r.time)}</em></li>`).join('')}</ol>`
    : `<ul class="targets">${[3, 2, 1].map((k) => `<li class="${o.medal >= k ? 'got' : ''}">${medal(k)}<b>${clock(m[3 - k])}</b></li>`).join('')}</ul><p>${o.record ? (o.before === null ? 'Your first time here.' : `A new best, ${Math.abs(o.time - o.before).toFixed(2)} s faster.`) : `${(o.time - o.before!).toFixed(2)} s off your best.`} ${next ? `${(o.time - next).toFixed(2)} s from ${names[o.medal + 1].toLowerCase()}.` : ''}</p>`;
  return `<div class="box wide"><h2>${o.season ? `Stage ${o.ended ? 2 : 1}: ${placeText(o.rows.findIndex((r) => r.me) + 1)}` : names[o.medal]}</h2><p>${o.S.name} in the ${CARS[o.car].name}</p>${o.retired ? '<p class="soft">Retired. You are given the slowest time plus one minute.</p>' : o.capped ? `<p class="soft">You took ${clock(o.capped)}. No stage counts for more than the slowest rival plus one minute.</p>` : ''}<p class="time">${clock(o.time)}</p>${o.penalty ? `<p class="soft">Includes ${o.penalty} s for getting back on the road.</p>` : ''}${body}${o.opened.map((c) => `<p class="news">New car: the ${CARS[c].name} is in your garage.</p>`).join('')}<div class="acts">${o.season ? btn('continue', o.ended ? 'Rally result' : 'To service', 'go') : btn('retry', 'Again', 'go') + (o.medal ? btn('nextstage', 'Next stage') : '')}${btn('replay', 'Watch replay')}${o.season ? '' : btn('stages', 'All stages')}</div></div>`;
}
export const placeText = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
export function seasonStart(s: Save, level: string): string {
  return `${head('Championship')}<div class="card set"><h3>Five rallies, ten stages</h3><p>Each rally has two stages. Your times are added together, and damage stays with the car until you mend it at service. If it is too broken to drive, retire from the pause menu and carry on with the next stage.</p><p>The quickest driver over each rally earns 25 points, then 18, 15, 12, 10, 8, 6 and 4. Most points after five rallies wins. Leaving a stage early starts that stage again.</p><p>You will drive the <b>${CARS[s.data.car].name}</b>. The seven rivals use the same class of car, so any car can win.</p><div class="levels">${Object.entries(
    LEVELS,
  )
    .map(([k, l]) =>
      btn(
        'level:' + k,
        `<b>${l.name}</b><small>${l.note}</small>${s.data.titles[k] ? `<em>Best finish: ${placeText(s.data.titles[k])}</em>` : ''}`,
        'big' + (k === level ? ' on' : ''),
        `aria-pressed="${k === level}"`,
      ),
    )
    .join(
      '',
    )}</div><div class="acts">${btn('newseason', 'Start the season', 'go')}${btn('garage:season', 'Change car')}</div></div>`;
}
const who = (i: number) => (i ? RIVALS[i - 1].name : 'You'),
  hue = (i: number) => (i ? RIVALS[i - 1].color : '#1f2f55');
export function seasonHub(s: Season): string {
  const S = stageOf(s),
    R = ROUNDS[s.round];
  return `${head('Championship')}<div class="split season"><section class="card"><h3>Rally ${s.round + 1}: ${REGIONS[R.region].name}</h3><p>${REGIONS[R.region].blurb}</p><ol class="legs">${R.stages
    .map((id, i) => {
      const q = STAGES.find((x) => x.id === id)!;
      return `<li class="${i === s.leg ? 'on' : i < s.leg ? 'done' : ''}"><i class="chip ${q.region}"></i><b>${q.name}</b><small>${surfaceText(q)}. ${weatherText(q)}.</small></li>`;
    })
    .join(
      '',
    )}</ol>${s.leg && s.times.length ? `<p>After stage 1 you are ${placeText(1 + s.times[0].filter((t) => t < s.times[0][0]).length)}, ${delta(s.times[0][0] - Math.min(...s.times[0].slice(1)))} s to the quickest rival.</p>` : ''}<div class="acts">${btn('driveseason', `Drive ${S.name}`, 'go')}${btn('endseason', 'Give up this season')}</div></section>${table(s)}</div>`;
}
const table = (s: Season) =>
  `<section class="card"><h3>Standings</h3><ol class="table">${standings(s)
    .map(
      (i, n) =>
        `<li class="${i ? '' : 'me'}"><span>${s.history.length ? n + 1 : ''}</span><i style="background:${hue(i)}"></i><b>${who(i)}</b><em>${s.points[i]}</em></li>`,
    )
    .join(
      '',
    )}</ol><p class="soft">${LEVELS[s.level].name} rivals. ${s.history.length ? `After ${s.history.length} of ${ROUNDS.length} rallies.` : 'Points come at the end of each rally.'}</p></section>`;
export function serviceScreen(s: Season, parts: (keyof Wear)[]): string {
  const w = s.wear,
    after = service(w, parts),
    used = Math.min(
      SERVICE,
      parts.reduce((a, k) => a + cost(k, w), 0),
    ),
    names = {
      engine: ['Engine', 'Wear costs power'],
      steering: ['Steering', 'Wear makes it wander'],
      suspension: ['Suspension', 'Wear makes it soft'],
      body: ['Bodywork', 'Only looks'],
    } as const,
    all = (Object.keys(names) as (keyof Wear)[]).filter((k) => w[k] > 0.02);
  return `${head('Service', 'home')}<div class="card set"><h3>${SERVICE} minutes before the next stage</h3><p>${all.length ? 'Pick what to mend, most important first.' : 'The car came back clean. Nothing to mend.'}</p>${all.map((k) => `<div class="opt"><div><b>${names[k][0]}</b><small>${Math.round((1 - after[k]) * 100)}% good. ${names[k][1]}</small></div><i class="health"><b style="width:${(1 - w[k]) * 100}%"></b><u style="left:${(1 - w[k]) * 100}%;width:${(w[k] - after[k]) * 100}%"></u></i>${btn('mend:' + k, parts.includes(k) ? `Mending (${parts.indexOf(k) + 1})` : used >= SERVICE ? 'No time left' : `Mend, ${cost(k, w)} min`, parts.includes(k) ? 'on' : '', `aria-pressed="${parts.includes(k)}"`)}</div>`).join('')}<p>${used} of ${SERVICE} minutes used.${parts.length && parts.reduce((a, k) => a + cost(k, w), 0) > SERVICE ? ' The last job will only be part done.' : ''}</p><div class="acts">${btn('serviced', 'On to the next stage', 'go')}</div></div>`;
}
export function rallyEnd(s: Season): string {
  const h = s.history[s.history.length - 1],
    me = h.order.indexOf(0) + 1;
  return `${head(`${REGIONS[h.region].name}: ${placeText(me)}`, 'home')}<div class="split season"><section class="card"><h3>Rally result</h3><ol class="table">${h.order.map((i, n) => `<li class="${i ? '' : 'me'}"><span>${n + 1}</span><i style="background:${hue(i)}"></i><b>${who(i)}</b><em>${n ? delta(h.totals[i] - h.totals[h.order[0]]) : clock(h.totals[i])}</em><u>+${POINTS[n]}</u></li>`).join('')}</ol><div class="acts">${btn(s.done ? 'finale' : 'hub', s.done ? 'Final standings' : 'Next rally', 'go')}</div></section>${table(s)}</div>`;
}
export function finale(s: Season): string {
  const p = standings(s).indexOf(0) + 1;
  return `<div class="box wide"><h2>${p === 1 ? 'Champion' : `${placeText(p)} in the championship`}</h2><p>${p === 1 ? 'Nobody was quicker over the season.' : p <= 3 ? 'On the podium after ten stages.' : 'A season of hard roads. The next one starts level.'}</p>${table(s)}<div class="acts">${btn('season', 'New season', 'go')}${btn('home', 'Home')}</div></div>`;
}
export const replayBar = (len: number) =>
  `<div class="replay">${btn('play', 'Pause')}<input type="range" min="0" max="${len.toFixed(2)}" step="0.05" value="0" aria-label="Place in the replay">${btn('slow', '1×')}${btn('cam', 'Camera: trackside')}${btn('photo', 'Photo')}${btn('endreplay', 'Done', 'go')}</div>`;
export const photoBar = () =>
  `<div class="replay photo"><span>Drag to turn, scroll or pinch to move closer</span>${btn('zoomout', '−', '', 'aria-label="Further away"')}${btn('zoomin', '+', '', 'aria-label="Closer"')}${btn('savephoto', 'Save picture', 'go')}${btn('endphoto', 'Done')}</div>`;
void SURFACES;
