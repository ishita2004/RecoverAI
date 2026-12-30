/** The film of the landing page: one camera position for every part, in the order of the page. Between two parts the camera moves smoothly. */
import { clamp, mix, soft, type P3 } from '../engine/space';
import { gateZ, roadTurn, roadX, roadY, STOPS, TUNNEL } from './land';

export interface Shot {
  /** Where the car is on the road. */ car: number;
  /** The camera, seen from the car: behind it, to the side and above the road. */ back: number; side: number; up: number;
  /** The point it looks at, also seen from the car. */ ahead: number; aside: number; aup: number;
  /** Or a fixed place, high above the land: where it is and where it looks. */ fixed?: { at: P3; to: P3 };
  /** The middle of the picture, as a part of the screen, and the zoom. */ cx: number; cy: number; lens: number;
  /** Fresh morning is 0, golden light is 1. */ hour: number;
  /** How far one can see. */ far: number;
  /** How high the sun is and where, in radians. Below 0 it is not up yet. */ sun: number; sunAt: number; /** The size of the sun. */ coin: number;
  /** Bright mist behind the text: -1 left, 1 right. */ veil: number;
}

export const STOP_AT = 7, GATE_PART = 3, TRUST = GATE_PART + STOPS, MISSED = TRUST + 1, END = TRUST + 2;
const SUN_AT = roadTurn(gateZ(STOPS - 1) - STOP_AT) + 0.065, end = { car: 1700, sun: 0.112 };
const gate = (i: number, hour: number, more: Partial<Shot> = {}): Shot => ({
  car: gateZ(i) - STOP_AT, back: 12, side: i % 2 ? -1.1 : -0.3, up: 3, ahead: STOP_AT, aside: 0, aup: 3, cx: i % 2 ? 0.255 : 0.74, cy: 0.585, lens: 0.92, hour, far: 640, sun: -0.17, sunAt: SUN_AT, coin: 0.135, veil: i % 2 ? 1 : -1, ...more,
});

/** hero, problem, meet, the six agents, trust, missed money, end */
export const SHOTS: Shot[] = [
  { car: 6, back: 4, side: 15.5, up: 2.3, ahead: 1.4, aside: -4.3, aup: 2.3, cx: 0.815, cy: 0.775, lens: 1, hour: 0.3, far: 700, sun: -0.2, sunAt: 0, coin: 0.135, veil: 0 },
  { car: 122, back: 12, side: -1, up: 3.1, ahead: 60, aside: 0, aup: 3.4, cx: 0.27, cy: 0.62, lens: 1, hour: 0.08, far: 560, sun: -0.2, sunAt: 0, coin: 0.135, veil: 0.96 },
  { car: 200, back: 240, side: -30, up: 130, ahead: 250, aside: 0, aup: 0, fixed: { at: [-34, 118, -30], to: [4, 0, 440] }, cx: 0.71, cy: 0.52, lens: 1.6, hour: 0.3, far: 1500, sun: -0.2, sunAt: 0, coin: 0.135, veil: -0.95 },
  gate(0, 0.1), gate(1, 0.2), gate(2, 0.32), gate(3, 0.52), gate(4, 0.7, { sun: -0.1 }), gate(5, 0.95, { sun: 0.19, coin: 0.118 }),
  { car: TUNNEL.from + 50, back: 13, side: 0.6, up: 3.1, ahead: 60, aside: 0.6, aup: 3.3, cx: 0.8, cy: 0.56, lens: 1, hour: 0.95, far: 560, sun: 0.1, sunAt: 0, coin: 0.135, veil: 0 },
  { car: 1476, back: 60, side: -14, up: 40, ahead: 60, aside: -50, aup: 0, fixed: { at: [-154, 42, 1438], to: [-194, 0, 1550] }, cx: 0.31, cy: 0.63, lens: 1.02, hour: 0.8, far: 760, sun: -0.05, sunAt: 0, coin: 0.135, veil: 1 },
  { car: end.car, back: 17, side: -2.35, up: 3.3, ahead: 90, aside: -2.35, aup: 3.3, cx: 0.5, cy: 0.755, lens: 1, hour: 1, far: 620, sun: end.sun, sunAt: 0, coin: 0.112, veil: 0 },
];
/** The middle of the picture on a phone, where the text is under the picture. */
export const PHONE: [cx: number, cy: number][] = [[0.68, 0.86], [0.5, 0.3], [0.5, 0.2], ...Array.from({ length: STOPS }, () => [0.5, 0.3] as [number, number]), [0.5, 0.2], [0.42, 0.24], [0.5, 0.7]];

/** Where the camera of a shot is when the car is at `car`, and in which direction it looks. */
function pose(s: Shot, car: number): { at: P3; way: P3 } {
  let at: P3, to: P3;
  if (s.fixed) ({ at, to } = s.fixed); else {
    const turn = roadTurn(car), sin = Math.sin(turn), cos = Math.cos(turn), z = car - s.back * cos - s.side * sin;
    at = [roadX(car) - s.back * sin + s.side * cos, roadY(z) + s.up, z]; to = [roadX(car) + s.ahead * sin + s.aside * cos, roadY(car) + s.aup, car + s.ahead * cos - s.aside * sin];
  }
  const way: P3 = [to[0] - at[0], to[1] - at[1], to[2] - at[2]], long = Math.hypot(...way); return { at, way: way.map((v) => v / long) as P3 };
}
const blend = (a: P3, b: P3, t: number) => a.map((v, i) => mix(v, b[i], t)) as P3;

export type View = Omit<Shot, 'fixed' | 'back' | 'side' | 'up' | 'ahead' | 'aside' | 'aup'> & { at: P3; way: P3 };
/** The view at any moment, also between two parts. `part` 3.5 is halfway from the first to the second agent. */
export function viewAt(part: number, phone = false): View {
  const n = clamp(Math.floor(part), 0, SHOTS.length - 1), m = Math.min(SHOTS.length - 1, n + 1), a = SHOTS[n], b = SHOTS[m], t = soft(0, 1, part - n), car = mix(a.car, b.car, t), p = pose(a, car), q = pose(b, car), at = blend(p.at, q.at, t), way = blend(p.way, q.way, t), num = (k: 'cx' | 'cy' | 'lens' | 'hour' | 'far' | 'sun' | 'sunAt' | 'coin' | 'veil') => mix(a[k], b[k], t);
  if (at[2] > TUNNEL.from - 30) { // Inside the hill the camera stays under the roof. After it, it may rise.
    const out = Math.max(0, at[2] - TUNNEL.to); at[1] = Math.min(at[1], 4.6 + out * 0.8); at[0] = clamp(at[0], -3.4 - out * 1.7, 3.4 + out * 0.5);
  }
  const v = { car, at, way, cx: num('cx'), cy: num('cy'), lens: num('lens'), hour: num('hour'), far: num('far'), sun: num('sun'), sunAt: num('sunAt'), coin: num('coin'), veil: num('veil') };
  if (phone) { v.cx = mix(PHONE[n][0], PHONE[m][0], t); v.cy = mix(PHONE[n][1], PHONE[m][1], t); }
  return v;
}

/** Which part a scroll position belongs to. Around each place the picture stands still for a moment, so there is time to read. */
export function partAt(places: number[], scroll: number): number {
  const n = places.findIndex((p) => p > scroll);
  if (n < 0) return places.length - 1;
  if (n === 0) return 0;
  return n - 1 + soft(0.12, 0.88, (scroll - places[n - 1]) / (places[n] - places[n - 1] || 1));
}
