/** The tunnel after the last agent. Inside it is dark and quiet, so the three rules can be read, and at its end there is light. */
import { css, glow, haze, hex, mix, mixRgb, pane, shape, soft, toScreen, type Eye, type P3, type Rgb } from '../engine/space';
import { roadY, TUNNEL } from './land';
import type { Day } from './light';
import { road } from './road';
import type { Pen } from './stamps';
import { WHITE } from './things';

const WIDE = 6.5, WALL = 2.5, TOP = 5, N = 22;
/** The outline of the tunnel, from the left foot over the roof to the right foot. */
const ARCH: [number, number][] = [[-WIDE, 0], ...Array.from({ length: N + 1 }, (_, i) => { const a = Math.PI - (i / N) * Math.PI; return [Math.cos(a) * WIDE, WALL + Math.sin(a) * TOP] as [number, number]; }), [WIDE, 0]];
const arch = (z: number, more = 0) => { const y = roadY(z); return ARCH.flatMap(([a, b]) => [a * (1 + more / WIDE), y + b * (1 + more / (WALL + TOP)), z]); };
const LAMPS: [number, Rgb][] = [[0, hex('#8fe6cd')], [0.32, hex('#a9e6b4')], [0.55, hex('#f8e08a')], [0.85, hex('#ffa86c')], [1, hex('#ffa86c')]];
const lampAt = (t: number): Rgb => { const n = Math.max(1, LAMPS.findIndex(([at]) => at >= t)), [a, x] = LAMPS[n - 1], [b, y] = LAMPS[n]; return mixRgb(x, y, (t - a) / (b - a)); };

/** The walls from far to near, with a lamp on both sides every ten metres. */
function walls(c: Pen, e: Eye, d: Day, from: number) {
  const light = hex('#dfeee2'), step = 10, first = Math.floor((from - TUNNEL.from) / step) * step + TUNNEL.from;
  for (let z = TUNNEL.to - step; z >= first; z -= step) {
    const dist = z + step - e.at[2], far = Math.min(TUNNEL.to, z + step + 0.05 + Math.min(3, (dist * dist) / (e.f * 2.5))), shine = Math.exp(-(TUNNEL.to - z) / 17), n = Math.round((z - TUNNEL.from) / step), tone = lampAt((z - TUNNEL.from) / (TUNNEL.to - TUNNEL.from)), y1 = roadY(far), y0 = roadY(z);
    for (let i = 0; i < ARCH.length - 1; i++) { // Each piece reaches about one pixel under the next one, so no fine lines can be seen.
      const [ax, ay] = ARCH[i], [px, py] = ARCH[i + 1], on = i < ARCH.length - 2 ? Math.min(0.5, (dist * 1.2) / e.f / Math.hypot(px - ax, py - ay)) : 0, bx = px + (px - ax) * on, by = py + (py - ay) * on, near = Math.exp(-((((ay + by) / 2 - 3.6) / 1.9) ** 2)), base = mixRgb(hex(n % 2 ? '#1b2b26' : '#1f312b'), mixRgb(hex('#35564c'), tone, 0.3), near * 0.66);
      if (shape(c, e, [ax, y1 + ay, far, bx, y1 + by, far, bx, y0 + by, z, ax, y0 + ay, z])) { c.fillStyle = css(mixRgb(base, light, shine * 0.85)); c.fill(); }
    }
    const lay = (p: number[], color: Rgb) => { if (shape(c, e, p)) { c.fillStyle = css(mixRgb(color, light, shine * 0.7)); c.fill(); } };
    lay([-WIDE, y1 - 0.02, far, WIDE, y1 - 0.02, far, WIDE, y0 - 0.02, z, -WIDE, y0 - 0.02, z], hex('#22312c')); road(c, e, far, z, { ...d, high: 0 }, shine * 0.4, Math.max(0, dist), true);
    for (const s of [-1, 1]) { lay([s * 4.95, y1, far, s * 4.95, y1 + 0.24, far, s * 4.95, y0 + 0.24, z, s * 4.95, y0, z], hex('#7e9a90')); lay([s * 4.95, y1 + 0.24, far, s * WIDE, y1 + 0.24, far, s * WIDE, y0 + 0.24, z, s * 4.95, y0 + 0.24, z], mixRgb(hex('#3a524a'), tone, 0.12)); } // A walkway on both sides.
    for (const s of [-1, 1]) { // The lamps, and their light on the road.
      const on = s < 0 ? 1 - d.quiet * (1 - soft(9, 15, z + 5 - e.at[2])) : 1, x = s * (WIDE - 0.42), lamp = (a: number, b: number) => [x, y1 + a, far - 2.6, x, y1 + b, far - 2.6, x, y0 + b, z + 2.6, x, y0 + a, z + 2.6], q = toScreen(e, x, y0 + 3.7, z + 5), g = toScreen(e, s * 3.4, y0 + 0.04, z + 5);
      if (q) glow(c, q.x, q.y, q.m * 3.4, tone, 0.42 * on); if (on > 0.02 && shape(c, e, lamp(3.45, 3.95))) { c.fillStyle = css(mixRgb(tone, WHITE, 0.16), on); c.fill(); }
      if (g) glow(c, g.x, g.y, g.m * 4.6, tone, 0.26 * on, 0.32);
    }
  }
}

/** Seen from outside: a white wall in the hill, and the dark way in. `inner` draws what is already inside. */
export function mouth(c: Pen, e: Eye, d: Day, inner: () => void) {
  const z = TUNNEL.from, y = roadY(z), far = z - e.at[2]; if (far < 0.6) return; const f = d.fog(far), wall = mixRgb(hex('#f4f8f4'), d.L.fog, f), fill = (p: number[], color: string) => { if (shape(c, e, p)) { c.fillStyle = color; c.fill(); return true; } return false; };
  fill([-14.6, y - 0.4, z, -14.6, y + 9.4, z, -12, y + 10.7, z, 12, y + 10.7, z, 14.6, y + 9.4, z, 14.6, y - 0.4, z], css(wall)); fill([-12.3, y + 10.2, z - 0.1, -12, y + 11, z - 0.1, 12, y + 11, z - 0.1, 12.3, y + 10.2, z - 0.1], css(mixRgb(hex('#d5e4db'), d.L.fog, f)));
  fill(arch(z - 0.05, 0.75), css(mixRgb(hex('#7fd3bb'), d.L.fog, f))); if (!fill(arch(z - 0.08), css(mixRgb(hex('#1b2b26'), d.L.fog, f * 0.8)))) return;
  if (far > 190) { fill(arch(TUNNEL.to), css(mixRgb(WHITE, d.L.fog, 0.5))); return; } c.save(); shape(c, e, arch(z - 0.08)); c.clip();
  if (fill(arch(TUNNEL.to), css(mixRgb(WHITE, d.L.warm, 0.6)))) { /* The light at the other end. */ } walls(c, e, d, Math.max(z, e.at[2])); inner();
  const q = toScreen(e, 0, y + 3.4, TUNNEL.to); if (q) haze(c, q.x, q.y, q.m * 16, hex('#fffbe8'), 0.9); if (f > 0.02) { shape(c, e, arch(z - 0.08)); c.fillStyle = css(d.L.fog, f * 0.8); c.fill(); }
  c.restore();
}

/** Seen from inside. Of the world only the small piece behind the end can be seen, so only that is painted. */
export function tunnel(c: Pen, e: Eye, d: Day, world: () => void, inner: () => void) {
  const { l, r } = pane, y = roadY(TUNNEL.to), a = toScreen(e, -WIDE, y, TUNNEL.to), b = toScreen(e, WIDE, y, TUNNEL.to), out = e.at[2] > TUNNEL.to - 1.2;
  if (out) world(); else if (a && b && b.x > l && a.x < r) { pane.l = Math.max(l, a.x - 2); pane.r = Math.min(r, b.x + 2); world(); pane.l = l; pane.r = r; } else { c.fillStyle = '#1b2b26'; c.fillRect(l, 0, r - l, pane.h); }
  walls(c, e, d, e.at[2] - 10);
  // The light from the end shines into the tunnel. When the camera comes out it is very bright for a moment.
  const end: P3 = [0, y + 3.2, TUNNEL.to], q = toScreen(e, ...end), near = soft(60, 0, TUNNEL.to - e.at[2]); if (q) haze(c, q.x, q.y, q.m * mix(9, 13, near), hex('#fffbe8'), 0.8); inner();
  if (near > 0) { c.fillStyle = css(hex('#fffdf2'), near * 0.75); c.fillRect(l, 0, r - l, pane.h); }
}
