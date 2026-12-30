/** Helpers for the tests of the landing pages. jsdom has no layout and no real scrolling. */
import { vi } from 'vitest';

export const scrolled = (y: number) => Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
export const calmComputer = () => vi.stubGlobal('matchMedia', () => ({ matches: true }));
/** Time that only moves when the test says so. */
export function slowTime() {
  const frames: FrameRequestCallback[] = []; let clock = 5000;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run)); vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames[id - 1] = () => {}; });
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  return (ms: number) => { for (let t = 0; t < ms; t += 25) { clock += 25; const now = [...frames.keys()].filter((i) => frames[i]); now.forEach((i) => { const run = frames[i]; frames[i] = () => {}; run(clock); }); } };
}
const place = (i: number) => ({ top: i * 1000 - window.scrollY, bottom: i * 1000 + 600 - window.scrollY, height: 600 }) as DOMRect, tall = () => Object.defineProperty(document.documentElement, 'scrollHeight', { value: 12000, configurable: true });
/** Each part gets a place: 1000 px apart and 600 px high. */
export function layout(container: HTMLElement) {
  const parts = [...container.querySelectorAll<HTMLElement>('[data-part]')];
  parts.forEach((p, i) => { p.getBoundingClientRect = () => place(i); }); tall();
  return parts;
}
/** The same, but already before the page opens. */
export function layoutFirst() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return place(Math.max(0, [...document.querySelectorAll<HTMLElement>('[data-part]')].indexOf(this))); }); tall();
}
