import { describe, expect, test } from 'vitest';
import { truckAt } from '../src/street/drive';
import { at, carAt, guess, lengthAt, piece, plan, type Plan, type Size } from '../src/street/plan';

/** The computer of the user, two bigger ones, a small window and a phone. */
const SIZES: [string, Size][] = [['1280', guess(1280, 1, false)], ['1440', guess(1440, 1.075, false)], ['1920', guess(1920, 1.3, false)], ['1000', guess(1000, 0.78, false)], ['phone', guess(390, 1, true)]];
/** The distance from a place to the middle of the road. */
const away = (p: Plan, x: number, y: number) => Math.min(...p.road.filter((r) => Math.abs(r.y - y) < 300).map((r) => Math.hypot(r.x - x, r.y - y)));

describe.each(SIZES)('the street on a screen of %s', (_, s) => {
  const p = plan(s), u = s.u, half = p.wide / 2 + 12 * u, x0 = (s.w - 1280 * u) / 2;

  test('is one road from the accident to the end, without a jump, and it never goes back up', () => {
    for (let i = 1; i < p.road.length; i++) {
      const a = p.road[i - 1], b = p.road[i];
      expect(b.y).toBeGreaterThanOrEqual(a.y - 0.01); expect(b.length - a.length).toBeLessThan(9); expect(Math.abs(b.angle - a.angle)).toBeLessThan(8);
      expect([b.x, b.y, b.angle].every(Number.isFinite)).toBe(true);
    }
    expect(p.stops).toHaveLength(6);
    p.stops.forEach((n, i) => { expect(at(p.road, n).y).toBeCloseTo(s.stops[i], 0); expect(at(p.road, n).angle).toBeCloseTo(90, 0); expect(n).toBeGreaterThan(i ? p.stops[i - 1] : p.start); });
    expect(p.tunnel[0]).toBeGreaterThan(p.stops[5]); expect(p.goal).toBeGreaterThan(p.tunnel[1]);
    expect(truckAt(p, s)).toBeLessThan(p.start);
  });

  test('never touches a text', () => {
    /** The left and the right edge of the text beside the road, from this height to that height. */
    const clear = (from: number, to: number, left: number, right: number) => p.road.filter((r) => r.y > from && r.y < to).forEach((r) => expect(r.x + half < left || r.x - half > right, `road at ${Math.round(r.x)}, ${Math.round(r.y)}`).toBe(true));
    if (s.small) { clear(s.problem[0], s.dark[0], 76, s.w); clear(s.dark[1], s.end[1] - 160, 76, s.w); return; }
    clear(s.problem[0] + 60 * u, s.problem[1] + 480 * u, x0 + 565 * u, x0 + 1110 * u);
    s.stops.forEach((y, i) => clear(y - 280 * u, y + 280 * u, x0 + (i % 2 ? 185 : 565) * u - 12, x0 + (i % 2 ? 715 : 1095) * u + 12));
    clear(s.dark[0] + 40 * u, s.end[0], x0, x0 + 1040 * u);
    s.stops.forEach((y, i) => { const far = Math.min(...p.road.map((r) => Math.hypot(r.x - (x0 + (i % 2 ? 972 : 308) * u), r.y - y))); expect(far).toBeGreaterThan(167 * u + p.wide / 2); }); // The pictures of the agents.
  });

  test('has trees and houses beside it, but nothing stands on the road or on the edge of the tunnel', () => {
    if (s.small) { expect(p.things).toHaveLength(0); expect(p.papers).toHaveLength(0); return; }
    expect(p.things.length).toBeGreaterThan(80); expect(p.things.filter((t) => t.home).length).toBeGreaterThan(8);
    for (const t of p.things) {
      for (const [a, b, r] of t.trees) expect(away(p, t.x + a, t.y + b) - r).toBeGreaterThan(half);
      if (t.home) expect(away(p, t.x, t.y)).toBeGreaterThan(half + t.home.r);
      expect(t.y > s.dark[0] - 40 * u && t.y < s.dark[1] + 40 * u).toBe(false);
    }
    expect([...p.things].sort((a, b) => a.y - b.y)).toEqual(p.things); // They come up from the top to the bottom.
    expect(p.papers.filter((q) => q.clue)).toHaveLength(1);
  });

  test('carries our car with the scroll, from the accident to the green light', () => {
    const view = s.small ? 844 : 680 * u, last = s.h - view, middle = view / 2; let was = carAt(p, 0, middle, last);
    expect(was).toBe(p.start); expect(carAt(p, -30, middle, last)).toBe(p.start); // Some computers scroll a little above the top.
    for (let y = 5; y <= last; y += 5) { const now = carAt(p, y, middle, last); expect(now).toBeGreaterThanOrEqual(was - 0.01); expect(now - was).toBeLessThan(40); was = now; }
    expect(carAt(p, last, middle, last)).toBeCloseTo(p.goal, 1); expect(carAt(p, last + 30, middle, last)).toBeCloseTo(p.goal, 1);
    s.stops.forEach((y, i) => expect(carAt(p, y - middle, middle, last)).toBeCloseTo(p.stops[i], 0)); // The agent is in the middle of the screen when the car is there.
  });
});

test('a place on the road is found by its length and by its height', () => {
  const p = plan(guess(1280, 1, false)), end = p.road[p.road.length - 1];
  for (const y of [700, 2330, 5000, 8000]) expect(at(p.road, lengthAt(p.road, y)).y).toBeCloseTo(y, 0);
  expect(at(p.road, -50).y).toBeCloseTo(p.road[0].y - 50, 0); expect(at(p.road, end.length + 50).x).toBeCloseTo(end.x - 50, 0); // Before the start and after the end it goes straight on.
  expect(piece(p.road, 100, 200)).toMatch(/^M1120\.0 100\.0L.*1120\.0 200\.0$/); expect(piece(p.road, 100, 200, 20)).toMatch(/^M1100\.0 100\.0/);
});
