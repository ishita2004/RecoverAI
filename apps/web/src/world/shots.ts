/** The film of the landing page: one camera position for every part, in the order of the page. Between two parts the camera moves smoothly. */
import { gateZ, roadTurn, STOPS } from './land';
import { mix, soft } from '../engine/space';

export interface Shot {
  /** Where the car is on the road. */ car: number;
  /** The camera, seen from the car: behind it, to the side and above the road. */ back: number; side: number; up: number;
  /** The point it looks at, also seen from the car. */ ahead: number; aside: number; aup: number;
  /** The middle of the picture, as a part of the screen, and the zoom. */ cx: number; cy: number; lens: number;
  /** Night is 0, sunrise is 1. */ day: number;
  /** How far one can see. */ far: number;
  /** How high the sun is and where, in radians. */ sun: number; sunAt: number;
  /** A darker side behind the text: -1 left, 1 right. */ shade: number;
  /** The size of the sun. */ coin: number;
}

export const STOP_AT = 7; // The car stops this far in front of a gate.
const SUN_AT = roadTurn(gateZ(STOPS - 1) - STOP_AT);
const gate = (i: number, day: number, more: Partial<Shot> = {}): Shot => ({
  car: gateZ(i) - STOP_AT, back: 12, side: i % 2 ? -1.1 : -0.3, up: 2.7, ahead: STOP_AT, aside: 0, aup: 2.7, cx: i % 2 ? 0.245 : 0.735, cy: 0.64, lens: 1, day, far: 430, sun: -0.17, sunAt: SUN_AT, shade: i % 2 ? 1 : -1, coin: 0.132, ...more,
});
const end = gateZ(STOPS - 1);

/** hero, problem, meet, the six agents, trust, missed money, end */
export const SHOTS: Shot[] = [
  { car: 6, back: 4, side: 15.5, up: 2.1, ahead: 1.4, aside: -4.3, aup: 2.1, cx: 0.815, cy: 0.785, lens: 1, day: 0.03, far: 420, sun: -0.2, sunAt: 0, shade: 0, coin: 0.132 },
  { car: 122, back: 12, side: -1, up: 2.9, ahead: 60, aside: 0, aup: 3.4, cx: 0.27, cy: 0.62, lens: 1, day: 0, far: 380, sun: -0.2, sunAt: 0, shade: 0.94, coin: 0.132 },
  { car: 200, back: 240, side: -30, up: 130, ahead: 250, aside: 0, aup: 0, cx: 0.71, cy: 0.5, lens: 1.75, day: 0.1, far: 1500, sun: -0.2, sunAt: 0, shade: -0.85, coin: 0.132 },
  gate(0, 0.1), gate(1, 0.19), gate(2, 0.28), gate(3, 0.39), gate(4, 0.52, { sun: -0.11 }), gate(5, 0.84, { sun: 0.135 }),
  { car: end + 95, back: 15, side: -1, up: 8, ahead: 90, aside: -1, aup: 9, cx: 0.5, cy: 0.66, lens: 1, day: 0.95, far: 520, sun: 0.12, sunAt: 0, shade: 0, coin: 0.132 },
  { car: end + 160, back: 16, side: -2, up: 5, ahead: 90, aside: -2, aup: 5, cx: 0.5, cy: 0.72, lens: 1, day: 1, far: 540, sun: 0.11, sunAt: 0, shade: 0, coin: 0.132 },
  { car: end + 250, back: 17, side: -2.35, up: 3.1, ahead: 90, aside: -2.35, aup: 3.1, cx: 0.5, cy: 0.755, lens: 1, day: 1, far: 560, sun: 0.132, sunAt: 0, shade: 0, coin: 0.108 },
];
/** The middle of the picture on a phone, where the text is under the picture. */
export const PHONE: [cx: number, cy: number][] = [[0.68, 0.86], [0.5, 0.3], [0.5, 0.2], ...Array.from({ length: STOPS }, () => [0.5, 0.33] as [number, number]), [0.5, 0.6], [0.5, 0.6], [0.5, 0.7]];
export const GATE_PART = 3;

/** The shot at any moment, also between two parts. `part` 3.5 is halfway from the first to the second agent. */
export function shotAt(part: number, phone = false): Shot {
  const n = Math.max(0, Math.min(SHOTS.length - 1, Math.floor(part))), m = Math.min(SHOTS.length - 1, n + 1), a = SHOTS[n], b = SHOTS[m], t = soft(0, 1, part - n);
  const s = Object.fromEntries((Object.keys(a) as (keyof Shot)[]).map((k) => [k, mix(a[k], b[k], t)])) as unknown as Shot;
  if (phone) { s.cx = mix(PHONE[n][0], PHONE[m][0], t); s.cy = mix(PHONE[n][1], PHONE[m][1], t); }
  return s;
}

/** Which part a scroll position belongs to. Around each place the picture stands still for a moment, so there is time to read. */
export function partAt(places: number[], scroll: number): number {
  const n = places.findIndex((p) => p > scroll);
  if (n < 0) return places.length - 1;
  if (n === 0) return 0;
  return n - 1 + soft(0.12, 0.88, (scroll - places[n - 1]) / (places[n] - places[n - 1] || 1));
}
