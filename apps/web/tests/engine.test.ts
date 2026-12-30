import { expect, test } from 'vitest';
import { lookAt, toScreen } from '../src/engine/space';
import { share } from '../src/engine/stage';

test('a camera sees the point it looks at in the middle, and nothing behind it', () => {
  const eye = lookAt([3, 5, -20], [10, 1, 40], { f: 900, cx: 640, cy: 340, w: 1280, h: 680 }), p = toScreen(eye, 10, 1, 40)!;
  expect(p.x).toBeCloseTo(640, 6); expect(p.y).toBeCloseTo(340, 6);
  expect(toScreen(eye, 3, 5, -30)).toBeNull();
});

test('the four painters share the picture so that each of them needs the same time', () => {
  /** The right half of this picture is four times as much work as the left half. */
  const cost = (a: number, b: number) => (Math.min(b, 640) - Math.min(a, 640)) * 0.01 + (Math.max(b, 640) - Math.max(a, 640)) * 0.04;
  let edges = [0, 320, 640, 960, 1280]; const costs = () => edges.slice(1).map((e, i) => cost(edges[i], e));
  expect(Math.max(...costs()) / Math.min(...costs())).toBeCloseTo(4);
  for (let n = 0; n < 30; n++) edges = share(edges, costs());
  expect(Math.max(...costs()) / Math.min(...costs())).toBeLessThan(1.05); expect([edges[0], edges[4]]).toEqual([0, 1280]);
});

test('the edges stay when nothing was measured, and no piece gets too narrow', () => {
  expect(share([0, 100, 200], [0, 0])).toEqual([0, 100, 200]);
  let edges = [0, 320, 640, 960, 1280]; for (let n = 0; n < 40; n++) edges = share(edges, [500, 1, 1, 1]);
  edges.slice(1).forEach((e, i) => expect(e - edges[i]).toBeGreaterThan(100));
});
