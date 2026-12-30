/** The road through the valley. */
import { css, hex, mixRgb, pane, shape, toScreen, type Eye, type Rgb } from '../engine/space';
import { ROAD, roadTurn, roadX, roadY, ROW, ROWS, START } from './land';
import type { Day } from './light';
import type { Place } from './solid';
import type { Pen } from './stamps';
import { ORANGE, WHITE } from './things';

/** The middle of our side of the road. */
export const LANE = -2.35;
const ROUTE: [number, Rgb][] = [[20, hex('#7fe0c4')], [450, hex('#a5e2a0')], [640, hex('#f8e08a')], [970, hex('#ff9a5c')]];
/** The colour of the line behind our car: from mint at the start to orange at the end. */
export const routeAt = (z: number): Rgb => { const n = ROUTE.findIndex(([at]) => at > z); if (n < 0) return ROUTE[ROUTE.length - 1][1]; if (!n) return ROUTE[0][1]; const [a, x] = ROUTE[n - 1], [b, y] = ROUTE[n]; return mixRgb(x, y, (z - a) / (b - a)); };
export const onRoad = (z: number, off: number): Place => { const turn = roadTurn(z); return { x: roadX(z) + off * Math.cos(turn), y: roadY(z), z: z - off * Math.sin(turn), turn }; };

const ASPHALT = hex('#3a4b45'), INNER = hex('#33433d'), GRAVEL = hex('#eef4ea');
/** The curve of the road, once for every half metre: where its middle is, how high it is, and how much wider it is where it runs at an angle. */
const A = START - 10, SIZE = (ROWS * ROW + 40) * 2, CURVE = [0, 1, 2].map((k) => Float32Array.from({ length: SIZE + 2 }, (_, i) => { const z = A + i / 2; return k === 0 ? roadX(z) : k === 1 ? roadY(z) : Math.hypot(1, roadX(z + 0.5) - roadX(z - 0.5)); }));
const curve = (k: number, z: number) => { const v = Math.max(0, Math.min(SIZE, (z - A) * 2)), i = v | 0, t = v - i, list = CURVE[k]; return list[i] + (list[i + 1] - list[i]) * t; };
const points = new Float64Array(60);
export function road(c: Pen, e: Eye, far: number, near: number, d: Pick<Day, 'L' | 'carZ' | 'route' | 'high'>, f: number, dist: number, dark = false, back = false) {
  // Each strip reaches a little (about one pixel) over the strip behind it, and each layer a little more than the one below. So no fine lines can be seen.
  const from = back ? near : far, to = back ? far : near, over = (back ? -1 : 1) * Math.min(3, 0.05 + (dist * dist) / (e.f * Math.max(1.5, e.at[1] - roadY(near)))), { L, carZ, route, high } = d, fog = dark ? hex('#22342e') : L.fog;
  /** One layer of the road between two places and two edges. */
  const lay = (z1: number, z0: number, a: number, b: number, up: number, color: Rgb, alpha = 1) => {
    const n = Math.max(1, Math.min(8, Math.ceil(Math.abs(z1 - z0) / (dist < 90 || high > 0.1 && dist < 430 ? 2.6 : dist < 200 || high > 0.1 ? 5.1 : 11)))), all = (n + 1) * 2;
    for (let i = 0; i <= n; i++) { const z = z1 + ((z0 - z1) * i) / n, x = curve(0, z), y = curve(1, z) + up, k = curve(2, z), l = i * 3, r = (all - 1 - i) * 3; points[l] = x + a * k; points[r] = x + b * k; points[l + 1] = points[r + 1] = y; points[l + 2] = points[r + 2] = z; }
    if (shape(c, e, points.subarray(0, all * 3))) { c.fillStyle = css(mixRgb(color, fog, f), alpha); c.fill(); }
  };
  const away = Math.abs(from - e.at[2]), mid = (from + to) / 2, thin = 0.07 + away * (high > 0.1 ? 0.0009 : 0.0007), late = Math.max(from, to) > 13;
  if (!dark) lay(from, to, -ROAD - 1.25, ROAD + 1.25, -0.02, GRAVEL);
  lay(from + over, to, -ROAD, ROAD, 0, dark ? hex('#25342f') : ASPHALT); if (dist < 300) lay(from + over * 2, to, -ROAD + 0.5, ROAD - 0.5, 0.004, dark ? hex('#1d2b27') : INNER); for (const o of [-1, 1]) lay(from + over * 3, to, o * (ROAD - 0.42) - thin, o * (ROAD - 0.42) + thin, 0.012, WHITE, 0.75);
  if (late && mid < route && high > 0.05) { const wide = 0.7 + away * 0.0034; lay(from + over * 3, to, -wide * 1.6, wide * 1.6, 0.02, WHITE, high); lay(from + over * 4, to, -wide, wide, 0.03, routeAt(mid), high); }
  else if (late && Math.min(from, to) < carZ - 1.6 && high < 0.5) { const wide = 0.2 + away * 0.0012, a = Math.max(13, Math.min(carZ - 1.6, from + over * 3)), b = Math.max(13, Math.min(carZ - 1.6, to)); if (a !== b) lay(a, b, LANE - wide, LANE + wide, 0.02, routeAt(mid)); }
  if (high < 0.5 && dist < 420) for (let z = Math.floor(far / 10) * 10; z > near - 10; z -= 10) { const z1 = Math.min(far, z + 6), z0 = Math.max(near, z + 1.4); if (z1 > z0) lay(z1, z0, -0.09 - dist * 0.0006, 0.09 + dist * 0.0006, 0.012, WHITE, 0.85); }
  if (near < 16 && far > 9) { lay(10, 9.5, -ROAD + 0.5, -0.2, 0.014, WHITE); for (let i = 0; i < 6; i++) lay(14.4, 11.6, -4 + i * 1.4, -3.25 + i * 1.4, 0.014, WHITE, 0.95); }
  // White posts along both sides.
  if (!dark && dist < 230 && high < 0.3) for (let z = Math.ceil(near / 10) * 10; z < far; z += 10) for (const o of [-1, 1]) {
    if (o > 0 && Math.abs(z) < 30 || z > 4 && z < 18) continue; // Nothing stands between the camera and the accident.
    const x = curve(0, z) + o * (ROAD + 1.7) * curve(2, z), y = roadY(z) - 0.1, p = toScreen(e, x, y, z), q = toScreen(e, x, y + 0.95, z); if (!q || !p || q.x < pane.l - 30 || q.x > pane.r + 30) continue; const w = Math.max(1, q.m * 0.13);
    c.fillStyle = css(mixRgb(WHITE, L.fog, f)); c.fillRect(q.x - w / 2, q.y, w, p.y - q.y); c.fillStyle = css(mixRgb(ORANGE, L.fog, f)); c.fillRect(q.x - w / 2, q.y + (p.y - q.y) * 0.16, w, (p.y - q.y) * 0.2);
  }
}
