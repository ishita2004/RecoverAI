/** The land of the landing page: a winding road through a bright valley with fields, villages, a lake and hills. Always the same, so it can be tested. */
import { clamp, hex, mix, mixRgb, soft, type Rgb } from '../engine/space';

export const FIRST = 320, GAP = 130, STOPS = 6, ROAD = 4.7;
/** Where the ring of an agent stands on the road. */
export const gateZ = (i: number) => FIRST + i * GAP;
/** After the last agent the road goes through a hill. */
export const TUNNEL = { from: 1180, to: 1340 };
/** The old claims: a car park far on the left of the road, with 25 cars beside each other in 20 rows. It is so far away that the road is not in the picture behind the text. */
export const LOT = { x: -238, z: 1500, wide: 25, deep: 20, w: 2.95, d: 5.6 };
export const LAKE = { x: 84, z: 664, rx: 62, rz: 66, y: -0.7 };

/** The middle of the road. It is straight at the accident, winds from ring to ring, and ends straight towards the sun. */
export const roadX = (z: number) => 26 * soft(90, 250, z) * (1 - soft(975, 1130, z)) * Math.cos((Math.PI * (z - FIRST)) / GAP);
export const roadY = (z: number) => soft(50, 170, z) * (1 - soft(1010, 1150, z)) * 1.7 * Math.sin(z / 84);
/** How far the road turns to the right here, in radians. Straight ahead is 0. */
export const roadTurn = (z: number) => Math.atan(roadX(z + 0.5) - roadX(z - 0.5));
export const inHill = (z: number) => z >= TUNNEL.from && z <= TUNNEL.to;

const cell = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
/** Soft hills from random heights. */
function bumps(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = soft(0, 1, x - i), v = soft(0, 1, y - j);
  return mix(mix(cell(i, j), cell(i + 1, j), u), mix(cell(i, j + 1), cell(i + 1, j + 1), u), v);
}
/** 0 in the middle of the lake and 1 at its shore. */
export function lakeAt(x: number, z: number) {
  const a = Math.atan2(z - LAKE.z, x - LAKE.x);
  return Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) / (1 + 0.1 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 5));
}
/** How far a place is from the car park, in metres. */
const fromLot = (x: number, z: number) => Math.hypot(Math.max(0, LOT.x - x, x - LOT.x - LOT.wide * LOT.w), Math.max(0, LOT.z - z, z - LOT.z - LOT.deep * LOT.d));

export function groundY(x: number, z: number) {
  const far = Math.abs(x - roadX(z));
  let y = roadY(z) + soft(8, 34, far) * (bumps(x / 27, z / 27) * 3.6 - 1) + soft(34, 190, far) * (1 + 40 * bumps(x / 92 + 9, z / 100) ** 1.35) + soft(170, 400, far) * 34;
  if (inHill(z)) y = mix(Math.max(y, 9.8 + 13 * Math.sqrt(Math.sin((Math.PI * (z - TUNNEL.from)) / (TUNNEL.to - TUNNEL.from)))), y, soft(60, 230, far));
  y = mix(LAKE.y - 0.8, y, soft(1.03, 1.55, lakeAt(x, z)));
  // Around the car park it is flat, also between the points of the rows.
  const dx = Math.max(0, LOT.x - 105 - x, x - LOT.x - LOT.wide * LOT.w - 46), dz = Math.max(0, LOT.z - 14 - z, z - LOT.z - LOT.deep * LOT.d - 14); return mix(-0.12, y, soft(0, 48, Math.hypot(dx, dz)));
}

/** The land is cut into rows across the road. Close to the road the pieces are smaller. */
const OFF = [-820, -540, -330, -210, -136, -88, -58, -38, -24, -14, -7, 7, 14, 24, 38, 58, 88, 136, 210, 330, 540, 820];
export const COLUMNS = OFF.length, ROW = 10, START = -260, ROWS = 253;
export const rowOf = (z: number) => Math.floor((z - START) / ROW);
export interface Row { z: number; /** The points from left to right. */ p: Float64Array; /** The colour of each piece between this row and the next one. */ tone: Float32Array }

/** The fields. Each part of the road has its own colours, so the drive goes from mint over yellow to orange, like the panels of the website. */
const FIELDS: Rgb[][] = [
  ['#c3ead9', '#aedfcb', '#9ed6c0', '#d6f2e5', '#bbe6cd', '#d9ecb9'],
  ['#b7e4c4', '#a2d8b8', '#cbebc3', '#93cfb1', '#dcf1d0', '#c2e5b4'],
  ['#cfe8b2', '#b7deb4', '#a3d5b6', '#e3f0c4', '#c5e3a6', '#f1e7a8'],
  ['#f6e3a0', '#ecdf9c', '#cfe3aa', '#f9ebbd', '#f3d885', '#b9dcae'],
  ['#f9d5a0', '#f6e3a6', '#dbe3ab', '#fbe0bb', '#f6c88c', '#bfdcae'],
  ['#fcc49a', '#f9da98', '#ecdfa2', '#fdd6b4', '#f9b584', '#cfdda6'],
  ['#c4e4bf', '#dde8ad', '#f7e4a2', '#b0dcbf', '#fbd7a4', '#cdeacb'],
].map((list) => list.map(hex));
/** Which pieces beside each other are one field, and how many rows it is long. Block 6 is the grass beside the road. */
export const BLOCK = [0, 0, 1, 2, 3, 4, 5, 5, 6, 6, 6, 6, 6, 7, 7, 8, 9, 10, 11, 12, 12], LONG = [9, 8, 7, 6, 5, 6, 1, 6, 5, 6, 7, 8, 9];
const SHADE = hex('#5aa892'), WHITE: Rgb = [255, 255, 255], L = [-0.5, 0.74, -0.45];
function fieldAt(j: number, k: number): Rgb {
  const z = START + k * ROW, block = BLOCK[j], n = block === 6 ? 0 : Math.floor((k + cell(block, 77) * 9) / LONG[block]), at = (z - FIRST + 74) / GAP + (cell(n, block + 40) - 0.5) * (block === 6 ? 0 : 0.9);
  const part = z > TUNNEL.to - 30 ? 6 : Math.max(0, Math.min(5, Math.floor(at)));
  return FIELDS[part][block === 6 ? 0 : Math.floor(cell(n * 3 + 1, block * 7 + 5) * 6)];
}
/** The colour of one piece of land: its field, a little darker where the hill turns away from the light. */
export function toneOf(a: ArrayLike<number>, b: ArrayLike<number>, j: number, field: Rgb): Rgb {
  const i = j * 3, ax = a[i + 3] - b[i], ay = a[i + 4] - b[i + 1], az = a[i + 5] - b[i + 2], bx = a[i] - b[i + 3], by = a[i + 1] - b[i + 4], bz = a[i + 2] - b[i + 5];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const size = Math.hypot(nx, ny, nz) || 1; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
  const light = (nx * L[0] + ny * L[1] + nz * L[2]) / size - L[1];
  return light < 0 ? mixRgb(field, SHADE, Math.min(0.62, -light * 0.95)) : mixRgb(field, WHITE, Math.min(0.5, light * 1.1));
}
export const rows: Row[] = Array.from({ length: ROWS }, (_, k) => {
  const z = START + k * ROW, p = new Float64Array(COLUMNS * 3);
  OFF.forEach((off, j) => {
    const wide = Math.abs(off) > 30 && !inHill(z) ? (cell(j, k >> 1) - 0.5) * Math.abs(off) * 0.13 : 0, x = roadX(z) + off + wide;
    p[j * 3] = x; p[j * 3 + 1] = Math.abs(off) < 8 && !inHill(z) ? roadY(z) - 0.07 : groundY(x, z); p[j * 3 + 2] = z;
  });
  return { z, p, tone: new Float32Array((COLUMNS - 1) * 3) };
});
rows.forEach((row, k) => { const next = rows[Math.min(ROWS - 1, k + 1)], back = next === row ? rows[k - 1] : row; for (let j = 0; j < COLUMNS - 1; j++) row.tone.set(toneOf(next.p, back.p, j, fieldAt(j, k)), j * 3); });

export type Kind = 'tree' | 'house' | 'hay' | 'mill';
export interface Prop { kind: Kind; x: number; y: number; z: number; /** Its height, or its width for a house. */ size: number; /** Which shape and colour. */ look: number; turn: number }
/** What stands in each row, the things far from the road first. */
export const props: Prop[][] = Array.from({ length: ROWS }, () => []);
/** Some places must stay free: the road, the lake, the car park, the way into the tunnel, and the view to the accident. */
function free(x: number, z: number, room: number) {
  const off = x - roadX(z), far = Math.abs(off);
  if (z < START + 12 || z > START + (ROWS - 2) * ROW || lakeAt(x, z) < 1.1 || fromLot(x, z) < 5 + room) return false;
  if (z > TUNNEL.from - 34 && z < TUNNEL.from + 12 && far < 26 || z > 1350 && z < 1496 && off < 8 && off > -280 || z > 1490 && z < 1660 && off < -24 && off > -158) return false;
  if (z > -70 && z < 70 && (off > 0 ? off < 60 : far < 17)) return false;
  return far > 8.6 + room;
}
const put = (kind: Kind, x: number, z: number, size: number, look: number, turn = 0, room = 2.4) => { if (free(x, z, room)) props[rowOf(z)].push({ kind, x, y: groundY(x, z) - 0.12, z, size, look, turn }); };

/** A tree. The first agents have mint trees with a little yellow, the last ones more yellow and orange. */
export const SHAPES = 6;
const tree = (n: number, x: number, z: number, size: number, tall = false) => {
  const late = clamp((z - 300) / 720), dice = cell(n, 61), colour = dice < 0.36 - 0.12 * late ? 0 : dice < 0.62 - 0.2 * late ? 1 : dice < 0.86 - 0.3 * late ? 2 : dice < 0.97 - 0.12 * late ? 3 : 4;
  put('tree', x, z, size, (tall ? 4 + Math.floor(cell(n, 62) * 2) : Math.floor(cell(n, 62) * 4)) + SHAPES * colour);
};
let n = 0;
for (let i = 0; i < 470; i++) { n++; const z = START + 14 + cell(n, 1) * (ROWS * ROW - 40), side = cell(n, 2) < 0.5 ? -1 : 1, off = 13 + cell(n, 3) ** 1.5 * 230; tree(n, roadX(z) + side * off, z, mix(4.4, 8.6, cell(n, 4)) * (off > 70 ? 1.25 : 1)); }
for (let i = 0; i < 74; i++) { // Small woods.
  const z0 = START + 40 + cell(i, 21) * (ROWS * ROW - 90), side = cell(i, 22) < 0.5 ? -1 : 1, x0 = roadX(z0) + side * (40 + cell(i, 23) ** 1.3 * 210), many = 5 + Math.floor(cell(i, 24) * 9), wide = 9 + many * 1.5;
  for (let k = 0; k < many; k++) { n++; const a = cell(n, 5) * 6.283, r = Math.sqrt(cell(n, 6)) * wide; tree(n, x0 + Math.cos(a) * r * 1.3, z0 + Math.sin(a) * r, mix(5.4, 10.5, cell(n, 7)), cell(n, 8) < 0.12); }
}
for (let z = 78; z < 262; z += 15) for (const side of [-1, 1]) { n++; tree(n, roadX(z) + side * (12.2 + cell(n, 9) * 1.6), z + side * 3, mix(5.2, 6.8, cell(n, 10)), n % 3 === 0); } // Trees along the first road.
for (let z = 1596; z < 2230; z += 19) for (const side of [-1, 1]) { n++; tree(n, side * (12.6 + cell(n, 9) * 1.4), z + side * 2, mix(6.4, 8.4, cell(n, 10)), n % 2 === 0); } // And along the last one.
for (let a = 0; a < 8; a++) for (let b = 0; b < 9; b++) { n++; tree(n, -44 - a * 9.5 + (cell(n, 11) - 0.5) * 1.6, 474 + b * 10 + (cell(n, 12) - 0.5) * 1.6, mix(4.4, 5.4, cell(n, 13))); } // An orchard at Check.
for (let i = 0; i < 13; i++) { n++; tree(n, LOT.x + 3 + i * 5.8, LOT.z + LOT.deep * LOT.d + 13 + cell(n, 9) * 5, mix(5.4, 8.2, cell(n, 10)), i % 4 === 1); } // Trees behind the car park, and beside it.
for (let i = 0; i < 34; i++) { n++; tree(n, LOT.x - 9 - cell(n, 9) ** 1.4 * 150, LOT.z + 26 + cell(n, 10) * 260, mix(5.4, 9.6, cell(n, 11))); }
for (let i = 0; i < 26; i++) { const x = roadX(760) - 22 - cell(i, 51) * 86, z = 728 + cell(i, 52) * 112; put('hay', x, z, 1.9, 0, cell(i, 53) * 3, 0.5); } // Hay on the yellow fields at Value.
for (const [x, z, size] of [[118, 958, 40], [152, 1024, 44], [96, 1052, 40], [196, 984, 46], [232, 1070, 48], [-300, 30, 44], [-352, 84, 48], [-268, 122, 42], [168, 1800, 44], [214, 1870, 48], [130, 1900, 42]]) put('mill', x, z, size, 0, cell(x, z) * 6);
/** Small villages: middle, how many houses and how wide. */
for (const [x0, z0, many, wide] of [[-84, 2, 10, 46], [74, 398, 12, 36], [-64, 330, 6, 24], [-96, 640, 7, 28], [64, 800, 7, 26], [-88, 906, 8, 30], [58, 1140, 5, 22], [-74, 1748, 9, 34], [70, 1702, 9, 32], [44, 1500, 7, 26], [60, 190, 6, 26], [-70, 176, 6, 28], [-262, 1690, 8, 32]]) for (let i = 0; i < many; i++) {
  n++; const a = i * 2.4 + cell(n, 14), r = Math.sqrt((i + 0.6) / many) * wide; put('house', x0 + Math.cos(a) * r * 1.35, z0 + Math.sin(a) * r, mix(7, 10.5, cell(n, 15)), Math.floor(cell(n, 16) * 10), (cell(n, 17) - 0.5) * 1.1, 5);
}
for (const row of props) row.sort((a, b) => Math.abs(b.x - roadX(b.z)) - Math.abs(a.x - roadX(a.z)));

/** Lines of mountains far away. For each direction around the camera: how high they reach, in radians. In front of the sun they are lower. */
export const AROUND = 720;
const ridge = (seed: number, many: number, low: number, high: number, wide: number) => Float32Array.from({ length: AROUND }, (_, i) => {
  const turn = (i / AROUND) * Math.PI * 2 - Math.PI; let up = 0;
  for (let k = 0; k < many; k++) { let off = turn - ((k + (cell(k, seed) - 0.5) * 0.8) / many) * Math.PI * 2 + Math.PI; if (off > Math.PI) off -= Math.PI * 2; if (off < -Math.PI) off += Math.PI * 2; const w = wide * mix(0.7, 1.3, cell(k, seed + 1)), h = mix(low, high, cell(k, seed + 2)); up = Math.max(up, h * Math.exp(-((off / w) ** 2))); }
  return up * mix(0.5, 1, soft(0.06, 0.5, Math.abs(turn))) + 0.004 * Math.sin(i * 0.35 + seed);
});
export const ranges = [ridge(11, 30, 0.1, 0.19, 0.13), ridge(23, 34, 0.06, 0.125, 0.12), ridge(37, 40, 0.03, 0.075, 0.13)];
