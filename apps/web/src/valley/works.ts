/** What each agent shows inside its ring. `done` goes from 0 to 1 while the agent works. No example claim here, only the kind of work. */
import { css, haze, hex, mix, mixRgb, shape, soft, toScreen, wire, type Eye, type P3, type Rgb } from '../engine/space';
import { box, plate, put, rect, solid, type Face, type Lamp, type Place } from './solid';
import type { Pen } from './stamps';
import { goldCoin, GREEN, INK, MINT, ORANGE, rupee, SMALL_CAR, SMALL_TRUCK, TEAL, WHITE } from './things';

export interface Show { c: Pen; e: Eye; /** The middle of the road below the ring. */ o: Place; tone: Rgb; done: number; time: number; lamp: Lamp }
const LINE = hex('#cbd8d1'), PAPER = hex('#fdfefd'), SOFT = hex('#e3ece7');
const line = (c: Pen, e: Eye, p: number[], width: number, color: Rgb, alpha = 1, close = false) => { c.beginPath(); const m = wire(c, e, p, close); c.lineCap = c.lineJoin = 'round'; c.lineWidth = Math.max(0.8, width * m); c.strokeStyle = css(color, alpha); c.stroke(); };
const fill = (c: Pen, e: Eye, p: number[], color: Rgb, alpha = 1) => { if (shape(c, e, p)) { c.fillStyle = css(color, alpha); c.fill(); } };
/** The first part of a line, for a line that is being drawn. */
function partOf(p: number[], t: number): number[] {
  const n = p.length / 3 - 1, at = Math.max(0, Math.min(n, t * n)), i = Math.min(n - 1, Math.floor(at)), k = at - i;
  return [...p.slice(0, (i + 1) * 3), mix(p[i * 3], p[i * 3 + 3], k), mix(p[i * 3 + 1], p[i * 3 + 4], k), mix(p[i * 3 + 2], p[i * 3 + 5], k)];
}
const circle = (x: number, y: number, z: number, r: number, n = 30) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [x + Math.sin(a) * r, y + Math.cos(a) * r, z]; }).flat();
/** It jumps a little too far and then settles. */
export const pop = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-t * 6) * Math.cos(t * 8); };

/** One page with lines of text. `clue` is the line that shows it, and `hot` how clearly. */
export function page(c: Pen, e: Eye, o: Place, wide: number, tall: number, lamp: Lamp, lines = 7, clue = -1, hot = 0, f = 0) {
  const s = toScreen(e, o.x, o.y, o.z); if (!s) return; const thin = s.m * tall < 60;
  if (thin) fill(c, e, put(o, [-wide / 2, -tall / 2, 0, -wide / 2, tall / 2, 0, wide / 2, tall / 2, 0, wide / 2, -tall / 2, 0]), mixRgb(PAPER, lamp.fog, f)); else solid(c, e, o, plate(PAPER, rect(wide, tall), 0.07, SOFT), lamp, f);
  if (s.m * tall < 16) return;
  const gap = (tall * 0.76) / lines, left = -wide * 0.36, back = (e.at[0] - o.x) * Math.sin(o.turn) + (e.at[2] - o.z) * Math.cos(o.turn) > 0 ? 0.05 : -0.05;
  for (let i = 0; i < lines; i++) { const y = tall * 0.38 - i * gap, long = wide * (i === lines - 1 ? 0.4 : 0.72 - ((i * 5) % 3) * 0.06), p = put(o, [left, y, back, left + long, y, back]); if (i === clue && hot > 0) line(c, e, put(o, [left, y, back, left + long * Math.min(1, hot * 1.2), y, back]), gap * 0.62, ORANGE); else line(c, e, p, gap * 0.3, mixRgb(LINE, lamp.fog, f)); }
}

/** Find: a magnifying glass goes over the papers, and one line in one of them answers. */
const WAY: [number, number][] = [[4.6, 8.2], [-3.3, 6.5], [-1.2, 4.7], [2.7, 6.9], [0.5, 6.02]];
function find({ c, e, o, done, time, lamp }: Show) {
  const hit = soft(0.6, 0.84, done), t = soft(0, 0.68, done) * (WAY.length - 1), i = Math.min(WAY.length - 2, Math.floor(t)), k = soft(0, 1, t - i), x = mix(WAY[i][0], WAY[i + 1][0], k), y = mix(WAY[i][1], WAY[i + 1][1], k) + Math.sin(time * 1.1) * 0.05;
  for (const n of [0, 4, 1, 3, 2]) { const off = n - 2, me = n === 2; page(c, e, { x: o.x + off * (1.92 - 0.0 * hit) + off * 0.18 * hit, y: o.y + 5.55 - off * off * 0.17 + Math.sin(time * 0.9 + n * 1.4) * 0.06 + (me ? 0.25 * hit : 0), z: o.z + 1.4 - (me ? 1.1 + 0.9 * hit : off * off * 0.1), turn: -off * 0.17 }, 2.3, 3.1, lamp, 7, me ? 2 : -1, me ? hit : 0); }
  const g: Place = { x: o.x + x, y: o.y + y, z: o.z - 1.25, turn: 0 }, r = 1.28, grip = put(g, [r * 0.72, -r * 0.72, 0, r * 1.75, -r * 1.75, 0]);
  fill(c, e, put(g, circle(0, 0, 0, r)), hex('#eafbf5'), 0.34); fill(c, e, put(g, [-r * 0.62, r * 0.2, -0.01, -r * 0.3, r * 0.68, -0.01, -r * 0.08, r * 0.76, -0.01, -r * 0.66, -r * 0.1, -0.01]), WHITE, 0.6);
  if (hit > 0) { const q = put(g, [-r * 0.86, 0.12, -0.02, -r * 0.86 + r * 1.72 * hit, 0.12, -0.02]); line(c, e, q, 0.34, ORANGE); }
  line(c, e, grip, 0.42, INK); line(c, e, put(g, [r * 0.98, -r * 0.98, -0.01, r * 1.75, -r * 1.75, -0.01]), 0.42, ORANGE); line(c, e, put(g, circle(0, 0, 0, r)), 0.26, INK, 1, true); line(c, e, put(g, circle(0, 0, -0.01, r).slice(45, 78)), 0.09, WHITE, 0.55);
}

/** Check: the clause in the policy is marked, the shield gets its tick, and the barrier in front of the car goes up. */
const SHIELD: [number, number][] = [[0, -2.4], [-0.98, -1.78], [-1.62, -0.95], [-1.9, 0.1], [-1.9, 1.72], [-1.05, 1.98], [0, 2.35], [1.05, 1.98], [1.9, 1.72], [1.9, 0.1], [1.62, -0.95], [0.98, -1.78]], inner = (p: [number, number][]) => p.map(([x, y]) => [x * 0.86, y * 0.86] as [number, number]);
const SHIELDS = { rim: plate(WHITE, SHIELD, 0.5, hex('#cfe5dc')), left: plate(hex('#4bb59d'), inner(SHIELD.slice(0, 7)), 0.06), right: plate(hex('#2f8f7a'), inner([...SHIELD.slice(6), SHIELD[0]]), 0.06) };
function check({ c, e, o, done, time, lamp }: Show) {
  const paper: Place = { x: o.x - 1.35, y: o.y + 5.75 + Math.sin(time * 0.8) * 0.06, z: o.z + 1, turn: 0.2 }; page(c, e, paper, 3.5, 4.7, lamp, 9);
  const mark = soft(0.08, 0.4, done); if (mark > 0) for (const [y, long] of [[0.62, 2.6], [0.12, 2.3]]) line(c, e, put(paper, [-1.26, y, -0.06, -1.26 + long * mark, y, -0.06]), 0.36, hex('#8fdcc4'), 0.85);
  const size = pop(0.36, 0.62, done); if (size < 0.02) return;
  const at: Place = { x: o.x + 1.35, y: o.y + 5.2 + Math.sin(time * 0.8 + 1) * 0.08, z: o.z - 0.5, turn: -0.12 + Math.sin(time * 0.6) * 0.13 }, front = { ...at, x: at.x - Math.sin(at.turn) * 0.27 * size, z: at.z - Math.cos(at.turn) * 0.27 * size };
  solid(c, e, at, SHIELDS.rim, lamp, 0, size); solid(c, e, front, SHIELDS.left, lamp, 0, size); solid(c, e, front, SHIELDS.right, lamp, 0, size);
  const tick = soft(0.6, 0.82, done); if (tick > 0) line(c, e, put(at, partOf([-0.85, 0.05, -0.36, -0.52, -0.3, -0.36, -0.2, -0.65, -0.36, 0.3, 0.12, -0.36, 0.88, 0.95, -0.36], tick), size), 0.4, WHITE);
}
/** The barrier stands in front of the ring, so it is drawn on its own. */
const POST = [...box(hex('#4c5f58'), -5.62, -5.06, 0, 1.5, -0.26, 0.26), ...box(WHITE, -5.68, -5, 1.5, 1.62, -0.32, 0.32)];
export function barrier(c: Pen, e: Eye, o: Place, open: number, lamp: Lamp) {
  const turn = open * 1.22, px = o.x - 5.34, py = o.y + 1.16, sin = Math.sin(turn), cos = Math.cos(turn), long = 5.4, N = 6;
  solid(c, e, o, POST, lamp);
  for (let i = 0; i < N; i++) { const a = (i / N) * long, b = ((i + 1) / N) * long, h = 0.15, q = (d: number, up: number) => [px + d * cos - up * sin, py + d * sin + up * cos, o.z - 0.3]; fill(c, e, [...q(a, -h), ...q(a, h), ...q(b, h), ...q(b, -h)], i % 2 ? WHITE : ORANGE); }
  const tip = toScreen(e, px + long * cos, py + long * sin, o.z - 0.3); if (tip) { const t = open > 0.9 ? GREEN : hex('#ff5a4a'); haze(c, tip.x, tip.y, tip.m * 1.1, t, 0.6); c.fillStyle = css(t); c.beginPath(); c.arc(tip.x, tip.y, tip.m * 0.17, 0, 7); c.fill(); }
}

/** Prove: both sides go on the scales, and the heavier side goes down. The bar below shows how much of the fault is on the other side. */
const STAND = [...box(INK, -0.13, 0.13, 2.9, 8.1, -0.13, 0.13), ...box(INK, -1.35, 1.35, 2.62, 2.92, -0.5, 0.5)], BEAM = box(INK, -3.5, 3.5, -0.12, 0.12, -0.12, 0.12);
const DISH: Face[] = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2, r = 1.55; return { p: [Math.cos(b) * r, 0, Math.sin(b) * r, Math.cos(a) * r, 0, Math.sin(a) * r, Math.cos(a) * r * 0.55, -0.42, Math.sin(a) * r * 0.55, Math.cos(b) * r * 0.55, -0.42, Math.sin(b) * r * 0.55], c: WHITE }; });
function prove({ c, e, o, done, time, lamp }: Show) {
  const settle = soft(0.12, 0.8, done), tilt = -0.2 * settle + Math.sin(time * 1.1) * 0.01 + (1 - settle) * Math.sin(done * 26) * 0.1 * soft(0, 0.12, done), turn = 0.12 + Math.sin(time * 0.35) * 0.1, at: Place = { x: o.x, y: o.y + 0.15, z: o.z + 0.9, turn }, top = 8.1;
  solid(c, e, at, STAND, lamp);
  const end = (s: number): P3 => [Math.cos(tilt) * 3.42 * s, top + Math.sin(tilt) * 3.42 * s, 0], arm = BEAM.map((f) => ({ ...f, p: f.p.map((_, i) => { const k = i - (i % 3), x = f.p[k], y = f.p[k + 1]; return i % 3 === 0 ? x * Math.cos(tilt) - y * Math.sin(tilt) : i % 3 === 1 ? top + x * Math.sin(tilt) + y * Math.cos(tilt) : f.p[i]; }) }));
  for (const s of [-1, 1]) {
    const [ex, ey] = end(s), low = ey - 2.75; for (const [dx, dz] of [[-1.5, 0], [1.5, 0], [0, 1.5]]) line(c, e, put(at, [ex, ey, 0, ex + dx, low, dz]), 0.05, hex('#6b8178'));
    const q = put(at, [ex, low, 0]); fill(c, e, put(at, Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return [ex + Math.cos(a) * 1.55, low, Math.sin(a) * 1.55]; }).flat()), hex('#d8e6df')); solid(c, e, { x: q[0], y: q[1], z: q[2], turn }, DISH, lamp);
    solid(c, e, { x: q[0], y: q[1] + 0.02, z: q[2], turn: turn + 1.2 }, s > 0 ? SMALL_TRUCK : SMALL_CAR, lamp);
  }
  solid(c, e, at, arm, lamp); const hub = toScreen(e, ...(put(at, [0, top, -0.2]) as P3)); if (hub) { c.fillStyle = '#eeb93f'; c.beginPath(); c.arc(hub.x, hub.y, hub.m * 0.42, 0, 7); c.fill(); c.fillStyle = '#fbdc7d'; c.beginPath(); c.arc(hub.x, hub.y, hub.m * 0.28, 0, 7); c.fill(); }
}

/** One pile of coins. The last one can still be falling. */
function pile({ c, e }: Show, x: number, y: number, z: number, count: number, t: (i: number) => number, r = 1.12, pale = 0) {
  const foot = toScreen(e, x, y, z); if (!foot) return; const thick = 0.34, tone = (a: string, b: string) => css(mixRgb(hex(a), hex(b), pale)), rx = r * foot.m, light = c.createLinearGradient(foot.x - rx, 0, foot.x + rx, 0), before = c.globalAlpha;
  light.addColorStop(0, tone('#f3c65a', '#c6e2d6')); light.addColorStop(0.3, tone('#fbdc7d', '#e2f3eb')); light.addColorStop(0.62, tone('#eeb93f', '#b4d8c8')); light.addColorStop(1, tone('#c98a22', '#82b3a1'));
  /** How far the front edge of a coin hangs down on the screen. Above the camera it goes up. */
  const hang = (up: number, far: number) => Math.max(-0.4, Math.min(0.4, (e.at[1] - up) / far)) * rx, edge = (px: number, py: number, q: number, back: boolean) => (back ? c.ellipse(px, py, rx, Math.abs(q), 0, 0, Math.PI, q <= 0) : c.ellipse(px, py, rx, Math.abs(q), 0, Math.PI, 0, q > 0));
  for (let i = 0; i < count; i++) {
    const k = t(i); if (k <= 0) continue; const by = y + i * thick + (1 - k) * 2.6, a = toScreen(e, x, by, z), b = toScreen(e, x, by + thick, z); if (!a || !b) continue; const low = hang(by, a.depth), top = hang(by + thick, b.depth);
    c.globalAlpha = before * Math.min(1, k * 3); if (low < 0 && k < 0.99) { c.fillStyle = tone('#c98a22', '#82b3a1'); c.beginPath(); c.ellipse(a.x, a.y, rx, -low, 0, 0, 7); c.fill(); }
    c.fillStyle = light; c.beginPath(); edge(a.x, a.y, low, false); edge(b.x, b.y, top, true); c.closePath(); c.fill();
    c.strokeStyle = tone('#fff0b8', '#f4fbf8'); c.lineWidth = Math.max(0.7, a.m * 0.035); c.beginPath(); for (let n = -4; n <= 3; n++) { const u = n * 0.33 + 0.16, px = a.x + Math.sin(u) * rx, d = Math.cos(u); c.moveTo(px, mix(a.y + low * d, b.y + top * d, 0.24)); c.lineTo(px, mix(a.y + low * d, b.y + top * d, 0.74)); } c.globalAlpha *= 0.6; c.stroke(); c.globalAlpha /= 0.6;
    c.strokeStyle = tone('#b87a1b', '#7fb09e'); c.lineWidth = Math.max(0.8, a.m * 0.045); c.beginPath(); edge(a.x, a.y, low, false); c.stroke();
    if (top > 0) { c.fillStyle = tone('#fce08a', '#e6f5ee'); c.beginPath(); c.ellipse(b.x, b.y, rx, top, 0, 0, 7); c.fill(); c.strokeStyle = tone('#eeb93f', '#b4d8c8'); c.lineWidth = Math.max(0.7, a.m * 0.05); c.beginPath(); c.ellipse(b.x, b.y, rx * 0.72, top * 0.72, 0, 0, 7); c.stroke(); }
  }
  c.globalAlpha = before;
}
/** Value: three piles. What was paid, what we can ask for, and what we expect to keep. */
function value(s: Show) {
  const { c, e, o, done, time, lamp } = s, y = o.y + 3.35, z = o.z + 0.9, piles = [[-3, 12, 1], [0, 9, 0.45], [3, 7, 0]] as const, all = 28; let n = 0;
  solid(c, e, { x: o.x, y, z, turn: 0 }, SHELF, lamp);
  for (const [x, many, pale] of piles) { const first = n; n += many; pile(s, o.x + x, y, z, many, (i) => soft((first + i) / (all + 4), (first + i + 4) / (all + 4), done * 1.04), 1.12, pale); }
  const less = soft(0.7, 0.9, done); if (less > 0) for (const [x, many] of [[0, 9], [3, 7]]) { const a = y + many * 0.34 + 0.12, b = y + (x ? 9 : 12) * 0.34, w = 1.12; c.setLineDash([5, 4]); line(c, e, [o.x + x - w, a, z, o.x + x - w, b, z, o.x + x + w, b, z, o.x + x + w, a, z], 0.06, INK, 0.55 * less); c.setLineDash([]); }
  const show = pop(0.86, 1, done), q = toScreen(e, o.x + 3, y + 7 * 0.34 + 2.1 + Math.sin(time * 1.3) * 0.08, z); if (q && show > 0) { haze(c, q.x, q.y, q.m * 2.4 * show, hex('#fff6cf'), 0.95); goldCoin(c, q.x, q.y, q.m * 1.12 * show, Math.sin(time * 0.9) * 0.7); }
}
const SHELF = box(WHITE, -4.6, 4.6, -0.3, 0, -1.25, 1.25);

/** Ask: the letter comes out of its envelope, it is written, a person signs it, and only then it flies away. */
const PLANE = [[0, 0, 1.5, -1.05, 0.12, -0.9, -0.16, 0, -0.75], [0, 0, 1.5, 0.16, 0, -0.75, 1.05, 0.12, -0.9], [0, 0, 1.5, -0.16, 0, -0.75, 0, -0.42, -0.7], [0, 0, 1.5, 0, -0.42, -0.7, 0.16, 0, -0.75]];
const NAME = [[-1.1, -1.55], [-0.95, -1.2], [-0.8, -1.05], [-0.78, -1.4], [-0.62, -1.62], [-0.42, -1.25], [-0.3, -1.2], [-0.25, -1.5], [-0.05, -1.5], [0.1, -1.22], [0.25, -1.45], [0.5, -1.36], [0.85, -1.3]].flatMap(([x, y]) => [x, y, -0.06]);
function ask({ c, e, o, done, time, lamp }: Show) {
  const rise = soft(0, 0.3, done), sway = Math.sin(time * 0.7) * 0.05, at: Place = { x: o.x, y: o.y + mix(3.9, 6.15, rise) + sway, z: o.z + 0.8, turn: 0.06 }, w = 3.5, h = 4.7, cover: Place = { x: o.x, y: o.y + 3.55 + sway, z: o.z + 0.75, turn: 0.06 };
  solid(c, e, { ...cover, z: cover.z + 0.35 }, plate(hex('#8fcdb8'), [[-2.4, -1.3], [-2.4, 1.3], [0, 2.9], [2.4, 1.3], [2.4, -1.3]], 0.05), lamp);
  solid(c, e, at, plate(PAPER, rect(w, h), 0.07, SOFT), lamp);
  const write = soft(0.18, 0.58, done) * 7; for (let i = 0; i < 7; i++) { const t = Math.min(1, Math.max(0, write - i)); if (t > 0) line(c, e, put(at, [-w / 2 + 0.42, h / 2 - 0.6 - i * 0.4, -0.06, -w / 2 + 0.42 + t * [1.3, 2.6, 2.4, 2.6, 1.7, 2.5, 1.9][i], h / 2 - 0.6 - i * 0.4, -0.06]), 0.13, i ? LINE : hex('#8fcdb8')); }
  const sign = soft(0.56, 0.78, done); if (sign > 0) line(c, e, put({ ...at, y: at.y + 0.75 }, partOf(NAME, sign)), 0.1, TEAL);
  solid(c, e, cover, plate(hex('#c9efe1'), [[-2.4, -1.3], [-2.4, 1.3], [0, -0.15], [2.4, 1.3], [2.4, -1.3]], 0.05), lamp); line(c, e, put(cover, [-2.36, -1.26, -0.04, -0.5, 0.1, -0.04]), 0.05, hex('#8fcdb8')); line(c, e, put(cover, [2.36, -1.26, -0.04, 0.5, 0.1, -0.04]), 0.05, hex('#8fcdb8'));
  const seal = pop(0.74, 0.92, done), q = toScreen(e, ...(put(at, [1.35, -0.35, -0.2]) as P3)); if (q && seal > 0) badge(c, q.x, q.y, q.m * 0.72 * seal, TEAL, soft(0.82, 0.95, done));
  if (done < 0.86) return;
  // The paper plane goes down the road to the other side, again and again.
  const start = soft(0.86, 0.95, done), t = ((time * 0.17) % 1 + 1) % 1, path = (u: number): P3 => [o.x + 1.6 + Math.sin(u * 3.4) * 5.2 - u * 9, o.y + 6.4 + Math.sin(u * Math.PI) * 5 + u * 3, o.z - 1.2 + u * 82];
  for (let i = 2; i < 24; i += 2) { const u = t - i * 0.012; if (u <= 0) break; const s = toScreen(e, ...path(u)); if (s) { c.fillStyle = css(WHITE, (1 - i / 24) * 0.9 * start * (1 - t * 0.6)); const d = Math.max(1.2, s.m * 0.12); c.beginPath(); c.arc(s.x, s.y, d, 0, 7); c.fill(); } }
  const p = path(t), n = path(t + 0.01), turn = Math.atan2(n[0] - p[0], n[2] - p[2]), grow = soft(0, 0.06, t) * start * (1 - soft(0.9, 1, t)); if (grow > 0.02) PLANE.forEach((f, i) => fill(c, e, put({ x: p[0], y: p[1], z: p[2], turn }, f, 1.25 * grow), [WHITE, hex('#e6f2ec'), hex('#9cc7b7'), hex('#b9dacd')][i]));
}
/** A round badge with a tick. */
export function badge(c: Pen, x: number, y: number, r: number, tone: Rgb, tick: number) {
  if (r < 1) return; c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, r * 1.18, 0, 7); c.fill(); c.fillStyle = css(tone); c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  if (tick > 0) { const a = Math.min(1, tick * 2.5), b = Math.max(0, tick * 1.67 - 0.67); c.beginPath(); c.moveTo(x - r * 0.42, y + r * 0.04); c.lineTo(x - r * 0.42 + r * 0.3 * a, y + r * 0.04 + r * 0.32 * a); if (b > 0) c.lineTo(x - r * 0.12 + r * 0.56 * b, y + r * 0.36 - r * 0.62 * b); c.lineWidth = r * 0.2; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#fff'; c.stroke(); }
}

/** Collect: the money comes down from the sun to our car. The sun itself is the coin (see sky.ts). */
function collect({ c, e, o, done, time }: Show) {
  for (let i = 0; i < 26; i++) {
    const r = (i * 0.61803) % 1, t = ((time * (0.13 + r * 0.07) + i * 0.137) % 1 + 1) % 1, a = i * 2.4 + t * 2.2, wide = mix(0.6, 3.4, r) * mix(0.2, 1, Math.sin(t * Math.PI)), far = (1 - t) * 90, s = toScreen(e, o.x - 2.35 * t + Math.sin(a) * wide, o.y + mix(3, 12, (1 - t) ** 0.8) + Math.cos(a) * wide * 0.6, o.z - 6.8 + far), show = soft(0.15, 0.5, done) * soft(0, 0.12, t) * soft(1, 0.93, t);
    if (s && show > 0.02) goldCoin(c, s.x, s.y, Math.max(1.4, s.m * 0.3), time * 2.4 + i, Math.min(1, show * 1.4));
  }
  void rupee; void MINT;
}

export const WORKS = [find, check, prove, value, ask, collect];
