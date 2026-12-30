/** The colours of the morning: fresh light at the accident (0), and golden light when the money is back (1). They all belong to the colours of the website. */
import { hex, mixRgb, type Rgb } from '../engine/space';
import type { Lamp } from './solid';

const NAMES = ['top', 'high', 'low', 'edge', 'fog', 'warm', 'far', 'mid', 'near'] as const;
export type Light = Record<(typeof NAMES)[number], Rgb>;
const KEYS: [at: number, ...colours: string[]][] = [
  // sky from top to horizon                      mist       the light  mountains, the far ones first
  [0, '#74c8b3', '#9fdac8', '#cdeee1', '#f1f6e6', '#d9eee4', '#f1fbf6', '#b5dfd1', '#9ad1be', '#83c3ad'],
  [0.5, '#78cbb6', '#aeddc6', '#e0eece', '#fbf0c6', '#e4efd9', '#fdf6d9', '#bcdec9', '#a3d2b6', '#8bc4a5'],
  [1, '#7ccbb7', '#bfe0b6', '#f6e5a0', '#ffc58e', '#f8e1ba', '#ffe9b9', '#e2d7a9', '#c6d0a1', '#a5c696'],
];
const PARSED = KEYS.map(([at, ...c]) => ({ at, light: Object.fromEntries(NAMES.map((n, i) => [n, hex(c[i])])) as Light }));

export function lightAt(hour: number): Light {
  const n = PARSED.findIndex((k) => k.at >= hour);
  if (n < 1) return PARSED[n < 0 ? PARSED.length - 1 : 0].light;
  const a = PARSED[n - 1], b = PARSED[n], t = (hour - a.at) / (b.at - a.at);
  return Object.fromEntries(NAMES.map((k) => [k, mixRgb(a.light[k], b.light[k], t)])) as Light;
}

/** What does not change while one picture is painted. */
export interface Day { L: Light; lamp: Lamp; fog: (far: number) => number; carZ: number; route: number; time: number; lot: number; high: number; /** 1 while the three rules can be read in the tunnel. */ quiet: number; /** 1 while the camera flies fast. Then the smallest things are left out. */ rough: number }
