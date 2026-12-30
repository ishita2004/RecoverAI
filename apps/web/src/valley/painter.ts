/** Paints the valley in the background. */
import { work } from '../engine/work';
import { prepare } from './stamps';
import { paint } from './world';

/** While the first part stands still, the other parts are painted once where nobody sees them. So the first drive is as smooth as the second one. */
const AHEAD = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 8.6, 9, 9.5, 10, 10.5, 11];
work(paint, ({ frame, w, h, l, r, k }) => {
  if (prepare()) return true;
  const part = AHEAD.shift(); if (part === undefined) return false;
  const sheet = new OffscreenCanvas(Math.max(1, Math.round((r - l) * k)), Math.max(1, Math.round(h * k))), pen = sheet.getContext('2d', { alpha: false });
  if (pen) { pen.setTransform(k, 0, 0, k, -l * k, 0); paint(pen as unknown as CanvasRenderingContext2D, { ...frame, part, work: frame.work.map(() => 0.6) }, { w, h, l, r, k }); sheet.transferToImageBitmap().close(); }
  return AHEAD.length > 0;
});
