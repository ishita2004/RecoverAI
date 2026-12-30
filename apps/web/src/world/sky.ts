/** The sky: stars, clouds, mountains, and the coin. At night it hangs there dark and nobody looks at it. In the morning it comes back as the sun. */
import { ranges } from './land';
import type { Light } from './light';
import { css, fade, glow, hex, mix, mixRgb, pane, sheetOf, skyPoint, soft, type Eye, type Rgb, type Sheet } from '../engine/space';
import type { Pen } from './things';
import { rupee } from './works';

const rand = (n: number) => { const v = Math.sin(n * 91.7 + 13.1) * 43758.5453; return v - Math.floor(v); };
const STARS = Array.from({ length: 520 }, (_, i) => ({ turn: (rand(i) - 0.5) * 6.28, rise: 0.03 + rand(i + 900) ** 1.3 * 0.85, size: rand(i + 1800) ** 5 * 1.7 + 0.8, beat: rand(i + 2700) * 6 }));
const CLOUDS = Array.from({ length: 13 }, (_, i) => ({ turn: (i - 6) * 0.19 + (rand(i + 40) - 0.5) * 0.1, rise: 0.05 + rand(i + 50) * 0.24, wide: 0.09 + rand(i + 60) * 0.15, tall: 0.006 + rand(i + 70) * 0.012, tone: rand(i + 80) }));

function disc(c: Pen, x: number, y: number, r: number, face: Rgb, edge: Rgb, sign: Rgb, alpha: number, signAlpha: number) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
  g.addColorStop(0, css(mixRgb(face, [255, 255, 255], 0.4))); g.addColorStop(0.6, css(face)); g.addColorStop(1, css(edge));
  c.globalAlpha = alpha; c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = g; c.fill();
  c.beginPath(); c.arc(x, y, r * 0.86, 0, 7); c.lineWidth = Math.max(1, r * 0.022); c.strokeStyle = css(sign, signAlpha * 0.8); c.stroke();
  c.save(); c.translate(x, y); rupee(c, r * 0.94, sign, signAlpha); c.restore(); c.globalAlpha = 1;
}

/** The dark coin of the night hangs over the place of the accident. */
const MOON = { turn: -1.17, rise: 0.4 };

/** Everything soft in the sky is painted small and then enlarged once. That is much faster, and soft things stay soft. */
const SMALL = 3; let low: Sheet | null = null;

export function drawSky(c: Pen, e: Eye, L: Light, day: number, sun: number, sunAt: number, coin: number, time: number) {
  const { w, h } = e, yaw = Math.atan2(e.ahead[0], e.ahead[2]), level = skyPoint(e, yaw, 0)?.[1] ?? h / 2, line = Math.max(1, Math.min(h, level));
  const night = 1 - soft(0.12, 0.5, day), hope = skyPoint(e, sunAt, 0), m = night > 0 ? skyPoint(e, MOON.turn, MOON.rise) : null, s = sun > -0.19 ? skyPoint(e, sunAt, sun) : null, moon = e.f * 0.105, size = e.f * coin, up = soft(-0.12, 0.08, sun);
  const x0 = (Math.floor(pane.l / SMALL) - 1) * SMALL, wide = Math.ceil((pane.r - x0) / SMALL) + 2, tall = Math.ceil(line / SMALL) + 3;
  if (!low || low.width !== wide || low.height < tall) low = sheetOf(wide, Math.max(tall, low && low.width === wide ? low.height : 0));
  const d = low.getContext('2d', { alpha: false }) as Pen | null;
  if (d) {
    d.setTransform(1 / SMALL, 0, 0, 1 / SMALL, -x0 / SMALL, 1);
    const g = d.createLinearGradient(0, Math.min(0, level - h * 0.85), 0, level);
    g.addColorStop(0, css(L.top)); g.addColorStop(0.42, css(L.high)); g.addColorStop(0.8, css(L.low)); g.addColorStop(1, css(L.edge));
    d.fillStyle = g; d.fillRect(x0 - 9, -9, w + 99, line + 36);
    // The place where the sun will come up is a little brighter from the beginning.
    if (hope) glow(d, hope[0], hope[1], e.f * 0.78, L.edge, 0.32 + 0.25 * day, 0.62);
    if (m) glow(d, m[0], m[1], moon * 4.2, hex('#7fb5a4'), 0.24);
    if (s && up > 0) {
      const far = e.f * 1.3, ray = d.createRadialGradient(s[0], s[1], size, s[0], s[1], far); d.globalCompositeOperation = 'lighter'; // Slow rays of light.
      ray.addColorStop(0, css(hex('#ffe9ad'), 0.17 * up)); ray.addColorStop(0.5, css(hex('#ffe9ad'), 0.065 * up)); ray.addColorStop(1, css(hex('#ffe9ad'), 0)); d.fillStyle = ray;
      for (const more of [1, 0.55]) {
        d.beginPath();
        for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + time * 0.02, half = (0.06 + 0.038 * Math.sin(i * 2.3)) * more; d.moveTo(s[0], s[1]); d.lineTo(s[0] + Math.cos(a - half) * far, s[1] + Math.sin(a - half) * far); d.lineTo(s[0] + Math.cos(a + half) * far, s[1] + Math.sin(a + half) * far); }
        d.fill();
      }
      d.globalCompositeOperation = 'source-over'; glow(d, s[0], s[1], size * 5.2, hex('#ffb45e'), 0.5 * up); glow(d, s[0], s[1], size * 2.5, hex('#ffe2a0'), 0.75 * up);
    }
    c.drawImage(low, 0, 0, wide, tall, x0, -SMALL, wide * SMALL, tall * SMALL);
  }
  c.fillStyle = css(L.fog); c.fillRect(pane.l - 1, line, pane.r - pane.l + 2, h - line);

  if (night > 0) for (const s of STARS) {
    const p = skyPoint(e, s.turn, s.rise);
    if (!p || p[0] < pane.l - 2 || p[0] > pane.r || p[1] < 0) continue;
    c.fillStyle = `rgba(226,246,236,${(night * (0.35 + 0.3 * Math.sin(time * 1.4 + s.beat * 3)) * Math.min(1, s.rise * 7) + 0.12 * night).toFixed(2)})`;
    c.fillRect(p[0], p[1], s.size, s.size);
  }
  if (m && m[0] + moon > pane.l && m[0] - moon < pane.r) disc(c, m[0], m[1], moon, hex('#5d7f76'), hex('#1a2e29'), hex('#0e1c19'), 1, 0.6);
  if (s && s[0] + size > pane.l && s[0] - size < pane.r) disc(c, s[0], s[1], size, hex('#ffe08a'), hex('#ffb04c'), hex('#c8781c'), 1, 0.5);

  for (const k of CLOUDS) {
    const p = skyPoint(e, k.turn + time * 0.0006, k.rise);
    if (!p) continue;
    const x = p[0], y = p[1], a = k.wide * e.f, b = k.tall * e.f;
    if (x + a < pane.l || x - a > pane.r || y + b < 0) continue;
    c.beginPath(); c.moveTo(x - a, y); c.lineTo(x - a * 0.72, y - b * 0.7); c.lineTo(x - a * 0.3, y - b * (0.8 + k.tone * 0.5)); c.lineTo(x + a * 0.12, y - b * 1.35); c.lineTo(x + a * 0.55, y - b * 0.75); c.lineTo(x + a, y); c.lineTo(x + a * 0.5, y + b * 0.55); c.lineTo(x - a * 0.45, y + b * 0.42); c.closePath();
    c.fillStyle = css(mixRgb(L.cloud, L.edge, k.tone * 0.5), 0.2 + 0.35 * day); c.fill();
  }

  ranges.forEach((peaks, n) => {
    const base = n ? L.near : L.far, light = mixRgb(base, L.edge, n ? 0.12 + 0.2 * day : 0.16 + 0.3 * day), foot = -0.03;
    for (const p of peaks) {
      let off = p.turn - yaw; if (off > Math.PI) off -= Math.PI * 2; if (off < -Math.PI) off += Math.PI * 2;
      if (Math.abs(off) > 1.15) continue;
      const at = (t: number, r: number) => skyPoint(e, p.turn + t * p.wide, r), top = at(p.lean, p.rise), left = at(-1, foot), right = at(1, foot);
      if (!top || !left || !right || right[0] < pane.l || left[0] > pane.r) continue;
      c.beginPath(); c.moveTo(...left); c.lineTo(...at(-0.55, p.rise * 0.44)!); c.lineTo(...top); c.lineTo(...at(0.5, p.rise * 0.5)!); c.lineTo(...right); c.closePath(); c.fillStyle = css(base); c.fill();
      // The side that looks to the sun is lighter.
      const side = p.turn < 0 ? 1 : -1;
      c.beginPath(); c.moveTo(...top); c.lineTo(...at(p.lean + 0.02 * side, p.rise * 0.66)!); c.lineTo(...at(p.lean + 0.2 * side, p.rise * 0.42)!); c.lineTo(...at(p.lean + 0.05 * side, p.rise * 0.2)!); c.lineTo(...at(0.3 * side, foot)!); c.lineTo(...at(side, foot)!); c.lineTo(...at(0.5 * side + (side > 0 ? 0 : -0.05), p.rise * (side > 0 ? 0.5 : 0.44))!); c.closePath(); c.fillStyle = css(light); c.fill();
    }
    // Mist between the mountains, down to where the land begins.
    const mist = n ? L.fog : mixRgb(L.fog, L.edge, 0.3), from = level - e.f * (n ? 0.07 : 0.12), most = mix(0.75, 1, n);
    fade(c, pane.l - 1, from, pane.r - pane.l + 2, level + e.f * 0.03 - from, false, 3, (t) => css(mist, most * t)); c.fillStyle = css(mist, most); c.fillRect(pane.l - 1, Math.round((level + e.f * 0.03) * pane.k) / pane.k, pane.r - pane.l + 2, 9);
  });
  return level;
}
