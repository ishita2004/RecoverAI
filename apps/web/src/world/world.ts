/** Paints one picture of the landing page's world: the sky, the land from far to near, the road and everything on it. */
import { COLUMNS, gateZ, ROAD, ROW, ROWS, rows, roadTurn, roadX, roadY, START, STOPS, trees, villages } from './land';
import { lightAt, type Light } from './light';
import { GATE_PART, shotAt } from './shots';
import { clamp, css, depthOf, fade, glow, hex, lookAt, mix, mixRgb, pane, shape, soft, toScreen, type Eye, type Rgb } from '../engine/space';
import type { Moment } from '../engine/film';
import { drawSky } from './sky';
import { drawCar, drawGate, drawSignal, drawTruck, MINT, ORANGE, SPARK, SUN, WHITE, type Pen, type Place } from './things';
import { barrier, sheet, WORKS } from './works';

export type Frame = Moment;
export const HIT_AT = 1.6, NAMES = ['Find', 'Check', 'Prove', 'Value', 'Ask', 'Collect'], HUES = ['#8ff5d2', '#7fe6e6', '#b4f2a8', '#f8e08a', '#ffc07a', '#ffd76a'];
const COLOURS = HUES.map(hex), LANE = -2.35, DUST = 60, rand = (n: number) => { const v = Math.sin(n * 57.3 + 4.7) * 43758.5453; return v - Math.floor(v); };

const onRoad = (z: number, off: number): Place => { const turn = roadTurn(z); return { x: roadX(z) + off * Math.cos(turn), y: roadY(z), z: z - off * Math.sin(turn), turn }; };

/** Everything that depends only on the moment: the camera, the light and where the car is. */
export function sceneAt(s: Frame, w: number, h: number) {
  const small = w < 760, shot = shotAt(s.part, small), since = s.crash - HIT_AT, hero = clamp(1 - s.part * 1.6), above = clamp(1 - Math.abs(s.part - 2));
  // The sun waits for the last agent. After it the sun is up.
  const wait = clamp(1 - Math.abs(s.part - GATE_PART - STOPS + 1)) * (1 - soft(0, 1, s.work[STOPS - 1])), day = shot.day - wait * 0.24;
  const pushed = since > 0 ? 1.7 * (1 - Math.exp(-since * 3.4)) * hero : 0, carZ = shot.car + pushed;
  const follow = 1 - above * 0.999, turn = roadTurn(shot.car) * follow, sin = Math.sin(turn), cos = Math.cos(turn), shake = since > 0 && since < 1.2 ? Math.exp(-since * 4.6) * hero * 0.4 : 0, high = 1 + above * 13;
  const camZ = shot.car - shot.back * cos - shot.side * sin, camX = roadX(shot.car) * follow - shot.back * sin + shot.side * cos, sway = 1 - hero * 0.5;
  const eye = lookAt(
    [camX + s.look[0] * 0.7 * high * cos + (Math.sin(s.time * 0.43) * 0.05 + Math.sin(since * 61) * shake) * sway, roadY(camZ) * follow + shot.up - s.look[1] * 0.35 * high + Math.sin(s.time * 0.6) * 0.03 + Math.cos(since * 73) * shake, camZ + s.look[0] * 0.5 * hero],
    [roadX(shot.car) * follow + shot.ahead * sin + shot.aside * cos, roadY(shot.car) * follow + shot.aup, shot.car + shot.ahead * cos - shot.aside * sin],
    { f: (small ? w * 1.22 : Math.min(h * 1.3, w * 0.74)) * shot.lens, cx: w * shot.cx, cy: h * shot.cy, w, h },
  );
  return { shot, eye, small, since, hero, above, wait, day, carZ, follow, big: (z: number) => 1 + above * above * clamp((z - eye.at[2]) / 330, 0.6, 2.4) };
}
type Scene = ReturnType<typeof sceneAt>;

/** Where the names of the gates are when they are seen from above. The page writes them there as real text. */
export function namesAt(s: Frame, w: number, h: number) {
  const { eye, big, above } = sceneAt(s, w, h), show = soft(0.5, 0.9, above);
  return NAMES.map((_, i) => {
    const z = gateZ(i), q = show > 0 ? toScreen(eye, roadX(z), roadY(z) + 4.6 * big(z), z) : null, left = i % 2 === 1;
    return q && { x: q.x + (left ? -1 : 1) * (q.m * 6.1 * big(z) + 12), y: q.y, left, show: show * soft(1.32 + i * 0.08, 1.55 + i * 0.08, s.part) };
  });
}

export function paint(c: Pen, s: Frame, v: { w: number; h: number; l: number; r: number; k?: number }) {
  const { w, h } = v, scene = sceneAt(s, w, h), { shot, eye, small, since, hero, above, wait, day, carZ, big } = scene, L = lightAt(day), me = onRoad(carZ, LANE);
  pane.l = v.l; pane.r = v.r; pane.h = h; pane.k = v.k ?? 1; c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  drawSky(c, eye, L, day, shot.sun - wait * 0.21, shot.sunAt, shot.coin, s.time);

  const fog = (far: number) => 1 - Math.exp(-((far / (shot.far * 0.52)) ** 1.7)), things: { z: number; draw: () => void }[] = [], dusk = 1 - soft(0.55, 0.95, day);
  if (s.part < 1.4) things.push({ z: 14, draw: () => drawSignal(c, eye, -6.4, 0, 11.4, soft(0.05, 0.16, s.part), day, L.fog) });
  if (s.part < 1.2) {
    const front = since < 0 ? shot.car - 2.2 + since * 24 : shot.car - 2.3 + 1.15 * (1 - Math.exp(-since * 3.4)); // It does not brake before it hits.
    things.push({ z: (hero < 1 ? 6 : shot.car) - 6, draw: () => drawTruck(c, eye, { x: LANE, y: 0, z: hero < 1 ? 4.85 : front, turn: 0 }, day, L.fog, since > 0 ? 1 : 0) });
  }
  things.push({ z: carZ - (s.part > 9 ? 2.6 : 0), draw: () => drawCar(c, eye, { place: { ...me, turn: me.turn + (since > 0 ? -0.06 * hero * (1 - Math.exp(-since * 5)) : 0) }, day, tint: L.fog, brake: hero > 0.7 ? 1 : 0.25, hazard: since > 0.35 && hero > 0 ? hero * (Math.sin(since * 8) > -0.1 ? 0.9 : 0) : 0, beam: dusk }) });
  for (let i = 0; i < STOPS; i++) {
    const z = gateZ(i), far = z - eye.at[2];
    if (far < 0.8 || far > shot.far) continue;
    const mine = s.part - GATE_PART - i, o: Place = { x: roadX(z), y: roadY(z), z, turn: 0 }, here = clamp(1 - Math.abs(mine) * 2.6), lit = mine > -0.35 ? 1 : 0.25 + 0.75 * above;
    const done = above > 0.05 ? Math.max(soft(1.15 + i * 0.09, 1.5 + i * 0.09, s.part) * soft(2.8, 2.35, s.part), s.work[i]) : s.work[i];
    things.push({ z, draw: () => drawGate(c, eye, o, COLOURS[i], lit, done, s.time, big(z), 1 - 0.72 * soft(0.5, 0.85, day)) });
    if (here > 0.01) things.push({ z: z + 1.4, draw: () => { c.save(); c.globalAlpha = here; WORKS[i](c, eye, o, COLOURS[i], s.work[i], s.time); c.restore(); } });
    if (i === 1 && far < 90) things.push({ z: z - 3.2, draw: () => barrier(c, eye, { ...onRoad(z - 3.2, 0), turn: 0 }, soft(0.45, 0.95, s.work[1]), day, L.fog) });
  }
  if (s.part > 0.25 && s.part < 1.95) papers(things, c, eye, s);
  if (since > 0 && since < 1.8 && hero > 0) things.push({ z: carZ - 0.01, draw: () => sparks(c, eye, since, shot.car - 2.1, hero) });
  things.sort((a, b) => b.z - a.z);

  // From far to near: a strip of land, its road, then what stands on it.
  const last = clamp(Math.floor((eye.at[2] - START) / ROW), 0, ROWS - 1), lights = { L, carZ, day, route: above > 0.05 ? mix(carZ, gateZ(STOPS - 1), soft(1.35, 2, s.part) * soft(2.8, 2.4, s.part)) : 0 };
  const side = Math.abs(eye.ahead[0]) > 0.45; // The camera looks to the side, so the land behind it is also seen.
  if (side) for (let k = Math.max(0, last - 22); k < last; k++) { const dist = eye.at[2] - rows[k].z; piece(c, eye, k, k + 1, L, fog(Math.max(0, dist - 5)), dist < 60, lights, dist); }
  let k = Math.min(ROWS - 1, Math.floor((eye.at[2] + shot.far - START) / ROW)), t = 0; k -= k % 4;
  while (k > last) {
    const dist = rows[k].z - eye.at[2], step = dist > 340 && k % 4 === 0 ? 4 : dist > 150 && k % 2 === 0 ? 2 : 1, next = Math.max(last, k - step);
    piece(c, eye, k, next, L, fog(Math.max(0, dist - 5)), dist < 120, lights, dist);
    if (!side) for (; t < things.length && things[t].z >= rows[next].z; t++) things[t].draw();
    k = next;
  }
  for (; t < things.length; t++) if (side || things[t].z > eye.at[2] - 12) things[t].draw();

  dust(c, scene, s, day);
  if (since > 0 && since < 0.5 && hero > 0.5) { const q = toScreen(eye, LANE, 1.1, shot.car - 2); if (q) glow(c, q.x, q.y, eye.f * 1.5, hex('#ffe9b0'), Math.exp(-since * 8) * 0.95); }

  // A quiet place for the text, and a little darker at the top for the menu.
  const dark: Rgb = [4, 13, 11], power = Math.abs(shot.shade), left = shot.shade < 0;
  if (power > 0.01) {
    if (small) { fade(c, 0, h * 0.36, w, h * 0.2, false, 5, (t) => css(dark, 0.9 * power * soft(0, 1, t))); c.fillStyle = css(dark, 0.9 * power); c.fillRect(0, Math.round(h * 0.56 * pane.k) / pane.k, w, h); }
    else fade(c, left ? 0 : w * 0.33, 0, w * 0.67, h, true, 4, (t) => css(dark, 0.92 * power * (1 - soft(0.26, 1, left ? t : 1 - t))));
  }
  if (day < 0.95) fade(c, 0, 0, w, h * 0.15, false, 4, (t) => css(dark, 0.55 * (1 - soft(0.86, 0.95, day)) * (1 - t)));
}

interface Lights { L: Light; carZ: number; day: number; route: number }
function piece(c: Pen, e: Eye, far: number, near: number, L: Light, f: number, fine: boolean, lights: Lights, dist: number) {
  strip(c, e, far, near, L, f, fine);
  road(c, e, Math.max(rows[far].z, rows[near].z), Math.min(rows[far].z, rows[near].z), lights, f, dist);
  const a = Math.min(far, near), b = Math.max(far, near);
  const { day } = lights, tones = (t: number): [dark: string, light: string] => { const base = mixRgb(L.dark, L.lit, 0.1 + 0.28 * t); return [css(mixRgb([base[0] * 0.72, base[1] * 0.72, base[2] * 0.75], L.fog, f)), css(mixRgb(mixRgb(base, L.edge, 0.05 + 0.16 * day), L.fog, f))]; };
  let dark: Path2D | null = null, light: Path2D | null = null;
  for (let i = b - 1; i >= a; i--) {
    if (day < 0.6) for (const [x, y, z, warm] of villages[i]) { // Windows of small villages. They go out in the morning.
      const q = toScreen(e, x, y + 1.6, z); if (!q || q.x < pane.l - 20 || q.x > pane.r + 20) continue;
      const on = soft(0.6, 0.35, day) * (1 - f * 0.55), d = clamp(q.m * 0.7, 1.2, 4.5); c.fillStyle = css(warm ? hex('#ffd38a') : hex('#ffb066'), on); c.fillRect(q.x - d / 2, q.y - d / 2, d, d); if (q.m < 9) glow(c, q.x, q.y, 5 + q.m * 3, hex('#ffb866'), 0.42 * on);
    }
    for (const t of trees[i]) {
      const q = toScreen(e, t.x, t.y, t.z); if (!q || q.depth < 3) continue;
      const h = t.tall * q.m, w = h * 0.26; if (h < 3 || q.x + w < pane.l || q.x - w > pane.r || q.y < 0 || q.y - h > e.h) continue;
      const lean = t.x < e.at[0] ? 1 : -1;
      if (h < 30) { dark ??= new Path2D(); light ??= new Path2D(); pine(dark, light, q.x, q.y, h, w, lean); continue; } // Far trees are painted together at the end.
      const all = new Path2D(), side = new Path2D(), [low, high] = tones(t.tone); pine(all, side, q.x, q.y, h, w, lean);
      c.fillStyle = low; c.fill(all); c.fillStyle = high; c.fill(side);
    }
  }
  if (dark && light) { const [low, high] = tones(0.5); c.fillStyle = low; c.fill(dark); c.fillStyle = high; c.fill(light); }
}

const MID = (COLUMNS - 2) / 2, STEPS = 11, tri = new Float64Array(12), rim = new Float64Array(COLUMNS * 6);
interface Faces { points: number[][]; tone: Uint8Array }
const known = new Map<number, Faces>();
/** The faces of a strip and how much light each one gets. The land never changes, so this is calculated only once. Points of the near row start at COLUMNS. */
function facesOf(far: number, near: number, fine: boolean): Faces {
  const key = (far * ROWS + near) * 2 + (fine ? 1 : 0), old = known.get(key); if (old) return old;
  const points: number[][] = [], N = COLUMNS, at = (i: number) => { const p = i < N ? rows[far].p : rows[near].p, k = (i % N) * 3; return [p[k], p[k + 1], p[k + 2]]; };
  for (let j = 0; j < N - 1; j++) {
    if (!fine || j === MID) points.push([j, j + 1, j + 1 + N, j + N]);
    else if ((j + far) % 2) points.push([j, j + 1, j + N], [j + 1, j + 1 + N, j + N]); else points.push([j, j + 1, j + 1 + N], [j, j + 1 + N, j + N]);
  }
  const tone = Uint8Array.from(points, ([i0, i1, i2]) => {
    const [p, q, r] = [at(i0), at(i1), at(i2)], ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const size = Math.hypot(nx, ny, nz) || 1; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return Math.round(clamp(0.12 + 0.6 * (ny / size) ** 3 - 0.26 * (nx / size) * Math.sign(p[0]) + 0.55 * (nz / size)) * (STEPS - 1));
  });
  const made = { points, tone }; known.set(key, made); return made;
}

const seen = { x: new Float32Array(COLUMNS * 2), y: new Float32Array(COLUMNS * 2) };
function strip(c: Pen, e: Eye, far: number, near: number, L: Light, f: number, fine: boolean) {
  const a = rows[far].p, b = rows[near].p, n = COLUMNS * 3, colour = (t: number) => css(mixRgb(mixRgb(L.dark, L.lit, t), L.fog, f));
  // First the whole strip in one colour, so no thin gaps can be seen between its faces.
  for (let i = 0; i < n; i += 3) { rim[i] = a[i]; rim[i + 1] = a[i + 1]; rim[i + 2] = a[i + 2]; const k = n - 3 - i; rim[n + i] = b[k]; rim[n + i + 1] = b[k + 1]; rim[n + i + 2] = b[k + 2]; }
  let whole = true;
  for (let i = 0; i < COLUMNS * 2; i++) { const p = i < COLUMNS ? a : b, k = (i % COLUMNS) * 3, q = toScreen(e, p[k], p[k + 1], p[k + 2]); if (!q) { whole = false; break; } seen.x[i] = q.x; seen.y[i] = q.y; }
  if (whole) { if (!shape(c, e, rim)) return; c.fillStyle = colour(0.45); c.fill(); if (f > 0.97) return; }
  const { points, tone } = facesOf(far, near, fine), front = whole && Math.abs(e.ahead[0]) <= 0.45;
  if (front) { // All faces with the same light are painted together.
    const { x, y } = seen;
    for (let t = 0; t < STEPS; t++) {
      let any = false;
      for (let n = 0; n < points.length; n++) {
        if (tone[n] !== t) continue;
        const p = points[n]; let l = 1e9, r = -1e9; for (const i of p) { if (x[i] < l) l = x[i]; if (x[i] > r) r = x[i]; } if (r < pane.l || l > pane.r) continue;
        if (!any) { c.beginPath(); any = true; }
        c.moveTo(x[p[0]], y[p[0]]); for (let i = 1; i < p.length; i++) c.lineTo(x[p[i]], y[p[i]]); c.closePath();
      }
      if (any) { c.fillStyle = colour(t / (STEPS - 1)); c.fill(); }
    }
    return;
  }
  // Close to the camera, or when it looks to the side: one by one, from both sides to the camera.
  const one = (n: number) => { const p = points[n]; p.forEach((i, j) => { const from = i < COLUMNS ? a : b, k = (i % COLUMNS) * 3; tri[j * 3] = from[k]; tri[j * 3 + 1] = from[k + 1]; tri[j * 3 + 2] = from[k + 2]; }); if (shape(c, e, tri.subarray(0, p.length * 3))) { c.fillStyle = c.strokeStyle = colour(tone[n] / (STEPS - 1)); c.fill(); if (!whole) c.stroke(); } };
  c.lineWidth = 1;
  let mid = points.findIndex((p) => a[(p[1] % COLUMNS) * 3] > e.at[0]); if (mid < 0) mid = points.length;
  for (let n = 0; n < mid; n++) one(n);
  for (let n = points.length - 1; n >= mid; n--) one(n);
}

function road(c: Pen, e: Eye, far: number, near: number, { L, carZ, day, route }: Lights, f: number, dist: number) {
  const high = e.at[1] > 20, parts = dist < 90 || high && dist < 320 ? 4 : dist < 180 || high ? 2 : 1, edge = (z: number, off: number) => { const slope = roadX(z + 0.5) - roadX(z - 0.5); return roadX(z) + off * Math.sqrt(1 + slope * slope); };
  const quad = (z1: number, z0: number, a: number, b: number, up: number) => { const y1 = roadY(z1) + up, y0 = roadY(z0) + up; return shape(c, e, [edge(z1, a), y1, z1, edge(z1, b), y1, z1, edge(z0, b), y0, z0, edge(z0, a), y0, z0]); };
  const lit = mixRgb(MINT, SUN, soft(0.45, 0.9, day)), lift = high ? soft(20, 50, e.at[1]) : 0;
  for (let n = 0; n < parts; n++) {
    const z1 = far + ((near - far) * n) / parts + 0.04, z0 = far + ((near - far) * (n + 1)) / parts, away = z1 - e.at[2], shine = soft(8, 150, away) * (high ? 0.3 : 0.7), driven = (z1 + z0) / 2 < carZ - 1.5, onWay = (z1 + z0) / 2 < route;
    if (quad(z1, z0, -ROAD, ROAD, 0)) { c.fillStyle = css(mixRgb(mixRgb(L.road, L.sheen, shine), L.fog, f)); c.fill(); }
    const side = driven || onWay ? lit : WHITE, thick = 0.11 + Math.abs(away) * (high ? 0.0016 : 0.0011);
    for (const o of [-1, 1]) if (quad(z1, z0, o * (ROAD - 0.3) - thick, o * (ROAD - 0.3) + thick, 0.01)) { c.fillStyle = css(mixRgb(side, L.fog, f * 0.7), driven || onWay ? 0.95 : 0.45); c.fill(); }
    // The way of the claim: a line of light behind the car, and from above the way that is still to come.
    if (onWay && lift > 0.05) { const wide = 0.35 + Math.abs(away) * 0.0024; if (quad(z1, z0, -wide * 4, wide * 4, 0.02)) { c.fillStyle = css(lit, 0.13 * lift); c.fill(); } if (quad(z1, z0, -wide, wide, 0.03)) { c.fillStyle = css(mixRgb(lit, WHITE, 0.4), 0.95 * lift); c.fill(); } }
    else if (driven && z1 > 13 && !high) { const z = Math.max(z0, 13); if (quad(z1, z, LANE - 0.5, LANE + 0.5, 0.015)) { c.fillStyle = css(side, 0.16); c.fill(); } if (quad(z1, z, LANE - 0.17, LANE + 0.17, 0.02)) { c.fillStyle = css(side, 0.85 * (1 - f)); c.fill(); } }
  }
  if (lift < 0.5) for (let z = Math.floor(far / 10) * 10; z > near - 10; z -= 10) { const z1 = Math.min(far, z + 6), z0 = Math.max(near, z + 1); if (z1 > z0 && quad(z1, z0, -0.08 - dist * 0.0007, 0.08 + dist * 0.0007, 0.012)) { c.fillStyle = css(mixRgb(WHITE, L.fog, f), 0.55); c.fill(); } }
  if (near < 11 && far > 9 && quad(Math.min(far, 10), Math.max(near, 9.45), -ROAD + 0.4, -0.2, 0.012)) { c.fillStyle = css(WHITE, 0.8); c.fill(); }
  // Small lights along both sides.
  if (dist < 260 && lift < 0.9) for (let z = Math.ceil(near / 10) * 10; z < far; z += 10) for (const o of [-1, 1]) {
    if (o > 0 && Math.abs(z) < 25) continue; // Nothing stands between the camera and the accident.
    const x = edge(z, o * (ROAD + 1.05)), y = roadY(z), q = toScreen(e, x, y + 0.85, z), p = toScreen(e, x, y, z); if (!q || !p || q.x < pane.l - 60 || q.x > pane.r + 60) continue;
    const on = z < carZ - 1.5 && z > 12, color = on ? mixRgb(SPARK, SUN, soft(0.45, 0.9, day)) : o < 0 ? hex('#ffb070') : hex('#ffe3b0');
    c.strokeStyle = css(mixRgb(L.dark, L.fog, f)); c.lineWidth = Math.max(0.8, q.m * 0.1); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
    const d = Math.max(1.1, q.m * 0.13); c.fillStyle = css(color, 1 - f * 0.7); c.fillRect(q.x - d / 2, q.y - d / 2, d, d); if (q.m > 6) glow(c, q.x, q.y, q.m * (on ? 0.95 : 0.6), color, 0.55 * (1 - f));
  }
}

/** Adds one tree: its whole shape, and the side that gets the light. */
function pine(all: Path2D, side: Path2D, x: number, y: number, h: number, w: number, lean: number) {
  const tiers = h > 40 ? 4 : h > 14 ? 3 : 1;
  for (let i = 0; i < tiers; i++) {
    const low = y - h * (0.08 + (i * 0.66) / tiers), high = i === tiers - 1 ? y - h : low - h * (1.35 / tiers) * 0.82, half = w * (1 - (i * 0.68) / tiers);
    all.moveTo(x - half, low); all.lineTo(x, high); all.lineTo(x + half, low); all.lineTo(x, low + half * 0.18);
    side.moveTo(x, high); side.lineTo(x + half * lean, low); side.lineTo(x, low + half * 0.18);
  }
}

/** Dust in the light. When the camera goes fast, each grain becomes a line, so the speed can be felt. */
function dust(c: Pen, { eye, follow, above }: Scene, s: Frame, day: number) {
  if (above > 0.6) return;
  const color = mixRgb(SPARK, SUN, soft(0.2, 0.7, day)), long = Math.min(5, Math.abs(s.speed) * 0.045), cell = 46; c.lineCap = 'round';
  for (let i = 0; i < DUST; i++) {
    const z = Math.floor((eye.at[2] - rand(i) * cell) / cell + 1) * cell + rand(i) * cell, x = roadX(z) * follow + (rand(i + 99) - 0.5) * 26 + Math.sin(s.time * 0.5 + i) * 0.5, y = roadY(z) + 0.5 + rand(i + 199) * 8 + Math.sin(s.time * 0.7 + i * 2) * 0.3, q = toScreen(eye, x, y, z);
    if (!q || q.x < pane.l - 80 || q.x > pane.r + 80) continue;
    const alpha = 0.6 * soft(46, 20, q.depth) * soft(1, 4, q.depth) * (1 - above), size = Math.min(3.2, q.m * 0.035), p = long > 0.25 ? toScreen(eye, x, y, z + long) : null;
    if (p) { c.strokeStyle = css(color, alpha * 0.8); c.lineWidth = Math.max(0.8, size * 0.8); c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(p.x, p.y); c.stroke(); } else { c.fillStyle = css(color, alpha); c.fillRect(q.x, q.y, size, size); }
  }
}

/** The papers of the problem: they fly over the road, and one of them has the clue. */
function papers(list: { z: number; draw: () => void }[], c: Pen, e: Eye, s: Frame) {
  const show = soft(0.3, 0.8, s.part) * soft(1.95, 1.45, s.part);
  for (let i = 0; i < 30; i++) {
    const clue = i === 7, z = clue ? 128 : 122 + rand(i + 5) * 96, x = roadX(z) + (clue ? 2.1 : rand(i + 15) * 19 - 14), y = roadY(z) + (clue ? 4.6 : 2.4 + rand(i + 25) * 9) + Math.sin(s.time * 0.5 + i) * 0.35, far = depthOf(e, x, y, z);
    if (far < 1.5) continue;
    list.push({ z, draw: () => { c.save(); c.globalAlpha = show * soft(1.5, 7, far); sheet(c, e, { x, y, z, turn: Math.sin(s.time * 0.3 + i * 1.7) * (clue ? 0.25 : 0.8) }, 1.9, 2.6, clue ? 0.9 : 0.34 * soft(100, 30, far) + 0.08, 8, clue ? 4 : -1, clue ? 0.75 + 0.25 * Math.sin(s.time * 2) : 0); c.restore(); } });
  }
}

function sparks(c: Pen, e: Eye, since: number, z: number, power: number) {
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const a = rand(i) * 6.28, up = 1.5 + rand(i + 50) * 7.5, out = 2 + rand(i + 100) * 8, life = 0.45 + rand(i + 150) * 1.2, at = (t: number) => toScreen(e, LANE + Math.cos(a) * out * t * 0.8, Math.max(0.05, 0.8 + up * t - 9.8 * t * t), z + Math.sin(a) * out * t);
    if (since > life) continue;
    const p = at(since), q = at(Math.max(0, since - 0.05)); if (!p || !q) continue;
    c.strokeStyle = css(i % 3 ? hex('#ffd07a') : ORANGE, (1 - since / life) * power); c.lineWidth = Math.max(1.2, p.m * 0.05); c.beginPath(); c.moveTo(q.x, q.y); c.lineTo(p.x, p.y); c.stroke();
  }
  c.globalCompositeOperation = 'source-over';
}
