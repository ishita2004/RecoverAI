/** The settings of the drive through the valley. The film itself runs in src/engine/film.ts. */
import type { Film } from '../engine/film';
import { TUNNEL } from './land';
import { GATE_PART, MISSED, partAt, SHOTS, TRUST, viewAt } from './shots';
import { HIT_AT, namesAt, paint, type Frame } from './world';

const SEARCH_TIME = 5;
export const valley: Film<Frame> = {
  css: 'lv', more: { lot: 0 }, paint, worker: () => new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' }), gate: GATE_PART, trust: TRUST, hitAt: HIT_AT, shots: SHOTS, partAt, namesAt,
  /** In the tunnel the menu is white. */
  sky: (part) => { const z = viewAt(part).at[2]; return z > TUNNEL.from - 5 && z < TUNNEL.to - 14 ? 'dark' : 'bright'; },
  /** The search over the old claims starts when the camera arrives there. */
  play: (f, dt, still) => { const off = f.part - MISSED; f.lot = still || off > 0.6 ? 1 : off < -0.6 ? 0 : Math.abs(off) < 0.3 ? Math.min(1, f.lot + dt / SEARCH_TIME) : f.lot; return f.lot > 0 && f.lot < 1; },
};
