/** The colours of the day, from the dark night of the accident (0) to the sunrise when the money is back (1). */
import { hex, mixRgb, type Rgb } from '../engine/space';

const NAMES = ['top', 'high', 'low', 'edge', 'fog', 'dark', 'lit', 'far', 'near', 'road', 'sheen', 'cloud'] as const;
export type Light = Record<(typeof NAMES)[number], Rgb>;
const KEYS: [at: number, ...colours: string[]][] = [
  // sky from top to horizon                      mist       land: shade, light   mountains            road      its shine  clouds
  [0, '#04090b', '#071614', '#0d2a27', '#23594d', '#153430', '#07100e', '#143029', '#0c2321', '#081816', '#0b1413', '#27483f', '#123430'],
  [0.4, '#0a2125', '#143d3d', '#2f6f64', '#8cc0a0', '#34695e', '#0b1d1a', '#265549', '#22504a', '#153733', '#121e1c', '#54867a', '#3f7d70'],
  [0.7, '#174347', '#3f8577', '#a5c795', '#ffcf86', '#8fb08a', '#132e28', '#4f8262', '#4c7f70', '#2b5850', '#1f2d29', '#bdb487', '#f2c48b'],
  [1, '#57ae9f', '#a0dac0', '#f8e39f', '#ffad6c', '#f1cd93', '#26503f', '#a9c07a', '#9fb48c', '#62907a', '#35413b', '#f7d59a', '#fff0cf'],
];
const PARSED = KEYS.map(([at, ...c]) => ({ at, light: Object.fromEntries(NAMES.map((n, i) => [n, hex(c[i])])) as Light }));

export function lightAt(day: number): Light {
  const n = PARSED.findIndex((k) => k.at >= day);
  if (n < 1) return PARSED[n < 0 ? PARSED.length - 1 : 0].light;
  const a = PARSED[n - 1], b = PARSED[n], t = (day - a.at) / (b.at - a.at);
  return Object.fromEntries(NAMES.map((k) => [k, mixRgb(a.light[k], b.light[k], t)])) as Light;
}
