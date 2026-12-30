/** The old claims: a car park with 500 forgotten cars beside the road. The search goes over them once, and some of them are worth a second look. Only a picture, the page "Missed money" shows the real search. */
import { clamp, css, hex, mixRgb, pane, shape, soft, toScreen, type Eye, type Rgb } from '../engine/space';
import { LOT } from './land';
import type { Day } from './light';
import { DARK, litBy } from './solid';
import type { Pen } from './stamps';
import { goldCoin, WHITE } from './things';

/** Always the same cars. */
export const HOT = new Set<number>();
for (let n = 7; HOT.size < 35;) { n = (n * 1103 + 12345) % 65536; HOT.add(Math.floor(n / 131.1)); }
const PAINT = ['#fbfcfa', '#cfd9d3', '#eef3f0', '#bccac3', '#e4ede8', '#ff8a45'].map(hex), GLASS = hex('#6f8a80'), GROUND = hex('#dbe5df');
const end = LOT.z + LOT.deep * LOT.d, right = LOT.x + LOT.wide * LOT.w;
/** Where the light of the search is. */
const lineAt = (t: number) => LOT.z - 6 + t * (LOT.deep * LOT.d + 14);

const flat = (c: Pen, e: Eye, x0: number, x1: number, z0: number, z1: number, y: number, color: Rgb, alpha: number) => { if (shape(c, e, [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0])) { c.fillStyle = css(color, alpha); c.fill(); } };
/** The rows of cars between two places on the road. */
export function lotRows(c: Pen, e: Eye, z1: number, z0: number, d: Day, f: number, over: number) {
  if (z1 <= LOT.z - 4 || z0 >= end + 4) return; const { lamp, L } = d, mist = (t: Rgb) => mixRgb(t, L.fog, f), small = e.f / Math.max(1, z0 - e.at[2]) < 2.2;
  flat(c, e, LOT.x - 3, right + 3, Math.max(z0, LOT.z - 3), Math.min(z1 + over, end + 3), 0.0, mist(WHITE), 1); flat(c, e, LOT.x - 2.2, right + 2.2, Math.max(z0, LOT.z - 2.2), Math.min(z1 + over * 2, end + 2.2), 0.02, mist(GROUND), 1);
  for (let r = LOT.deep - 1; r >= 0; r--) {
    const z = LOT.z + (r + 0.5) * LOT.d; if (z < z0 || z >= z1) continue;
    if (!small) { c.beginPath(); for (let i = 0; i <= LOT.wide; i++) { const a = toScreen(e, LOT.x + i * LOT.w, 0.03, z + 2.2), b = toScreen(e, LOT.x + i * LOT.w, 0.03, z - 2.2); if (a && b) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); } } c.strokeStyle = css(WHITE, 0.9 * (1 - f)); c.lineWidth = Math.max(0.7, (e.f / Math.max(1, z - e.at[2])) * 0.12); c.stroke(); }
    const past = clamp((lineAt(d.lot) - z) / 26), jump = Math.max(0, Math.sin(Math.min(1, past * 1.6) * Math.PI)) * 1.5 + Math.max(0, Math.sin(clamp(past * 1.6 - 1) * Math.PI * 1.7)) * 0.4;
    // Pieces with the same colour are painted together: shadow, then body, then windows and roof.
    const paths = new Map<string, number[][]>(), add = (key: string, p: number[]) => { const l = paths.get(key); if (l) l.push(p); else paths.set(key, [p]); }, spots: [number, number][] = [];
    for (let i = 0; i < LOT.wide; i++) {
      const n = r * LOT.wide + i, hot = HOT.has(n), on = hot && past > 0.02, x = LOT.x + (i + 0.5) * LOT.w, k = on ? 5 : (n * 7 + r * 3) % 5, y = on ? jump : 0, a = 0.92, b = 2.08, m = toScreen(e, x, 0.7, z); if (!m || m.x < pane.l - m.m * 5 || m.x > pane.r + m.m * 5) continue;
      const [fx, fz] = lamp.fall, s = 1.1; add('s', [x - a, 0.05, z - b, x + a, 0.05, z - b, x + a + fx * s, 0.05, z - b + fz * s, x + a + fx * s, 0.05, z + b + fz * s, x - a + fx * s, 0.05, z + b + fz * s, x - a, 0.05, z + b]);
      const low = y + 0.3, mid = y + 0.96, top = y + 1.5, q = 0.72, zf = z - 1.35, zb = z + 0.75;
      add(`0${k}`, [x + a, low, z - b, x + a, mid, z - b + 0.1, x + a, mid, z + b - 0.1, x + a, low, z + b]); add(`1${k}`, [x - a, low, z - b, x - a, mid, z - b + 0.1, x + a, mid, z - b + 0.1, x + a, low, z - b]); add(`2${k}`, [x - a, mid, z - b + 0.1, x - a, mid, z + b - 0.1, x + a, mid, z + b - 0.1, x + a, mid, z - b + 0.1]);
      add('g0', [x + a, mid, zf - 0.35, x + q, top, zf + 0.15, x + q, top, zb - 0.1, x + a, mid, zb + 0.5]); add('g1', [x - a, mid, zf - 0.35, x - q, top, zf + 0.15, x + q, top, zf + 0.15, x + a, mid, zf - 0.35]); add(`3${k}`, [x - q, top, zf + 0.15, x - q, top, zb - 0.1, x + q, top, zb - 0.1, x + q, top, zf + 0.15]);
      if (on) spots.push([x, y + 3.1]);
    }
    const draw = (key: string, style: string) => { const l = paths.get(key); if (!l) return; c.beginPath(); for (const p of l) { for (let i = 0; i < p.length; i += 3) { const s = toScreen(e, p[i], p[i + 1], p[i + 2]); if (!s) break; if (i) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); } c.closePath(); } c.fillStyle = style; c.fill(); };
    draw('s', css(DARK, 0.17 * (1 - f)));
    for (const [face, n] of [['0', [1, 0, 0]], ['1', [0, 0, -1]], ['2', [0, 1, 0]]] as const) for (let k = 0; k < 6; k++) draw(face + k, css(mist(litBy(PAINT[k], n[0], n[1], n[2], lamp))));
    draw('g0', css(mist(litBy(GLASS, 1, 0.3, 0, lamp)))); draw('g1', css(mist(litBy(GLASS, 0, 0.3, -1, lamp)))); for (let k = 0; k < 6; k++) draw(`3${k}`, css(mist(litBy(PAINT[k], 0, 1, 0, lamp))));
    const show = soft(0.35, 0.8, past); if (show > 0) for (const [x, y] of spots) { const s = toScreen(e, x, y + Math.sin(d.time * 2 + x) * 0.12, z); if (s) goldCoin(c, s.x, s.y, s.m * 0.95 * show, d.time * 1.6 + x, 1); }
  }
}
/** The light of the search. */
export function scan(c: Pen, e: Eye, z1: number, z0: number, d: Day) {
  const at = lineAt(d.lot); if (d.lot <= 0 || d.lot >= 1 || at < z0 || at >= z1) return;
  for (let i = 0; i < 9; i++) flat(c, e, LOT.x - 2, right + 2, at - (i + 1) * 1.8, at - i * 1.8, 0.6, hex('#d9fbef'), 0.8 * (1 - i / 9)); flat(c, e, LOT.x - 2.6, right + 2.6, at, at + 1, 0.6, hex('#2fb894'), 1);
}
