/** Paints one piece of the picture in the background, so the page itself stays free for reading and scrolling. */
export type Paint<Frame> = (c: CanvasRenderingContext2D, frame: Frame, view: { w: number; h: number; l: number; r: number; k?: number }) => void;
export interface Job<Frame> { frame: Frame; w: number; h: number; l: number; r: number; /** Pixels for one unit of the page. */ k: number }

/** Runs inside a worker: each message is a piece to paint, and the answer is the finished picture.
 *  `ahead` does a little work for later, and gives back true while there is more. It runs between two pictures, and only after the first seconds. */
export function work<Frame>(paint: Paint<Frame>, ahead?: (job: Job<Frame>) => boolean) {
  const page = self as unknown as { onmessage: ((e: MessageEvent<Job<Frame>>) => void) | null; postMessage(m: unknown, move: Transferable[]): void };
  let sheet: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null, more = !!ahead;
  page.onmessage = ({ data }) => {
    const { frame, w, h, l, r, k } = data;
    const wide = Math.max(1, Math.round((r - l) * k)), tall = Math.max(1, Math.round(h * k)), from = performance.now();
    if (!sheet || !pen || sheet.width !== wide || sheet.height !== tall) { sheet = new OffscreenCanvas(wide, tall); pen = sheet.getContext('2d', { alpha: false }); }
    if (!pen) return;
    pen.setTransform(k, 0, 0, k, -l * k, 0);
    paint(pen as unknown as CanvasRenderingContext2D, frame, { w, h, l, r, k });
    const picture = sheet.transferToImageBitmap();
    page.postMessage({ picture, took: performance.now() - from }, [picture]);
    if (more && from > 3800) setTimeout(() => { const begin = performance.now(); while (more && performance.now() - begin < 4) more = ahead!(data); }, 1);
  };
}
