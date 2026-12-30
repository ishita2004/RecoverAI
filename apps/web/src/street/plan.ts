/** The street of the landing page: one road from the accident to the money, seen from above.
 *  Plain geometry, so it fits every screen and can be tested. All sizes are for a screen of 1280 px and grow with `u`. */
export interface Spot { x: number; y: number; angle: number; length: number }
const RAD = Math.PI / 180;

/** Builds a road piece by piece, with a point about every five pixels. */
export class Street {
  points: Spot[] = [];
  constructor(x: number, y: number, angle: number) { this.points.push({ x, y, angle, length: 0 }); }
  get end() { return this.points[this.points.length - 1]; }
  /** Goes to a place and arrives there in this direction (90 is down). `reach` says how long the curve keeps the old and the new direction. */
  to(x: number, y: number, angle = this.end.angle, reach = Math.hypot(x - this.end.x, y - this.end.y) / 3) {
    const a = this.end, n = Math.max(2, Math.ceil(Math.hypot(x - a.x, y - a.y) / 5));
    const ax = a.x + Math.cos(a.angle * RAD) * reach, ay = a.y + Math.sin(a.angle * RAD) * reach, bx = x - Math.cos(angle * RAD) * reach, by = y - Math.sin(angle * RAD) * reach;
    for (let i = 1; i <= n; i++) {
      const t = i / n, v = 1 - t, was = this.end, mix = (p: number, q: number, r: number, s: number) => v ** 3 * p + 3 * v * v * t * q + 3 * v * t * t * r + t ** 3 * s;
      const px = mix(a.x, ax, bx, x), py = mix(a.y, ay, by, y), dx = v * v * (ax - a.x) + 2 * v * t * (bx - ax) + t * t * (x - bx), dy = v * v * (ay - a.y) + 2 * v * t * (by - ay) + t * t * (y - by);
      const turn = Math.atan2(dy, dx) / RAD; // The road never goes up, so a small minus on the way to the left is still "left".
      this.points.push({ x: px, y: py, angle: turn < -90 ? turn + 360 : turn, length: was.length + Math.hypot(px - was.x, py - was.y) });
    }
    return this;
  }
}

const search = (road: Spot[], is: (p: Spot) => boolean) => { let a = 0, b = road.length - 1; while (a < b) { const m = (a + b) >> 1; if (is(road[m])) b = m; else a = m + 1; } return a; };
/** The place after this many pixels of road. Before the first and after the last point it goes straight on. */
export function at(road: Spot[], length: number): Spot {
  const last = road[road.length - 1], edge = length <= 0 ? road[0] : length >= last.length ? last : null;
  if (edge) { const more = length - edge.length; return { x: edge.x + Math.cos(edge.angle * RAD) * more, y: edge.y + Math.sin(edge.angle * RAD) * more, angle: edge.angle, length }; }
  const n = search(road, (p) => p.length >= length), a = road[n - 1], b = road[n], k = (length - a.length) / (b.length - a.length || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: a.angle + (b.angle - a.angle) * k, length };
}
/** How many pixels of road it takes to come to this height. */
export function lengthAt(road: Spot[], y: number) {
  const n = search(road, (p) => p.y >= y); if (n < 1) return road[0].length;
  const a = road[n - 1], b = road[n]; return b.y <= y ? b.length : a.length + ((b.length - a.length) * (y - a.y)) / (b.y - a.y || 1);
}
export const line = (points: { x: number; y: number }[]) => (points.length ? `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}` : '');
/** A part of the road as a line, also a line beside its middle. */
export const piece = (road: Spot[], from: number, to: number, side = 0) => line([at(road, from), ...road.filter((p) => p.length > from && p.length < to), at(road, to)].map((p) => ({ x: p.x - Math.sin(p.angle * RAD) * side, y: p.y + Math.cos(p.angle * RAD) * side })));

/** Where the parts of the page are, in pixels from the top of the landing page. */
export interface Size { w: number; u: number; small: boolean; hero: number; problem: [number, number]; stops: number[]; dark: [number, number]; end: [number, number]; h: number }
/** A house, or a small group of trees: across, down, size and colour of each tree. */
export interface Thing { x: number; y: number; home?: { r: number; tone: number }; trees: [number, number, number, number][]; panel?: 'hero' | 'end' }
export interface Plan {
  road: Spot[]; wide: number; start: number; stops: number[]; goal: number; tunnel: [number, number]; far: number; leave: number;
  trail: [number, number][]; signals: Spot[]; things: Thing[]; papers: { x: number; y: number; turn: number; clue: boolean }[];
}

/** The page on a normal screen, for the first moment and for tests without a layout. */
export const guess = (w: number, u: number, small: boolean): Size => {
  const y = (n: number) => n * u; return { w, u, small, hero: y(602), problem: [y(612), y(1272)], stops: [0, 1, 2, 3, 4, 5].map((i) => y(2330 + i * 860)), dark: [y(7100), y(7690)], end: [y(8440), y(9000)], h: y(9010) };
};

const DESIGN = 1280, LEFT = 78, LANE = 286, SHORE = 150; // The bends left and right, the road beside the problem, and the road in front of the right edge.
/** Small groups of trees. The colours are 0 to 2 for mint, 3 for the accent. */
const GROUPS: [number, number, number, number][][] = [
  [[0, 0, 27, 1], [33, 20, 18, 0], [-23, 26, 13, 2], [27, -24, 11, 0]], [[0, 0, 21, 0], [24, 26, 14, 3], [-12, 32, 11, 2]], [[0, 0, 25, 2], [28, -13, 15, 3], [30, 27, 12, 0]],
  [[0, 0, 30, 1], [-34, 10, 17, 0], [21, 33, 16, 2], [41, 6, 10, 3]], [[0, 0, 17, 0], [19, 17, 11, 2]], [[0, 0, 14, 2]], [[0, 0, 18, 1], [-20, 15, 12, 3]]];
/** What stands in the outer corner of a bend: across, down from the agent, and which group. HOUSE is a house. */
const HOUSE = -1;
const CORNER = [[46, -254, 0], [118, -340, 5], [40, -352, 4], [66, -412, HOUSE], [142, -386, 6], [232, -416, 1], [46, -462, 2], [132, -458, 4], [186, -500, 0], [316, -462, 4], [276, -512, 2]];
const BELOW = [[44, 246, 1], [104, 304, 4], [46, 330, 5], [66, 386, 3], [170, 372, 6], [262, 430, 0], [148, 440, HOUSE], [52, 456, 4], [214, 492, 2], [342, 474, 5], [96, 488, 1], [330, 504, 4]];
/** The houses before the first agent: from the middle of the road, down from the problem, and which group. */
const VILLAGE = [[-206, 26, 4], [-124, 62, 0], [-216, 122, HOUSE], [-116, 186, 5], [-190, 226, 1], [-112, 292, HOUSE], [-218, 322, 6], [-156, 392, 4], [-226, 440, 2], [108, 44, 2], [180, 88, HOUSE], [104, 160, 4], [184, 200, 0], [112, 272, HOUSE], [182, 328, 5], [112, 376, 6], [184, 428, 3], [124, 484, 4]];
/** Beside the straight road on the right: from the middle of the road, down from the top of the panel, and which group. */
const AVENUE = [[104, 42, 1], [98, 132, 4], [106, 206, HOUSE], [92, 288, 5], [104, 348, 2], [96, 440, 4], [110, 512, 1], [100, 600, 0], [-116, 62, 2], [-104, 156, 5], [-124, 226, 0], [-92, 322, 4]];
/** The corner of the first panel, below the text: from the left edge, up from the road. */
const YARD = [[62, 26, HOUSE], [150, 6, 4], [44, 104, 6], [132, 92, 5]];
const PAPERS = [[-150, 70, -14], [-92, 134, 9], [-198, 178, 22], [-124, 238, -6], [-206, 312, -18], [-94, 366, 14], [-166, 432, 5], [-98, 510, -16], [108, 56, 12], [180, 116, -10], [100, 192, -20], [190, 260, 16], [116, 332, 6], [178, 408, -12], [102, 470, 18], [176, 540, 8]];

export function plan(s: Size): Plan {
  const { w, u, small } = s, x0 = (w - DESIGN * u) / 2, wide = (small ? 40 : 88) * u, half = wide / 2 + 12 * u, far = w - 10 - SHORE * u, lane = small ? 34 * u : x0 + LANE * u, r = (small ? 60 : 118) * u, bend = r * 0.5523;
  const low = s.hero - (small ? 74 : 98) * u, street = small ? new Street(w + 180, low, 180) : new Street(far, 0, 90).to(far, low - r).to(far - r, low, 180, bend);
  street.to(lane + r, low); const run = street.end.length, start = run - (small ? 92 : 104) * u;
  street.to(lane, low + r, 90, bend);
  const bends = s.stops.map((_, i) => (small ? lane + (i % 2 ? 4 : -6) * u : i % 2 ? x0 + (DESIGN - LEFT) * u : x0 + LEFT * u)), first = small ? 200 : 500;
  street.to(lane, Math.max(low + r + 1, s.stops[0] - first * u));
  s.stops.forEach((y, i) => street.to(bends[i], y, 90, (y - street.end.y) / 2));
  const inside = s.dark[0] + 20 * u; street.to(small ? lane : far, inside, 90, (inside - street.end.y) / 2);
  const out = s.end[1] - (small ? 74 : 98) * u;
  if (small) street.to(lane, out - r).to(lane + r, out, 0, bend).to(w + 20, out); else street.to(far, out - r).to(far - r, out, 180, bend).to(-20, out);
  const road = street.points, stops = s.stops.map((y) => lengthAt(road, y)), all = road[road.length - 1].length, goal = small ? all - (w * 0.4 + 20) : all - (x0 + 640 * u + 20);
  const trail: [number, number][] = []; for (let a = start; a < goal; a += 700 * u) trail.push([a, Math.min(goal, a + 700 * u)]);

  const things: Thing[] = [];
  /** True when a round thing of this size does not touch the road. */
  const free = (x: number, y: number, r: number) => {
    for (let near = road[search(road, (p) => p.y >= y - 260 * u)].length; near <= all; near += 12) { const p = at(road, near); if (p.y > y + 260 * u) break; if (Math.hypot(p.x - x, p.y - y) < half + r + 5 * u) return false; }
    return true;
  };
  /** Plants a group. Trees that would stand on the road stay away. `warm` makes the accent yellow and then orange. */
  const put = (x: number, y: number, kind: number, warm: number, mirror = 1, panel?: Thing['panel']) => {
    if (!panel && y > s.dark[0] - 104 * u && y < s.dark[1] + 46 * u) return; // Nothing grows on the edge of the tunnel.
    if (kind === HOUSE) { if (free(x, y, 38 * u)) things.push({ x, y, home: { r: 27 * u, tone: things.length % 10 }, trees: [], panel }); return; }
    const trees = GROUPS[kind].map(([a, b, r, tone], i): [number, number, number, number] => [a * u * mirror, b * u, r * u, tone === 3 || (tone === 2 && (i + warm) % 4 === 3) ? 3 + Math.min(1, Math.floor(warm / 3)) : tone]).filter(([a, b, r]) => free(x + a, y + b, r));
    if (trees.length) things.push({ x, y, trees, panel });
  };
  if (!small) {
    s.stops.forEach((y, i) => [...CORNER, ...BELOW].forEach(([x, down, kind]) => put(x0 + (i % 2 ? DESIGN - x : x) * u, y + down * u, kind, i, i % 2 ? -1 : 1)));
    VILLAGE.forEach(([x, down, kind]) => put(lane + x * u, s.problem[1] + down * u, kind, 0));
    AVENUE.forEach(([x, down, kind]) => { [[0, low, s.hero, 2], [s.end[0], out, s.end[1], 5]].forEach(([top, way, edge, warm], i) => { const y = top + down * u; if (y < edge - 20 * u && (x > 0 || y + 50 * u < way - half)) put(far + x * u, y, kind, warm, 1, i ? 'end' : 'hero'); }); });
    YARD.forEach(([x, down, kind]) => put(10 + x * u, low + down * u, kind, 2, 1, 'hero'));
    for (let y = s.dark[1] + 60 * u, i = 0; y < s.end[0] - 60 * u; y += 92 * u, i++) put(far + (i % 2 ? 114 : 98) * u, y, [1, 4, 0, 5, 2][i % 5], 5);
  }
  const papers = small ? [] : PAPERS.map(([x, down, turn], i) => ({ x: lane + x * u, y: s.problem[0] + down * u, turn, clue: i === 11 }));
  return { road, wide, start, stops, goal, tunnel: [lengthAt(road, s.dark[0]), lengthAt(road, s.dark[1])], far, leave: s.hero + 60 * u, trail, signals: stops.map((n, i) => at(road, n + (i === 5 ? 176 : 128) * u)), things: things.sort((a, b) => a.y - b.y), papers };
}

/** From one place to the next with a speed at both ends, so the car never jumps. */
const ease = (t: number, a: number, b: number, from: number, to: number) => (2 * t ** 3 - 3 * t * t + 1) * a + (t ** 3 - 2 * t * t + t) * from + (3 * t * t - 2 * t ** 3) * b + (t ** 3 - t * t) * to;
/** Where our car is for a scroll position. It stays in the middle of the screen. At the start it leaves the accident, and at the end it drives home.
 *  `middle` is the middle of the free screen, `last` the last scroll position. */
export function carAt(p: Plan, scroll: number, middle: number, last: number) {
  const go = Math.max(1, p.leave - middle), home = Math.max(go, last - (last - go) * 0.06), by = (s: number) => lengthAt(p.road, s + middle);
  if (scroll <= 0) return p.start;
  if (scroll < go) return ease(scroll / go, p.start, by(go), go * 0.4, go);
  if (scroll < home || last <= home) return Math.min(p.goal, by(scroll));
  const t = Math.min(1, (scroll - home) / (last - home)); return ease(t, Math.min(p.goal, by(home)), p.goal, last - home, (last - home) * 0.8);
}
