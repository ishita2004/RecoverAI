/** A small 3D space for the landing page, drawn with the plain canvas, so it also runs on a computer without a graphics card.
 *  Everything is in metres: x goes to the right, y up and z along the road. */
export type P3 = [x: number, y: number, z: number];
export type Rgb = [r: number, g: number, b: number];
export interface Eye { at: P3; right: P3; up: P3; ahead: P3; f: number; cx: number; cy: number; w: number; h: number }

export const clamp = (v: number, low = 0, high = 1) => (v < low ? low : v > high ? high : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const soft = (from: number, to: number, v: number) => { const t = clamp((v - from) / (to - from)); return t * t * (3 - 2 * t); };
export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const css = (c: Rgb, alpha = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${alpha < 0 ? 0 : alpha > 1 ? 1 : +alpha.toFixed(3)})`;
export const hex = (s: string): Rgb => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as Rgb;

/** A camera that stands at one point and looks at another. */
export function lookAt(from: P3, to: P3, view: { f: number; cx: number; cy: number; w: number; h: number }): Eye {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], flat = Math.hypot(dx, dz) || 1, all = Math.hypot(flat, dy) || 1;
  const sin = dx / flat, cos = dz / flat, rise = dy / all, level = flat / all;
  return { at: from, right: [cos, 0, -sin], up: [-sin * rise, level, -cos * rise], ahead: [sin * level, rise, cos * level], ...view };
}

const NEAR = 0.5;
/** The piece of the picture that is painted now. What is outside of it is left out. */
export const pane = { l: 0, r: 1e9, h: 1e9, k: 1 };
export const depthOf = (e: Eye, x: number, y: number, z: number) => (x - e.at[0]) * e.ahead[0] + (y - e.at[1]) * e.ahead[1] + (z - e.at[2]) * e.ahead[2];

/** Where a point is on the screen, how far away it is, and how many pixels one metre is there. Null when it is behind the camera. */
export function toScreen(e: Eye, x: number, y: number, z: number): { x: number; y: number; depth: number; m: number } | null {
  const a = x - e.at[0], b = y - e.at[1], c = z - e.at[2], depth = a * e.ahead[0] + b * e.ahead[1] + c * e.ahead[2];
  if (depth < NEAR) return null;
  const m = e.f / depth;
  return { x: e.cx + (a * e.right[0] + b * e.right[1] + c * e.right[2]) * m, y: e.cy - (a * e.up[0] + b * e.up[1] + c * e.up[2]) * m, depth, m };
}

/** Where a far away direction is on the screen, for the sun, the stars and the mountains. */
export function skyPoint(e: Eye, turn: number, rise: number): [x: number, y: number] | null {
  const a = Math.sin(turn), b = Math.tan(rise), c = Math.cos(turn), depth = a * e.ahead[0] + b * e.ahead[1] + c * e.ahead[2];
  if (depth < 0.05) return null;
  return [e.cx + ((a * e.right[0] + c * e.right[2]) / depth) * e.f, e.cy - ((a * e.up[0] + b * e.up[1] + c * e.up[2]) / depth) * e.f];
}

let view = new Float64Array(192), cut = new Float64Array(256);
/** Makes a path of a flat shape. The part behind the camera is cut off. False when nothing of it can be seen. */
export function shape(c: CanvasRenderingContext2D, e: Eye, p: ArrayLike<number>): boolean {
  const n = p.length / 3;
  if (view.length < n * 3) { view = new Float64Array(n * 3); cut = new Float64Array(n * 4 + 8); }
  let near = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i * 3] - e.at[0], b = p[i * 3 + 1] - e.at[1], d = p[i * 3 + 2] - e.at[2];
    view[i * 3] = a * e.right[0] + b * e.right[1] + d * e.right[2]; view[i * 3 + 1] = a * e.up[0] + b * e.up[1] + d * e.up[2];
    if ((view[i * 3 + 2] = a * e.ahead[0] + b * e.ahead[1] + d * e.ahead[2]) < NEAR) near++;
  }
  if (near === n) return false;
  let count = 0, left = 1e9, right = -1e9, top = 1e9, low = -1e9;
  const put = (x: number, y: number, z: number) => {
    const m = e.f / z, sx = e.cx + x * m, sy = e.cy - y * m;
    cut[count * 2] = sx; cut[count++ * 2 + 1] = sy;
    if (sx < left) left = sx; if (sx > right) right = sx; if (sy < top) top = sy; if (sy > low) low = sy;
  };
  for (let i = 0; i < n; i++) {
    const x = view[i * 3], y = view[i * 3 + 1], z = view[i * 3 + 2];
    if (near) {
      const j = (i + n - 1) % n, z0 = view[j * 3 + 2];
      if (z0 < NEAR !== z < NEAR) { const t = (NEAR - z0) / (z - z0); put(mix(view[j * 3], x, t), mix(view[j * 3 + 1], y, t), NEAR); }
      if (z < NEAR) continue;
    }
    put(x, y, z);
  }
  if (count < 3 || right < pane.l || left > pane.r || low < 0 || top > pane.h) return false;
  c.beginPath(); c.moveTo(cut[0], cut[1]);
  for (let i = 1; i < count; i++) c.lineTo(cut[i * 2], cut[i * 2 + 1]);
  c.closePath();
  return true;
}

/** Adds a line through the points to the path. Pieces behind the camera are left out. Gives back the pixels of one metre at its middle. */
export function wire(c: CanvasRenderingContext2D, e: Eye, p: ArrayLike<number>, close = false): number {
  const n = p.length / 3;
  let last: ReturnType<typeof toScreen> = null, sum = 0, seen = 0;
  for (let i = 0; i < n + (close ? 1 : 0); i++) {
    const k = (i % n) * 3, s = toScreen(e, p[k], p[k + 1], p[k + 2]);
    if (s) { if (last) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); sum += s.m; seen++; }
    last = s;
  }
  return seen ? sum / seen : 0;
}

export type Sheet = HTMLCanvasElement | OffscreenCanvas;
export const sheetOf = (w: number, h = w): Sheet => typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: w, height: h }) : new OffscreenCanvas(w, h);

/** A soft change of colour made of thin bars on whole pixels. Without a graphics card this is many times faster than a gradient. */
export function fade(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, upright: boolean, step: number, colour: (t: number) => string) {
  const from = upright ? x : y, all = upright ? w : h, n = Math.max(1, Math.round(all / step)), whole = (v: number) => Math.round(v * pane.k) / pane.k;
  for (let i = 0; i < n; i++) {
    const a = whole(from + (all * i) / n), b = whole(from + (all * (i + 1)) / n);
    if (b <= a || (upright ? b < pane.l || a > pane.r : b < 0 || a > pane.h)) continue;
    c.fillStyle = colour((i + 0.5) / n); if (upright) c.fillRect(a, y, b - a, h); else c.fillRect(x, a, w, b - a);
  }
}
const glows = new Map<string, Sheet>();
/** A soft light. Each colour is drawn once and then copied, which is much faster than a new one every time. */
export function glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: Rgb, alpha: number, flat = 1) {
  if (alpha <= 0.004 || r < 0.6 || x + r < pane.l || x - r > pane.r || y + r * flat < 0 || y - r * flat > pane.h) return;
  const key = color.map(Math.round).join();
  let dot = glows.get(key);
  if (!dot) {
    dot = sheetOf(128);
    const d = dot.getContext('2d') as CanvasRenderingContext2D, g = d.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [at, a] of [[0, 1], [0.08, 0.72], [0.2, 0.4], [0.38, 0.17], [0.62, 0.05], [1, 0]] as const) g.addColorStop(at, css(color, a));
    d.fillStyle = g; d.fillRect(0, 0, 128, 128);
    if (glows.size > 90) glows.clear(); // The colours change slowly with the time of day.
    glows.set(key, dot);
  }
  const before = c.globalAlpha;
  c.globalAlpha = clamp(alpha); c.globalCompositeOperation = 'lighter';
  c.drawImage(dot, x - r, y - r * flat, r * 2, r * 2 * flat);
  c.globalAlpha = before; c.globalCompositeOperation = 'source-over';
}

const hazes = new Map<string, Sheet>();
/** A soft cloud of colour for the daytime. It covers what is behind it a little, where `glow` adds light and would turn a bright picture white. */
export function haze(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: Rgb, alpha: number, flat = 1) {
  if (alpha <= 0.004 || r < 0.6 || x + r < pane.l || x - r > pane.r || y + r * flat < 0 || y - r * flat > pane.h) return;
  const key = color.map(Math.round).join(); let dot = hazes.get(key);
  if (!dot) {
    dot = sheetOf(128); const d = dot.getContext('2d') as CanvasRenderingContext2D, g = d.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, css(color, (1 - soft(0, 1, i / 10)) ** 1.25));
    d.fillStyle = g; d.fillRect(0, 0, 128, 128); if (hazes.size > 90) hazes.clear(); hazes.set(key, dot);
  }
  const before = c.globalAlpha; c.globalAlpha = before * clamp(alpha); c.drawImage(dot, x - r, y - r * flat, r * 2, r * 2 * flat); c.globalAlpha = before;
}

const rings = new Map<string, Sheet>();
/** The light around a ring that stands on the ground, with its middle `low` ring sizes above it. */
export function halo(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, low: number, color: Rgb, alpha: number) {
  const SIZE = 384, R = 118, k = SIZE / 2 / R;
  if (alpha <= 0.004 || rx < 2 || x + rx * k < pane.l || x - rx * k > pane.r) return;
  const key = color.map(Math.round).join();
  let sheet = rings.get(key);
  if (!sheet) {
    sheet = sheetOf(SIZE);
    const d = sheet.getContext('2d') as CanvasRenderingContext2D, m = SIZE / 2, g = d.createRadialGradient(m, m, 0, m, m, m), ground = m + R * low;
    for (let i = 0; i <= 40; i++) { const r = (i / 40) * m, off = Math.abs(r - R) / R, side = r < R ? 0.3 : 0.52; g.addColorStop(i / 40, css(color, off < side ? 0.62 * (1 - off / side) ** 2.6 : 0)); }
    d.fillStyle = g; d.fillRect(0, 0, SIZE, SIZE);
    const cut = d.createLinearGradient(0, ground - 10, 0, ground + 4); cut.addColorStop(0, 'rgba(0,0,0,0)'); cut.addColorStop(1, '#000');
    d.globalCompositeOperation = 'destination-out'; d.fillStyle = cut; d.fillRect(0, ground - 10, SIZE, SIZE);
    rings.set(key, sheet);
  }
  const before = c.globalAlpha; c.globalAlpha = clamp(alpha); c.globalCompositeOperation = 'lighter';
  c.drawImage(sheet, x - rx * k, y - ry * k, rx * k * 2, ry * k * 2); c.globalAlpha = before; c.globalCompositeOperation = 'source-over';
}
