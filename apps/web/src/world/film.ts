/** The settings of the drive through the night. The film itself runs in src/engine/film.ts. */
import type { Film } from '../engine/film';
import { STOPS } from './land';
import { GATE_PART, partAt, SHOTS } from './shots';
import { HIT_AT, namesAt, paint, type Frame } from './world';

const TRUST = GATE_PART + STOPS;
export const night = (root: HTMLElement): Film<Frame> => {
  const page = () => root.querySelector('.lw-sheet')!.getBoundingClientRect(); // The light pages lie over the picture.
  return {
    css: 'lw', more: {}, paint, worker: () => new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' }), gate: GATE_PART, trust: TRUST, hitAt: HIT_AT, shots: SHOTS, partAt, namesAt,
    sky: (part) => { const r = page(); return r.top < 40 && r.bottom > 40 ? 'page' : part > TRUST - 0.7 ? 'day' : 'night'; },
    hidden: () => { const r = page(); return r.top <= 0 && r.bottom >= window.innerHeight; },
  };
};
