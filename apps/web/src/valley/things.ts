/** The things in the valley: our car, the truck, houses, windmills, traffic lights and the big rings of the agents. */
import { css, depthOf, glow, haze, hex, mixRgb, shape, soft, toScreen, type Eye, type P3, type Rgb } from '../engine/space';
import { band, both, box, DARK, flip, hull, put, shadow, side, solid, wheel, type Face, type Lamp, type Line, type Place } from './solid';
import type { Pen } from './stamps';

export const INK = hex('#13211d'), MINT = hex('#a8e6d3'), SUN = hex('#f8e08a'), ORANGE = hex('#ff9a5c'), WHITE = hex('#fbfdfb'), GLASS = hex('#2a4740'), RED = hex('#ff5a4a'), GOLD = hex('#fbdc7d'), TEAL = hex('#1f7a69'), GREEN = hex('#4fcf86');
const TYRE = hex('#22302b'), HUB = hex('#dfe8e3'), CREAM = hex('#fff3c4');

/** Our car: a small friendly one, seen from the side from back to front. */
const BODY: Line = [[-1.98, 0.32, 0.8], [-2.09, 0.55, 0.87], [-2.07, 0.86, 0.89], [-1.97, 1.02, 0.86], [-1.8, 1.08, 0.8], [-1.24, 1.5, 0.66], [-0.78, 1.6, 0.65], [0.02, 1.59, 0.65], [0.28, 1.51, 0.66], [1.02, 1.07, 0.8], [1.26, 1.02, 0.84], [1.84, 0.9, 0.84], [2.03, 0.75, 0.86], [2.07, 0.54, 0.86], [1.97, 0.32, 0.8]];
const car = (paint: Rgb, roof: Rgb, dark: Rgb): Face[] => {
  const arch = (z: number, r: number): Face[] => both(dark, Array.from({ length: 11 }, (_, i) => { const a = Math.PI - (i / 10) * Math.PI; return [0.905, 0.34 + Math.sin(a) * r, z + Math.cos(a) * r]; }).flat(), 0.4);
  return [
    ...hull(BODY, [dark, paint, paint, paint, GLASS, roof, roof, roof, GLASS, paint, paint, paint, paint, dark]),
    ...side(paint, [...BODY.slice(0, 5), ...BODY.slice(9)]), ...side(GLASS, BODY.slice(4, 10)),
    ...both(roof, [0.665, 1.5, -1.24, 0.655, 1.6, -0.78, 0.655, 1.59, 0.02, 0.665, 1.51, 0.28, 0.69, 1.46, 0.24, 0.69, 1.46, -1.22], 0.3), ...both(paint, [0.8, 1.08, -1.8, 0.665, 1.5, -1.24, 0.675, 1.47, -1.06, 0.812, 1.08, -1.5], 0.3), ...both(paint, [0.812, 1.08, -0.5, 0.675, 1.48, -0.44, 0.675, 1.48, -0.34, 0.812, 1.08, -0.38], 0.3),
    ...both(dark, [0.9, 0.4, -0.46, 0.885, 1.02, -0.46, 0.885, 1.02, -0.44, 0.9, 0.4, -0.44], 0.3), ...both(dark, [0.89, 0.9, -0.76, 0.888, 0.945, -0.76, 0.888, 0.945, -0.58, 0.89, 0.9, -0.58], 0.3),
    ...both(roof, [0.915, 0.33, -1.0, 0.915, 0.42, -1.0, 0.905, 0.42, 1.0, 0.905, 0.33, 1.0], 0.3),
    ...arch(-1.3, 0.47), ...arch(1.32, 0.47), ...wheel(-1.3, 0.36, 0.6, 0.93, TYRE, HUB), ...wheel(1.32, 0.36, 0.6, 0.93, TYRE, HUB),
    ...both(roof, [0.84, 1.08, 0.82, 0.84, 1.2, 0.82, 1.02, 1.2, 0.86, 1.02, 1.08, 0.86], 0.3), ...both(paint, [1.02, 1.08, 0.7, 1.02, 1.21, 0.7, 1.02, 1.21, 0.9, 1.02, 1.08, 0.9], 0.4),
    ...both(RED, [0.5, 0.66, -2.11, 0.5, 0.86, -2.1, 0.86, 0.86, -2.1, 0.86, 0.66, -2.11], 0.5, true), band(WHITE, 0.3, 0.52, -2.115, 0.3, 0.66, -2.1, 0.5), ...both(CREAM, flip([0.5, 0.62, 2.09, 0.5, 0.8, 2.05, 0.84, 0.8, 2.05, 0.84, 0.62, 2.09]), 0.5, true),
  ];
};
export const OURS = car(MINT, hex('#dcf7ee'), hex('#6fb9a3'));

const CARGO = hex('#ffa269'), LOW = hex('#e88343'), PALE = hex('#ffd9bd'), CABIN: Line = [[-2.2, 0.62, 1.16], [-2.2, 2.9, 1.16], [-1.9, 3.06, 1.1], [-0.62, 3.06, 1.1], [-0.36, 2.9, 1.14], [-0.02, 1.72, 1.18], [0.08, 1.5, 1.18], [0.1, 0.62, 1.16]];
const TRUCK: Face[] = [
  ...box(hex('#3a4a45'), -1.02, 1.02, 0.6, 0.98, -8.3, -0.3), ...box(CARGO, -1.25, 1.25, 0.98, 3.85, -8.6, -2.5),
  ...both(LOW, [1.255, 0.98, -8.6, 1.255, 1.2, -8.6, 1.255, 1.2, -2.5, 1.255, 0.98, -2.5], 0.1), ...both(PALE, [1.255, 3.66, -8.6, 1.255, 3.85, -8.6, 1.255, 3.85, -2.5, 1.255, 3.66, -2.5], 0.1),
  ...Array.from({ length: 9 }, (_, i) => -8.3 + i * 0.62).flatMap((z) => both(LOW, [1.26, 1.34, z, 1.26, 3.52, z, 1.26, 3.52, z + 0.1, 1.26, 1.34, z + 0.1], 0.1)),
  { p: [-0.03, 1.2, -8.61, -0.03, 3.7, -8.61, 0.03, 3.7, -8.61, 0.03, 1.2, -8.61], c: LOW, over: 0.1 },
  ...hull(CABIN, [hex('#ff8f4f'), hex('#ff8f4f'), PALE, hex('#ff8f4f'), GLASS, hex('#ff8f4f'), hex('#ff8f4f')]), ...side(hex('#ff8f4f'), CABIN),
  ...both(GLASS, [1.185, 1.72, -1.62, 1.155, 2.72, -1.6, 1.15, 2.72, -0.5, 1.185, 1.72, -0.22], 0.2), ...both(LOW, [1.185, 0.72, -1.72, 1.19, 1.62, -1.72, 1.19, 1.62, -1.68, 1.185, 0.72, -1.68], 0.2), ...both(WHITE, [1.19, 1.4, -2.2, 1.19, 1.54, -2.2, 1.19, 1.54, 0.06, 1.19, 1.4, 0.08], 0.2),
  ...both(CREAM, flip([0.62, 0.82, 0.11, 0.62, 1.02, 0.11, 1.08, 1.02, 0.11, 1.08, 0.82, 0.11]), 0.3, true), ...both(TYRE, [1.2, 1.9, -0.12, 1.2, 2.5, -0.12, 1.36, 2.5, -0.02, 1.36, 1.9, -0.02], 0.3),
  ...wheel(-7.5, 0.52, 0.75, 1.2, TYRE, HUB), ...wheel(-6.2, 0.52, 0.75, 1.2, TYRE, HUB), ...wheel(-1.2, 0.52, 0.75, 1.2, TYRE, HUB),
];
const shrink = (faces: Face[], k: number, move = 0): Face[] => faces.map((f) => ({ ...f, p: f.p.map((v, i) => (i % 3 === 2 ? v + move : v) * k) }));
/** The same two on the scales. */
export const SMALL_CAR = shrink(OURS, 0.5), SMALL_TRUCK = shrink(TRUCK, 0.29, 4.2);

/** The headlights on the road. */
function beam(c: Pen, e: Eye, o: Place, power: number, from = 2.1, long = 17) {
  const N = 8;
  for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, w0 = 0.8 + a * 2.1, w1 = 0.8 + b * 2.1; if (shape(c, e, put(o, [-w0, 0.045, from + a * long, -w1, 0.045, from + b * long, w1, 0.045, from + b * long, w0, 0.045, from + a * long]))) { c.fillStyle = css(CREAM, power * (1 - a) ** 1.5); c.fill(); } }
}
export interface CarState { place: Place; /** 0 is off, 1 is the brake light. */ brake: number; hazard: number; beam: number }
export function drawCar(c: Pen, e: Eye, s: CarState, lamp: Lamp) {
  const o = s.place; shadow(c, e, o, [-0.92, 0.92, -2.05, 2.05], 1.15, lamp, 0.34); if (s.beam > 0) beam(c, e, o, s.beam);
  solid(c, e, o, OURS, lamp);
  for (const x of [-0.69, 0.69]) { const p = put(o, [x, 0.78, -2.12]), q = toScreen(e, p[0], p[1], p[2]), behind = (e.at[0] - o.x) * -Math.sin(o.turn) + (e.at[2] - o.z) * -Math.cos(o.turn) > 1.9; if (q && behind) { glow(c, q.x, q.y, q.m * 0.9, RED, 0.5 * s.brake); if (s.hazard) haze(c, q.x, q.y, q.m * 1.1, hex('#ffb03a'), s.hazard); } }
}
export function drawTruck(c: Pen, e: Eye, o: Place, lamp: Lamp) {
  shadow(c, e, o, [-1.25, 1.25, -8.6, -2.5], 3.6, lamp, 0.24); shadow(c, e, o, [-1.18, 1.18, -2.4, 0.1], 2.9, lamp, 0.24); solid(c, e, o, TRUCK, lamp);
}

/** The sign of the rupee as lines, so it looks the same on every computer. */
export function rupee(c: Pen, r: number, color: Rgb, alpha = 1, thick = 0.12) {
  const k = r / 92; c.beginPath(); c.moveTo(-26 * k, -36 * k); c.lineTo(26 * k, -36 * k); c.moveTo(-26 * k, -14 * k); c.lineTo(26 * k, -14 * k);
  c.moveTo(-26 * k, -36 * k); c.lineTo(-8 * k, -36 * k); c.bezierCurveTo(16 * k, -36 * k, 16 * k, 8 * k, -8 * k, 8 * k); c.lineTo(-26 * k, 8 * k); c.lineTo(12 * k, 42 * k);
  c.lineWidth = r * thick; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = css(color, alpha); c.stroke();
}
/** A gold coin that stands up. `turn` is how far it has turned, and `thick` is its edge. */
export function goldCoin(c: Pen, x: number, y: number, r: number, turn = 0, alpha = 1) {
  const cos = Math.cos(turn), k = Math.max(0.06, Math.abs(cos)), edge = Math.sin(turn) * Math.sign(cos || 1) * r * 0.16; c.save(); c.globalAlpha *= alpha; c.translate(x, y);
  c.fillStyle = '#d9992f'; c.beginPath(); c.ellipse(edge, 0, r * k, r, 0, 0, 7); c.fill(); c.scale(k, 1);
  c.fillStyle = '#eeb93f'; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.fillStyle = '#fbdc7d'; c.beginPath(); c.arc(-r * 0.02, -r * 0.03, r * 0.87, 0, 7); c.fill();
  c.beginPath(); c.arc(0, 0, r * 0.7, 0, 7); c.lineWidth = Math.max(0.8, r * 0.05); c.strokeStyle = '#eeb93f'; c.stroke(); rupee(c, r * 1.02, hex('#7a4d0b')); c.restore();
}
/** The money that is missing. It stands on the roof of our car: with each agent the ring closes a little more, and at the end the coin is real. */
export function drawToken(c: Pen, x: number, y: number, r: number, got: number, gold: number, squeeze = 1) {
  c.save(); c.translate(x, y); c.scale(squeeze, 1); c.fillStyle = css(DARK, 0.16); c.beginPath(); c.arc(r * 0.1, r * 0.12, r * 1.16, 0, 7); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, r * 1.14, 0, 7); c.fill(); c.lineWidth = r * 0.2; c.strokeStyle = '#d5e3dc'; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke();
  if (got > 0) { c.strokeStyle = css(TEAL); c.lineCap = 'butt'; c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, got) * Math.PI * 2); c.stroke(); }
  if (gold < 1) rupee(c, r * 0.98, INK, 1 - gold, 0.13); if (gold > 0) goldCoin(c, 0, 0, r * 1.14 * gold, (1 - gold) * 3);
  c.restore();
}

const ROOFS = [['#ffffff', '#ff9a5c'], ['#fffaf0', '#f8d877'], ['#ffffff', '#86d2bd'], ['#fff6ec', '#ffb384'], ['#ffffff', '#5fb8a2'], ['#fdfdf8', '#ff9a5c'], ['#eafaf3', '#e9f3ee'], ['#ffffff', '#86d2bd'], ['#fff3dc', '#ffffff'], ['#ffffff', '#f4c95f']].map((t) => t.map(hex));
/** A house that is 1 wide, for each colour. */
const HOUSES: Face[][] = ROOFS.map(([wall, roof], n) => {
  const w = 0.5, d = n % 3 === 1 ? 0.36 : 0.3, h = n % 4 === 2 ? 0.62 : 0.4, r = h + 0.34, o = 0.05, pane = hex('#8fb8ab'), window = (x: number, y: number): Face => ({ p: [x - 0.055, y - 0.07, -d - 0.002, x - 0.055, y + 0.07, -d - 0.002, x + 0.055, y + 0.07, -d - 0.002, x + 0.055, y - 0.07, -d - 0.002], c: pane, over: 0.05 });
  /** The same on both ends of the house. */
  const atEnd = (z: number, y0: number, y1: number, half: number, tone: Rgb) => both(tone, [w + 0.002, y0, z - half, w + 0.002, y1, z - half, w + 0.002, y1, z + half, w + 0.002, y0, z + half], 0.05);
  const gable = (x: number, sign: number): Face => ({ p: sign > 0 ? [x, 0, -d, x, h, -d, x, r, 0, x, h, d, x, 0, d] : [x, 0, d, x, h, d, x, r, 0, x, h, -d, x, 0, -d], c: wall });
  return [{ p: [-w, 0, -d, -w, h, -d, w, h, -d, w, 0, -d], c: wall }, { p: [w, 0, d, w, h, d, -w, h, d, -w, 0, d], c: wall }, gable(w, 1), gable(-w, -1),
    { p: [-w - o, h - 0.05, -d - o, -w - o, r + 0.02, 0, w + o, r + 0.02, 0, w + o, h - 0.05, -d - o], c: roof, over: 0.03 }, { p: [w + o, h - 0.05, d + o, w + o, r + 0.02, 0, -w - o, r + 0.02, 0, -w - o, h - 0.05, d + o], c: roof, over: 0.03 },
    window(-0.28, h * 0.55), window(0.28, h * 0.55), ...(h > 0.5 ? [window(0, h * 0.72)] : []), ...atEnd(-0.13, h * 0.42, h * 0.42 + 0.14, 0.05, pane), ...atEnd(0.13, h * 0.42, h * 0.42 + 0.14, 0.05, pane), ...atEnd(0, h + 0.02, h + 0.13, 0.04, pane), { p: [-0.06, 0, -d - 0.002, -0.06, 0.2, -d - 0.002, 0.06, 0.2, -d - 0.002, 0.06, 0, -d - 0.002], c: hex('#5f9486'), over: 0.05 },
    ...box(wall, 0.2, 0.3, h + 0.12, r + 0.12, -0.06, 0.04, 0.02)];
});
/** The same houses from far away: only the walls, the roof and the chimney. */
const FAR_HOUSES = HOUSES.map((h) => h.filter((face) => face.over !== 0.05));
export function drawHouse(c: Pen, e: Eye, o: Place, size: number, look: number, lamp: Lamp, f: number) { const wide = (size * e.f) / Math.max(1, depthOf(e, o.x, o.y, o.z)); solid(c, e, o, (wide < 17 ? FAR_HOUSES : HOUSES)[look], lamp, f, size, wide < 46); }

export function drawMill(c: Pen, e: Eye, o: Place, high: number, time: number, lamp: Lamp, f: number) {
  const top = toScreen(e, o.x, o.y + high, o.z), foot = toScreen(e, o.x, o.y, o.z); if (!top || !foot || top.x + top.m * high * 0.6 < 0 || top.x - top.m * high * 0.6 > e.w) return;
  const w = top.m, tone = (t: number) => css(mixRgb(mixRgb(WHITE, hex('#a9cabd'), t), lamp.fog, f * 0.8)), k = high * 0.027;
  c.fillStyle = tone(0.1); c.beginPath(); c.moveTo(foot.x - w * k, foot.y); c.lineTo(top.x - w * k * 0.5, top.y); c.lineTo(top.x + w * k * 0.5, top.y); c.lineTo(foot.x + w * k, foot.y); c.fill();
  c.fillStyle = tone(0.62); c.beginPath(); c.moveTo(foot.x + w * k * 0.2, foot.y); c.lineTo(top.x + w * k * 0.1, top.y); c.lineTo(top.x + w * k * 0.5, top.y); c.lineTo(foot.x + w * k, foot.y); c.fill();
  for (let i = 0; i < 3; i++) { const a = time * 0.55 + (i * Math.PI * 2) / 3, long = high * 0.46 * w, x = Math.cos(a), y = Math.sin(a); for (const [s, t] of [[-1, 0.05], [1, 0.4]] as const) { c.fillStyle = tone(t); c.beginPath(); c.moveTo(top.x, top.y); c.lineTo(top.x + x * long * 0.18 - y * s * w * k * 0.75, top.y + y * long * 0.18 + x * s * w * k * 0.75); c.lineTo(top.x + x * long, top.y + y * long); c.fill(); } }
  c.fillStyle = tone(0.2); c.beginPath(); c.arc(top.x, top.y, w * k * 0.85, 0, 7); c.fill();
}

const POLE = box(hex('#5a6b65'), -0.08, 0.08, 0, 4.6, -0.08, 0.08), LAMPS = box(hex('#1b2a26'), -0.42, 0.42, 3.3, 5.6, -0.24, 0.24), FRAME = box(WHITE, -0.5, 0.5, 3.22, 5.68, -0.2, 0.2);
/** A traffic light. It turns a little to the camera. `go` 0 is red and 1 is green. */
export function drawSignal(c: Pen, e: Eye, o: Place, go: number, lamp: Lamp, size = 1, f = 0) {
  shadow(c, e, o, [-0.4, 0.4, -0.2, 0.2], 5.2, lamp, 0.14 * (1 - f), size); solid(c, e, o, POLE, lamp, f, size); solid(c, e, o, FRAME, lamp, f, size); solid(c, e, o, LAMPS, lamp, f, size);
  ([[5.13, RED, 1 - go], [4.45, hex('#ffc14a'), 0], [3.77, hex('#5fd08a'), go]] as const).forEach(([up, color, on]) => {
    const p = put(o, [0, up, -0.26], size), q = toScreen(e, p[0], p[1], p[2]); if (!q) return; const r = q.m * 0.25 * size;
    c.beginPath(); c.ellipse(q.x, q.y, r * Math.max(0.5, Math.abs(Math.cos(o.turn - Math.atan2(e.ahead[0], e.ahead[2])))), r, 0, 0, 7); c.fillStyle = css(mixRgb(hex('#3b4c46'), color, on)); c.fill(); if (on > 0.05) { haze(c, q.x, q.y, r * 5, color, 0.5 * on); haze(c, q.x - r * 0.25, q.y - r * 0.3, r * 0.9, WHITE, 0.75 * on); }
  });
}

const RING = 84; export const RING_UP = 3.7, RING_WIDE = 6.65;
/** The ring of an agent: it stands over the road. `done` fills it with colour from the left foot to the right foot. `big` makes it larger when it is seen from high above. */
export function drawGate(c: Pen, e: Eye, o: Place, tone: Rgb, done: number, lamp: Lamp, big = 1, f = 0, alpha = 1, thick = 1) {
  const s = toScreen(e, o.x, o.y + RING_UP * big, o.z); if (!s || alpha < 0.02) return; const m = s.m * big, parts = m > 14 ? RING : 40, W = 0.62 * thick, R = RING_WIDE;
  const foot = Math.acos(-RING_UP / RING_WIDE) * 1.003, at = (t: number, r: number, z: number): P3 => { const a = foot - t * foot * 2; return [o.x - Math.sin(a) * r * big, o.y + (RING_UP + Math.cos(a) * r) * big, o.z + z * big]; };
  /** A part of the ring between two radii. With `down` it is its shadow on the ground. */
  const band = (from: number, to: number, r: number, wide: number, z: number, color: string, down = false) => {
    if (to - from < 0.002) return; const n = Math.max(2, Math.ceil(parts * (to - from))); c.beginPath();
    for (let i = 0; i < n * 2 + 2; i++) { const far = i <= n, p = at(from + ((to - from) * (far ? i : n * 2 + 1 - i)) / n, far ? r + wide / 2 : r - wide / 2, z); if (down) { const up = p[1] - o.y; p[0] += lamp.fall[0] * up * 0.8; p[1] = o.y + 0.03; p[2] += lamp.fall[1] * up * 0.8; } const q = toScreen(e, p[0], p[1], p[2]); if (!q) return; if (i) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y); }
    c.closePath(); c.fillStyle = color; c.fill();
  };
  const mist = (x: Rgb) => mixRgb(x, lamp.fog, f), dark = mixRgb(tone, hex('#2c6f5f'), 0.34), pale = hex('#cfded6'), k = done > 0.004 ? done : 0; c.save(); c.globalAlpha *= alpha;
  band(0, 1, R, 0.3 * thick, 0, css(DARK, 0.15 * (1 - f)), true);
  for (const z of [0.85, 0.43]) { band(k, 1, R, W, z, css(mist(pale))); band(0, k, R, W, z, css(mist(dark))); }
  band(k, 1, R, W, 0, css(mist(WHITE))); band(k, 1, R - W * 0.36, W * 0.26, 0, css(mist(hex('#e2ebe6')))); band(0, k, R, W, 0, css(mist(tone))); band(0, k, R - W * 0.36, W * 0.26, 0, css(mist(mixRgb(tone, dark, 0.5)))); if (m > 9) band(0.02, Math.min(k, 0.72), R + W * 0.24, W * 0.13, 0, css([255, 255, 255], 0.55));
  if (done > 0.01 && done < 0.995) { const q = toScreen(e, ...at(done, RING_WIDE, -0.1)); if (q) { haze(c, q.x, q.y, m * 1.7, WHITE, 0.9); c.fillStyle = '#fff'; c.beginPath(); c.arc(q.x, q.y, m * 0.44, 0, 7); c.fill(); c.fillStyle = css(tone); c.beginPath(); c.arc(q.x, q.y, m * 0.26, 0, 7); c.fill(); } }
  c.restore();
  for (const t of [0, 1]) { const [x, , z] = at(t, RING_WIDE, 0.4), on = t ? done > 0.99 : done > 0.01, stand = mixRgb(on ? dark : pale, WHITE, 0.25); solid(c, e, { x, y: o.y, z, turn: 0 }, box(stand, -0.55, 0.55, -0.3, 0.34, -0.72, 0.72), lamp, f, big); }
}
/** How much of an agent's work is done, as a soft step. */
export const step = (from: number, to: number, v: number) => soft(from, to, v);
