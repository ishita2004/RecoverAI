/** Paints one picture of the valley: the sky, the land from far to near, the road and everything on it. */
import type { Moment } from '../engine/film';
import { clamp, css, depthOf, fade, haze, hex, lookAt, mix, mixRgb, pane, shape, sheetOf, soft, toScreen, type Eye, type P3, type Rgb, type Sheet } from '../engine/space';
import { BLOCK, COLUMNS, gateZ, inHill, LAKE, lakeAt, props, roadX, roadY, ROW, rowOf, ROWS, rows, START, STOPS, TUNNEL } from './land';
import { lightAt, type Day } from './light';
import { lotRows, scan } from './lot';
import { LANE, onRoad, road } from './road';
import { GATE_PART, MISSED, TRUST, viewAt } from './shots';
import { drawSky } from './sky';
import { DARK, lampOf, shadow, type Lamp, type Place } from './solid';
import { BALLOONS, HAY, stamp, TREES, type Pen } from './stamps';
import { drawCar, drawGate, drawHouse, drawMill, drawSignal, drawToken, drawTruck, INK, MINT, ORANGE, SUN, WHITE } from './things';
import { mouth, tunnel } from './tunnel';
import { barrier, page, WORKS, type Show } from './works';

export interface Frame extends Moment { /** How far the search over the old claims is, 0 to 1. */ lot: number }
export const HIT_AT = 1.6, NAMES = ['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect'];
/** The colour of each agent, from mint to orange: light, normal and strong. */
export const TONES = [['#d3f5e9', '#7fd3bb', '#1f7a69'], ['#d9f5dc', '#93d9b0', '#2b7d55'], ['#eef4bb', '#bfe08f', '#557a26'], ['#fff3bf', '#f8db76', '#8a6410'], ['#ffe7b8', '#ffc076', '#9a5614'], ['#ffdca0', '#ff9f66', '#b0480f']];
const COLOURS = TONES.map((t) => hex(t[1])), POLLEN = 46, rand = (n: number) => { const v = Math.sin(n * 57.3 + 4.7) * 43758.5453; return v - Math.floor(v); };
/** Everything that depends only on the moment: the camera, the light and where the car is. */
export function sceneAt(s: Frame, w: number, h: number) {
  const small = w < 900, view = viewAt(s.part, small), since = s.crash - HIT_AT, hero = clamp(1 - s.part * 1.6), above = clamp(1 - Math.abs(s.part - 2)), lot = clamp(1 - Math.abs(s.part - MISSED));
  const pushed = since > 0 ? 1.7 * (1 - Math.exp(-since * 3.4)) * hero : 0, carZ = view.car + pushed, shake = since > 0 && since < 1.2 ? Math.exp(-since * 4.6) * hero * 0.32 : 0, high = 1 + above * 13 + lot * 5, sway = 1 - hero * 0.5;
  const flat = Math.hypot(view.way[0], view.way[2]), sin = view.way[0] / flat, cos = view.way[2] / flat, reach = 19.5 + above * 460 + lot * 100, goal = view.at.map((v, i) => v + view.way[i] * reach) as P3;
  const aside = s.look[0] * 0.6 * high + (Math.sin(s.time * 0.43) * 0.05 + Math.sin(since * 61) * shake) * sway, at: P3 = [view.at[0] + aside * cos, view.at[1] - s.look[1] * 0.28 * high + Math.sin(s.time * 0.6) * 0.03 + Math.cos(since * 73) * shake, view.at[2] - aside * sin];
  const eye = lookAt(at, goal, { f: (small ? w * 1.22 : Math.min(h * 1.3, w * 0.69)) * view.lens, cx: w * view.cx, cy: h * view.cy, w, h });
  const big = (z: number) => 1 + above * above * clamp((z - at[2]) / 330, 0.6, 2.4);
  return { view, eye, small, since, hero, above, lot, carZ, big, inside: at[2] > TUNNEL.from && at[2] < TUNNEL.to - 0.6 };
}
type Scene = ReturnType<typeof sceneAt>;
{ // Behind the first text there are only low trees, so it can be read well.
  const { eye } = sceneAt({ part: 0, time: 0, crash: 99, work: [], look: [0, 0], speed: 0, lot: 1 }, 1280, 680);
  props.forEach((row, k) => { props[k] = row.filter((p) => { const q = toScreen(eye, p.x, p.y + p.size * (p.kind === 'house' ? 0.8 : 1), p.z); return !q || q.x > 700 || q.x < -80 || q.y > 412; }); });
}

/** Where the names of the rings are when they are seen from above. The page writes them there as real text. */
export function namesAt(s: Frame, w: number, h: number) {
  const { eye, big, above } = sceneAt(s, w, h), show = soft(0.5, 0.9, above);
  return NAMES.map((_, i) => {
    const z = gateZ(i), q = show > 0 ? toScreen(eye, roadX(z), roadY(z) + 4.6 * big(z), z) : null, left = i % 2 === 1;
    return q && { x: q.x + (left ? -1 : 1) * (q.m * 6.3 * big(z) + 10), y: q.y, left, show: show * soft(1.32 + i * 0.08, 1.55 + i * 0.08, s.part) };
  });
}

interface Thing { z: number; draw: () => void }

export function paint(c: Pen, s: Frame, v: { w: number; h: number; l: number; r: number; k?: number }) {
  const { w, h } = v, scene = sceneAt(s, w, h), { view, eye, since, hero, above, carZ, inside } = scene, L = lightAt(view.hour), lamp = lampOf(eye, L), cam = eye.at[2];
  pane.l = v.l; pane.r = v.r; pane.h = h; pane.k = v.k ?? 1; c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  const d: Day = { L, lamp, fog: (far) => Math.min(0.985, 1 - Math.exp(-((Math.max(0, far - 14) / (view.far * (0.5 + 0.45 * above))) ** 1.6))), carZ, time: s.time, lot: s.lot, quiet: clamp(1 - Math.abs(s.part - TRUST) * 1.6), rough: soft(30, 110, Math.abs(s.speed)), high: soft(20, 50, eye.at[1]) * above, route: above > 0.05 ? mix(carZ, gateZ(STOPS - 1), soft(1.35, 2, s.part) * soft(2.8, 2.4, s.part)) : 0 };
  const things: Thing[] = [], add = (z: number, draw: () => void) => { things.push({ z, draw }); };
  addAccident(add, c, s, scene, lamp); addCar(add, c, s, scene, lamp); addGates(add, c, s, scene, d); addAir(add, c, s, scene, d);
  things.sort((a, b) => b.z - a.z);

  const world = () => {
    drawSky(c, eye, L, { hour: view.hour, sun: view.sun, sunAt: view.sunAt, coin: view.coin, time: s.time });
    // From far to near: a strip of land, its road, then what stands on it.
    const last = clamp(Math.floor((cam - START) / ROW), 0, ROWS - 1), sideways = Math.abs(eye.ahead[0]) > 0.45, full = (above > 0.3 ? 430 : 190) * mix(1, 0.6, d.rough); let t = 0;
    if (sideways) for (let k = Math.max(0, last - 26); k < last; k++) piece(c, eye, k, k + 1, d, cam - rows[k].z); // The camera looks to the side, so the land behind it is also seen.
    let k = Math.min(ROWS - 1, Math.floor((cam + view.far - START) / ROW)); k -= k % 4;
    const end = inside ? rowOf(TUNNEL.to) : last;
    while (k > end) {
      const dist = rows[k].z - cam, step = dist > full * 2.1 && k % 4 === 0 ? 4 : dist > full && k % 2 === 0 ? 2 : 1, next = Math.max(end, k - step);
      piece(c, eye, k, next, d, dist);
      if (!sideways) for (; t < things.length && things[t].z >= rows[next].z; t++) if (!inHill(things[t].z)) things[t].draw();
      if (rows[next].z === TUNNEL.from && !inside) mouth(c, eye, d, () => things.forEach((x) => { if (inHill(x.z)) x.draw(); }));
      k = next;
    }
    if (!inside) for (; t < things.length; t++) if (!inHill(things[t].z) && (sideways || things[t].z > cam - 12)) things[t].draw();
  };
  if (inside) tunnel(c, eye, d, world, () => things.forEach((x) => { if (inHill(x.z)) x.draw(); })); else world();

  pollen(c, scene, s);
  if (since > 0 && since < 0.4 && hero > 0.5) { const q = toScreen(eye, LANE, 1.1, view.car - 2); if (q) haze(c, q.x, q.y, eye.f * 0.7, WHITE, Math.exp(-since * 9)); }
  veil(c, scene, w, h, d.quiet);
}

/** Bright mist behind the text, so it can be read as on any other page. It is strongest in the middle, so the sky and the fields can still be seen around the text. */
const MIST: Rgb = hex('#f6f8f4'), mists: Sheet[] = [];
function mist(left: boolean): Sheet {
  const n = left ? 0 : 1; if (mists[n]) return mists[n];
  const W = 80, H = 50, sheet = sheetOf(W, H), d = sheet.getContext('2d') as Pen;
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { const u = left ? (x + 0.5) / W : 1 - (x + 0.5) / W, v = (y + 0.5) / H; d.fillStyle = css(MIST, 0.9 * (1 - soft(0.44, 0.98, u)) * mix(0.62, 1, soft(0, 0.24, v)) * mix(0.72, 1, soft(1, 0.86, v))); d.fillRect(x, y, 1, 1); }
  return (mists[n] = sheet);
}
function veil(c: Pen, { view, small, inside }: Scene, w: number, h: number, quiet: number) {
  const power = inside ? (small ? soft(0, 0.6, quiet) : 0) : Math.abs(view.veil), left = view.veil < 0, tone = inside ? INK : MIST; if (power < 0.01) return;
  if (small) { fade(c, 0, h * 0.34, w, h * 0.2, false, 2, (t) => css(tone, 0.985 * power * soft(0, 1, t))); c.fillStyle = css(tone, 0.985 * power); c.fillRect(0, Math.round(h * 0.54 * pane.k) / pane.k, w, h); return; }
  c.globalAlpha = power; c.drawImage(mist(left), left ? 0 : w * 0.34, 0, w * 0.66, h); c.globalAlpha = 1;
}

function addAccident(add: (z: number, draw: () => void) => void, c: Pen, s: Frame, { view, eye, since, hero }: Scene, lamp: Lamp) {
  if (s.part < 1.4) add(15.4, () => drawSignal(c, eye, { x: -6.6, y: 0, z: 12.4, turn: -0.95 }, soft(0.05, 0.16, s.part), lamp, 1.08));
  if (s.part > 1.2) return;
  const front = since < 0 ? view.car - 2.2 + since * 24 : view.car - 2.3 + 1.15 * (1 - Math.exp(-since * 3.4)), z = hero < 1 ? 4.85 : front; // It does not brake before it hits.
  add((hero < 1 ? 6 : view.car) - 6, () => drawTruck(c, eye, { x: LANE, y: 0, z, turn: 0 }, lamp));
  if (since > 0 && hero > 0) add(-60, () => { // A star where they hit, as in a comic.
    const q = toScreen(eye, LANE + 0.9, 1.25, z + 0.15); if (!q) return; const r = q.m * (since < 0.1 ? 1.75 * since / 0.1 : mix(0.98, 1.75, Math.exp(-(since - 0.1) * 5))) * hero, star = (k: number, tone: string) => { c.beginPath(); for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2 + 0.15, o = r * k * (i % 2 ? 0.52 : 0.86 + 0.22 * rand(i + 3)); c.lineTo(q.x + Math.cos(a) * o, q.y + Math.sin(a) * o); } c.closePath(); c.fillStyle = tone; c.fill(); };
    if (since < 0.7) for (let i = 0; i < 12; i++) { const a = -0.3 - (i / 12) * 2.6, far = q.m * (0.8 + since * (4.5 + 5 * rand(i))), y = q.y + Math.sin(a) * far + q.m * 9 * since * since; c.globalAlpha = 1 - soft(0.35, 0.7, since); c.fillStyle = css([MINT, ORANGE, SUN][i % 3]); c.fillRect(q.x + Math.cos(a) * far, y, q.m * 0.16, q.m * 0.16); c.globalAlpha = 1; }
    star(1.24, '#fff'); star(1, '#ffe58a');
  });
}

function addCar(add: (z: number, draw: () => void) => void, c: Pen, s: Frame, { view, eye, since, hero, carZ, above }: Scene, lamp: Lamp) {
  const me = onRoad(carZ, LANE), place = { ...me, turn: me.turn + (since > 0 ? -0.05 * hero * (1 - Math.exp(-since * 5)) : 0) };
  add(carZ, () => drawCar(c, eye, { place, brake: hero > 0.7 ? 1 : 0.2, hazard: since > 0.35 && hero > 0 && Math.sin(since * 8) > -0.1 ? hero : 0, beam: 0.55 * soft(TUNNEL.from - 16, TUNNEL.from + 14, carZ) * soft(TUNNEL.to + 8, TUNNEL.to - 14, carZ) }, lamp));
  // The missing money. It jumps out when the truck hits, and then it stands on the roof.
  const out = hero > 0 && s.crash < 99 ? clamp((since - 0.5) / 1) : 1; if (out <= 0) return;
  add(carZ - 0.02, () => {
    const q = toScreen(eye, place.x, place.y + 2.42 + Math.sin(s.time * 1.8) * 0.05, place.z - 0.3); if (!q) return;
    const got = s.work.reduce((a, b) => a + b, 0) / STOPS, up = (1 - out) ** 2 * 0 + Math.sin(out * Math.PI) * q.m * 2.4 * (1 - out * 0.4), size = out < 1 ? soft(0, 0.3, out) * (1 + 0.8 * Math.sin(out * Math.PI)) : 1, gold = soft(0.55, 0.9, s.work[STOPS - 1]);
    if (out > 0.92) { c.strokeStyle = css(hex('#5b7a6d')); c.lineWidth = Math.max(1, q.m * 0.07); c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(q.x, q.y + q.m * 0.86); c.stroke(); }
    drawToken(c, q.x, q.y - up, q.m * 0.5 * size * (1 + above * 5), got, gold, out < 1 ? Math.max(0.15, Math.abs(Math.cos(out * Math.PI * 2))) : 1);
  });
  void view;
}

function addGates(add: (z: number, draw: () => void) => void, c: Pen, s: Frame, { eye, above, big, view }: Scene, d: Day) {
  const cam = eye.at[2], { lamp } = d;
  for (let i = 0; i < STOPS; i++) {
    const z = gateZ(i), far = z - cam; if (far < 0.8 || far > view.far) continue;
    const mine = s.part - GATE_PART - i, o: Place = { x: roadX(z), y: roadY(z), z, turn: 0 }, here = clamp(1 - Math.abs(mine) * 2.6), f = d.fog(far) * (above > 0.3 ? 0.4 : 0.85);
    const done = above > 0.05 ? Math.max(soft(1.15 + i * 0.09, 1.5 + i * 0.09, s.part) * soft(2.8, 2.35, s.part), s.work[i]) : s.work[i], close = above > 0.05 ? 1 : soft(1.2, 7, far);
    add(z, () => drawGate(c, eye, o, COLOURS[i], done, lamp, big(z), f, close, 1 + above * 0.75));
    if (here > 0.01) add(z + (i ? 0.1 : -0.1), () => { c.save(); c.globalAlpha = here; WORKS[i]({ c, e: eye, o, tone: COLOURS[i], done: s.work[i], time: s.time, lamp } satisfies Show); c.restore(); });
    if (above < 0.2) add(z - 1.2, () => drawSignal(c, eye, { ...onRoad(z - 1.2, i % 2 ? 7.2 : -7.2), turn: i % 2 ? 0.12 : -0.12 }, soft(0.94, 1, s.work[i]), lamp, 0.62, f));
    if (i === 1 && far < 90) add(z - 3.2, () => barrier(c, eye, { ...onRoad(z - 3.2, 0), turn: 0 }, soft(0.72, 0.98, s.work[1]), lamp));
  }
}

/** Balloons over the valley, boats on the lake, birds, and the papers of the problem. */
/** The balloons, and in which parts of the film each of them can be seen. So none is behind a text or a ring. */
export const FLOAT: { at: P3; high: number; kind: number; from: number; to: number }[] = [
  { at: [-150, 50, 66], high: 30, kind: 0, from: 0, to: 0 }, { at: [-330, 106, 66], high: 32, kind: 1, from: 0, to: 0 }, { at: [58, 66, 330], high: 27, kind: 0, from: 1, to: 2 },
  { at: [-86, 76, 550], high: 27, kind: 1, from: 2, to: 3 }, { at: [118, 60, 760], high: 28, kind: 2, from: 2, to: 2 }, { at: [-70, 66, 1010], high: 26, kind: 0, from: 2, to: 2 }, { at: [326, 98, 803], high: 28, kind: 2, from: 4, to: 4 },
  { at: [118, 60, 760], high: 28, kind: 2, from: 5, to: 5 }, { at: [283, 82, 1010], high: 28, kind: 1, from: 6, to: 6 }, { at: [-55, 45, 1010], high: 21, kind: 2, from: 7, to: 7 }, { at: [92, 54, 1560], high: 26, kind: 1, from: 8, to: 8 },
  { at: [-330, 26, 1880], high: 32, kind: 0, from: 10, to: 10 }, { at: [-150, 88, 1960], high: 34, kind: 0, from: 11, to: 11 }, { at: [150, 84, 2020], high: 32, kind: 2, from: 11, to: 11 },
];
function addAir(add: (z: number, draw: () => void) => void, c: Pen, s: Frame, { eye, above }: Scene, d: Day) {
  const cam = eye.at[2];
  FLOAT.forEach(({ at: [x, y, z], high, kind, from, to }, i) => {
    const show = soft(from - 0.45, from - 0.15, s.part) * soft(to + 0.45, to + 0.15, s.part); if (show < 0.02 || z < cam + 6 && Math.abs(eye.ahead[0]) < 0.45) return;
    add(z, () => { const q = toScreen(eye, x + Math.sin(s.time * 0.05 + i) * 8, y + Math.sin(s.time * 0.21 + i * 2) * 1.6, z); if (q) stamp(c, BALLOONS[kind], q.x, q.y, high * q.m, show * (1 - d.fog(q.depth) * 0.72)); });
  });
  if (cam < LAKE.z + 40 && cam > LAKE.z - 420) for (let i = 0; i < 3; i++) add(LAKE.z - 26 + i * 27, () => boat(c, eye, LAKE.x - 14 + i * 13 + Math.sin(s.time * 0.05 + i * 2.1) * 22, LAKE.z - 26 + i * 27, s.time + i, d));
  if (s.part > 0.25 && s.part < 1.95) papers(add, c, eye, s, d);
  if (above < 0.5 && (cam < TUNNEL.from - 240 || cam > TUNNEL.to)) birds(add, c, eye, s, d);
}
function boat(c: Pen, e: Eye, x: number, z: number, time: number, d: Day) {
  const q = toScreen(e, x, LAKE.y, z); if (!q || q.m < 0.8) return; const m = q.m * 1.35, y = q.y + Math.sin(time * 0.9) * m * 0.08, f = d.fog(q.depth), tone = (t: Rgb) => css(mixRgb(t, d.L.fog, f)), tri = (color: string, ...p: number[]) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(q.x + p[i] * m, y - p[i + 1] * m); c.fill(); };
  c.globalAlpha = 0.4; tri(tone(WHITE), -1.7, -0.25, 0.1, -3.4, 1.5, -0.25); c.globalAlpha = 1;
  tri(tone(WHITE), -0.1, 0.9, -0.1, 7, -2.6, 1.2); tri(tone(hex('#dbeae3')), 0.15, 0.9, 0.15, 6.2, 2.3, 1.2); tri(tone(ORANGE), -2.5, 0.75, 2.6, 0.75, 1.8, -0.2, -1.9, -0.2);
}
function birds(add: (z: number, draw: () => void) => void, c: Pen, e: Eye, s: Frame, d: Day) {
  const cam = e.at[2], home = Math.abs(e.ahead[0]) > 0.45; for (let g = 0; g < 2; g++) { const t = ((s.time * (0.012 + g * 0.004) + g * 0.37) % 1) * 2 - 1;
    add(cam + (home ? -40 : 150), () => { for (let i = 0; i < 6; i++) { const row = Math.ceil(i / 2), wing = i % 2 ? 1 : -1, x = home ? -140 - g * 40 : t * 150 + row * wing * 5, z = home ? e.at[2] + 42 + t * 31 + row * wing * 4 : cam + 170 + g * 60 + row * 6, q = toScreen(e, x + (home ? row * 5 : 0), 36 + g * 9 + Math.sin(s.time * 0.8 + i) * 0.7 - row * 1.1, z); if (!q) continue;
      const w = q.m * 1.5, flap = Math.sin(s.time * 7 + i * 1.3 + g) * 0.55; c.strokeStyle = css(mixRgb(hex('#35584d'), d.L.fog, 0.25), soft(1, 0.8, Math.abs(t))); c.lineWidth = Math.max(1, w * 0.13); c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(q.x - w, q.y - w * flap); c.quadraticCurveTo(q.x - w * 0.4, q.y - w * 0.5 * Math.max(0, flap) - w * 0.15, q.x, q.y); c.quadraticCurveTo(q.x + w * 0.4, q.y - w * 0.5 * Math.max(0, flap) - w * 0.15, q.x + w, q.y - w * flap); c.stroke(); } }); }
}
/** The papers of the problem: they fly over the road, and one of them has the clue. */
function papers(add: (z: number, draw: () => void) => void, c: Pen, e: Eye, s: Frame, d: Day) {
  const show = soft(0.3, 0.8, s.part) * soft(1.95, 1.45, s.part), unit = Math.min(e.w / 1280, e.h / 680);
  for (let i = 0; i < 34; i++) {
    const clue = i === 7, z = clue ? 127 : 124 + rand(i + 5) * 96, x = roadX(z) + (clue ? 2.3 : rand(i + 15) * 22 - 15.5), y = roadY(z) + (clue ? 5 : 2.6 + rand(i + 25) * 9.4) + Math.sin(s.time * 0.5 + i) * 0.35, far = depthOf(e, x, y, z); if (far < 2.2) continue;
    const q = toScreen(e, x, y, z)!, free = q.x - q.m * 1.2 < 210 * unit ? soft(62, 90, (q.y - q.m * 1.5) / unit) : 1; if (free < 0.02) continue; // Not behind the logo.
    add(z, () => { c.save(); c.globalAlpha = show * free * soft(2.2, 7, far); page(c, e, { x, y, z, turn: Math.sin(s.time * 0.3 + i * 1.7) * (clue ? 0.22 : 0.75) }, 1.95, 2.65, d.lamp, 7, clue ? 2 : -1, clue ? 1 : 0, d.fog(far) * 0.9); c.restore(); });
  }
}

/** Small bright dots in the air. When the camera goes fast each one becomes a line, so the speed can be felt. */
function pollen(c: Pen, { eye, above, lot, inside }: Scene, s: Frame) {
  if (above > 0.6 || lot > 0.6 || inside) return;
  const long = Math.min(5, Math.abs(s.speed) * 0.045), cell = 46; c.lineCap = 'round';
  for (let i = 0; i < POLLEN; i++) {
    const z = Math.floor((eye.at[2] - rand(i) * cell) / cell + 1) * cell + rand(i) * cell, x = roadX(z) + (rand(i + 99) - 0.5) * 26 + Math.sin(s.time * 0.5 + i) * 0.5, y = roadY(z) + 0.5 + rand(i + 199) * 8 + Math.sin(s.time * 0.7 + i * 2) * 0.3, q = toScreen(eye, x, y, z); if (!q || q.x < pane.l - 80 || q.x > pane.r + 80) continue;
    const alpha = 0.85 * soft(46, 20, q.depth) * soft(1, 4, q.depth) * (1 - above), size = Math.min(2.6, q.m * 0.034), p = long > 0.25 ? toScreen(eye, x, y, z + long) : null;
    if (p) { c.strokeStyle = css(WHITE, alpha * 0.7); c.lineWidth = Math.max(0.8, size * 0.8); c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(p.x, p.y); c.stroke(); } else { c.fillStyle = css(i % 4 ? WHITE : hex('#fff0b0'), alpha); c.beginPath(); c.arc(q.x, q.y, size, 0, 7); c.fill(); }
  }
}

/** One strip of land between two rows, with everything on it. */
function piece(c: Pen, e: Eye, far: number, near: number, d: Day, dist: number) {
  const f = d.fog(dist), a = Math.min(far, near), b = Math.max(far, near), z0 = rows[a].z, z1 = rows[b].z, hill = inHill(z0) && inHill(z1);
  /** Each piece on the ground reaches about one pixel over the piece behind it, so no fine lines can be seen. */
  const over = Math.min(3, 0.05 + (dist * dist) / (e.f * Math.max(2, e.at[1])));
  strip(c, e, far, near, d, f, dist); water(c, e, z1, z0, d, f, over); if (!hill) road(c, e, z1, z0, d, f, dist, false, far < near);
  // All shadows of a strip are one flat shape.
  c.beginPath(); let any = false;
  for (let i = a; i < b; i++) for (const p of props[i]) {
    if (p.kind === 'house' || p.kind === 'mill') continue; const m = e.f / Math.max(1, depthOf(e, p.x, p.y, p.z)); if (p.size * m < mix(8, 15, d.rough)) continue;
    const r = p.size * (p.kind === 'hay' ? 0.6 : 0.31), mid = p.size * 0.42, long = p.size * 0.44, [fx, fz] = d.lamp.fall, n = m * p.size > 60 ? 14 : m * p.size > 24 ? 8 : 5; let first = true;
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2, u = mid + Math.cos(t) * long, s = Math.sin(t) * r, q = toScreen(e, p.x + fx * u - fz * s, p.y + 0.14, p.z + fz * u + fx * s); if (!q) { first = true; break; } if (first) { c.moveTo(q.x, q.y); first = false; } else c.lineTo(q.x, q.y); }
    if (!first) { c.closePath(); any = true; }
  }
  if (any) { c.fillStyle = css(DARK, 0.115 * (1 - f)); c.fill(); }
  lotRows(c, e, z1, z0, d, f, over);
  for (let i = b - 1; i >= a; i--) for (const p of props[i]) {
    const q = toScreen(e, p.x, p.y, p.z); if (!q || q.depth < 3) continue; const high = p.size * q.m; if (high < mix(2.5, 5, d.rough) || q.x + high * 1.2 < pane.l || q.x - high * 1.2 > pane.r) continue;
    if (p.kind === 'tree') stamp(c, TREES[p.look], q.x, q.y, high, 1 - f * 0.88);
    else if (p.kind === 'house') { shadow(c, e, p, [-0.5, 0.5, -0.33, 0.33], 0.6, d.lamp, 0.12 * (1 - f), p.size); drawHouse(c, e, p, p.size, p.look, d.lamp, f * 0.9); }
    else if (p.kind === 'hay') stamp(c, HAY, q.x, q.y, high, 1 - f * 0.88);
    else drawMill(c, e, p, p.size, d.time + p.turn, d.lamp, f);
  }
  scan(c, e, z1, z0, d);
}

const seen = { x: new Float32Array(COLUMNS * 2), y: new Float32Array(COLUMNS * 2) }, rim = new Float64Array(COLUMNS * 6), quad = new Float64Array(12), tone: Rgb = [0, 0, 0];
/** At both ends of the tunnel the road goes on, so there the land in the middle stays low. */
const flatRow = (k: number) => { const p = rows[k].p.slice(); for (let j = 10; j <= 11; j++) p[j * 3 + 1] = roadY(rows[k].z) - 0.07; return p; };
const IN = rowOf(TUNNEL.from + 1), OUT = rowOf(TUNNEL.to + 1), LOW_IN = flatRow(IN), LOW_OUT = flatRow(OUT);
/** The pieces of a strip from left to right. Far away, the pieces of one field are one shape. */
const FINE = BLOCK.map((_, j): [number, number] => [j, j + 1]), WHOLE = BLOCK.flatMap((b, j): [number, number][] => (b === BLOCK[j - 1] ? [] : [[j, BLOCK.lastIndexOf(b) + 1]]));
function strip(c: Pen, e: Eye, far: number, near: number, { L }: Day, f: number, dist: number) {
  const a = far === IN && near < IN ? LOW_IN : rows[far].p, b = near === OUT && far > OUT ? LOW_OUT : rows[near].p, from = Math.min(far, near), to = Math.max(far, near), N = COLUMNS, sideways = Math.abs(e.ahead[0]) > 0.45;
  /** The colour of a piece. A strip of several rows gets the colour between them. */
  const colour = (j0: number, j1: number) => { let r = 0, g = 0, l = 0; for (let k = from; k < to; k++) { const t = rows[k].tone; for (let j = j0; j < j1; j++) { r += t[j * 3]; g += t[j * 3 + 1]; l += t[j * 3 + 2]; } } const n = (to - from) * (j1 - j0); tone[0] = r / n; tone[1] = g / n; tone[2] = l / n; return css(mixRgb(mixRgb(tone, L.warm, 0.06), L.fog, f)); };
  let whole = true; const { x, y } = seen;
  for (let i = 0; i < N * 2; i++) { const p = i < N ? a : b, k = (i % N) * 3, q = toScreen(e, p[k], p[k + 1], p[k + 2]); if (!q) { whole = false; break; } x[i] = q.x; y[i] = q.y; }
  if (whole && !sideways) {
    for (const [g, h] of dist > 120 ? WHOLE : FINE) {
      let l = 1e9, r = -1e9, top = 1e9; for (let j = g; j <= h; j++) { l = Math.min(l, x[j], x[j + N]); r = Math.max(r, x[j], x[j + N]); top = Math.min(top, y[j], y[j + N]); } if (r < pane.l || l > pane.r || top > pane.h) continue;
      // Each piece reaches a little under the next one on the right and the next strip below, so no thin gaps can be seen between them.
      c.beginPath(); c.moveTo(x[g], y[g]); for (let j = g + 1; j <= h; j++) c.lineTo(x[j], y[j]); c.lineTo(x[h] + 0.8, y[h]); c.lineTo(x[h + N] + 0.8, y[h + N] + 0.9); for (let j = h; j >= g; j--) c.lineTo(x[j + N], y[j + N] + 0.9); c.closePath(); c.fillStyle = colour(g, h); c.fill();
    }
    return;
  }
  // Close to the camera, or when it looks to the side: from both sides to the camera.
  if (whole) { const n = N * 3; for (let i = 0; i < n; i += 3) { rim[i] = a[i]; rim[i + 1] = a[i + 1]; rim[i + 2] = a[i + 2]; const k = n - 3 - i; rim[n + i] = b[k]; rim[n + i + 1] = b[k + 1]; rim[n + i + 2] = b[k + 2]; } if (!shape(c, e, rim)) return; c.fillStyle = colour(10, 11); c.fill(); }
  const one = (j: number) => { const i = j * 3; quad[0] = a[i]; quad[1] = a[i + 1]; quad[2] = a[i + 2]; quad[3] = a[i + 3]; quad[4] = a[i + 4]; quad[5] = a[i + 5]; quad[6] = b[i + 3]; quad[7] = b[i + 4]; quad[8] = b[i + 5]; quad[9] = b[i]; quad[10] = b[i + 1]; quad[11] = b[i + 2]; if (shape(c, e, quad)) { c.fillStyle = c.strokeStyle = colour(j, j + 1); c.fill(); if (!whole) { c.lineWidth = 1; c.stroke(); } } };
  let mid = 0; while (mid < N - 1 && a[(mid + 1) * 3] < e.at[0]) mid++;
  for (let j = 0; j < mid; j++) one(j); for (let j = N - 2; j >= mid; j--) one(j);
}

/** The shores of the lake, every 2.5 metres. */
const SHORE = 2.5, shores: [number, number][] = Array.from({ length: Math.ceil((LAKE.rz * 2.6) / SHORE) }, (_, i) => { const z = LAKE.z - LAKE.rz * 1.3 + i * SHORE, edge = (way: number) => { if (lakeAt(LAKE.x, z) >= 1) return LAKE.x; let a = 0, b = 110; for (let n = 0; n < 14; n++) { const m = (a + b) / 2; if (lakeAt(LAKE.x + way * m, z) < 1) a = m; else b = m; } return LAKE.x + way * a; }; return [edge(-1), edge(1)]; });
function water(c: Pen, e: Eye, z1: number, z0: number, { L, time }: Day, f: number, over: number) {
  const first = LAKE.z - LAKE.rz * 1.3, a = Math.max(0, Math.floor((z0 - first) / SHORE)), b = Math.min(shores.length - 1, Math.ceil((z1 - first) / SHORE)); if (b <= a || z0 > LAKE.z + LAKE.rz * 1.3 || z1 < first) return;
  for (const [more, up] of [[2.2, 0.02], [0, 0.06]] as const) for (let i = b - 1; i >= a; i--) {
    const [l0, r0] = shores[i], [l1, r1] = shores[i + 1]; if (r0 - l0 < 0.5 && r1 - l1 < 0.5) continue; const za = first + i * SHORE, zb = za + SHORE + over, y = LAKE.y + up, deep = soft(20, 190, za - e.at[2]);
    if (shape(c, e, [l1 - more, y, zb, r1 + more, y, zb, r0 + more, y, za, l0 - more, y, za])) { c.fillStyle = css(mixRgb(more ? hex('#f6f3dd') : mixRgb(hex('#8fd6c6'), hex('#e4f6ef'), deep), L.fog, f * 0.8)); c.fill(); }
    if (!more) for (let n = 0; n < 2; n++) { const t = rand(i * 7 + n), x = mix(l0 + 6, r0 - 6, (t + time * 0.004) % 1), q = toScreen(e, x, y, za + 1), on = Math.sin(time * 1.3 + i * 2.7 + n * 4) * 0.5 + 0.5; if (q && r0 - l0 > 14 && q.x > pane.l - 30 && q.x < pane.r + 30) { c.fillStyle = css(WHITE, 0.75 * on); const w = q.m * (1.4 + 2.4 * t); c.fillRect(q.x - w / 2, q.y, w, Math.max(1, q.m * 0.09)); } }
  }
}
