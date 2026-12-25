import type { ReplayKind, ReplayScene, Shape } from './api/types';

/** Where each vehicle is at each moment, on a drawing of 800 x 420. Traffic drives on the left, as in India.
 *  A key is [time 0 to 100, x, y, angle]. Angle 0 looks to the right, 90 looks down. The hit is always at 70. */
export type Key = [t: number, x: number, y: number, angle: number];
export type Ground = 'road' | 'lanes' | 'side_top' | 'side_bottom' | 'yard' | 'hill' | 'narrow' | 'round';
export interface Plan { ground: Ground; ours: Key[]; theirs: Key[]; hit: [x: number, y: number]; middle: number }
export const HIT = 70;

/** Length and width of each vehicle on the drawing. */
export const SIZE: Record<Shape, [number, number]> = { car: [92, 46], cab: [92, 46], van: [116, 50], minibus: [130, 52], bus: [184, 56], truck: [176, 56], forklift: [70, 44] };

const LEFT = 175, RIGHT = 245; // The two lanes of the road.

/** `doer` is the vehicle that did what the papers describe, `other` the one it hit. */
export function plan(kind: ReplayKind, scene: ReplayScene, shapes: Record<'ours' | 'theirs', Shape>): Plan {
  const otherName = scene.doer === 'theirs' ? 'ours' : 'theirs';
  const [dl, dw] = SIZE[shapes[scene.doer]].map((n) => n / 2), [ol, ow] = SIZE[shapes[otherName]].map((n) => n / 2);
  const still = scene.still === otherName, top = scene.side === 'left', s = top ? -1 : 1;
  const make = (ground: Ground, doer: Key[], other: Key[], hit: [number, number], middle = 430): Plan =>
    ({ ground, hit, middle, ...(scene.doer === 'theirs' ? { theirs: doer, ours: other } : { ours: doer, theirs: other }) });

  switch (kind) {
    case 'rear_end': {
      const x = 560, d = x - ol - dl;
      return make('lanes', [[0, -dl - 20, LEFT, 0], [HIT, d, LEFT, 0], [84, d + 34, LEFT, 0], [100, d + 34, LEFT, 0]],
        [[0, still ? x : 260, LEFT, 0], [HIT, x, LEFT, 0], [84, x + 42, LEFT, 0], [100, x + 42, LEFT, 0]], [x - ol, LEFT], 690);
    }
    case 'side_road': case 'reversing': {
      const parked = kind === 'reversing' && still, y = parked ? 210 : LEFT, middle = top ? 420 : 490;
      const x = parked ? 440 : middle - s * 40, back = kind === 'reversing' ? 180 : 0, look = (top ? 90 : 270) + back;
      const away = top ? -dl - 10 : 430 + dl, touch = y + s * (ow + dl), moved = still ? 440 : 520;
      return make(parked ? 'yard' : top ? 'side_top' : 'side_bottom', [[0, x, away, look], [HIT, x, touch, look], [84, x + (parked ? 0 : 14), touch - s * 12, look], [100, x + (parked ? 0 : 14), touch - s * 12, look]],
        [[0, still ? 440 : -60, y, 0], [HIT, 440, y, 0], [84, moved, y - s * 14, -s * 7], [100, moved, y - s * 14, -s * 7]], [x, y + s * ow], middle);
    }
    case 'roll_back': {
      const x = 280;
      return make('hill', [[0, 690, LEFT, 0], [28, 690, LEFT, 0], [HIT, x + ol + dl, LEFT, 0], [100, x + ol + dl - 12, LEFT, 0]], [[0, x, LEFT, 0], [HIT, x, LEFT, 0], [84, x - 14, LEFT, 0], [100, x - 14, LEFT, 0]], [x + ol, LEFT]);
    }
    case 'scrape': {
      const y = 210, near = y + s * (ow + dw - 1), far = near + s * 62;
      return make('yard', [[0, -dl - 20, far, 0], [40, 210, far, 0], [58, 330, near + s * 26, -s * 13], [HIT, 415, near + s * 7, -s * 5], [84, 520, near, 0], [100, 640, near + s * 14, s * 5]],
        [[0, 430, y, 0], [HIT, 430, y, 0], [84, 434, y - s * 5, 0], [100, 434, y - s * 5, 0]], [430, y + s * ow]);
    }
    case 'narrow': {
      const down = LEFT + ow + dw + 14, oursStill = scene.still === 'ours';
      return make('narrow', oursStill ? [[0, 820 + dl, down, 180], [58, 520, down, 180], [HIT, 440, down - 13, 184], [84, 330, down - 11, 180], [100, 210, down, 180]] : [[0, 440, down - 12, 180], [100, 440, down - 12, 180]],
        oursStill ? [[0, 400, LEFT, 0], [100, 400, LEFT, 0]] : [[0, -60, LEFT, 0], [58, 320, LEFT, 0], [HIT, 400, LEFT + 1, 3], [84, 510, LEFT, 0], [100, 640, LEFT, 0]], [420, LEFT + ow]);
    }
    case 'front': {
      const x = 330, d = x + ol + dl;
      return make('road', [[0, 820 + dl, RIGHT, 180], [46, d + 90, RIGHT, 180], [HIT, d - 3, LEFT + 18, 200], [100, d - 7, LEFT + 17, 200]], [[0, x, LEFT, 0], [HIT, x, LEFT, 0], [84, x - 14, LEFT, 0], [100, x - 14, LEFT, 0]], [x + ol, LEFT]);
    }
    case 'lane_change': {
      if (scene.doer === 'ours') { // The one behind brakes too late.
        const x = 470;
        return make('lanes', [[0, 90, RIGHT, 0], [40, 300, RIGHT, 0], [58, 410, 200, -14], [HIT, x, LEFT, -3], [100, 610, LEFT, 0]], [[0, -40, LEFT, 0], [40, 200, LEFT, 0], [HIT, x - dl - ol + 2, LEFT, 0], [84, x - dl - ol + 50, LEFT, 0], [100, x - dl - ol + 50, LEFT, 0]], [x - dl, LEFT], 0);
      }
      const wall = 140 + ow + 1; // The other one is pushed against the railing.
      return make('lanes', [[0, 60, RIGHT + 6, 0], [40, 260, RIGHT + 6, 0], [HIT, 420, LEFT + ow + dw + 1, -9], [84, 500, wall + ow + dw, 0], [100, 560, wall + ow + dw, 0]], [[0, 70, LEFT, 0], [HIT, 440, LEFT, 0], [84, 520, wall, -3], [100, 570, wall, 0]], [440, LEFT + ow], 0);
    }
    case 'roundabout': {
      const [cx, cy, r] = [430, 210, 94], x = cx - r;
      const round: Key[] = scene.together ? [[0, cx - 36, 500, 270], [42, cx - 36, 352, 270], [57, cx - 62, 284, 232], [HIT, x, cy + 6, 270]]
        : [0, 10, 20, 30, 40, 50, 60, HIT].map((t) => { const a = 40 + (t / HIT) * 137; return [t, cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180), a + 90]; });
      return make('round', [[0, -dl - 30, 176, 0], [50, 150, 176, 0], [HIT, x - ow - dl, cy - 4, 8], [84, x - ow - dl + 12, cy, 8], [100, x - ow - dl + 12, cy, 8]], [...round, [84, x + 20, cy - 22, 288], [100, x + 20, cy - 22, 288]], [x - ow, cy], cx);
    }
    case 'u_turn': {
      const x = 500;
      return make('road', [[0, 820 + dl, RIGHT, 180], [38, x + 80, RIGHT, 180], [55, x + 18, 236, 222], [HIT, x, 212, 270], [100, x + 8, 206, 276]], [[0, -60, LEFT, 0], [HIT, x - dw - ol + 1, LEFT, 0], [84, x - dw - ol - 6, LEFT + 2, 3], [100, x - dw - ol - 6, LEFT + 2, 3]], [x - dw, LEFT]);
    }
    case 'falling_load': {
      const gap = ol + dl + 120;
      return make('road', [[0, gap - 30, LEFT, 0], [HIT, gap + 270, LEFT, 0], [100, gap + 400, LEFT, 0]], [[0, -30, LEFT, 0], [HIT, 270, LEFT, 0], [84, 310, LEFT, 4], [100, 316, LEFT, 4]], [270 + ol - 14, LEFT]);
    }
  }
}

/** The place of a vehicle at time t: a straight move from one key to the next. */
export function at(keys: Key[], t: number): [x: number, y: number, angle: number] {
  const n = keys.findIndex((k) => k[0] >= t);
  const b = keys[n < 0 ? keys.length - 1 : n], a = n > 0 ? keys[n - 1] : b;
  const part = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  const go = (i: 1 | 2 | 3) => a[i] + (b[i] - a[i]) * Math.min(1, part);
  return [go(1), go(2), go(3)];
}
