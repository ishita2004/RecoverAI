/** The things that stand on the road: the car, the truck, the signal and the gates. */
import { css, depthOf, glow, halo, hex, mixRgb, shape, toScreen, wire, type Eye, type P3, type Rgb } from '../engine/space';

export type Pen = CanvasRenderingContext2D;
export const MINT = hex('#a8e6d3'), SUN = hex('#f8e08a'), ORANGE = hex('#ff9a5c'), WHITE = hex('#f3f5f2'), GLASS = hex('#0c1a18'), RED = hex('#ff4b3a'), GOLD = hex('#ffd76a'), SPARK = hex('#8ff5d2');
export interface Place { x: number; y: number; z: number; turn: number }
interface Face { p: number[]; c: Rgb; shine?: number; /** Lies on another face, so it is painted after it. */ over?: boolean }

/** Moves points from the space of a thing to the place where it stands. */
export function put(o: Place, p: number[], size = 1): number[] {
  const sin = Math.sin(o.turn), cos = Math.cos(o.turn), out = new Array<number>(p.length);
  for (let i = 0; i < p.length; i += 3) { const x = p[i] * size, z = p[i + 2] * size; out[i] = o.x + x * cos + z * sin; out[i + 1] = o.y + p[i + 1] * size; out[i + 2] = o.z - x * sin + z * cos; }
  return out;
}

/** Draws a thing made of flat faces, the far ones first. Faces that look away are left out. */
export function solid(c: Pen, e: Eye, o: Place, faces: Face[], day: number, tint: Rgb) {
  const list: { p: number[]; far: number; c: Rgb }[] = [];
  for (const face of faces) {
    const p = put(o, face.p), n = p.length / 3;
    const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2], bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const size = Math.hypot(nx, ny, nz) || 1; nx /= size; ny /= size; nz /= size;
    if ((p[0] - e.at[0]) * nx + (p[1] - e.at[1]) * ny + (p[2] - e.at[2]) * nz >= 0) continue;
    let far = 0; for (let i = 0; i < n; i++) far += depthOf(e, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    // Light comes from above and, later in the day, from the sun in front.
    const light = face.shine ?? Math.max(0.16, 0.42 + 0.4 * ny + 0.12 * nx + (0.1 + 0.3 * day) * nz) * (0.94 + 0.2 * day);
    list.push({ p, far: far / n - (face.over ? 4 : 0), c: face.shine === undefined ? mixRgb([face.c[0] * light, face.c[1] * light, face.c[2] * light], tint, 0.05) : face.c });
  }
  list.sort((a, b) => b.far - a.far);
  c.lineWidth = 0.7;
  for (const f of list) if (shape(c, e, f.p)) { c.fillStyle = c.strokeStyle = css(f.c); c.fill(); c.stroke(); }
}

/** The same face on the left and on the right. The order of the points says which side is outside. */
const both = (c: Rgb, p: number[], shine?: number, over?: boolean): Face[] => [{ p, c, shine, over }, { p: Array.from({ length: p.length / 3 }, (_, i) => { const k = (p.length / 3 - 1 - i) * 3; return [-p[k], p[k + 1], p[k + 2]]; }).flat(), c, shine, over }];
const detail = (c: Rgb, p: number[]) => both(c, p, undefined, true);
/** A face across the thing, from left to right, between two edges. */
const band = (c: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, shine?: number): Face => ({ p: [-x0, y0, z0, -x1, y1, z1, x1, y1, z1, x0, y0, z0], c, shine });
const box = (c: Rgb, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, shine?: number): Face[] => [
  { p: [x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0], c, shine }, { p: [x1, y0, z1, x1, y1, z1, x0, y1, z1, x0, y0, z1], c, shine },
  { p: [x0, y0, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0], c, shine }, { p: [x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1], c, shine }, { p: [x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0], c, shine }];
const wheel = (z: number, r: number, x0: number, x1: number): Face[] => {
  const ring = Array.from({ length: 10 }, (_, i) => [Math.cos((i / 10) * Math.PI * 2) * r + r, Math.sin((i / 10) * Math.PI * 2) * r + z]);
  const tyre = hex('#1a2422');
  return [...both(tyre, ring.flatMap(([y, d]) => [x1, y, d])), ...ring.flatMap(([y, d], i) => { const [y2, d2] = ring[(i + 1) % 10]; return both(tyre, [x0, y2, d2, x1, y2, d2, x1, y, d, x0, y, d]); })];
};

const car = (paint: Rgb): Face[] => [
  ...wheel(-1.32, 0.34, 0.6, 0.9), ...wheel(1.34, 0.34, 0.6, 0.9),
  band(hex('#22302c'), 0.84, 0.3, -2.06, 0.88, 0.52, -2.12), band(paint, 0.88, 0.52, -2.12, 0.9, 0.8, -2.12), band(paint, 0.9, 0.8, -2.12, 0.83, 0.99, -1.98), band(paint, 0.83, 0.99, -1.98, 0.86, 1.03, -1.5),
  band(GLASS, 0.8, 1.04, -1.46, 0.64, 1.43, -0.98), band(paint, 0.86, 1.02, -1.5, 0.8, 1.05, -1.46), band(paint, 0.64, 1.43, -0.98, 0.66, 1.48, -0.8), band(paint, 0.66, 1.48, -0.8, 0.66, 1.45, 0.1), band(GLASS, 0.66, 1.45, 0.1, 0.84, 1, 0.8), band(paint, 0.84, 1, 0.8, 0.8, 0.8, 1.9), band(paint, 0.8, 0.8, 1.9, 0.86, 0.6, 2.1), band(paint, 0.86, 0.6, 2.1, 0.82, 0.3, 2.04),
  ...both(paint, [0.84, 0.3, -2.06, 0.9, 0.8, -2.12, 0.83, 0.99, -1.98, 0.86, 1.03, -1.5, 0.84, 1, 0.8, 0.8, 0.8, 1.9, 0.86, 0.6, 2.1, 0.82, 0.3, 2.04]),
  ...detail(GLASS, [0.86, 1.03, -1.46, 0.66, 1.44, -0.94, 0.66, 1.42, 0.08, 0.84, 1, 0.76]),
  ...detail(hex('#dcfbf1'), [0.905, 0.76, -2.08, 0.905, 0.81, -2.08, 0.862, 0.83, 1.86, 0.862, 0.78, 1.86]), ...detail(hex('#5f9486'), [0.9, 0.36, -0.42, 0.88, 0.99, -0.42, 0.88, 0.99, -0.38, 0.9, 0.36, -0.38]),
];
const OURS = car(MINT);
const CARGO = hex('#ff9a5c'), CAB = hex('#ff8442'), FRAME = hex('#e8773a');
const TRUCK: Face[] = [
  ...wheel(-7.2, 0.5, 0.75, 1.15), ...wheel(-5.9, 0.5, 0.75, 1.15), ...wheel(-1.1, 0.5, 0.75, 1.15),
  ...box(hex('#26332f'), -1.05, 1.05, 0.62, 0.95, -8.2, -0.2), ...box(CARGO, -1.25, 1.25, 0.95, 3.75, -8.4, -2.4), ...box(CAB, -1.18, 1.18, 0.6, 2.95, -2.1, 0),
  ...Array.from({ length: 10 }, (_, i) => -8.3 + i * 0.6).flatMap((z) => detail(FRAME, [1.26, 1.12, z, 1.26, 3.6, z, 1.26, 3.6, z + 0.3, 1.26, 1.12, z + 0.3])),
  ...detail(hex('#ffd9bf'), [1.27, 3.62, -8.4, 1.27, 3.75, -8.4, 1.27, 3.75, -2.4, 1.27, 3.62, -2.4]), ...detail(hex('#fff0e2'), [1.19, 1.42, -2.1, 1.19, 1.54, -2.1, 1.19, 1.54, 0, 1.19, 1.42, 0]),
  ...detail(GLASS, [1.19, 1.75, -1.55, 1.19, 2.65, -1.55, 1.19, 2.65, -0.3, 1.19, 1.75, -0.15]), { p: [1.02, 1.75, 0.01, 1.02, 2.7, 0.01, -1.02, 2.7, 0.01, -1.02, 1.75, 0.01], c: GLASS },
];

export interface CarState { place: Place; day: number; tint: Rgb; /** 0 is off, 1 is the brake light. */ brake: number; hazard: number; beam: number }
export function drawCar(c: Pen, e: Eye, s: CarState) {
  const o = s.place, at = toScreen(e, o.x, o.y, o.z);
  shadow(c, e, o, 1.15, 2.4, 0.5 - 0.15 * s.day);
  if (s.beam > 0) beam(c, e, o, s.beam);
  solid(c, e, o, OURS, s.day, s.tint);
  if (!at) return;
  // The light bar across the back, and the four corners when something is wrong.
  const bar = put(o, [-0.8, 0.7, -2.14, -0.8, 0.79, -2.14, 0.8, 0.79, -2.14, 0.8, 0.7, -2.14]), red = mixRgb(hex('#7c1c14'), RED, 0.35 + 0.65 * s.brake);
  const behind = depthOf(e, o.x - Math.sin(o.turn) * 2, o.y, o.z - Math.cos(o.turn) * 2) < depthOf(e, o.x, o.y, o.z);
  if (behind) {
    if (shape(c, e, bar)) { c.fillStyle = css(red); c.fill(); }
    for (const side of [-0.74, 0.74]) { const p = put(o, [side, 0.75, -2.15]), q = toScreen(e, p[0], p[1], p[2]); if (q) { glow(c, q.x, q.y, q.m * 1.15, RED, 0.35 + 0.5 * s.brake); if (s.hazard) glow(c, q.x, q.y, q.m * 1.9, ORANGE, s.hazard); } }
    const mid = put(o, [0, 0.4, -2.4]), g = toScreen(e, mid[0], o.y + 0.02, mid[2]);
    if (g) glow(c, g.x, g.y, g.m * 2.6, RED, 0.16 + 0.2 * s.brake, 0.3);
  }
}
export function shadow(c: Pen, e: Eye, o: Place, wide: number, long: number, dark: number) {
  if (shape(c, e, put(o, Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [Math.cos(a) * wide * 1.12, 0.02, Math.sin(a) * long * 1.06]; }).flat()))) { c.fillStyle = css([2, 7, 6], dark); c.fill(); }
}
/** The headlights on the road. */
function beam(c: Pen, e: Eye, o: Place, power: number) {
  const at = [2.1, 4, 6.4, 9.2, 12.6, 16.8, 22, 28, 35], light = hex('#fff0b8');
  c.globalCompositeOperation = 'lighter';
  for (const [spread, alpha] of [[5.4, 0.21], [2.9, 0.21]] as const) for (let i = 0; i < at.length - 1; i++) {
    const w0 = 0.75 + (spread - 0.75) * (at[i] / 35), w1 = 0.75 + (spread - 0.75) * (at[i + 1] / 35);
    if (shape(c, e, put(o, [-w0, 0.04, at[i], -w1, 0.04, at[i + 1], w1, 0.04, at[i + 1], w0, 0.04, at[i]]))) { c.fillStyle = css(light, alpha * power * (1 - i / (at.length - 1)) ** 1.4); c.fill(); }
  }
  c.globalCompositeOperation = 'source-over';
}

export function drawTruck(c: Pen, e: Eye, o: Place, day: number, tint: Rgb, brake: number) {
  beam(c, e, { ...o, z: o.z - 1.8 }, 1.25);
  shadow(c, e, { ...o, z: o.z - 4.2 }, 1.5, 4.6, 0.55);
  solid(c, e, o, TRUCK, day, tint);
  for (const z of [-8, -6.6, -5.2, -3.8, -2.5]) { const p = put(o, [1.28, 1.02, z]), q = toScreen(e, p[0], p[1], p[2]); if (q && e.at[0] > p[0]) { c.fillStyle = css(hex('#ffd08a')); c.fillRect(q.x - q.m * 0.07, q.y - q.m * 0.05, q.m * 0.14, q.m * 0.1); glow(c, q.x, q.y, q.m * 0.55, ORANGE, 0.6); } }
  for (const side of [-0.95, 0.95]) {
    const p = put(o, [side, 0.95, 0.05]), q = toScreen(e, p[0], p[1], p[2]), r = put(o, [side, 1.05, -8.45]), t = toScreen(e, r[0], r[1], r[2]);
    if (q) glow(c, q.x, q.y, q.m * 2, hex('#fff0b8'), 0.75);
    if (t) glow(c, t.x, t.y, t.m * 1.5, RED, 0.35 + brake * 0.6);
  }
}

/** The signal at the accident. It stands on the far side of the road and turns a little to the camera. */
export function drawSignal(c: Pen, e: Eye, x: number, y: number, z: number, go: number, day: number, tint: Rgb) {
  const o = { x, y, z, turn: -0.95 }, out = put(o, [0, 0, -0.3]);
  solid(c, e, o, [...box(hex('#3b4a45'), -0.09, 0.09, 0, 5.3, -0.09, 0.09), ...box(hex('#14201d'), -0.5, 0.5, 3.75, 6.35, -0.26, 0.26)], day, tint);
  ([[5.85, RED, 1 - go], [5.05, hex('#ffc14a'), 0], [4.25, hex('#5ff0a0'), go]] as const).forEach(([up, color, on]) => {
    const q = toScreen(e, out[0], y + up, out[2]);
    if (!q) return;
    c.beginPath(); c.ellipse(q.x, q.y, q.m * 0.25, q.m * 0.31, 0, 0, 7); c.fillStyle = css(mixRgb(hex('#22312d'), color, on)); c.fill();
    if (on > 0) { glow(c, q.x, q.y, q.m * 1.7, color, on); glow(c, q.x, q.y, q.m * 6, color, 0.45 * on); }
  });
  const g = toScreen(e, x + 4, y + 0.03, z - 2.5);
  if (g) glow(c, g.x, g.y, g.m * 7, mixRgb(RED, hex('#5ff0a0'), go), 0.42, 0.2);
}

const RING = 84, LOW = 4, WIDE = 6.1;
/** The gate of an agent: a ring of light around the road. `done` fills it from the left foot to the right foot. `big` makes it larger when it is seen from high above, `air` is how much of its light is seen around it. */
export function drawGate(c: Pen, e: Eye, o: Place, color: Rgb, lit: number, done: number, time: number, big = 1, air = 1) {
  const s = toScreen(e, o.x, o.y + LOW * big, o.z);
  if (!s) return;
  const foot = Math.acos(-LOW / WIDE) * 1.004, at = (t: number, r = WIDE): P3 => { const a = foot - t * foot * 2; return [o.x - Math.sin(a) * r * big, o.y + (LOW + Math.cos(a) * r) * big, o.z]; };
  const arc = (from: number, to: number) => { const n = Math.max(2, Math.ceil(RING * (to - from))), p: number[] = []; for (let i = 0; i <= n; i++) p.push(...at(from + ((to - from) * i) / n)); return p; };
  const near = Math.min(1, Math.max(0, (s.depth - 1.5) / 5)), m = s.m * big; // It fades a little when the car goes through it.
  c.lineCap = 'round'; c.lineJoin = 'round';
  const line = (p: number[], width: number, style: string, least = 0.8) => { c.beginPath(); wire(c, e, p); c.lineWidth = Math.max(least, width * m); c.strokeStyle = style; c.stroke(); };
  const all = arc(0, 1);
  line(all, 0.34, css(mixRgb(hex('#20302c'), color, 0.12 + 0.12 * lit), 0.9 * near)); line(all, 0.09, css(color, (0.2 + 0.25 * lit) * near));
  if (done > 0.002) {
    const part = arc(0, done);
    const w = toScreen(e, o.x + WIDE * big, o.y + LOW * big, o.z), v = Math.abs(w ? w.x - s.x : WIDE * m); // The light around the ring grows with the work.
    halo(c, s.x, s.y, v, WIDE * m, LOW / WIDE, color, (0.25 + 0.75 * done) * near * air);
    line(part, 0.3, css(color, near), 1.4); line(part, 0.12, css(mixRgb(color, [255, 255, 255], 0.75), near));
    if (done < 1) { const h = at(done), q = toScreen(e, ...h); if (q) glow(c, q.x, q.y, m * 2.6, color, near); }
  }
  // Small marks inside the ring that turn slowly.
  if (s.depth < 90) {
    c.beginPath();
    for (let i = 0; i < 44; i++) { const t = (((i + time * 0.35) / 44) % 1 + 1) % 1, a = toScreen(e, ...at(t, WIDE - 0.42)), b = toScreen(e, ...at(t, WIDE - (i % 4 ? 0.62 : 0.86))); if (a && b) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); } }
    c.lineWidth = Math.max(0.7, 0.05 * m); c.strokeStyle = css(color, (0.25 + 0.4 * lit) * near); c.stroke();
  }
  for (const t of [0, 1]) { const f = at(t), q = toScreen(e, f[0], o.y + 0.1, f[2]); if (q) glow(c, q.x, q.y, m * 2.4, color, (0.25 + 0.55 * lit) * near, 0.55); }
  const g = toScreen(e, o.x, o.y + 0.04, o.z);
  if (g) glow(c, g.x, g.y, m * 8, color, (0.12 + 0.3 * lit) * near, 0.2);
}
const small = (faces: Face[], k: number): Face[] => faces.map((f) => ({ ...f, p: f.p.map((v) => v * k) }));
/** The same two on the scales. */
export const MINI_CAR = small(OURS, 0.46), MINI_TRUCK = small(TRUCK.map((f) => ({ ...f, p: f.p.map((v, i) => (i % 3 === 2 ? v + 4.2 : v)) })), 0.27);
