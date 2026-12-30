/** Shows a 3D world on the page. The picture is cut into upright pieces, and each piece is painted by its own worker at the same time.
 *  That keeps it smooth on a computer without a graphics card. Without workers, one canvas on the page does the same. */
import type { Job, Paint } from './work';

export interface Stage { /** Paints a new picture soon, also when nothing moves. */ draw(): void; stop(): void; /** For measuring. */ info(): { pieces: number; k: number; took: number; shown: number } }
interface Piece { canvas: HTMLCanvasElement; show?: ImageBitmapRenderingContext; worker?: Worker; made?: ImageBitmap; ready?: ImageBitmap; /** Its edges now, and the edges of the picture that is ready. */ l: number; r: number; from: number; to: number; /** How long it takes, in milliseconds. */ cost: number }

/** New edges for the pieces, so that each of them takes the same time. An empty sky is quick to paint, and a town is not. */
export function share(edges: number[], costs: number[]): number[] {
  const n = costs.length, all = costs.reduce((a, b) => a + b, 0), wide = edges[n] - edges[0], least = wide / n / 3; if (!(all > 0)) return edges;
  const out = [edges[0]]; let i = 0, sum = 0;
  for (let k = 1; k < n; k++) { const want = (all * k) / n; while (i < n - 1 && sum + costs[i] < want) sum += costs[i++]; const at = edges[i] + ((want - sum) / (costs[i] || 1)) * (edges[i + 1] - edges[i]), move = edges[k] + (at - edges[k]) * 0.5; out.push(Math.min(edges[n] - least * (n - k), Math.max(out[k - 1] + least, move))); }
  return [...out, edges[n]];
}

/** `paint` paints one picture on this page, and `worker` opens a painter in the background that does the same (see work.ts).
 *  `next` gives the frame to paint and how long it can wait, or null when the world cannot be seen. `shown` runs together with the picture on the screen. */
export function openStage<Frame>(box: HTMLElement, paint: Paint<Frame>, worker: () => Worker, next: () => { frame: Frame; wait: number } | null, shown: (frame: Frame, w: number, h: number) => void, still = false): Stage {
  if (typeof CanvasRenderingContext2D === 'undefined') return { draw: () => {}, stop: () => {}, info: () => ({ pieces: 0, k: 1, took: 0, shown: 0 }) };
  const canWork = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof ImageBitmapRenderingContext !== 'undefined', cores = navigator.hardwareConcurrency || 4;
  let pieces: Piece[] = [], w = 0, h = 0, k = 1, waiting = 0, sent: Frame | null = null, ready: Frame | null = null, timer = 0, last = -999, took = 16, slow = 0, count = 0, turn = 0, asked = true, over = false;

  const cut = () => { // The edges are on whole pixels, so the pieces fit together without a line.
    w = box.clientWidth || innerWidth; h = box.clientHeight || innerHeight;
    pieces.forEach((p, i) => { p.l = Math.round((w * k * i) / pieces.length) / k; p.r = i === pieces.length - 1 ? w : Math.round((w * k * (i + 1)) / pieces.length) / k; });
    asked = true;
  };
  /** After every third picture the edges move a little, when one piece takes much longer than the others. */
  const balance = () => {
    if (pieces.length < 2 || ++turn % 3) return; const costs = pieces.map((p) => p.cost), most = Math.max(...costs), mean = costs.reduce((a, b) => a + b, 0) / costs.length; if (most < mean * 1.18 || most < 6) return;
    const edges = share([...pieces.map((p) => p.l), w], costs); pieces.forEach((p, i) => { p.l = Math.round(edges[i] * k) / k; p.r = i === pieces.length - 1 ? w : Math.round(edges[i + 1] * k) / k; });
  };
  const build = (workers: number) => {
    pieces.forEach((p) => { p.worker?.terminate(); p.canvas.remove(); }); waiting = 0; sent = ready = null;
    pieces = Array.from({ length: Math.max(1, workers) }, () => {
      const canvas = document.createElement('canvas'), p: Piece = { canvas, l: 0, r: 0, from: 0, to: 0, cost: 0 }; box.append(canvas);
      if (!workers) return p;
      p.show = canvas.getContext('bitmaprenderer', { alpha: false }) ?? undefined;
      p.worker = worker();
      p.worker.onmessage = ({ data }: MessageEvent<{ picture: ImageBitmap; took: number }>) => {
        p.made?.close(); p.made = data.picture; took += (data.took - took) * 0.06; p.cost = p.cost ? p.cost + (data.took - p.cost) * 0.45 : data.took;
        if (--waiting) return;
        for (const q of pieces) { q.ready?.close(); q.ready = q.made; q.made = undefined; q.from = q.l; q.to = q.r; } // All pieces of one moment are here.
        balance();
        ready = sent; sent = null; if (performance.now() - last > 15) send();
      };
      p.worker.onerror = () => { if (!over && pieces.includes(p)) build(0); }; // Then the page paints it itself.
      return p;
    });
    cut();
  };
  const place = () => pieces.forEach((p) => { const css = `left:${p.from}px;width:${p.to - p.from}px`; if (p.canvas.style.cssText !== css) p.canvas.style.cssText = css; });
  const send = () => {
    if (over || waiting || sent || document.hidden || still && !asked) return; // Without movement there is one picture for each part.
    const now = performance.now(), n = next();
    if (!n || !asked && now - last < n.wait) return; // When only small things move, fewer pictures are enough.
    asked = false; last = now; sent = n.frame;
    if (pieces[0].worker) { waiting = pieces.length; for (const p of pieces) p.worker!.postMessage({ frame: n.frame, w, h, l: p.l, r: p.r, k } satisfies Job<Frame>); return; }
    const { canvas } = pieces[0], wide = Math.round(w * k), tall = Math.round(h * k); if (canvas.width !== wide || canvas.height !== tall) { canvas.width = wide; canvas.height = tall; }
    const pen = canvas.getContext('2d', { alpha: false }); if (pen) { pen.setTransform(k, 0, 0, k, 0, 0); paint(pen, n.frame, { w, h, l: 0, r: w, k }); }
    took += (performance.now() - now - took) * 0.06; ready = sent; sent = null; pieces[0].from = 0; pieces[0].to = w;
  };
  const tick = () => {
    if (over) return;
    timer = requestAnimationFrame(tick);
    if (ready) { // All pieces go on the screen in the same moment.
      place(); for (const p of pieces) if (p.ready && p.show) { p.show.transferFromImageBitmap(p.ready); p.ready = undefined; }
      shown(ready, w, h); ready = null; count++;
      if (took > 42) { if (++slow > 24 && k > 0.62) { k *= 0.84; slow = 0; took = 30; cut(); } } else slow = 0; // Fewer pixels on a slow computer.
    }
    send();
  };
  k = Math.min(1.5, Math.max(1, devicePixelRatio || 1));
  build(canWork ? Math.max(1, Math.min(4, cores - 2)) : 0);
  addEventListener('resize', cut); timer = requestAnimationFrame(tick);
  return { draw: () => { asked = true; }, stop: () => { over = true; cancelAnimationFrame(timer); removeEventListener('resize', cut); pieces.forEach((p) => { p.worker?.terminate(); p.made?.close(); p.ready?.close(); p.canvas.remove(); }); }, info: () => ({ pieces: pieces.length, k, took: +took.toFixed(1), shown: count }) };
}
