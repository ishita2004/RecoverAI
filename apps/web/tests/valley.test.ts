import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { toScreen } from '../src/engine/space';
import { gateZ, groundY, inHill, LOT, props, ROAD, roadTurn, roadX, roadY, rows, STOPS, TUNNEL } from '../src/valley/land';
import { HOT } from '../src/valley/lot';
import { END, GATE_PART, MISSED, partAt, SHOTS, TRUST, viewAt } from '../src/valley/shots';
import { RING_UP, RING_WIDE } from '../src/valley/things';
import { FLOAT, namesAt, paint, sceneAt, type Frame } from '../src/valley/world';
import { fakeCanvas, pen, seen } from './canvas';

beforeEach(fakeCanvas); afterEach(() => { vi.unstubAllGlobals(); });

const W = 1280, H = 680, SIZES: [number, number][] = [[1280, 680], [1440, 900], [1920, 1080]];
const frame = (part: number, more: Partial<Frame> = {}): Frame => ({ part, time: 4, crash: 99, work: Array.from({ length: STOPS }, (_, i) => (i <= part - GATE_PART + 0.01 ? 1 : 0)), look: [0, 0], speed: 0, lot: 1, ...more });
/** One unit of the page, as in valley.css. */
const unit = (w: number, h: number) => Math.min(w / 1280, h / 680);
const ringOf = (i: number, w: number, h: number) => { const z = gateZ(i), q = toScreen(sceneAt(frame(GATE_PART + i), w, h).eye, roadX(z), roadY(z) + RING_UP, z)!; return { x: q.x, y: q.y, wide: q.m * RING_WIDE }; };

test('the road points straight at every ring, has no jumps, and is straight inside the hill', () => {
  for (let i = 0; i < STOPS; i++) expect(Math.abs(roadTurn(gateZ(i)))).toBeLessThan(0.01);
  for (let z = -250; z < 2000; z += 1) { expect(Math.abs(roadX(z + 1) - roadX(z))).toBeLessThan(0.8); expect(Math.abs(roadY(z + 1) - roadY(z))).toBeLessThan(0.1); }
  for (let z = TUNNEL.from; z < 2000; z += 10) expect(Math.abs(roadX(z))).toBeLessThan(0.01);
  expect(rows.every((r) => r.p.every((v) => Number.isFinite(v)))).toBe(true);
});

test('nothing stands on the road or on the car park', () => {
  const all = props.flat(); expect(all.length).toBeGreaterThan(400);
  for (const p of all) {
    if (!inHill(p.z)) expect(Math.abs(p.x - roadX(p.z)), `${p.kind} at ${p.z.toFixed()}`).toBeGreaterThan(ROAD + 1.2);
    expect(p.x > LOT.x - 3 && p.x < LOT.x + LOT.wide * LOT.w + 3 && p.z > LOT.z - 3 && p.z < LOT.z + LOT.deep * LOT.d + 3, `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBe(false);
  }
});

test('there is one camera position for each part, and the picture stands still around it', () => {
  expect(SHOTS).toHaveLength(12); expect([GATE_PART, TRUST, MISSED, END]).toEqual([3, 9, 10, 11]);
  const places = SHOTS.map((_, i) => i * 900);
  places.forEach((p, i) => { expect(partAt(places, p)).toBe(i); expect(partAt(places, p + 90)).toBe(i); expect(partAt(places, Math.max(0, p - 90))).toBe(i); });
  let was = -1; for (let s = -50; s < 11000; s += 37) { const now = partAt(places, s); expect(now).toBeGreaterThanOrEqual(was); was = now; }
  expect(was).toBe(11);
  for (let i = 1; i < SHOTS.length; i++) { expect(SHOTS[i].car).toBeGreaterThan(SHOTS[i - 1].car); if (i > GATE_PART && i <= TRUST) expect(SHOTS[i].hour).toBeGreaterThanOrEqual(SHOTS[i - 1].hour); } // The car only goes on, and the light gets warmer from agent to agent.
});

test('the camera stays above the ground, and inside the hill it stays between the walls', () => {
  let inside = 0;
  for (let part = 0; part <= END; part += 0.01) {
    const { at: [x, y, z] } = viewAt(part);
    if (inHill(z)) { inside++; expect(Math.abs(x)).toBeLessThan(4.5); expect(y).toBeLessThan(5); expect(y).toBeGreaterThan(1.5); } else expect(y - groundY(x, z), `part ${part.toFixed(2)}`).toBeGreaterThan(0.8);
  }
  expect(inside).toBeGreaterThan(20);
});

test.each(SIZES)('on a screen of %i x %i each agent works inside its ring, next to its text', (w, h) => {
  for (let i = 0; i < STOPS; i++) {
    const ring = ringOf(i, w, h), text = 492 * unit(w, h) + w * 0.05;
    expect(ring.y - ring.wide).toBeGreaterThan(20); // The top of the ring is on the screen.
    if (i % 2) expect(ring.x + ring.wide).toBeLessThan(w - text); else expect(ring.x - ring.wide).toBeGreaterThan(text);
  }
});

test.each(SIZES)('on a screen of %i x %i no balloon is behind a text, a name or the work of an agent', (w, h) => {
  const u = unit(w, h), side = w * 0.05;
  for (const { at: [x, y, z], high, from, to } of FLOAT) for (let part = from; part <= to; part++) {
    const q = toScreen(sceneAt(frame(part), w, h).eye, x, y, z)!, big = q.m * high, half = big * 0.38, l = q.x - half, r = q.x + half, ok = (yes: boolean) => expect(yes, `the balloon at ${x}, ${y}, ${z} in part ${part}: ${l.toFixed()} to ${r.toFixed()}, ${(q.y - big).toFixed()} to ${q.y.toFixed()}`).toBe(true);
    if (big < 40 * u) continue; // It is far away.
    ok(r > 0 && l < w && q.y > 0); ok(l > side + 135 * u || q.y - big > 56 * u); // On the screen, and not behind the logo.
    if (part === 0) ok(l > side + 745 * u);
    if (part === 1) ok(r < w - side - 536 * u || q.y < h / 2 - 170 * u);
    if (part === 2) { ok(l > side + 480 * u); for (const n of namesAt(frame(2), w, h)) ok(n!.left ? r < n!.x - 92 * u || l > n!.x || Math.abs(q.y - big / 2 - n!.y) > big / 2 + 12 * u : r < n!.x || l > n!.x + 92 * u || Math.abs(q.y - big / 2 - n!.y) > big / 2 + 12 * u); }
    if (part >= GATE_PART && part < TRUST) { // Only beside the name of the agent, above its text.
      const i = part - GATE_PART, start = i % 2 ? w - side - 492 * u : side, ring = ringOf(i, w, h);
      ok(Math.hypot(q.x - ring.x, q.y - big / 2 - ring.y) > ring.wide * 0.9); ok(r < start || l > start + 492 * u || l > start + 300 * u && q.y < h / 2 - 130 * u);
    }
    if (part === MISSED) ok(r < w - side - 512 * u);
    if (part === END) ok(r < w / 2 - 345 * u || l > w / 2 + 345 * u);
  }
});

test('from above, all six names are on the screen and none covers another', () => {
  const names = namesAt(frame(2), W, H).map((n) => n!);
  for (const n of names) { expect(n.show).toBeGreaterThan(0.95); expect(n.x).toBeGreaterThan(W * 0.45); expect(n.x).toBeLessThan(W - 70); expect(n.y).toBeGreaterThan(70); expect(n.y).toBeLessThan(H - 60); }
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => expect(Math.abs(a.y - b.y) > 20 || a.left !== b.left).toBe(true)));
  expect(namesAt(frame(5), W, H).every((n) => !n || n.show === 0)).toBe(true);
});

test('the valley can be painted at every moment, also in pieces, on a phone and during the accident', () => {
  for (let part = 0; part <= END; part += 0.25) paint(pen(), frame(part, { speed: 40, lot: (part * 0.37) % 1 }), { w: W, h: H, l: 0, r: W });
  for (const l of [0, 320, 640, 960]) paint(pen(), frame(3.5), { w: W, h: H, l, r: l + 320, k: 1 });
  for (const part of [0, 1, 2, 4.5, 8, 9, 10, 11]) paint(pen(), frame(part), { w: 390, h: 844, l: 0, r: 390, k: 1.5 });
  for (let crash = 0; crash < 4; crash += 0.2) paint(pen(), frame(0, { crash, work: Array(STOPS).fill(0) }), { w: W, h: H, l: 0, r: W });
  for (let i = 0; i < STOPS; i++) for (const done of [0, 0.3, 0.7, 0.95, 1]) paint(pen(), frame(GATE_PART + i, { work: Array.from({ length: STOPS }, (_, k) => (k < i ? 1 : k === i ? done : 0)) }), { w: W, h: H, l: 0, r: W });
  expect(seen.wrong).toEqual([]);
});

test('a piece paints less than the whole picture', () => {
  paint(pen(), frame(4), { w: W, h: H, l: 0, r: W }); const all = seen.calls.fill; seen.calls = {};
  paint(pen(), frame(4), { w: W, h: H, l: 0, r: W / 4 }); expect(seen.calls.fill).toBeLessThan(all);
});

test('35 of the 500 old claims are worth a second look', () => { expect(HOT.size).toBe(35); expect([...HOT].every((n) => n >= 0 && n < LOT.wide * LOT.deep)).toBe(true); expect(LOT.wide * LOT.deep).toBe(500); });
