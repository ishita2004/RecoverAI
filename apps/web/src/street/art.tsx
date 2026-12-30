/** Everything on the street of the landing page, seen from above. The light comes from the top left, so every shadow falls to the bottom right.
 *  There are many trees and cars, so each one is a finished shape at its place. That is much faster than small drawings that are moved there. */
import type { ReactNode } from 'react';

const RAD = Math.PI / 180, SHADE = '#0f2a22';
type Dot = [number, number];
const path = (p: Dot[]) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
const turned = (p: Dot[], turn: number): Dot[] => p.map(([x, y]) => [x * Math.cos(turn * RAD) - y * Math.sin(turn * RAD), x * Math.sin(turn * RAD) + y * Math.cos(turn * RAD)]);
const box = (w: number, h: number): Dot[] => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];

/** The shadow of a flat shape that stands `far` above the ground: the shape, the moved shape, and all between them. */
export function cast(shape: Dot[], far: number): string {
  const p = [...shape, ...shape.map(([x, y]): Dot => [x + far, y + far])].sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o: Dot, a: Dot, b: Dot) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Dot[]) => { const out: Dot[] = []; for (const q of list) { while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop(); out.push(q); } out.pop(); return out; };
  return path([...half(p), ...half([...p].reverse())]);
}

const moved = (p: Dot[], x: number, y: number): Dot[] => p.map(([a, b]) => [a + x, b + y]);
const LEAVES: [string, string, string][] = [['#6fbfa6', '#8fd3bd', '#aee3d1'], ['#4fa58d', '#6bbaa3', '#8dcfbb'], ['#8ccfb8', '#abdfcd', '#cbf0e3'], ['#e6c45c', '#f4d97e', '#fbe9ad'], ['#f59a5f', '#ffb384', '#ffcfae']];
const LOBES = [[0, 0, 0.62], ...Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * 0.56, Math.sin((i * Math.PI) / 3) * 0.56, 0.4 + (i % 3) * 0.022])];
/** The top of a tree: one round shape with six smaller ones around it. */
export const leaf = (x: number, y: number, r: number, turn: number) => LOBES.map(([a, b, c]) => { const [[dx, dy]] = turned([[a * r, b * r]], turn), q = (c * r).toFixed(1); return `M${(x + dx - c * r).toFixed(1)} ${(y + dy).toFixed(1)}a${q} ${q} 0 1 0 ${(2 * c * r).toFixed(1)} 0a${q} ${q} 0 1 0 ${(-2 * c * r).toFixed(1)} 0`; }).join('');
/** The shadow of something round. */
const long = (x: number, y: number, r: number, far: number) => { const k = r * Math.SQRT1_2, p = (a: number, b: number) => `${a.toFixed(1)} ${b.toFixed(1)}`, q = r.toFixed(1); return `M${p(x + k, y - k)}L${p(x + k + far, y - k + far)}A${q} ${q} 0 0 1 ${p(x - k + far, y + k + far)}L${p(x - k, y + k)}A${q} ${q} 0 0 1 ${p(x + k, y - k)}Z`; };
/** A group of trees: across, down, size and colour of each tree. All shadows of a group are one flat shadow. */
export const Trees = ({ x, y, trees }: { x: number; y: number; trees: [number, number, number, number][] }) => <>
  <path className="grow" d={trees.map(([a, b, r]) => long(x + a, y + b, r * 0.93, r * 0.85)).join('')} fill={SHADE} opacity=".11" />
  {trees.map(([a, b, r, tone], i) => { const turn = (Math.abs(a) * 7 + Math.abs(b) * 3 + r * 11) % 60; return <g key={i} className="pop" style={{ animationDelay: `${(i * 0.07).toFixed(2)}s` }}>{[[0, 1, 0], [0.13, 0.72, 8], [0.27, 0.34, 0]].map(([up, size, more], k) => <path key={k} d={leaf(x + a - r * up, y + b - r * up, r * size, turn + more)} fill={LEAVES[tone][k]} />)}</g>; })}</>;

const ROOFS: [string, string][] = [['#ffffff', '#e3eae5'], ['#ffc79b', '#ff9a5c'], ['#ffffff', '#e3eae5'], ['#fbeaa9', '#f0d272'], ['#ffffff', '#e3eae5'], ['#d6f5ea', '#a6dcc6'], ['#ffffff', '#e3eae5'], ['#ffc79b', '#ff9a5c'], ['#ffffff', '#e3eae5'], ['#d6f5ea', '#a6dcc6']];
export const Home = ({ x, y, r, tone }: { x: number; y: number; r: number; tone: number }) => { const [high, low] = ROOFS[tone % 10], turn = (tone - 4) * 5, w = r * 2.3, h = r * 1.8, piece = (a: number, b: number, c: number, d: number) => path(moved(turned([[a, b], [c, b], [c, d], [a, d]], turn), x, y)); return <>
  <path className="grow" d={cast(moved(turned(box(w, h), turn), x, y), r * 0.95)} fill={SHADE} opacity=".11" />
  <g className="pop"><path d={piece(-w / 2, -h / 2, w / 2, 0.5)} fill={high} /><path d={piece(-w / 2, 0, w / 2, h / 2)} fill={low} /><path d={piece(w * 0.2, -h * 0.32, w * 0.2 + r * 0.34, -h * 0.32 + r * 0.34)} fill="#13211d" opacity=".5" /></g></>; };

/** A small parked car, seen from above. `k` is the size. */
export const parked = (x: number, y: number, k = 1) => { const n = (v: number) => (v * k).toFixed(1), q = `${n(4)} ${n(4)} 0 0 1`; return `M${(x - 2.5 * k).toFixed(1)} ${(y - 9 * k).toFixed(1)}h${n(5)}a${q} ${n(4)} ${n(4)}v${n(10)}a${q} ${n(-4)} ${n(4)}h${n(-5)}a${q} ${n(-4)} ${n(-4)}v${n(-10)}a${q} ${n(4)} ${n(-4)}z`; };
export const windows = (x: number, y: number, k = 1) => { const n = (v: number) => (v * k).toFixed(1); return `M${(x - 4.5 * k).toFixed(1)} ${(y - 3.5 * k).toFixed(1)}q${n(4.5)} ${n(-2.5)} ${n(9)} 0l${n(-1)} ${n(3)}h${n(-7)}zM${(x - 3.5 * k).toFixed(1)} ${(y + 5 * k).toFixed(1)}h${n(7)}l${n(0.8)} ${n(2)}h${n(-8.6)}z`; };

/** A page with lines. The clue is one line in orange. */
export const Sheet = ({ w, h, lines = 5, clue = -1, tint = '#fff', children }: { w: number; h: number; lines?: number; clue?: number; tint?: string; children?: ReactNode }) => { const gap = (h * 0.72) / lines, left = -w * 0.34; return <>
  <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={w * 0.07} fill={tint} />
  {Array.from({ length: lines }, (_, i) => <rect key={i} className={i === clue ? 'clue' : undefined} x={left} y={-h * 0.36 + i * gap} width={w * (i === lines - 1 ? 0.4 : 0.68 - ((i * 5) % 3) * 0.05)} height={Math.min(gap * 0.42, w * 0.07)} rx={w * 0.03} fill={i === clue ? '#ff9a5c' : '#d5ddd8'} />)}{children}</>; };
/** A loose page beside the road. */
export const Paper = ({ turn, clue }: { turn: number; clue: boolean }) => <><path d={cast(turned(box(46, 60), turn), 9)} fill={SHADE} opacity=".1" /><g transform={`rotate(${turn})`}><Sheet w={46} h={60} clue={clue ? 2 : -1} /></g></>;

/** Our car. It looks to the right. */
export const CAR: Dot[] = [[-48, -16], [-42, -25], [28, -25], [44, -18], [48, -6], [48, 6], [44, 18], [28, 25], [-42, 25], [-48, 16]];
export const Car = () => <>
  <path d="M9 -25l3 -3.5M9 25l3 3.5" stroke="#79c4ad" strokeWidth="6.5" strokeLinecap="round" />
  <path d="M-48 -13C-48 -22 -42 -25 -33 -25H27C40 -25 48 -18 48 -7V7C48 18 40 25 27 25H-33C-42 25 -48 22 -48 13Z" fill="#79c4ad" />
  <path d="M-45.5 -12C-45.5 -19.5 -40 -22 -32 -22H26C38 -22 45 -16 45 -6.5V6.5C45 16 38 22 26 22H-32C-40 22 -45.5 19.5 -45.5 12Z" fill="#a8e6d3" />
  <path d="M25 -13C33 -12 38 -8 39 -3M25 13C33 12 38 8 39 3" stroke="#79c4ad" strokeWidth="1.8" fill="none" strokeLinecap="round" />
  <path d="M-31 -17C-36 -7 -36 7 -31 17H8C18 14 21.5 7 21.5 0S18 -14 8 -17Z" fill="#13211d" opacity=".88" />
  <path d="M-22 -15.5H2C7.5 -6 7.5 6 2 15.5H-22C-25.5 6 -25.5 -6 -22 -15.5Z" fill="#c3f2e4" />
  <path className="blink" d="M33 -23.5h6M33 23.5h6M-39 -23.5h6M-39 23.5h6" stroke="#ff8a3c" strokeWidth="4" strokeLinecap="round" /><path d="M43 -15.5v6M43 9.5v6" stroke="#fff6d2" strokeWidth="5" strokeLinecap="round" /><path d="M-45 -14.5v6M-45 8.5v6" stroke="#ff6f4e" strokeWidth="4" strokeLinecap="round" /></>;

/** The truck of the other side. It has two parts, so it can go around a bend. Each part has its middle at 0. */
export const TRAILER: Dot[] = box(140, 60), CAB: Dot[] = [[-24, -28], [10, -28], [24, -14], [24, 14], [10, 28], [-24, 28]];
/** Where the middle of each part is, counted from the middle of the truck. */
export const TRAILER_AT = -28, CAB_AT = 74;
export const Trailer = () => <><rect x="60" y="-13" width="34" height="26" rx="4" fill="#13211d" />
  <rect x="-70" y="-30" width="140" height="60" rx="6" fill="#e07b3b" /><rect x="-67" y="-27" width="134" height="54" rx="4" fill="#ff9a5c" />
  <path d="M-45 -27v54M-23 -27v54M-1 -27v54M21 -27v54M43 -27v54" stroke="#e07b3b" strokeWidth="2.5" opacity=".75" /><rect x="-67" y="-27" width="134" height="15" rx="4" fill="#ffb98d" opacity=".75" /></>;
export const Cab = () => <><path d="M-2 -30l3 -4M-2 30l3 4" stroke="#e07b3b" strokeWidth="7" strokeLinecap="round" />
  <path d="M-24 -28H7C18 -28 24 -21 24 -10V10C24 21 18 28 7 28H-24Z" fill="#e07b3b" /><path d="M-22 -25H6C16 -25 21 -19 21 -9V9C21 19 16 25 6 25H-22Z" fill="#ff9a5c" />
  <path d="M0 -20C10 -19 14.5 -10 14.5 0S10 19 0 20L-6 16C-3 7 -3 -7 -6 -16Z" fill="#13211d" opacity=".88" />
  <path d="M20 -19v7M20 12v7" stroke="#fff6d2" strokeWidth="5" strokeLinecap="round" /></>;

/** A traffic light. The style sheet decides which light is on. */
export const Signal = () => <><path d={cast(box(22, 60), 16)} fill={SHADE} opacity=".13" /><rect x="-14.5" y="-35" width="29" height="70" rx="14.5" fill="#13211d" stroke="#fff" strokeWidth="2.5" /><circle className="r" cy="-20" r="7.5" /><circle cy="0" r="7.5" fill="#ffffff2b" /><circle className="g" cy="20" r="7.5" /></>;

export const Coin = ({ r, className }: { r: number; className?: string }) => <g className={className}><circle r={r} fill="#eeb93f" /><circle r={r * 0.86} fill="#fbdc7d" /><circle r={r * 0.68} fill="none" stroke="#eeb93f" strokeWidth={r * 0.06} /><Rupee r={r} tone="#7a4d0b" /></g>;
/** The sign of the rupee as a drawing, so it looks the same in every browser. */
export const Rupee = ({ r, tone }: { r: number; tone: string }) => <path d="M-26 -36H26M-26 -14H26M-26 -36H-8C16 -36 16 8 -8 8H-26L12 42" transform={`scale(${r / 92})`} fill="none" stroke={tone} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />;
export const Tick = ({ r, tone = '#1f7a69' }: { r: number; tone?: string }) => <><circle r={r} fill={tone} /><path className="draw" pathLength="1" d={`M${-r * 0.42} ${r * 0.04}l${r * 0.3} ${r * 0.32}l${r * 0.56} ${-r * 0.62}`} fill="none" stroke="#fff" strokeWidth={r * 0.2} strokeLinecap="round" strokeLinejoin="round" /></>;
