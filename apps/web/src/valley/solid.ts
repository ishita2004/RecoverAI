/** Things made of flat pieces, and the light on them. The light always comes from the upper left of the picture, as everywhere on the website. */
import { css, depthOf, mixRgb, shape, type Eye, type P3, type Rgb } from '../engine/space';
import type { Light } from './light';
import type { Pen } from './stamps';

export interface Place { x: number; y: number; z: number; turn: number }
export interface Face { p: number[]; c: Rgb; /** Always the same colour, without light and shade. */ flat?: boolean; /** Lies on another piece, so it is painted after it. */ over?: number }
/** The light of one picture: where it comes from, how far a shadow falls for each metre of height, and the colour of the mist. */
export interface Lamp { dir: P3; fall: [x: number, z: number]; warm: Rgb; fog: Rgb }
export function lampOf(e: Eye, L: Light): Lamp {
  const flat = Math.hypot(e.ahead[0], e.ahead[2]) || 1, a = e.ahead[0] / flat, b = e.ahead[2] / flat;
  return { dir: [-0.5 * b - 0.47 * a, 0.73, 0.5 * a - 0.47 * b], fall: [0.92 * b + 0.46 * a, -0.92 * a + 0.46 * b], warm: L.warm, fog: L.fog };
}
const WHITE: Rgb = [255, 255, 255];
/** The colour of a piece that looks in the direction n. */
export function litBy(c: Rgb, nx: number, ny: number, nz: number, lamp: Lamp): Rgb {
  const k = nx * lamp.dir[0] + ny * lamp.dir[1] + nz * lamp.dir[2] - 0.42;
  return k > 0 ? mixRgb(c, WHITE, k * 0.5) : mixRgb(c, [c[0] * 0.5, c[1] * 0.6, c[2] * 0.62], Math.min(0.75, -k * 0.62));
}

/** Moves points from the space of a thing to the place where it stands. */
export function put(o: Place, p: number[], size = 1): number[] {
  const sin = Math.sin(o.turn), cos = Math.cos(o.turn), out = new Array<number>(p.length);
  for (let i = 0; i < p.length; i += 3) { const x = p[i] * size, z = p[i + 2] * size; out[i] = o.x + x * cos + z * sin; out[i + 1] = o.y + p[i + 1] * size; out[i + 2] = o.z - x * sin + z * cos; }
  return out;
}
/** Draws a thing, the far pieces first. Pieces that look away are left out. `f` is how much mist lies between. A `small` thing gets no thin line around its pieces, because nobody can see it. */
export function solid(c: Pen, e: Eye, o: Place, faces: Face[], lamp: Lamp, f = 0, size = 1, small = false) {
  const list: { p: number[]; far: number; c: Rgb }[] = [];
  for (const face of faces) {
    const p = put(o, face.p, size), n = p.length / 3; let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < n; i++) { const a = i * 3, b = ((i + 1) % n) * 3; nx += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2]); ny += (p[a + 2] - p[b + 2]) * (p[a] + p[b]); nz += (p[a] - p[b]) * (p[a + 1] + p[b + 1]); }
    const long = Math.hypot(nx, ny, nz) || 1; nx /= long; ny /= long; nz /= long;
    if ((p[0] - e.at[0]) * nx + (p[1] - e.at[1]) * ny + (p[2] - e.at[2]) * nz >= 0) continue;
    let far = 0; for (let i = 0; i < n; i++) far += depthOf(e, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    list.push({ p, far: far / n - (face.over ?? 0) * 4 * size, c: face.flat ? face.c : mixRgb(litBy(face.c, nx, ny, nz, lamp), lamp.warm, 0.05) });
  }
  list.sort((a, b) => b.far - a.far); c.lineWidth = 0.7; c.lineJoin = 'round';
  for (const l of list) if (shape(c, e, l.p)) { c.fillStyle = c.strokeStyle = css(f ? mixRgb(l.c, lamp.fog, f) : l.c); c.fill(); if (!small) c.stroke(); }
}

/** The outline around points on the ground. */
function around(p: [number, number][]): [number, number][] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => { const out: [number, number][] = []; for (const q of list) { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
  return [...half(s), ...half([...s].reverse())];
}
export const DARK: Rgb = [16, 52, 43];
/** The shadow of a box on the ground. */
export function shadow(c: Pen, e: Eye, o: Place, [x0, x1, z0, z1]: number[], high: number, lamp: Lamp, dark = 0.2, size = 1) {
  const low = put(o, [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1], size), dots: [number, number][] = [];
  for (let i = 0; i < 12; i += 3) dots.push([low[i], low[i + 2]], [low[i] + lamp.fall[0] * high * size, low[i + 2] + lamp.fall[1] * high * size]);
  if (shape(c, e, around(dots).flatMap(([x, z]) => [x, o.y + 0.03, z]))) { c.fillStyle = css(DARK, dark); c.fill(); }
}

/** The same piece on the left and on the right. The order of the points says which side is outside: from the back below, up, to the front, down. */
export const both = (c: Rgb, p: number[], over = 0, flat = false): Face[] => [{ p, c, over, flat }, { p: Array.from({ length: p.length / 3 }, (_, i) => { const k = (p.length / 3 - 1 - i) * 3; return [-p[k], p[k + 1], p[k + 2]]; }).flat(), c, over, flat }];
/** A piece across the thing, from left to right, between two edges. */
export const band = (c: Rgb, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, over = 0, flat = false): Face => ({ p: [-x0, y0, z0, -x1, y1, z1, x1, y1, z1, x0, y0, z0], c, over, flat });
export const box = (c: Rgb, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, over = 0): Face[] => [
  { p: [x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0], c, over }, { p: [x1, y0, z1, x1, y1, z1, x0, y1, z1, x0, y0, z1], c, over },
  { p: [x0, y0, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0], c, over }, { p: [x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1], c, over }, { p: [x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0], c, over }];
export type Line = [z: number, y: number, x: number][];
/** A body from its outline, seen from the side: back below, over the roof, front below. */
export const hull = (line: Line, tones: Rgb[]): Face[] => line.slice(1).map(([z, y, x], i) => band(tones[i % tones.length], line[i][2], line[i][1], line[i][0], x, y, z));
export const side = (c: Rgb, line: Line, over = 0, out = 0): Face[] => both(c, line.flatMap(([z, y, x]) => [x + out, y, z]), over);
export function wheel(z: number, r: number, x0: number, x1: number, tyre: Rgb, hub: Rgb): Face[] {
  const N = 14, ring = (q: number) => Array.from({ length: N }, (_, i) => [Math.cos((i / N) * Math.PI * 2) * q + r, Math.sin((i / N) * Math.PI * 2) * q + z]), out = ring(r);
  return [...both(tyre, out.flatMap(([y, d]) => [x1, y, d]), 1), ...both(hub, ring(r * 0.56).flatMap(([y, d]) => [x1 + 0.01, y, d]), 1.2), ...out.flatMap(([y, d], i) => { const [y2, d2] = out[(i + 1) % N]; return both(tyre, [x0, y2, d2, x1, y2, d2, x1, y, d, x0, y, d]); })];
}
/** A flat plate with a thickness, made from its outline (clockwise, seen from the front). It looks to the camera. */
export function plate(c: Rgb, p: [number, number][], thick: number, edge = c): Face[] {
  const front = p.flatMap(([x, y]) => [x, y, -thick / 2]), back = [...p].reverse().flatMap(([x, y]) => [x, y, thick / 2]);
  return [{ p: front, c }, { p: back, c }, ...p.map(([x, y], i): Face => { const [x2, y2] = p[(i + 1) % p.length]; return { p: [x, y, thick / 2, x2, y2, thick / 2, x2, y2, -thick / 2, x, y, -thick / 2], c: edge }; })];
}
/** The same points the other way round, so the piece looks to the other side. */
export const flip = (p: number[]): number[] => Array.from({ length: p.length / 3 }, (_, i) => p.slice(p.length - 3 - i * 3, p.length - i * 3)).flat();
export const rect = (w: number, h: number, x = 0, y = 0): [number, number][] => [[x - w / 2, y - h / 2], [x - w / 2, y + h / 2], [x + w / 2, y + h / 2], [x + w / 2, y - h / 2]];
