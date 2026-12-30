/** The field of closed claims: 500 blocks, and a few of them are worth a second look. Only a picture, the page "Missed money" shows the real search. */
import { clamp, css, hex, lookAt, mixRgb, shape, pane, soft, type Rgb } from '../engine/space';

export const WIDE = 25, DEEP = 20;
/** The same blocks every time. */
export const MISSED = new Set<number>();
for (let n = 7; MISSED.size < 35;) { n = (n * 1103 + 12345) % 65536; MISSED.add(Math.floor(n / 131.1)); }

const PLAIN: Rgb[] = ['#ffffff', '#b3c4bb', '#cfdbd4'].map(hex), HOT: Rgb[] = ['#ffb27f', '#c4511a', '#ee7a3a'].map(hex), SCAN = hex('#8ff5d2'), SHADE = hex('#13211d');
const order = Array.from({ length: WIDE * DEEP }, (_, i) => i).sort((a, b) => (Math.floor(b / WIDE) - Math.floor(a / WIDE)) * 2 + (b % WIDE) - (a % WIDE));
export const LONG = 3.4; // Seconds until the picture is complete.

/** `t` is the time since the start, `near` is the block under the pointer. */
export function drawField(c: CanvasRenderingContext2D, w: number, h: number, t: number, near: [x: number, z: number] | null) {
  c.clearRect(0, 0, w, h); pane.l = 0; pane.r = w; pane.h = h;
  const eye = lookAt([-36, 44, -46], [12.2, 0, 9.4], { f: Math.min(w * 2.62, h * 3.5), cx: w * 0.5, cy: h * 0.52, w, h }), line = t * 21 - 6, S = 0.84;
  const face = (p: number[], color: Rgb, alpha = 1) => { if (shape(c, eye, p)) { c.fillStyle = css(color, alpha); c.fill(); } };
  for (const i of order) {
    const x = i % WIDE, z = Math.floor(i / WIDE), hot = MISSED.has(i), behind = line - x - z * 0.25, crest = Math.exp(-((behind / 1.5) ** 2)), past = clamp((behind - 1) / 9);
    // The orange ones come up a little too far and then settle.
    const rise = hot && past > 0 ? (1 - Math.exp(-past * 7) * Math.cos(past * 9)) * (1.15 + ((i * 7) % 5) * 0.34) : 0, close = near ? Math.exp(-(((x - near[0]) ** 2 + (z - near[1]) ** 2) / 5)) : 0;
    const top = 0.55 + rise + crest * 0.9 + close * 0.9, on = hot ? soft(0, 0.12, past) : 0, [up, dark, mid] = [0, 1, 2].map((k) => mixRgb(mixRgb(PLAIN[k], SCAN, crest * 0.85 + close * 0.35 * (1 - on)), HOT[k], on));
    if (rise > 0.2) face([x + S, 0.01, z, x + S + rise * 0.9, 0.01, z + rise * 0.5, x + S + rise * 0.9, 0.01, z + S + rise * 0.5, x, 0.01, z + S, x, 0.01, z], SHADE, 0.09);
    face([x, 0, z, x, top, z, x + S, top, z, x + S, 0, z], mid); face([x, 0, z + S, x, top, z + S, x, top, z, x, 0, z], dark); face([x, top, z, x, top, z + S, x + S, top, z + S, x + S, top, z], up);
  }
  return eye;
}

/** The block under the pointer. */
export function blockAt(eye: ReturnType<typeof lookAt>, px: number, py: number): [number, number] | null {
  const a = (px - eye.cx) / eye.f, b = (eye.cy - py) / eye.f, d = [0, 1, 2].map((k) => eye.ahead[k] + eye.right[k] * a + eye.up[k] * b);
  if (d[1] > -0.02) return null;
  const s = -eye.at[1] / d[1], x = eye.at[0] + d[0] * s, z = eye.at[2] + d[2] * s;
  return x < -2 || z < -2 || x > WIDE + 2 || z > DEEP + 2 ? null : [x - 0.4, z - 0.4];
}
