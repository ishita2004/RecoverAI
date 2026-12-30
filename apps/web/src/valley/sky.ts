/** The sky over the valley: soft colours, clouds, mountains, and the coin. It comes up as the sun when the money is back. */
import { css, fade, haze, hex, mix, mixRgb, pane, sheetOf, skyPoint, soft, type Eye, type Rgb, type Sheet } from '../engine/space';
import { AROUND, ranges } from './land';
import type { Light } from './light';
import { CLOUDS, stamp, type Pen } from './stamps';
import { rupee } from './things';

const rand = (n: number) => { const v = Math.sin(n * 91.7 + 13.1) * 43758.5453; return v - Math.floor(v); };
const PUFFS = Array.from({ length: 17 }, (_, i) => ({ turn: -Math.PI + (i + rand(i + 40) * 0.7) * ((Math.PI * 2) / 17), rise: 0.13 + rand(i + 50) * 0.3, high: 0.032 + rand(i + 60) * 0.05, kind: i % 3, speed: 0.0016 + rand(i + 70) * 0.0016 }));
/** Everything soft in the sky is painted small and then enlarged once. That is much faster, and soft things stay soft. */
const SMALL = 3; let low: Sheet | null = null;

/** The colours of the panels on the website: yellow above and orange at the side. They hang over the place of the accident. */
const PANEL: [turn: number, rise: number, size: number, tone: Rgb, power: number][] = [[-1.62, 0.62, 1.15, hex('#f8e08a'), 0.95], [-1.16, 0.02, 0.95, hex('#ffab75'), 0.85], [-2.35, 0.05, 0.9, hex('#d6f6ea'), 0.8]];

export function drawSky(c: Pen, e: Eye, L: Light, s: { hour: number; sun: number; sunAt: number; coin: number; time: number }) {
  const { w, h } = e, yaw = Math.atan2(e.ahead[0], e.ahead[2]), level = skyPoint(e, yaw, 0)?.[1] ?? h / 2, line = Math.max(1, Math.min(h, level)), size = e.f * s.coin, sun = s.sun > -0.19 ? skyPoint(e, s.sunAt, s.sun) : null, up = soft(-0.12, 0.09, s.sun), hope = skyPoint(e, s.sunAt, 0.02);
  const x0 = (Math.floor(pane.l / SMALL) - 1) * SMALL, wide = Math.ceil((pane.r - x0) / SMALL) + 2, tall = Math.ceil(line / SMALL) + 3;
  if (!low || low.width !== wide || low.height < tall) low = sheetOf(wide, Math.max(tall, low && low.width === wide ? low.height : 0));
  const d = low.getContext('2d', { alpha: false }) as Pen | null;
  if (d) {
    d.setTransform(1 / SMALL, 0, 0, 1 / SMALL, -x0 / SMALL, 1);
    const g = d.createLinearGradient(0, Math.min(-1, level - e.f * 0.66), 0, level); g.addColorStop(0, css(L.top)); g.addColorStop(0.4, css(L.high)); g.addColorStop(0.78, css(L.low)); g.addColorStop(1, css(L.edge));
    d.fillStyle = g; d.fillRect(x0 - 9, -9, w + 99, line + 36);
    for (const [turn, rise, r, tone, power] of PANEL) { const p = skyPoint(e, turn, rise); if (p) haze(d, p[0], p[1], e.f * r, tone, power); }
    if (hope) { haze(d, hope[0], hope[1], e.f * 1.05, hex('#fbe49a'), 0.34 + 0.5 * s.hour, 0.72); haze(d, hope[0], hope[1], e.f * 0.62, hex('#ffc08a'), 0.62 * s.hour, 0.5); }
    if (sun && up > 0) {
      const far = e.f * 1.25, ray = d.createRadialGradient(sun[0], sun[1], size, sun[0], sun[1], far); ray.addColorStop(0, css(hex('#fffbe6'), 0.62 * up)); ray.addColorStop(0.45, css(hex('#fff6cf'), 0.3 * up)); ray.addColorStop(1, css(hex('#fff6cf'), 0)); d.fillStyle = ray; // Slow rays of light.
      for (const more of [1, 0.55]) { d.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + s.time * 0.02, half = (0.07 + 0.04 * Math.sin(i * 2.3)) * more; d.moveTo(sun[0], sun[1]); d.lineTo(sun[0] + Math.cos(a - half) * far, sun[1] + Math.sin(a - half) * far); d.lineTo(sun[0] + Math.cos(a + half) * far, sun[1] + Math.sin(a + half) * far); } d.fill(); }
      haze(d, sun[0], sun[1], size * 3.4, hex('#fff1b8'), 0.95 * up); haze(d, sun[0], sun[1], size * 1.9, hex('#fffdf0'), 0.9 * up);
    }
    c.drawImage(low, 0, 0, wide, tall, x0, -SMALL, wide * SMALL, tall * SMALL);
  }
  c.fillStyle = css(L.fog); c.fillRect(pane.l - 1, line, pane.r - pane.l + 2, h - line);
  for (const k of PUFFS) { const p = skyPoint(e, k.turn + s.time * k.speed, k.rise); if (p) stamp(c, CLOUDS[k.kind], p[0], p[1], k.high * e.f, 0.86 - 0.3 * s.hour); }
  if (sun && sun[0] + size > pane.l && sun[0] - size < pane.r) coin(c, sun[0], sun[1], size, up);

  ranges.forEach((ridge, n) => {
    const base = [L.far, L.mid, L.near][n], edge = mixRgb(base, L.warm, 0.42), from = Math.floor(((yaw - 1.02 + Math.PI) / (Math.PI * 2)) * AROUND), many = Math.ceil((2.04 / (Math.PI * 2)) * AROUND);
    const path = (shift: number, less: number) => { c.beginPath(); let first = true; for (let i = 0; i <= many; i++) { const k = from + i, p = skyPoint(e, (k / AROUND) * Math.PI * 2 - Math.PI, ridge[(((k - shift) % AROUND) + AROUND) % AROUND] - less); if (!p || p[0] < pane.l - 30 || p[0] > pane.r + 30) continue; if (first) { c.moveTo(p[0], level + e.f * 0.06); first = false; } c.lineTo(p[0], p[1]); } if (first) return false; const last = skyPoint(e, ((from + many) / AROUND) * Math.PI * 2 - Math.PI, 0); c.lineTo(Math.min(pane.r + 30, last?.[0] ?? pane.r + 30), level + e.f * 0.06); c.closePath(); return true; };
    // First the light side, then the same line again a little to the right and lower: that leaves a bright edge where the light comes from.
    if (path(0, 0)) { c.fillStyle = css(edge); c.fill(); } if (path(3, 0.0045)) { c.fillStyle = css(base); c.fill(); }
    const mist = n === 2 ? L.fog : mixRgb(L.fog, L.edge, 0.35), top = level - e.f * [0.12, 0.085, 0.05][n], end = level + e.f * 0.02, most = mix(0.86, 1, n / 2);
    fade(c, pane.l - 1, top, pane.r - pane.l + 2, end - top, false, 3, (t) => css(mist, most * t * t * (3 - 2 * t))); c.fillStyle = css(mist, most); c.fillRect(pane.l - 1, Math.round(end * pane.k) / pane.k, pane.r - pane.l + 2, e.f * 0.05);
  });
  return level;
}

/** The sun is the money. */
function coin(c: Pen, x: number, y: number, r: number, up: number) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r * 1.02); g.addColorStop(0, '#fff6cf'); g.addColorStop(0.55, '#fbdc7d'); g.addColorStop(1, '#f6bd57');
  c.fillStyle = '#eda43f'; c.beginPath(); c.arc(x, y, r * 1.045, 0, 7); c.fill(); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.beginPath(); c.arc(x, y, r * 0.84, 0, 7); c.lineWidth = Math.max(1, r * 0.035); c.strokeStyle = css(hex('#e2a03a'), 0.9); c.stroke(); c.save(); c.translate(x, y); rupee(c, r * 1.08, hex('#a86a17'), 0.35 + 0.6 * up, 0.115); c.restore();
}
