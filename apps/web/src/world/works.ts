/** What each agent shows in the air inside its gate. `done` goes from 0 to 1 while the agent works. No example claim here, only the kind of work. */
import { css, glow, hex, mix, mixRgb, shape, soft, toScreen, wire, type Eye, type P3, type Rgb } from '../engine/space';
import { GOLD, ORANGE, put, solid, type Pen, type Place } from './things';
import { MINI_CAR, MINI_TRUCK } from './things';

const PAPER = hex('#eaf6ef');
const line = (c: Pen, e: Eye, p: number[], width: number, style: string, close = false) => { c.beginPath(); const m = wire(c, e, p, close); c.lineWidth = Math.max(0.8, width * m); c.strokeStyle = style; c.stroke(); };
/** A line with a soft light around it. */
const neon = (c: Pen, e: Eye, p: number[], width: number, color: Rgb, alpha: number, close = false) => {
  c.lineJoin = c.lineCap = 'round'; c.globalCompositeOperation = 'lighter'; line(c, e, p, width * 5, css(color, alpha * 0.1), close); line(c, e, p, width * 2.6, css(color, alpha * 0.16), close); c.globalCompositeOperation = 'source-over';
  line(c, e, p, width, css(mixRgb(color, [255, 255, 255], 0.35), alpha), close);
};
const fill = (c: Pen, e: Eye, p: number[], style: string) => { if (shape(c, e, p)) { c.fillStyle = style; c.fill(); } };
/** The first part of a line, for a line that is being drawn. */
function partOf(p: number[], t: number): number[] {
  const n = p.length / 3 - 1, at = Math.max(0, Math.min(n, t * n)), i = Math.min(n - 1, Math.floor(at)), k = at - i;
  return [...p.slice(0, (i + 1) * 3), mix(p[i * 3], p[i * 3 + 3], k), mix(p[i * 3 + 1], p[i * 3 + 4], k), mix(p[i * 3 + 2], p[i * 3 + 5], k)];
}
const circle = (x: number, y: number, z: number, r: number, n = 28, from = 0, to = Math.PI * 2) => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((to - from) * i) / n; return [x + Math.sin(a) * r, y + Math.cos(a) * r, z]; }).flat();
const seen = (c: Pen, e: Eye, p: P3, size: number, color: Rgb, alpha: number) => { const s = toScreen(e, ...p); if (s) glow(c, s.x, s.y, s.m * size, color, alpha); };

/** One page with lines of text. `found` is the line that shows it. */
export function sheet(c: Pen, e: Eye, o: Place, wide: number, tall: number, light: number, lines: number, found = -1, hot = 0) {
  const w = wide / 2, h = tall / 2, s = toScreen(e, o.x, o.y, o.z);
  if (!s) return;
  fill(c, e, put(o, [-w, -h, 0, -w, h, 0, w, h, 0, w, -h, 0]), css(PAPER, 0.05 + 0.2 * light));
  line(c, e, put(o, [-w, -h, 0, -w, h, 0, w, h, 0, w, -h, 0]), 0.03, css(PAPER, 0.22 + 0.6 * light), true);
  if (s.m * tall < 26) return;
  for (let i = 0; i < lines; i++) {
    const y = h - (tall * (i + 1.4)) / (lines + 1.6), long = [0.95, 0.8, 0.9, 0.55, 0.92, 0.7, 0.86, 0.5][i % 8] * (wide - 0.4), p = put(o, [-w + 0.2, y, -0.01, -w + 0.2 + long, y, -0.01]);
    if (i === found && hot > 0) neon(c, e, p, 0.09 + 0.05 * hot, ORANGE, hot); else line(c, e, p, 0.045, css(PAPER, 0.16 + 0.42 * light));
  }
}

/** Find: a light goes over all the papers, and one line in one of them answers. */
function find(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  const scan = mix(-5.2, 5.2, soft(0, 0.72, done)), hit = soft(0.6, 0.86, done);
  for (const k of [0, 6, 1, 5, 2, 4, 3]) {
    const off = k - 3, chosen = k === 4, x = off * 1.36, lit = chosen ? 1 : 0.25 + 0.75 * Math.exp(-(((x - scan) / 0.9) ** 2)) + (x < scan ? 0.12 : 0);
    sheet(c, e, { x: o.x + x * (chosen ? 1 - 0.35 * hit : 1), y: o.y + 5.35 - off * off * 0.09 + Math.sin(time * 0.9 + k * 1.3) * 0.09 + (chosen ? 0.5 * hit : 0), z: o.z + 1.4 - off * off * 0.12 - (chosen ? 2.6 * hit : 0), turn: -off * 0.13 * (chosen ? 1 - hit : 1) }, 1.72, 2.4, lit * (chosen ? 1 : 1 - 0.45 * hit), 8, chosen ? 3 : -1, hit);
  }
  if (done < 0.74) {
    c.globalCompositeOperation = 'lighter';
    fill(c, e, [o.x + scan - 0.7, o.y + 3.2, o.z, o.x + scan - 0.7, o.y + 7.4, o.z, o.x + scan, o.y + 7.4, o.z - 0.4, o.x + scan, o.y + 3.2, o.z - 0.4], css(color, 0.13));
    c.globalCompositeOperation = 'source-over'; neon(c, e, [o.x + scan, o.y + 3, o.z - 0.4, o.x + scan, o.y + 7.6, o.z - 0.4], 0.06, color, 0.95);
  }
  if (hit > 0.3) seen(c, e, [o.x + 0.75, o.y + 6.1, o.z - 1.5], 2.4, ORANGE, 0.35 * hit);
}

/** Check: the shield gets its tick, and the barrier in front of the car goes up. */
const SHIELD = [0, 2.35, 1.0, 1.95, 1.95, 1.7, 1.95, 0.2, 1.62, -0.85, 0.95, -1.75, 0, -2.35, -0.95, -1.75, -1.62, -0.85, -1.95, 0.2, -1.95, 1.7, -1.0, 1.95];
function check(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  const at: Place = { x: o.x, y: o.y + 5.7 + Math.sin(time * 0.8) * 0.1, z: o.z + 1, turn: Math.sin(time * 0.5) * 0.34 }, flat = (k: number, z: number) => put(at, Array.from({ length: SHIELD.length / 2 }, (_, i) => [SHIELD[i * 2] * k, SHIELD[i * 2 + 1] * k, z]).flat());
  const back = flat(1, 0.34), front = flat(1, -0.34);
  line(c, e, back, 0.05, css(color, 0.35), true);
  c.beginPath(); for (let i = 0; i < front.length; i += 3) wire(c, e, [...front.slice(i, i + 3), ...back.slice(i, i + 3)]); c.lineWidth = 1; c.strokeStyle = css(color, 0.3); c.stroke();
  fill(c, e, front, css(color, 0.09 + 0.1 * done)); neon(c, e, front, 0.08, color, 0.95, true); line(c, e, flat(0.8, -0.34), 0.03, css(color, 0.45), true);
  const tick = soft(0.25, 0.62, done);
  if (tick > 0) { neon(c, e, put(at, partOf([-0.95, 0.05, -0.4, -0.25, -0.7, -0.4, -0.25, -0.7, -0.4, 1.05, 0.95, -0.4], tick)), 0.2, mixRgb(color, [255, 255, 255], 0.5), 1); seen(c, e, [at.x, at.y, at.z], 4.5, color, 0.22 * tick); }
}
/** The barrier stands in front of the gate, so it is drawn on its own. */
export function barrier(c: Pen, e: Eye, o: Place, open: number, day: number, tint: Rgb) {
  const turn = soft(0, 1, open) * 1.2, px = o.x - 5.35, py = o.y + 1.12, sin = Math.sin(turn), cos = Math.cos(turn), long = 7.9;
  const box = (x: number, w: number, h: number): { p: number[]; c: Rgb }[] => [{ p: [x - w, 0, -w, x - w, h, -w, x + w, h, -w, x + w, 0, -w], c: hex('#33423d') }, { p: [x - w, h, -w, x - w, h, w, x + w, h, w, x + w, h, -w], c: hex('#50635c') }, { p: [x + w, 0, -w, x + w, h, -w, x + w, h, w, x + w, 0, w], c: hex('#293733') }, { p: [x - w, 0, w, x - w, h, w, x - w, h, -w, x - w, 0, -w], c: hex('#293733') }];
  solid(c, e, { ...o, turn: 0 }, [...box(-5.35, 0.26, 1.5), ...box(2.75, 0.1, 1)], day, tint);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * long, b = ((i + 1) / 9) * long, h = 0.13, q = (d: number, up: number) => [px + d * cos - up * sin, py + d * sin + up * cos, o.z - 0.3];
    fill(c, e, [...q(a, -h), ...q(a, h), ...q(b, h), ...q(b, -h)], css(i % 2 ? hex('#eef4f0') : ORANGE));
  }
  const tip = toScreen(e, px + long * cos, py + long * sin, o.z - 0.3); if (tip) glow(c, tip.x, tip.y, tip.m * 1.1, open > 0.9 ? hex('#5ff0a0') : hex('#ff4b3a'), 0.9);
}

/** Prove: both sides go on the scales, and the heavier side goes down. */
function prove(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  const settle = soft(0.15, 0.85, done), tilt = -0.21 * settle + Math.sin(time * 1.1) * 0.012 + (1 - settle) * Math.sin(done * 26) * 0.1 * soft(0, 0.12, done), turn = Math.sin(time * 0.35) * 0.2;
  const at: Place = { x: o.x, y: o.y, z: o.z + 1.2, turn }, arm = 3.5, top = 7.75;
  neon(c, e, put(at, [0, 2.7, 0, 0, top + 0.5, 0]), 0.1, color, 0.9); neon(c, e, put(at, [-1.1, 2.7, 0, 1.1, 2.7, 0]), 0.1, color, 0.9);
  const end = (side: number): P3 => [Math.cos(tilt) * arm * side, top + Math.sin(tilt) * arm * side, 0];
  neon(c, e, put(at, [...end(-1), ...end(1)]), 0.12, color, 1); neon(c, e, put(at, circle(0, top + 0.72, 0, 0.24, 14)), 0.07, color, 1);
  for (const side of [-1, 1]) {
    const [ex, ey] = end(side), floor = ey - 2.5, plate = Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return [ex + Math.cos(a) * 1.32, floor, Math.sin(a) * 1.32]; }).flat(), tone = side > 0 ? ORANGE : hex('#a8e6d3');
    line(c, e, put(at, [ex, ey, 0, ex - 1.3, floor, 0]), 0.03, css(color, 0.6)); line(c, e, put(at, [ex, ey, 0, ex + 1.3, floor, 0]), 0.03, css(color, 0.6));
    fill(c, e, put(at, plate), css(tone, 0.22)); neon(c, e, put(at, plate), 0.06, tone, 0.95);
    const q = put(at, [ex, floor + 0.02, 0]); solid(c, e, { x: q[0], y: q[1], z: q[2], turn: turn + 1.25 }, side > 0 ? MINI_TRUCK : MINI_CAR, 1.6, tone);
    seen(c, e, [q[0], q[1] + 0.4, q[2]], 2.4, tone, side > 0 ? 0.12 + 0.28 * settle : 0.12);
  }
}

/** A coin that lies flat. */
function coin(c: Pen, e: Eye, x: number, y: number, z: number, r: number, thick: number, color: Rgb, alpha: number) {
  const low = toScreen(e, x, y, z), up = toScreen(e, x, y + thick, z);
  if (!low || !up) return;
  const rx = r * low.m, flat = (at: number) => Math.max(0.05, Math.min(0.5, Math.abs(e.at[1] - at) / low.depth)), below = y > e.at[1], a = below ? up : low, b = below ? low : up, ra = rx * flat(below ? y + thick : y), rb = rx * flat(below ? y : y + thick);
  c.globalAlpha = alpha; c.fillStyle = css(mixRgb(color, [60, 34, 4], 0.5));
  c.beginPath(); c.ellipse(a.x, a.y, rx, ra, 0, 0, 7); c.fill(); c.fillRect(low.x - rx, Math.min(a.y, b.y), rx * 2, Math.abs(a.y - b.y));
  c.beginPath(); c.ellipse(b.x, b.y, rx, rb, 0, 0, 7); c.fillStyle = css(color); c.fill();
  c.beginPath(); c.ellipse(b.x, b.y, rx * 0.74, rb * 0.74, 0, 0, 7); c.lineWidth = 1; c.strokeStyle = css(mixRgb(color, [90, 50, 4], 0.45)); c.stroke(); c.globalAlpha = 1;
}
/** A coin that stands up and turns, with the rupee sign on it. */
export function bigCoin(c: Pen, x: number, y: number, r: number, turn: number, face: Rgb, edge: Rgb, sign: Rgb, alpha: number) {
  const k = Math.max(0.04, Math.abs(Math.cos(turn)));
  c.save(); c.globalAlpha = alpha; c.translate(x, y); c.scale(k, 1);
  const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.05); g.addColorStop(0, css(mixRgb(face, [255, 255, 255], 0.55))); g.addColorStop(0.5, css(face)); g.addColorStop(1, css(edge));
  c.beginPath(); c.arc(0, 0, r, 0, 7); c.fillStyle = g; c.fill();
  c.beginPath(); c.arc(0, 0, r * 0.84, 0, 7); c.lineWidth = Math.max(1, r * 0.035); c.strokeStyle = css(sign, 0.55); c.stroke();
  rupee(c, r, sign); c.restore();
}
/** The rupee sign, drawn as lines, so it looks the same on every computer. */
export function rupee(c: Pen, r: number, color: Rgb, alpha = 1) {
  const k = r * 0.047; c.beginPath();
  for (const [x, y, d] of [[-7, -9.5, 14], [-7, -4.2, 14]]) { c.moveTo(x * k, y * k); c.lineTo((x + d) * k, y * k); }
  c.moveTo(-7 * k, -9.5 * k); c.lineTo(-2.4 * k, -9.5 * k); c.bezierCurveTo(5 * k, -9.5 * k, 5 * k, 1.1 * k, -2.4 * k, 1.1 * k); c.lineTo(-6.4 * k, 1.1 * k); c.lineTo(3.6 * k, 11 * k);
  c.lineWidth = r * 0.105; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = css(color, alpha); c.stroke();
}

/** Value: three piles. What was paid, what we can ask for, and what we expect to keep. */
function value(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  const piles = [9, 7, 5], all = 21, y0 = o.y + 3.1; let n = 0;
  piles.forEach((count, k) => {
    const x = o.x + (k - 1) * 2.75, z = o.z + 1, keep = k === 2, pad = Array.from({ length: 29 }, (_, i) => { const a = (i / 28) * Math.PI * 2; return [x + Math.cos(a) * 1.25, y0 - 0.05, z + Math.sin(a) * 1.25]; }).flat();
    neon(c, e, pad, 0.05, color, 0.8);
    if (keep) seen(c, e, [x, y0 + 1.2, z], 4, GOLD, 0.45 * soft(0.75, 1, done));
    for (let i = 0; i < count; i++, n++) {
      const t = soft(n / (all + 3), (n + 3) / (all + 3), done * 1.02); if (t <= 0) continue;
      coin(c, e, x, y0 + i * 0.36 + (1 - t) * 1.6, z, 1.02, 0.29, keep ? GOLD : mixRgb(GOLD, [120, 150, 120], k ? 0.34 : 0.55), t);
    }
  });
  const show = soft(0.86, 1, done), s = toScreen(e, o.x + 2.75, y0 + 5 * 0.36 + 1.35 + Math.sin(time * 1.3) * 0.08, o.z + 1);
  if (s && show > 0) { glow(c, s.x, s.y, s.m * 2.6, GOLD, 0.4 * show); bigCoin(c, s.x, s.y, s.m * 0.98 * show, time * 1.1, GOLD, hex('#c98a1c'), hex('#6d4705'), 1); }
}

/** Ask: the letter is written, a person puts the seal on it, and only then it flies away. */
const PLANE = [[0, 0, 1.5, -1.05, 0.12, -0.9, -0.16, 0, -0.75], [0, 0, 1.5, 0.16, 0, -0.75, 1.05, 0.12, -0.9], [0, 0, 1.5, -0.16, 0, -0.75, 0, -0.42, -0.7], [0, 0, 1.5, 0, -0.42, -0.7, 0.16, 0, -0.75]];
function ask(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  const at: Place = { x: o.x - 0.2, y: o.y + 5.75 + Math.sin(time * 0.7) * 0.08, z: o.z + 1.2, turn: Math.sin(time * 0.45) * 0.16 }, w = 1.95, h = 2.6;
  fill(c, e, put(at, [-w, -h, 0, -w, h, 0, w, h, 0, w, -h, 0]), css(PAPER, 0.2)); neon(c, e, put(at, [-w, -h, 0, -w, h, 0, w, h, 0, w, -h, 0]), 0.06, color, 0.9, true);
  const write = soft(0, 0.55, done) * 9;
  for (let i = 0; i < 9; i++) { const t = Math.min(1, Math.max(0, write - i)); if (t > 0) line(c, e, put(at, [-w + 0.4, h - 0.62 - i * 0.42, -0.02, -w + 0.4 + t * [1.5, 3.1, 2.9, 3.1, 1.9, 3, 3.1, 2.6, 1.2][i], h - 0.62 - i * 0.42, -0.02]), 0.09, css(PAPER, 0.92)); }
  const seal = soft(0.6, 0.72, done), sx = w - 0.85, sy = -h + 0.85;
  if (seal > 0) { const r = 0.62 * (1 + (1 - seal) * 1.6); neon(c, e, put(at, circle(sx, sy, -0.05, r, 24)), 0.09, ORANGE, seal, true); if (seal > 0.7) neon(c, e, put(at, [sx - 0.27, sy, -0.05, sx - 0.06, sy - 0.23, -0.05, sx + 0.3, sy + 0.24, -0.05]), 0.1, ORANGE, 1); }
  if (done < 0.8) return;
  // The paper plane goes down the road to the other side, again and again.
  const start = soft(0.8, 0.9, done), t = ((time * 0.2) % 1 + 1) % 1, path = (u: number): P3 => [o.x + 1.6 + Math.sin(u * 3.4) * 5.2 - u * 9, o.y + 5.4 + Math.sin(u * Math.PI) * 5 + u * 3, o.z - 0.5 + u * 78];
  for (let i = 1; i < 26; i++) { const u = t - i * 0.016; if (u <= 0) break; const s = toScreen(e, ...path(u)); if (s) { c.fillStyle = css([255, 255, 255], (1 - i / 26) * 0.6 * start * (1 - t * 0.6)); const d = Math.max(1, s.m * 0.09); c.fillRect(s.x - d / 2, s.y - d / 2, d, d); } }
  const p = path(t), q = path(t + 0.01), turn = Math.atan2(q[0] - p[0], q[2] - p[2]), grow = soft(0, 0.06, t) * start * (1 - soft(0.9, 1, t));
  if (grow > 0.02) PLANE.forEach((f, i) => fill(c, e, put({ x: p[0], y: p[1], z: p[2], turn }, f, 1.05 * grow), css(mixRgb([255, 255, 255], color, [0.05, 0.22, 0.6, 0.45][i]))));
}

/** Collect: the money comes back down the road, into the ring. The sun itself is the coin (see sky.ts). */
function collect(c: Pen, e: Eye, o: Place, color: Rgb, done: number, time: number) {
  for (let i = 0; i < 34; i++) {
    const r = (i * 0.61803) % 1, t = ((time * (0.16 + r * 0.09) + i * 0.137) % 1 + 1) % 1, a = i * 2.4 + t * 2.2, wide = mix(1.2, 5, r) * mix(0.35, 1, 1 - t) + 0.4;
    const s = toScreen(e, o.x + Math.sin(a) * wide, o.y + 4.2 + Math.cos(a) * wide * 0.75, o.z + (1 - t) * 95), show = done * Math.sin(t * Math.PI);
    if (s && show > 0.02) { glow(c, s.x, s.y, s.m * 0.75, GOLD, show * 0.8); if (s.m > 7) bigCoin(c, s.x, s.y, s.m * 0.2, time * 2 + i, GOLD, hex('#c98a1c'), hex('#6d4705'), Math.min(1, show * 1.6)); }
  }
  seen(c, e, [o.x, o.y + 4.2, o.z], 9, color, 0.16 * done);
}

export const WORKS = [find, check, prove, value, ask, collect];
