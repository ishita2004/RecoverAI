import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { blockAt, DEEP, drawField, MISSED, WIDE } from '../src/world/field';
import { gateZ, roadTurn, roadX, roadY, rows, STOPS } from '../src/world/land';
import { GATE_PART, partAt, shotAt, SHOTS } from '../src/world/shots';
import { toScreen } from '../src/engine/space';
import { namesAt, paint, sceneAt, type Frame } from '../src/world/world';
import { fakeCanvas, pen, seen } from './canvas';

beforeEach(fakeCanvas); afterEach(() => { vi.unstubAllGlobals(); });

const frame = (part: number, more: Partial<Frame> = {}): Frame => ({ part, time: 4, crash: 99, work: Array.from({ length: STOPS }, (_, i) => (i <= part - GATE_PART + 0.01 ? 1 : 0)), look: [0, 0], speed: 0, ...more });
const W = 1280, H = 680;

test('the road points straight at every gate and has no jumps', () => {
  for (let i = 0; i < STOPS; i++) expect(Math.abs(roadTurn(gateZ(i)))).toBeLessThan(0.01);
  for (let z = -250; z < 1700; z += 1) { expect(Math.abs(roadX(z + 1) - roadX(z))).toBeLessThan(0.75); expect(Math.abs(roadY(z + 1) - roadY(z))).toBeLessThan(0.1); }
  expect(rows.every((r) => r.p.every(Number.isFinite))).toBe(true);
});

test('there is one camera position for each part, and the picture stands still around it', () => {
  expect(SHOTS).toHaveLength(12);
  const places = SHOTS.map((_, i) => i * 900);
  places.forEach((p, i) => { expect(partAt(places, p)).toBe(i); expect(partAt(places, p + 90)).toBe(i); expect(partAt(places, Math.max(0, p - 90))).toBe(i); expect(shotAt(i)).toEqual(SHOTS[i]); });
  let was = -1; for (let s = -50; s < 11000; s += 37) { const now = partAt(places, s); expect(now).toBeGreaterThanOrEqual(was); was = now; }
  expect(was).toBe(11);
  for (let i = 1; i < SHOTS.length; i++) { expect(SHOTS[i].car).toBeGreaterThan(SHOTS[i - 1].car); if (i > 2) expect(SHOTS[i].day).toBeGreaterThanOrEqual(SHOTS[i - 1].day); } // The car only goes on, and it gets lighter.
});

test('each agent works inside its own ring, next to its text', () => {
  for (const [w, h] of [[1280, 680], [1440, 900], [1920, 1080]]) for (let i = 0; i < STOPS; i++) {
    const { eye } = sceneAt(frame(GATE_PART + i), w, h), z = gateZ(i), ring = toScreen(eye, roadX(z), roadY(z) + 4, z)!, wide = ring.m * 6.1, text = Math.min(720, w * 0.41) + Math.min(96, Math.max(20, w * 0.05));
    expect(ring.y - wide).toBeGreaterThan(20); // The top of the ring is on the screen.
    if (i % 2) expect(ring.x + wide).toBeLessThan(w - text + 12); else expect(ring.x - wide).toBeGreaterThan(text - 12);
  }
});

test('from above, all six names are on the screen and none covers another', () => {
  const names = namesAt(frame(2), W, H).map((n) => n!);
  for (const n of names) { expect(n.show).toBeGreaterThan(0.95); expect(n.x).toBeGreaterThan(W * 0.45); expect(n.x).toBeLessThan(W - 70); expect(n.y).toBeGreaterThan(70); expect(n.y).toBeLessThan(H - 60); }
  names.forEach((a, i) => names.slice(i + 1).forEach((b) => expect(Math.abs(a.y - b.y) > 20 || a.left !== b.left).toBe(true)));
  expect(namesAt(frame(5), W, H).every((n) => !n || n.show === 0)).toBe(true);
});

test('the world can be painted at every moment, also in pieces, on a phone and during the accident', () => {
  for (let part = 0; part <= 11; part += 0.25) paint(pen(), frame(part, { speed: 40 }), { w: W, h: H, l: 0, r: W });
  for (const l of [0, 320, 640, 960]) paint(pen(), frame(3.5), { w: W, h: H, l, r: l + 320, k: 1 });
  for (const part of [0, 2, 4.5, 8, 11]) paint(pen(), frame(part), { w: 390, h: 844, l: 0, r: 390, k: 1.5 });
  for (let crash = 0; crash < 4; crash += 0.2) paint(pen(), frame(0, { crash, work: Array(STOPS).fill(0) }), { w: W, h: H, l: 0, r: W });
  for (let i = 0; i < STOPS; i++) for (const done of [0, 0.3, 0.7, 0.95, 1]) paint(pen(), frame(GATE_PART + i, { work: Array.from({ length: STOPS }, (_, k) => (k < i ? 1 : k === i ? done : 0)) }), { w: W, h: H, l: 0, r: W });
  expect(seen.wrong).toEqual([]);
});

test('a piece paints less than the whole picture', () => {
  paint(pen(), frame(4), { w: W, h: H, l: 0, r: W }); const all = seen.calls.fill; seen.calls = {};
  paint(pen(), frame(4), { w: W, h: H, l: 0, r: W / 4 }); expect(seen.calls.fill).toBeLessThan(all);
});

test('the field has 500 closed claims and 35 of them are orange, and the pointer finds a block', () => {
  expect(MISSED.size).toBe(35); expect(Math.max(...MISSED)).toBeLessThan(WIDE * DEEP);
  const eye = drawField(pen(), 640, 560, 9, null); expect(seen.wrong).toEqual([]); expect(seen.calls.fill).toBeGreaterThanOrEqual(1500);
  const p = toScreen(eye, 10.4, 0, 7.4)!, near = blockAt(eye, p.x, p.y)!;
  expect(near[0]).toBeCloseTo(10, 3); expect(near[1]).toBeCloseTo(7, 3); expect(blockAt(eye, 5, 5)).toBeNull();
});
