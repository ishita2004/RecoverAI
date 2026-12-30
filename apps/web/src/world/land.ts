/** The land of the landing page: a winding road through a valley, with hills and trees. Always the same, so it can be tested. */
import { clamp, mix, soft } from '../engine/space';

export const FIRST = 320, GAP = 130, STOPS = 6, ROAD = 4.7;
/** Where the gate of an agent stands on the road. */
export const gateZ = (i: number) => FIRST + i * GAP;

/** The middle of the road. It is straight at the accident, winds from gate to gate, and ends straight towards the sun. */
export const roadX = (z: number) => 26 * soft(90, 250, z) * (1 - soft(975, 1130, z)) * Math.cos((Math.PI * (z - FIRST)) / GAP);
export const roadY = (z: number) => soft(50, 170, z) * 1.7 * Math.sin(z / 84);
/** How far the road turns to the right here, in radians. Straight ahead is 0. */
export const roadTurn = (z: number) => Math.atan((roadX(z + 0.5) - roadX(z - 0.5)));

const cell = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
/** Soft hills from random heights. */
function bumps(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = soft(0, 1, x - i), v = soft(0, 1, y - j);
  return mix(mix(cell(i, j), cell(i + 1, j), u), mix(cell(i, j + 1), cell(i + 1, j + 1), u), v);
}
export function groundY(x: number, z: number) {
  const far = Math.abs(x - roadX(z));
  return roadY(z) + soft(7, 30, far) * (bumps(x / 26, z / 26) * 4.6 - 1.1) + soft(26, 170, far) * (4 + 46 * bumps(x / 88 + 9, z / 96)) + soft(150, 330, far) * 34;
}

/** The land is cut into rows across the road. Close to the road the pieces are smaller. */
const OFF = [-820, -540, -330, -210, -136, -88, -58, -38, -24, -13, -6.4, 6.4, 13, 24, 38, 58, 88, 136, 210, 330, 540, 820];
export const COLUMNS = OFF.length, ROW = 10, START = -250, ROWS = 198;
export interface Row { z: number; p: Float64Array }
export const rows: Row[] = Array.from({ length: ROWS }, (_, k) => {
  const z = START + k * ROW, p = new Float64Array(COLUMNS * 3);
  OFF.forEach((off, j) => {
    const wide = Math.abs(off) > 20 ? (cell(j, k) - 0.5) * Math.abs(off) * 0.2 : 0, x = roadX(z) + off + wide;
    p[j * 3] = x; p[j * 3 + 1] = Math.abs(off) < 7 ? roadY(z) - 0.06 : groundY(x, z); p[j * 3 + 2] = z;
  });
  return { z, p };
});

export interface Tree { x: number; y: number; z: number; tall: number; tone: number }
/** The trees of each row, the ones far from the road first. */
export const trees: Tree[][] = Array.from({ length: ROWS }, () => []);
for (let n = 0; n < 1060; n++) {
  const z = START + 10 + cell(n, 1) * (ROWS * ROW - 30), side = cell(n, 2) < 0.5 ? -1 : 1, off = 11.5 + cell(n, 3) ** 1.7 * 170;
  if (z > -60 && z < 40 && off < 27) continue; // The place of the accident stays open.
  const x = roadX(z) + side * off;
  trees[Math.floor((z - START) / ROW)].push({ x, y: groundY(x, z) - 0.4, z, tall: mix(4.2, 11.5, cell(n, 4)) * (off > 60 ? 1.35 : 1), tone: cell(n, 5) });
}
for (const row of trees) row.sort((a, b) => Math.abs(b.x - roadX(b.z)) - Math.abs(a.x - roadX(a.z)));

/** Windows of small villages between the hills, for each row. */
export const villages: [x: number, y: number, z: number, warm: boolean][][] = Array.from({ length: ROWS }, () => []);
for (let n = 0; n < 34; n++) {
  const z0 = 60 + cell(n, 31) * (ROWS * ROW - 420), side = n % 2 ? 1 : -1, off = 62 + cell(n, 32) * 150;
  for (let i = 0; i < 9; i++) { const z = z0 + (cell(n * 9 + i, 33) - 0.5) * 42, x = roadX(z0) + side * off + (cell(n * 9 + i, 34) - 0.5) * 46; villages[Math.floor((z - START) / ROW)].push([x, groundY(x, z), z, cell(n * 9 + i, 35) > 0.4]); }
}

/** Mountains far away, as angles around the camera. In front of the sun there is a gap. */
export interface Peak { turn: number; wide: number; rise: number; lean: number }
const range = (seed: number, step: number, low: number, high: number): Peak[] => Array.from({ length: Math.ceil((Math.PI * 2) / step) }, (_, i) => {
  const turn = -Math.PI + (i + (cell(i, seed) - 0.5) * 0.7) * step, gap = clamp(Math.abs(turn) / 0.42);
  return { turn, wide: step * mix(1.1, 1.9, cell(i, seed + 1)), rise: mix(low, high, cell(i, seed + 2)) * mix(0.34, 1, gap * gap), lean: mix(-0.25, 0.25, cell(i, seed + 3)) };
});
export const ranges = [range(11, 0.17, 0.1, 0.2), range(23, 0.13, 0.05, 0.115)];
