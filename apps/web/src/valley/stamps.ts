/** Small pictures that are drawn once and then copied many times: trees, clouds, balloons and hay. That is much faster than drawing every tree again. */
import { css, hex, mixRgb, pane, sheetOf, type Rgb, type Sheet } from '../engine/space';

export type Pen = CanvasRenderingContext2D;
/** The picture stands on the ground at 0 and is 1 high. `wide` is its width. */
export interface Stamp { wide: number; draw: (c: Pen) => void; made: (Sheet | undefined)[] }
const SIZES = [640, 320, 160, 80, 40, 20], stampOf = (wide: number, draw: (c: Pen) => void): Stamp => ({ wide, draw, made: [] });
function make(s: Stamp, n: number): Sheet {
  const k = SIZES[n], sheet = sheetOf(Math.ceil(k * s.wide), k), d = sheet.getContext('2d') as Pen | null; s.made[n] = sheet;
  if (d) { d.setTransform(k, 0, 0, -k, (k * s.wide) / 2, k); d.lineCap = d.lineJoin = 'round'; s.draw(d); }
  return sheet;
}
/** Copies a picture. Its foot is at x, y and it is `high` pixels high. For every size there is an own drawing, so far trees do not flicker. */
export function stamp(c: Pen, s: Stamp, x: number, y: number, high: number, alpha = 1) {
  const wide = high * s.wide; if (alpha < 0.01 || high < 1.5 || x + wide / 2 < pane.l || x - wide / 2 > pane.r || y < 0 || y - high > pane.h) return;
  const want = high * pane.k; let n = 0; while (n < SIZES.length - 1 && SIZES[n + 1] >= want) n++;
  const sheet = s.made[n] ?? make(s, n);
  const before = c.globalAlpha; c.globalAlpha = before * alpha; c.drawImage(sheet, x - wide / 2, y - high, wide, high); c.globalAlpha = before;
}
/** Makes one more small picture before it is needed. Gives back false when all are there. So the first drive is as smooth as the second one. */
export function prepare(): boolean {
  for (const s of [...TREES, ...CLOUDS, ...BALLOONS, HAY]) for (let n = 1; n < SIZES.length; n++) if (!s.made[n]) { make(s, n); return true; }
  return false;
}
/** Light from the left and a little shade on the right and below, only on what is already drawn. */
function round(c: Pen, wide: number, light: number, dark: number, from: [number, number], to: [number, number]) {
  const g = c.createLinearGradient(...from, ...to); g.addColorStop(0, css([255, 255, 255], light)); g.addColorStop(0.5, css([255, 255, 255], 0)); g.addColorStop(0.5, css([24, 78, 66], 0)); g.addColorStop(1, css([24, 78, 66], dark));
  c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-wide, -0.1, wide * 2, 1.2); c.globalCompositeOperation = 'source-over';
}

const LEAVES = [['#6fbfa6', '#8fd3bd', '#b4e6d6'], ['#4fa58d', '#6bbaa3', '#93d2bf'], ['#8ccfb8', '#abdfcd', '#cff1e6'], ['#e6c45c', '#f4d97e', '#fdeeb8'], ['#f0925a', '#ffb384', '#ffd3b5']].map((t) => t.map(hex));
type Ball = [x: number, y: number, r: number];
/** The crowns: four round ones and two tall ones. */
const CROWNS: Ball[][] = [
  [[0, 0.62, 0.3], [-0.23, 0.5, 0.21], [0.23, 0.52, 0.22], [-0.12, 0.79, 0.19], [0.13, 0.78, 0.2], [0, 0.42, 0.2]],
  [[-0.16, 0.56, 0.26], [0.18, 0.57, 0.26], [0, 0.72, 0.26], [-0.31, 0.46, 0.17], [0.32, 0.47, 0.17], [0.02, 0.43, 0.2]],
  [[0, 0.55, 0.25], [0.01, 0.76, 0.22], [-0.16, 0.6, 0.19], [0.16, 0.63, 0.19], [0.02, 0.4, 0.19]],
  [[-0.13, 0.6, 0.27], [0.17, 0.66, 0.25], [0.04, 0.46, 0.23], [-0.26, 0.5, 0.17], [0.04, 0.83, 0.15]],
  [[0, 0.27, 0.12], [0, 0.4, 0.15], [0, 0.54, 0.16], [0, 0.68, 0.145], [0, 0.8, 0.115], [0, 0.9, 0.08]],
  [[0, 0.32, 0.19], [0, 0.48, 0.185], [0, 0.63, 0.16], [0, 0.77, 0.125], [0, 0.89, 0.085]],
];
const LOBES = [[0, 0, 0.66], ...Array.from({ length: 7 }, (_, i) => [Math.cos((i * Math.PI) / 3.5) * 0.58, Math.sin((i * Math.PI) / 3.5) * 0.58, 0.38 + (i % 3) * 0.03])];
const leaf = (c: Pen, x: number, y: number, r: number) => { for (const [a, b, q] of LOBES) { c.moveTo(x + a * r + q * r, y + b * r); c.arc(x + a * r, y + b * r, q * r, 0, 7); } };
export const TREES: Stamp[] = LEAVES.flatMap(([dark, mid, light]) => CROWNS.map((balls) => stampOf(1.06, (c) => {
  c.fillStyle = css(hex('#5b7a6d')); c.beginPath(); c.moveTo(-0.032, 0); c.lineTo(-0.02, 0.5); c.lineTo(0.02, 0.5); c.lineTo(0.032, 0); c.fill();
  c.fillStyle = css(dark); c.beginPath(); balls.forEach(([x, y, r]) => leaf(c, x, y, r)); c.fill();
  c.fillStyle = css(mid); c.beginPath(); balls.forEach(([x, y, r]) => leaf(c, x - r * 0.15, y + r * 0.16, r * 0.8)); c.fill();
  c.fillStyle = css(light); c.beginPath(); balls.forEach(([x, y, r]) => leaf(c, x - r * 0.33, y + r * 0.36, r * 0.42)); c.fill();
  round(c, 1, 0.16, 0.3, [-0.3, 0.95], [0.26, 0.2]);
})));

const PUFFS: Ball[][] = [
  [[-0.9, 0.24, 0.24], [-0.5, 0.42, 0.4], [0, 0.55, 0.45], [0.5, 0.4, 0.38], [0.92, 0.22, 0.22]],
  [[-0.95, 0.2, 0.2], [-0.62, 0.32, 0.32], [-0.2, 0.52, 0.42], [0.28, 0.44, 0.38], [0.66, 0.28, 0.28], [1.02, 0.16, 0.16]],
  [[-0.7, 0.26, 0.26], [-0.25, 0.5, 0.46], [0.3, 0.6, 0.4], [0.72, 0.3, 0.3], [1.05, 0.15, 0.15]],
];
/** Clouds with a flat bottom, as in a picture book. */
export const CLOUDS: Stamp[] = PUFFS.map((balls) => stampOf(2.7, (c) => {
  c.beginPath(); c.rect(-1.35, 0, 2.7, 1); c.clip(); c.fillStyle = '#fff'; c.beginPath(); balls.forEach(([x, y, r]) => { c.moveTo(x + r, y); c.arc(x, y, r, 0, 7); }); c.rect(-1.05, 0, 2.1, 0.22); c.fill();
  const g = c.createLinearGradient(0, 0, 0, 0.8); g.addColorStop(0, css(hex('#d3ece2'), 0.9)); g.addColorStop(1, css(hex('#ffffff'), 0)); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(-1.4, 0, 2.8, 1);
  c.globalCompositeOperation = 'destination-in'; const h = c.createLinearGradient(0, 0, 0, 0.42); h.addColorStop(0, 'rgba(0,0,0,.25)'); h.addColorStop(1, '#000'); c.fillStyle = h; c.fillRect(-1.4, 0, 2.8, 1); c.globalCompositeOperation = 'source-over';
}));

/** Half the width of a balloon at a height. */
const belly = (y: number) => (y > 0.66 ? Math.sqrt(Math.max(0, 0.33 ** 2 - (y - 0.66) ** 2)) : 0.052 + 0.278 * Math.sin(((y - 0.21) / 0.45) * (Math.PI / 2)) ** 1.12);
const balloon = (tones: string[]) => stampOf(0.72, (c) => {
  const N = 8;
  for (let i = 0; i < N; i++) {
    const a = -Math.cos((i / N) * Math.PI), b = -Math.cos(((i + 1) / N) * Math.PI), steps = Array.from({ length: 25 }, (_, k) => 0.21 + (k / 24) * 0.78);
    c.beginPath(); steps.forEach((y, k) => { if (k) c.lineTo(a * belly(y), y); else c.moveTo(a * belly(y), y); }); steps.reverse().forEach((y) => c.lineTo(b * belly(y) + 0.003, y)); c.closePath(); c.fillStyle = tones[i % tones.length]; c.fill();
  }
  round(c, 0.5, 0.42, 0.34, [-0.28, 0.9], [0.24, 0.4]);
  c.strokeStyle = '#6d8a7e'; c.lineWidth = 0.006; c.beginPath(); for (const x of [-0.045, 0.045]) { c.moveTo(x, 0.215); c.lineTo(x * 0.95, 0.1); } c.stroke();
  c.fillStyle = '#c98a4e'; c.fillRect(-0.052, 0.015, 0.104, 0.085); c.fillStyle = '#e3ab72'; c.fillRect(-0.058, 0.09, 0.116, 0.02);
});
export const BALLOONS = [balloon(['#ff9a5c', '#fff6ec']), balloon(['#7accb7', '#f8fdfb', '#f8e08a', '#f8fdfb']), balloon(['#f8d978', '#fffaf0'])];

/** A round bale of hay. */
export const HAY = stampOf(1.45, (c) => {
  c.fillStyle = '#e0b552'; c.beginPath(); c.rect(-0.2, 0, 0.5, 0.96); c.ellipse(0.3, 0.48, 0.36, 0.48, 0, 0, 7); c.fill();
  c.fillStyle = '#f5d98a'; c.beginPath(); c.ellipse(-0.2, 0.48, 0.38, 0.48, 0, 0, 7); c.fill(); c.strokeStyle = '#dcb458'; c.lineWidth = 0.05; for (const k of [0.66, 0.34]) { c.beginPath(); c.ellipse(-0.2, 0.48, 0.38 * k, 0.48 * k, 0, 0, 7); c.stroke(); }
});
/** A colour between two others, for what is drawn far away. */
export const away = (tone: Rgb, fog: Rgb, f: number) => css(mixRgb(tone, fog, f));
